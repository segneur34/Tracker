import type { SessionMark } from '../../core/sessionMarks';
import type { RecordingProfile } from '../../core/sportProfiles';
import type { HeartDevice } from '../../core/watchHeartRate';
import type { HeartRateBelt } from '../../platform/heartRate';
import type { LocationFix, LocationSource, StopLocation } from '../../platform/location';
import type { SessionTest } from '../../recording/fitnessTest';
import { START_GPS_WATCH, type GpsWatchState } from '../../recording/gpsWatch';
import type { IntervalRun } from '../../recording/intervalTimer';
import type { HeartRateFix } from '../../recording/session';

/**
 * Session en cours d'enregistrement : tout ce qui naît et disparaît avec elle, dans un seul objet, remplacé d'un coup
 * au départ, à l'arrêt et à l'abandon d'une reprise. Ce qui vit d'une sortie à l'autre (état publié, file d'écriture,
 * verrou des commandes, écoutes des veilles, numéro des essais de la ceinture) reste dans le module qui s'en sert.
 */
export interface RecordingSession {
  fixes: LocationFix[];
  /** Indices, dans `fixes`, où reprend un nouveau segment (une pause à chacun). */
  segmentBreaks: number[];
  /**
   * Session sans position (muscu) : mesures de la ceinture gardées, à la place des positions. Sortie à positions tant
   * qu'elle n'a pas de trace (`MIN_TRACK_POSITIONS`, n° 390) : le cœur et l'heure qui la rangeraient sans elle.
   */
  heartFixes: HeartRateFix[];
  /** Indices, dans `heartFixes`, où reprend un nouveau segment. */
  heartBreaks: number[];
  /**
   * Lignes de `heartFixes` d'une sortie à positions, retenues hors du journal tant que le GPS a encore un délai
   * ordinaire pour venir (`gpsLostDelayS`) ; `null` une fois écrites : les suivantes y vont tout de suite.
   */
  heldLines: string | null;
  /** Positions reçues pendant la pause manuelle en cours, pour la carte seule : jamais gardées. */
  pauseFixes: LocationFix[];

  /** Vrai pendant l'enregistrement d'une session sans position : ses points sont les mesures de la ceinture. */
  heartOnly: boolean;
  /** Session sans position partie sans la ceinture (lot 210) : ses points sont d'heure seule, posés par `clockTimer`. */
  withoutBelt: boolean;
  /** La session vient d'un journal relu : à l'arrêt, une capture d'avant la coupure se retrouve par son fichier. */
  resumedSession: boolean;
  /** Instant du démarrage, à l'horloge : le début de la fenêtre des séances du compteur. */
  startedAtMs: number;
  /** Réglage effectif de la session en cours : celui de son activité, relu quand elle change. */
  currentProfile: RecordingProfile | null;
  /** Source active, gardée pour relancer une pause manuelle sans la redemander à la page. */
  currentSource: LocationSource | null;

  /**
   * Dernière position reçue, redélivrances comprises : distinct de
   * `stats.lastMs`, qui gèle pendant une pause alors que la source continue
   * d'envoyer des positions (pause automatique).
   */
  lastReceivedMs: number | null;
  /** Position de `lastReceivedMs` : celle d'un repère posé en pause automatique, où rien n'est gardé dans `fixes`. */
  lastReceivedFix: LocationFix | null;
  /** Instant de réception de `lastReceivedFix`, à l'horloge : l'heure d'un repère en suit l'écart. */
  lastReceivedAtMs: number | null;
  /** Depuis quand la vitesse est sous le seuil d'auto-pause, ou `null`. */
  belowSinceMs: number | null;
  /** Une pause vient de se terminer : le prochain point gardé ouvre un nouveau segment. */
  pendingBreak: boolean;
  /**
   * Le saut vient d'une pause manuelle (lot 158) : la part de l'écart passée en pause automatique avant
   * l'appui sur Pause (qui reste comptée), `null` sinon. Le premier point gardé retranche le reste de la durée.
   */
  manualBreakAutoPartMs: number | null;
  /** Le GPS s'est calé : une position a été jugée calée (`judgeSettle`), ou une est déjà gardée ; le calage ne joue plus. */
  settled: boolean;
  /** Pendant le calage, heure de la première position vue ; `null` avant elle ou hors calage. */
  settleFirstMs: number | null;
  /** Dernière position reçue pendant le calage, pour la carte seule : jamais gardée ; `null` hors calage. */
  settlingFix: LocationFix | null;
  /** Dernière erreur signalée par la source (localisation coupée…), effacée de l'état à la position suivante. */
  sourceError: string | null;

  /** Lignes du journal pas encore écrites, prises au moment de l'écriture (`flushJournal`). */
  pendingLines: string;
  lastFlushMs: number | null;
  /** La même, pour les points à l'heure d'une sortie sans trace (n° 390) : horloge du téléphone, qui peut avancer sur celle du GPS. */
  lastTracklessFlushMs: number | null;

  /** Séances du compteur confiées pendant l'enregistrement, chacune dans son dernier état. */
  intervalRuns: Map<number, IntervalRun>;
  /** Repères posés pendant l'enregistrement, dans l'ordre. */
  marks: SessionMark[];
  /** Test guidé de l'enregistrement, dans son dernier état ; `null` sans test. */
  currentTest: SessionTest | null;

  /** Veille du GPS de l'enregistrement en cours. */
  gpsWatch: GpsWatchState;
  /** Vrai si l'enregistrement en cours veille sur son GPS (`watchesGps`), fixé au départ comme les options de la source. */
  gpsWatchOn: boolean;
  /** Veille de la ceinture de l'enregistrement en cours. */
  beltWatch: GpsWatchState;
  /** Vrai dès qu'une ceinture est tenue par l'enregistrement. */
  beltWatchOn: boolean;

  /** Écart toléré entre une mesure de la ceinture et une position, en secondes ; `null` sans ceinture. */
  heartRateMaxAgeS: number | null;
  /**
   * Ceinture demandée par la session et son écart toléré, gardés même quand elle est rendue (injoignable, plus
   * cherchée) : « Réessayer » et « Reprendre la ceinture » la redemandent (lot 232). `null` si la session n'en a pas.
   */
  recordingBelt: { belt: HeartRateBelt; maxAgeS: number } | null;
  /**
   * Ceinture ou montre, d'après la marque de l'appareil tenu par la session (`HeartRateBelt.kind`, lot 341), avec ou sans
   * position, pour la fiche ; `null` : sans appareil, non marqué, ou deux appareils de sortes différentes.
   */
  hrDevice: HeartDevice | null;

  // À rendre avant tout remplacement : `stopClock`, `stopGpsWatch`, l'arrêt de la source, `releaseRecordingBelt`.

  /** Minuteur des points d'heure seule d'une session sans ceinture, ou d'une sortie encore sans trace ; `null` sinon. */
  clockTimer: ReturnType<typeof setInterval> | null;
  /** Fin de « nouvelle tentative… » du GPS ; `null` hors de ce retour. */
  gpsRetryTimer: ReturnType<typeof setTimeout> | null;
  stopSource: StopLocation | null;
  /** Rend la ceinture et se désabonne de ses mesures ; `null` sans ceinture. */
  dropBelt: (() => void) | null;
}

/** Session au départ, avec ce que `init` en dit. Appelée aussi à l'import : ne lit ni réglage ni horloge. */
export const newSession = (init: Partial<RecordingSession> = {}): RecordingSession => ({
  fixes: [],
  segmentBreaks: [],
  heartFixes: [],
  heartBreaks: [],
  heldLines: '',
  pauseFixes: [],
  heartOnly: false,
  withoutBelt: false,
  resumedSession: false,
  startedAtMs: 0,
  currentProfile: null,
  currentSource: null,
  lastReceivedMs: null,
  lastReceivedFix: null,
  lastReceivedAtMs: null,
  belowSinceMs: null,
  pendingBreak: false,
  manualBreakAutoPartMs: null,
  settled: false,
  settleFirstMs: null,
  settlingFix: null,
  sourceError: null,
  pendingLines: '',
  lastFlushMs: null,
  lastTracklessFlushMs: null,
  intervalRuns: new Map(),
  marks: [],
  currentTest: null,
  gpsWatch: START_GPS_WATCH,
  gpsWatchOn: false,
  beltWatch: START_GPS_WATCH,
  beltWatchOn: false,
  heartRateMaxAgeS: null,
  recordingBelt: null,
  hrDevice: null,
  clockTimer: null,
  gpsRetryTimer: null,
  stopSource: null,
  dropBelt: null,
  ...init,
});

/**
 * La session en cours, lue par la liaison du module : toujours `rec.x`, jamais recopiée dans une variable. Elle peut
 * être remplacée pendant un `await`, et l'écriture en file du journal, par exemple, doit lire celle du moment.
 */
export let rec: RecordingSession = newSession();

/** Remplace la session d'un coup ; ses ressources sont rendues avant, par l'appelant. */
export const replaceSession = (next: RecordingSession): void => {
  rec = next;
};
