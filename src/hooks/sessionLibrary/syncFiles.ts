import { sameFileStat } from '../../library/recordMerge';
import type { SyncSideName, SyncStamp } from '../../library/syncBase';
import type { FileStat, MemoryFolder } from '../../platform/memoryFolder';

/**
 * Fichiers d'un dossier synchronisé (`sessions/` ou `itineraires/`) des deux côtés, avec le tampon attendu de chacun :
 * celui du listage du plan, puis celui de nos propres écritures. Commun aux exécutants des sessions (`sync.ts`) et des
 * itinéraires (`syncRouteFiles.ts`) : une garde ajoutée ici vaut pour les deux.
 */

export interface TrackedFilesOptions {
  folders: Record<SyncSideName, MemoryFolder>;
  /** Chemin d'un fichier depuis la racine de la mémoire. */
  pathOf: (name: string) => string;
  /** L'erreur à lever quand un fichier n'est plus celui du plan : l'appelant laisse alors ce qu'il traitait. */
  stale: (name: string) => Error;
  /** Appelée avant chaque écriture sur le téléphone. */
  onPhoneWrite: () => void;
}

export interface TrackedFiles {
  /** Tampon attendu de chaque fichier, par côté ; un fichier retiré en sort. */
  expected: Record<SyncSideName, Map<string, FileStat>>;
  /** Un côté vient d'être listé : ces fichiers, tels quels, sont désormais ceux qu'on y attend. */
  follow: (side: SyncSideName, stamps: readonly (SyncStamp | null)[]) => void;
  statOf: (side: SyncSideName, name: string) => Promise<FileStat | null>;
  /** Renonce si le fichier n'est plus celui du plan ; `null` : rien à vérifier. */
  expect: (side: SyncSideName, file: SyncStamp | null) => Promise<void>;
  /** Contenu d'un fichier ; renonce s'il n'est plus là. */
  bytesOf: (side: SyncSideName, name: string) => Promise<Uint8Array>;
  /** Écrit un fichier, dont le tampon relu devient celui qu'on attend. */
  write: (side: SyncSideName, name: string, bytes: Uint8Array) => Promise<void>;
  /** Tampon relu d'un fichier, pour la base ; `null` s'il manque. Renonce s'il n'est pas celui qu'on a lu ou écrit. */
  stampOf: (side: SyncSideName, name: string) => Promise<SyncStamp | null>;
}

export const trackedFiles = ({ folders, pathOf, stale, onPhoneWrite }: TrackedFilesOptions): TrackedFiles => {
  const expected: TrackedFiles['expected'] = { computer: new Map(), phone: new Map() };
  const statOf: TrackedFiles['statOf'] = (side, name) => folders[side].stat(pathOf(name));
  return {
    expected,
    follow: (side, stamps) => {
      expected[side].clear();
      for (const stamp of stamps) if (stamp) expected[side].set(stamp.name, { size: stamp.size, mtimeMs: stamp.mtimeMs });
    },
    statOf,
    expect: async (side, file) => {
      if (!file) return;
      const at = await statOf(side, file.name);
      if (!at || !sameFileStat(at, file)) throw stale(file.name);
    },
    bytesOf: async (side, name) => {
      const bytes = await folders[side].readBytes(pathOf(name));
      if (!bytes) throw stale(name);
      return bytes;
    },
    write: async (side, name, bytes) => {
      if (side === 'phone') onPhoneWrite();
      await folders[side].writeBytes(pathOf(name), bytes);
      const at = await statOf(side, name);
      if (at) expected[side].set(name, at);
      else expected[side].delete(name);
    },
    stampOf: async (side, name) => {
      const at = await statOf(side, name);
      if (!at) return null;
      const wanted = expected[side].get(name);
      if (!wanted || !sameFileStat(at, wanted)) throw stale(name);
      return { name, size: at.size, mtimeMs: at.mtimeMs };
    },
  };
};
