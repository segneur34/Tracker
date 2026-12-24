import type { Activity } from '../../core/activities';
import { errorMessage } from '../../core/basics';
import { getSportProfile, hasPositions, sportTreatment } from '../../core/sportProfiles';
import { recordingJournal } from '../../platform/files';
import { readLoggedFixes, type LocationFix } from '../../platform/location';
import { parseJournal, type ParsedJournal } from '../../recording/journal';
import {
  catchUpFromNativeLog, parseNativeLog, speedAccuracyOf, withCaughtUpLines, type CatchUpSettings, type NativeCatchUp, type NativeLog,
  type SpeedAccuracy,
} from '../../recording/nativeLog';
import { isNewerFix, roundFix, splitIntoSegments } from '../../recording/session';
import { effectiveRecordingProfile } from '../../settings/storedSettings';
import { flushJournal } from './journalWriter';
import { rec } from './session';
import type { RecorderState } from './store';

/**
 * Rattrapage : ce que le service de position du téléphone a écrit sans la page (`recording/nativeLog.ts`) complète le
 * journal, à la réouverture comme à l'arrêt, et dit où en était la session.
 */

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
export const catchUpJournal = async (text: string, parsed: ParsedJournal, activity: Activity | null): Promise<CaughtUpJournal> => {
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
export const segmentsCaughtUpAtStop = async (activity: Activity): Promise<LocationFix[][] | null> => {
  try {
    const log = parseNativeLog(await readLoggedFixes(lastFixMsOf(rec.fixes)));
    if (log === null || log.session !== rec.startedAtMs) return null;
    const receivedMs = rec.lastReceivedMs;
    if (!log.entries.some((entry) => entry.kind === 'fix' && isNewerFix(receivedMs, roundFix(entry.fix)))) return null;
    // Ce qui attend encore d'être écrit (le point de l'arrêt) va au journal d'abord : il est relu tel qu'il est.
    await flushJournal();
    const text = await recordingJournal.read();
    if (text === null) return null;
    const { parsed, catchUp } = await catchUpJournal(text, parseJournal(text), activity);
    // Jamais moins que la mémoire : un journal en retard d'une écriture ne lui fait rien perdre.
    if (catchUp.lines.length === 0 || parsed.fixes.length < rec.fixes.length) return null;
    return splitIntoSegments(parsed.fixes, parsed.breaks);
  } catch (err) {
    console.warn(`[arrêt] rattrapage impossible, la trace reçue est gardée : ${errorMessage(err, 'erreur inconnue')}`);
    return null;
  }
};

/** Attente au plus de la lecture entière du journal du service : au-delà, la session se range sans la précision. */
const SPEED_ACCURACY_READ_MS = 5000;

/**
 * Précision de la vitesse des points d'une session de voile qui se range (`speedAccuracyOf`, lot 338). Le journal du
 * service est relu en entier : le rattrapage n'en lit que la fin. À appeler avant `clearLoggedFixes`. `null` hors
 * voile, sans journal de cette session (`startedAtMs`), illisible ou trop long à venir : jamais d'erreur, la trace
 * n'attend pas cette mesure annexe.
 */
export const recordedSpeedAccuracy = async (
  activity: Activity | null, startedAtMs: number | null, segments: ReadonlyArray<ReadonlyArray<LocationFix>>
): Promise<SpeedAccuracy | null> => {
  if (activity === null || startedAtMs === null || sportTreatment(activity.base) !== 'voile') return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const tooLate = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('lecture trop longue')), SPEED_ACCURACY_READ_MS);
    });
    const log = parseNativeLog(await Promise.race([readLoggedFixes(null), tooLate]));
    return log !== null && log.session === startedAtMs ? speedAccuracyOf(log, segments) : null;
  } catch (err) {
    console.warn(`[arrêt] précision de la vitesse non gardée : ${errorMessage(err, 'erreur inconnue')}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Retient l'heure sous laquelle une position reçue est une redélivrance : la plus tardive de ce que le rattrapage a
 * lu du journal du service, gardé ou non, et de la dernière position gardée. Les positions d'une pause manuelle,
 * que le service a écrites sans que rien n'en soit gardé, ne reviennent ainsi ni par l'écoute ni à l'arrêt.
 */
export const markCaughtUp = (catchUp: NativeCatchUp): void => {
  const known = [catchUp.phase.lastReceivedMs, catchUp.caughtUpToMs, lastFixMsOf(rec.fixes)].filter((ms): ms is number => ms !== null);
  rec.lastReceivedMs = known.length > 0 ? Math.max(...known) : null;
};

/**
 * Pose dans la session ce que le rattrapage dit de sa suite : frontière de segment à venir, ancre de la pause
 * automatique, calage du GPS en cours, heure de la dernière position connue (`markCaughtUp`). Rend la pause en cours,
 * manuelle ou automatique, pour l'état.
 */
export const applyCatchUpPhase = (catchUp: NativeCatchUp): Pick<RecorderState, 'pausedReason' | 'pauseClock'> => {
  const { phase } = catchUp;
  rec.pendingBreak = phase.pendingBreak;
  rec.manualBreakAutoPartMs = phase.manualBreakAutoPartMs;
  rec.belowSinceMs = phase.belowSinceMs;
  // Calage du GPS en cours pendant la fermeture : la réception en direct le poursuit depuis la même première position.
  rec.settleFirstMs = phase.settleFirstMs;
  markCaughtUp(catchUp);
  if (phase.manualPause) {
    return { pausedReason: 'manual', pauseClock: { sinceMs: phase.manualPause.atMs - phase.manualPause.autoPartMs, frozenAtMs: phase.manualPause.atMs } };
  }
  if (phase.autoPausedSinceMs !== null) return { pausedReason: 'auto', pauseClock: { sinceMs: phase.autoPausedSinceMs, frozenAtMs: null } };
  return { pausedReason: null, pauseClock: null };
};
