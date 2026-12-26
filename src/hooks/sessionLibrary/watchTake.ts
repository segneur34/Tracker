import { errorMessage } from '../../core/basics';
import { WATCH_DIR } from '../../core/folderNames';
import { sessionPath } from '../../library/folderLayout';
import { sameJson, type LibrarySession } from '../../library/record';
import { isWatchGpx } from '../../library/watchHeart';
import type { WatchMemorySpan } from '../../library/watchIntake';
import { watchTakeOptions, watchTakeQuestion } from '../../library/watchTake';
import { sameWatchTraces, watchIntervalsOf, watchTracePath, watchTracesIn } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { writesSuspended } from '../../platform/storage';
import { sessionDraftStore } from '../sessionDraftStore';
import { addGpx, type AddResult } from './addSession';
import { scheduleCacheUpdate } from './cache';
import { canImportSessions } from './importer';
import { releaseImport, takeImport } from './importTurn';
import { findSession, hasSessionMotion, hydrateSession, lib, libraryReady } from './memory';
import { carrySessionEdits, ensureRecordWritten, heldOnDisk } from './recordWrites';
import { removeSession } from './sessionRecords';
import { libraryState, setState, type IncomingNotice } from './store';
import { trashFolderOf } from './trash';
import { keepWatchImports, watchImports } from './watchPlug';
import { settleWatchTraces, watchOfferNow } from './watchTraces';

/**
 * « Prendre celle de la montre » (lot 341, décision du 24/12) : le téléphone s'est éteint en route, la montre a tout. Sa
 * trace, rangée dans `montre/`, devient la session, et celle du téléphone part à la corbeille. Toujours demandé par
 * l'utilisateur, jamais seul.
 *
 * Une session du téléphone ne part qu'une fois la nouvelle rangée, son GPX relu identique, la saisie reportée et sa fiche
 * relue sur le disque. Tout échec avant laisse celle du téléphone, et un bandeau le dit. Interrompu entre les deux, les
 * deux sessions restent : rien n'est perdu.
 *
 * - `importing` est tenu du début à la fin : ni synchronisation ni import ne croise le geste.
 * - La nouvelle session est un import : elle n'est ni comparée à sa propre trace, ni retirée comme doublon
 *   (`watchDuplicates.ts` ne lit que `watchImports`, d'où son début est ôté).
 * - `fromTrash` vide : la session de la montre retirée plus tôt est peut-être à la corbeille, avec une fiche périmée qui
 *   l'emporterait sur celle du téléphone. Son entrée se règle ensuite comme celle de toute session revenue (`trashSettle.ts`).
 */

const DRAFT = 'La session du téléphone a des changements non enregistrés : enregistrez-les ou annulez-les, puis recommencez.';
const GONE = 'Rien n\'a changé : la session de la montre est déjà dans la mémoire, ou celle du téléphone n\'y est plus.';
const NO_MEMORY = 'Rien n\'a changé : la mémoire ne permet pas d\'écrire pour l\'instant.';
const LOCKED = 'Rien n\'a changé : la fiche de la session du téléphone ne peut pas être lue ou écrite.';
const NO_TRACE = 'Rien n\'a changé : la trace de la montre manque dans la mémoire, ou ne se lit pas.';
const FOREIGN = 'Rien n\'a changé : cette trace ne vient pas sûrement d\'une montre.';
const notAdded = (reason: string): string => `La session de la montre n'a pas pu être rangée (${reason}) : celle du téléphone reste.`;
const NOT_CHECKED = 'La session de la montre est ajoutée, mais n\'a pas pu être vérifiée : celle du téléphone reste aussi.';
const NOT_CARRIED = 'La session de la montre est ajoutée, mais ce que vous avez saisi n\'a pas pu y être reporté : celle du téléphone reste aussi.';
const NOT_REMOVED = 'La session de la montre est ajoutée, mais celle du téléphone n\'a pas pu être retirée : elle reste aussi.';

/** Ce qu'a donné le geste : la nouvelle session, et `problem`, ce qui n'a pas été fait. */
interface TakeOutcome {
  file: string | null;
  problem: string | null;
}

const stopped = (problem: string, file: string | null = null): TakeOutcome => ({ file, problem });

/** Dit pourquoi le geste s'est arrêté ; un nouvel essai remplace la phrase du précédent. */
const say = ({ startMs }: WatchMemorySpan, { file, problem }: TakeOutcome): void => {
  if (problem === null) return;
  const notice: IncomingNotice = { id: `montre-prise-${startMs}`, text: problem, file, trouble: true };
  setState({ incomingNotices: [...libraryState().incomingNotices.filter((n) => n.id !== notice.id), notice] });
};

/** Le dossier où faire l'échange : ouvert en écriture, avec une corbeille ; `null` sinon. */
const usableFolder = (): MemoryFolder | null =>
  (canImportSessions(libraryState()) && !writesSuspended() ? trashFolderOf(lib.folder) : null);

const hasDraft = (files: readonly string[]): boolean => files.some((file) => sessionDraftStore.get(file) !== null);

/** Les sessions du téléphone à remplacer, relues en entier ; `null` si l'une ne peut pas l'être, ou est en lecture seule. */
const wholePhones = async (f: MemoryFolder, files: readonly string[]): Promise<LibrarySession[] | null> => {
  const phones: LibrarySession[] = [];
  for (const file of files) {
    await hydrateSession(f, file).catch(() => undefined);
    const session = findSession(file);
    if (!session || session.partial || session.readOnly) return null;
    phones.push(session);
  }
  return phones;
};

/**
 * La question à poser avant l'échange, ou `null` si rien n'est à demander : l'échange n'est plus possible, et un bandeau
 * dit pourquoi. Ne lève pas.
 */
export const watchTakeRequest = async (span: WatchMemorySpan): Promise<string | null> => {
  const refused = (problem: string): null => {
    say(span, stopped(problem));
    return null;
  };
  await libraryReady();
  const f = usableFolder();
  if (!f) return refused(NO_MEMORY);
  const offer = watchOfferNow(span);
  if (!offer) return refused(GONE);
  const files = offer.replaced.map((s) => s.file);
  if (hasDraft(files)) return refused(DRAFT);
  const phones = await wholePhones(f, files);
  return phones ? watchTakeQuestion(span, phones.map(({ file, record }) => ({ record, motion: hasSessionMotion(file) }))) : refused(LOCKED);
};

/** Le GPX rangé de cette sortie de la montre, entier, avec son début et sa fin ; `null` s'il manque ou ne se lit pas. */
const filedTrace = async (f: MemoryFolder, span: WatchMemorySpan): Promise<(WatchMemorySpan & { gpx: string }) | null> => {
  try {
    const [trace] = sameWatchTraces(span, watchTracesIn(await f.list(WATCH_DIR))).sort((a, b) => b.endMs - a.endMs);
    const gpx = trace ? await f.readText(watchTracePath(trace.name)) : null;
    return gpx !== null && /<\/gpx>\s*$/.test(gpx) ? { gpx, startMs: trace.startMs, endMs: trace.endMs } : null;
  } catch {
    return null;
  }
};

/** L'échange, `importing` tenu. */
const exchange = async (span: WatchMemorySpan): Promise<TakeOutcome> => {
  const f = usableFolder();
  if (!f) return stopped(NO_MEMORY);
  const served = (): boolean => usableFolder() === f;
  // Tout est repris : la mémoire a pu changer pendant la question, ou pendant la synchronisation qu'on a laissée finir.
  const offer = watchOfferNow(span);
  if (!offer) return stopped(GONE);
  const files = offer.replaced.map((s) => s.file);
  if (hasDraft(files)) return stopped(DRAFT);
  const phones = await wholePhones(f, files);
  if (!phones) return stopped(LOCKED);
  for (const file of files) if (!(await ensureRecordWritten(file))) return stopped(LOCKED);
  const trace = await filedTrace(f, span);
  if (trace === null) return stopped(NO_TRACE);
  const { gpx, startMs: traceStartMs, endMs } = trace;
  if (!isWatchGpx(gpx)) return stopped(FOREIGN);
  if (!served()) return stopped(NO_MEMORY);
  if (hasDraft(files)) return stopped(DRAFT);

  let added: AddResult;
  try {
    added = await addGpx(gpx, 'import', {
      ...watchTakeOptions(phones.map((p) => p.record), { intervals: watchIntervalsOf(gpx), startMs: traceStartMs, endMs }),
      ...(gpx.includes(':hr>') ? { hrDevice: 'montre' } : {}), fromTrash: [], into: f,
    });
  } catch (err) {
    return stopped(notAdded(errorMessage(err, 'erreur inconnue')));
  }
  if (added.status === 'duplicate') return stopped(GONE);
  const { file } = added;
  if (added.status !== 'added' || file === null) return stopped(notAdded(added.message ?? 'la mémoire ne permet pas d\'écrire'));
  scheduleCacheUpdate(f);
  // Choisie par l'utilisateur : quoi qu'il arrive ensuite, aucune synchronisation ne la retire comme doublon.
  const startMs = findSession(file)?.record.summary.startMs;
  keepWatchImports(watchImports().filter((start) => start !== startMs));
  dropOffer(span);
  try {
    return { file, problem: await replacePhones(f, files, file, gpx) };
  } catch (err) {
    console.warn(`Montre : échange interrompu (${errorMessage(err, 'erreur inconnue')})`);
    return stopped(NOT_CHECKED, file);
  }
};

/**
 * La session de la montre (`file`, son GPX `gpx`) tout juste rangée prend la place de celles du téléphone (`phones`) :
 * vérifiée, puis garnie de leur saisie, et seulement alors elles partent à la corbeille. Rend ce qui n'a pas été fait.
 */
const replacePhones = async (f: MemoryFolder, phones: readonly string[], file: string, gpx: string): Promise<string | null> => {
  const served = (): boolean => usableFolder() === f;
  if (!served() || (await f.readText(sessionPath(file)).catch(() => null)) !== gpx) return NOT_CHECKED;
  /** Dates des saisies de chaque session du téléphone, au moment de son report : une saisie faite depuis la fait rester. */
  const edited = new Map<string, LibrarySession['record']['editedAt']>();
  for (const phone of phones) {
    edited.set(phone, findSession(phone)?.record.editedAt);
    if (!(await carrySessionEdits(phone, file))) return NOT_CARRIED;
  }
  const taken = findSession(file);
  if (!served() || !taken || !(await heldOnDisk(taken))) return NOT_CARRIED;

  let left = false;
  for (const phone of phones) {
    if (!served() || hasDraft([phone]) || !sameJson(findSession(phone)?.record.editedAt, edited.get(phone))) {
      left = true;
      continue;
    }
    await removeSession(phone).catch((err: unknown) => console.warn(`Montre : session du téléphone non retirée (${errorMessage(err, 'erreur inconnue')})`));
    // Une copie refusée par la corbeille, ou un fichier qui résiste, la laisse en place : `removeSession` dit pourquoi.
    if (findSession(phone) || (await f.stat(sessionPath(phone)).catch(() => undefined)) !== null) left = true;
  }
  return left ? NOT_REMOVED : null;
};

/** La sortie est prise : plus aucun bandeau ne la propose. */
const dropOffer = ({ startMs }: WatchMemorySpan): void =>
  setState({ incomingNotices: libraryState().incomingNotices.filter((n) => n.takeWatch?.startMs !== startMs && n.id !== `montre-prise-${startMs}`) });

/** Un échange est en route : un second appui ne fait rien. */
let taking = false;

/**
 * Prend la session de la montre à la place de celle du téléphone, une fois la question (`watchTakeRequest`) acceptée ; rend
 * la nouvelle session si tout s'est fait. Sinon `null`, et un bandeau dit ce qui s'est passé. Attend la fin d'une
 * synchronisation ou d'un import en route. Ne lève pas.
 */
export const takeWatchSession = async (span: WatchMemorySpan): Promise<string | null> => {
  if (taking) return null;
  taking = true;
  try {
    await libraryReady();
    // Le bandeau peut précéder le rangement de la trace. Attendu avant de prendre `importing`, dont ce passage peut avoir besoin.
    await settleWatchTraces();
    await takeImport();
    let outcome: TakeOutcome;
    try {
      outcome = await exchange(span);
    } catch (err) {
      outcome = stopped(notAdded(errorMessage(err, 'erreur inconnue')));
    } finally {
      releaseImport();
    }
    say(span, outcome);
    return outcome.problem === null ? outcome.file : null;
  } finally {
    taking = false;
  }
};
