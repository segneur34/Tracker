import { errorMessage } from '../../core/basics';
import { WATCH_DIR } from '../../core/folderNames';
import { parseGpx } from '../../core/gpxParser';
import { rawPointTimeMs } from '../../core/kinematics';
import { hasPositions } from '../../core/sportProfiles';
import { WATCH_HEART_RULES, chooseWatchHeart, type WatchHeartTrace } from '../../core/watchHeartRate';
import { sessionPath } from '../../library/folderLayout';
import type { LibrarySession } from '../../library/record';
import { summarizeGpxOptions } from '../../library/summarizeGpx';
import { withSummary } from '../../library/summaryOptions';
import { runInWorker } from '../../library/trackWorkerClient';
import { heartRateGapS, isWatchGpx } from '../../library/watchHeart';
import { watchTracePath, watchTracesIn, watchTracesOf, type WatchTrace } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { sessionDraftStore } from '../sessionDraftStore';
import { findSession, hydrateSession, lib, removing, replaceSession } from './memory';
import { isWritePending, noteRecordEdits, writeRecordNow } from './recordWrites';
import { libraryState } from './store';
import { sessionSummarySettings, summaryInputsChanged } from './summarySettings';

/**
 * FC de la montre dans les sessions du téléphone (lot 296, étape 2) : à la fin de chaque passage des traces de la montre
 * (`watchTraces.ts` : au lancement, après un branchement, après une synchronisation), chaque session enregistrée par le
 * téléphone qu'une trace de `montre/` recouvre reçoit sa FC dans sa fiche si la ceinture n'a presque rien donné
 * (`chooseWatchHeart`). Le GPX n'est jamais touché. La fiche voyage ensuite par la synchronisation ordinaire.
 *
 * - Sans rien demander ni rien dire. Une fiche qui porte déjà la FC de ces traces n'est ni relue ni réécrite.
 * - Jamais d'écriture pendant un import ou une synchronisation (`importing`), dont le plan tient les fiches pour ce qu'il a
 *   listé : la pose s'arrête, sans les attendre ni les retenir, et reprend quand ils finissent.
 * - Session à brouillon, écriture en attente, fiche en lecture seule ou lecture qui échoue : au passage suivant.
 * - Une trace dont on n'est pas sûr qu'elle vienne d'une montre (`isWatchGpx`) ne donne pas de FC ; une séance sans
 *   positions (muscu, nuit) n'en reçoit pas.
 */

/** Ce qui a déjà été lu pendant ce lancement et ne donne rien : une session et ses traces, relues seulement si l'une change. */
const settled = new Map<string, string>();
/** Dossier où `settled` a été lu : il est vidé dès que la mémoire en change. */
let settledIn: MemoryFolder | null = null;

/** Traces lues pendant un passage : leur FC, `null` si elle ne vient pas d'une montre ou s'il n'y en a pas. */
type ReadTraces = Map<string, WatchHeartTrace | null>;

const readTrace = async (f: MemoryFolder, trace: WatchTrace, read: ReadTraces): Promise<WatchHeartTrace | null> => {
  const known = read.get(trace.name);
  if (known !== undefined) return known;
  const text = await f.readText(watchTracePath(trace.name));
  const samples = text === null || !isWatchGpx(text)
    ? []
    : parseGpx(text).rawPoints.flatMap((p) => (p.hr === undefined ? [] : [{ timeMs: rawPointTimeMs(p), hr: p.hr }]));
  const found = samples.length > 0 ? { startMs: trace.startMs, endMs: trace.endMs, samples } : null;
  read.set(trace.name, found);
  return found;
};

/** Vrai si la fiche dit déjà, sans lire le GPX, que la ceinture couvre assez la sortie : la FC du résumé est la sienne. */
const beltCovers = ({ record: { summary, hrSource } }: LibrarySession): boolean =>
  !hrSource && (summary.heartRate?.coveredS ?? 0) * 1000 >= WATCH_HEART_RULES.minBeltShare * (summary.endMs - summary.startMs);

/** Vrai si une session peut recevoir la FC de la montre à l'instant : rien n'y est en cours de saisie ni d'écriture. */
const isFree = ({ file, readOnly }: LibrarySession): boolean =>
  !readOnly && !removing.has(file) && !isWritePending(file) && sessionDraftStore.get(file) === null;

/** Vrai si la fiche porte déjà la FC de ces traces-là. */
const alreadyGiven = ({ record: { hrSource } }: LibrarySession, traces: readonly Pick<WatchTrace, 'startMs' | 'endMs'>[]): boolean =>
  hrSource !== undefined && hrSource.startMs === Math.min(...traces.map((t) => t.startMs)) && hrSource.endMs === Math.max(...traces.map((t) => t.endMs));

/**
 * Donne sa FC à une session : tout est lu et calculé d'abord, résumé compris, sans rien changer ; la fiche n'est posée et
 * écrite qu'à la fin, d'un geste, si rien n'a bougé. `later` : un import ou une synchronisation court à cet instant.
 */
const giveHeart = async (
  f: MemoryFolder, session: LibrarySession, traces: readonly WatchTrace[], read: ReadTraces, mayWrite: () => boolean,
): Promise<'done' | 'later'> => {
  if (alreadyGiven(session, traces)) return 'done';
  const { file, record: { sport } } = session;
  const heartTraces: WatchHeartTrace[] = [];
  for (const trace of traces) {
    const heart = await readTrace(f, trace, read);
    if (heart) heartTraces.push(heart);
  }
  // De nouveau, sans les traces écartées (pas d'une montre, sans FC) : l'origine posée ne dit que les autres.
  if (heartTraces.length === 0 || alreadyGiven(session, heartTraces)) return 'done';
  const text = await f.readText(sessionPath(file));
  if (text === null) return 'done';
  const { heart } = chooseWatchHeart(parseGpx(text).rawPoints, heartTraces, heartRateGapS(sport));
  if (!heart) return 'done';
  await hydrateSession(f, file);
  const before = findSession(file)?.record;
  if (!before) return 'done';
  const analyzed = await runInWorker('summarize', text, summarizeGpxOptions({ ...before, ...heart }, sessionSummarySettings(before)));
  if (!analyzed) return 'done';
  // La session a pu changer, partir, ou s'ouvrir à une saisie pendant ces lectures ; un import, commencer. Du test à
  // l'écriture lancée, rien ne s'intercale : une synchronisation qui part ensuite attend cette seule écriture, comme
  // celle d'une saisie (`settleRecordWrites`).
  if (libraryState().importing) return 'later';
  const current = findSession(file);
  if (!mayWrite() || !current || current.partial || !isFree(current) || summaryInputsChanged(before, current.record)) throw new Error('session occupée');
  const record = withSummary({ ...current.record, ...heart }, analyzed.summary);
  noteRecordEdits(file, current.record, record);
  replaceSession({ ...current, record });
  // Une écriture qui échoue est dite et retentée comme toute saisie (`unwritten`).
  await writeRecordNow(file);
  return 'done';
};

/**
 * Donne la FC de la montre aux sessions qui en ont besoin ; un second passage ne change rien. `mayWrite` : la mémoire
 * permet encore d'écrire dans `f`. Rend vrai s'il s'est arrêté devant un import ou une synchronisation : l'appelant refait
 * un passage quand ils finissent. Ne les attend jamais, et ne lève pas.
 */
export const tendWatchHeart = async (f: MemoryFolder, mayWrite: () => boolean): Promise<boolean> => {
  if (settledIn !== f) settled.clear();
  settledIn = f;
  const read: ReadTraces = new Map();
  try {
    const traces = watchTracesIn(await f.list(WATCH_DIR));
    if (traces.length === 0) return false;
    for (const { file, record } of lib.all) {
      if (record.source !== 'enregistrement' || (record.sport !== null && !hasPositions(record.sport))) continue;
      const own = watchTracesOf(record.summary, traces);
      const session = findSession(file);
      if (own.length === 0 || !session || beltCovers(session) || !isFree(session)) continue;
      const key = own.map((t) => t.name).sort().join(' ');
      if (settled.get(file) === key) continue;
      if (!mayWrite()) return false;
      if (libraryState().importing) return true;
      try {
        if (await giveHeart(f, session, own, read, mayWrite) === 'later') return true;
        // Dossier changé entre-temps : ce qui a été lu était dans l'autre.
        if (settledIn === f) settled.set(file, key);
      } catch (err) {
        console.warn(`Montre : FC non posée (${errorMessage(err, 'erreur inconnue')})`);
      }
    }
  } catch (err) {
    console.warn(`Montre : traces non lues (${errorMessage(err, 'erreur inconnue')})`);
  }
  return false;
};
