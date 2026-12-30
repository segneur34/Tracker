import { launchMark } from '../../core/launchTiming';
import { sessionPath } from '../../library/folderLayout';
import { folderId } from '../../library/libraryCache';
import { DAMAGED_RECORD_WARNING, FUTURE_RECORD_WARNING, isBlankRecordText } from '../../library/recordText';
import { indexed, type ListIndex } from '../../library/sessionIndex';
import {
  dedupeSessions, imuFileName, isOtherTrack, isWritableRecord, mergeLightRecord, parseRecordWithRaw, recordFileName,
  type LibrarySession, type RecordUnreadable,
} from '../../library/record';
import type { FileStat, MemoryFolder } from '../../platform/memoryFolder';
import { setState, type LibraryState } from './store';

/**
 * Mémoire ouverte (lot 113) : l'état partagé par toutes les parties de la bibliothèque (`lib`), la liste des
 * sessions, ses index et sa publication, les fiches pas encore écrites et la relecture d'une fiche allégée.
 *
 * Seul à écrire la liste (`all`), les noms connus (`knownNames`) et les tampons (`diskStamps`), gardé par
 * `couches.test.ts` (lot 309). Les autres parties passent par ses fonctions, qui tiennent les mêmes règles partout :
 * une session en cours de retrait ou d'arrivée n'est pas celle d'un listage, ce qui a changé depuis un listage
 * l'emporte sur lui, et un tampon ne vaut que pour la fiche que la mémoire tient.
 */

/**
 * État de la mémoire ouverte, partagé par toutes les parties de la bibliothèque (`hooks/sessionLibrary/`) : un
 * seul objet, modifié en place, car une variable importée ne se réaffecte pas.
 */
interface LibraryMemory {
  /** Dossier mémoire en service, `null` s'il n'y en a aucun d'accessible. */
  folder: MemoryFolder | null;
  /** Toutes les sessions lues, doublons compris ; toujours remplacée, jamais modifiée en place (index). */
  all: LibrarySession[];
  /** Noms des fichiers de `sessions/` : un nouveau nom ne doit en écraser aucun, même illisible. */
  knownNames: Set<string>;
  /** Incrémenté à chaque changement de dossier : un calcul en cours pour l'ancien s'arrête. */
  generation: number;
  /** Ouverture en cours : les écritures l'attendent. */
  opening: Promise<void>;
  /**
   * Vrai si `all` a changé depuis la dernière publication de la liste. Un
   * balayage ne publie pas chaque fiche créée ou recalculée (`replaceSession`
   * discret) : la liste part au rythme de son compteur, et à sa fin ; toute
   * autre publication emporte ce qui attendait.
   */
  publishPending: boolean;
  /**
   * Changements de fiche faits par l'application (saisie, lieu, complément, résumé refait), numérotés dans l'ordre :
   * `lastEdit` garde le numéro du dernier de chaque fiche (`dateChange`). Une relecture du dossier (« Mettre à
   * jour ») garde la version en mémoire d'une fiche changée pendant qu'elle lisait le disque.
   */
  editCount: number;
  /**
   * Taille et date de chaque fiche à sa dernière lecture ou écriture, par GPX : une différence dit qu'elle a
   * changé sous nos pieds (autre appareil sur le dossier, Syncthing, Drive, copie à chaud), et elle est relue
   * avant d'être écrite (`reconcileWithDisk`). Toute différence compte, pas seulement une date plus récente :
   * une copie pose la date de sa source. Vidé au changement de dossier.
   */
  diskStamps: Map<string, FileStat>;
  /**
   * Sessions dont la fiche n'était pas écrite quand la mémoire a quitté leur dossier (`attach`,
   * `detach`, y compris en passant à « needs-permission ») : leurs saisies attendent le prochain
   * dossier désigné (`takeUnwritten`, `carryUnwritten`).
   */
  heldUnwritten: LibrarySession[];
  /**
   * Lecture en cours des GPX sans fiche (`completeScan`), levée à sa fin ou à son arrêt (changement de
   * `generation` compris). `addGpx` l'attend avant de créer une session : celles qu'elle n'a pas encore
   * publiées ne sont pas dans `all`, et un enregistrement ou un import de la même session ferait un doublon.
   */
  scanCompletion: Promise<void> | null;
  /**
   * Passage en cours, quel qu'il soit (création de fiches ou résumés à refaire) : le recalcul qui
   * suit un réglage changé (`queueOutdatedRefresh`) l'attend, pour ne jamais en lancer deux à la fois.
   */
  scanPass: Promise<void> | null;
  /** Relecture en cours (« Mettre à jour », `refreshLibrary`) : un second appui attend la même. */
  refreshing: Promise<void> | null;
  /**
   * Recalcul des résumés périmés demandé par une écriture qui a relu le disque (`reconcileWithDisk`) :
   * `queueOutdatedRefresh`, posé par la file des résumés à son chargement, la file venant après les écritures.
   */
  onOutdated: () => void;
}

export const lib: LibraryMemory = {
  folder: null,
  all: [],
  knownNames: new Set<string>(),
  generation: 0,
  opening: Promise.resolve(),
  publishPending: false,
  editCount: 0,
  diskStamps: new Map<string, FileStat>(),
  heldUnwritten: [],
  scanCompletion: null,
  scanPass: null,
  refreshing: null,
  onOutdated: () => undefined,
};

/** Attend la mémoire ouverte et la création de ses fiches : une session pas encore publiée passerait pour absente. */
export const libraryReady = async (): Promise<void> => {
  await lib.opening.catch(() => undefined);
  if (lib.scanCompletion) await lib.scanCompletion.catch(() => undefined);
};

/** Dossier où l'on peut ranger : aucun tant que la mémoire est en lecture seule, comme sans dossier. */
export const writableFolder = (): MemoryFolder | null => (lib.folder?.readOnly ? null : lib.folder);

/**
 * Vrai si `f` est encore le dossier en service, même rouvert entre-temps (`folderId`) : ce qu'une écriture longue a
 * fait dans un dossier quitté ne se note pas sur la liste du suivant.
 */
export const isServedFolder = (f: MemoryFolder): boolean => lib.folder !== null && folderId(lib.folder) === folderId(f);

/** Liste publiée : une session par identité, et celles qu'elle cache, copies d'un côté, autres traces du même instant de l'autre. */
export const publishedFields = (): Pick<LibraryState, 'sessions' | 'duplicates' | 'otherTracks'> => {
  const { kept, duplicates } = dedupeSessions(lib.all);
  lib.publishPending = false;
  const other = new Set(duplicates.filter((s) => kept.some((k) => k.record.summary.startMs === s.record.summary.startMs && isOtherTrack(s.record, k.record))));
  return { sessions: kept, duplicates: duplicates.filter((s) => !other.has(s)).map((s) => s.file), otherTracks: [...other].map((s) => s.file) };
};

export const publish = (): void => {
  const fields = publishedFields();
  setState(fields);
  if (fields.sessions.length > 0) launchMark('liste-publiee');
};

/** Index d'une liste de sessions par une clé : `all` et la liste publiée sont toujours remplacées, jamais modifiées en place. */
type SessionIndex<K> = ListIndex<LibrarySession, K>;

const byFile: SessionIndex<string> = new WeakMap();

const byStart: SessionIndex<number> = new WeakMap();

export const sessionOfFile = (list: readonly LibrarySession[], file: string): LibrarySession | undefined =>
  indexed(byFile, list, (s) => s.file).get(file);

export const findSession = (file: string): LibrarySession | undefined => sessionOfFile(lib.all, file);

/** Première session de `all` partie à `startMs` : la même trace, sous quelque nom que ce soit. */
export const findSessionAt = (startMs: number): LibrarySession | undefined =>
  indexed(byStart, lib.all, (s) => s.record.summary.startMs).get(startMs);

/**
 * Fichiers en cours de suppression (`removeSession`) : un recalcul ou une
 * relecture qui finit pendant ce temps ne les remet pas dans la liste et
 * n'en réécrit pas la fiche.
 */
export const removing = new Set<string>();

/**
 * Pendant de `removing` : GPX dont l'arrivée est en cours (`addGpx`), de leur nom réservé à leur entrée dans la liste.
 * Un listage pris entre le GPX et sa fiche ne montre que le premier : la relecture et la file des résumés le laissent
 * à `addGpx`, au lieu d'en créer une fiche neuve par-dessus la sienne. Rangés par dossier (`folderId`) : une
 * écriture lente qui finit dans un dossier quitté ne cache pas la session de même nom du suivant.
 */
const arriving = new Map<string, Set<string>>();

/** GPX qui arrivent dans le dossier en service. */
const arrivingHere = (): ReadonlySet<string> => (lib.folder && arriving.get(folderId(lib.folder))) || new Set<string>();

/** Vrai si ce GPX arrive dans le dossier en service, sans être encore dans la liste. */
export const isArriving = (file: string): boolean => arrivingHere().has(file);

/** L'arrivée de `file` dans `f` commence ; à finir par `endArrival`, réussie ou non. */
export const startArrival = (f: MemoryFolder, file: string): void => {
  const id = folderId(f);
  arriving.set(id, (arriving.get(id) ?? new Set<string>()).add(file));
};

export const endArrival = (f: MemoryFolder, file: string): void => void arriving.get(folderId(f))?.delete(file);

/** Dernier changement de chaque nom de `sessions/` fait par l'application, daté par `fileClock` : écrit ou retiré. */
const fileJournal = new Map<string, { at: number; present: boolean }>();

let fileClock = 0;

/** Repère à prendre avant de lister `sessions/` : ce qui est noté ensuite (`noteFile`) l'emporte sur ce listage. */
export const fileMark = (): number => fileClock;

/** Un fichier de `sessions/` vient d'être écrit (`present`), ou retiré : son nom est connu, ou libre. */
export const noteFile = (name: string, present: boolean): void => {
  fileClock += 1;
  fileJournal.set(name, { at: fileClock, present });
  if (present) lib.knownNames.add(name);
  else lib.knownNames.delete(name);
};

const changeSince = (name: string, since: number): { present: boolean } | undefined => {
  const change = fileJournal.get(name);
  return change && change.at > since ? change : undefined;
};

/** Vrai si un listage pris au repère `since` ne dit plus vrai de ce GPX : il arrive, s'en va, ou l'a fait depuis. */
export const movedSince = (file: string, since: number): boolean =>
  removing.has(file) || isArriving(file) || changeSince(file, since) !== undefined;

/** Taille et date de la fiche que la mémoire tient, `undefined` si on ne les connaît pas. */
export const heldStamp = (file: string): FileStat | undefined => lib.diskStamps.get(file);

/** La mémoire tient désormais la fiche telle que le disque l'a à `stamp` ; `null` : taille et date inconnues. */
export const holdStamp = (file: string, stamp: FileStat | null): void => {
  if (stamp) lib.diskStamps.set(file, stamp);
  else lib.diskStamps.delete(file);
};

/** Dossier mis en service ou quitté : ni session, ni nom, ni tampon. */
export const resetSessions = (): void => {
  lib.all = [];
  lib.publishPending = false;
  lib.knownNames = new Set();
  lib.diskStamps = new Map();
  fileJournal.clear();
};

/** Les sessions de ces GPX quittent la liste ; à publier ensuite. */
export const dropSessions = (files: readonly string[]): void => {
  lib.all = lib.all.filter((s) => !files.includes(s.file));
};

/**
 * Fiches dont la dernière écriture a échoué : le fichier du disque n'est pas
 * la fiche en mémoire, qui n'entre donc pas dans le cache (E-B10). Retentées à
 * chaque `flushWrites` (arrière-plan, « Mettre à jour », changement de
 * dossier), gardées en mémoire par une relecture (`keptInMemory`, `scan`),
 * retirées à la première écriture réussie ; au changement de dossier, leurs
 * saisies passent au nouveau (`carryUnwritten`).
 */
export const unwritten = new Set<string>();

/** Sessions `unwritten` du dossier en service, telles qu'en mémoire (fiches d'une version plus récente exceptées). */
const unwrittenSessions = (): LibrarySession[] =>
  [...unwritten].map((file) => findSession(file)).filter((s): s is LibrarySession => s !== undefined && !s.readOnly);

/** Avant de quitter le dossier (`all` encore plein) : les sessions `unwritten` sont mises de côté. */
export const holdUnwritten = (): void => {
  lib.heldUnwritten = [...lib.heldUnwritten, ...unwrittenSessions()];
  unwritten.clear();
};

/** Sessions à reporter dans le dossier qu'on désigne : celles mises de côté, puis les `unwritten` du dossier quitté. */
export const takeUnwritten = (): LibrarySession[] => {
  const taken = [...lib.heldUnwritten, ...unwrittenSessions()];
  lib.heldUnwritten = [];
  unwritten.clear();
  return taken;
};

/**
 * Champs illisibles de chaque fiche à sa dernière lecture (`parseRecordWithRaw`), par dossier puis
 * par GPX : réécrits tels quels tant qu'ils n'ont pas changé (`serializeRecord`). Gardés hors de la
 * fiche, que le cache allégé recopie champ à champ.
 */
const unreadableByFolder = new WeakMap<MemoryFolder, Map<string, RecordUnreadable>>();

export const unreadableOf = (f: MemoryFolder, file: string): RecordUnreadable | undefined => unreadableByFolder.get(f)?.get(file);

export const rememberUnreadable = (f: MemoryFolder, file: string, unreadable: RecordUnreadable | undefined): void => {
  let byFile = unreadableByFolder.get(f);
  if (!unreadable || Object.keys(unreadable).length === 0) {
    byFile?.delete(file);
    return;
  }
  if (!byFile) {
    byFile = new Map();
    unreadableByFolder.set(f, byFile);
  }
  byFile.set(file, unreadable);
};

/**
 * Met la session à jour dans `all`, tout de suite, et la publie. `quiet`
 * (balayage de fond) : la publication attend le prochain compteur du balayage
 * ou une autre publication (`publishPending`).
 */
export const replaceSession = (session: LibrarySession, quiet = false): void => {
  if (removing.has(session.file)) return;
  lib.all = [...lib.all.filter((s) => s.file !== session.file), session];
  cacheDirty.add(session.file);
  if (quiet) lib.publishPending = true;
  else publish();
};

/**
 * GPX dont l'entrée du cache n'est peut-être plus juste : importés, supprimés,
 * créés, recalculés ou saisis, écrits ou en échec d'écriture, et ceux écartés
 * au dernier passage parce que leur fiche attendait d'être écrite. Une mise à
 * jour du cache (`updateCache`) ne refait que leurs entrées.
 */
export const cacheDirty = new Set<string>();

/** Relectures en cours, une seule par session. */
const hydrating = new Map<string, Promise<void>>();

/**
 * Relit en entier la fiche d'une session tirée du cache allégé (`partial`),
 * et la fond dans la session telle qu'elle est après la lecture : une saisie
 * faite pendant ce temps est gardée (`mergeLightRecord`). Une fiche absente
 * laisse la mémoire telle quelle, qui est alors tout ce qu'on a ; une fiche
 * illisible ou d'une version future met la session en lecture seule. Une
 * erreur de lecture remonte, et la session reste partielle : rien ne doit
 * alors être écrit. `quiet` : relecture du balayage de fond, publiée avec
 * lui (`replaceSession`) ; une autre relecture qui la rejoint la publie.
 */
export const hydrateSession = (f: MemoryFolder, file: string, quiet = false): Promise<void> => {
  if (!findSession(file)?.partial) return Promise.resolve();
  const running = hydrating.get(file);
  if (running) {
    return quiet ? running : running.then(() => {
      if (lib.publishPending) publish();
    });
  }
  const pending = (async () => {
    const read = await f.readText(sessionPath(recordFileName(file)));
    const current = findSession(file);
    if (!current?.partial || lib.folder !== f) return;
    const text = isBlankRecordText(read) ? null : read;
    const parsed = text === null ? null : parseRecordWithRaw(text);
    const parts = parsed?.parts ?? null;
    // Résumé du disque illisible (écriture interrompue) : celui de la mémoire, refait depuis le GPX, le remplace (E-B10).
    const disk = parts ? { ...parts, summary: parts.summary ?? current.record.summary } : null;
    if (text !== null && !disk) {
      replaceSession({ ...current, partial: false, readOnly: true, warning: DAMAGED_RECORD_WARNING }, quiet);
    } else if (disk && !isWritableRecord(disk)) {
      replaceSession({ ...current, record: { ...disk, gpx: file }, partial: false, readOnly: true, warning: FUTURE_RECORD_WARNING }, quiet);
    } else {
      rememberUnreadable(f, file, parsed?.unreadable);
      replaceSession({ ...current, record: disk ? mergeLightRecord(disk, current.record) : current.record, partial: false }, quiet);
    }
  })().finally(() => hydrating.delete(file));
  hydrating.set(file, pending);
  return pending;
};

/** Numéro du dernier changement de chaque fiche (`lib.editCount`). */
const lastEdit = new Map<string, number>();

/**
 * Date un changement de fiche fait par l'application, seul endroit où cela se fait : toute modification y passe par
 * `noteRecordEdits`, et ce que l'écriture vient de relire sur le disque par `reconcileWithDisk`.
 */
export const dateChange = (file: string): void => {
  lib.editCount += 1;
  lastEdit.set(file, lib.editCount);
};

/**
 * Version en mémoire d'une session relue, quand elle doit l'emporter sur celle
 * du disque ou du cache : changée pendant la relecture (après `editsBefore`),
 * rangée depuis le listage (`since`), ou déjà relue en entier alors que le cache
 * n'en donne que la fiche allégée d'un fichier inchangé. Sans cela, « Mettre à jour » perdrait une saisie, ou
 * rendrait partielle la session d'une analyse ouverte. Une fiche pas encore écrite (`writePending`) garde
 * toujours sa version en mémoire : le disque n'a pas ses derniers changements.
 */
const keptInMemory = (read: LibrarySession, { since, editsBefore, writePending }: FoundSessions): LibrarySession | undefined => {
  const { file } = read;
  const current = findSession(file);
  if (!current || current === read) return current;
  if (writePending(file) || (lastEdit.get(file) ?? 0) > editsBefore) return current;
  if (changeSince(file, since)) return current;
  return read.partial && !current.partial ? current : undefined;
};

/** Sessions lues par une relecture de `sessions/` (`scan`), et de quoi les rapprocher de la mémoire. */
export interface FoundSessions {
  found: readonly LibrarySession[];
  /** Taille et date de chaque fiche dans le listage, par GPX. */
  stamps: ReadonlyMap<string, FileStat>;
  /** Repère pris avant le listage (`fileMark`). */
  since: number;
  /** Numéro du dernier changement de fiche avant la relecture (`lib.editCount`). */
  editsBefore: number;
  /** Vrai si la fiche attend encore d'être écrite (`isWritePending`, dans une couche au-dessus). */
  writePending: (file: string) => boolean;
}

/**
 * Pose la liste d'après une relecture, sans la publier : les sessions lues, moins celles qui s'en vont, arrivent ou
 * sont parties depuis le listage, plus celles que la mémoire a reçues depuis (lot 309). Une session gardée de la
 * mémoire garde le tampon qu'elle tenait, pas celui du listage : le fichier sera relu avant d'être écrit s'il a bougé.
 */
const takeFound = (reading: FoundSessions): void => {
  const { found, stamps, since } = reading;
  const all: LibrarySession[] = [];
  const held = new Map<string, FileStat>();
  const listed = new Set<string>();
  const take = (session: LibrarySession, stamp: FileStat | undefined): void => {
    all.push(session);
    if (stamp) held.set(session.file, stamp);
  };
  for (const read of found) {
    const { file } = read;
    listed.add(file);
    if (removing.has(file) || isArriving(file) || changeSince(file, since)?.present === false) continue;
    const kept = keptInMemory(read, reading);
    take(kept ?? read, kept ? heldStamp(file) : stamps.get(file));
  }
  for (const session of lib.all) {
    const { file } = session;
    if (!listed.has(file) && !removing.has(file) && changeSince(file, since)?.present) take(session, heldStamp(file));
  }
  lib.all = all;
  lib.diskStamps = held;
};

/** Ouverture d'une mémoire encore vide : publie les sessions déjà lues, la suite vient. */
export const publishFound = (read: FoundSessions): void => {
  takeFound(read);
  publish();
};

/**
 * `sessions/` vient d'être listé (`names`), au repère `since` : les noms connus sont ceux-là, corrigés de ce qui a été
 * écrit ou retiré depuis, et des noms réservés par les arrivées en cours.
 */
export const takeListedNames = (names: Iterable<string>, since: number): void => {
  const reserved = [...arrivingHere()].flatMap((file) => [file, recordFileName(file), imuFileName(file)]).filter((name) => lib.knownNames.has(name));
  lib.knownNames = new Set([...names].filter((name) => changeSince(name, since)?.present !== false).concat(reserved));
  for (const [name, { at, present }] of fileJournal) if (present && at > since) lib.knownNames.add(name);
};

/** Fin d'une relecture : la liste (`takeFound`), à publier ensuite. */
export const applyListing = (read: FoundSessions): void => {
  takeFound(read);
  // Le prochain listage est à venir : ce qui a été noté jusqu'ici y sera.
  fileJournal.clear();
};

/** Vrai si la session a ses capteurs (`.imu`) dans la mémoire. */
export const hasSessionMotion = (file: string): boolean => lib.knownNames.has(imuFileName(file));
