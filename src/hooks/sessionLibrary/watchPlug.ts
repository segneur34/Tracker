import { errorMessage } from '../../core/basics';
import { STORAGE_KEYS } from '../../core/storageKeys';
import { sportFamily } from '../../core/sportProfiles';
import { singleFlight } from '../../core/singleFlight';
import { fitToGpx, type FitConversion } from '../../library/fitToGpx';
import { singleFileOutcome } from '../../library/importReport';
import { isFitFileName } from '../../library/record';
import { MAX_LISTED_FILE_BYTES, MAX_LISTED_FILE_MB } from '../../library/reconcile';
import {
  classifyWatchFile, classifyWatchSpan, parseWatchImports, pruneWatchImports, watchFileAction, watchNotice, watchQuestionNeeded, watchReadFailure,
  watchSpanOf, type WatchAnswer, type WatchFileClass, type WatchIntakeOutcome, type WatchMemorySpan, type WatchSourceSpan,
} from '../../library/watchIntake';
import { withWatchOffers } from '../../library/watchTake';
import { NO_FOLDER_IMPORT_MESSAGE, READ_ONLY_MEMORY_MESSAGE } from '../../platform/memoryFolder';
import { jsonStore, writesSuspended } from '../../platform/storage';
import { watchCable, type WatchAnnounce, type WatchCableFile, type WatchCablePort, type WatchMark, type WatchReread } from '../../platform/watchCable';
import { scheduleCacheUpdate } from './cache';
import { canImportSessions, emptyImportReport, importFitBytes } from './importer';
import { releaseImport, takeImport } from './importTurn';
import { lib, libraryReady } from './memory';
import { libraryState, setState, subscribe, type IncomingNotice } from './store';
import { sessionSpans, settleWatchTraces, startWatchTraces, watchOffersOf, type WaitingSession } from './watchTraces';

/**
 * Montre Garmin branchée au programme Windows (lot 295), côté page : à chaque branchement annoncé par la coquille
 * (`platform/watchCable.ts`), les copies de ses fichiers jamais vus sont lues, classées (`library/watchIntake.ts`) et
 * rangées par le corps commun de l'import (`importFitBytes`), puis la coquille marque ce qui a été traité. Rien n'est
 * jamais écrit sur la montre.
 *
 * - Attend la mémoire ouverte et ses fiches créées ; sans mémoire où écrire, un bandeau une fois, rien de marqué : la
 *   montre est relue dès que la mémoire le permet, ou au branchement suivant.
 * - Jamais pendant une synchronisation ni un autre import : `importing` est pris le temps de lire et de ranger, relâché
 *   pendant la question.
 * - Une session nouvelle s'importe sans question ; dès plus d'une, la question (`watchQuestion`) : « Tout importer »,
 *   « Pas maintenant » (rien de marqué, elle revient au branchement suivant) ou « Ignorer celles-ci » (marquées vues).
 * - Aucune fenêtre d'activité : la présélection est gardée, l'activité se change dans l'analyse (lot 247).
 * - Doublon de la mémoire : vu, sans bruit. Sortie que le téléphone a enregistrée aussi, au moins à moitié : pas
 *   importée, sa trace est rangée aussitôt dans `montre/` (`watchTraces.ts`, lot 296). Couverte à moins de la moitié,
 *   elle s'importe comme une autre : les deux sessions restent (décision du 22/12).
 * - Marques posées à la fin seulement ; une session qui n'a pas pu être écrite n'est pas marquée, et revient.
 * - Chaque session importée est retenue sur l'ordinateur par son début (`watchImports`, lot 306) : si le téléphone
 *   apporte ensuite la même sortie, la synchronisation la retire (`watchDuplicates.ts`).
 * - La fin de chaque branchement traité est annoncée avec le nombre de sessions rangées (`onWatchPlugImported`,
 *   lot 297) : la synchronisation avec le téléphone peut alors partir seule (`syncConnected.ts`).
 */

let port: WatchCablePort = watchCable;
/** Branchements déjà traités pendant ce lancement (numéro de l'annonce). */
const handled = new Set<number>();
/** La mémoire manquait : la montre est relue quand elle le permet. */
let waitingForMemory = false;
/** Le bandeau « pas de mémoire » n'est dit qu'une fois par lancement. */
let memoryWarned = false;

/** Réponse attendue à la question `watchQuestion`. */
let watchAnswer: ((answer: WatchAnswer) => void) | null = null;
/** Le branchement en cours a reçu « Pas maintenant » : il ne lui reste qu'à se refermer. */
let declined = false;

/** Répond à la question posée quand la montre apporte plus d'une session nouvelle (`ImportQuestion`). */
export const answerWatchQuestion = (answer: WatchAnswer): void => {
  const resolve = watchAnswer;
  watchAnswer = null;
  declined = answer === 'later';
  setState({ watchQuestion: null });
  resolve?.(answer);
};

const askWatchQuestion = (count: number): Promise<WatchAnswer> =>
  new Promise((resolve) => {
    watchAnswer?.('later');
    watchAnswer = resolve;
    setState({ watchQuestion: { count } });
  });

const notify = (notice: IncomingNotice): void => {
  setState({ incomingNotices: [...libraryState().incomingNotices, notice] });
};

let noticeCount = 0;
const noticeId = (): string => `montre-${Date.now()}-${++noticeCount}`;

/** Sessions importées de la montre, par leur début (lot 306), sans celles de plus de 60 jours. */
export const watchImports = (nowMs = Date.now()): number[] =>
  pruneWatchImports(parseWatchImports(jsonStore.read<unknown>(STORAGE_KEYS.montreImports)), nowMs);

/** Retient la liste des sessions importées de la montre (lot 306). */
export const keepWatchImports = (list: readonly number[], nowMs = Date.now()): void =>
  jsonStore.write(STORAGE_KEYS.montreImports, pruneWatchImports(list, nowMs));

/** Un fichier annoncé, classé ; `span` : début et fin d'une session ; `lost` : sa copie n'a pas pu être lue (retentée). */
interface WatchItem {
  name: string;
  cls: WatchFileClass;
  span: WatchMemorySpan | null;
  lost: string | null;
}

/** Lit et classe un fichier ; la conversion est relâchée aussitôt (une sortie peut peser plusieurs centaines de Ko). */
const classifyFile = async (file: WatchCableFile, memory: readonly WatchSourceSpan[]): Promise<WatchItem> => {
  const { name } = file;
  if (!isFitFileName(name)) return { name, cls: { kind: 'not-activity' }, span: null, lost: null };
  if (file.size > MAX_LISTED_FILE_BYTES) return { name, cls: { kind: 'refused', reason: `il dépasse ${MAX_LISTED_FILE_MB} Mo` }, span: null, lost: null };
  let bytes: Uint8Array;
  try {
    bytes = await port.read(name);
  } catch (err) {
    return { name, cls: { kind: 'not-activity' }, span: null, lost: errorMessage(err, 'copie introuvable') };
  }
  let conversion: FitConversion | { kind: 'unreadable'; reason: string };
  try {
    conversion = fitToGpx(bytes);
  } catch (err) {
    conversion = { kind: 'unreadable', reason: errorMessage(err, 'fichier illisible') };
  }
  return { name, cls: classifyWatchFile(conversion, memory), span: conversion.kind === 'session' ? watchSpanOf(conversion) : null, lost: null };
};

type Marks = Record<WatchMark, string[]>;

const emptyOutcome = (): WatchIntakeOutcome =>
  ({ imported: [], waiting: 0, waitingImported: 0, ignored: 0, refused: [], failed: 0, failedReason: null });

/** Range un fichier à importer, lu par `read` ; rend sa marque, et porte au bilan ce qui en est fait. */
const importItem = async (
  name: string, read: () => Promise<Uint8Array>, family: WatchIntakeOutcome['imported'][number], outcome: WatchIntakeOutcome,
): Promise<WatchMark> => {
  const failed = (reason: string): WatchMark => {
    outcome.failed += 1;
    outcome.failedReason ??= reason;
    return 'later';
  };
  let bytes: Uint8Array;
  try {
    bytes = await read();
  } catch (err) {
    return failed(errorMessage(err, 'copie introuvable'));
  }
  const report = emptyImportReport();
  try {
    await importFitBytes(bytes, name, report, { fromWatch: true });
  } catch (err) {
    return failed(errorMessage(err, 'erreur inconnue'));
  }
  const refused = (reason: string): WatchMark => {
    outcome.refused.push({ name, reason });
    return 'seen';
  };
  const sort = singleFileOutcome(report, name);
  switch (sort.kind) {
    case 'added': {
      const record = lib.all.find((s) => s.file === sort.file)?.record;
      outcome.imported.push(record?.sport ? sportFamily(record.sport) : family);
      if (record) keepWatchImports([...watchImports(), record.summary.startMs]);
      return 'seen';
    }
    case 'duplicate':
    case 'notActivity':
      return 'seen';
    case 'unsaved':
      return failed('aucune mémoire accessible');
    case 'failed': {
      const reason = sort.reason ?? 'erreur inconnue';
      // Un nouvel essai peut réussir : le fichier revient au branchement suivant, comme quand le rangement lève.
      return sort.retryable ? failed(reason) : refused(reason);
    }
    case 'invalid':
      return refused('fichier illisible');
    case 'ignored':
    case 'nothing':
      return failed('rien n\'a été rangé');
  }
};

/** Pose les marques, une issue après l'autre ; rend combien ont été gardées en attente. Un échec est noté, sans plus. */
const applyMarks = async (marks: Marks): Promise<number> => {
  let waiting = 0;
  for (const mark of ['seen', 'waiting', 'later'] as const) {
    if (marks[mark].length === 0) continue;
    try {
      const done = await port.mark(marks[mark], mark);
      if (mark === 'waiting') waiting = done;
    } catch (err) {
      console.warn(`Montre : marques non posées (${errorMessage(err, 'erreur inconnue')})`);
    }
  }
  return waiting;
};

/** Écouteurs de la fin d'un import de branchement (lot 297). */
const importListeners = new Set<(count: number) => void>();
/** Sessions rangées par un branchement fini avant tout abonnement : rendues une fois, au premier abonné. */
let unheardImports = 0;

/** Un branchement est traité : `count` sessions rangées (0 après « Pas maintenant », « Ignorer celles-ci »…). */
const imported = (count: number): void => {
  if (importListeners.size === 0) {
    unheardImports += count;
    return;
  }
  for (const listener of [...importListeners]) listener(count);
};

/**
 * Suit la fin de chaque import d'un branchement de la montre, clic sur « Synchroniser » compris (lot 297) : `listener`
 * reçoit le nombre de sessions rangées. Un import fini avant l'abonnement (montre branchée au lancement, avant la
 * fenêtre du téléphone) est rendu une fois, tout de suite, s'il a rangé quelque chose. Rend la désinscription.
 */
export const onWatchPlugImported = (listener: (count: number) => void): (() => void) => {
  importListeners.add(listener);
  if (unheardImports > 0) {
    const count = unheardImports;
    unheardImports = 0;
    listener(count);
  }
  return () => {
    importListeners.delete(listener);
  };
};

/**
 * Le bandeau d'un bilan, s'il a quelque chose à dire. `beside` : les sorties mises de côté parce que le téléphone les a
 * enregistrées aussi ; celles dont la montre a bien plus sont proposées (`withWatchOffers`, lot 341).
 */
const sayOutcome = (outcome: WatchIntakeOutcome, beside: readonly WatchMemorySpan[] = []): void => {
  const notice = watchNotice(outcome);
  if (!notice) return;
  const [first, ...others] = withWatchOffers(notice.text, outcome.waiting, watchOffersOf(beside));
  notify({ id: noticeId(), ...first, file: null, libraries: notice.libraries, trouble: notice.trouble });
  for (const other of others) notify({ id: noticeId(), ...other, file: null, trouble: false });
};

/**
 * Importe des sorties mises en attente par la règle d'avant le 22/12, que le téléphone ne couvre qu'en petite partie
 * (`watchTraces.ts`) : reclassées sous `importing`, rangées comme au branchement, sans question, puis soldées chez la
 * coquille et dites. Elles partent vers le téléphone à la synchronisation suivante, sans en lancer une. Un échec ne dit
 * rien : le fichier attend encore, et repart au lancement suivant.
 */
const importWaitingSessions = async (sessions: readonly WaitingSession[]): Promise<void> => {
  const outcome = emptyOutcome();
  await takeImport();
  try {
    for (const { file, span } of sessions) {
      if (!canImportSessions(libraryState()) || writesSuspended() || classifyWatchSpan(span, null, sessionSpans()).kind !== 'new') continue;
      const before = outcome.imported.length;
      await importItem(file.name, () => port.readWaiting(file), null, outcome);
      if (outcome.imported.length > before) await port.settleWaiting(file).catch((err: unknown) => console.warn(`Montre : attente non soldée (${errorMessage(err, 'erreur inconnue')})`));
    }
    if (outcome.imported.length > 0 && lib.folder) scheduleCacheUpdate(lib.folder);
  } finally {
    releaseImport();
  }
  if (outcome.imported.length > 0) sayOutcome({ ...emptyOutcome(), imported: outcome.imported });
};

/** Un branchement ; rend faux s'il faut attendre la mémoire (rien de marqué). */
const handle = async (announce: WatchAnnounce): Promise<boolean> => {
  declined = false;
  if (announce.error !== null) {
    handled.add(announce.id);
    notify({ id: noticeId(), text: watchReadFailure(announce.error), file: null, trouble: true });
    await port.mark([], 'later').catch(() => undefined);
    return true;
  }
  await libraryReady();
  const state = libraryState();
  if (!canImportSessions(state)) {
    waitingForMemory = true;
    if (!memoryWarned) {
      memoryWarned = true;
      const why = state.memoryReadOnly ? READ_ONLY_MEMORY_MESSAGE : NO_FOLDER_IMPORT_MESSAGE;
      notify({ id: noticeId(), text: `Les sessions de la montre n'ont pas été importées. ${why}`, file: null, trouble: true });
    }
    return false;
  }
  handled.add(announce.id);

  // Lecture et classement, sous `importing` : la mémoire ne bouge pas pendant ce temps.
  await takeImport();
  const items: WatchItem[] = [];
  try {
    const memory = sessionSpans();
    for (const file of announce.files) items.push(await classifyFile(file, memory));
  } finally {
    releaseImport();
  }

  const answer: WatchAnswer = watchQuestionNeeded(items.filter((i) => i.lost === null).map((i) => i.cls))
    ? await askWatchQuestion(items.filter((i) => i.lost === null && i.cls.kind === 'new').length)
    : 'all';

  const outcome = emptyOutcome();
  const marks: Marks = { seen: [], waiting: [], later: [] };
  /** Parmi les fichiers mis en attente, ceux qu'une session importée couvre. */
  let besideImport = 0;
  /** Ceux qu'un enregistrement du téléphone couvre : leur début et leur fin. */
  const besidePhone: WatchMemorySpan[] = [];
  let added = false;
  await takeImport();
  try {
    // La mémoire a pu changer pendant la question (synchronisation) : une session nouvelle est reclassée.
    const memory = sessionSpans();
    for (const item of items) {
      if (item.lost !== null) {
        outcome.failed += 1;
        outcome.failedReason ??= item.lost;
        marks.later.push(item.name);
        continue;
      }
      const cls = item.cls.kind === 'new' && item.span ? classifyWatchSpan(item.span, item.cls.family, memory) : item.cls;
      const action = watchFileAction(cls, answer);
      if (action === 'import') {
        const mark = await importItem(item.name, () => port.read(item.name), cls.kind === 'new' ? cls.family : null, outcome);
        added ||= mark === 'seen';
        marks[mark].push(item.name);
      } else if (action === 'seen') {
        if (cls.kind === 'new') outcome.ignored += 1;
        if (cls.kind === 'refused') outcome.refused.push({ name: item.name, reason: cls.reason });
        marks.seen.push(item.name);
      } else if (action === 'waiting') {
        if (cls.kind === 'overlap' && cls.by === 'import') besideImport += 1;
        else if (item.span) besidePhone.push(item.span);
        marks.waiting.push(item.name);
      } else marks.later.push(item.name);
    }
    if (added && lib.folder) scheduleCacheUpdate(lib.folder);
  } finally {
    releaseImport();
  }
  const waiting = await applyMarks(marks);
  outcome.waitingImported = Math.min(waiting, besideImport);
  outcome.waiting = waiting - outcome.waitingImported;
  // Une mise en attente qui a échoué ne rangera pas sa trace : rien n'est proposé.
  sayOutcome(outcome, waiting === marks.waiting.length ? besidePhone : []);
  // Les sorties déjà couvertes par le téléphone rangent leur trace à côté : attendre retiendrait « Synchroniser » et le
  // branchement suivant (défaut trouvé au banc, lot 296).
  void settleWatchTraces();
  imported(outcome.imported.length);
  return true;
};

/**
 * Les branchements en attente, un par un, jusqu'à ce qu'il n'y en ait plus ou qu'il faille attendre la mémoire. Un
 * branchement annoncé pendant qu'il demandait s'il en reste le fait redemander.
 */
const run = async (takeAgain: () => boolean): Promise<void> => {
  for (;;) {
    takeAgain();
    const announce = await port.pending();
    if (announce === null || handled.has(announce.id)) {
      if (takeAgain()) continue;
      return;
    }
    if (!(await handle(announce))) return;
  }
};

const plug = singleFlight(run, (err) => console.warn(`Montre : ${errorMessage(err, 'erreur inconnue')}`));

/** Traite le branchement en attente ; pendant un passage, en demande un autre après lui. */
export const drainWatchPlug = (): Promise<void> => plug.request();

/** Ce qu'a donné une relecture demandée ; `busy` : un branchement était en cours de traitement, la montre n'a pas été relue. */
export type WatchRereadOutcome = WatchReread | { kind: 'busy' };

/**
 * « Synchroniser » de la barre du haut (lot 304) : relit la montre tout de suite (`port.reread`) et traite ce qu'elle
 * annonce comme un branchement, question comprise ; rend ce qu'elle a donné, une fois tout traité. Les sessions laissées
 * par « Pas maintenant » reviennent, avec la question ; celles marquées par « Ignorer celles-ci » ou gardées en attente,
 * non (la coquille ne les recopie plus). Pendant le traitement d'un branchement (lecture, import, question), la montre
 * n'est pas relue (ses copies seraient remplacées sous la page) : `busy`, rendu à la fin de ce traitement. Seul un
 * branchement déjà refusé par « Pas maintenant » n'a plus rien à apporter : la montre est relue dès qu'il est refermé
 * (une demande faite pendant la question, elle, n'est pas reposée après « Pas maintenant »).
 */
export const rereadWatchNow = async (): Promise<WatchRereadOutcome> => {
  const handling = plug.running();
  if (handling) {
    const closing = declined;
    await handling;
    if (!closing) return { kind: 'busy' };
  }
  let reading: WatchReread;
  try {
    reading = await port.reread();
  } catch (err) {
    console.warn(`Montre : relecture en échec (${errorMessage(err, 'erreur inconnue')})`);
    reading = { kind: 'unknown' };
  }
  // L'annonce a aussi réveillé `drainWatchPlug` : cet appel attend le même passage.
  if (reading.kind === 'read' && reading.fresh) await drainWatchPlug();
  return reading;
};

/**
 * Lance la montre branchée au PC (`main.tsx`, dans le programme Windows seulement) : le branchement qui attendait la page
 * est traité, puis chaque branchement annoncé ; les traces laissées en attente se rangent à côté, sans attendre la
 * réponse à une question (`startWatchTraces`). `source` : la coquille, remplacée dans les tests.
 */
export const startWatchPlug = (source: WatchCablePort = watchCable): Promise<void> => {
  port = source;
  source.subscribe(() => void drainWatchPlug());
  subscribe(() => {
    if (!waitingForMemory || !canImportSessions(libraryState())) return;
    waitingForMemory = false;
    void drainWatchPlug();
  });
  return Promise.all([drainWatchPlug(), startWatchTraces(source, importWaitingSessions)]).then(() => undefined);
};
