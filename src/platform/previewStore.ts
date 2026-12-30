import { filesystem } from './files';
import { isNativeApp } from './runtime';
import { writesSuspended } from './storage';

/**
 * Documents gardés sur l'appareil d'un lancement à l'autre, recalculables
 * depuis la mémoire : les vignettes de la bibliothèque (lot 118), les traces de
 * la carte des sorties (lot 345) et celles de la comparaison (élément 388). Seul
 * point d'accès autorisé. Un document est opaque ici (du texte lu et écrit d'un
 * bloc) ; son contenu, sa borne et son écriture différée sont tenus par
 * `library/previewStore.ts`, `library/outingTrackStore.ts` et
 * `library/comparePathStore.ts`.
 *
 * - Sur le téléphone, `vignettes.json`, `carte-sorties.json` et
 *   `comparaison.json` du dossier privé de l'application (`Directory.Data`),
 *   comme les tuiles (`tileCache.ts`).
 * - Dans le navigateur, une entrée du Cache API chacun (`tracker-vignettes`,
 *   `tracker-carte-sorties`, `tracker-comparaison`).
 *
 * Hors du stockage clé-valeur (`storage.ts`, quelques Mo en tout) et du
 * dossier mémoire : ce n'est pas une donnée de session. Une lecture manquée
 * rend `null` ; une écriture refusée lève, pour être retentée.
 */

/** Lecture et écriture du document entier. */
export interface PreviewBackend {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** Où vit un document sur chaque plateforme. */
interface DocumentPlace {
  /** Fichier du dossier privé de l'application, sur le téléphone. */
  nativeFile: string;
  /** Cache du navigateur, et l'adresse fictive du document, jamais demandée au réseau. */
  cacheName: string;
  cacheUrl: string;
}

const PREVIEWS: DocumentPlace = { nativeFile: 'vignettes.json', cacheName: 'tracker-vignettes', cacheUrl: '/vignettes-gardees/vignettes.json' };
const OUTINGS: DocumentPlace = { nativeFile: 'carte-sorties.json', cacheName: 'tracker-carte-sorties', cacheUrl: '/carte-gardee/carte-sorties.json' };
const COMPARE: DocumentPlace = { nativeFile: 'comparaison.json', cacheName: 'tracker-comparaison', cacheUrl: '/comparaison-gardee/comparaison.json' };

/** Document dans le dossier privé de l'application, sur le téléphone. */
const createNativeBackend = ({ nativeFile }: DocumentPlace): PreviewBackend => ({
  read: async () => {
    const { Filesystem, Directory, Encoding } = await filesystem();
    try {
      const { data } = await Filesystem.readFile({ path: nativeFile, directory: Directory.Data, encoding: Encoding.UTF8 });
      return typeof data === 'string' ? data : null;
    } catch {
      // Absent : rien de gardé.
      return null;
    }
  },
  write: async (text) => {
    const { Filesystem, Directory, Encoding } = await filesystem();
    await Filesystem.writeFile({ path: nativeFile, data: text, directory: Directory.Data, encoding: Encoding.UTF8 });
  },
});

/** Document dans le Cache API de `storage` (`null` : sans cache, rien n'est gardé) ; celui des vignettes sans `place`. */
export const createCachePreviewBackend = (storage: Pick<CacheStorage, 'open'> | null, { cacheName, cacheUrl }: DocumentPlace = PREVIEWS): PreviewBackend => {
  const openCache = async (): Promise<Cache | null> => {
    try {
      return storage ? await storage.open(cacheName) : null;
    } catch {
      return null;
    }
  };
  return {
    read: async () => {
      const cache = await openCache();
      const response = await cache?.match(cacheUrl).catch(() => undefined);
      return response ? response.text() : null;
    },
    write: async (text) => {
      const cache = await openCache();
      await cache?.put(cacheUrl, new Response(text, { headers: { 'content-type': 'application/json' } }));
    },
  };
};

/** Le même document, dont l'écriture n'a pas lieu pendant une remise à zéro : elle réécrirait derrière l'effacement. */
const unlessSuspended = (backend: PreviewBackend): PreviewBackend => ({
  read: () => backend.read(),
  write: async (text) => {
    if (!writesSuspended()) await backend.write(text);
  },
});

/** Un document de l'appareil, téléphone ou navigateur. */
const deviceDocument = (place: DocumentPlace): PreviewBackend => unlessSuspended(isNativeApp()
  ? createNativeBackend(place)
  : createCachePreviewBackend(typeof caches === 'undefined' ? null : caches, place));

const clearDocument = async ({ nativeFile, cacheName }: DocumentPlace): Promise<void> => {
  if (isNativeApp()) {
    const { Filesystem, Directory } = await filesystem();
    await Filesystem.deleteFile({ path: nativeFile, directory: Directory.Data }).catch(() => undefined);
    return;
  }
  if (typeof caches !== 'undefined') await caches.delete(cacheName).catch(() => false);
};

/** Vignettes de la bibliothèque. */
export const previewDocument: PreviewBackend = deviceDocument(PREVIEWS);

/** Traces de la carte des sorties. */
export const outingTracksDocument: PreviewBackend = deviceDocument(OUTINGS);

/** Traces de la comparaison des sorties. */
export const comparePathsDocument: PreviewBackend = deviceDocument(COMPARE);

/** Efface les vignettes (remise à zéro, lot 252) ; sans effet s'il n'y en a pas. */
export const clearPreviewDocument = (): Promise<void> => clearDocument(PREVIEWS);

/** Efface les traces de la carte des sorties (remise à zéro) ; sans effet s'il n'y en a pas. */
export const clearOutingTracksDocument = (): Promise<void> => clearDocument(OUTINGS);

/** Efface les traces de la comparaison des sorties (remise à zéro) ; sans effet s'il n'y en a pas. */
export const clearComparePathsDocument = (): Promise<void> => clearDocument(COMPARE);

/**
 * Appelle `callback` quand la page est quittée ou cachée (l'application passée
 * en arrière-plan aussi), pour écrire le document sans attendre le calme.
 */
export const onPageHidden = (callback: () => void): void => {
  if (typeof window === 'undefined') return;
  window.addEventListener('pagehide', callback);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') callback();
  });
};
