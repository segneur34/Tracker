import type { FolderEntry, MemoryFolder } from '../platform/memoryFolder';
import { MARKER_FILE, SESSIONS_DIR, markerText, sessionPath } from '../library/folderLayout';
import { imuFileName, recordFileName, serializeRecord, type SessionRecord } from '../library/record';
import { SYNC_DIR, markerTextWithId, parseSyncBase, readMarkerId, syncBasePath, type SyncBase } from '../library/syncBase';
import { REPLACE_SUFFIX, cableTempName, phoneVisibleNames, type VisibleName } from '../library/remoteTemps';
import {
  DEPOSIT_FILE, TRASH_DIR, TRASH_INDEX_PATH, parseTrashIndex, sessionRestorePlan, sessionTrashEntries, type TrashEntry,
} from '../library/trash';
import { copyFromTrash, dropTrashEntries, stashInTrash } from '../library/trashFolder';
import { sessionRecord } from './record.fixture';

/** Fichier de test seulement : le code de l'application ne l'importe pas. */

/** Liaison coupée (câble débranché, programme fermé) : levée par toute opération d'un faux dossier après sa coupure. */
export class SyncCutError extends Error {}

export interface SyncFolder extends MemoryFolder {
  /**
   * Téléphone : déplace un fichier de la mémoire dans un dépôt de sa corbeille, sous `to` (`corbeille/<dépôt>/<nom>`),
   * sans jamais écraser ce qui y est, et seulement si le dépôt tient `depose.json` (comme la coquille) ; une opération
   * élémentaire, comptée dans la coupure.
   */
  moveAside(path: string, to: string): Promise<void>;
  /** Ce qui a été déposé dans la corbeille du téléphone par `moveAside`, par chemin d'arrivée, avec son texte. */
  aside(): Map<string, string>;
  /** Noms des sous-dossiers de la corbeille, comme `phoneMemoryFolder`. */
  asideTaken(): Promise<string[]>;
  /** Chemins écrits par `writeBytes` ou `writeText` depuis la création (pas par `put`), dans l'ordre. */
  written(): string[];
  /** Pose un fichier sans passer par le protocole d'écriture, ni compter dans la coupure : la mise en place d'un essai. */
  put(path: string, content: string | Uint8Array): void;
  /** Efface un fichier de même, comme le ferait l'application de l'appareil ou un gestionnaire de fichiers. */
  drop(path: string): void;
  /** Texte d'un fichier tel qu'il est rangé, `null` s'il manque. */
  text(path: string): string | null;
  /** Tous les chemins rangés, temporaires compris, triés. */
  paths(): string[];
  /** Coupe la liaison après `n` opérations élémentaires de plus (écriture, renommage, suppression) ; `null` : plus de coupure. */
  cutAfter(n: number | null): void;
  /** Le listage omet désormais ces chemins, que `stat` et la lecture voient encore : un canal qui liste en retard. */
  lag(paths: readonly string[]): void;
  /** Opérations élémentaires faites depuis la création. */
  steps(): number;
}

interface Stored {
  bytes: Uint8Array;
  mtimeMs: number;
}

/**
 * Faux dossier mémoire fidèle, en mémoire vive : octets gardés, date qui avance d'une seconde à chaque écriture,
 * sous-dossiers listés. `phone` : il écrit comme le câble écrira sur le téléphone (temporaire `.tracker-new`, puis
 * renommage qui remplace l'original d'un coup, `mv -f`), ne supprime jamais (`remove` y lève : seul `moveAside` retire
 * un fichier, vers un dépôt de sa corbeille) et montre ses fichiers comme l'application du téléphone les verrait après une coupure : un
 * `.tracker-tmp` seul sous le nom de son fichier, les autres temporaires cachés.
 * `clockMs` : son horloge de départ, propre à chaque appareil.
 * `cable` : il répond comme le téléphone vu par le câble (`phoneMemoryFolder`) : `stat` et la lecture d'après le
 * dernier listage, refait par `list` (ou au premier besoin) et tenu à jour par ses propres écritures, jamais par ce
 * que l'appareil change de lui-même (`put`, `drop`) ; `remove` d'un fichier absent de ce listage ne fait rien.
 */
export const createSyncFolder = (
  { phone = false, clockMs = 1_800_000_000_000, cable = false }: { phone?: boolean; clockMs?: number; cable?: boolean } = {},
): SyncFolder => {
  const files = new Map<string, Stored>();
  const moved = new Map<string, string>();
  const writes: string[] = [];
  const lagging = new Set<string>();
  /** Le dernier listage du câble : nom vu, et taille et date à ce moment-là. */
  let listed: Map<string, { size: number; mtimeMs: number }> | null = null;
  let clock = clockMs;
  let remaining: number | null = null;
  let done = 0;
  const encode = (content: string | Uint8Array): Uint8Array => (typeof content === 'string' ? new TextEncoder().encode(content) : content);
  const store = (path: string, bytes: Uint8Array): void => {
    clock += 1000;
    files.set(path, { bytes, mtimeMs: clock });
  };
  const step = (action: () => void): void => {
    if (remaining === 0) throw new SyncCutError('liaison coupée');
    action();
    done += 1;
    if (remaining !== null) remaining -= 1;
  };
  /** Chemin rangé qui répond à ce nom : lui-même, ou sur le téléphone son remplacement resté seul. */
  const resolve = (path: string): string | null =>
    files.has(path) ? path : phone && files.has(path + REPLACE_SUFFIX) ? path + REPLACE_SUFFIX : null;
  /** Les chemins tels que l'application de l'appareil les voit, chacun avec celui qu'il porte vraiment. */
  const visible = (): VisibleName[] => (phone ? phoneVisibleNames([...files.keys()]) : [...files.keys()].map((path) => ({ name: path, actual: path })));
  const relist = (): Map<string, { size: number; mtimeMs: number }> => {
    listed = new Map(visible().filter(({ name }) => !lagging.has(name)).map(({ name, actual }) => {
      const file = files.get(actual) as Stored;
      return [name, { size: file.bytes.length, mtimeMs: file.mtimeMs }];
    }));
    return listed;
  };
  /** Au câble, un chemin que le dernier listage ne porte pas est absent. */
  const unlisted = (path: string): boolean => cable && !(listed ?? relist()).has(path);
  const noteWritten = (path: string): void => {
    const at = resolve(path);
    if (cable && listed && at) listed.set(path, { size: (files.get(at) as Stored).bytes.length, mtimeMs: (files.get(at) as Stored).mtimeMs });
  };
  const writeBytes = async (path: string, bytes: Uint8Array): Promise<void> => {
    writes.push(path);
    await writeRaw(path, bytes);
    noteWritten(path);
  };
  const writeRaw = async (path: string, bytes: Uint8Array): Promise<void> => {
    if (!phone) return step(() => store(path, bytes));
    const temp = cableTempName(path);
    step(() => store(temp, bytes));
    step(() => {
      const written = files.get(temp) as Stored;
      files.delete(temp);
      files.delete(path + REPLACE_SUFFIX);
      files.set(path, written);
    });
  };
  return {
    kind: phone ? 'device' : 'disk',
    label: phone ? 'Téléphone' : 'Ordinateur',
    list: async (dir) => {
      if (cable) relist();
      const prefix = dir === '' ? '' : `${dir}/`;
      const entries = new Map<string, FolderEntry>();
      for (const { name, actual } of visible()) {
        const file = files.get(actual) as Stored;
        if (lagging.has(name) || !name.startsWith(prefix)) continue;
        const rest = name.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) entries.set(rest, { name: rest, kind: 'file', size: file.bytes.length, mtimeMs: file.mtimeMs });
        else entries.set(rest.slice(0, slash), { name: rest.slice(0, slash), kind: 'directory', size: 0, mtimeMs: 0 });
      }
      return [...entries.values()];
    },
    readText: async (path) => {
      const at = unlisted(path) ? null : resolve(path);
      return at === null ? null : new TextDecoder().decode((files.get(at) as Stored).bytes);
    },
    readBytes: async (path) => {
      const at = unlisted(path) ? null : resolve(path);
      return at === null ? null : (files.get(at) as Stored).bytes;
    },
    stat: async (path) => {
      if (cable) return (listed ?? relist()).get(path) ?? null;
      const at = resolve(path);
      const file = at === null ? null : (files.get(at) as Stored);
      return file ? { size: file.bytes.length, mtimeMs: file.mtimeMs } : null;
    },
    writeText: (path, text) => writeBytes(path, encode(text)),
    writeBytes,
    remove: async (path) => {
      if (phone) throw new Error(`rien ne s'efface du téléphone : ${path}`);
      if (unlisted(path)) return;
      const at = resolve(path);
      if (at !== null) step(() => files.delete(at));
      listed?.delete(path);
    },
    moveAside: async (path, to) => {
      if (!phone) throw new Error('seul le téléphone met de côté');
      const parts = to.split('/');
      if (parts.length !== 3 || parts[0] !== TRASH_DIR) throw new Error(`hors de la corbeille : ${to}`);
      if (unlisted(path)) return;
      const at = resolve(path);
      if (at === null) return;
      if (!files.has(`${TRASH_DIR}/${parts[1]}/${DEPOSIT_FILE}`)) throw new Error(`dépôt sans depose.json : ${to}`);
      if ([...files.keys()].some((p) => p.toLowerCase() === to.toLowerCase())) throw new Error(`déjà pris : ${to}`);
      step(() => {
        const file = files.get(at) as Stored;
        moved.set(to, new TextDecoder().decode(file.bytes));
        files.delete(at);
        files.set(to, file);
      });
      listed?.delete(path);
      noteWritten(to);
    },
    aside: () => new Map(moved),
    asideTaken: async () => [...new Set([...files.keys()].filter((p) => p.startsWith(`${TRASH_DIR}/`) && p.split('/').length > 2).map((p) => p.split('/')[1]))],
    written: () => [...writes],
    put: (path, content) => store(path, encode(content)),
    drop: (path) => void files.delete(path),
    text: (path) => {
      const file = files.get(path);
      return file ? new TextDecoder().decode(file.bytes) : null;
    },
    paths: () => [...files.keys()].sort(),
    cutAfter: (n) => {
      remaining = n;
    },
    lag: (paths) => {
      lagging.clear();
      for (const path of paths) lagging.add(path);
    },
    steps: () => done,
  };
};

/** Dossier mémoire vide, reconnu par son marqueur ; `id` : l'identifiant qu'une synchronisation passée y a laissé. */
export const syncMemoryFolder = (options: { phone?: boolean; clockMs?: number; id?: string; cable?: boolean } = {}): SyncFolder => {
  const folder = createSyncFolder(options);
  folder.put(MARKER_FILE, options.id ? (markerTextWithId(markerText(), options.id) as string) : markerText());
  return folder;
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** Nom du GPX d'une session partie à `startMs`, tel que l'écrirait un appareil décalé de `offsetH` heures de l'UTC. */
export const syncGpxName = (startMs: number, offsetH = 0): string => {
  const d = new Date(startMs + offsetH * 3_600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}_${pad(d.getUTCHours())}-${pad(d.getUTCMinutes())}-${pad(d.getUTCSeconds())}_wingfoil.gpx`;
};

/** GPX synthétique parti à `startMs`, `hz` points par seconde pendant `seconds` secondes, cap à l'est. */
export const syncGpx = (startMs: number, { hz = 1, seconds = 20 }: { hz?: number; seconds?: number } = {}): string => {
  const points = Array.from({ length: seconds * hz + 1 }, (_, i) => {
    const time = new Date(startMs + (i * 1000) / hz).toISOString();
    return `<trkpt lat="43.5" lon="${(3.9 + i * 0.00002).toFixed(6)}"><time>${time}</time></trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="essai"><trk><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};

export interface SyncSessionSetup {
  /** Nom du GPX ; par défaut celui de l'instant de départ en UTC. */
  file?: string;
  hz?: number;
  seconds?: number;
  record?: Partial<SessionRecord>;
  summary?: Partial<SessionRecord['summary']>;
  /** Champs de plus écrits bruts dans la fiche : ceux d'une version que celle-ci ne connaît pas. */
  extra?: Record<string, unknown>;
  /** Pose aussi des capteurs de cette taille en octets. */
  imuBytes?: number;
  /** Faux : GPX seul, sans sa fiche. */
  withRecord?: boolean;
}

/** Range une session dans `sessions/` d'un faux dossier ; rend le nom de son GPX. */
export const putSyncSession = (folder: SyncFolder, startMs: number, setup: SyncSessionSetup = {}): string => {
  const file = setup.file ?? syncGpxName(startMs);
  const seconds = setup.seconds ?? 20;
  const record = sessionRecord({ gpx: file, ...setup.record }, { startMs, endMs: startMs + seconds * 1000, ...setup.summary });
  if (setup.imuBytes) folder.put(sessionPath(imuFileName(file)), new Uint8Array(setup.imuBytes).fill(7));
  if (setup.withRecord !== false) folder.put(sessionPath(recordFileName(file)), serializeRecord({ ...record, ...setup.extra } as SessionRecord));
  folder.put(sessionPath(file), syncGpx(startMs, { hz: setup.hz, seconds }));
  return file;
};

/** Fiche d'une session d'un faux dossier, relue ; `null` si elle manque. */
export const readSyncRecord = (folder: SyncFolder, gpxFile: string): (SessionRecord & Record<string, unknown>) | null => {
  const text = folder.text(sessionPath(recordFileName(gpxFile)));
  return text === null ? null : (JSON.parse(text) as SessionRecord & Record<string, unknown>);
};

/** Réécrit la fiche d'une session comme le ferait l'application de l'appareil : sa date avance. */
export const editSyncRecord = (folder: SyncFolder, gpxFile: string, edit: (record: SessionRecord & Record<string, unknown>) => SessionRecord): void => {
  const record = readSyncRecord(folder, gpxFile);
  if (!record) throw new Error(`pas de fiche pour ${gpxFile}`);
  folder.put(sessionPath(recordFileName(gpxFile)), serializeRecord(edit(record)));
};

/** Supprime une session comme l'application du téléphone : GPX, fiche et capteurs, pour de bon. */
export const deleteSyncSession = (folder: SyncFolder, gpxFile: string): void => {
  for (const name of [gpxFile, recordFileName(gpxFile), imuFileName(gpxFile)]) folder.drop(sessionPath(name));
};

/** Noms des GPX de `sessions/`, tels que l'application de l'appareil les listerait, triés. */
export const syncSessionFiles = async (folder: SyncFolder): Promise<string[]> =>
  (await folder.list(SESSIONS_DIR)).map((e) => e.name).filter((name) => name.endsWith('.gpx')).sort();

/** Heure de l'ordinateur des essais, par défaut. */
export const SYNC_NOW_MS = Date.UTC(2026, 10, 25, 12, 0, 0);

/** Ce que montre et garde la corbeille de l'ordinateur, d'après son index. */
export const syncTrashEntries = (computer: SyncFolder): TrashEntry[] => parseTrashIndex(computer.text(TRASH_INDEX_PATH)).entries;

/** Supprime une session sur l'ordinateur comme l'application : copie à la corbeille, puis retrait, GPX d'abord. */
export const trashSyncSession = async (computer: SyncFolder, startMs: number, gpxFile: string, nowMs = SYNC_NOW_MS - 1000): Promise<void> => {
  const paths = [gpxFile, recordFileName(gpxFile), imuFileName(gpxFile)].map(sessionPath);
  await stashInTrash(computer, { kind: 'session', paths, main: paths[0], startMs, name: `session ${gpxFile}` }, nowMs);
  for (const path of paths) computer.drop(path);
};

/** « Restaurer » comme Réglages › Mémoire : les fichiers reviennent dans `sessions/`, puis les entrées quittent la corbeille. */
export const restoreSyncSession = async (computer: SyncFolder, startMs: number): Promise<void> => {
  const entries = sessionTrashEntries(syncTrashEntries(computer), startMs);
  const plan = sessionRestorePlan(entries[0], await syncSessionFiles(computer));
  await copyFromTrash(computer, plan.copies);
  await dropTrashEntries(computer, entries.map((e) => e.dir));
};

/** La base gardée par l'ordinateur pour ce téléphone, relue ; `null` s'il n'y en a pas de lisible. */
export const readFixtureBase = (computer: SyncFolder, phone: SyncFolder): SyncBase | null => {
  const id = readMarkerId(phone.text(MARKER_FILE));
  const read = id ? parseSyncBase(computer.text(syncBasePath(id))) : null;
  return read?.state === 'ok' ? read.base : null;
};

/** Vrai si le dossier de l'ordinateur garde quelque chose sous `synchro/`. */
export const hasSyncFiles = (computer: SyncFolder): boolean => computer.paths().some((p) => p.startsWith(`${SYNC_DIR}/`));
