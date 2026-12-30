import type { SessionMark } from '../../core/sessionMarks';
import type { SessionTest } from '../../recording/fitnessTest';
import type { IntervalRun } from '../../recording/intervalTimer';
import { journalIntervalsLine, journalNoteLine, journalTestLine } from '../../recording/journal';
import { flushJournal } from './journalWriter';
import { getLastFix } from './live';
import { rec } from './session';
import { setState, state } from './store';

/** Ce que d'autres confient à l'enregistrement en cours : séances du compteur, test guidé, repères du bouton « Note ». */

/**
 * Séance du compteur du fractionné, dans son état du moment : gardée pour la
 * session et écrite dans le journal, pour survivre à un plantage. Sans effet
 * hors d'un enregistrement. Pendant le démarrage, la ligne attend le premier
 * paquet du journal, écrit après son en-tête.
 */
export const noteIntervalRun = (run: IntervalRun): void => {
  if (state.status === 'idle') return;
  rec.intervalRuns.set(run.startedAtMs, run);
  rec.pendingLines += journalIntervalsLine(run);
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
  rec.currentTest = test;
  if (!journal) return;
  rec.pendingLines += journalTestLine(test);
  if (state.status === 'recording' || state.status === 'paused') void flushJournal();
};

/**
 * Bouton « Note » : pose un repère à cet instant, à la dernière position
 * reçue (pause comprise), écrit tout de suite dans le journal. Rend le repère
 * et son numéro, ou `null` hors d'un enregistrement. Sans position (muscu, GPS qui n'a encore rien donné), ou avant
 * le premier point gardé (calage du GPS au départ), le repère est à l'heure seule.
 */
export const addRecordingMark = (): { mark: SessionMark; n: number } | null => {
  if (state.status !== 'recording' && state.status !== 'paused') return null;
  const fix = rec.heartOnly ? null : rec.lastReceivedFix ?? getLastFix();
  // À l'heure des positions s'il y en a, pas à celle de l'horloge (qui en diffère pendant un rejeu) : celle de la dernière
  // position, plus le temps écoulé depuis sa réception (pause manuelle). Sans position (muscu, ou aucune reçue encore) : à l'horloge seule.
  const sinceFixMs = fix !== null && fix === rec.lastReceivedFix && rec.lastReceivedAtMs !== null ? Math.max(0, Date.now() - rec.lastReceivedAtMs) : 0;
  // Trace pas encore commencée, GPS muet (n° 392) ou en calage (lot 232), pause comprise : aucune position fiable ; repère à l'heure
  // seule, que l'analyse rattache au départ de la trace (`locateMarks`). Jamais avant l'heure du départ : la reprise
  // après coupure ne garde que les repères comptés depuis elle (`recording/resume.ts`).
  const located = fix !== null && (rec.settled || rec.fixes.length > 0);
  const atMs = fix ? fix.timeMs + sinceFixMs : Date.now();
  const mark: SessionMark = located
    ? { timeMs: atMs, lat: fix.lat, lon: fix.lon, label: null }
    // Le calage ne joue que sur un GPS qui donne son incertitude, à l'heure du téléphone (jamais un rejeu).
    : { timeMs: rec.settlingFix !== null ? Math.max(atMs, rec.startedAtMs) : atMs, lat: null, lon: null, label: null };
  rec.marks = [...rec.marks, mark];
  setState({ marks: rec.marks });
  rec.pendingLines += journalNoteLine(mark);
  void flushJournal();
  return { mark, n: rec.marks.length };
};
