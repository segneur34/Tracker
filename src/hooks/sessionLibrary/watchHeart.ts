import { errorMessage } from '../../core/basics';
import { WATCH_DIR } from '../../core/folderNames';
import { parseGpx } from '../../core/gpxParser';
import { rawPointTimeMs } from '../../core/kinematics';
import { hasPositions } from '../../core/sportProfiles';
import { WATCH_HEART_RULES, chooseWatchHeart, watchOriginOf, type HeartDevice, type WatchHeartTrace } from '../../core/watchHeartRate';
import { sessionPath } from '../../library/folderLayout';
import { applyRecordPatch, type LibrarySession, type SessionRecord } from '../../library/record';
import { withEditTimes } from '../../library/recordMerge';
import { missingEdits, type CarriedEdits } from '../../library/sessionEdits';
import { summarizeGpxOptions } from '../../library/summarizeGpx';
import { withSummary } from '../../library/summaryOptions';
import { runInWorker } from '../../library/trackWorkerClient';
import { heartRateGapS, isWatchGpx } from '../../library/watchHeart';
import { watchTracePath, watchTracesIn, watchTracesOf, type WatchTrace } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { sessionDraftStore } from '../sessionDraftStore';
import { findSession, hydrateSession, lib, removing, replaceSession } from './memory';
import { ensureRecordWritten, isWritePending, noteRecordEdits, writeRecordNow } from './recordWrites';
import { libraryState } from './store';
import { sessionSummarySettings, summaryInputsChanged } from './summarySettings';

/**
 * FC de la montre dans les sessions du téléphone (lot 296, étape 2) : à la fin de chaque passage des traces de la montre
 * (`watchTraces.ts` : au lancement, après un branchement, après une synchronisation), chaque session enregistrée par le
 * téléphone qu'une trace de `montre/` recouvre reçoit sa FC dans sa fiche si la ceinture n'a presque rien donné
 * (`chooseWatchHeart`). Le GPX n'est jamais touché. La fiche voyage ensuite par la synchronisation ordinaire.
 *
 * Quand la FC du téléphone suffit, on y reconnaît l'appareil qui la donnait (lot 341, `watchOriginOf`) : une montre qui
 * diffuse son cœur passe pour une ceinture. Les deux FC sont comparées une fois et l'origine notée dans la fiche
 * (`hrDevice`), qui n'est plus jamais relue pour cela ; le résumé, qui n'en dépend pas, reste tel quel.
 *
 * - Sans rien demander ni rien dire. Une fiche qui porte déjà la FC de ces traces n'est ni relue ni réécrite.
 * - Jamais d'écriture pendant un import ou une synchronisation (`importing`), dont le plan tient les fiches pour ce qu'il a
 *   listé : la pose s'arrête, sans les attendre ni les retenir, et reprend quand ils finissent.
 * - Session à brouillon, écriture en attente, fiche en lecture seule ou lecture qui échoue : au passage suivant.
 * - Une trace dont on n'est pas sûr qu'elle vienne d'une montre (`isWatchGpx`) ne donne pas de FC ; une séance sans
 *   positions (muscu, nuit) n'en reçoit pas.
 *
 * Le vent, le sens des vagues et les répétitions du timer, faits au poignet, se posent par le même geste, sous les mêmes règles, quand le FIT d'une
 * sortie déjà enregistrée par le téléphone est rangé (`giveWatchDirections`, lot 341).
 */

/** Ce qui a déjà été lu pendant ce lancement et ne donne rien : une session et ses traces, relues seulement si l'une change. */
const settled = new Map<string, string>();
/** Dossier où `settled` a été lu : il est vidé dès que la mémoire en change. */
let settledIn: MemoryFolder | null = null;

/** Fiches écrites avec ce que la montre leur apporte (FC, origine, vent, vagues) depuis le lancement. */
let gifts = 0;
/** Ce compte ; plus grand qu'avant, une fiche est à porter sur le téléphone (`watchGiftsSince`, `watchDuplicates.ts`). */
export const watchGiftCount = (): number => gifts;

/** Écrit la fiche complétée ; vrai si elle est sur le disque. */
const writeGift = async (file: string): Promise<boolean> => {
  const written = await writeRecordNow(file);
  if (written) gifts += 1;
  return written;
};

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

/** Vrai si la fiche ne dit pas encore de quel appareil vient sa FC. */
const originUnknown = ({ hrSource, hrDevice }: LibrarySession['record']): boolean => hrSource === undefined && hrDevice === undefined;

/** Note l'appareil d'où vient la FC du GPX, reconnu d'après la montre ; le résumé n'en dépend pas. `later` : comme `giveHeart`. */
const noteOrigin = async (f: MemoryFolder, file: string, hrDevice: HeartDevice, mayWrite: () => boolean): Promise<'done' | 'later'> => {
  await hydrateSession(f, file);
  if (libraryState().importing) return 'later';
  const current = findSession(file);
  if (!mayWrite() || !current || current.partial || !isFree(current)) throw new Error('session occupée');
  if (!originUnknown(current.record)) return 'done';
  const record = { ...current.record, hrDevice };
  noteRecordEdits(file, current.record, record);
  replaceSession({ ...current, record });
  await writeGift(file);
  return 'done';
};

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
  const { rawPoints } = parseGpx(text);
  const { heart } = chooseWatchHeart(rawPoints, heartTraces, heartRateGapS(sport));
  if (!heart) {
    if (!originUnknown(session.record)) return 'done';
    const origin = watchOriginOf(rawPoints.map((p) => ({ timeMs: rawPointTimeMs(p), hr: p.hr })), heartTraces.flatMap((t) => t.samples));
    return origin === null ? 'done' : noteOrigin(f, file, origin, mayWrite);
  }
  // Une écriture qui échoue est dite et retentée comme toute saisie (`unwritten`).
  return await writeWatchGift(f, file, text, (record) => ({ ...record, ...heart }), mayWrite) === 'later' ? 'later' : 'done';
};

/**
 * Pose dans la fiche d'une session ce que la montre lui apporte (`change`), le résumé refait d'abord sur son GPX (`text`) :
 * la fiche n'est écrite qu'une fois, si rien n'a bougé. Vrai si elle est sur le disque, faux sinon ; `later` : un import ou
 * une synchronisation court à cet instant. Lève si la session est occupée.
 */
const writeWatchGift = async (
  f: MemoryFolder, file: string, text: string, change: (record: SessionRecord) => SessionRecord, mayWrite: () => boolean,
): Promise<boolean | 'later'> => {
  await hydrateSession(f, file);
  const before = findSession(file)?.record;
  if (!before) return false;
  const analyzed = await runInWorker('summarize', text, summarizeGpxOptions(change(before), sessionSummarySettings(before)));
  if (!analyzed) return false;
  // La session a pu changer, partir, ou s'ouvrir à une saisie pendant ces lectures ; un import, commencer. Du test à
  // l'écriture lancée, rien ne s'intercale : une synchronisation qui part ensuite attend cette seule écriture, comme
  // celle d'une saisie (`settleRecordWrites`).
  if (libraryState().importing) return 'later';
  const current = findSession(file);
  if (!mayWrite() || !current || current.partial || !isFree(current) || summaryInputsChanged(before, current.record)) throw new Error('session occupée');
  const record = withSummary(change(current.record), analyzed.summary);
  noteRecordEdits(file, current.record, record);
  replaceSession({ ...current, record });
  return writeGift(file);
};

/**
 * Donne à une session du téléphone le vent (à voile) ou le sens des vagues (en surf) saisi au poignet pour la même
 * sortie, et les répétitions du timer de la montre (élément 355), si elle n'en a pas (`missingEdits`, lot 341), avant que
 * le FIT qui les porte (`from`, `watchDirectionEdits`) ne soit soldé. Une direction est datée du départ de la montre
 * (`atMs`), où elle se saisit : une saisie faite depuis sur le téléphone, pas encore synchronisée, l'emporte.
 * `done` : la fiche est écrite, ou n'avait rien à recevoir ; `retry` : session à brouillon, en lecture seule, ou écriture en attente ou refusée ;
 * `later` : un import ou une synchronisation court. Lève si la session change pendant le calcul : à retenter aussi.
 */
export const giveWatchDirections = async (
  f: MemoryFolder, file: string, from: CarriedEdits, atMs: number, mayWrite: () => boolean,
): Promise<'done' | 'retry' | 'later'> => {
  const missingIn = (record: SessionRecord) => missingEdits(record, from, atMs);
  const session = findSession(file);
  if (!session) return 'retry';
  if (libraryState().importing) return 'later';
  // Rien à donner, ou donné en mémoire par un essai d'avant qui n'a pas pu l'écrire.
  if (missingIn(session.record) === null) return await ensureRecordWritten(file) ? 'done' : 'retry';
  if (!isFree(session)) return 'retry';
  const text = await f.readText(sessionPath(file));
  if (text === null) return 'retry';
  const written = await writeWatchGift(f, file, text, (record) => {
    const patch = missingIn(record);
    return patch ? withEditTimes(record, applyRecordPatch(record, patch).record, atMs) : record;
  }, mayWrite);
  if (written === 'later') return 'later';
  const now = findSession(file);
  return written && now && missingIn(now.record) === null ? 'done' : 'retry';
};

/**
 * Donne la FC de la montre aux sessions qui en ont besoin, et leur origine aux autres ; un second passage ne change rien.
 * `mayWrite` : la mémoire permet encore d'écrire dans `f`. Rend vrai s'il s'est arrêté devant un import ou une
 * synchronisation : l'appelant refait un passage quand ils finissent. Ne les attend jamais, et ne lève pas.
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
      // Ceinture qui couvre assez et appareil connu : rien à lire, à aucun lancement.
      if (own.length === 0 || !session || (!originUnknown(record) && beltCovers(session)) || !isFree(session)) continue;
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
