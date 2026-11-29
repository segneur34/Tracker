import { errorMessage } from '../../core/basics';
import { describeImport, type ImportReport } from '../../library/importReport';
import { MAX_LISTED_FILE_BYTES } from '../../library/reconcile';
import { incomingFiles, type IncomingFile, type IncomingFilesPort, type IncomingRefusal } from '../../platform/incomingFile';
import { NO_FOLDER_IMPORT_MESSAGE, READ_ONLY_MEMORY_MESSAGE, type ImportEntry } from '../../platform/memoryFolder';
import { libraryState, sentence, setState, subscribe, type IncomingNotice } from './store';
import { lib } from './memory';
import { canImportSessions, importEntries } from './importer';
import { isGpxFileName } from '../../library/record';
import { routeDisplayName, type RouteNameSource } from '../../library/routeName';
import { isRouteGpx } from '../../planning/routeImport';

/**
 * Fichiers reçus d'une autre application (« Ouvrir avec Tracker », « Partager vers Tracker », lot 35), côté page : la
 * copie privée faite par le greffon (`platform/incomingFile.ts`) passe par la même chaîne que l'import (`importEntries` :
 * doublon « déjà présente », refus, FIT illisible avec sa raison), un fichier à la fois, et le résultat se lit dans un
 * bandeau (`IncomingFileNotice`), car un brouillon peut être ouvert : aucune navigation automatique.
 *
 * La copie est retirée une fois le verdict rendu, l'original restant chez l'application d'origine, sauf si le
 * rangement a levé une erreur (écriture dans la mémoire) ou n'a rien dit : elle est retentée au lancement suivant,
 * jamais avant, pour ne pas redire la même erreur en boucle. Une relance après un rangement réussi dont la copie n'a pas pu
 * être retirée donne « déjà présente », jamais un double (début de trace, `addGpx`).
 *
 * Pendant un enregistrement, la copie native se fait, et la page ne touche à rien : la file reprend à l'arrêt.
 *
 * Verrou contre le rejeu (repris de Gtracker, lot 239) : avant chaque lecture d'un fichier, la page augmente son témoin
 * de lecture chez le téléphone (`mark`), qui survit à un arrêt net de Tracker ; il part avec la copie, ou est retiré
 * quand la copie est gardée pour un autre essai. Un fichier listé avec un témoin a donc vu Tracker s'arrêter pendant sa
 * lecture, peut-être en le figeant, peut-être par un arrêt ordinaire d'Android : sous `MAX_INCOMING_TRIES` lectures
 * commencées il est relu, au plafond il est refusé, dit et retiré sans être relu, au lieu de figer chaque lancement.
 *
 * Un GPX qui est un itinéraire (lot 194 : fiche d'un itinéraire de Tracker, ou tracé sans aucun point daté,
 * `isRouteGpx`) est rangé dans `itineraires/` au lieu des sessions (`routeArrival`) ; tout autre fichier suit l'import.
 */

/**
 * Lectures commencées au plus pour un fichier reçu. Android arrête parfois Tracker pendant la lecture d'un gros fichier
 * honnête (application passée en arrière-plan, mémoire reprise) : le fichier a droit à un second essai. Un fichier
 * pendant la lecture duquel Tracker s'est arrêté deux fois est refusé, plutôt que relu à chaque lancement.
 */
export const MAX_INCOMING_TRIES = 2;

/** Verdict d'un fichier passé par `importEntries` : `retry` garde la copie, les autres la retirent. */
export type IncomingVerdict =
  | { kind: 'added'; file: string }
  | { kind: 'duplicate'; file: string | null }
  | { kind: 'retry'; reason: string | null }
  | { kind: 'refused'; text: string };

const reasonOf = (name: string, failed: string): string => (failed.startsWith(`${name} : `) ? failed.slice(name.length + 3) : failed);

const quoted = (name: string): string => `« ${name} »`;

/** Refus sans mémoire ou en lecture seule : la phrase de l'import, et de quoi recommencer. */
const refusedForMemory = (name: string, readOnly: boolean): string =>
  `${quoted(name)} n'a pas été rangé. ${readOnly ? READ_ONLY_MEMORY_MESSAGE : `${NO_FOLDER_IMPORT_MESSAGE} Le fichier d'origine n'a pas bougé : ouvrez-le de nouveau ensuite.`}`;

/** Ce que `importEntries` a fait d'un seul fichier. Rien dit : prudence, la copie reste. */
export const incomingVerdict = (report: ImportReport, name: string): IncomingVerdict => {
  if (report.added.length > 0) return { kind: 'added', file: report.added[0] };
  if (report.duplicates > 0) return { kind: 'duplicate', file: report.existing[0] ?? null };
  if (report.retryable.length > 0) return { kind: 'retry', reason: report.failed.length > 0 ? reasonOf(name, report.failed[0]) : null };
  if (report.failed.length > 0) return { kind: 'refused', text: `${quoted(name)} n'a pas été rangé : ${sentence(reasonOf(name, report.failed[0]))}` };
  if (report.invalid.length > 0) return { kind: 'refused', text: `${quoted(name)} n'a pas été rangé : fichier illisible.` };
  if (report.notActivities.length > 0) return { kind: 'refused', text: describeImport(report) };
  if (report.ignored.length > 0) return { kind: 'refused', text: `${quoted(name)} n'a pas été rangé : fichier vide.` };
  if (report.unsaved > 0) return { kind: 'refused', text: refusedForMemory(name, false) };
  return { kind: 'retry', reason: null };
};

/** Refus du greffon, à la réception. */
const refusalText = (name: string, refusal: IncomingRefusal): string => {
  switch (refusal) {
    case 'format':
      return `${quoted(name)} n'a pas été rangé : ce n'est ni un GPX ni un FIT.`;
    case 'trop-gros':
      return `${quoted(name)} n'a pas été rangé : il dépasse ${MAX_LISTED_FILE_BYTES / (1024 * 1024)} Mo.`;
    default:
      return `${quoted(name)} n'a pas été rangé : Tracker n'a pas pu le lire. Essayez de l'ouvrir de nouveau.`;
  }
};

/** Range l'itinéraire d'un GPX (`hooks/routeFiles.ts`, passé par `main.tsx`) ; rend le nom de ses fichiers et son nom. */
export type IncomingRouteImporter = (text: string, fileName: string) => Promise<{ base: string; record: RouteNameSource }>;

let port: IncomingFilesPort = incomingFiles;
/** Absent : un GPX d'itinéraire suit l'import des sessions, comme avant le lot 194. */
let importRoute: IncomingRouteImporter | null = null;
let isRecording: () => boolean = () => false;
/** Fichiers déjà passés pendant ce lancement : gardés pour le suivant, ou dont le retrait a échoué. */
const handled = new Set<string>();
/** La file a reculé devant un enregistrement, ou devant un autre import : reprise quand il finit. */
let waitingForRecording = false;
let waitingForImport = false;
/** Passage en cours de la file, et demande reçue pendant lui. */
let running: Promise<void> | null = null;
let again = false;

/** La copie privée, lue seulement au moment de la ranger (`ImportEntry`) ; `read` : son contenu, déjà lu une fois. */
const entryOf = (file: IncomingFile, read?: Uint8Array): ImportEntry => {
  const readBytes = () => (read ? Promise.resolve(read) : port.read(file.id));
  return {
    name: file.name,
    key: file.id,
    size: file.size,
    readBytes,
    readText: async () => {
      const bytes = await readBytes();
      return bytes === null ? null : new TextDecoder().decode(bytes);
    },
  };
};

const notify = (notice: IncomingNotice): void => {
  setState({ incomingNotices: [...libraryState().incomingNotices, notice] });
};

/** Compte une lecture de plus, ou retire le témoin de lecture ; un échec est noté, sans plus : le fichier se range quand même. */
const markTrying = async (file: IncomingFile, trying: boolean): Promise<void> => {
  try {
    await port.mark(file.id, trying);
  } catch (err) {
    console.warn('Témoin de lecture du fichier reçu non changé', err);
  }
};

/**
 * Retire la copie, et son témoin de lecture avec elle. Un échec n'est pas une perte : le témoin retiré à part, au
 * lancement suivant, le rangement dira « déjà présente ».
 */
const forget = async (file: IncomingFile): Promise<void> => {
  try {
    await port.remove(file.id);
  } catch (err) {
    console.warn('Fichier reçu non retiré', err);
    await markTrying(file, false);
  }
};

/**
 * GPX reçu, lu une fois pour savoir si c'est un itinéraire : rangé dans les itinéraires, `'route'` ; sinon son contenu,
 * que l'import des sessions reprend sans relire la copie. Ni GPX, ni rangement d'itinéraire injecté, ou copie illisible :
 * `undefined`, et l'import la lit lui-même (une lecture en échec y garde la copie pour le lancement suivant). Un échec du
 * rangement de l'itinéraire est dit, la copie gardée pour le lancement suivant, comme une session.
 */
const routeArrival = async (file: IncomingFile): Promise<'route' | Uint8Array | undefined> => {
  const { id, name } = file;
  if (!importRoute || !isGpxFileName(name)) return undefined;
  let bytes: Uint8Array | null;
  try {
    bytes = await port.read(id);
  } catch {
    return undefined;
  }
  if (bytes === null) return undefined;
  if (!isRouteGpx(new TextDecoder().decode(bytes))) return bytes;
  try {
    const saved = await importRoute(new TextDecoder().decode(bytes), name);
    notify({ id, text: `${quoted(name)} est rangé dans les itinéraires, sous « ${routeDisplayName(saved.record)} ».`, file: null, route: saved.base, trouble: false });
    await forget(file);
  } catch (err) {
    await markTrying(file, false);
    notify({
      id,
      text: `${quoted(name)} n'a pas pu être rangé dans les itinéraires (${errorMessage(err, 'erreur inconnue')}). Tracker le garde et réessaiera au prochain lancement.`,
      file: null,
      trouble: true,
    });
  }
  return 'route';
};

/** Ce que `importEntries` dit d'un fichier ; une erreur levée en route retire le témoin, la copie reste pour un autre essai. */
const importVerdict = async (file: IncomingFile, read: Uint8Array | undefined): Promise<IncomingVerdict> => {
  try {
    return incomingVerdict(await importEntries([entryOf(file, read)], { quiet: true }), file.name);
  } catch (err) {
    await markTrying(file, false);
    throw err;
  }
};

const handle = async (file: IncomingFile): Promise<void> => {
  const { id, name } = file;
  handled.add(id);
  if (file.refusal) {
    notify({ id, text: refusalText(name, file.refusal), file: null, trouble: true });
    await forget(file);
    return;
  }
  // Tracker s'est arrêté pendant chacune des lectures commencées : refusé sans être relu.
  if (file.tries >= MAX_INCOMING_TRIES) {
    notify({ id, text: `${quoted(name)} n'a pas été rangé : Tracker s'est arrêté pendant sa lecture. S'il est bon, ouvrez-le de nouveau.`, file: null, trouble: true });
    await forget(file);
    return;
  }
  const state = libraryState();
  if (!canImportSessions(state)) {
    notify({ id, text: refusedForMemory(name, state.memoryReadOnly), file: null, trouble: true });
    await forget(file);
    return;
  }
  // Une lecture de plus comptée chez le téléphone, avant la première lecture de la copie.
  await markTrying(file, true);
  const arrival = await routeArrival(file);
  if (arrival === 'route') return;
  const verdict = await importVerdict(file, arrival);
  switch (verdict.kind) {
    case 'added':
      notify({ id, text: `${quoted(name)} est rangé dans la mémoire.`, file: verdict.file, trouble: false });
      break;
    case 'duplicate':
      notify({ id, text: `${quoted(name)} : cette session est déjà présente.`, file: verdict.file, trouble: false });
      break;
    case 'refused':
      notify({ id, text: verdict.text, file: null, trouble: true });
      break;
    case 'retry':
      notify({
        id,
        text: `${quoted(name)} n'a pas pu être rangé${verdict.reason ? ` (${verdict.reason})` : ''}. Tracker le garde et réessaiera au prochain lancement.`,
        file: null,
        trouble: true,
      });
      await markTrying(file, false);
      return;
  }
  await forget(file);
};

/** Un passage : les fichiers un par un, jusqu'à la fin de la file ou jusqu'à ce qu'il faille attendre. */
const run = async (): Promise<void> => {
  for (;;) {
    again = false;
    if (isRecording()) {
      waitingForRecording = true;
      return;
    }
    const next = (await port.list()).find((file) => !handled.has(file.id));
    if (!next) {
      if (again) continue;
      return;
    }
    await lib.opening.catch(() => undefined);
    // Deux imports à la fois pourraient ranger deux fois la même session (`addGpx`, entre son test et son écriture).
    if (libraryState().importing) {
      waitingForImport = true;
      return;
    }
    if (isRecording()) continue;
    await handle(next);
  }
};

/** Vide la file autant qu'il se peut ; pendant un passage, en demande un autre après lui. */
export const drainIncomingFiles = (): Promise<void> => {
  if (running) {
    again = true;
    return running;
  }
  running = run()
    .catch((err: unknown) => console.warn(`Fichiers reçus : ${errorMessage(err, 'erreur inconnue')}`))
    .finally(() => {
      running = null;
    });
  return running;
};

/**
 * Lance la file, une fois l'enregistrement interrompu tranché (`main.tsx`). `isRecordingActive` et
 * `subscribeRecording` viennent de l'enregistreur, injectés comme pour `startLibraryUi` ; `routeImporter` range les
 * itinéraires reçus (lot 194), injecté pour que la bibliothèque n'importe pas celle des itinéraires, qui l'importe. Une ouverture normale, file vide,
 * ne fait que lire une liste vide.
 */
export const startIncomingFiles = (
  isRecordingActive: () => boolean,
  subscribeRecording: (listener: () => void) => unknown,
  source: IncomingFilesPort = incomingFiles,
  routeImporter: IncomingRouteImporter | null = null,
): Promise<void> => {
  port = source;
  importRoute = routeImporter;
  isRecording = isRecordingActive;
  source.subscribe(() => void drainIncomingFiles());
  // À chaque position : un seul test tant que rien n'attend.
  subscribeRecording(() => {
    if (!waitingForRecording || isRecording()) return;
    waitingForRecording = false;
    void drainIncomingFiles();
  });
  subscribe(() => {
    if (!waitingForImport || libraryState().importing) return;
    waitingForImport = false;
    void drainIncomingFiles();
  });
  return drainIncomingFiles();
};
