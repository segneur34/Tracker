import { errorMessage } from '../core/basics';
import { MARKER_FILE, MEMORY_SUBFOLDERS, NEW_SUFFIX, PRIVATE_TEMP_SUFFIX, SESSIONS_DIR } from '../core/folderNames';
import { STORAGE_KEYS } from '../core/storageKeys';
import { registerPlugin } from '@capacitor/core';
import { base64ToBytes, bytesToBase64 } from '../core/base64';
import { fileErrorCode, plainError } from './errorText';
import { filesystem, isMissingPrivateFile } from './files';
import { folderRefusalText, type FolderRefusal, type FolderRefusalReason } from './folderRefusal';
import { isDesktopApp, isNativeApp } from './runtime';
import { jsonStore, writesSuspended } from './storage';
import { bridgeErrorText, callDiskMemory, createDiskFolder } from './diskMemory';
import type { DesktopOpening, DesktopProposal } from './desktopBridge';

/**
 * Le dossier mémoire : seul point d'accès autorisé (`docs/ETAT_DU_PROJET.md` §6).
 *
 * La mémoire de l'application est un dossier ordinaire, qu'on copie pour la
 * sauvegarder ou la déplacer d'un appareil à l'autre :
 *
 *     Tracker/
 *       tracker.json, reglages.json, LISEZMOI.txt
 *       sessions/   un GPX et sa fiche JSON par session
 *
 * Ce module ne sait rien de ce contenu : il lit, écrit et liste des fichiers
 * par chemin relatif (`sessions/x.gpx`), texte ou binaires (capteurs, `.imu`). La bibliothèque
 * (`hooks/useSessionLibrary.ts`) en tire le sens.
 *
 * Dans le navigateur, une seule implémentation, sur les poignées de dossier
 * du navigateur :
 * - par défaut, la mémoire privée du navigateur (OPFS) : rien à choisir, elle
 *   marche partout, mais on ne la voit pas depuis l'explorateur de fichiers ;
 * - sur demande, un vrai dossier du PC (Chrome et Edge), par exemple la copie
 *   du dossier du téléphone. Sa poignée est gardée dans IndexedDB ; si le
 *   navigateur n'a pas gardé l'autorisation, il faut la redonner d'un geste.
 *
 * Sur le téléphone, l'utilisateur désigne une fois le dossier (en principe
 * `Documents/Tracker`) par le sélecteur d'Android ; le plugin maison
 * `MemoryFolder` (`android/…/MemoryFolderPlugin.java`) garde l'autorisation
 * et y lit et écrit, y compris les fichiers copiés depuis le PC. Tant
 * qu'aucun dossier n'est accessible, les sessions enregistrées attendent dans
 * un dossier privé (`pendingFolder`).
 *
 * Dans le programme Windows, la mémoire est un vrai dossier du disque, tenu par
 * la coquille (`diskMemory.ts`) : proposé au premier lancement (en principe
 * `Documents\Tracker`), rien n'y est écrit avant que l'utilisateur ne
 * l'adopte, et un dossier retenu introuvable n'est jamais recréé. La mémoire
 * du navigateur du programme n'y sert pas.
 */

export interface FolderEntry {
  name: string;
  kind: 'file' | 'directory';
  /** Taille en octets, 0 pour un dossier. */
  size: number;
  /** Date de dernière modification, en millisecondes. */
  mtimeMs: number;
}

/** Taille et date d'un fichier. `mtimeMs` peut valoir 0 (fournisseur du téléphone qui ne la donne pas). */
export type FileStat = Pick<FolderEntry, 'size' | 'mtimeMs'>;

/**
 * `browser` : mémoire privée du navigateur ; `picked` : dossier choisi sur le PC ; `device` : dossier du téléphone ;
 * `disk` : dossier du disque tenu par le programme Windows ; `phone` : dossier mémoire du téléphone branché, vu du
 * programme Windows par le câble (`phoneMemoryFolder`), jamais la mémoire de l'application.
 */
export type MemoryKind = 'browser' | 'picked' | 'device' | 'disk' | 'phone';

export interface MemoryFolder {
  kind: MemoryKind;
  /** Où se trouve le dossier, en clair. */
  label: string;
  /** Vrai si le dossier refuse toute écriture (`readOnlyFolder`) : ne rien y tenter. */
  readOnly?: true;
  /** Contenu d'un sous-dossier (`''` pour la racine) ; vide s'il n'existe pas. */
  list(dir: string): Promise<FolderEntry[]>;
  /** Contenu d'un fichier texte, `null` s'il n'existe pas. */
  readText(path: string): Promise<string | null>;
  /** Écrit un fichier texte, en créant les dossiers qui manquent. */
  writeText(path: string, text: string): Promise<void>;
  /** Contenu d'un fichier binaire, `null` s'il n'existe pas ; lève s'il existe mais ne se lit pas. */
  readBytes(path: string): Promise<Uint8Array | null>;
  /** Taille et date d'un fichier, sans le lire ; `null` s'il n'existe pas. */
  stat(path: string): Promise<FileStat | null>;
  /** Écrit un fichier binaire, en créant les dossiers qui manquent. */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** Efface un fichier ; sans effet s'il n'existe pas. */
  remove(path: string): Promise<void>;
  /**
   * Efface un sous-dossier vide ; sans effet s'il n'existe pas, lève s'il contient encore quelque chose. Seuls le
   * dossier du disque du programme Windows et celui du téléphone le savent (leur corbeille) : ailleurs, absent.
   */
  removeDir?(path: string): Promise<void>;
}

export type MemoryAccess =
  /** `notice` : ce qui a changé à l'ouverture et qu'il faut dire (dossier retenu écarté). */
  | { state: 'ready'; folder: MemoryFolder; notice?: string }
  /**
   * Un dossier a été choisi, mais le navigateur demande de redonner l'autorisation. `reason` : ce qui ne va pas quand ce
   * n'est pas elle (le dossier `Tracker` a disparu du dossier choisi : il n'est jamais recréé vide à sa place).
   */
  | { state: 'needs-permission'; label: string; reason?: string }
  /** Aucun dossier accessible : les sessions enregistrées attendent (`pendingFolder`). */
  | { state: 'unavailable'; reason: string };

const splitPath = (path: string): string[] => path.split('/').filter((part) => part !== '');

const isNotFound = (err: unknown): boolean =>
  err instanceof DOMException && (err.name === 'NotFoundError' || err.name === 'TypeMismatchError');

/** Phrase d'une écriture refusée pendant une remise à zéro. */
export const RESET_WRITE_REFUSAL = "Remise à zéro en cours : rien ne s'écrit.";

/**
 * Pendant une remise à zéro (`suspendWrites`, lot 252), aucune écriture n'entre dans un dossier, mémoire ou sessions
 * en attente : ce qui tourne encore dans la page réécrirait derrière l'effacement. Les retraits restent permis.
 */
const refuseWhileSuspended = (): void => {
  if (writesSuspended()) throw new Error(RESET_WRITE_REFUSAL);
};

// --- Navigateur : poignées de dossier ---

/** Fichiers dont la taille et la date sont lues ensemble au listage d'un dossier : 1 500 fiches ne font pas 1 500 allers-retours. */
const LIST_STAT_BATCH = 32;

const createHandleFolder = (root: FileSystemDirectoryHandle, kind: MemoryKind, label: string): MemoryFolder => {
  const dirAt = async (parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> => {
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  };

  const fileAt = async (path: string): Promise<File | null> => {
    const parts = splitPath(path);
    const name = parts.pop();
    if (!name) return null;
    try {
      const dir = await dirAt(parts, false);
      return await (await dir.getFileHandle(name)).getFile();
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  };

  const write = async (path: string, data: string | Uint8Array): Promise<void> => {
    refuseWhileSuspended();
    const parts = splitPath(path);
    const name = parts.pop();
    if (!name) throw new Error(`Chemin invalide : ${path}`);
    const dir = await dirAt(parts, true);
    const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
    if (typeof data === 'string') {
      await writable.write(data);
    } else {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      await writable.write(copy);
    }
    await writable.close();
  };

  return {
    kind,
    label,
    list: async (path) => {
      let dir: FileSystemDirectoryHandle;
      try {
        dir = await dirAt(splitPath(path), false);
      } catch (err) {
        if (isNotFound(err)) return [];
        throw err;
      }
      // Les poignées d'abord, puis taille et date par lots lus ensemble, dans l'ordre du dossier.
      const handles: [string, FileSystemDirectoryHandle | FileSystemFileHandle][] = [];
      for await (const pair of dir.entries()) handles.push(pair);
      const entries: FolderEntry[] = [];
      for (let from = 0; from < handles.length; from += LIST_STAT_BATCH) {
        entries.push(...await Promise.all(handles.slice(from, from + LIST_STAT_BATCH).map(async ([name, handle]): Promise<FolderEntry> => {
          if (handle.kind === 'directory') return { name, kind: 'directory', size: 0, mtimeMs: 0 };
          const file = await handle.getFile();
          return { name, kind: 'file', size: file.size, mtimeMs: file.lastModified };
        })));
      }
      return entries;
    },
    readText: async (path) => {
      const file = await fileAt(path);
      return file ? file.text() : null;
    },
    writeText: (path, text) => write(path, text),
    readBytes: async (path) => {
      const file = await fileAt(path);
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    },
    stat: async (path) => {
      const file = await fileAt(path);
      return file ? { size: file.size, mtimeMs: file.lastModified } : null;
    },
    writeBytes: (path, bytes) => write(path, bytes),
    remove: async (path) => {
      const parts = splitPath(path);
      const name = parts.pop();
      if (!name) return;
      try {
        await (await dirAt(parts, false)).removeEntry(name);
      } catch (err) {
        if (!isNotFound(err)) throw err;
      }
    },
  };
};

/** Nom du dossier mémoire, dans la mémoire privée du navigateur comme sur le téléphone. */
export const MEMORY_FOLDER_NAME = 'Tracker';

/** Réponse du navigateur à la demande de garder sa mémoire (`persist()`) ; `null` tant qu'elle n'a pas été faite. */
let persistRequest: Promise<boolean> | null = null;

/**
 * Le navigateur garantit-il de ne pas vider sa mémoire quand le disque se remplit ? Faux s'il a refusé
 * (Firefox sur PC, hors dossier choisi) ou n'a pas la fonction ; vrai tant que la demande n'a pas été faite.
 */
export const browserMemoryIsGuaranteed = (): Promise<boolean> => persistRequest ?? Promise.resolve(true);

/**
 * La mémoire du navigateur, sans la créer ni la mettre en service ; `null` si elle n'existe pas. Pour la remise à
 * zéro quand un dossier du PC est désigné, ou dans le programme Windows : elle garde les sessions d'avant le choix
 * du dossier.
 */
export const browserMemoryCopy = async (): Promise<MemoryFolder | null> => {
  if (isNativeApp() || typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return createHandleFolder(await root.getDirectoryHandle(MEMORY_FOLDER_NAME), 'browser', 'mémoire de ce navigateur');
  } catch {
    return null;
  }
};

const openBrowserMemory = async (): Promise<MemoryFolder> => {
  // Demande au navigateur de ne pas vider cette mémoire quand le disque se remplit ; sa réponse est gardée pour Réglages.
  persistRequest = (navigator.storage.persist?.() ?? Promise.resolve(false)).catch(() => false);
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(MEMORY_FOLDER_NAME, { create: true });
  return createHandleFolder(dir, 'browser', 'mémoire de ce navigateur');
};

// Poignée du dossier choisi, gardée dans IndexedDB : on ne peut la mettre ni
// dans `localStorage` ni en JSON. À côté, le sous-dossier de ce dossier qui tient la mémoire (lot 365).
const HANDLE_DB = 'tracker-memoire';
const HANDLE_STORE = 'poignees';
const HANDLE_KEY = 'dossier';
const BASE_KEY = 'sous-dossier';

const withHandleStore = <T,>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open(HANDLE_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(HANDLE_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = run(db.transaction(HANDLE_STORE, mode).objectStore(HANDLE_STORE));
      request.onsuccess = () => {
        resolve(request.result);
        db.close();
      };
      request.onerror = () => {
        reject(request.error);
        db.close();
      };
    };
  });

/** Dossier choisi dans le navigateur, gardé d'un lancement à l'autre. */
interface SavedChoice {
  /** Le dossier désigné, dont le navigateur garde l'autorisation. */
  handle: FileSystemDirectoryHandle;
  /**
   * Sous-dossier qui tient la mémoire, `''` pour le dossier désigné lui-même ; `null` pour un choix d'avant le lot 365,
   * qui ne le disait pas : il se rouvre exactement comme alors (`resolveMemoryRoot`).
   */
  base: string | null;
}

/** Les deux lectures ensemble ou rien : un sous-dossier oublié ferait prendre le dossier désigné pour la mémoire. */
const readSavedChoice = async (): Promise<SavedChoice | null> => {
  try {
    const handle = await withHandleStore<unknown>('readonly', (store) => store.get(HANDLE_KEY));
    if (!(handle instanceof FileSystemDirectoryHandle)) return null;
    const base = await withHandleStore<unknown>('readonly', (store) => store.get(BASE_KEY));
    return { handle, base: typeof base === 'string' ? base : null };
  } catch {
    return null;
  }
};

/** Range le dossier désigné et son sous-dossier dans la même transaction : jamais l'un sans l'autre. */
const saveChoice = (handle: FileSystemDirectoryHandle, base: string): Promise<IDBValidKey> =>
  withHandleStore('readwrite', (store) => {
    store.put(base, BASE_KEY);
    return store.put(handle, HANDLE_KEY);
  });

const READ_WRITE: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };

/**
 * Faut-il descendre dans `Tracker` ? Si l'utilisateur a désigné le dossier
 * parent (`Documents`) au lieu du dossier `Tracker` lui-même, oui : c'est
 * l'erreur la plus probable, et elle éparpillerait sinon des fichiers dans
 * `Documents`. `names` : le contenu du dossier désigné.
 *
 * Sert à relire un dossier : import, et réouverture d'un choix du navigateur d'avant le lot 365, qu'une autre règle
 * déplacerait. Au choix d'un dossier, c'est `memoryBaseFor`, qui fait aussi naître `Tracker`.
 */
export const shouldDescendIntoMemory = (pickedName: string, names: ReadonlySet<string>): boolean =>
  pickedName.split('/').pop() !== MEMORY_FOLDER_NAME &&
  !names.has(MARKER_FILE) &&
  !names.has(SESSIONS_DIR) &&
  names.has(MEMORY_FOLDER_NAME);

/**
 * Où ranger la mémoire dans un dossier qu'on vient de désigner (lot 365) : `''` pour ce dossier lui-même, qui s'appelle
 * `Tracker` ou est déjà une mémoire (`tracker.json`, `sessions`) ; sinon son sous-dossier `Tracker`, sous le nom qu'il
 * porte sur le disque, ou à créer. Casse ignorée, comme sur le disque de Windows et le stockage d'Android.
 */
export const memoryBaseFor = (pickedName: string, names: ReadonlySet<string>): string => {
  const isTracker = (name: string) => name.toLowerCase() === MEMORY_FOLDER_NAME.toLowerCase();
  if (isTracker(pickedName.split('/').pop() ?? '')) return '';
  const inside = [...names];
  if (inside.some((name) => [MARKER_FILE, SESSIONS_DIR].includes(name.toLowerCase()))) return '';
  return names.has(MEMORY_FOLDER_NAME) ? MEMORY_FOLDER_NAME : inside.find(isTracker) ?? MEMORY_FOLDER_NAME;
};

/** Où la mémoire a été mise : dans le dossier désigné (`asIs`), dans son `Tracker` déjà là (`inside`), ou né à l'instant (`created`). */
export type FolderPlacement = 'asIs' | 'inside' | 'created';

/** Le dossier qui devient la mémoire, et comment. */
export interface ChosenFolder {
  folder: MemoryFolder;
  placed: FolderPlacement;
}

/**
 * Le dossier désigné est-il un sous-dossier d'une mémoire (`MEMORY_SUBFOLDERS` : `sessions`, `itineraires`,
 * `journaux`, `reglages`, `corbeille`, `synchro`, `montre`) plutôt que la mémoire ? Le prendre pour la mémoire y créerait une
 * mémoire neuve, un niveau trop bas : les sessions copiées dans `sessions/` n'apparaîtraient plus. Un dossier qui
 * porte le marqueur (`tracker.json`) est une mémoire, quel que soit son nom.
 */
export const isMemorySubfolder = (pickedName: string, names: ReadonlySet<string>): boolean =>
  MEMORY_SUBFOLDERS.includes((pickedName.split('/').pop() ?? '').toLowerCase()) && !names.has(MARKER_FILE);

/** Dossier désigné refusé ; le message dit quoi choisir à la place. */
export class FolderRefusedError extends Error {
  /** Dossier où l'écriture marche, que `chooseMemoryFolder('advised')` fait adopter (programme Windows) ; `null` sans conseil. */
  readonly advised: string | null;
  /** Le refus d'un dossier où l'on ne peut pas écrire, que la fenêtre du premier lancement dit à sa façon ; `null` sinon. */
  readonly refusal: FolderRefusal | null;
  constructor(message: string, advised: string | null = null, refusal: FolderRefusal | null = null) {
    super(message);
    this.advised = advised;
    this.refusal = refusal;
  }
}

/** Refus d'un dossier où Tracker ne peut pas écrire, avec sa phrase (`folderRefusal.ts`). */
const cannotWrite = (refusal: FolderRefusal): FolderRefusedError =>
  new FolderRefusedError(folderRefusalText(refusal), refusal.advised ?? null, refusal);

/** Raison d'une écriture refusée par Android ou par le navigateur, d'après le code de l'erreur. */
const refusalReasonOf = (err: unknown): FolderRefusalReason => {
  switch (fileErrorCode(err)) {
    case 'NO_SPACE':
      return 'plein';
    case 'NOT_FOUND':
      return 'introuvable';
    default:
      return 'acces';
  }
};

const subfolderRefusal = (pickedName: string): FolderRefusedError =>
  new FolderRefusedError(
    `« ${pickedName.split('/').pop()} » est un dossier de la mémoire Tracker, pas la mémoire elle-même : choisissez le dossier Tracker qui le contient.`
  );

/** Noms du contenu d'un dossier choisi. */
const entryNames = async (handle: FileSystemDirectoryHandle): Promise<Set<string>> => {
  const names = new Set<string>();
  for await (const name of handle.keys()) names.add(name);
  return names;
};

/**
 * Un dossier retenu avant le refus des sous-dossiers (`isMemorySubfolder`)
 * peut en être un : il est oublié, plutôt que d'y recréer une mémoire vide à
 * chaque ouverture. Rend le refus à montrer, `null` si le dossier convient.
 */
const dropSubfolderHandle = async (handle: FileSystemDirectoryHandle): Promise<FolderRefusedError | null> => {
  if (!isMemorySubfolder(handle.name, await entryNames(handle))) return null;
  await forgetChosenFolder();
  return subfolderRefusal(handle.name);
};

/** Le dossier mémoire dans un dossier désigné avant le lot 365 (`shouldDescendIntoMemory`), sans jamais rien créer. */
const resolveMemoryRoot = async (picked: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle> => {
  const names = new Set<string>();
  for await (const name of picked.keys()) names.add(name);
  if (!shouldDescendIntoMemory(picked.name, names)) return picked;
  try {
    return await picked.getDirectoryHandle(MEMORY_FOLDER_NAME);
  } catch {
    return picked;
  }
};

/** Libellé d'un dossier choisi : il identifie aussi la mémoire (`folderId`), et ne doit pas changer. */
const pickedLabel = (handle: FileSystemDirectoryHandle, root: FileSystemDirectoryHandle): string =>
  root === handle ? `dossier « ${handle.name} »` : `dossier « ${handle.name}/${root.name} »`;

const pickedFolder = (handle: FileSystemDirectoryHandle, root: FileSystemDirectoryHandle): MemoryFolder =>
  createHandleFolder(root, 'picked', pickedLabel(handle, root));

/**
 * Rouvre le dossier choisi ; `null` si son sous-dossier a disparu : le recréer, ou prendre le dossier désigné à sa place,
 * ferait naître une mémoire vide, que la synchronisation pourrait lire comme des suppressions.
 */
const reopenChoice = async ({ handle, base }: SavedChoice): Promise<MemoryFolder | null> => {
  if (base === null) return pickedFolder(handle, await resolveMemoryRoot(handle));
  if (base === '') return pickedFolder(handle, handle);
  try {
    return pickedFolder(handle, await handle.getDirectoryHandle(base));
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
};

/** Prend pour mémoire le dossier que l'utilisateur vient de désigner dans le navigateur, son `Tracker` créé au besoin. */
const adoptHandle = async (handle: FileSystemDirectoryHandle): Promise<ChosenFolder> => {
  const names = await entryNames(handle);
  if (isMemorySubfolder(handle.name, names)) throw subfolderRefusal(handle.name);
  const base = memoryBaseFor(handle.name, names);
  const created = base !== '' && !names.has(base);
  let root = handle;
  if (base !== '') {
    try {
      root = await handle.getDirectoryHandle(base, { create: true });
    } catch (err) {
      const taken = err instanceof DOMException && err.name === 'TypeMismatchError';
      throw cannotWrite({ reason: taken ? 'nomPris' : refusalReasonOf(err), folder: `${handle.name}/${base}`, system: 'le navigateur' });
    }
  }
  try {
    await saveChoice(handle, base);
  } catch (err) {
    // Rien n'est retenu : le dossier né pour rien est retiré (refusé par le navigateur s'il n'est plus vide).
    if (created) await handle.removeEntry(base).catch(() => undefined);
    throw err;
  }
  return { folder: pickedFolder(handle, root), placed: created ? 'created' : base === '' ? 'asIs' : 'inside' };
};

// --- Téléphone : dossier choisi par le sélecteur d'Android ---

interface NativeEntry {
  name: string;
  kind: 'file' | 'directory';
  size: number;
  mtimeMs: number;
}

/** Plugin maison, `android/app/src/main/java/io/github/segneur/tracker/MemoryFolderPlugin.java`. */
interface MemoryFolderPlugin {
  /** `persist: false` : accès le temps de la lecture, pas gardé par Android. */
  pickFolder(options?: { persist?: boolean }): Promise<{ uri: string | null; name?: string }>;
  hasAccess(options: { uri: string }): Promise<{ granted: boolean }>;
  list(options: { uri: string; path: string }): Promise<{ entries: NativeEntry[] }>;
  readText(options: { uri: string; path: string }): Promise<{ text: string | null }>;
  writeText(options: { uri: string; path: string; text: string }): Promise<void>;
  readBase64(options: { uri: string; path: string }): Promise<{ data: string | null }>;
  /** `size` et `mtimeMs` seulement si `exists`. */
  stat(options: { uri: string; path: string }): Promise<{ exists: boolean; size?: number; mtimeMs?: number }>;
  writeBase64(options: { uri: string; path: string; data: string }): Promise<void>;
  remove(options: { uri: string; path: string }): Promise<void>;
}

const nativeFolder = registerPlugin<MemoryFolderPlugin>('MemoryFolder');

/** Dossier choisi sur le téléphone, gardé d'un lancement à l'autre. */
const DEVICE_FOLDER_KEY = STORAGE_KEYS.memoryFolder;

interface DeviceFolderChoice {
  /** Adresse du dossier désigné, telle qu'Android la rend. */
  uri: string;
  /** Sous-dossier `Tracker` si l'on a désigné son parent, sinon `''`. */
  base: string;
  label: string;
}

/** Phrase montrée quand le dossier désigné n'existe plus (déplacé, renommé ou effacé). */
export const MISSING_FOLDER_MESSAGE = 'Le dossier mémoire est introuvable. Désignez-le de nouveau dans Réglages › Mémoire.';

/** Le même constat à l'ouverture, dit par la carte de la mémoire, sur toute page : le bouton pour le désigner est à côté. */
export const MISSING_MEMORY_REASON = 'Le dossier mémoire est introuvable : déplacé, renommé ou effacé. Désignez-le de nouveau.';

/**
 * Erreur du sélecteur d'Android rendue en clair : un dossier désigné qui
 * n'existe plus donne « … Missing file for primary:Documents/Tracker at
 * /storage/… » (lot 143, idée 122), remplacé par `MISSING_FOLDER_MESSAGE` ;
 * le détail technique ne va qu'en console. Un code explicite du greffon prime
 * sur le texte (un accès refusé arrive souvent enveloppé dans une
 * `FileNotFoundException`, « EACCES ») : l'erreur est alors rendue avec la
 * phrase du traducteur (`plainError`, lot 158), le code conservé, sans le
 * détail d'Android. Une phrase française sans code est rendue telle quelle.
 */
export const readableFolderError = (err: unknown): unknown => {
  const code = fileErrorCode(err);
  const detail = errorMessage(err, '');
  if (code === 'NOT_FOUND' || (code === 'UNKNOWN' && /missing file for|filenotfoundexception/i.test(detail))) {
    console.warn(`Dossier mémoire introuvable : ${detail}`);
    return Object.assign(new Error(MISSING_FOLDER_MESSAGE), { code: 'NOT_FOUND' });
  }
  const plain = plainError(err, 'Le dossier mémoire ne répond pas.');
  return plain === detail ? err : Object.assign(new Error(plain), { code });
};

export { fileErrorCode, type FileErrorCode } from './errorText';

/** Appel du plugin dont l'échec est rendu en clair (`readableFolderError`). */
const inPlainWords = async <T,>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (err) {
    throw readableFolderError(err);
  }
};

const createDeviceFolder = ({ uri, base, label }: DeviceFolderChoice): MemoryFolder => {
  const full = (path: string) => [...splitPath(base), ...splitPath(path)].join('/');
  return {
    kind: 'device',
    label,
    list: async (path) => (await inPlainWords(nativeFolder.list({ uri, path: full(path) }))).entries,
    readText: async (path) => (await inPlainWords(nativeFolder.readText({ uri, path: full(path) }))).text,
    writeText: async (path, text) => {
      refuseWhileSuspended();
      await inPlainWords(nativeFolder.writeText({ uri, path: full(path), text }));
    },
    readBytes: async (path) => {
      const { data } = await inPlainWords(nativeFolder.readBase64({ uri, path: full(path) }));
      return data === null ? null : base64ToBytes(data);
    },
    stat: async (path) => {
      const found = await inPlainWords(nativeFolder.stat({ uri, path: full(path) }));
      return found.exists ? { size: found.size ?? 0, mtimeMs: found.mtimeMs ?? 0 } : null;
    },
    writeBytes: async (path, bytes) => {
      refuseWhileSuspended();
      await inPlainWords(nativeFolder.writeBase64({ uri, path: full(path), data: bytesToBase64(bytes) }));
    },
    remove: async (path) => {
      await inPlainWords(nativeFolder.remove({ uri, path: full(path) }));
    },
    // Le greffon efface un dossier avec tout ce qu'il tient : il n'est appelé que sur un dossier relu vide.
    removeDir: async (path) => {
      const { entries } = await inPlainWords(nativeFolder.list({ uri, path: full(path) }));
      if (entries.length > 0) throw new Error(`Le dossier « ${path} » n'est pas vide : il n'est pas effacé.`);
      // Absent : le greffon ne fait rien.
      await inPlainWords(nativeFolder.remove({ uri, path: full(path) }));
    },
  };
};

/**
 * Fichier de l'essai d'écriture sur le téléphone. Son suffixe est celui d'un fichier neuf : laissé par une coupure, la
 * lecture suivante du dossier l'efface.
 */
const TRIAL_FILE = `essai-ecriture${NEW_SUFFIX}`;

/** Le dossier resté en service sur le téléphone, en clair, `null` s'il n'y en a pas d'accessible ou s'il a disparu. */
const keptDeviceFolder = async (): Promise<string | null> => {
  const choice = readDeviceChoice();
  if (!choice) return null;
  const { granted } = await nativeFolder.hasAccess({ uri: choice.uri }).catch(() => ({ granted: false }));
  return granted && !(await deviceMemoryGone(choice)) ? `le ${choice.label}` : null;
};

/**
 * Fait désigner le dossier mémoire du téléphone. `Tracker` y est créé s'il manque, et l'écriture essayée, avant que le
 * choix ne soit retenu : un refus laisse en place celui d'avant. L'autorisation d'Android porte sur le dossier désigné :
 * on garde son adresse, et le sous-dossier à côté (`base`).
 */
const pickDeviceFolder = async (): Promise<ChosenFolder | null> => {
  const { uri, name } = await nativeFolder.pickFolder();
  if (!uri) return null;
  const pickedName = name ?? 'dossier choisi';
  const { entries } = await nativeFolder.list({ uri, path: '' });
  const names = new Set(entries.map((e) => e.name));
  if (isMemorySubfolder(pickedName, names)) throw subfolderRefusal(pickedName);
  const base = memoryBaseFor(pickedName, names);
  const place = base === '' ? pickedName : `${pickedName}/${base}`;
  // Avant l'essai, qui peut faire naître un `Tracker` vide à la place de celui qui a disparu.
  const kept = await keptDeviceFolder();
  const refuse = (reason: FolderRefusalReason) => cannotWrite({ reason, folder: place, system: 'Android', kept });
  const found = base === '' ? undefined : entries.find((e) => e.name === base);
  if (found?.kind === 'file') throw refuse('nomPris');
  const created = base !== '' && !found;
  const choice: DeviceFolderChoice = { uri, base, label: `dossier « ${place} »` };
  const folder = createDeviceFolder(choice);
  try {
    await folder.writeText(TRIAL_FILE, 'Tracker');
    await folder.remove(TRIAL_FILE);
  } catch (err) {
    await folder.remove(TRIAL_FILE).catch(() => undefined);
    // `Tracker` vient de naître de cet essai : il est retiré, seulement s'il est relu vide (`removeDir`).
    if (created) await folder.removeDir!('').catch(() => undefined);
    throw refuse(refusalReasonOf(err));
  }
  jsonStore.write(DEVICE_FOLDER_KEY, choice);
  return { folder, placed: created ? 'created' : base === '' ? 'asIs' : 'inside' };
};

const readDeviceChoice = (): DeviceFolderChoice | null => {
  const choice = jsonStore.read<DeviceFolderChoice>(DEVICE_FOLDER_KEY);
  return choice && typeof choice.uri === 'string' && typeof choice.label === 'string'
    ? { uri: choice.uri, base: typeof choice.base === 'string' ? choice.base : '', label: choice.label }
    : null;
};

/**
 * Le dossier désigné sur le téléphone, adresse et sous-dossier (`base`, vide quand c'est le dossier mémoire lui-même),
 * tel que la liaison sans fil avec l'ordinateur le lit ; `null` hors du téléphone ou sans dossier désigné.
 */
export const deviceFolderLocation = (): { uri: string; base: string } | null => {
  if (!isNativeApp()) return null;
  const choice = readDeviceChoice();
  return choice === null ? null : { uri: choice.uri, base: choice.base };
};

/**
 * Vrai si le sous-dossier de la mémoire (`base`) a disparu du dossier désigné, dont l'autorisation tient toujours : la
 * première écriture le recréerait vide, et la synchronisation pourrait lire ce vide comme des suppressions. Seulement
 * sur une preuve : pas de marqueur, et le dossier désigné, relu, ne le contient plus. Une lecture en échec ne prouve
 * rien, la mémoire s'ouvre comme avant et dira elle-même ce qui ne va pas.
 */
const deviceMemoryGone = async ({ uri, base }: DeviceFolderChoice): Promise<boolean> => {
  if (base === '') return false;
  try {
    if ((await nativeFolder.stat({ uri, path: `${base}/${MARKER_FILE}` })).exists) return false;
    const { entries } = await nativeFolder.list({ uri, path: '' });
    return !entries.some((e) => e.kind === 'directory' && e.name.toLowerCase() === base.toLowerCase());
  } catch {
    return false;
  }
};

const openDeviceFolder = async (): Promise<MemoryAccess> => {
  const choice = readDeviceChoice();
  if (!choice) return { state: 'unavailable', reason: 'Aucun dossier mémoire choisi.' };
  const { granted } = await inPlainWords(nativeFolder.hasAccess({ uri: choice.uri }));
  if (!granted) return { state: 'needs-permission', label: choice.label };
  if (await deviceMemoryGone(choice)) return { state: 'needs-permission', label: choice.label, reason: MISSING_MEMORY_REASON };
  return { state: 'ready', folder: createDeviceFolder(choice) };
};

// --- Téléphone : sessions d'un autre dossier, à ajouter à la mémoire ---

type NamedEntry = Pick<FolderEntry, 'name' | 'kind'>;

/**
 * Fichiers à reprendre d'un dossier Tracker copié, ou d'un dossier de fichiers de montre :
 * GPX, FIT, fiches et capteurs, à sa racine et dans `sessions/`. `root` et `sessions` : contenu de ces deux
 * dossiers.
 */
export const folderImportPaths = (root: readonly NamedEntry[], sessions: readonly NamedEntry[]): string[] => {
  const wanted = (e: NamedEntry) => e.kind === 'file' && /\.(gpx|fit|json|imu)$/i.test(e.name);
  return [
    ...root.filter(wanted).map((e) => e.name),
    ...sessions.filter(wanted).map((e) => `${SESSIONS_DIR}/${e.name}`),
  ];
};

/**
 * Fichier à importer, lu seulement quand on en a besoin : un dossier entier
 * n'est jamais chargé en mémoire d'un coup (E-B1, 27/10).
 */
export interface ImportEntry {
  /** Nom du fichier, sans son dossier. */
  name: string;
  /** Clé qui rapproche un GPX de sa fiche et de ses capteurs : chemin sans extension, en minuscules. */
  key: string;
  /** Taille du fichier en octets, quand on la connaît sans le lire (lot 239). */
  size?: number;
  readText(): Promise<string | null>;
  readBytes(): Promise<Uint8Array | null>;
}

/**
 * Sur le téléphone, fait désigner un dossier (par exemple un dossier Tracker
 * copié depuis le PC) et en rend les GPX, les FIT, les fiches et les capteurs, à lire
 * un par un au moment de les ranger. `null` si l'utilisateur renonce.
 * L'accès au dossier n'est pas gardé : il n'est lu qu'une fois.
 */
export const pickFolderToImport = async (): Promise<ImportEntry[] | null> => {
  if (!isNativeApp()) return null;
  const { uri, name } = await nativeFolder.pickFolder({ persist: false });
  if (!uri) return null;
  const root = (await nativeFolder.list({ uri, path: '' })).entries;
  const base = shouldDescendIntoMemory(name ?? '', new Set(root.map((e) => e.name))) ? MEMORY_FOLDER_NAME : '';
  const full = (path: string) => [...splitPath(base), ...splitPath(path)].join('/');
  const list = async (path: string) => (await nativeFolder.list({ uri, path: full(path) })).entries;
  const [top, sessions] = [base ? await list('') : root, await list(SESSIONS_DIR)];
  const sizes = new Map([...top.map((e) => [e.name, e.size] as const), ...sessions.map((e) => [`${SESSIONS_DIR}/${e.name}`, e.size] as const)]);
  return folderImportPaths(top, sessions).map((path) => {
    const fileName = path.split('/').pop()!;
    return {
      name: fileName,
      key: fileName.replace(/\.(gpx|fit|json|imu)$/i, '').toLowerCase(),
      size: sizes.get(path),
      readText: async () => (await nativeFolder.readText({ uri, path: full(path) })).text,
      readBytes: async () => {
        const { data } = await nativeFolder.readBase64({ uri, path: full(path) });
        return data === null ? null : base64ToBytes(data);
      },
    };
  });
};

// --- Ordinateur : dossier du disque, tenu par le programme Windows ---

/** Ce que l'écran dit du dossier mémoire du programme Windows (`desktopMemoryPlace`). */
export type DesktopMemoryPlace =
  /** Aucun dossier retenu : le dossier proposé, `null` si le programme n'a pas pu en donner un. */
  | { state: 'none'; proposal: DesktopProposal | null }
  | { state: 'ready'; path: string; oneDrive: boolean }
  /** Le dossier retenu n'existe plus (déplacé, renommé, disque débranché) : il n'est pas recréé. */
  | { state: 'missing'; path: string }
  /**
   * Le dossier retenu ne se lit pas ; `path` vaut `null` quand c'est le réglage du programme qui ne se lit pas.
   * `detail` : la phrase à montrer (`bridgeErrorText`).
   */
  | { state: 'unreadable'; path: string | null; detail: string };

let desktopPlace: DesktopMemoryPlace | null = null;

/** État du dossier mémoire du programme Windows, posé à l'ouverture et au choix ; `null` ailleurs ou avant l'ouverture. */
export const desktopMemoryPlace = (): DesktopMemoryPlace | null => (isDesktopApp() ? desktopPlace : null);

/**
 * Comment désigner le dossier dans le programme Windows : la fenêtre de Windows, ouverte sur le dossier retenu
 * (`window`) ou sur Documents (`documents`), le dossier proposé tel quel (`proposed`, « Utiliser ce dossier »), celui
 * que le dernier refus a conseillé (`advised`, même bouton), ou celui que `inspectDesktopFolder` vient de lire
 * (`candidate`, même bouton encore, dans la fenêtre du premier lancement).
 */
export type DesktopChoiceStart = 'window' | 'documents' | 'proposed' | 'advised' | 'candidate';

/** Dernier nom d'un chemin de Windows ; le chemin entier pour la racine d'un disque. */
const lastName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').pop() ?? path;

const diskFolder = (path: string): MemoryFolder => createDiskFolder('memoire', { label: path, beforeWrite: refuseWhileSuspended });

/** Ouvre le dossier retenu par le programme ; sans dossier retenu, demande le dossier proposé, sans rien créer. */
const openDesktopMemory = async (): Promise<MemoryAccess> => {
  let opening: DesktopOpening;
  try {
    opening = await callDiskMemory((m) => m.ouvrir());
  } catch (err) {
    // Rien de sûr sur le dossier retenu : rien n'est proposé à neuf, qui ferait oublier le vrai.
    desktopPlace = { state: 'unreadable', path: null, detail: plainError(err) };
    return { state: 'needs-permission', label: '' };
  }
  switch (opening.etat) {
    case 'aucun':
      desktopPlace = { state: 'none', proposal: await callDiskMemory((m) => m.proposer()).catch(() => null) };
      return { state: 'unavailable', reason: 'Aucun dossier mémoire choisi.' };
    case 'pret':
      desktopPlace = { state: 'ready', path: opening.chemin, oneDrive: opening.oneDrive };
      return { state: 'ready', folder: diskFolder(opening.chemin) };
    case 'introuvable':
      desktopPlace = { state: 'missing', path: opening.chemin };
      return { state: 'needs-permission', label: opening.chemin };
    default:
      desktopPlace = { state: 'unreadable', path: opening.chemin, detail: bridgeErrorText(opening.code, opening.detail) };
      return { state: 'needs-permission', label: opening.chemin ?? '' };
  }
};

/** Dossier désigné dans le programme Windows, lu mais pas adopté : son chemin, et le sous-dossier qui tiendrait la mémoire. */
interface DesignatedFolder {
  path: string;
  /** `''` pour le dossier désigné lui-même (`memoryBaseFor`). */
  base: string;
}

/** Le dernier dossier désigné, que le programme garde comme candidat jusqu'à son adoption (`DesktopChoiceStart`, `candidate`). */
let designated: DesignatedFolder | null = null;

/**
 * Le dossier proposé, ou celui choisi dans la fenêtre de Windows, lu sans rien y écrire : sous-dossier d'une mémoire
 * refusé, `Tracker` retenu si un autre dossier a été désigné (`memoryBaseFor`). `null` si l'utilisateur renonce : le
 * dossier désigné avant le reste, comme le candidat du programme.
 */
const designateDesktopFolder = async (start: 'window' | 'documents' | 'proposed'): Promise<DesignatedFolder | null> => {
  let path: string;
  let names: Set<string>;
  if (start === 'proposed') {
    path = (await callDiskMemory((m) => m.proposer())).chemin;
    names = new Set((await createDiskFolder('candidat', { label: path }).list('')).map((e) => e.name));
  } else {
    const choice = await callDiskMemory((m) => m.choisir({ titre: 'Dossier mémoire de Tracker', documents: start === 'documents' }));
    if (!choice) return null;
    path = choice.chemin;
    names = new Set(choice.noms);
  }
  designated = null;
  const pickedName = lastName(path);
  if (isMemorySubfolder(pickedName, names)) throw subfolderRefusal(pickedName);
  designated = { path, base: memoryBaseFor(pickedName, names) };
  return designated;
};

/** Un dossier désigné et lu, pas encore adopté : ce que la fenêtre du premier lancement en dit (lot 367). */
export interface DesktopCandidate {
  /** Le dossier désigné. */
  path: string;
  /** Vrai si la mémoire serait son sous-dossier `Tracker`, là ou à créer. */
  inside: boolean;
  /** Le dossier de la mémoire : `path`, ou son `Tracker`. */
  memory: string;
  /** Contenu de son `sessions/`, vide s'il n'y en a pas ; aucun fichier n'est ouvert. */
  sessions: FolderEntry[];
}

/**
 * Lit le dossier proposé (`proposed`) ou celui choisi dans la fenêtre de Windows (`documents`) sans l'adopter ni rien y
 * écrire ; `chooseMemoryFolder('candidate')` l'adopte ensuite. `null` si l'utilisateur renonce. Lève pour un
 * sous-dossier d'une mémoire (`FolderRefusedError`), ou un dossier qui ne se lit pas. Programme Windows seulement.
 */
export const inspectDesktopFolder = async (start: 'proposed' | 'documents'): Promise<DesktopCandidate | null> => {
  const found = await designateDesktopFolder(start);
  if (!found) return null;
  const { path, base } = found;
  return {
    path, inside: base !== '',
    memory: base === '' ? path : `${path.replace(/[\\/]$/, '')}\\${base}`,
    sessions: await createDiskFolder('candidat', { label: path, base }).list(SESSIONS_DIR),
  };
};

/**
 * Désigne le dossier mémoire du programme Windows. Le dossier proposé ou choisi est d'abord lu sans rien y écrire
 * (`designateDesktopFolder`) ; seulement ensuite le programme le crée s'il manque, y essaie l'écriture, le retient, et
 * il devient la mémoire. Un refus laisse retenu le dossier d'avant. `null` si l'utilisateur renonce.
 */
const chooseDesktopFolder = async (start: DesktopChoiceStart): Promise<ChosenFolder | null> => {
  let inside = false;
  // Le dossier conseillé n'est connu que du programme, qui l'a essayé : il n'y a rien à relire.
  if (start !== 'advised') {
    const found = start === 'candidate' ? designated : await designateDesktopFolder(start);
    if (!found && start === 'candidate') throw Object.assign(new Error('Aucun dossier désigné.'), { code: 'UNKNOWN' });
    if (!found) return null;
    inside = found.base !== '';
  }
  const adopted = await callDiskMemory((m) => m.adopter(start === 'advised' ? { conseil: true } : { descendre: inside }));
  if (adopted.issue === 'refuse') {
    throw cannotWrite({ reason: adopted.raison, folder: adopted.chemin, advised: adopted.conseil, kept: adopted.garde });
  }
  desktopPlace = { state: 'ready', path: adopted.chemin, oneDrive: adopted.oneDrive };
  return { folder: diskFolder(adopted.chemin), placed: adopted.cree ? 'created' : inside ? 'inside' : 'asIs' };
};

/** Rouvre le dossier retenu par le programme Windows (« Réessayer ») ; lève s'il ne s'ouvre toujours pas. */
const reopenDesktopMemory = async (): Promise<MemoryFolder> => {
  const access = await openDesktopMemory();
  if (access.state === 'ready') return access.folder;
  const place = desktopPlace;
  throw place?.state === 'unreadable'
    ? Object.assign(new Error(place.detail), { code: 'UNKNOWN' })
    : Object.assign(new Error(plainError({ code: 'NOT_FOUND' })), { code: 'NOT_FOUND' });
};

// --- Choix du dossier, navigateur et téléphone ---

/** Vrai si l'on peut choisir un vrai dossier : sur le téléphone, dans le programme Windows, et dans Chrome et Edge sur ordinateur. */
export const canChooseFolder = (): boolean =>
  isNativeApp() || isDesktopApp() || (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function');

/**
 * Ouvre le sélecteur de dossier, à appeler depuis un clic. Rend `null` si
 * l'utilisateur renonce. Le dossier `Tracker` du dossier choisi, créé s'il
 * manque, devient la mémoire, ou le dossier choisi lui-même s'il en est une
 * (`memoryBaseFor`) ; un sous-dossier d'une mémoire, ou un dossier où l'on ne
 * peut pas écrire, est refusé (`FolderRefusedError`), et la mémoire
 * en service reste en place. `desktop` ne vaut que dans le programme Windows
 * (`DesktopChoiceStart`).
 */
export const chooseMemoryFolder = async (desktop: DesktopChoiceStart = 'window'): Promise<ChosenFolder | null> => {
  if (isNativeApp()) return pickDeviceFolder();
  if (isDesktopApp()) return chooseDesktopFolder(desktop);
  if (!canChooseFolder()) return null;
  // La fenêtre s'ouvre sur le dossier en service, s'il y en a un : c'est le seul moyen d'en
  // voir le chemin complet, que le navigateur ne donne pas. Sinon, sur Documents.
  const current = (await readSavedChoice())?.handle;
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await window.showDirectoryPicker!(
      current ? { mode: 'readwrite', startIn: current } : { id: 'tracker-memoire', mode: 'readwrite', startIn: 'documents' }
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
  return adoptHandle(handle);
};

/**
 * Redonne l'autorisation au dossier choisi, à appeler depuis un clic. Sur le
 * téléphone, Android ne sait que le faire désigner à nouveau. Dans le
 * programme Windows, le dossier retenu est simplement rouvert, sans contrôle de
 * plus (il l'a été à son adoption) ; lève s'il ne s'ouvre pas.
 */
export const reconnectMemoryFolder = async (): Promise<ChosenFolder | null> => {
  if (isNativeApp()) return pickDeviceFolder();
  if (isDesktopApp()) return { folder: await reopenDesktopMemory(), placed: 'asIs' };
  const choice = await readSavedChoice();
  if (!choice) return null;
  const state = (await choice.handle.requestPermission?.(READ_WRITE)) ?? 'granted';
  if (state !== 'granted') return null;
  const refusal = await dropSubfolderHandle(choice.handle);
  if (refusal) throw refusal;
  const folder = await reopenChoice(choice);
  if (!folder) throw Object.assign(new Error(MISSING_FOLDER_MESSAGE), { code: 'NOT_FOUND' });
  return { folder, placed: 'asIs' };
};

/**
 * Vrai si un dossier a été désigné (téléphone), retenu (programme Windows) ou choisi (navigateur), qu'il soit ouvert
 * ou non : une remise à zéro qui ne peut pas l'ouvrir ne doit pas faire comme s'il n'y en avait pas (lot 252).
 */
export const isFolderDesignated = async (): Promise<boolean> => {
  if (isNativeApp()) return readDeviceChoice() !== null;
  // Programme Windows : un réglage qui ne se lit pas compte comme un dossier retenu.
  if (isDesktopApp()) return callDiskMemory((m) => m.ouvrir()).then((opening) => opening.etat !== 'aucun', () => true);
  return (await readSavedChoice()) !== null;
};

/**
 * Oublie le dossier choisi : la mémoire revient à celle du navigateur. Dans le programme Windows, plus aucun dossier
 * n'est retenu (le dossier lui-même n'est pas touché).
 */
export const forgetChosenFolder = async (): Promise<void> => {
  if (isNativeApp()) {
    jsonStore.write(DEVICE_FOLDER_KEY, null);
    return;
  }
  if (isDesktopApp()) {
    await callDiskMemory((m) => m.oublier()).catch(() => undefined);
    desktopPlace = null;
    return;
  }
  try {
    await withHandleStore('readwrite', (store) => {
      store.delete(BASE_KEY);
      return store.delete(HANDLE_KEY);
    });
  } catch {
    // Rien à oublier.
  }
};

/**
 * Mémoire en service au démarrage : le dossier choisi s'il est accessible, sinon celle du navigateur. Dans le
 * programme Windows, le dossier retenu seul, jamais la mémoire du navigateur.
 */
export const openMemoryFolder = async (): Promise<MemoryAccess> => {
  if (isNativeApp()) return openDeviceFolder();
  if (isDesktopApp()) return openDesktopMemory();
  const choice = await readSavedChoice();
  let notice: string | undefined;
  if (choice) {
    const { handle } = choice;
    const label = `dossier « ${handle.name} »`;
    const state = (await handle.queryPermission?.(READ_WRITE)) ?? 'granted';
    if (state !== 'granted') return { state: 'needs-permission', label };
    const refusal = await dropSubfolderHandle(handle);
    if (!refusal) {
      const folder = await reopenChoice(choice);
      return folder ? { state: 'ready', folder } : { state: 'needs-permission', label, reason: MISSING_MEMORY_REASON };
    }
    notice = refusal.message;
  }
  try {
    return { state: 'ready', folder: await openBrowserMemory(), notice };
  } catch (err) {
    return {
      state: 'unavailable',
      reason: plainError(err, 'Ce navigateur ne permet pas de garder les sessions.'),
    };
  }
};

// --- Téléphone : sessions en attente d'un dossier ---

/**
 * Au-delà, `readPrivateBytes` lève `TOO_LARGE` sans lire : le fichier passerait d'un bloc en base64
 * par le pont, au risque de faire tomber l'application. Environ 10 h de capture (3 Mo par heure).
 */
export const MAX_PRIVATE_READ_BYTES = 30 * 1024 * 1024;

/**
 * Fichier binaire du dossier privé de l'application (`Directory.Data`), par
 * son chemin dans ce dossier ; `null` s'il n'existe pas, et seulement sur une
 * preuve de son absence (`isMissingPrivateFile`, lecture ou `stat`). Sinon, fichier
 * illisible (trop gros pour le pont, erreur passagère du stockage) ou présence
 * inconnue, l'erreur de lecture est levée : il ne doit jamais être pris pour
 * absent, puis effacé.
 */
export const readPrivateBytes = async (path: string): Promise<Uint8Array | null> => {
  const { Filesystem, Directory } = await filesystem();
  // Taille inconnue : la lecture tranche, comme sans ce contrôle. Hors du `try` : ce refus n'est pas une absence.
  if (((await privateFileSize(path).catch(() => null)) ?? 0) > MAX_PRIVATE_READ_BYTES) {
    throw Object.assign(new Error('Fichier trop gros pour être lu en une fois.'), { code: 'TOO_LARGE' });
  }
  try {
    const { data } = await Filesystem.readFile({ path, directory: Directory.Data });
    return typeof data === 'string' ? base64ToBytes(data) : new Uint8Array(await data.arrayBuffer());
  } catch (err) {
    if (isMissingPrivateFile(err)) return null;
    // `stat` en échec : aucune preuve, comme un fichier présent.
    if ((await privateFileSize(path).catch(() => 0)) === null) return null;
    throw err;
  }
};

/**
 * Taille d'un fichier du dossier privé de l'application, en octets ; `null` s'il
 * n'existe pas. Lève si on ne peut pas le savoir (`isMissingPrivateFile`).
 */
export const privateFileSize = async (path: string): Promise<number | null> => {
  const { Filesystem, Directory } = await filesystem();
  try {
    return (await Filesystem.stat({ path, directory: Directory.Data })).size;
  } catch (err) {
    if (isMissingPrivateFile(err)) return null;
    throw err;
  }
};

/** Efface un fichier du dossier privé de l'application ; sans effet s'il n'existe pas. */
export const removePrivateFile = async (path: string): Promise<void> => {
  const { Filesystem, Directory } = await filesystem();
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    // Déjà absent.
  }
};

/**
 * Dossier privé de l'application, sur le téléphone. Les sessions enregistrées
 * y attendent qu'un dossier mémoire soit accessible : un enregistrement ne
 * doit jamais échouer faute de dossier. Chaque fichier est écrit sous un nom
 * temporaire (`.tmp`), puis renommé : une écriture interrompue ne laisse jamais
 * un GPX tronqué sous son nom. Un `.tmp` laissé par un plantage est repris ou
 * effacé avec les sessions en attente (`library/pendingTemps.ts`).
 */
const createPrivateFolder = (base: string): MemoryFolder => {
  const full = (path: string) => [base, ...splitPath(path)].join('/');
  /** Écrit `data` sous un nom temporaire, puis le renomme (le renommage remplace un fichier du même nom). */
  const writeAtomically = async (path: string, data: string, utf8: boolean): Promise<void> => {
    refuseWhileSuspended();
    const { Filesystem, Directory, Encoding } = await filesystem();
    const temp = full(path) + PRIVATE_TEMP_SUFFIX;
    try {
      await Filesystem.writeFile({ path: temp, data, directory: Directory.Data, recursive: true, ...(utf8 ? { encoding: Encoding.UTF8 } : {}) });
      await Filesystem.rename({ from: temp, to: full(path), directory: Directory.Data, toDirectory: Directory.Data });
    } catch (err) {
      await Filesystem.deleteFile({ path: temp, directory: Directory.Data }).catch(() => undefined);
      throw err;
    }
  };
  return {
    kind: 'device',
    label: 'dossier privé de l\'application',
    list: async (path) => {
      const { Filesystem, Directory } = await filesystem();
      try {
        const { files } = await Filesystem.readdir({ path: full(path), directory: Directory.Data });
        return files.map((f) => ({
          name: f.name,
          kind: f.type === 'directory' ? 'directory' : 'file',
          size: f.size,
          mtimeMs: f.mtime,
        }));
      } catch {
        return [];
      }
    },
    readText: async (path) => {
      const { Filesystem, Directory, Encoding } = await filesystem();
      try {
        const { data } = await Filesystem.readFile({ path: full(path), directory: Directory.Data, encoding: Encoding.UTF8 });
        return typeof data === 'string' ? data : null;
      } catch {
        return null;
      }
    },
    writeText: (path, text) => writeAtomically(path, text, true),
    readBytes: (path) => readPrivateBytes(full(path)),
    stat: async (path) => {
      const { Filesystem, Directory } = await filesystem();
      try {
        const found = await Filesystem.stat({ path: full(path), directory: Directory.Data });
        return found.type === 'directory' ? null : { size: found.size, mtimeMs: found.mtime };
      } catch (err) {
        if (isMissingPrivateFile(err)) return null;
        throw err;
      }
    },
    // Sans encodage, `data` est du base64.
    writeBytes: (path, bytes) => writeAtomically(path, bytesToBase64(bytes), false),
    remove: async (path) => {
      const { Filesystem, Directory } = await filesystem();
      try {
        await Filesystem.deleteFile({ path: full(path), directory: Directory.Data });
      } catch {
        // Déjà absent.
      }
    },
  };
};

/** Dit à qui veut écrire dans un dossier d'une version plus récente, et dans la carte de la mémoire. */
/** Pourquoi un import est refusé : aucun dossier mémoire accessible (décision du 27/10). */
export const NO_FOLDER_IMPORT_MESSAGE = "Désignez d'abord le dossier mémoire (Réglages › Mémoire) pour importer des sessions.";

export const READ_ONLY_MEMORY_MESSAGE = "Ce dossier vient d'une version plus récente de Tracker : il est lu sans rien y changer. Mettez l'application à jour pour y ranger vos sessions.";

/**
 * Le même dossier, qui lit et refuse toute écriture : à l'ouverture d'une mémoire
 * d'une disposition plus récente (`readMarkerVersion`). Son identité (`kind`,
 * `label`) reste celle du dossier.
 */
export const readOnlyFolder = (f: MemoryFolder): MemoryFolder => {
  const refuse = async (): Promise<void> => {
    throw new Error(READ_ONLY_MEMORY_MESSAGE);
  };
  return { ...f, readOnly: true, writeText: refuse, writeBytes: refuse, remove: refuse, ...(f.removeDir ? { removeDir: refuse } : {}) };
};

/** Dossier privé des sessions en attente d'un dossier, sur le téléphone. */
export const PENDING_DIR = 'en-attente';

/**
 * Sessions en attente d'un dossier : dossier privé sur le téléphone, `null`
 * dans le navigateur, où la mémoire du navigateur est toujours là.
 */
export const pendingFolder = (): MemoryFolder | null => (isNativeApp() ? createPrivateFolder(PENDING_DIR) : null);
