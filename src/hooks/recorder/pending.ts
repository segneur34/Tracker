import type { Activity } from '../../core/activities';
import { errorMessage } from '../../core/basics';
import type { SessionMark } from '../../core/sessionMarks';
import { DEFAULT_RECORDING } from '../../core/sportProfiles';
import type { HeartDevice } from '../../core/watchHeartRate';
import { isTrackJobTimeout } from '../../library/trackWorkerClient';
import { recordingJournal } from '../../platform/files';
import { clearLoggedFixes } from '../../platform/location';
import { readMotionCapture, removeMotionCapture, type MotionCapture } from '../../platform/motion';
import type { SessionTest } from '../../recording/fitnessTest';
import type { IntervalSeries } from '../../recording/intervalTimer';
import { NO_ALERTS, joinMessages, rangeFailureText } from '../../recording/recorderAlerts';
import {
  MIN_TRACK_POSITIONS, recordedHeartDevice, recordedSessionGpx, recordedWithPositions, withoutTrack, type RecordedTrack,
} from '../../recording/resume';
import { effectiveFoil, effectiveRecordingProfile, readStoredActivities } from '../../settings/storedSettings';
import { saveRecordedSession } from '../useSessionLibrary';
import { withMeasuredCadence } from './capture';
import { recordedSpeedAccuracy } from './catchUp';
import { appendJournal } from './journalWriter';
import { running } from './queue';
import { alertsWith, isBusy, setState, state, type LeftCapture, type PendingSession, type SavedSession } from './store';

/**
 * Session terminée : construction de son GPX, rangement dans la bibliothèque, capture illisible laissée sur l'appareil,
 * suppression après un échec. Le rangement en cours et les captures laissées vivent d'une sortie à l'autre.
 */

/**
 * Construit le GPX de segments, sans le ranger : le journal reste jusqu'à ce
 * qu'il soit écrit (`rangePendingSession`). Rend `null`, journal effacé, s'il y a moins de
 * deux positions au total (sans position : deux points à l'heure, FC ou non,
 * point de l'arrêt compris, lot 210 ; sans aucune FC, un intervalle du
 * minuteur hors pauses au moins) : aucune trace ne s'en tire, il n'y a rien à
 * garder. Une sortie à positions que le GPS n'a pas suivie garde pourtant son cœur, ses séances, ses repères et son
 * test, et ses capteurs avec eux : elle est rangée sans trace (`withoutTrack`, n° 390), jusqu'à `endedAtMs`. `startedAtMs` : le départ de la session, qui reconnaît le journal du
 * service, d'où vient la précision de la vitesse (`recordedSpeedAccuracy`). `hrDevice` : l'appareil cardio tenu, gardé
 * s'il a donné une FC (`recordedHeartDevice`).
 */
export const buildPendingSession = async (
  started: Activity | null,
  received: RecordedTrack,
  recovered: boolean,
  intervals: IntervalSeries[],
  marks: SessionMark[],
  motion: MotionCapture | null,
  test: SessionTest | null,
  startedAtMs: number | null,
  hrDevice: HeartDevice | null,
  endedAtMs: number | null
): Promise<PendingSession | null> => {
  const { intervalMs, settleMinWaitS } = started ? effectiveRecordingProfile(started) : DEFAULT_RECORDING;
  const trackless = withoutTrack(started, received, { intervals, marks, test }, { startedAtMs, endedAtMs }, readStoredActivities(), settleMinWaitS);
  const activity = trackless?.activity ?? started;
  const recorded = trackless?.recorded ?? received;
  const sport = activity?.base ?? null;
  const withPositions = recordedWithPositions(sport, recorded);
  // La cadence ne se lit que s'il y a une trace à garder (`recordedSessionGpx` en décide de même, sur le même compte).
  const enough = withPositions && recorded.segments.reduce((n, s) => n + s.length, 0) >= MIN_TRACK_POSITIONS;
  const measured = enough ? await withMeasuredCadence(recorded.segments, sport, motion) : { segments: recorded.segments, bytes: null };
  const gpx = recordedSessionGpx(activity, { ...recorded, segments: measured.segments }, trackless ? 0 : intervalMs, started?.name);
  if (!gpx) {
    await recordingJournal.remove();
    await clearLoggedFixes();
    if (withPositions && motion) await removeMotionCapture(motion.path);
    return null;
  }
  return {
    ...gpx, sport, activity, withoutTrace: trackless && { activity: started }, recovered, canContinue: false, intervals, marks,
    motion: withPositions || trackless ? motion : null, motionBytes: measured.bytes, test, warning: null, interruptedAtMs: null, stopReason: null,
    unwrittenJournal: '',
    speedAccuracy: withPositions ? await recordedSpeedAccuracy(activity, startedAtMs, measured.segments) : null,
    hrDevice: recordedHeartDevice(hrDevice, recorded),
  };
};

/** Session rangée sans sa capture, par nom de fichier : de quoi la ranger de nouveau, capture comprise (`retryLeftCapture`). */
const leftSessions = new Map<string, PendingSession>();

/**
 * Écrit d'abord au journal ce que l'arrêt n'avait pas pu y écrire (stockage plein, lot 338) : s'il n'y a de place que
 * pour lui, plus rien ne se perd à fermer l'application. Rend la session, son journal entier ou non.
 */
const withJournalWritten = async (pending: PendingSession): Promise<PendingSession> => {
  if (pending.unwrittenJournal === '' || !(await appendJournal(pending.unwrittenJournal))) return pending;
  const written: PendingSession = { ...pending, unwrittenJournal: '' };
  setState({ pending: written });
  return written;
};

/**
 * Range la session dans la bibliothèque, puis efface le journal et la
 * capture. Le journal est d'abord complété s'il ne l'était pas
 * (`withJournalWritten`) ; en échec, le rangement est tenté quand même. Rend la session rangée, ou `null` si l'écriture échoue : la
 * session reste alors hors de la mémoire (`pending`, `rangeFailed`), journal
 * compris, et l'alerte le dit, sans rassurer à tort tant que le journal n'est
 * pas entier sur l'appareil (`rangeFailureText`). Une capture absente : rangée sans elle. Une
 * capture qui existe mais ne se lit pas : rangée sans elle aussi, mais le
 * fichier reste sur l'appareil, jamais effacé (`SavedSession.motionLeft`).
 * Réussi, le rangement garde l'alerte de l'arrêt (capteurs incomplets), sauf
 * celle du journal, qui ne sert plus, et sauf après un échec, dont il efface le
 * message.
 */
const rangePendingSession = async (
  stopped: PendingSession, rangedBy: SavedSession['rangedBy']
): Promise<SavedSession | null> => {
  const pending = await withJournalWritten(stopped);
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
      pending.content, pending.sport, pending.activity?.id ?? null, pending.intervals, motion, pending.marks, foil, pending.test,
      pending.speedAccuracy, pending.hrDevice
    );
    await recordingJournal.remove();
    // Le journal du service n'a plus rien à compléter ; la notification laissée par sa garde part avec lui.
    await clearLoggedFixes();
    if (pending.motion && unreadable === null) await removeMotionCapture(pending.motion.path);
    const saved: SavedSession = {
      fileName: file ?? pending.fileName, libraryFile: file, location, content: pending.content, sport: pending.sport, activity: pending.activity,
      withoutTrace: pending.withoutTrace, pointCount: pending.pointCount, recovered: pending.recovered, intervals: pending.intervals, marks: pending.marks,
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
    setState({ pending: null, rangeFailed: false, saved, alerts: state.rangeFailed ? NO_ALERTS : alertsWith('write', null) });
    return saved;
  } catch (err) {
    // Résumé arrêté au délai du calcul de fond (lot 245) : rien d'illisible, le journal gardé est rangé par « Réessayer »
    // ou repris à la prochaine ouverture (`recoverOnce`).
    const failure = rangeFailureText(isTrackJobTimeout(err) ? null : errorMessage(err, 'erreur inconnue'), pending.unwrittenJournal === '');
    // Le premier échec s'ajoute au message de l'arrêt (capteurs incomplets), un nouvel échec le remplace seul.
    setState({ rangeFailed: true, alerts: alertsWith('outcome', state.rangeFailed ? failure : joinMessages(state.alerts.outcome, failure)) });
    return null;
  }
};

/** Rangement en cours (`RecorderState.analyzing`), rendu à qui le redemande ; `null` sinon. */
export let ranging: Promise<SavedSession | null> | null = null;

/**
 * Lance le rangement de `pending` (`rangePendingSession`). Il appartient au module, pas à la page, qu'on peut quitter
 * et rouvrir pendant le calcul (lot 161) : un second appel pendant qu'il tourne rend la même promesse, sans en lancer
 * un autre. `analyzing` retombe à sa fin, réussie ou non.
 */
export const startRanging = (pending: PendingSession, rangedBy: SavedSession['rangedBy']): Promise<SavedSession | null> => {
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
      session.content, session.sport, session.activity?.id ?? null, session.intervals, bytes, session.marks, foil, session.test,
      session.speedAccuracy, session.hrDevice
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
    setState({ alerts: { outcome: `Session non supprimée : ${errorMessage(err, 'erreur inconnue')}. Elle reste sur l'appareil.` } });
    return false;
  }
  await clearLoggedFixes();
  if (pending.motion) await removeMotionCapture(pending.motion.path).catch(() => undefined);
  setState({ pending: null, rangeFailed: false, alerts: NO_ALERTS });
  return true;
};
