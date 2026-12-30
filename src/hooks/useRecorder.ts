import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LocationFix } from '../platform/location';
import { displayedDurationMs } from '../recording/session';
import { getLivePosition, subscribeToLivePosition } from './recorder/live';
import { state, subscribe, type RecorderState, type RecorderStatus } from './recorder/store';

/**
 * Enregistreur de session. Il vit hors des composants, dans `hooks/recorder/`,
 * dont ce module est le seul point d'entrée : on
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
 * session se fait depuis la mémoire. Le rangement appartient à l'enregistreur, pas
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
 * là aussi, un point d'heure seule à la pause et un à la reprise bornent la
 * durée quand la ceinture se tait (`keepTimePoint`, lot 338) ;
 * pas de pause automatique. À l'arrêt, un dernier point sans FC fait aller la
 * durée jusqu'à lui (`withStopPoint`).
 */

export { BELT_LOST_ERROR, GPS_LOST_ERROR } from '../recording/recorderAlerts';
export {
  acknowledgeRecordingLanding, dismissRecorderResult, getRecorderState, isRecordingActive, subscribeToFixes, subscribeToRecorder,
} from './recorder/store';
export type { InterruptedSession, LeftCapture, MotionLeft, PendingSession, RecorderState, RecorderStatus, SavedSession } from './recorder/store';
export {
  getLastFix, getLiveFixes, getLiveHeadingFixes, getLiveHeartSegments, getLivePosition, getLiveSegmentCount, getLiveSegments, getRecordedTest, getRecordingStartMs,
  isGpsSettling, isManualResumePending,
} from './recorder/live';
export { openRecordingLocationSettings, retryRecordingGps } from './recorder/watches';
export { retakeRecordingBelt, retryRecordingBelt, stopRecordingBeltSearch } from './recorder/belt';
export { motionCaptureWarning } from './recorder/capture';
export { discardFailedSession, retryLeftCapture, savePendingSession } from './recorder/pending';
export { recoverInterruptedRecording } from './recorder/recovery';
export type { JournalRecovery } from './recorder/recovery';
export {
  changeRecordingActivity, continuePendingSession, pauseRecording, resumeRecording, setRecordingPaused, startRecording, stopRecording,
  togglePauseRecording,
} from './recorder/commands';
export { addRecordingMark, noteFitnessTest, noteIntervalRun } from './recorder/notes';

/**
 * Position de la carte du direct, pour la carte seule (point 210) : redessine à chaque position gardée, et en pause
 * manuelle ou pendant le calage du GPS à chaque position reçue ; `null` au repos.
 */
export const useLivePosition = (): LocationFix | null => useSyncExternalStore(subscribeToLivePosition, getLivePosition);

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
