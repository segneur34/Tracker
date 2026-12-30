import type { Activity } from '../../core/activities';
import type { SessionMark } from '../../core/sessionMarks';
import type { SportType } from '../../core/types';
import type { HeartDevice } from '../../core/watchHeartRate';
import type { BeltState } from '../../platform/heartRate';
import type { LocationFix } from '../../platform/location';
import type { MotionCapture, MotionSetup } from '../../platform/motion';
import type { SessionTest } from '../../recording/fitnessTest';
import type { IntervalSeries } from '../../recording/intervalTimer';
import type { NativeStopReason, SpeedAccuracy } from '../../recording/nativeLog';
import { NO_ALERTS, withAlert, type RecorderAlertCause, type RecorderAlerts } from '../../recording/recorderAlerts';
import type { BeltAside } from '../../recording/recordingRetry';
import type { WithoutTrace } from '../../recording/resume';
import { EMPTY_RECORDING_STATS, type PauseClock, type RecordingStats } from '../../recording/session';
import { createListeners } from '../createStore';

/**
 * État publié de l'enregistreur : ce que les pages lisent (`useRecorder`), ses abonnés et ses alertes. Première
 * couche : n'importe aucune autre partie de `hooks/recorder/`. Il vit d'une sortie à l'autre.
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
  /** Le GPS n'a rien donné (n° 390) : rangée sans trace sous la muscu (`sport`, `activity`), partie sous celle-ci ; `null` sinon. */
  withoutTrace: WithoutTrace | null;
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
  /**
   * Lignes du journal que l'arrêt n'a pas pu écrire (stockage plein, lot 338), réécrites avant chaque rangement ; ''
   * quand le journal est entier sur l'appareil. Tant qu'il en reste, fermer l'application perdrait la fin de la trace.
   */
  unwrittenJournal: string;
  /** Précision de la vitesse de chaque point, en voile (`recordedSpeedAccuracy`), pour la fiche ; `null` sans elle. */
  speedAccuracy: SpeedAccuracy | null;
  /** Ceinture ou montre qui a donné la FC, si elle est marquée (lot 341), pour la fiche ; `null` sinon. */
  hrDevice: HeartDevice | null;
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
  /** `PendingSession.withoutTrace` : la carte de fin le dit. */
  withoutTrace: WithoutTrace | null;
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
  /**
   * Alerte rouge de la page, une cause à la fois (lot 313, `recording/recorderAlerts.ts`) : chacune se pose et se
   * retire seule ; le texte se compose à l'affichage (`recorderAlertText`).
   */
  alerts: RecorderAlerts;
  /** GPS perdu : plus de position depuis le délai du profil (lot 115) ; effacé à la position suivante. */
  gpsLost: boolean;
  /** Aucune position reçue depuis le départ, ou depuis la reprise d'un journal (lot 232) ; effacé à la première. */
  awaitingFix: boolean;
  /**
   * Début de l'attente de la première position (lot 384), en millisecondes : le départ, la reprise, ou le retour de la
   * localisation du téléphone ; `null` une fois la position venue, et au repos.
   */
  awaitingSinceMs: number | null;
  /**
   * Durée de cette attente, en millisecondes, posée à la première position de la session et gardée après l'arrêt,
   * jusqu'au départ suivant ; `null` avant elle, ou pour une session reprise qui avait déjà des positions.
   */
  firstFixWaitMs: number | null;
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
  alerts: NO_ALERTS,
  gpsLost: false,
  awaitingFix: false,
  awaitingSinceMs: null,
  firstFixWaitMs: null,
  locationOff: false,
  settlingAccuracyM: null,
  gpsRetrying: false,
  beltLost: false,
  beltAside: null,
  beltRetrying: false,
  resuming: false,
  landOnRecording: false,
};

/** Lu par la liaison du module, jamais recopié avant un `await` ; écrit par `setState` seul. */
export let state = INITIAL_STATE;
/**
 * Un abonné qui lève n'interrompt pas l'appelant (lot 232) : sans quoi l'arrêt resterait sur « stopping », GPS allumé,
 * ou la position gardée sauterait l'écriture du journal.
 */
const listeners = createListeners({ safe: true });

export const setState = (patch: Partial<RecorderState>): void => {
  state = { ...state, ...patch };
  listeners.notify();
};

/** Alertes de l'état avec le texte d'une cause posé, ou retiré (`null`), les autres gardées. */
export const alertsWith = (cause: RecorderAlertCause, text: string | null): RecorderAlerts => withAlert(state.alerts, cause, text);

/** Pose le texte d'une cause de l'alerte, ou la retire (`null`), sans toucher aux autres. */
export const setAlert = (cause: RecorderAlertCause, text: string | null): void => {
  const alerts = alertsWith(cause, text);
  if (alerts !== state.alerts) setState({ alerts });
};

export const subscribe = listeners.subscribe;

/** État de l'enregistreur, hors React. */
export const getRecorderState = (): RecorderState => state;

/** Changements d'état de l'enregistreur, hors React ; rend le désabonnement. */
export const subscribeToRecorder = (listener: () => void): (() => void) => subscribe(listener);

/** Abonnés aux positions reçues ; un abonné en échec n'arrête pas l'enregistrement. */
export const fixListeners = createListeners<[LocationFix]>({ safe: true });

/**
 * Chaque position nouvelle reçue pendant l'enregistrement, pause
 * automatique comprise (la source tourne encore) : la seule boucle sûre
 * écran éteint. Rend le désabonnement.
 */
export const subscribeToFixes = (listener: (fix: LocationFix) => void): (() => void) => fixListeners.subscribe(listener);

/** Abonnés aux positions de la pause manuelle (la carte du direct, `useLivePosition`). */
export const pausePositionListeners = createListeners({ safe: true });

export const isBusy = (): boolean => state.status !== 'idle';

/** Vrai tant qu'un enregistrement est en cours : la touche retour ne doit pas fermer l'application. */
export const isRecordingActive = (): boolean => isBusy();

/** Vrai pendant l'enregistrement, en cours ou en pause : les boutons de secours n'agissent que là. */
export const recordingNow = (): boolean => state.status === 'recording' || state.status === 'paused';

/** L'application est revenue sur Enregistrer après une reprise silencieuse. */
export const acknowledgeRecordingLanding = (): void => {
  if (state.landOnRecording) setState({ landOnRecording: false });
};

/** Efface le compte rendu de la dernière session et toute l'alerte. */
export const dismissRecorderResult = (): void => setState({ saved: null, alerts: NO_ALERTS });
