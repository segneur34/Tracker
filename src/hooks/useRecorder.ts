import { errorMessage } from '../core/basics';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Activity } from '../core/activities';
import type { SessionMark } from '../core/sessionMarks';
import { decodeImu } from '../core/imuFile';
import { DEFAULT_RECORDING, getSportProfile, guardMovingSpeedMs, hasPositions, type RecordingProfile } from '../core/sportProfiles';
import { cadenceSeries, joinCadence } from '../running/cadence';
import type { SportType } from '../core/types';
import { effectiveFoil, effectiveHeartRate, effectiveRecordingProfile, readStoredActivities, rememberRecordActivity } from './useSportSettings';
import { recordingJournal } from '../platform/files';
import { armBeltWatch, armGpsWatch, disarmBeltWatch, disarmGpsWatch, getBeeper, onBeltLost, onGpsLost } from '../platform/beeper';
import { openLocationSettings, readPermissions } from '../platform/permissions';
import {
  continueMotionCapture, findMotionCapture, motionCapturePath, pauseMotionCapture, readMotionCapture, removeMotionCapture, resumeMotionCapture,
  runningMotionCapture, startMotionCapture, stopMotionCapture, type MotionCapture, type MotionSetup,
} from '../platform/motion';
import {
  RECORDING_BELT_HOLDER, adoptBelt, beltState, holdBelt, keepBeltAlive, latestHeartRate, releaseOrphanedBelt, retryBelt, savedBelt, stopBeltKeepAlive,
  subscribeBeltState, subscribeHeartRate,
  type BeltState, type HeartRateBelt, type HeartRateSample, type KeepAliveGuard,
} from '../platform/heartRate';
import {
  attachDeviceLocation, clearLoggedFixes, deviceLocationSource, deviceLocationState, readLoggedFixes, refreshGpsAssistance, stopOrphanedDeviceLocation,
  type LocationErrorCause, type LocationFix, type LocationSource, type LocationWatchOptions, type StopLocation,
} from '../platform/location';
import { readRecoveryServices, type RecoveryServices } from '../platform/recovery';
import type { SessionTest } from '../recording/fitnessTest';
import {
  START_GPS_WATCH, beltWatchSettings, gpsWatchOnExpired, gpsWatchOnFix, gpsWatchOnPause, gpsWatchOnResume, watchesGps, type GpsWatchState, type GpsWatchStep,
} from '../recording/gpsWatch';
import { judgeSettle } from '../recording/gpsSettle';
import { heartRateAt, readableBpm } from '../recording/heartRate';
import { headingFixes, shownLiveFix } from '../recording/livePosition';
import { runCommand as intervalCommand, seriesWithin, type IntervalRun, type IntervalSeries } from '../recording/intervalTimer';
import {
  journalActivityLine, journalBeltLine, journalBreakLine, journalFixLine, journalGpsLine, journalHeaderLine, journalHeartRateLine, journalIntervalsLine,
  journalNoteLine, journalPauseLine, journalResumeLine, journalStopLine, journalTestLine, journalSessionActivity, parseJournal, type JournalBeltEvent,
  type JournalGpsEvent, type ParsedJournal,
} from '../recording/journal';
import {
  catchUpFromNativeLog, parseNativeLog, withCaughtUpLines, type CatchUpSettings, type NativeCatchUp, type NativeLog, type NativeStopReason,
} from '../recording/nativeLog';
import { GPS_RETRY_FEEDBACK_MS, type BeltAside } from '../recording/recordingRetry';
import {
  NO_RECOVERY_SERVICES, continuedPause, interruptedAtMs, journalExtras, rebuildRecordingStats, recordedSessionGpx, recordedWithPositions, recoveryDecision,
  resumedPhase, type RecordedTrack, type RecoveryJournal,
} from '../recording/resume';
import {
  isAutoPause, isManualPause, receivedFixRole,
  EMPTY_RECORDING_STATS,
  addFixAfterManualPause,
  addFixToStats,
  displayedDurationMs,
  evaluateAutoPause,
  isNewerFix,
  keepClockTick,
  keepHeartRateSample,
  nothingToKeep,
  roundFix,
  shouldFlushJournal,
  segmentCount,
  splitIntoSegments,
  withStopPoint,
  type HeartRateFix,
  type PauseClock,
  type RecordingStats,
} from '../recording/session';
import { JOURNALS_DIR } from '../library/folderLayout';
import { isTrackJobTimeout } from '../library/trackWorkerClient';
import { saveRecordedSession } from './useSessionLibrary';
import { createListeners } from './createStore';
import { resetStopwatch } from './useStopwatch';

/**
 * Enregistreur de session. Il vit hors des composants, dans ce module : on
 * peut changer de page pendant un enregistrement sans l'interrompre. Les
 * pages le lisent par `useRecorderSelector` et le pilotent par `startRecording`,
 * `stopRecording`, `pauseRecording`/`resumeRecording` (pause manuelle),
 * `changeRecordingActivity`, `savePendingSession`, `continuePendingSession`
 * et `recoverInterruptedRecording`. Le guidage vers les balises
 * (`useMarkGuide`), hors React lui aussi, s'abonne aux positions reçues
 * (`subscribeToFixes`) et à l'état (`subscribeToRecorder`). Le compteur du
 * fractionné (`useIntervalTimer`) lui confie ses séances (`noteIntervalRun`),
 * écrites dans le journal et rangées avec la session ; de même les repères
 * du bouton « Note » (`addRecordingMark`) et le test guidé (`useFitnessTest`,
 * `noteFitnessTest`). La mesure des sauts,
 * demandée au départ, fait capter accéléromètre et gyroscope par le
 * téléphone (`platform/motion.ts`) ; la capture suit la pause manuelle et se
 * range à côté du GPX (`.imu`). La ceinture cardio, demandée au départ, est
 * tenue jusqu'à l'arrêt (`platform/heartRate.ts`) : sa dernière mesure est
 * jointe à chaque position reçue, donc au journal et au GPX (`gpxtpx:hr`).
 *
 * Chaîne : chaque position reçue est arrondie (`roundFix`), gardée en mémoire
 * et ajoutée au journal, écrit par paquets à l'arrivée des positions
 * (`shouldFlushJournal`). À l'arrêt, le GPX est construit depuis la mémoire,
 * un `<trkseg>` par segment continu (`splitIntoSegments`), et la session est
 * aussitôt rangée dans la bibliothèque (`saveRecordedSession`, lot 212) : la
 * fin d'un enregistrement mène à son analyse, sans choix à faire ; jeter une
 * session se fait depuis la mémoire. Le rangement appartient à ce module, pas
 * à la page : il va à son terme si on la quitte. Le journal n'est effacé
 * qu'une fois le GPX écrit : si l'écriture échoue, la session attend
 * (`pending`, `rangeFailed`) qu'on réessaie, et après un arrêt brutal ou une
 * fermeture, elle est reconstruite depuis lui au démarrage suivant, puis
 * rangée d'office. Une capture des capteurs qui ne se lit pas n'est jamais
 * effacée : la session est rangée sans elle (`SavedSession.motionLeft`).
 *
 * Deux pauses : manuelle (rien n'est gardé, la source GPS reste allumée pour
 * la carte du direct, reprise explicite, lot 104) et automatique (immobilité
 * prolongée, détectée par `evaluateAutoPause` — la source reste active pour
 * détecter la reprise du mouvement). Les deux ouvrent un nouveau segment à la
 * reprise.
 *
 * Veille du GPS (lot 115) : passé `gpsLostDelayS` sans position, hors pause
 * manuelle, le GPS est dit perdu (`gpsLost`, alerte `GPS_LOST_ERROR`, son et
 * notification), une fois par perte ; tout s'efface à la position suivante.
 * La machine est `recording/gpsWatch.ts`, le minuteur natif (`armGpsWatch`).
 *
 * Veille de la ceinture (lot 177) : la même machine, passé `beltLostDelayS` sans
 * mesure lisible d'une ceinture qui en donnait, hors pause manuelle (`beltLost`,
 * alerte `BELT_LOST_ERROR`, son et notification), une fois par perte. Une
 * ceinture redemandée après une coupure, qui mesurait avant, est veillée dès
 * la reprise (`watchResumedBelt`), sans attendre sa première mesure.
 *
 * Reprise (lot 156, `recording/resume.ts`) : si le moteur de la page tombe, seule la page repart (`MainActivity.java`).
 * Sur le téléphone, les positions viennent de notre service de position (`RecordingService.java`, lot 232 étape 2), qui
 * survit aussi à l'application balayée hors des récentes et écrit chaque position dans son propre journal. Ce service
 * encore en route pour la session, elle reprend seule (`resumeSilently`) : journal complété de ce que le service a reçu
 * sans la page (`catchUpJournal`, `recording/nativeLog.ts`), mémoire refaite depuis lui, jamais d'en-tête de plus,
 * service jamais relancé. Application tuée et rouverte peu après : la session attend, complétée de même, non rangée,
 * avec « Continuer l'enregistrement » (`continuePendingSession`) ou « Finir » (`savePendingSession`) ; plus tard, ou
 * arrêtée seule par la garde du service, elle est rangée d'office. L'en-tête du journal garde la ceinture et les
 * réglages de la capture du départ (lot 232) : les deux reprises les redemandent, la capture complétant son fichier
 * (`continueCapture`). Application fermée, rien que les positions : ni FC, ni capteurs, ni bips de zone, de test ou
 * de balise, de retour à la réouverture.
 *
 * Session sans position (muscu, lot I du 25/10, `hasPositions`) : aucune
 * source GPS ; avec la ceinture, chaque mesure (une par seconde au plus,
 * `keepHeartRateSample`) est gardée à part des positions (`heartFixes`), au
 * journal (`journalHeartRateLine`) et dans un GPX sans position
 * (`buildHeartRateGpx`). Sans elle (lot 210), un minuteur pose à la place un
 * point d'heure seule par seconde (`keepClockTick`), au départ, à la pause et
 * à la reprise aussi : la séance est chronométrée, sans FC, et l'en-tête du
 * journal le dit (`withoutBelt`) pour qu'une reprise relance le minuteur. Un
 * service au premier plan tient l'application écran éteint (`keepBeltAlive`),
 * ceinture ou non. La pause manuelle garde la ceinture et ignore ses mesures ;
 * pas de pause automatique. À l'arrêt, un dernier point sans FC fait aller la
 * durée jusqu'à lui (`withStopPoint`).
 */

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping';

/**
 * Session terminée qui n'est pas dans la mémoire : son rangement est en cours, a échoué (`rangeFailed`, « Réessayer »),
 * ou c'est une session interrompue récupérée qu'on peut continuer (`canContinue`, « Continuer » ou « Finir »).
 */
export interface PendingSession {
  fileName: string;
  /** Le GPX lui-même, pour le ranger ou le télécharger sans le reconstruire. */
  content: string;
  /** Calcul de la session ; `null` pour un journal relu sans en-tête lisible : rangée « à classer ». */
  sport: SportType | null;
  /** Activité de la session ; `null` avec `sport` nul. */
  activity: Activity | null;
  /** Positions gardées ; sans position (muscu), mesures de la ceinture (0 : durée seule, lot 210). */
  pointCount: number;
  /** Vrai si elle a été reconstruite depuis le journal d'un enregistrement interrompu. */
  recovered: boolean;
  /** Reprise possible : journal frais à la réouverture, sans « Arrêter » (`recoveryDecision`). */
  canContinue: boolean;
  /** Séances du compteur faites pendant l'enregistrement, bornées à lui. */
  intervals: IntervalSeries[];
  /** Repères du bouton « Note », dans l'ordre du temps. */
  marks: SessionMark[];
  /** Capture des capteurs (sauts), dans le dossier privé, rangée avec la session ; `null` sans mesure. */
  motion: MotionCapture | null;
  /** Octets de la capture déjà lus à l'arrêt (cadence), pour ne pas les relire au rangement ; `null` sinon. */
  motionBytes: Uint8Array | null;
  /** Test guidé fait pendant l'enregistrement ; `null` sans test. */
  test: SessionTest | null;
  /** Ce que l'arrêt a dit d'une capture incomplète (`motionCaptureWarning`), rendu à la session rangée, même après « Réessayer » ; `null` sinon. */
  warning: string | null;
  /**
   * Session interrompue rangée d'office (lot 232) : l'heure où la trace s'arrête, pour « Enregistrement interrompu
   * à … » ; `null` sinon, et après « Arrêter », que l'utilisateur a vu finir.
   */
  interruptedAtMs: number | null;
  /** Session interrompue arrêtée seule par la garde du service de position, application fermée : sa raison ; `null` sinon. */
  stopReason: NativeStopReason | null;
}

/**
 * Capture des capteurs restée sur l'appareil (lot 212) : elle existait mais n'a pas pu être lue au rangement, la
 * session est rangée sans elle (ni sauts ni pumping). Rien ne l'efface ; `file` : la session rangée, pour la
 * compléter plus tard.
 */
export interface MotionLeft {
  /** Chemin de la capture dans le dossier privé de l'application. */
  path: string;
  /** Nom de la session dans la mémoire, `null` si elle n'a pas pu y entrer (en attente d'un dossier, aucune mémoire). */
  file: string | null;
}

/**
 * Message « Mesures des capteurs illisibles » d'une session rangée sans sa capture (lot 212), montré par son analyse
 * (`MotionLeftNotice`) jusqu'à un « Réessayer » réussi. En mémoire seulement : perdu si l'application redémarre, la
 * capture restant sur l'appareil. `retrying` : relecture en cours ; `unreadable` : toujours illisible ; `failed` :
 * lue, mais la session n'a pas pu la recevoir ; `absent` : le fichier n'est plus sur l'appareil.
 */
export interface LeftCapture {
  file: string;
  path: string;
  status: 'waiting' | 'retrying' | 'unreadable' | 'failed' | 'absent';
  /** Raison de l'échec du dernier essai, en clair ; `null` sinon. */
  detail: string | null;
}

/** Session rangée, dès « Finir » (lot 212). */
export interface SavedSession {
  fileName: string;
  /** Nom dans la mémoire, `null` si la session n'a pas pu y entrer (en attente, ou aucune mémoire). */
  libraryFile: string | null;
  /** Où la trouver, en clair. */
  location: string;
  /** Le GPX lui-même, pour le partager ou le télécharger sans le relire. */
  content: string;
  /** `null` : session à classer (`PendingSession.sport`). */
  sport: SportType | null;
  activity: Activity | null;
  pointCount: number;
  /** Vrai si elle a été reconstruite depuis le journal d'un enregistrement interrompu. */
  recovered: boolean;
  /** Séances du compteur : la carte de fin propose de la passer en Fractionné. */
  intervals: IntervalSeries[];
  /** Repères du bouton « Note ». */
  marks: SessionMark[];
  /** Capture illisible restée sur l'appareil ; `null` sinon (rangée avec la session, ou aucune). */
  motionLeft: MotionLeft | null;
  /** Ce que l'arrêt a dit d'une capture incomplète (`motionCaptureWarning`), aussi dans l'alerte ; `null` sinon. */
  warning: string | null;
  /**
   * `finish` : rangée au geste de l'utilisateur (« Finir », « Réessayer ») ; `recovery` : rangée d'office à la reprise
   * d'une session interrompue, au lancement, que l'analyse n'ouvre pas d'elle-même.
   */
  rangedBy: 'finish' | 'recovery';
  /** Heure où s'arrête la trace d'une session interrompue rangée d'office (`PendingSession.interruptedAtMs`) ; `null` sinon. */
  interruptedAtMs: number | null;
  /** Raison de l'arrêt par la garde du service (`PendingSession.stopReason`) ; `null` sinon. */
  stopReason: NativeStopReason | null;
}

/**
 * Session interrompue rangée d'office (lot 232), pour « Enregistrement interrompu à … » en tête de son analyse
 * (`RecordingInterruptedNotice`). En mémoire seulement, comme `LeftCapture` : perdu si l'application redémarre.
 */
export interface InterruptedSession {
  /** Nom de la session dans la mémoire. */
  file: string;
  /** Heure où s'arrête la trace. */
  atMs: number;
  /** Arrêtée seule par la garde du service de position : sa raison ; `null` sinon. */
  reason: NativeStopReason | null;
}

export interface RecorderState {
  status: RecorderStatus;
  /** Calcul de l'activité en cours, `null` au repos. */
  sport: SportType | null;
  activity: Activity | null;
  sourceLabel: string | null;
  /** Raison de la pause en cours, `null` sinon. */
  pausedReason: 'manual' | 'auto' | null;
  /** Horloge de la pause en cours, pour la durée affichée (`displayedDurationMs`) ; `null` hors pause. */
  pauseClock: PauseClock | null;
  /** Vrai tant que les capteurs du téléphone mesurent (sauts, pumping, cadence). */
  measuringMotion: boolean;
  /** Ce que la capture en cours mesure, `null` sans capture. */
  motionSetup: MotionSetup | null;
  /**
   * Ceinture cardio de l'enregistrement : état de la connexion, dernière fréquence, et `measured`, vrai dès qu'une
   * mesure lisible est venue depuis que l'enregistrement la tient (lot 271 : jointe sans jamais mesurer, la page propose
   * de cesser de la chercher, la veille de la FC n'étant armée qu'à la première mesure) ; `null` sans ceinture.
   */
  heartRate: { state: BeltState; bpm: number | null; measured: boolean } | null;
  /** Repères du bouton « Note » de l'enregistrement en cours, pour la carte du direct ; vide au repos. */
  marks: SessionMark[];
  stats: RecordingStats;
  /** Session arrêtée hors de la mémoire (`PendingSession`) ; aucun nouvel enregistrement d'ici là, son journal serait écrasé. */
  pending: PendingSession | null;
  /** Le dernier rangement de `pending` a échoué (écriture refusée) : son journal est gardé, « Réessayer » le relance. */
  rangeFailed: boolean;
  /** Vrai pendant le rangement de `pending` (à l'arrêt, à la reprise, `savePendingSession`) : « Rangement… », boutons inactifs. */
  analyzing: boolean;
  /** Dernière session rangée, pour la carte de fin ; effacée par `dismissRecorderResult` ou le départ suivant. */
  saved: SavedSession | null;
  /** Sessions rangées sans leur capture illisible, pour le message de leur analyse (`retryLeftCapture`). */
  leftCaptures: LeftCapture[];
  /** Sessions interrompues rangées d'office pendant ce lancement, pour le message de leur analyse (lot 232). */
  interruptions: InterruptedSession[];
  error: string | null;
  /** GPS perdu : plus de position depuis le délai du profil (lot 115) ; effacé à la position suivante. */
  gpsLost: boolean;
  /** Aucune position reçue depuis le départ, ou depuis la reprise d'un journal (lot 232) ; effacé à la première. */
  awaitingFix: boolean;
  /** Localisation du téléphone coupée, dite par la source (lot 232) ; effacé à la position suivante. */
  locationOff: boolean;
  /**
   * Le GPS se cale au départ (`recording/gpsSettle.ts`, lot 232) : incertitude, en mètres, de la dernière position
   * reçue, que la trace ne garde pas encore ; `null` hors calage (avant toute position, une fois la trace commencée,
   * au repos).
   */
  settlingAccuracyM: number | null;
  /** Vrai quelques secondes après « Réessayer » du GPS : « nouvelle tentative… » (`GPS_RETRY_FEEDBACK_MS`). */
  gpsRetrying: boolean;
  /** FC perdue : plus de mesure lisible d'une ceinture qui en donnait (lot 177) ; effacé à la mesure suivante. */
  beltLost: boolean;
  /** Ceinture de la session laissée de côté (lot 232) : injoignable (`failed`) ou plus cherchée (`stopped`) ; `null` sinon. */
  beltAside: BeltAside;
  /** Vrai pendant un nouvel essai ou une reprise de la ceinture demandés par la page : « nouvelle tentative… ». */
  beltRetrying: boolean;
  /**
   * Vrai pendant le `starting` d'une session relue du journal, positions déjà en mémoire : les guidages se rejouent
   * alors au lieu de repartir de zéro.
   */
  resuming: boolean;
  /** Reprise silencieuse tout juste faite : l'application revient sur Enregistrer (`acknowledgeRecordingLanding`). */
  landOnRecording: boolean;
}

const INITIAL_STATE: RecorderState = {
  status: 'idle',
  sport: null,
  activity: null,
  sourceLabel: null,
  pausedReason: null,
  pauseClock: null,
  measuringMotion: false,
  motionSetup: null,
  heartRate: null,
  marks: [],
  stats: EMPTY_RECORDING_STATS,
  pending: null,
  rangeFailed: false,
  analyzing: false,
  saved: null,
  leftCaptures: [],
  interruptions: [],
  error: null,
  gpsLost: false,
  awaitingFix: false,
  locationOff: false,
  settlingAccuracyM: null,
  gpsRetrying: false,
  beltLost: false,
  beltAside: null,
  beltRetrying: false,
  resuming: false,
  landOnRecording: false,
};

let state = INITIAL_STATE;
/**
 * Un abonné qui lève n'interrompt pas l'appelant (lot 232) : sans quoi l'arrêt resterait sur « stopping », GPS allumé,
 * ou la position gardée sauterait l'écriture du journal.
 */
const listeners = createListeners({ safe: true });

const setState = (patch: Partial<RecorderState>): void => {
  state = { ...state, ...patch };
  listeners.notify();
};

const subscribe = listeners.subscribe;

/** État de l'enregistreur, hors React. */
export const getRecorderState = (): RecorderState => state;

/** Changements d'état de l'enregistreur, hors React ; rend le désabonnement. */
export const subscribeToRecorder = (listener: () => void): (() => void) => subscribe(listener);

/** Abonnés aux positions reçues ; un abonné en échec n'arrête pas l'enregistrement. */
const fixListeners = createListeners<[LocationFix]>({ safe: true });

/**
 * Chaque position nouvelle reçue pendant l'enregistrement, pause
 * automatique comprise (la source tourne encore) : la seule boucle sûre
 * écran éteint. Rend le désabonnement.
 */
export const subscribeToFixes = (listener: (fix: LocationFix) => void): (() => void) => fixListeners.subscribe(listener);

/**
 * Vrai pendant le calage du GPS au départ (`recording/gpsSettle.ts`, lot 232) : lu par un abonné aux positions, la
 * position qu'il reçoit n'est pas gardée dans la trace. Le guidage des balises et le test l'écartent : après une
 * coupure, ils se rejouent sur la trace gardée seule, et le direct doit partir du même instant.
 */
export const isGpsSettling = (): boolean => settlingFix !== null;


// --- Enregistrement en cours ---

let fixes: LocationFix[] = [];
/** Indices, dans `fixes`, où reprend un nouveau segment (une pause à chacun). */
let segmentBreaks: number[] = [];
/** Session sans position (muscu) : mesures de la ceinture gardées, à la place des positions. */
let heartFixes: HeartRateFix[] = [];
/** Indices, dans `heartFixes`, où reprend un nouveau segment. */
let heartBreaks: number[] = [];
/** Vrai pendant l'enregistrement d'une session sans position : ses points sont les mesures de la ceinture. */
let heartOnly = false;
/** Session sans position partie sans la ceinture (lot 210) : ses points sont d'heure seule, posés par `clockTimer`. */
let withoutBelt = false;
/** Minuteur des points d'heure seule d'une session sans ceinture ; `null` sinon. */
let clockTimer: ReturnType<typeof setInterval> | null = null;
let pendingLines = '';
let lastFlushMs: number | null = null;
let stopSource: StopLocation | null = null;
/** Source active, gardée pour relancer une pause manuelle sans la redemander à la page. */
let currentSource: LocationSource | null = null;
/** Réglage effectif de la session en cours : celui de son activité, relu quand elle change. */
let currentProfile: RecordingProfile | null = null;
/**
 * Dernière position reçue, redélivrances comprises : distinct de
 * `stats.lastMs`, qui gèle pendant une pause alors que la source continue
 * d'envoyer des positions (pause automatique).
 */
let lastReceivedMs: number | null = null;
/** Position de `lastReceivedMs` : celle d'un repère posé en pause automatique, où rien n'est gardé dans `fixes`. */
let lastReceivedFix: LocationFix | null = null;
/** Instant de réception de `lastReceivedFix`, à l'horloge : l'heure d'un repère en suit l'écart. */
let lastReceivedAtMs: number | null = null;
/** Depuis quand la vitesse est sous le seuil d'auto-pause, ou `null`. */
let belowSinceMs: number | null = null;
/** Une pause vient de se terminer : le prochain point gardé ouvre un nouveau segment. */
let pendingBreak = false;
/**
 * Le saut vient d'une pause manuelle (lot 158) : la part de l'écart passée en pause automatique avant
 * l'appui sur Pause (qui reste comptée), `null` sinon. Le premier point gardé retranche le reste de la durée.
 */
let manualBreakAutoPartMs: number | null = null;
/** La session vient d'un journal relu : à l'arrêt, une capture d'avant la coupure se retrouve par son fichier. */
let resumedSession = false;

/**
 * Reprise d'une pause manuelle : le prochain point gardé ouvre un segment et ne compte pas la pause dans la durée.
 * Rend l'heure de la ligne écrite au journal : c'est elle que le service du téléphone reçoit avec l'ordre.
 */
const markManualResume = (): number => {
  pendingBreak = true;
  const clock = state.pauseClock;
  manualBreakAutoPartMs = clock?.frozenAtMs != null ? Math.max(0, clock.frozenAtMs - clock.sinceMs) : 0;
  // Écrit tout de suite : une reprise après une chute doit savoir la pause levée, même sans point gardé depuis.
  const atMs = Date.now();
  pendingLines += journalResumeLine(atMs);
  void flushJournal();
  return atMs;
};

/**
 * Dit au service du téléphone la pause manuelle ouverte ou levée, à l'heure de la ligne du journal (lot 232). Sans
 * objet pour une source qui n'est pas ce service. Un ordre perdu ne coûte que la veille du GPS, application fermée :
 * les positions restent gardées par le journal de la page, qui fait foi.
 */
const tellSourcePaused = async (paused: boolean, atMs: number): Promise<void> => {
  try {
    await currentSource?.setPaused?.(paused, atMs);
  } catch (err) {
    console.warn(`Pause non transmise au service de position : ${errorMessage(err, 'erreur inconnue')}`);
  }
};
/** Positions reçues pendant la pause manuelle en cours, pour la carte seule : jamais gardées. */
let pauseFixes: LocationFix[] = [];
/** Le GPS s'est calé : une position a été jugée calée (`judgeSettle`), ou une est déjà gardée ; le calage ne joue plus. */
let settled = false;
/** Pendant le calage, heure de la première position vue ; `null` avant elle ou hors calage. */
let settleFirstMs: number | null = null;
/** Dernière position reçue pendant le calage, pour la carte seule : jamais gardée ; `null` hors calage. */
let settlingFix: LocationFix | null = null;
/** Calage remis au départ : à chaque session, neuve ou relue d'un journal, et au repos. */
const resetSettle = (): void => {
  settled = false;
  settleFirstMs = null;
  settlingFix = null;
};
/** Abonnés aux positions de la pause manuelle (la carte du direct, `useLivePosition`). */
const pausePositionListeners = createListeners({ safe: true });
/** Écritures du journal, enchaînées pour qu'elles arrivent dans l'ordre. */
let writes: Promise<void> = Promise.resolve();
/** Instant du démarrage, à l'horloge : le début de la fenêtre des séances du compteur. */
let startedAtMs = 0;
/** Séances du compteur confiées pendant l'enregistrement, chacune dans son dernier état. */
let intervalRuns = new Map<number, IntervalRun>();
/** Repères posés pendant l'enregistrement, dans l'ordre. */
let marks: SessionMark[] = [];
/** Test guidé de l'enregistrement, dans son dernier état ; `null` sans test. */
let currentTest: SessionTest | null = null;
/** Écart toléré entre une mesure de la ceinture et une position, en secondes ; `null` sans ceinture. */
let heartRateMaxAgeS: number | null = null;
/** Rend la ceinture et se désabonne de ses mesures ; `null` sans ceinture. */
let dropBelt: (() => void) | null = null;
/** Dernière erreur signalée par la source (localisation coupée…), effacée de l'état à la position suivante. */
let sourceError: string | null = null;

/** Échec dit par la source : son message remplace l'alerte, et la localisation coupée est retenue pour la page (lot 232). */
const onSourceError = (message: string, cause?: LocationErrorCause): void => {
  sourceError = message;
  setState({ error: message, locationOff: cause === 'locationOff' });
};

/**
 * Localisation du téléphone rendue, dite par le service (lot 232, étape 2) : l'alerte rouge et le message de la source
 * s'effacent, sans attendre la première position. Avant toute position, la page revient à l'attente ordinaire de la
 * première (`awaitingFix`, gardé depuis le départ) ; après, la veille du GPS reprend son cours (« GPS perdu », ajouté
 * entre-temps, reste affiché : seule la position suivante le lève). Sans effet si la localisation n'était pas dite coupée.
 */
const onSourceLocationOn = (): void => {
  if (!state.locationOff) return;
  const message = sourceError;
  sourceError = null;
  setState({ locationOff: false, error: message === null ? state.error : withoutMessage(state.error, message) });
};

/** L'alerte sans `message` : ce qu'elle disait par ailleurs, avant ou après, est gardé ; `null` s'il ne reste rien. */
const withoutMessage = (error: string | null, message: string): string | null => {
  if (error === null) return null;
  const rest = error.replace(` ${message}`, '').replace(message, '').trim();
  return rest === '' ? null : rest;
};

/** Alerte de la page Enregistrer quand le GPS se tait (lot 115). */
export const GPS_LOST_ERROR = "GPS perdu : plus aucune position. L'enregistrement continue, la trace reprendra au retour du GPS.";
/** Échec de la pause de la capture des capteurs. */
const SENSORS_PAUSE_ERROR = 'Capteurs : pause impossible, la mesure continue pendant la pause';
/** Échec de la reprise de la capture des capteurs. */
const SENSORS_RESUME_ERROR = 'Capteurs : reprise impossible, sauts et cadence arrêtés';
/**
 * Session reprise après une coupure, capture qui ne repart pas (relance refusée, ou journal d'avant le lot 232, qui
 * n'en gardait pas les réglages) : ce qu'elle a mesuré avant reste dans son fichier.
 */
const CAPTURE_NOT_RESUMED = 'Capteurs : la mesure ne reprend pas ; ce qu\'ils ont mesuré avant la coupure est gardé.';
/** Notifications refusées au départ d'un enregistrement : ajouté une fois à l'alerte. */
const NOTIFICATIONS_OFF_WARNING = "Notifications refusées : rien ne s'affichera sur l'écran verrouillé pendant l'enregistrement (Réglages › Autorisations).";

/** Veille du GPS de l'enregistrement en cours. */
let gpsWatch: GpsWatchState = START_GPS_WATCH;
/** Vrai si l'enregistrement en cours veille sur son GPS (`watchesGps`), fixé au départ comme les options de la source. */
let gpsWatchOn = false;
/** Désabonnement de l'échéance du minuteur ; `null` tant que personne n'y est abonné. */
let offGpsLost: (() => void) | null = null;

/** L'alerte avec « GPS perdu » ajouté à la suite de ce qu'elle disait déjà. */
const withGpsLost = (error: string | null): string => (error ? `${withoutGpsLost(error)} ${GPS_LOST_ERROR}` : GPS_LOST_ERROR);

/** L'alerte sans « GPS perdu » : ce qu'elle disait avant, ou après (un message ajouté entre-temps), est gardé ; `null` s'il ne reste rien. */
const withoutGpsLost = (error: string | null): string | null => {
  if (error === null) return null;
  const rest = error.replace(` ${GPS_LOST_ERROR}`, '').replace(GPS_LOST_ERROR, '').trim();
  return rest === '' ? null : rest;
};

/**
 * Applique un pas de la veille : minuteur, et « GPS perdu » ajouté à l'alerte
 * ou retiré seul, sans effacer ce qu'elle disait déjà (notifications
 * refusées, capteurs, erreur de la source).
 */
const applyGpsWatch = (step: GpsWatchStep): void => {
  gpsWatch = step.state;
  if (step.disarm) void disarmGpsWatch().catch(() => {});
  if (step.armMs !== null) void armGpsWatch(step.armMs).catch(() => {});
  if (step.lost) setState({ gpsLost: true, error: withGpsLost(state.error) });
  else if (step.cleared && state.gpsLost) setState({ gpsLost: false, error: withoutGpsLost(state.error) });
};

/** Échéance du minuteur : revérifiée par la veille (une position a pu la repousser entre-temps). */
const onGpsWatchExpired = (): void => {
  if (!gpsWatchOn || (state.status !== 'starting' && state.status !== 'recording' && state.status !== 'paused')) return;
  applyGpsWatch(gpsWatchOnExpired(gpsWatch, Date.now()));
};

/** Fin de « nouvelle tentative… » du GPS ; `null` hors de ce retour. */
let gpsRetryTimer: ReturnType<typeof setTimeout> | null = null;

/** Arrête la veille de l'enregistrement : minuteur désarmé, machine remise au départ, « nouvelle tentative… » oublié. */
const stopGpsWatch = (): void => {
  if (gpsWatchOn) void disarmGpsWatch().catch(() => {});
  gpsWatchOn = false;
  gpsWatch = START_GPS_WATCH;
  if (gpsRetryTimer !== null) clearTimeout(gpsRetryTimer);
  gpsRetryTimer = null;
};

/** Vrai pendant l'enregistrement, en cours ou en pause : les boutons de secours n'agissent que là. */
const recordingNow = (): boolean => state.status === 'recording' || state.status === 'paused';

/** Écrit une ligne du GPS au journal, tout de suite. */
const journalGps = (what: JournalGpsEvent): void => {
  pendingLines += journalGpsLine(Date.now(), what);
  void flushJournal();
};

/**
 * « Réessayer » du GPS pendant l'enregistrement (lot 232) : le téléphone recharge ses données d'aide au GPS
 * (`refreshGpsAssistance`) et, tant qu'aucune position n'est venue depuis le départ, localisation allumée, le service
 * de position refait son inscription au GPS ; rien d'autre n'est touché (trace, notification). « nouvelle tentative… » reste
 * affiché `GPS_RETRY_FEEDBACK_MS`, même si la demande n'a rien pu envoyer (navigateur) : un retour visible à l'appui. Un
 * appui pendant ce retour est ignoré. L'appui et son résultat laissent chacun une ligne au journal.
 */
export const retryRecordingGps = async (): Promise<void> => {
  if (!recordingNow() || heartOnly || state.gpsRetrying) return;
  journalGps('retry');
  setState({ gpsRetrying: true });
  gpsRetryTimer = setTimeout(() => {
    gpsRetryTimer = null;
    if (state.gpsRetrying) setState({ gpsRetrying: false });
  }, GPS_RETRY_FEEDBACK_MS);
  const sent = await refreshGpsAssistance();
  if (recordingNow()) journalGps(sent ? 'assisted' : 'unassisted');
};

/** « Activer la localisation » (lot 232) : le réglage d'Android s'ouvre, l'enregistrement continue ; une ligne au journal. */
export const openRecordingLocationSettings = async (): Promise<void> => {
  if (!recordingNow()) return;
  journalGps('settings');
  await openLocationSettings().catch(() => undefined);
};

/** Message de la perte de la fréquence cardiaque, ajouté à l'alerte comme « GPS perdu ». */
export const BELT_LOST_ERROR = "Fréquence cardiaque perdue : plus aucune mesure de la ceinture. L'enregistrement continue, elle reprendra à son retour.";

/** Veille de la ceinture de l'enregistrement en cours. */
let beltWatch: GpsWatchState = START_GPS_WATCH;
/** Vrai dès qu'une ceinture est tenue par l'enregistrement. */
let beltWatchOn = false;
/** Désabonnement de l'échéance du minuteur ; `null` tant que personne n'y est abonné. */
let offBeltLost: (() => void) | null = null;

/** L'alerte sans la perte de la FC : ce qu'elle disait par ailleurs est gardé ; `null` s'il ne reste rien. */
const withoutBeltLost = (error: string | null): string | null => {
  if (error === null) return null;
  const rest = error.replace(` ${BELT_LOST_ERROR}`, '').replace(BELT_LOST_ERROR, '').trim();
  return rest === '' ? null : rest;
};

/**
 * Applique un pas de la veille de la ceinture : minuteur, et message ajouté à l'alerte ou retiré seul. Session
 * silencieuse (FC de nuit, lot 213, `RecordingProfile.silent`) : la veille est muette, l'alerte écrite reste.
 */
const applyBeltWatch = (step: GpsWatchStep): void => {
  beltWatch = step.state;
  if (step.disarm) void disarmBeltWatch().catch(() => {});
  if (step.armMs !== null) void armBeltWatch(step.armMs, { silent: currentProfile?.silent === true }).catch(() => {});
  if (step.lost) {
    const rest = withoutBeltLost(state.error);
    setState({ beltLost: true, error: rest ? `${rest} ${BELT_LOST_ERROR}` : BELT_LOST_ERROR });
  } else if (step.cleared && state.beltLost) {
    setState({ beltLost: false, error: withoutBeltLost(state.error) });
  }
};

/** Échéance du minuteur de la ceinture : revérifiée par la veille (une mesure a pu la repousser entre-temps). */
const onBeltWatchExpired = (): void => {
  if (!beltWatchOn || (state.status !== 'starting' && state.status !== 'recording' && state.status !== 'paused')) return;
  applyBeltWatch(gpsWatchOnExpired(beltWatch, Date.now()));
};

/**
 * Arrête la veille de la ceinture : minuteur désarmé, machine remise au départ. Désarmé même sans veille en
 * cours : le minuteur natif survit à une chute de la page, et la ceinture peut n'avoir pas été reprise.
 */
const stopBeltWatch = (): void => {
  void disarmBeltWatch().catch(() => {});
  beltWatchOn = false;
  beltWatch = START_GPS_WATCH;
};

/** Au départ : des notifications refusées sont dites une fois, dans l'alerte de la page (lot 115). */
const warnIfNotificationsOff = async (): Promise<void> => {
  const permissions = await readPermissions().catch(() => null);
  const refused = permissions?.notifications === 'denied' || permissions?.notifications === 'prompt';
  if (!refused || state.status === 'idle' || state.status === 'stopping') return;
  setState({ error: state.error ? `${state.error} ${NOTIFICATIONS_OFF_WARNING}` : NOTIFICATIONS_OFF_WARNING });
};

const enqueueWrite = (write: () => Promise<void>): Promise<void> => {
  writes = writes.then(write).catch((err) => {
    setState({ error: `Écriture du journal impossible : ${errorMessage(err, 'erreur inconnue')}` });
  });
  return writes;
};

/**
 * Écrit les lignes en attente, prises au moment de l'écriture (pas de
 * l'appel) : des écritures enchaînées gardent l'ordre. Une écriture qui échoue
 * remet ses lignes en tête du tampon, pour l'écriture suivante ; un saut de
 * ligne les précède, au cas où une ligne aurait été écrite à moitié.
 */
const flushJournal = (): Promise<void> => {
  if (pendingLines === '') return writes;
  return enqueueWrite(async () => {
    const lines = pendingLines;
    if (lines === '') return;
    pendingLines = '';
    try {
      await recordingJournal.append(lines);
    } catch (err) {
      pendingLines = '\n' + lines + pendingLines;
      throw err;
    }
  });
};

/**
 * Garde un point (position, ou mesure de la ceinture sans position) : un
 * nouveau segment s'ouvre après une pause, le point va au journal, les
 * statistiques suivent, et le journal s'écrit par paquets.
 */
const keepPoint = <P extends HeartRateFix>(fix: P, kept: P[], breaks: number[], line: string, journalFlushS: number): void => {
  if (pendingBreak) {
    breaks.push(kept.length);
    pendingLines += journalBreakLine(fix.timeMs);
    pendingBreak = false;
    // Premier point gardé après une pause manuelle : la carte reprend la trace, ses positions de pause ne servent plus.
    pauseFixes = [];
  }
  kept.push(fix);
  pendingLines += line;
  const afterManualPause = manualBreakAutoPartMs !== null;
  setState({ stats: afterManualPause ? addFixAfterManualPause(state.stats, fix, manualBreakAutoPartMs ?? 0) : addFixToStats(state.stats, fix) });
  manualBreakAutoPartMs = null;
  if (shouldFlushJournal(lastFlushMs, fix.timeMs, journalFlushS)) {
    lastFlushMs = fix.timeMs;
    void flushJournal();
  }
};

/**
 * Calage du GPS au départ (`judgeSettle`, lot 232), tant qu'aucune position n'est gardée : vrai si la position n'est
 * pas encore calée. Elle ne sert alors qu'à la carte du direct (`settlingFix`), comme une position de pause manuelle :
 * ni journal, ni statistiques, ni pause automatique ; le chrono ne part qu'avec la trace. La première jugée calée clôt
 * le calage pour la session ; une session reprise avec des positions gardées ne se recale pas.
 */
const stillSettling = (fix: LocationFix, recording: RecordingProfile): boolean => {
  if (settled) return false;
  if (fixes.length > 0) {
    settled = true;
    return false;
  }
  const verdict = judgeSettle(settleFirstMs, fix, recording);
  if (!verdict.settled) {
    settleFirstMs = verdict.firstSeenMs;
    settlingFix = fix;
    // Reprise d'une pause manuelle posée pendant le calage : rien n'est gardé, `keepPoint` ne videra pas ses positions ;
    // la carte suit la position du calage, plus la dernière de la pause.
    if (pauseFixes.length > 0) pauseFixes = [];
    // Posé à chaque position, même incertitude comprise : la carte du direct suit l'état pour la redessiner.
    setState({ settlingAccuracyM: fix.accuracyM ?? null });
    return true;
  }
  settled = true;
  settleFirstMs = null;
  settlingFix = null;
  if (state.settlingAccuracyM !== null) setState({ settlingAccuracyM: null });
  return false;
};

/** Reçoit une position de la source. Le réglage est relu à chaque fois : l'activité peut changer en route. */
const receiveFix = (received: LocationFix): void => {
  const role = receivedFixRole(state);
  const recording = currentProfile;
  if (role === 'ignore' || recording === null) return;
  if (!isNewerFix(lastReceivedMs, received)) return;
  // Une position est venue, pause manuelle comprise : plus d'attente, et la localisation est rallumée.
  if (state.awaitingFix || state.locationOff) setState({ awaitingFix: false, locationOff: false });
  // Veille du GPS, hors pause manuelle : le minuteur est repoussé, ou l'alerte de perte s'efface (avant les abonnés :
  // le guidage des balises reprend son rythme à cette position).
  if (role === 'evaluate' && gpsWatchOn) applyGpsWatch(gpsWatchOnFix(gpsWatch, Date.now(), recording));
  // La source envoie de nouveau : son erreur, encore affichée, n'a plus lieu d'être.
  if (sourceError !== null) {
    if (state.error === sourceError) setState({ error: null });
    sourceError = null;
  }
  // Comparée à l'heure de réception, pas à celle de la position : la même horloge que la ceinture, et un rejeu marche aussi.
  const heartRateBpm = heartRateMaxAgeS === null ? undefined : heartRateAt(latestHeartRate(), Date.now(), heartRateMaxAgeS);
  const fix = roundFix(heartRateBpm === undefined ? received : { ...received, heartRateBpm });
  lastReceivedMs = fix.timeMs;
  lastReceivedFix = fix;
  lastReceivedAtMs = Date.now();
  if (role === 'show') {
    // Pause manuelle : le GPS reste allumé pour la carte du direct seule ; rien n'est gardé, compté ni évalué (la
    // reprise reste manuelle), et les abonnés aux positions (notification, guidage, test) n'en voient rien.
    pauseFixes.push(fix);
    pausePositionListeners.notify();
    return;
  }
  // Jugée avant les abonnés : ceux qui rejouent la trace gardée après une coupure (guidage des balises, test) écartent
  // les positions du calage (`isGpsSettling`), et partent avec elle ; la notification les voit toutes.
  const settling = stillSettling(fix, recording);
  fixListeners.notify(fix);
  if (settling) return;

  const auto = evaluateAutoPause(state.status === 'paused', belowSinceMs, fix, {
    speedMs: recording.autoPauseSpeedMs,
    delayS: recording.autoPauseDelayS,
  });
  belowSinceMs = auto.belowSinceMs;
  if (auto.event === 'pause') {
    setState({ status: 'paused', pausedReason: 'auto', pauseClock: { sinceMs: Date.now(), frozenAtMs: null } });
    void flushJournal();
    return;
  }
  if (auto.event === 'resume') {
    pendingBreak = true;
    setState({ status: 'recording', pausedReason: null, pauseClock: null });
  }
  if (state.status === 'paused') return;
  keepPoint(fix, fixes, segmentBreaks, journalFixLine(fix), recording.journalFlushS);
};

/**
 * Reçoit une mesure de la ceinture d'une session sans position (muscu) : une
 * par seconde au plus, gardée comme une position l'est. Ignorée en pause.
 */
const receiveHeartSample = (sample: HeartRateSample): void => {
  const recording = currentProfile;
  if (!heartOnly || recording === null || (state.status !== 'starting' && state.status !== 'recording')) return;
  const fix = keepHeartRateSample(lastReceivedMs, sample, recording.intervalMs);
  if (fix === null) return;
  lastReceivedMs = fix.timeMs;
  keepPoint(fix, heartFixes, heartBreaks, journalHeartRateLine(fix), recording.journalFlushS);
};

/**
 * Battement du minuteur d'une session sans ceinture (lot 210) : un point
 * d'heure seule, gardé comme une mesure de la ceinture l'est (journal compris),
 * un par intervalle au plus. Ignoré en pause.
 */
const receiveClockTick = (): void => {
  const recording = currentProfile;
  if (!heartOnly || !withoutBelt || recording === null || (state.status !== 'starting' && state.status !== 'recording')) return;
  const fix = keepClockTick(lastReceivedMs, Date.now(), recording.intervalMs);
  if (fix === null) return;
  lastReceivedMs = fix.timeMs;
  keepPoint(fix, heartFixes, heartBreaks, journalHeartRateLine(fix), recording.journalFlushS);
};

/**
 * Lance le minuteur d'une session sans ceinture, avec un point tout de suite. Écran éteint, il peut ralentir : la
 * durée vient de l'heure des points et du point de l'arrêt, jamais de leur nombre (règle 10).
 */
const startClock = (): void => {
  stopClock();
  receiveClockTick();
  clockTimer = setInterval(receiveClockTick, currentProfile?.intervalMs ?? DEFAULT_RECORDING.intervalMs);
};

/** Arrête le minuteur des points d'heure seule, s'il tourne. */
const stopClock = (): void => {
  if (clockTimer !== null) clearInterval(clockTimer);
  clockTimer = null;
};

/**
 * Cadence à pied mesurée sur la capture, si elle la mesurait, jointe à chaque
 * position (`gpxtpx:cad` du GPX). Sans elle, ou si le calcul échoue, les
 * positions telles quelles : la session n'est jamais bloquée par la cadence.
 * Seul l'accéléromètre est décodé ; les octets lus sont rendus aussi, gardés
 * pour le rangement. Pas de `loadSessionMotion` ici : c'est la capture entière
 * du dossier privé, décodée en partie, que personne d'autre ne lit à l'arrêt
 * (l'analyse lit le `.imu` élagué, rangé avec la session).
 */
const withMeasuredCadence = async (
  segments: LocationFix[][], sport: SportType | null, motion: MotionCapture | null
): Promise<{ segments: LocationFix[][]; bytes: Uint8Array | null }> => {
  const params = sport !== null ? getSportProfile(sport).cadence : undefined;
  if (!params || !motion) return { segments, bytes: null };
  let bytes: Uint8Array | null = null;
  try {
    bytes = await readMotionCapture(motion.path);
    const recording = bytes ? await decodeImu(bytes, { streams: ['accel'] }) : null;
    if (!recording || !recording.header.setup.cadence) return { segments, bytes };
    const series = cadenceSeries(recording, params);
    return { segments: series ? segments.map((segment) => joinCadence(segment, series)) : segments, bytes };
  } catch {
    return { segments, bytes };
  }
};

/**
 * Construit le GPX de segments, sans le ranger : le journal reste jusqu'à ce
 * qu'il soit écrit (`rangePendingSession`). Rend `null`, journal effacé, s'il y a moins de
 * deux positions au total (sans position : deux points à l'heure, FC ou non,
 * point de l'arrêt compris, lot 210 ; sans aucune FC, un intervalle du
 * minuteur hors pauses au moins) : aucune trace ne s'en tire, il n'y a rien à
 * garder.
 */
const buildPendingSession = async (
  activity: Activity | null,
  recorded: RecordedTrack,
  recovered: boolean,
  intervals: IntervalSeries[],
  marks: SessionMark[],
  motion: MotionCapture | null,
  test: SessionTest | null
): Promise<PendingSession | null> => {
  const sport = activity?.base ?? null;
  const withPositions = recordedWithPositions(sport, recorded);
  const tickMs = (activity ? effectiveRecordingProfile(activity) : DEFAULT_RECORDING).intervalMs;
  // La cadence ne se lit que s'il y a une trace à garder (`recordedSessionGpx` en décide de même, sur le même compte).
  const enough = withPositions && recorded.segments.reduce((n, s) => n + s.length, 0) >= 2;
  const measured = enough ? await withMeasuredCadence(recorded.segments, sport, motion) : { segments: recorded.segments, bytes: null };
  const gpx = recordedSessionGpx(activity, { ...recorded, segments: measured.segments }, tickMs);
  if (!gpx) {
    await recordingJournal.remove();
    await clearLoggedFixes();
    if (withPositions && motion) await removeMotionCapture(motion.path);
    return null;
  }
  return {
    ...gpx, sport, activity, recovered, canContinue: false, intervals, marks,
    motion: withPositions ? motion : null, motionBytes: measured.bytes, test, warning: null, interruptedAtMs: null, stopReason: null,
  };
};

/** Session rangée sans sa capture, par nom de fichier : de quoi la ranger de nouveau, capture comprise (`retryLeftCapture`). */
const leftSessions = new Map<string, PendingSession>();

/**
 * Range la session dans la bibliothèque, puis efface le journal et la
 * capture. Rend la session rangée, ou `null` si l'écriture échoue : la
 * session reste alors hors de la mémoire (`pending`, `rangeFailed`), journal
 * compris, et l'alerte le dit. Une capture absente : rangée sans elle. Une
 * capture qui existe mais ne se lit pas : rangée sans elle aussi, mais le
 * fichier reste sur l'appareil, jamais effacé (`SavedSession.motionLeft`).
 * Réussi, le rangement garde l'alerte de l'arrêt (capteurs incomplets), sauf
 * après un échec, dont il efface le message.
 */
const rangePendingSession = async (
  pending: PendingSession, rangedBy: SavedSession['rangedBy']
): Promise<SavedSession | null> => {
  let motion: Uint8Array | null = null;
  let unreadable: string | null = null;
  if (pending.motion) {
    try {
      motion = pending.motionBytes ?? await readMotionCapture(pending.motion.path);
    } catch (err) {
      console.warn(`Capture illisible, session rangée sans elle : ${errorMessage(err, 'erreur inconnue')}`);
      unreadable = pending.motion.path;
    }
  }
  try {
    // Le foil de l'activité au moment de l'enregistrement : le matériel du jour, pas une supposition.
    const foil = pending.activity ? effectiveFoil(pending.activity) : null;
    const { file, location } = await saveRecordedSession(
      pending.content, pending.sport, pending.activity?.id ?? null, pending.intervals, motion, pending.marks, foil, pending.test
    );
    await recordingJournal.remove();
    // Le journal du service n'a plus rien à compléter ; la notification laissée par sa garde part avec lui.
    await clearLoggedFixes();
    if (pending.motion && unreadable === null) await removeMotionCapture(pending.motion.path);
    const saved: SavedSession = {
      fileName: file ?? pending.fileName, libraryFile: file, location, content: pending.content, sport: pending.sport, activity: pending.activity,
      pointCount: pending.pointCount, recovered: pending.recovered, intervals: pending.intervals, marks: pending.marks,
      motionLeft: unreadable === null ? null : { path: unreadable, file }, rangedBy, warning: pending.warning,
      interruptedAtMs: pending.interruptedAtMs, stopReason: pending.stopReason,
    };
    if (unreadable !== null && file !== null) {
      leftSessions.set(file, pending);
      setState({ leftCaptures: [...state.leftCaptures.filter((c) => c.file !== file), { file, path: unreadable, status: 'waiting', detail: null }] });
    }
    if (pending.interruptedAtMs !== null && file !== null) {
      const atMs = pending.interruptedAtMs;
      setState({ interruptions: [...state.interruptions.filter((c) => c.file !== file), { file, atMs, reason: pending.stopReason }] });
    }
    setState({ pending: null, rangeFailed: false, saved, error: state.rangeFailed ? null : state.error });
    return saved;
  } catch (err) {
    // Résumé arrêté au délai du calcul de fond (lot 245) : rien d'illisible, le journal gardé est rangé par « Réessayer »
    // ou repris à la prochaine ouverture (`recoverOnce`).
    const failure = isTrackJobTimeout(err)
      ? "Rangement de la session trop long : réessayez, ou il sera repris à la prochaine ouverture de l'application. Rien n'est perdu, son journal reste sur l'appareil."
      : `Rangement de la session impossible : ${errorMessage(err, 'erreur inconnue')}. Rien n'est perdu, son journal reste sur l'appareil.`;
    setState({ rangeFailed: true, error: state.rangeFailed ? failure : joinMessages(state.error, failure) });
    return null;
  }
};

/** Rangement en cours (`RecorderState.analyzing`), rendu à qui le redemande ; `null` sinon. */
let ranging: Promise<SavedSession | null> | null = null;

/**
 * Lance le rangement de `pending` (`rangePendingSession`). Il appartient au module, pas à la page, qu'on peut quitter
 * et rouvrir pendant le calcul (lot 161) : un second appel pendant qu'il tourne rend la même promesse, sans en lancer
 * un autre. `analyzing` retombe à sa fin, réussie ou non.
 */
const startRanging = (pending: PendingSession, rangedBy: SavedSession['rangedBy']): Promise<SavedSession | null> => {
  if (ranging) return ranging;
  if (!state.analyzing) setState({ analyzing: true });
  const run = rangePendingSession(pending, rangedBy).finally(() => {
    ranging = null;
    setState({ analyzing: false });
  });
  ranging = run;
  return run;
};

/** Change l'état du message d'une capture laissée, s'il est toujours là. */
const setLeftCapture = (file: string, patch: Partial<LeftCapture>): void => {
  setState({ leftCaptures: state.leftCaptures.map((c) => (c.file === file ? { ...c, ...patch } : c)) });
};

/**
 * « Réessayer » du message des capteurs illisibles (lot 212) : relit la capture laissée sur l'appareil et la donne à
 * la session déjà rangée (`saveRecordedSession` : le chemin des doublons ajoute le `.imu` absent, et l'analyse
 * ouverte relit la session avec lui), puis l'efface et retire le message. Encore illisible, ou refusée : le message
 * reste et le dit, la capture aussi. Rend vrai une fois la capture rangée.
 */
export const retryLeftCapture = async (file: string): Promise<boolean> => {
  const left = state.leftCaptures.find((c) => c.file === file);
  const session = leftSessions.get(file);
  if (!left || !session || left.status === 'retrying') return false;
  setLeftCapture(file, { status: 'retrying', detail: null });
  let bytes: Uint8Array | null;
  try {
    bytes = await readMotionCapture(left.path);
  } catch (err) {
    setLeftCapture(file, { status: 'unreadable', detail: errorMessage(err, 'erreur inconnue') });
    return false;
  }
  if (!bytes) {
    setLeftCapture(file, { status: 'absent', detail: null });
    return false;
  }
  try {
    const foil = session.activity ? effectiveFoil(session.activity) : null;
    await saveRecordedSession(
      session.content, session.sport, session.activity?.id ?? null, session.intervals, bytes, session.marks, foil, session.test
    );
  } catch (err) {
    setLeftCapture(file, { status: 'failed', detail: errorMessage(err, 'erreur inconnue') });
    return false;
  }
  await removeMotionCapture(left.path).catch(() => undefined);
  leftSessions.delete(file);
  setState({ leftCaptures: state.leftCaptures.filter((c) => c.file !== file) });
  return true;
};

/**
 * Range la session hors de la mémoire : « Réessayer » après un échec d'écriture, ou « Finir » une session interrompue
 * qu'on pouvait continuer. Rend la session rangée, `null` sans session à ranger ou en échec ; sans effet pendant un
 * enregistrement ou une commande (« Continuer » en cours).
 */
export const savePendingSession = (): Promise<SavedSession | null> => {
  if (ranging) return ranging;
  const pending = state.pending;
  if (!pending || isBusy() || running) return Promise.resolve(null);
  return startRanging(pending, 'finish');
};

/**
 * « Supprimer la session » de la carte « Rangement impossible », seule suppression de l'écran de fin : une écriture qui
 * échoue toujours bloquerait sinon tout nouvel enregistrement. Efface le journal et la capture, et rend la page au
 * repos. Sans effet hors d'un échec de rangement, pendant un rangement ou une commande. Rend faux si le journal
 * n'a pas pu être effacé : la session reste alors, et l'alerte le dit.
 */
export const discardFailedSession = async (): Promise<boolean> => {
  const pending = state.pending;
  if (!pending || !state.rangeFailed || ranging || running || isBusy()) return false;
  try {
    await recordingJournal.remove();
  } catch (err) {
    setState({ error: `Session non supprimée : ${errorMessage(err, 'erreur inconnue')}. Elle reste sur l'appareil.` });
    return false;
  }
  await clearLoggedFixes();
  if (pending.motion) await removeMotionCapture(pending.motion.path).catch(() => undefined);
  setState({ pending: null, rangeFailed: false, error: null });
  return true;
};

/**
 * Options de démarrage d'une source, communes au premier démarrage, à « Continuer » et à une reprise manuelle. Pour le
 * service du téléphone (lot 232, étape 2) : la session en cours (`startedAtMs`, celui de l'en-tête du journal), ses
 * textes quand l'application est fermée, et les délais de sa veille du GPS et de sa garde, ceux du profil. La veille
 * n'y tourne que si la page veille aussi (`watchesGps`). La vraie vitesse de la garde est celle du calcul de
 * l'activité (`guardMovingSpeedMs`), sans mise à l'échelle par l'allure : rien ne la connaît encore au départ.
 */
const GUARD_STOPPED_TITLE = 'Enregistrement arrêté';
const GUARD_STOPPED_TEXT = 'Touchez pour le ranger';

/**
 * Garde du service de la ceinture seule (muscu, lot 248) : application balayée et jamais rouverte, il s'arrête de lui-même
 * au bout de `guardMaxClosedS`, comme celui de la position, avec la même notification.
 */
const beltServiceGuard = (recording: RecordingProfile): KeepAliveGuard => ({
  maxClosedS: recording.guardMaxClosedS,
  stoppedTitle: GUARD_STOPPED_TITLE,
  stoppedText: GUARD_STOPPED_TEXT,
});

const sourceOptions = (activity: Activity, recording: RecordingProfile): LocationWatchOptions => ({
  intervalMs: recording.intervalMs,
  distanceFilterM: recording.distanceFilterM,
  notificationTitle: 'Tracker enregistre',
  notificationText: `Session ${activity.name} en cours`,
  service: {
    session: startedAtMs,
    closedText: "Application fermée : l'enregistrement continue",
    gpsLostTitle: 'GPS perdu',
    stoppedTitle: GUARD_STOPPED_TITLE,
    stoppedText: GUARD_STOPPED_TEXT,
    gpsLostDelayS: watchesGps(recording, true) ? recording.gpsLostDelayS : 0,
    gpsLostRearmS: recording.gpsLostRearmS,
    guardStillRadiusM: recording.guardStillRadiusM,
    guardStillDelayS: recording.guardStillDelayS,
    guardMaxClosedS: recording.guardMaxClosedS,
    guardMovingSpeedMs: guardMovingSpeedMs(getSportProfile(activity.base)),
    guardMovingHoldS: recording.guardMovingHoldS,
  },
});

const isBusy = (): boolean => state.status !== 'idle';

/** Commande en cours (démarrage, pause, reprise, arrêt), levée à sa fin ; `null` sans commande. */
let running: Promise<void> | null = null;

/** Lance la commande en prenant la place de la commande en cours, rendue à sa fin, même en échec. */
const runCommand = (command: () => Promise<void>): Promise<void> => {
  let release!: () => void;
  const run = new Promise<void>((resolve) => {
    release = resolve;
  });
  running = run;
  return (async () => {
    try {
      await command();
    } finally {
      if (running === run) running = null;
      release();
    }
  })();
};

/** Démarrage, pause ou reprise : un appel pendant une autre commande (double appui) est ignoré. */
const exclusive = <A extends unknown[]>(command: (...args: A) => Promise<void>) => async (...args: A): Promise<void> => {
  if (running) return;
  await runCommand(() => command(...args));
};

/**
 * Arrêt : attend la commande en cours (pause ou reprise lancée juste avant),
 * puis prend la place ; une pause ou une reprise demandée pendant l'arrêt est
 * ignorée. Sans cela, une pause finie après l'arrêt reposerait « en pause »,
 * ou une reprise relancerait le GPS d'une session déjà arrêtée.
 */
const afterCurrent = <A extends unknown[]>(command: (...args: A) => Promise<void>) => async (...args: A): Promise<void> => {
  while (running) await running;
  await runCommand(() => command(...args));
};

/** Vrai tant qu'un enregistrement est en cours : la touche retour ne doit pas fermer l'application. */
export const isRecordingActive = (): boolean => isBusy();

/**
 * Ce qu'est devenu le journal laissé par une session interrompue :
 * `free` : rien à reprendre, session reprise, rangée ou remise en attente ; `setAside` :
 * journal illisible (ou session impossible à reconstruire) mis de côté, et
 * dit ; `blocked` : journal illisible resté en place, qu'aucun départ ne doit
 * écraser.
 */
export type JournalRecovery = 'free' | 'setAside' | 'blocked';

/**
 * Met de côté le journal d'une session interrompue qui ne se reprend pas,
 * sous un autre nom dans le dossier privé de l'application, et le dit : un
 * nouvel enregistrement peut démarrer sans l'écraser. Il est retenté au
 * lancement suivant (`hooks/setAsideJournals.ts`), ou copié dans le dossier
 * mémoire s'il reste illisible. `why` : ce qui n'a pas marché, en clair.
 */
const setJournalAside = async (why: string): Promise<JournalRecovery> => {
  try {
    const name = await recordingJournal.setAside();
    setState({
      error: `${why} : son journal est mis de côté (${name}), un nouvel enregistrement peut démarrer. Il sera repris au prochain `
        + `lancement de l'application, ou rendu dans le dossier mémoire (sous-dossier ${JOURNALS_DIR}) s'il reste illisible.`,
    });
    return 'setAside';
  } catch (err) {
    setState({
      error: `${why}, et son journal n'a pas pu être mis de côté (${errorMessage(err, 'erreur inconnue')}) : `
        + "aucun enregistrement ne démarre, pour ne pas l'écraser. Relancez l'application.",
    });
    return 'blocked';
  }
};

/** Calcul et activité d'un journal relu (`journalSessionActivity`) ; `null` sans calcul lisible. */
const journalSession = (parsed: ParsedJournal): { sport: SportType; activity: Activity } | null => {
  const activity = journalSessionActivity(parsed, readStoredActivities());
  return activity && { sport: activity.base, activity };
};

/** Ce que `recoveryDecision` lit d'un journal, et le délai de l'offre de « Continuer ». */
const recoveryFactsOf = (parsed: ParsedJournal): { journal: RecoveryJournal; offerMaxAgeS: number } => {
  const session = journalSession(parsed);
  return {
    journal: {
      hasHeader: parsed.header !== null,
      stopped: parsed.stoppedAtMs !== null,
      lastLineMs: parsed.lastLineMs,
      withPositions: session === null || hasPositions(session.sport),
    },
    offerMaxAgeS: (session ? effectiveRecordingProfile(session.activity) : DEFAULT_RECORDING).resumeOfferMaxAgeS,
  };
};

/** Journal de la page complété de ce que le service de position a reçu sans elle (`catchUpJournal`). */
interface CaughtUpJournal {
  /** Texte du journal tel qu'il est maintenant sur le disque, lignes rattrapées comprises. */
  text: string;
  parsed: ParsedJournal;
  catchUp: NativeCatchUp;
}

/** Réglages du rattrapage : pause automatique et calage du GPS de l'activité, trou de trace de son calcul. */
const catchUpSettingsOf = (activity: Activity): CatchUpSettings => {
  const { autoPauseSpeedMs, autoPauseDelayS, settleAccuracyM, settleMinWaitS, settleMaxWaitS } = effectiveRecordingProfile(activity);
  return { autoPauseSpeedMs, autoPauseDelayS, settleAccuracyM, settleMinWaitS, settleMaxWaitS, maxGapS: getSportProfile(activity.base).maxGapS };
};

/** Sans activité à positions, rien n'est rattrapé : ces réglages ne sont alors lus par personne. */
const NO_CATCH_UP: CatchUpSettings = { autoPauseSpeedMs: 0, autoPauseDelayS: 0, settleAccuracyM: 0, settleMinWaitS: 0, settleMaxWaitS: 0, maxGapS: 0 };

const lastFixMsOf = (list: ReadonlyArray<LocationFix>): number | null => (list.length > 0 ? list[list.length - 1].timeMs : null);

/**
 * Complète le journal de la page des positions que le service du téléphone a écrites et qu'elle n'a pas (lot 232,
 * étape 2) : celles reçues application fermée, moteur de rendu tombé, ou messages calés écran éteint. Les lignes sont
 * ajoutées au fichier, puis le journal est relu tel qu'il sera relu plus tard. Sans journal du service (navigateur,
 * rejeu, autre session, fichier illisible), ou pour une session sans position (muscu, FC de nuit, que le service ne
 * suit pas), rien n'est ajouté et la coupure reste une frontière de segment. Rejoué, il n'ajoute plus rien. Une
 * écriture en échec n'est que consignée : la session en mémoire est complète, et le journal du service reste là pour
 * une prochaine fois.
 */
const catchUpJournal = async (text: string, parsed: ParsedJournal, activity: Activity | null): Promise<CaughtUpJournal> => {
  const follows = activity !== null && hasPositions(activity.base);
  let log: NativeLog | null = null;
  if (follows && parsed.header !== null) {
    try {
      log = parseNativeLog(await readLoggedFixes(lastFixMsOf(parsed.fixes)));
    } catch (err) {
      console.warn(`[reprise] journal du service illisible : ${errorMessage(err, 'erreur inconnue')}`);
    }
  }
  const catchUp = catchUpFromNativeLog(parsed, log, follows && activity !== null ? catchUpSettingsOf(activity) : NO_CATCH_UP);
  if (catchUp.lines.length === 0) return { text, parsed, catchUp };
  const completed = withCaughtUpLines(text, catchUp.lines);
  try {
    await recordingJournal.append(completed.slice(text.length));
  } catch (err) {
    console.warn(`[reprise] positions rattrapées non écrites au journal : ${errorMessage(err, 'erreur inconnue')}`);
  }
  console.info(`[reprise] ${catchUp.keptCount} positions rattrapées du journal du service`);
  return { text: completed, parsed: parseJournal(completed), catchUp };
};

/**
 * À l'arrêt, service arrêté et son journal fermé : si le service a écrit des positions que la page n'a jamais
 * reçues (messages calés écran éteint), le journal en est complété et la trace entière est rendue, en segments.
 * `null` quand la page a tout reçu, ou que rien ne se rattrape : la trace en mémoire fait alors foi, comme toujours.
 */
const segmentsCaughtUpAtStop = async (activity: Activity): Promise<LocationFix[][] | null> => {
  try {
    const log = parseNativeLog(await readLoggedFixes(lastFixMsOf(fixes)));
    if (log === null || log.session !== startedAtMs) return null;
    const receivedMs = lastReceivedMs;
    if (!log.entries.some((entry) => entry.kind === 'fix' && isNewerFix(receivedMs, roundFix(entry.fix)))) return null;
    // Ce qui attend encore d'être écrit (le point de l'arrêt) va au journal d'abord : il est relu tel qu'il est.
    await flushJournal();
    const text = await recordingJournal.read();
    if (text === null) return null;
    const { parsed, catchUp } = await catchUpJournal(text, parseJournal(text), activity);
    // Jamais moins que la mémoire : un journal en retard d'une écriture ne lui fait rien perdre.
    if (catchUp.lines.length === 0 || parsed.fixes.length < fixes.length) return null;
    return splitIntoSegments(parsed.fixes, parsed.breaks);
  } catch (err) {
    console.warn(`[arrêt] rattrapage impossible, la trace reçue est gardée : ${errorMessage(err, 'erreur inconnue')}`);
    return null;
  }
};

/**
 * Retient l'heure sous laquelle une position reçue est une redélivrance : la plus tardive de ce que le rattrapage a
 * lu du journal du service, gardé ou non, et de la dernière position gardée. Les positions d'une pause manuelle,
 * que le service a écrites sans que rien n'en soit gardé, ne reviennent ainsi ni par l'écoute ni à l'arrêt.
 */
const markCaughtUp = (catchUp: NativeCatchUp): void => {
  const known = [catchUp.phase.lastReceivedMs, catchUp.caughtUpToMs, lastFixMsOf(fixes)].filter((ms): ms is number => ms !== null);
  lastReceivedMs = known.length > 0 ? Math.max(...known) : null;
};

/**
 * Pose dans la session ce que le rattrapage dit de sa suite : frontière de segment à venir, ancre de la pause
 * automatique, calage du GPS en cours, heure de la dernière position connue (`markCaughtUp`). Rend la pause en cours,
 * manuelle ou automatique, pour l'état.
 */
const applyCatchUpPhase = (catchUp: NativeCatchUp): Pick<RecorderState, 'pausedReason' | 'pauseClock'> => {
  const { phase } = catchUp;
  pendingBreak = phase.pendingBreak;
  manualBreakAutoPartMs = phase.manualBreakAutoPartMs;
  belowSinceMs = phase.belowSinceMs;
  // Calage du GPS en cours pendant la fermeture : la réception en direct le poursuit depuis la même première position.
  settleFirstMs = phase.settleFirstMs;
  markCaughtUp(catchUp);
  if (phase.manualPause) {
    return { pausedReason: 'manual', pauseClock: { sinceMs: phase.manualPause.atMs - phase.manualPause.autoPartMs, frozenAtMs: phase.manualPause.atMs } };
  }
  if (phase.autoPausedSinceMs !== null) return { pausedReason: 'auto', pauseClock: { sinceMs: phase.autoPausedSinceMs, frozenAtMs: null } };
  return { pausedReason: null, pauseClock: null };
};

/** Arrête ce qui peut tourner encore sans personne pour l'écouter : GPS, ceinture, minuteurs des veilles et bips d'approche. */
const stopOrphans = async (): Promise<void> => {
  await stopOrphanedDeviceLocation();
  await releaseOrphanedBelt();
  await stopBeltKeepAlive();
  await disarmGpsWatch().catch(() => {});
  await disarmBeltWatch().catch(() => {});
  await getBeeper().stop().catch(() => {});
};

/** Remet l'enregistreur au repos, sans rien écrire : une reprise qui n'a pas abouti laisse son journal intact. */
const abandonResume = async (): Promise<void> => {
  const stop = stopSource;
  stopSource = null;
  await stop?.().catch(() => undefined);
  releaseRecordingBelt();
  stopGpsWatch();
  stopClock();
  currentSource = null;
  currentProfile = null;
  heartOnly = false;
  withoutBelt = false;
  resumedSession = false;
  fixes = [];
  segmentBreaks = [];
  heartFixes = [];
  heartBreaks = [];
  pauseFixes = [];
  resetSettle();
  pendingLines = '';
  intervalRuns = new Map();
  marks = [];
  currentTest = null;
  setState({
    status: 'idle', resuming: false, sport: null, activity: null, sourceLabel: null, pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks: [], stats: EMPTY_RECORDING_STATS, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: false, locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });
};

/** Source d'une session sans position, dans la ligne d'état : la ceinture, ou sans elle le chronomètre (lot 210). */
const heartSourceLabel = (withBelt: boolean): string => (withBelt ? 'Ceinture cardio' : 'Chronomètre');

/**
 * Remet en mémoire la session d'un journal relu et passe en `starting`, `resuming` : les abonnés rejouent leurs
 * guidages sur ces positions. Le journal n'est jamais récrit, seulement complété, et le saut de ligne d'abord écrit
 * le protège d'une dernière ligne tronquée par la coupure ; la dernière position fait écarter ses redélivrances.
 */
/**
 * Points et segments d'un journal relu, posés dans la session ; rend ses statistiques. Une position rattrapée du
 * journal du service y entre comme les autres : sans fréquence cardiaque, sans bip ni veille.
 */
const loadPointsFromJournal = (parsed: ParsedJournal, withPositions: boolean): RecordingStats => {
  const list = withPositions ? parsed.fixes : parsed.heartFixes;
  fixes = parsed.fixes;
  segmentBreaks = parsed.breaks;
  heartFixes = parsed.heartFixes;
  heartBreaks = parsed.heartBreaks;
  const last = list[list.length - 1] ?? null;
  lastReceivedMs = last?.timeMs ?? null;
  lastReceivedFix = fixes[fixes.length - 1] ?? null;
  // Un repère posé avant la position suivante suit le temps écoulé depuis la dernière, trou compris.
  lastReceivedAtMs = lastReceivedFix?.timeMs ?? null;
  return rebuildRecordingStats(
    list,
    parsed.manualBreaks.map((b) => ({ index: withPositions ? b.fixIndex : b.heartIndex, autoPartMs: b.autoPartMs }))
  );
};

const restoreFromJournal = (parsed: ParsedJournal, activity: Activity, source: LocationSource | null): void => {
  const withPositions = hasPositions(activity.base);
  resetSession({ withPositions, source: withPositions ? source : null, profile: effectiveRecordingProfile(activity), startedAtMs: parsed.header?.startedAtMs ?? Date.now() });
  pendingLines = '\n';
  const stats = loadPointsFromJournal(parsed, withPositions);
  intervalRuns = new Map(parsed.intervalRuns.map((run) => [run.startedAtMs, run]));
  marks = parsed.marks;
  currentTest = parsed.test;
  resumedSession = true;
  // Muscu partie sans la ceinture : ses points d'heure seule reprennent (lot 210).
  withoutBelt = !withPositions && parsed.header?.withoutBelt === true;
  setState({
    status: 'starting', resuming: true, sport: activity.base, activity, sourceLabel: withPositions ? source?.label ?? null : heartSourceLabel(!withoutBelt), pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks, stats, pending: null, rangeFailed: false, saved: null, error: null, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: withPositions, locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });
};

/**
 * Relance la capture d'une session reprise après une coupure, quand elle ne tourne plus : son fichier est complété
 * (`continueMotionCapture`). `paused` : la session est en pause manuelle, la capture aussi. Un échec est ajouté aux
 * messages déjà là, et la reprise continue sans elle ; ce qu'elle a mesuré avant reste dans son fichier, retrouvé à
 * l'arrêt (`resumedSession`).
 */
const continueCapture = async (setup: MotionSetup, paused: boolean): Promise<void> => {
  try {
    await continueMotionCapture(startedAtMs, setup);
  } catch (err) {
    const kept = await findMotionCapture(startedAtMs).catch(() => null);
    const why = kept ? CAPTURE_NOT_RESUMED
      : `Mesure des capteurs impossible : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.`;
    setState({ error: joinMessages(state.error, why) });
    return;
  }
  setState({ measuringMotion: true, motionSetup: setup });
  if (paused) await pauseMotionCapture().catch(() => setState({ error: joinMessages(state.error, SENSORS_PAUSE_ERROR) }));
};

/**
 * Vrai si la ceinture mesurait avant la coupure : des positions du journal portent sa FC, et l'utilisateur n'a pas
 * cessé de la chercher en route.
 */
const beltMeasuredBeforeCut = (parsed: ParsedJournal): boolean =>
  !parsed.beltStopped && parsed.fixes.some((fix) => fix.heartRateBpm !== undefined);

/**
 * Veille d'une ceinture redemandée après une coupure, juste après `takeBeltOrWarn`. Si elle mesurait avant la
 * coupure, elle est veillée comme déjà jointe : sans mesure pendant `beltLostDelayS`, l'alerte de FC perdue part, son
 * compris, et l'enregistrement continue. Sinon, la règle d'un départ : rien avant sa première mesure. `paused` : la
 * session est en pause manuelle, la veille attend la reprise manuelle.
 */
const watchResumedBelt = (parsed: ParsedJournal, paused: boolean): void => {
  if (!beltWatchOn || currentProfile === null) return;
  if (beltMeasuredBeforeCut(parsed)) {
    const armed = gpsWatchOnFix(beltWatch, Date.now(), beltWatchSettings(currentProfile));
    applyBeltWatch(paused ? gpsWatchOnPause(armed.state) : armed);
  } else if (paused) {
    applyBeltWatch(gpsWatchOnPause(beltWatch));
  }
};

/**
 * Reprise silencieuse : un service de l'enregistrement a survécu à la page (moteur de rendu tombé ; sur le téléphone,
 * application balayée puis rouverte, lot 232 étape 2). Il n'est jamais relancé. Session à positions : le journal est
 * d'abord complété de ce que le service de position a reçu sans la page (`catchUpJournal`) ; la session revient
 * entière, sans frontière de segment tant que son journal est continu, pauses manuelle et automatique comprises, et
 * le calage du GPS au départ suit son cours. Capture et ceinture sont rebranchées telles qu'elles tournent (une
 * ceinture que le téléphone ne tient plus est redemandée, une capture qui ne tourne plus est relancée en complétant son
 * fichier). Puis la page écoute de nouveau le service, en tampon, relit la fin de son journal, et vide son tampon : une
 * position arrivée pendant cette relecture n'est ni perdue ni doublée. Session sans position (muscu) : la ceinture et
 * le chronomètre reprennent, le point suivant ouvre un segment. Faux, enregistreur au repos, si un maillon manque, ou
 * si la garde du service l'a arrêtée entre-temps : la session passe alors en attente, où le rattrapage est refait.
 */
const resumeSilently = async (text: string, read: ParsedJournal, activity: Activity): Promise<boolean> => {
  const sport = activity.base;
  const withPositions = hasPositions(sport);
  try {
    const first = withPositions ? await catchUpJournal(text, read, activity) : null;
    // Arrêté par sa garde entre-temps : plus rien à rejoindre, la session se range.
    if (first?.catchUp.guardStop) throw new Error('enregistrement arrêté par la garde du service');
    const parsed = first?.parsed ?? read;
    restoreFromJournal(parsed, activity, withPositions ? deviceLocationSource() : null);
    let pause: Pick<RecorderState, 'pausedReason' | 'pauseClock'>;
    if (first) pause = applyCatchUpPhase(first.catchUp);
    else {
      const phase = resumedPhase(parsed);
      pendingBreak = phase.pendingBreak;
      manualBreakAutoPartMs = phase.manualBreakAutoPartMs;
      pause = { pausedReason: phase.pauseClock ? 'manual' : null, pauseClock: phase.pauseClock };
    }
    // Une pause manuelle ne s'ouvre ni ne se lève sans la page : celle-ci vaut jusqu'au bout de la reprise.
    const manualPaused = pause.pausedReason === 'manual';
    // Capteurs et ceinture ne valent pas la trace : leur lecture en échec ne fait pas renoncer à la reprise.
    const capture = await runningMotionCapture().catch(() => null);
    const ours = capture?.path === motionCapturePath(startedAtMs) ? capture : null;
    // Celle d'une autre session n'a rien à faire là.
    if (capture && !ours) await stopMotionCapture().catch(() => null);
    else if (ours) {
      setState({ measuringMotion: true, motionSetup: ours.setup });
      // Un ordre de pause ou de reprise perdu avec la page : la capture suit la session.
      if (manualPaused && ours.listening) await pauseMotionCapture().catch(() => setState({ error: SENSORS_PAUSE_ERROR }));
      if (!manualPaused && !ours.listening) await resumeMotionCapture().catch(() => setState({ error: SENSORS_RESUME_ERROR }));
    }
    const beltMaxAgeS = getSportProfile(sport).heartRate.maxAgeS;
    // Ceinture reprise telle quelle (liaison tenue par le téléphone), ou prise d'office en muscu : sa veille repart
    // comme avant la chute. Sinon, une ceinture redemandée est veillée selon ce qu'elle mesurait (`watchResumedBelt`).
    let beltRewired = false;
    // Muscu partie sans la ceinture (lot 210) : aucune à reprendre, le minuteur repart plus bas.
    // Retenue pour « Réessayer » et « Reprendre la ceinture » (lot 232), même cessée d'être cherchée en route.
    if (withPositions && parsed.header?.belt) rememberRecordingBelt(parsed.header.belt, beltMaxAgeS, parsed.beltStopped);
    if (!withoutBelt) {
      const release = await adoptBelt(RECORDING_BELT_HOLDER).catch(() => null);
      if (release) {
        wireBelt(release, beltMaxAgeS, true);
        beltRewired = true;
      } else if (!withPositions) {
        const belt = savedBelt();
        if (belt === null) throw new Error('ceinture introuvable');
        await takeBelt(belt, beltMaxAgeS);
        beltRewired = true;
      } else if (parsed.header?.belt && !parsed.beltStopped) {
        // Le téléphone ne tient plus la liaison (greffon neuf) : la ceinture du départ est redemandée, sauf si
        // l'utilisateur a cessé de la chercher en route. Un refus est dit, et la reprise continue sans elle.
        await takeBeltOrWarn(parsed.header.belt, beltMaxAgeS);
      }
    }
    // La capture du départ ne tourne plus (fermée avec l'activité) : relancée en complétant son fichier, après la
    // ceinture, dont le refus remplace les messages. Un journal d'avant, qui ne la porte pas, la laisse arrêtée.
    if (!ours && parsed.header?.motion) await continueCapture(parsed.header.motion, manualPaused);
    // La page écoute de nouveau : le service la sait revenue. Ses positions attendent dans un tampon, le temps de
    // relire ce qu'il a écrit pendant que capteurs et ceinture se rebranchaient.
    const buffered: LocationFix[] = [];
    let live = false;
    let lastLineMs = parsed.lastLineMs;
    if (first) {
      stopSource = await attachDeviceLocation((fix) => {
        if (live) receiveFix(fix);
        else buffered.push(fix);
      }, onSourceError, onSourceLocationOn);
      // Le journal est relu tel qu'il est sur le disque, lignes de la ceinture comprises.
      await flushJournal();
      const textNow = (await recordingJournal.read()) ?? first.text;
      const second = await catchUpJournal(textNow, parseJournal(textNow), activity);
      if (second.catchUp.guardStop) throw new Error('enregistrement arrêté par la garde du service');
      if (second.catchUp.lines.length > 0) setState({ stats: loadPointsFromJournal(second.parsed, true) });
      pause = applyCatchUpPhase(second.catchUp);
      lastLineMs = second.parsed.lastLineMs;
    }
    setState({ status: pause.pauseClock ? 'paused' : 'recording', resuming: false, landOnRecording: true, ...pause });
    // Hors pause, le premier point ouvre le segment neuf ; en pause, il attend la reprise.
    if (withoutBelt) startClock();
    if (gpsWatchOn && currentProfile) {
      // Rien n'est dû avant une position, mais le service peut se taire dès maintenant : le minuteur repart d'ici.
      const armedStep = gpsWatchOnFix(START_GPS_WATCH, Date.now(), currentProfile);
      applyGpsWatch(manualPaused ? gpsWatchOnPause(armedStep.state) : armedStep);
    }
    if (beltRewired && beltWatchOn && currentProfile) {
      // Comme le GPS : le minuteur de la page tombée est repris par une veille qui saura lire son échéance.
      const armedBelt = gpsWatchOnFix(START_GPS_WATCH, Date.now(), beltWatchSettings(currentProfile));
      applyBeltWatch(manualPaused ? gpsWatchOnPause(armedBelt.state) : armedBelt);
    } else {
      // Une ceinture redemandée est veillée dès maintenant si elle mesurait avant la coupure, sinon dès sa première
      // mesure ; jamais pendant la pause manuelle : sa veille l'attend, et la reprise manuelle la rend.
      watchResumedBelt(parsed, manualPaused);
    }
    if (first) {
      // Tampon vidé d'un trait, puis l'écoute passe en direct : ce que la relecture a déjà pris est écarté par son heure.
      live = true;
      for (const fix of buffered) receiveFix(fix);
      // Un ordre de pause perdu avec la page : le service suit la session, à l'heure que porte le journal.
      const service = await deviceLocationState().catch(() => null);
      if (service?.running && service.paused !== manualPaused) {
        await tellSourcePaused(manualPaused, (manualPaused ? state.pauseClock?.frozenAtMs : lastLineMs) ?? Date.now());
      }
    }
    console.info(`[reprise] enregistrement repris seul, service resté en route : ${fixes.length || heartFixes.length} points relus`);
    return true;
  } catch (err) {
    console.warn(`[reprise] impossible, la session retourne en attente : ${errorMessage(err, 'erreur inconnue')}`);
    await abandonResume();
    return false;
  }
};

/**
 * La reprise tient la place des commandes, comme un départ : « Arrêter » attend sa fin (`afterCurrent`), pour trouver la
 * session reprise, journal et service rebranchés ; une pause ou un second départ sont ignorés (`exclusive`). Appelée
 * depuis un départ, qui tient déjà cette place, elle ne la reprend pas : il la rendrait trop tôt.
 */
const resumeHoldingCommands = async (text: string, parsed: ParsedJournal, activity: Activity): Promise<boolean> => {
  if (running) return resumeSilently(text, parsed, activity);
  let resumed = false;
  await runCommand(async () => {
    resumed = await resumeSilently(text, parsed, activity);
  });
  return resumed;
};

/** Reprise en cours : un départ qui arrive pendant celle du lancement l'attend, au lieu de la doubler. */
let recovering: Promise<JournalRecovery> | null = null;

/**
 * Session en attente reconstruite d'un journal relu, complété du rattrapage : points, repères (comptés depuis le plus
 * tôt du départ et du premier point), séances du compteur et test coupé, capture retrouvée ; `null` s'il n'y a rien à
 * garder (journal effacé). Ni en-tête ni changement lisibles : aucun calcul deviné, rangée « à classer ».
 */
const recoveredPending = async (parsed: ParsedJournal, activity: Activity | null, motion: MotionCapture | null): Promise<PendingSession | null> => {
  const recorded: RecordedTrack = {
    segments: splitIntoSegments(parsed.fixes, parsed.breaks),
    heart: splitIntoSegments(parsed.heartFixes, parsed.heartBreaks),
  };
  const { intervals, marks: recoveredMarks, test } = journalExtras(parsed, recordedWithPositions(activity?.base ?? null, recorded));
  return buildPendingSession(activity, recorded, true, intervals, recoveredMarks, motion, test);
};

/**
 * Range d'office une session interrompue qui ne continue plus, sans mener à Enregistrer ni ouvrir l'analyse (lot 212).
 * Coupée par le téléphone, ou arrêtée seule par la garde du service (pas par « Arrêter ») : sa carte de fin et son
 * analyse disent l'heure de l'arrêt, et sa raison.
 */
const rangeInterrupted = async (pending: PendingSession, parsed: ParsedJournal, guardStop: NativeCatchUp['guardStop']): Promise<void> => {
  const ranged: PendingSession = {
    ...pending, canContinue: false, interruptedAtMs: interruptedAtMs(parsed, guardStop), stopReason: guardStop?.reason ?? null,
  };
  setState({ pending: ranged, rangeFailed: false, analyzing: true, saved: null, error: null, landOnRecording: false });
  await startRanging(ranged, 'recovery');
};

const recoverOnce = async (): Promise<JournalRecovery> => {
  if (isBusy() || state.pending) return 'free';
  let text: string | null;
  try {
    text = await recordingJournal.read();
  } catch (err) {
    // Lus quand même : la page répond ainsi au téléphone, qui ne la recharge plus (`MainActivity.pageAnswered`).
    await readRecoveryServices(null);
    await stopOrphans();
    return setJournalAside(`Session interrompue illisible (${errorMessage(err, 'erreur inconnue')})`);
  }
  const nowMs = Date.now();
  if (text === null) {
    // Un service sans journal : rien à reprendre, et son propre journal n'a plus de session à compléter.
    const services: RecoveryServices = await readRecoveryServices(null);
    if (recoveryDecision({ journal: null, services, nowMs, offerMaxAgeS: 0 }) === 'stopServices') await stopOrphans();
    await clearLoggedFixes();
    return 'free';
  }
  const read = parseJournal(text);
  const session = journalSession(read);
  // Le service de position ne compte que s'il enregistre la session de ce journal.
  const services: RecoveryServices = await readRecoveryServices(read.header?.startedAtMs ?? null);
  if (recoveryDecision({ ...recoveryFactsOf(read), services, nowMs }) === 'resume' && session) {
    if (await resumeHoldingCommands(text, read, session.activity)) return 'free';
    // La reprise manquée a pu compléter le journal : il est relu tel qu'il est.
    text = (await recordingJournal.read().catch(() => null)) ?? text;
  }
  // Le service est arrêté d'abord : son journal, fermé, se relit en entier.
  await stopOrphans();
  // Capture restée ouverte après un rechargement de la page : fermée, elle attend avec la session.
  const orphan = await stopMotionCapture().catch(() => null);
  try {
    // Ce que le service a reçu sans la page, jusqu'à sa mort ou son arrêt par la garde, entre dans la session.
    const { parsed, catchUp } = await catchUpJournal(text, parseJournal(text), session?.activity ?? null);
    const { header } = parsed;
    const motion = header ? (orphan?.path.endsWith(`/${header.startedAtMs}.imu`) ? orphan : await findMotionCapture(header.startedAtMs)) : null;
    const pending = await recoveredPending(parsed, session?.activity ?? null, motion);
    // Services arrêtés à présent : seul l'âge du journal complété décide, reprise échouée comprise. Arrêtée par la
    // garde, la session porte une ligne `stop` : elle se range sans « Continuer ».
    const canContinue = recoveryDecision({ ...recoveryFactsOf(parsed), services: NO_RECOVERY_SERVICES, nowMs }) === 'offer';
    if (!pending) return 'free';
    if (canContinue) {
      // Pas rangée : rangée puis continuée, elle passerait pour un doublon d'elle-même (même instant de départ).
      // « Continuer l'enregistrement » est sur la page Enregistrer : y mener, sinon l'offre reste invisible depuis l'accueil.
      setState({ pending: { ...pending, canContinue }, rangeFailed: false, saved: null, error: null, landOnRecording: true });
      return 'free';
    }
    await rangeInterrupted(pending, parsed, catchUp.guardStop);
    return 'free';
  } catch (err) {
    return setJournalAside(`Session interrompue non récupérée (${errorMessage(err, 'erreur inconnue')})`);
  }
};

/**
 * Reprend un enregistrement que l'application n'a pas vu se conclure : relit le journal et, selon les services
 * encore vivants et son âge (`recoveryDecision`), reprend la session seule, la remet en attente avec « Continuer »,
 * ou la range d'office (lot 212). À appeler au démarrage de l'application. Un journal présent mais illisible, ou dont la session ne
 * se reconstruit pas, n'est jamais pris pour absent : il est mis de côté (`setJournalAside`), jamais écrasé par le
 * départ suivant. Idempotent : un second appel pendant le premier le rejoint.
 */
export const recoverInterruptedRecording = (): Promise<JournalRecovery> => {
  recovering ??= recoverOnce().finally(() => {
    recovering = null;
  });
  return recovering;
};

/** L'application est revenue sur Enregistrer après une reprise silencieuse. */
export const acknowledgeRecordingLanding = (): void => {
  if (state.landOnRecording) setState({ landOnRecording: false });
};

/** Test relu du journal ou tenu à jour, pour le guidage repris (`useFitnessTest`) ; `null` sans test. */
export const getRecordedTest = (): SessionTest | null => currentTest;

/** Prend la ceinture pour l'enregistrement et suit ses mesures dans l'état. */
const takeBelt = async (belt: HeartRateBelt, maxAgeS: number): Promise<void> => {
  wireBelt(await holdBelt(RECORDING_BELT_HOLDER, belt), maxAgeS);
};

/**
 * Ceinture demandée par la session et son écart toléré, gardés même quand elle est rendue (injoignable, plus
 * cherchée) : « Réessayer » et « Reprendre la ceinture » la redemandent (lot 232). `null` si la session n'en a pas.
 */
let recordingBelt: { belt: HeartRateBelt; maxAgeS: number } | null = null;
/** Message de la ceinture injoignable affiché dans l'alerte, retiré seul à la reprise ou à l'abandon ; `null` sinon. */
let beltError: string | null = null;
/** Numéro du dernier essai ou de la dernière reprise de la ceinture : seul le plus récent éteint « nouvelle tentative… ». */
let beltAttempt = 0;
/** Prise de la ceinture par « Reprendre la ceinture » en cours, `null` sinon : un départ attend sa fin. */
let beltTaking: Promise<unknown> | null = null;

/** Message d'une ceinture injoignable, l'enregistrement continuant sans elle. */
const beltUnreachableError = (err: unknown): string =>
  `Ceinture cardio injoignable : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.`;

/**
 * Retient la ceinture demandée par la session, même rendue ensuite : « Réessayer » et « Reprendre la ceinture » la
 * redemandent. `stopped` : l'utilisateur avait cessé de la chercher (journal relu), la page propose de la reprendre.
 */
const rememberRecordingBelt = (belt: HeartRateBelt, maxAgeS: number, stopped = false): void => {
  recordingBelt = { belt, maxAgeS };
  if (stopped) setState({ beltAside: 'stopped' });
};

/**
 * Prend la ceinture comme `takeBelt`, sans jamais lever : si elle ne répond pas, elle est rendue, la tuile BPM
 * retirée, et l'alerte le dit. L'enregistrement, départ ou reprise, continue sans elle ; la ceinture reste retenue
 * pour « Réessayer » (lot 232).
 */
const takeBeltOrWarn = async (belt: HeartRateBelt, maxAgeS: number): Promise<void> => {
  rememberRecordingBelt(belt, maxAgeS);
  beltError = null;
  try {
    await takeBelt(belt, maxAgeS);
  } catch (err) {
    releaseRecordingBelt();
    beltError = beltUnreachableError(err);
    setState({ heartRate: null, beltAside: 'failed', error: beltError });
  }
};

/** L'alerte sans le message de la ceinture injoignable : ce qu'elle disait par ailleurs est gardé ; `null` s'il ne reste rien. */
const withoutBeltError = (error: string | null): string | null => {
  const message = beltError;
  if (error === null || message === null) return error;
  const rest = error.replace(` ${message}`, '').replace(message, '').trim();
  return rest === '' ? null : rest;
};

/** Écrit une ligne de la ceinture au journal, tout de suite. */
const journalBelt = (what: JournalBeltEvent): void => {
  pendingLines += journalBeltLine(Date.now(), what);
  void flushJournal();
};

/**
 * « Reprendre la ceinture » (lot 232), après l'avoir laissée (injoignable, ou plus cherchée) : la ceinture de la
 * session est redemandée, le message de la ceinture injoignable retiré, et la veille de la FC repart de zéro, comme au
 * départ (rien avant la première mesure ; en pause manuelle, elle attend la reprise). En échec, le nouveau message
 * remplace l'ancien. Le journal le dit (`'asked'`) : une reprise après une chute de la page la redemande de nouveau.
 * Hors de la file des commandes : la prise peut durer (connexion, fenêtre d'autorisation du Bluetooth), et Pause,
 * Reprendre ou Arrêter passent pendant ce temps. Un « Arrêter de chercher » ou un arrêt appuyés pendant la prise
 * l'emportent : la ceinture prise ensuite est rendue aussitôt, sans tuile, et un échec ne ramène ni le message ni la
 * proposition de réessayer ; un départ suivant attend la fin de la prise (`beltTaking`), pour ne pas se faire rendre
 * sa ceinture par elle. Sans effet sur une session sans position (muscu), qui garde sa ceinture.
 */
export const retakeRecordingBelt = async (): Promise<void> => {
  const asked = recordingBelt;
  if (asked === null || heartOnly || !recordingNow() || state.beltRetrying) return;
  const mine = ++beltAttempt;
  releaseRecordingBelt();
  journalBelt('asked');
  setState({ beltRetrying: true, beltLost: false, error: withoutBeltError(withoutBeltLost(state.error)) });
  beltError = null;
  const taking = holdBelt(RECORDING_BELT_HOLDER, asked.belt);
  beltTaking = taking;
  try {
    const release = await taking;
    if (beltAttempt !== mine || !recordingNow()) {
      // Abandonnée ou session arrêtée pendant la prise : l'abandon tient, la ceinture est rendue sans être suivie.
      release();
      if (beltAttempt === mine && recordingNow()) setState({ heartRate: null });
      return;
    }
    wireBelt(release, asked.maxAgeS);
    if (state.pausedReason === 'manual') applyBeltWatch(gpsWatchOnPause(beltWatch));
    setState({ beltAside: null });
  } catch (err) {
    if (beltAttempt !== mine || !recordingNow()) return;
    journalBelt('failed');
    beltError = beltUnreachableError(err);
    setState({ heartRate: null, beltAside: 'failed', error: joinMessages(state.error, beltError) });
  } finally {
    if (beltTaking === taking) beltTaking = null;
    if (beltAttempt === mine) setState({ beltRetrying: false });
  }
};

/**
 * « Réessayer » de la ceinture pendant l'enregistrement (lot 232) : la ceinture tenue est cherchée tout de suite par
 * le téléphone, sans attendre sa tentative suivante, puis ses essais ordinaires reprennent ; rien d'autre n'est
 * touché. Une ceinture rendue (injoignable) ou que le téléphone ne demande plus est reprise (`retakeRecordingBelt`),
 * sauf sans position (muscu), où elle n'est jamais lâchée. Un appui pendant un essai est ignoré. L'appui et son
 * résultat laissent chacun une ligne au journal.
 */
export const retryRecordingBelt = async (): Promise<void> => {
  if (!recordingNow() || state.beltRetrying) return;
  const current = beltState();
  if (!heartOnly && recordingBelt !== null && (dropBelt === null || current === 'off' || current === 'unsupported')) {
    await retakeRecordingBelt();
    return;
  }
  if (dropBelt === null) return;
  const mine = ++beltAttempt;
  journalBelt('retry');
  setState({ beltRetrying: true });
  let result: JournalBeltEvent;
  try {
    result = (await retryBelt()) ? 'found' : 'missed';
  } catch {
    result = 'failed';
  }
  // Abandonnée entre-temps : le résultat ne vaut plus, le journal finit sur l'abandon.
  if (recordingNow() && beltAttempt === mine) journalBelt(result);
  if (beltAttempt === mine) setState({ beltRetrying: false });
};

/**
 * Suit dans l'état les mesures d'une ceinture tenue ; `release` la rend. `adopted` : ceinture reprise telle quelle
 * après une page perdue (`adoptBelt`) ; encore connectée, elle compte comme mesurée, sa dernière mesure ayant été
 * perdue avec la page (pas d'« Arrêter de chercher » le temps de la suivante).
 */
const wireBelt = (release: () => void, maxAgeS: number, adopted = false): void => {
  heartRateMaxAgeS = maxAgeS;
  beltWatch = START_GPS_WATCH;
  beltWatchOn = true;
  offBeltLost ??= onBeltLost(onBeltWatchExpired);
  // Une ceinture qui mesurait déjà sous un autre nom (avant le départ) compte comme mesurée : pas d'« Arrêter de
  // chercher » le temps de sa mesure suivante.
  const measuredBefore = beltState() === 'connected' && (adopted || heartRateAt(latestHeartRate(), Date.now(), maxAgeS) !== undefined);
  setState({ heartRate: { state: beltState(), bpm: null, measured: measuredBefore } });
  const offSample = subscribeHeartRate((sample) => {
    receiveHeartSample(sample);
    const bpm = readableBpm(sample);
    // Une ceinture décollée qui émet encore ne mesure plus : seule une mesure lisible repousse le minuteur.
    if (beltWatchOn && bpm !== null && currentProfile) applyBeltWatch(gpsWatchOnFix(beltWatch, Date.now(), beltWatchSettings(currentProfile)));
    const measured = state.heartRate !== null && (state.heartRate.measured || bpm !== null);
    if (state.heartRate && (state.heartRate.bpm !== bpm || state.heartRate.state !== beltState() || state.heartRate.measured !== measured)) {
      setState({ heartRate: { state: beltState(), bpm, measured } });
    }
  });
  const offState = subscribeBeltState((beltNow) => {
    if (state.heartRate) setState({ heartRate: { ...state.heartRate, state: beltNow, bpm: beltNow === 'connected' ? state.heartRate.bpm : null } });
  });
  dropBelt = () => {
    offSample();
    offState();
    release();
  };
};

/** Rend la ceinture, s'il y en a une. */
const releaseRecordingBelt = (): void => {
  dropBelt?.();
  dropBelt = null;
  heartRateMaxAgeS = null;
  stopBeltWatch();
};

/**
 * « Arrêter de chercher » (lot 198), ceinture perdue, jamais trouvée, sans mesure ou injoignable en route :
 * l'enregistrement la rend et continue sans cardio, tuile BPM, alerte de FC perdue (minuteur désarmé, son compris) et
 * message de la ceinture injoignable retirés. Plus rien ne la recherche : le greffon n'est plus demandé (fin de sa
 * reprise seule), la pause ne la reprend pas, et une reprise après une chute de la page ne la redemande pas, le
 * journal le disant (`journalBeltLine`). Réversible depuis le lot 232, donc sans confirmation : « Reprendre la
 * ceinture » (`retakeRecordingBelt`) la redemande, comme « Continuer l'enregistrement » après une application tuée.
 * Sans effet sur une session sans position (muscu) : partie avec elle, elle la garde, trous dans la FC compris ; sans
 * elle, elle se chronomètre dès le départ (lot 210).
 */
export const stopRecordingBeltSearch = (): void => {
  // Ceinture tenue, injoignable, ou en cours de reprise : un abandon pendant la prise l'emporte sur elle.
  if (heartOnly || (dropBelt === null && state.beltAside !== 'failed' && !state.beltRetrying)) return;
  if (state.status === 'idle' || state.status === 'stopping') return;
  releaseRecordingBelt();
  journalBelt('stopped');
  // Un essai encore en cours ne rallume pas « nouvelle tentative… » à sa fin.
  beltAttempt += 1;
  const error = withoutBeltError(withoutBeltLost(state.error));
  beltError = null;
  setState({ heartRate: null, beltLost: false, beltAside: 'stopped', beltRetrying: false, error });
};

/**
 * Suite du départ d'une session sans position (muscu) : journal, ceinture,
 * puis service au premier plan qui tient l'application écran éteint. Une
 * ceinture donnée qui ne répond pas annule le départ. Sans ceinture (`belt`
 * nul, lot 210) : des points d'heure seule, le premier tout de suite.
 */
const startHeartRateRecording = async (activity: Activity, belt: HeartRateBelt | null): Promise<void> => {
  const sport = activity.base;
  withoutBelt = belt === null;
  try {
    await recordingJournal.write(journalHeaderLine(sport, startedAtMs, activity, { withoutBelt }));
    if (belt) await takeBelt(belt, getSportProfile(sport).heartRate.maxAgeS);
  } catch (err) {
    releaseRecordingBelt();
    heartOnly = false;
    withoutBelt = false;
    currentProfile = null;
    await recordingJournal.remove();
    const why = errorMessage(err, 'erreur inconnue');
    setState({ status: 'idle', heartRate: null, error: belt ? `Démarrage impossible, ceinture cardio injoignable : ${why}` : `Démarrage impossible : ${why}` });
    return;
  }
  setState({ status: 'recording' });
  if (withoutBelt) startClock();
  try {
    await keepBeltAlive('Tracker enregistre', `Session ${activity.name} en cours`, beltServiceGuard(effectiveRecordingProfile(activity)));
  } catch (err) {
    setState({ error: `Service de l'enregistrement impossible : ${errorMessage(err, 'erreur inconnue')}. Gardez l'écran allumé.` });
  }
  void warnIfNotificationsOff();
};

/** Variables de la session qui démarre, ou qui reprend d'un journal relu, remises au départ. */
const resetSession = (init: { withPositions: boolean; source: LocationSource | null; profile: RecordingProfile; startedAtMs: number }): void => {
  fixes = [];
  segmentBreaks = [];
  heartFixes = [];
  heartBreaks = [];
  heartOnly = !init.withPositions;
  withoutBelt = false;
  stopClock();
  pendingLines = '';
  lastFlushMs = null;
  currentSource = init.withPositions ? init.source : null;
  currentProfile = init.profile;
  lastReceivedMs = null;
  lastReceivedFix = null;
  lastReceivedAtMs = null;
  belowSinceMs = null;
  pendingBreak = false;
  manualBreakAutoPartMs = null;
  resumedSession = false;
  pauseFixes = [];
  resetSettle();
  startedAtMs = init.startedAtMs;
  intervalRuns = new Map();
  marks = [];
  currentTest = null;
  sourceError = null;
  recordingBelt = null;
  beltError = null;
  stopGpsWatch();
  gpsWatchOn = watchesGps(init.profile, init.withPositions);
  offGpsLost ??= onGpsLost(onGpsWatchExpired);
};

/**
 * Démarre un enregistrement. `motion` : capter l'accéléromètre et le gyroscope
 * (sauts, pumping en surf), avec l'emplacement du téléphone et le foil ; si les capteurs ne démarrent pas, l'enregistrement
 * continue sans eux, et le dit. `heartRate` : la ceinture cardio à joindre ; de même, sans elle si elle ne répond pas.
 *
 * Sans position (muscu, `hasPositions`), `source` est ignorée ; une ceinture
 * donnée qui ne répond pas refuse le départ, et sans ceinture (`heartRate`
 * nul, lot 210) la séance est chronométrée, sans FC.
 */
export const startRecording = exclusive(async (
  activity: Activity,
  source: LocationSource | null,
  options: { motion?: MotionSetup | null; heartRate?: HeartRateBelt | null } = {}
): Promise<void> => {
  if (isBusy()) return;
  const sport = activity.base;
  const withPositions = hasPositions(sport);
  if (withPositions && source === null) return;
  // Reprise de la ceinture d'une session arrêtée pendant sa prise : finie avant, sa ceinture est rendue sous ce nom.
  await beltTaking?.catch(() => undefined);
  const recovery = await recoverInterruptedRecording();
  // La session d'un journal a repris seule : pas de second départ.
  if (isBusy()) return;
  // Le journal d'une session hors de la mémoire serait écrasé : elle doit être rangée (ou continuée) d'abord.
  if (state.pending) return;
  // Journal illisible resté en place : pas de départ, qui l'écraserait ; le message est déjà posé.
  if (recovery === 'blocked') return;
  // Journal mis de côté à l'instant : son message reste affiché au départ.
  const recoveryNotice = recovery === 'setAside' ? state.error : null;

  // Chronomètre libre vide au départ (et à la fin) d'un enregistrement ; le compteur d'intervalles, lui, ne bouge pas.
  resetStopwatch();
  const profile = effectiveRecordingProfile(activity);
  resetSession({ withPositions, source, profile, startedAtMs: Date.now() });
  setState({
    status: 'starting', sport, activity, sourceLabel: withPositions ? source?.label ?? null : heartSourceLabel(!!options.heartRate), pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks, stats: EMPTY_RECORDING_STATS,
    saved: null, error: recoveryNotice, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: withPositions, locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });

  if (!withPositions) {
    await startHeartRateRecording(activity, options.heartRate ?? null);
    return;
  }
  if (source === null) return;
  try {
    // La ceinture et la capture du départ sont gardées dans l'en-tête : ce sont elles que « Continuer » et la reprise
    // seule redemandent.
    const extras = { belt: options.heartRate ?? null, motion: options.motion ?? null };
    await recordingJournal.write(journalHeaderLine(sport, startedAtMs, activity, extras));
    stopSource = await source.start(sourceOptions(activity, profile), receiveFix, onSourceError, onSourceLocationOn);
    setState({ status: 'recording' });
  } catch (err) {
    stopSource = null;
    stopGpsWatch();
    await recordingJournal.remove();
    await clearLoggedFixes();
    setState({ status: 'idle', error: `Démarrage impossible : ${errorMessage(err, 'erreur inconnue')}` });
    return;
  }
  if (options.motion) {
    try {
      await startMotionCapture(startedAtMs, options.motion);
      setState({ measuringMotion: true, motionSetup: options.motion });
    } catch (err) {
      setState({ error: `Mesure des capteurs impossible : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.` });
    }
  }
  if (options.heartRate) await takeBeltOrWarn(options.heartRate, getSportProfile(sport).heartRate.maxAgeS);
  // Après les messages du départ (capteurs, ceinture), pour s'y ajouter sans être effacé par eux.
  void warnIfNotificationsOff();
});

/**
 * « Continuer l'enregistrement » : la session en attente reprend sur son journal, dans un segment neuf, service
 * relancé par ce geste (l'application est au premier plan), sur la même session : il complète son propre journal (lot
 * 232, étape 2), après une ligne `start`. Le journal de la page est d'abord complété de ce que ce service avait écrit
 * (déjà fait à la réouverture, d'ordinaire sans rien ajouter), et la levée de la pause lui est dite, à l'heure de sa
 * ligne : ce qu'il avait écrit pendant une pause manuelle n'est jamais repris. Arrêtée entre-temps par sa garde (ce
 * qu'un journal du service illisible à la réouverture aurait caché), elle ne continue pas : elle est rangée d'office,
 * avec sa raison. Le temps hors de l'application ne compte pas (`continuedPause`).
 * Les séances du compteur, coupées avec l'application, s'arrêtent à la dernière ligne. La capture du départ, gardée
 * dans l'en-tête, est relancée en complétant son fichier ; un journal d'avant, qui ne la porte pas, la laisse arrêtée,
 * son fichier retrouvé à l'arrêt. La ceinture du départ est redemandée (celle de l'en-tête, sinon pour un journal
 * d'avant celle du réglage de l'activité), et veillée dès ici si elle mesurait avant la coupure : sans mesure pendant
 * une minute, l'alerte de FC perdue part. Un refus de l'une ou de l'autre est dit sans arrêter la reprise. Muscu :
 * la ceinture retenue, obligatoire, comme avant. En échec, la session reste en attente et le journal est gardé.
 */
export const continuePendingSession = exclusive(async (source: LocationSource | null): Promise<void> => {
  const before = state.pending;
  // Pas pendant un « Finir » qui la range : son journal serait relu puis effacé sous elle.
  if (isBusy() || ranging || !before?.canContinue || before.activity === null) return;
  const activity = before.activity;
  const withPositions = hasPositions(activity.base);
  if (withPositions && source === null) return;
  const backToPending = async (why: unknown): Promise<void> => {
    await abandonResume();
    setState({ pending: before, rangeFailed: false, error: `Reprise impossible : ${errorMessage(why, 'erreur inconnue')}. La session reste en attente.` });
  };
  let parsed: ParsedJournal;
  let caughtUp: NativeCatchUp;
  try {
    const text = await recordingJournal.read();
    if (text === null) throw new Error('journal introuvable');
    // Déjà complété à la réouverture ; refait ici, sans rien ajouter d'ordinaire, pour savoir jusqu'où le service a écrit.
    ({ parsed, catchUp: caughtUp } = await catchUpJournal(text, parseJournal(text), activity));
  } catch (err) {
    setState({ error: `Reprise impossible : ${errorMessage(err, 'erreur inconnue')}. La session reste en attente.` });
    return;
  }
  if (caughtUp.guardStop) {
    // Arrêtée seule par la garde du service, ce qu'un journal du service illisible à la réouverture avait caché : elle
    // ne continue plus, elle se range d'office, complétée de ce qu'il avait écrit (sa ligne `stop` est au journal).
    const pending = await recoveredPending(parsed, activity, before.motion).catch(() => null);
    if (pending) await rangeInterrupted({ ...pending, warning: before.warning }, parsed, caughtUp.guardStop);
    else setState({ pending: { ...before, canContinue: false } });
    return;
  }
  try {
    const nowMs = Date.now();
    restoreFromJournal(parsed, activity, source);
    markCaughtUp(caughtUp);
    const atMs = parsed.lastLineMs ?? nowMs;
    for (const run of intervalRuns.values()) {
      const stopped = intervalCommand(run, 'stop', atMs);
      if (stopped === run) continue;
      intervalRuns.set(run.startedAtMs, stopped);
      pendingLines += journalIntervalsLine(stopped);
    }
    const lifted = continuedPause(parsed, nowMs);
    if (lifted.pause) pendingLines += journalPauseLine(lifted.pause.atMs, lifted.pause.autoPartMs);
    if (lifted.resumeLine) pendingLines += journalResumeLine(nowMs);
    pendingBreak = true;
    manualBreakAutoPartMs = lifted.autoPartMs;
    // La ceinture du départ, gardée dans l'en-tête, même cessée d'être cherchée en route ; un journal d'avant, qui ne
    // la porte pas, suit le réglage de l'activité.
    const fromHeader = parsed.header?.belt;
    const belt = !withPositions ? null : fromHeader !== undefined ? fromHeader : effectiveHeartRate(activity) ? savedBelt() : null;
    // Redemandée ici : une reprise seule après une nouvelle chute la redemandera aussi.
    if (belt && parsed.beltStopped) pendingLines += journalBeltLine(nowMs, 'asked');
    await flushJournal();
    const heartRate = getSportProfile(activity.base).heartRate;
    if (withPositions && source) {
      stopSource = await source.start(sourceOptions(activity, effectiveRecordingProfile(activity)), receiveFix, onSourceError, onSourceLocationOn);
      // La levée est dite au service, à l'heure de sa ligne : ce qu'il avait écrit avant, pendant une pause manuelle,
      // ne sera jamais pris pour des positions à garder.
      if (lifted.resumeLine) await tellSourcePaused(false, nowMs);
      if (belt) {
        await takeBeltOrWarn(belt, heartRate.maxAgeS);
        // `continuedPause` a levé la pause manuelle : une ceinture qui mesurait avant la coupure est veillée dès ici.
        watchResumedBelt(parsed, false);
      }
    } else {
      // Muscu partie sans la ceinture (lot 210) : aucune à reprendre, le minuteur repart plus bas.
      if (!withoutBelt) {
        const belt = savedBelt();
        if (belt === null) throw new Error('ceinture introuvable');
        await takeBelt(belt, heartRate.maxAgeS);
      }
      await keepBeltAlive('Tracker enregistre', `Session ${activity.name} en cours`, beltServiceGuard(effectiveRecordingProfile(activity))).catch((err: unknown) => {
        setState({ error: `Service de l'enregistrement impossible : ${errorMessage(err, 'erreur inconnue')}. Gardez l'écran allumé.` });
      });
    }
    // Après la ceinture, dont le refus remplace les messages : celui des capteurs s'y ajoute. `continuedPause` a levé
    // la pause manuelle, la capture reprend donc sa mesure.
    const motion = parsed.header?.motion;
    if (motion) await continueCapture(motion, false);
    else if (motion === undefined && await findMotionCapture(startedAtMs).catch(() => null)) {
      setState({ error: joinMessages(state.error, CAPTURE_NOT_RESUMED) });
    }
    setState({ status: 'recording', resuming: false });
    if (withoutBelt) startClock();
  } catch (err) {
    await backToPending(err);
    return;
  }
  void warnIfNotificationsOff();
});

/**
 * Pause manuelle : plus rien n'est gardé ni compté, durée figée. Le GPS reste
 * allumé (lot 104, décision du 31/10) : la carte du direct suit le coureur
 * qui continue d'avancer, et la reprise ne relance rien (pas de première
 * position périmée). Depuis une pause automatique, la reprise devient manuelle.
 */
export const pauseRecording = exclusive(async (): Promise<void> => {
  const autoPaused = isAutoPause(state);
  if (state.status !== 'recording' && !autoPaused) return;
  // La durée se fige à cet instant ; depuis une pause automatique, celle-ci y reste comptée.
  const frozenAtMs = Date.now();
  const pauseClock: PauseClock = { sinceMs: autoPaused && state.pauseClock ? state.pauseClock.sinceMs : frozenAtMs, frozenAtMs };
  belowSinceMs = null;
  // Sans ceinture (lot 210) : un point à l'instant de la pause, pour que le segment aille jusqu'à elle même si le
  // minuteur a ralenti écran éteint.
  if (withoutBelt) receiveClockTick();
  // En pause dès l'appui : le GPS restant allumé, une position arrivée pendant l'écriture du journal ne serait pas gardée.
  setState({ status: 'paused', pausedReason: 'manual', pauseClock });
  if (gpsWatchOn) applyGpsWatch(gpsWatchOnPause(gpsWatch));
  if (beltWatchOn) applyBeltWatch(gpsWatchOnPause(beltWatch));
  pendingLines += journalPauseLine(frozenAtMs, frozenAtMs - pauseClock.sinceMs);
  await flushJournal();
  // Le journal d'abord, le service ensuite, à l'heure de la ligne : il n'apprend jamais une pause que le journal ignore.
  await tellSourcePaused(true, frozenAtMs);
  if (state.measuringMotion) await pauseMotionCapture().catch(() => setState({ error: SENSORS_PAUSE_ERROR }));
});

/** Reprend après une pause manuelle : le prochain point gardé ouvre un nouveau segment. La source n'est relancée que si elle s'est arrêtée. */
export const resumeRecording = exclusive(async (): Promise<void> => {
  // Sans position (muscu), la ceinture est restée prise : la mesure suivante ouvre le segment ; sans ceinture, un point
  // d'heure seule l'ouvre tout de suite (lot 210).
  if (heartOnly && isManualPause(state)) {
    markManualResume();
    setState({ status: 'recording', pausedReason: null, pauseClock: null });
    if (withoutBelt) receiveClockTick();
    if (beltWatchOn && currentProfile) applyBeltWatch(gpsWatchOnResume(beltWatch, Date.now(), beltWatchSettings(currentProfile)));
    return;
  }
  if (!isManualPause(state) || state.activity === null || currentProfile === null) {
    return;
  }
  belowSinceMs = null;
  if (stopSource !== null) {
    // Le GPS est resté allumé pendant la pause : la position suivante ouvre le segment. Jusque-là, la carte reste sur
    // la dernière position reçue en pause (`pauseFixes`, vidé au premier point gardé), pas sur le point de la pause.
    const resumedAtMs = markManualResume();
    const sensorsFailed = state.measuringMotion && await resumeMotionCapture().then(() => false, () => true);
    setState({ status: 'recording', pausedReason: null, pauseClock: null, ...(sensorsFailed ? { error: SENSORS_RESUME_ERROR } : {}) });
    if (gpsWatchOn) applyGpsWatch(gpsWatchOnResume(gpsWatch, Date.now(), currentProfile));
    if (beltWatchOn) applyBeltWatch(gpsWatchOnResume(beltWatch, Date.now(), beltWatchSettings(currentProfile)));
    // Une fois la levée écrite au journal, le service l'apprend, à la même heure.
    await flushJournal();
    await tellSourcePaused(false, resumedAtMs);
    return;
  }
  if (currentSource === null) return;
  pauseFixes = [];
  const activity = state.activity;
  const source = currentSource;
  const profile = currentProfile;
  try {
    const resumedAtMs = markManualResume();
    sourceError = null;
    stopSource = await source.start(sourceOptions(activity, profile), receiveFix, onSourceError, onSourceLocationOn);
    await flushJournal();
    await tellSourcePaused(false, resumedAtMs);
    const sensorsFailed = state.measuringMotion && await resumeMotionCapture().then(() => false, () => true);
    // L'erreur de la source peut arriver avant la fin du démarrage (localisation coupée) : elle reste affichée.
    setState({ status: 'recording', pausedReason: null, pauseClock: null, error: sourceError ?? (sensorsFailed ? SENSORS_RESUME_ERROR : null) });
    if (gpsWatchOn) applyGpsWatch(gpsWatchOnResume(gpsWatch, Date.now(), profile));
    if (beltWatchOn) applyBeltWatch(gpsWatchOnResume(beltWatch, Date.now(), beltWatchSettings(profile)));
  } catch (err) {
    pendingBreak = false;
    manualBreakAutoPartMs = null;
    // Toujours en pause : la levée déjà écrite au journal est démentie.
    const clock = state.pauseClock;
    if (clock?.frozenAtMs != null) pendingLines += journalPauseLine(clock.frozenAtMs, clock.frozenAtMs - clock.sinceMs);
    void flushJournal();
    setState({ error: `Reprise impossible : ${errorMessage(err, 'erreur inconnue')}` });
  }
});

/**
 * Change l'activité de l'enregistrement en cours, d'une famille à l'autre
 * comprise : la session sera rangée sous elle et sous son calcul (nom du
 * fichier, `<type>` du GPX, module qui l'analyse), et la pause automatique
 * suit ses réglages dès la position suivante. Le changement est écrit dans le
 * journal : une session récupérée après un plantage garde l'activité choisie.
 * La source GPS n'est pas relancée (elle garde les réglages du départ),
 * pour ne pas risquer un trou dans la trace. Jamais d'une session sans position
 * (muscu) à une session à positions, ni l'inverse : l'une n'a pas de GPS en
 * route, l'autre perdrait sa trace.
 */
export const changeRecordingActivity = (activity: Activity): void => {
  // Pas pendant le démarrage : l'en-tête du journal n'est peut-être pas encore écrit.
  if ((state.status !== 'recording' && state.status !== 'paused') || state.activity?.id === activity.id) return;
  if (hasPositions(activity.base) === heartOnly) return;
  const profile = effectiveRecordingProfile(activity);
  currentProfile = profile;
  belowSinceMs = null;
  pendingLines += journalActivityLine(activity.base, activity);
  const patch: Partial<RecorderState> = { sport: activity.base, activity };
  // En pause automatique, une activité qui n'en a pas ne la lèverait jamais : l'enregistrement reprend.
  if (isAutoPause(state) && profile.autoPauseSpeedMs <= 0) {
    pendingBreak = true;
    patch.status = 'recording';
    patch.pausedReason = null;
    patch.pauseClock = null;
  }
  setState(patch);
  rememberRecordActivity(activity.id);
  void flushJournal();
};

/**
 * Séance du compteur du fractionné, dans son état du moment : gardée pour la
 * session et écrite dans le journal, pour survivre à un plantage. Sans effet
 * hors d'un enregistrement. Pendant le démarrage, la ligne attend le premier
 * paquet du journal, écrit après son en-tête.
 */
export const noteIntervalRun = (run: IntervalRun): void => {
  if (state.status === 'idle') return;
  intervalRuns.set(run.startedAtMs, run);
  pendingLines += journalIntervalsLine(run);
  if (state.status === 'recording' || state.status === 'paused') void flushJournal();
};

/**
 * Test guidé (`useFitnessTest`), dans son état du moment : gardé pour la
 * session et, si `journal`, écrit dans le journal pour survivre à un plantage
 * (changements de phase, paliers, fin). Sans effet hors d'un enregistrement ;
 * accepté pendant l'arrêt, le temps que le guidage range son dernier état.
 */
export const noteFitnessTest = (test: SessionTest, journal: boolean): void => {
  if (state.status === 'idle') return;
  currentTest = test;
  if (!journal) return;
  pendingLines += journalTestLine(test);
  if (state.status === 'recording' || state.status === 'paused') void flushJournal();
};

/**
 * Bouton « Note » : pose un repère à cet instant, à la dernière position
 * reçue (pause comprise), écrit tout de suite dans le journal. Rend le repère
 * et son numéro, ou `null` hors d'un enregistrement ou sans position encore.
 * Sans position (muscu), ou avant le premier point gardé (calage du GPS au départ), le repère est à l'heure seule.
 */
export const addRecordingMark = (): { mark: SessionMark; n: number } | null => {
  if (state.status !== 'recording' && state.status !== 'paused') return null;
  const fix = heartOnly ? null : lastReceivedFix ?? getLastFix();
  if (!heartOnly && !fix) return null;
  // À l'heure des positions, pas à celle de l'horloge (qui en diffère pendant un rejeu) : celle de la dernière
  // position, plus le temps écoulé depuis sa réception (pause manuelle). Sans position (muscu) : à l'horloge seule.
  const sinceFixMs = fix !== null && fix === lastReceivedFix && lastReceivedAtMs !== null ? Math.max(0, Date.now() - lastReceivedAtMs) : 0;
  // Trace pas encore commencée, GPS en calage (lot 232), pause comprise : aucune position fiable ; repère à l'heure
  // seule, que l'analyse rattache au départ de la trace (`locateMarks`). Jamais avant l'heure du départ : la reprise
  // après coupure ne garde que les repères comptés depuis elle (`recording/resume.ts`).
  const located = fix !== null && (settled || fixes.length > 0);
  const atMs = fix ? fix.timeMs + sinceFixMs : Date.now();
  const mark: SessionMark = located
    ? { timeMs: atMs, lat: fix.lat, lon: fix.lon, label: null }
    // Le calage ne joue que sur un GPS qui donne son incertitude, à l'heure du téléphone (jamais un rejeu).
    : { timeMs: settlingFix !== null ? Math.max(atMs, startedAtMs) : atMs, lat: null, lon: null, label: null };
  marks = [...marks, mark];
  setState({ marks });
  pendingLines += journalNoteLine(mark);
  void flushJournal();
  return { mark, n: marks.length };
};

/** Appui long sur le bouton rond : pause manuelle, ou reprise si elle l'est déjà. */
export const togglePauseRecording = (): Promise<void> =>
  isManualPause(state) ? resumeRecording() : pauseRecording();

/**
 * Ce qu'il faut dire à l'arrêt d'une capture des capteurs qui n'a pas tout
 * gardé, en une phrase ; `null` si elle s'est bien passée. `failure` : l'arrêt
 * même a échoué ; `capture` à `null` sans échec : plus rien ne tournait.
 */
export const motionCaptureWarning = (capture: MotionCapture | null, failure: string | null): string | null => {
  const lost = 'la session sera rangée sans les mesures des capteurs (sauts, pumping ou cadence).';
  if (failure !== null) return `Capteurs : arrêt impossible (${failure}), ${lost}`;
  if (capture === null) return `Capteurs : la mesure s'était arrêtée, ${lost}`;
  if (capture.error !== null) {
    return `Capteurs : écriture interrompue (${capture.error}), leurs mesures sont incomplètes : sauts, pumping ou cadence peuvent manquer.`;
  }
  // Capture reprise sans mesure depuis sa relance (session en pause, arrêt aussitôt) : celles d'avant la coupure restent.
  if (capture.samples === 0 && capture.earlierMeasures !== true) return `Capteurs : aucune mesure reçue, ${lost}`;
  return null;
};

/** Deux messages à la suite, l'un ou l'autre absent. */
const joinMessages = (first: string | null, second: string | null): string | null =>
  first && second ? `${first} ${second}` : first ?? second;

/**
 * Arrête l'enregistrement, après la pause ou la reprise en cours s'il y en a une (`afterCurrent`), puis range la
 * session dans la mémoire (`rangePendingSession`) ; rend la main une fois le rangement fini, réussi ou non.
 */
export const stopRecording = afterCurrent(async (): Promise<void> => {
  if ((state.status !== 'recording' && state.status !== 'paused') || state.activity === null) return;
  const activity = state.activity;
  const stoppedAtMs = Date.now();
  // Ses tours ne vont pas dans la fiche (DECISIONS §5) : rien à écrire avant la remise à zéro.
  resetStopwatch();
  const wasRecording = state.status === 'recording';
  stopGpsWatch();
  stopBeltWatch();
  // Un essai ou une reprise de la ceinture encore en cours ne vaut plus : sa ceinture sera rendue à sa fin.
  beltAttempt += 1;
  // Sans ceinture : plus de point d'heure seule, celui de l'arrêt est posé plus bas (`withStopPoint`).
  stopClock();
  // Les alertes de perte du GPS et de la FC ne survivent pas à l'enregistrement.
  setState({
    status: 'stopping', gpsLost: false, beltLost: false, beltAside: null, beltRetrying: false, awaitingFix: false, locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
    error: withoutBeltLost(withoutGpsLost(state.error)),
  });
  // Écrit avant de couper le GPS : une chute d'ici la fin ne propose ni reprise ni « Continuer ».
  pendingLines += journalStopLine(stoppedAtMs);
  await flushJournal();
  try {
    await stopSource?.();
  } catch {
    // La source est peut-être déjà arrêtée (arrêt normal, ou pause manuelle) : on termine quand même.
  }
  stopSource = null;
  currentSource = null;
  currentProfile = null;
  // Service arrêté, son journal fermé : ce qu'il a écrit sans que la page le reçoive entre dans la trace, avant le GPX.
  const caughtUpSegments = heartOnly ? null : await segmentsCaughtUpAtStop(activity);
  // Sans position : la durée va jusqu'à l'arrêt (pas en pause manuelle, qui l'a figée), point écrit au journal.
  let heart = splitIntoSegments(heartFixes, heartBreaks);
  if (heartOnly && wasRecording) {
    const ended = withStopPoint(heart, stoppedAtMs);
    if (ended !== heart) pendingLines += journalHeartRateLine(ended[ended.length - 1][ended[ended.length - 1].length - 1]);
    heart = ended;
  }
  await flushJournal();
  const measuringMotion = state.measuringMotion;
  let motionFailure: string | null = null;
  const motion = measuringMotion
    ? await stopMotionCapture().catch((err: unknown) => {
      motionFailure = errorMessage(err, 'erreur inconnue');
      return null;
    })
    : null;
  const motionWarning = measuringMotion ? motionCaptureWarning(motion, motionFailure) : null;
  // Session reprise sans capture qui tourne : celle d'avant la coupure, s'il y en a une, reste dans son fichier.
  const keptMotion = measuringMotion ? motion : resumedSession ? await findMotionCapture(startedAtMs).catch(() => null) : null;
  resumedSession = false;
  releaseRecordingBelt();
  if (heartOnly) await stopBeltKeepAlive();

  let built: PendingSession | null = null;
  try {
    const intervals = seriesWithin([...intervalRuns.values()], startedAtMs, stoppedAtMs);
    built = await buildPendingSession(
      activity, { segments: caughtUpSegments ?? splitIntoSegments(fixes, segmentBreaks), heart }, false, intervals, [...marks], keptMotion, currentTest
    );
    // L'alerte d'une capture incomplète suit la session jusqu'à son rangement, « Réessayer » compris.
    if (built) built = { ...built, warning: motionWarning };
    setState({
      status: 'idle',
      pausedReason: null,
      pauseClock: null,
      measuringMotion: false,
      motionSetup: null,
      heartRate: null,
      marks: [],
      pending: built,
      rangeFailed: false,
      // Levé avec la session : la carte de fin dit « Rangement… » dès qu'elle paraît.
      analyzing: built !== null,
      error: built ? joinMessages(state.error, motionWarning) : nothingToKeep(activity.base),
    });
  } catch (err) {
    setState({
      status: 'idle',
      pausedReason: null,
      pauseClock: null,
      measuringMotion: false,
      motionSetup: null,
      heartRate: null,
      marks: [],
      error: `Construction du GPX impossible : ${errorMessage(err, 'erreur inconnue')}. Le journal est gardé et sera repris au prochain démarrage.`,
    });
  }
  fixes = [];
  segmentBreaks = [];
  pauseFixes = [];
  resetSettle();
  heartFixes = [];
  heartBreaks = [];
  heartOnly = false;
  withoutBelt = false;
  intervalRuns = new Map();
  marks = [];
  currentTest = null;
  sourceError = null;
  // Rangée aussitôt (lot 212), dans la commande de l'arrêt : un départ n'arrive qu'après, et la page peut être quittée.
  if (built) await startRanging(built, 'finish');
});

/**
 * Mesures de la ceinture d'une session sans position (muscu) en cours, un
 * tableau par segment continu : la FC moyenne du direct. Vide sinon.
 */
export const getLiveHeartSegments = (): HeartRateFix[][] => (isBusy() && heartOnly ? splitIntoSegments(heartFixes, heartBreaks) : []);

/** Trace de l'enregistrement en cours, un tableau par segment continu : la carte et les statistiques en direct. */
export const getLiveSegments = (): LocationFix[][] => (isBusy() ? splitIntoSegments(fixes, segmentBreaks) : []);

/** Positions de l'enregistrement en cours, toutes pauses confondues, sans recopie : à ne pas modifier. */
export const getLiveFixes = (): ReadonlyArray<LocationFix> => (isBusy() ? fixes : []);

/** Dernière position gardée de l'enregistrement en cours. */
export const getLastFix = (): LocationFix | null => (isBusy() && fixes.length > 0 ? fixes[fixes.length - 1] : null);

/**
 * Position de la carte du direct : la dernière gardée, ou en pause manuelle la dernière reçue (`shownLiveFix`) ;
 * pendant le calage du GPS au départ, la dernière reçue, que la trace ne garde pas encore (lot 232).
 */
export const getLivePosition = (): LocationFix | null =>
  (isBusy() ? shownLiveFix(fixes[fixes.length - 1] ?? settlingFix, pauseFixes) : null);

const subscribeToLivePosition = (listener: () => void): (() => void) => {
  const fromState = subscribe(listener);
  const fromPause = pausePositionListeners.subscribe(listener);
  return () => {
    fromState();
    fromPause();
  };
};

/**
 * Position de la carte du direct, pour la carte seule (point 210) : redessine à chaque position gardée, et en pause
 * manuelle ou pendant le calage du GPS à chaque position reçue ; `null` au repos.
 */
export const useLivePosition = (): LocationFix | null => useSyncExternalStore(subscribeToLivePosition, getLivePosition);

/** Positions d'où la carte tire le cap de sa flèche : en pause manuelle, celles reçues depuis le point de la pause. */
export const getLiveHeadingFixes = (): ReadonlyArray<LocationFix> => (isBusy() ? headingFixes(fixes, pauseFixes) : []);

/** Nombre de segments de l'enregistrement en cours : la dernière position gardée est dans le dernier. */
export const getLiveSegmentCount = (): number => (isBusy() ? segmentCount(fixes.length, segmentBreaks) : 0);

/** Efface le compte rendu de la dernière session et le dernier message d'erreur. */
export const dismissRecorderResult = (): void => setState({ saved: null, error: null });

/**
 * Une partie de l'état de l'enregistreur : le composant n'est redessiné que si
 * elle change (la page ne suit pas chaque position, seuls ses chiffres).
 * `select` doit rendre une valeur stable pour un même état : une primitive,
 * ou un objet déjà rangé dans l'état, jamais un objet neuf.
 */
export const useRecorderSelector = <T>(select: (s: RecorderState) => T): T => useSyncExternalStore(subscribe, () => select(state));

/** Statut seul de l'enregistreur : ne redessine qu'à son changement, pas à chaque position ni mesure de la ceinture. */
export const useRecorderStatus = (): RecorderStatus => useRecorderSelector((s) => s.status);

/**
 * Horloge de l'enregistrement, pour un composant : l'instant présent et la
 * durée affichée (`displayedDurationMs`). Elle bat chaque seconde seulement
 * quand c'est utile : en pause automatique, où la durée tourne sans position,
 * et quand `clockShown` (chiffre « Heure » affiché) ; sinon le composant est
 * redessiné quand la durée change, à chaque position gardée.
 */
export const useRecordingClock = (clockShown: boolean): { nowMs: number; durationMs: number } => {
  const ticking = useRecorderSelector((s) =>
    s.status !== 'idle' && ((s.pauseClock !== null && s.pauseClock.frozenAtMs === null) || clockShown));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return undefined;
    const tick = () => setNowMs(Date.now());
    // Tout de suite, puis chaque seconde : l'instant gardé peut dater.
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [ticking]);
  const durationMs = useRecorderSelector((s) => displayedDurationMs(s.stats, s.pauseClock, nowMs));
  return { nowMs, durationMs };
};
