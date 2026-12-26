import { errorMessage } from '../../core/basics';
import { WATCH_DIR } from '../../core/folderNames';
import { singleFlight } from '../../core/singleFlight';
import { fitToGpx } from '../../library/fitToGpx';
import { isBlankGpxText, parseRecordWithRaw, recordFileName, type LibrarySession, type SessionSource } from '../../library/record';
import { watchDirectionEdits, watchIntervalEdits } from '../../library/sessionEdits';
import { TRASH_DIR, isTrashDirName, isWritableTrash, trashFilePath, type TrashEntry } from '../../library/trash';
import { readTrashIndex } from '../../library/trashFolder';
import {
  coveredByPhone, mostCoveringPhone, otherPhones, recordedSpans, spansOverlap, watchSpanOf, type WatchLibrarySpan, type WatchMemorySpan,
} from '../../library/watchIntake';
import { watchOfferOf, type WatchOffer, type WatchOfferNotice } from '../../library/watchTake';
import {
  WATCH_TRACE_LOG_PATH, keepsFiledTrace, parseWatchTraceLog, sameWatchTraces, serializeWatchTraceLog, watchTraceName,
  watchTracePath, watchTracePurge, watchTracesIn, watchTracesOf, type WatchTrace, type WatchTraceLog,
} from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { writesSuspended } from '../../platform/storage';
import type { WaitingWatchFile, WaitingWatchPort } from '../../platform/watchCable';
import { canImportSessions } from './importer';
import { findSession, lib, libraryReady } from './memory';
import { libraryState, subscribe } from './store';
import { holdTrashDuring, trashFolderOf } from './trash';
import { giveWatchDirections, tendWatchHeart } from './watchHeart';

/**
 * Traces de la montre gardées à côté des sessions du téléphone (lot 296), dans `montre/` de la mémoire de l'ordinateur
 * (`library/watchTraces.ts`) : rien n'en est montré, la synchronisation les ignore. Un passage
 * (`settleWatchTraces`) au lancement, après chaque branchement traité et après chaque synchronisation :
 *
 * 1. les FIT en attente chez la coquille : une sortie que le téléphone couvre au moins à moitié est convertie, sa trace
 *    rangée, relue, le vent ou les vagues saisis au poignet donnés à la session du téléphone s'ils lui manquent
 *    (`giveWatchDirections`), et seulement alors l'attente est soldée ; couverte à moins de la moitié, elle devient une session
 *    (`importUncovered`) ; sans rien du téléphone, elle attend toujours ;
 * 2. la corbeille d'avant ce lot, une fois : le GPX des sessions importées que le téléphone couvre est recopié, l'entrée
 *    reste. Ses sessions sont arrêtées au premier passage, même s'il n'y en a aucune (`trashLeft`) : un GPX supprimé
 *    ensuite n'est jamais pris pour une trace de la montre. Celle qui n'a pas pu se lire est retentée à chaque passage,
 *    pour une seule fiche lue, et tombe quand la corbeille la purge, au bout de ses 30 jours ;
 * 3. la purge : une trace qu'aucune session ne recouvre plus, ni en mémoire ni à la corbeille, part 30 jours après ;
 * 4. la FC de la montre, posée dans la fiche des sessions dont la ceinture n'a presque rien donné (`watchHeart.ts`).
 *
 * Une écriture dans `montre/` qui échoue laisse tout comme avant, sans rien dire : le passage suivant recommence. Un
 * passage de plus ne change rien. Une mémoire absente ou en lecture seule fait attendre. Ni la question de la
 * montre ni l'import n'attendent un passage ; « Synchroniser » l'attend une fois, au plus 90 s (`watchGiftsSince`). Il écrit dans `montre/`, que rien d'autre
 * ne lit, sans prendre `importing` (sauf le temps d'importer une session en attente) ; dans `sessions/`, la FC et le
 * vent ou les vagues de la montre ne s'écrivent jamais pendant un import ou une synchronisation, qui les font remettre à
 * leur fin (`waitingForImport`), et une synchronisation qui part pendant l'écriture d'une fiche attend cette écriture seule. La corbeille est tenue, le
 * temps de la lire. « Tout supprimer » attend la fin du passage (`watchTracesSettled`). La trace d'une session de la montre arrivée avant celle du téléphone est rangée par
 * `watchDuplicates.ts` (`fileWatchTrace`), avant le retrait de la session.
 */

/** La coquille, une fois la montre guettée (programme Windows) ; `null` ailleurs : aucun passage. */
let port: WaitingWatchPort | null = null;
/** La mémoire manquait : un passage part quand elle permet d'écrire. */
let waitingForMemory = false;
/** La pose de la FC ou du vent de la montre s'est arrêtée devant un import ou une synchronisation : un passage part à sa fin. */
let waitingForImport = false;
/** Début et fin des FIT en attente déjà lus pendant ce lancement ; `null` : pas une session. Un FIT n'est converti qu'une fois. */
const readSpans = new Map<string, WatchMemorySpan | null>();

const warn = (what: string, err: unknown): void => console.warn(`Montre : ${what} (${errorMessage(err, 'erreur inconnue')})`);

/** Le dossier où ranger à l'instant ; `null` sans mémoire ouverte en écriture, ou pendant une remise à zéro. */
const usableFolder = (): MemoryFolder | null => (canImportSessions(libraryState()) && !writesSuspended() ? lib.folder : null);

/** Sessions, par leur début, leur fin, leur source et leur calcul. */
const spansOf = (sessions: readonly LibrarySession[]): WatchLibrarySpan[] =>
  sessions.map(({ file, record }) => ({
    file, startMs: record.summary.startMs, endMs: record.summary.endMs, source: record.source, sport: record.sport,
  }));

/** Les sessions de la mémoire, copies en double comprises. */
export const sessionSpans = (): WatchLibrarySpan[] => spansOf(lib.all);

/** Ce que la montre a de plus que le téléphone sur cette sortie, d'après la liste publiée (une session par sortie) ; `null` : rien à proposer. */
export const watchOfferNow = (span: WatchMemorySpan): WatchOffer<WatchLibrarySpan> | null =>
  watchOfferOf(span, spansOf(libraryState().sessions));

/** Parmi ces sorties de la montre, celles à proposer dans un bandeau (lot 341). */
export const watchOffersOf = (spans: readonly WatchMemorySpan[]): WatchOfferNotice[] =>
  spans.flatMap((span) => {
    const offer = watchOfferNow(span);
    return offer ? [{ span, extraS: offer.extraS }] : [];
  });

/**
 * Range une trace de la montre dans `montre/`, puis la relit ; rend vrai si elle y est (déjà rangée comprise), faux si
 * rien n'est sûr : l'appelant garde alors l'original. Ne lève pas.
 */
export const fileWatchTrace = async (f: MemoryFolder, span: WatchMemorySpan, gpx: string): Promise<boolean> => {
  if (isBlankGpxText(gpx)) return false;
  try {
    for (const { name } of sameWatchTraces(span, watchTracesIn(await f.list(WATCH_DIR)))) {
      if (keepsFiledTrace(await f.readText(watchTracePath(name)), gpx)) return true;
    }
    const path = watchTracePath(watchTraceName(span));
    await f.writeText(path, gpx);
    if ((await f.readText(path)) === gpx) return true;
    throw new Error('la trace relue n\'est pas celle écrite');
  } catch (err) {
    warn('trace non rangée', err);
    return false;
  }
};

const waitingKey = (file: WaitingWatchFile): string => `${file.watch}/${file.name}|${file.size}`;

/**
 * Un FIT en attente : si le téléphone le couvre assez, sa trace rangée, puis le vent, les vagues ou les répétitions faits au
 * poignet donnés à la session du téléphone qui en couvre le plus (`giveWatchDirections`, lot 341), les répétitions aussi aux
 * autres qu'il touche, puis son attente soldée. Rend vrai s'ils attendent la fin d'un import ou d'une synchronisation.
 */
const fileWaiting = async (source: WaitingWatchPort, file: WaitingWatchFile): Promise<boolean> => {
  const known = readSpans.get(waitingKey(file));
  if (known === null || (known && !coveredByPhone(known, sessionSpans()))) return false;
  const conversion = fitToGpx(await source.readWaiting(file));
  const span = conversion.kind === 'session' ? watchSpanOf(conversion) : null;
  readSpans.set(waitingKey(file), span);
  if (conversion.kind !== 'session' || !span || !coveredByPhone(span, sessionSpans())) return false;
  // La mémoire a pu être quittée pendant la lecture.
  const f = usableFolder();
  if (!f || !(await fileWatchTrace(f, span, conversion.gpx)) || usableFolder() !== f) return false;
  const { watch, intervals } = conversion;
  const phone = mostCoveringPhone(span, sessionSpans());
  if (!phone) return false;
  if (watch && (watch.windDeg !== null || watch.waveDirectionDeg !== null || intervals.length > 0)) {
    const given = await giveWatchDirections(f, phone.file, watchDirectionEdits(watch, intervals), span.startMs, () => usableFolder() === f);
    if (given !== 'done' || usableFolder() !== f) return given === 'later';
  }
  // Une sortie coupée au téléphone : les répétitions qui tombent dans ses autres sessions. Une fiche en lecture seule ne retient pas l'attente.
  for (const { file: other } of intervals.length > 0 ? otherPhones(span, sessionSpans(), phone.file) : []) {
    if (findSession(other)?.readOnly) continue;
    const given = await giveWatchDirections(f, other, watchIntervalEdits(intervals), span.startMs, () => usableFolder() === f);
    if (given !== 'done' || usableFolder() !== f) return given === 'later';
  }
  await source.settleWaiting(file);
  return false;
};

/** Un FIT en attente à importer, son début et sa fin. */
export interface WaitingSession {
  file: WaitingWatchFile;
  span: WatchMemorySpan;
}

/**
 * Importe des FIT en attente que le téléphone ne couvre qu'en petite partie, mis de côté par la règle d'avant le 22/12
 * (tout chevauchement) ; donné par `watchPlug.ts`, qui seul importe la montre.
 */
let importWaiting: ((sessions: readonly WaitingSession[]) => Promise<void>) | null = null;
/** FIT en attente déjà proposés à l'import pendant ce lancement : un échec se retente au suivant. */
const offered = new Set<string>();

/**
 * Les FIT en attente à importer : une session du téléphone les touche, sans les couvrir assez. Aucune ne les touche :
 * elle a été supprimée, son double ne revient pas à sa place. Rien tant qu'une session de la mémoire n'est pas lue, elle
 * pourrait couvrir le reste.
 */
const importUncovered = async (files: readonly WaitingWatchFile[]): Promise<void> => {
  if (!importWaiting || !libraryRead()) return;
  const phone = recordedSpans(sessionSpans());
  const sessions = files.flatMap((file): WaitingSession[] => {
    const span = readSpans.get(waitingKey(file));
    if (!span || offered.has(waitingKey(file)) || coveredByPhone(span, phone) || !phone.some((s) => spansOverlap(span, s))) return [];
    return [{ file, span }];
  });
  if (sessions.length === 0) return;
  for (const { file } of sessions) offered.add(waitingKey(file));
  await importWaiting(sessions);
};

const sessionEntries = (entries: readonly TrashEntry[]): TrashEntry[] => entries.filter((e) => e.kind === 'session');

/** Début, fin et source d'une session de la corbeille ; `null` si sa fiche ne les dit pas, ou ne se lit pas. Ne lève pas. */
const trashedSpan = async (f: MemoryFolder, { dir, main }: TrashEntry): Promise<(WatchMemorySpan & { source: SessionSource }) | null> => {
  try {
    const text = await f.readText(trashFilePath(dir, recordFileName(main)));
    const parts = text === null ? null : parseRecordWithRaw(text)?.parts;
    return parts?.summary ? { startMs: parts.summary.startMs, endMs: parts.summary.endMs, source: parts.source } : null;
  } catch (err) {
    warn('session de la corbeille non lue', err);
    return null;
  }
};

/** Vrai si toutes les sessions de la mémoire sont lues : ni relecture en cours, ni trace illisible, ni mémoire vide. */
const libraryWhole = (): boolean => {
  const { unreadable, tooLarge } = libraryState();
  return lib.all.length > 0 && !lib.refreshing && !lib.scanCompletion && unreadable.length === 0 && tooLarge.length === 0;
};

/** Vrai si toutes les sessions de la mémoire et leurs fiches sont lues : la fiche seule dit que le téléphone l'a enregistrée. */
const libraryRead = (): boolean => libraryWhole() && lib.all.every((s) => s.warning === null);

/**
 * Reprise d'une session de la corbeille : son GPX recopié si elle a été importée et que le téléphone la couvre. Rend
 * vrai si elle est réglée, faux si elle est à relire : sa copie a échoué, ou une session du téléphone qu'on n'a pas su
 * lire pourrait la couvrir. Ne lève pas.
 */
const takeTrashed = async (f: MemoryFolder, entry: TrashEntry, span: WatchMemorySpan & { source: SessionSource }): Promise<boolean> => {
  if (span.source !== 'import') return true;
  if (!coveredByPhone(span, sessionSpans())) return libraryRead();
  try {
    const gpx = await f.readText(trashFilePath(entry.dir, entry.main));
    return gpx !== null && (isBlankGpxText(gpx) || await fileWatchTrace(f, span, gpx));
  } catch (err) {
    warn('trace de la corbeille non lue', err);
    return false;
  }
};

/** Vrai si une trace n'est recouverte par aucune session de la mémoire, maintenant ou au dernier passage : la purge a à faire. */
const purgeDue = (traces: readonly WatchTrace[], { alone }: WatchTraceLog): boolean =>
  Object.keys(alone).length > 0 || new Set(sessionSpans().flatMap((s) => watchTracesOf(s, traces))).size < traces.length;

/** La reprise de la corbeille et la purge des traces, la corbeille tenue. */
const tendHeld = async (f: MemoryFolder): Promise<void> => {
  const index = await readTrashIndex(f);
  const log = parseWatchTraceLog(await f.readText(WATCH_TRACE_LOG_PATH));
  // Corbeille illisible, à l'index disparu, ou l'un des deux d'une version plus récente : on ne sait pas ce qu'elle
  // garde, rien ne bouge.
  if (!isWritableTrash(index) || !log) return;
  if (index.state === 'absent' && (await f.list(TRASH_DIR)).some((e) => e.kind === 'directory' && isTrashDirName(e.name))) return;

  const entries = sessionEntries(index.entries);
  const due = new Set(log.trashLeft ?? entries.map((e) => e.dir));
  const purging = purgeDue(watchTracesIn(await f.list(WATCH_DIR)), log);
  const trashed: WatchMemorySpan[] = [];
  const left: string[] = [];
  let everySpan = true;
  for (const entry of entries) {
    if (!purging && !due.has(entry.dir)) continue;
    const span = await trashedSpan(f, entry);
    if (span) trashed.push(span);
    else everySpan = false;
    if (due.has(entry.dir) && !(span && await takeTrashed(f, entry, span))) left.push(entry.dir);
  }
  const next: WatchTraceLog = { trashLeft: left, alone: log.alone };

  // Une session qu'on n'a pas su lire pourrait recouvrir une trace : la purge attend.
  if (purging && everySpan && libraryWhole()) {
    const { remove, alone } = watchTracePurge(watchTracesIn(await f.list(WATCH_DIR)), [...sessionSpans(), ...trashed], log, Date.now());
    next.alone = alone;
    for (const name of remove) {
      if (lib.folder !== f) return;
      try {
        await f.remove(watchTracePath(name));
      } catch (err) {
        warn('trace non effacée', err);
        next.alone[name] = log.alone[name];
      }
    }
  }
  const text = serializeWatchTraceLog(next);
  if (lib.folder === f && text !== serializeWatchTraceLog(log)) await f.writeText(WATCH_TRACE_LOG_PATH, text);
};

/** La reprise de la corbeille et la purge, sans tenir la corbeille quand il n'y a rien à faire. */
const tend = async (): Promise<void> => {
  const f = usableFolder();
  if (!f || !trashFolderOf(f)) return;
  const log = parseWatchTraceLog(await f.readText(WATCH_TRACE_LOG_PATH));
  if (!log) return;
  if (log.trashLeft?.length === 0 && !purgeDue(watchTracesIn(await f.list(WATCH_DIR)), log)) return;
  await holdTrashDuring(async () => {
    if (usableFolder() === f) await tendHeld(f);
  });
};

const run = async (takeAgain: () => boolean): Promise<void> => {
  if (!port) return;
  do {
    takeAgain();
    await libraryReady();
    if (!usableFolder()) {
      waitingForMemory = true;
      return;
    }
    const files = await port.waiting().catch((err: unknown) => {
      warn('attente non lue', err);
      return [];
    });
    let held = false;
    for (const file of files) {
      const windHeld = await fileWaiting(port, file).catch((err: unknown) => {
        warn('sortie en attente non rangée', err);
        return false;
      });
      held ||= windHeld;
    }
    await importUncovered(files).catch((err: unknown) => warn('sortie en attente non importée', err));
    await tend();
    const f = usableFolder();
    const heartHeld = f !== null && await tendWatchHeart(f, () => usableFolder() === f);
    if (held || heartHeld) {
      waitingForImport = true;
      resumeAfterImport();
    }
  } while (takeAgain());
};

const pass = singleFlight(run, (err) => warn('traces non rangées', err));

/** Un passage ; pendant un passage, en demande un autre après lui. Ne lève pas ; sans effet hors du programme Windows. */
export const settleWatchTraces = (): Promise<void> => pass.request();

/** Un passage de plus si la pose de la FC ou du vent s'était arrêtée devant un import, et qu'il est fini. */
const resumeAfterImport = (): void => {
  if (!waitingForImport || libraryState().importing) return;
  waitingForImport = false;
  void settleWatchTraces();
};

/** Attend la fin du passage en route : les écritures suspendues (`suspendWrites`), plus rien n'entre ensuite dans `montre/`. */
export const watchTracesSettled = async (): Promise<void> => {
  await pass.running();
};

/**
 * Le premier passage, au lancement, et celui qui suit le retour de la mémoire ; `source` : la coquille ; `importer` :
 * l'import d'un FIT en attente que le téléphone ne couvre pas assez.
 */
export const startWatchTraces = (source: WaitingWatchPort, importer: (sessions: readonly WaitingSession[]) => Promise<void>): Promise<void> => {
  port = source;
  importWaiting = importer;
  subscribe(() => {
    resumeAfterImport();
    if (!waitingForMemory || !usableFolder()) return;
    waitingForMemory = false;
    void settleWatchTraces();
  });
  return settleWatchTraces();
};
