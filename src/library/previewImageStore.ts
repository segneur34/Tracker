import { launchMark } from '../core/launchTiming';
import { createDeferredWrite } from '../platform/deferredWrite';
import { previewImageFiles, type PreviewImageBackend } from '../platform/previewImages';
import { onPageHidden } from '../platform/previewStore';
import {
  PREVIEW_IMAGE_DEFAULTS, PREVIEW_IMAGE_INDEX_VERSION, isProfileMapPreviewKey, isRoutePreviewKey, parsePreviewImageIndex, previewImageName, routePreviewKey,
  type PreviewImageIndex, type PreviewImageStoreOptions, type PreviewMeta, type StoredPreviewImage, type StoredPreviewMeta,
} from './previewImages';
import { previewEntriesToEvict, unknownPreviewKeys } from './previewTracks';

/**
 * Images finies des vignettes, gardées sur l'appareil d'un lancement à l'autre
 * (lot 121) : un PNG par session ou par itinéraire (lot 272b), sous la clé
 * complète de son image (`previewImageKey`, `routePreviewImageKey`), et un
 * index lu dès le lancement (`open`), tenu en mémoire, réécrit `writeDelayMs`
 * après le dernier changement et aussitôt quand la page est cachée. Les moins
 * récemment vues sont oubliées d'abord au-delà de `maxBytes`. Les deux images de
 * la carte du Profil (`profileMapPreviewKey`, élément 381) y sont aussi, à l'abri
 * des ménages et hors de cette borne. Aucune erreur ne
 * remonte : un index illisible est un index vide, une image illisible une
 * image absente.
 *
 * Ordre d'écriture : l'image sous son propre nom (tiré de sa clé), puis
 * l'index en mémoire, puis l'ancienne image effacée. Deux images différentes
 * n'ayant jamais le même nom, un arrêt brutal laisse au pire une entrée sans
 * fichier (retirée à la lecture) ou un fichier sans entrée (effacé par un
 * ménage suivant), jamais une image fausse.
 */

export interface PreviewImageStore {
  /** Lit l'index s'il ne l'est pas déjà, pour qu'il soit prêt avant la première vignette. */
  open(): Promise<void>;
  /** Emprise et bornes suggérées gardées avec l'image de la session, si leur empreinte est `fp` (sinon `null`). */
  meta(sessionKey: string, fp: string): Promise<PreviewMeta | null>;
  /** Image gardée sous `ownerKey` (session ou itinéraire) si sa clé est `imageKey` (sinon `null`) ; la marque vue. */
  stored(ownerKey: string, imageKey: string): Promise<Blob | null>;
  /**
   * Garde l'image d'une session (avec son cadrage `meta`) ou d'un itinéraire (`null`), à la place de la précédente ;
   * une image plus grosse que la borne ne l'est pas.
   */
  keep(ownerKey: string, imageKey: string, png: Blob, meta: StoredPreviewMeta | null): Promise<void>;
  /**
   * Oublie les images des sessions que la bibliothèque complète ne porte pas (`unknownPreviewKeys`) ; jamais celles des
   * itinéraires ni de la carte du Profil.
   */
  prune(folderLabel: string | null, files: Iterable<string>): Promise<void>;
  /** Oublie les images des itinéraires que la liste complète ne porte pas (`SavedRoute.base`) ; jamais celles des sessions. */
  pruneRoutes(folderLabel: string | null, bases: Iterable<string>): Promise<void>;
  /** Réécrit l'index s'il a changé depuis sa dernière écriture. */
  flush(): Promise<void>;
}

/**
 * Magasin sur `backend`. La date de dernière vue d'une image relue n'est
 * rangée qu'avec la prochaine écriture de l'index : relire les vignettes ne
 * réécrit rien à chaque lancement.
 */
export const createPreviewImageStore = (
  backend: PreviewImageBackend,
  options: PreviewImageStoreOptions = PREVIEW_IMAGE_DEFAULTS
): PreviewImageStore => {
  let held: Promise<Map<string, StoredPreviewImage>> | null = null;
  /** Images en cours d'écriture, pas encore dans l'index : le ménage des orphelins ne les touche pas. */
  const writing = new Set<string>();

  // Disque plein ou refusé : les vignettes restent affichées, simplement pas gardées.
  const { schedule, flush } = createDeferredWrite({
    delayMs: options.writeDelayMs,
    write: async () => {
      const index: PreviewImageIndex = { version: PREVIEW_IMAGE_INDEX_VERSION, entries: {} };
      for (const [key, entry] of await entries()) index.entries[key] = entry;
      await backend.writeIndex(JSON.stringify(index));
    },
  });

  const removeFiles = async (names: readonly string[]): Promise<void> => {
    if (names.length === 0) return;
    try {
      await backend.remove(names);
    } catch {
      // Laissées là : effacées comme orphelines par un ménage suivant.
    }
  };

  /**
   * Ménage, `tidyDelayMs` après la lecture de l'index : les images qu'aucune
   * entrée ne nomme sont effacées, les entrées lues dont l'image manque sont
   * retirées.
   */
  const tidy = async (entries: Map<string, StoredPreviewImage>, loaded: ReadonlyArray<[string, StoredPreviewImage]>): Promise<void> => {
    let present: Set<string>;
    try {
      present = new Set(await backend.names());
    } catch {
      return;
    }
    let changed = false;
    for (const [key, entry] of loaded) {
      if (entries.get(key) === entry && !present.has(entry.name)) {
        entries.delete(key);
        changed = true;
      }
    }
    if (changed) schedule();
    // Une à une, jugée au moment de l'effacer : une image oubliée (index d'une autre version) peut être redessinée
    // et rangée sous le même nom pendant le ménage.
    for (const name of present) {
      if (!writing.has(name) && ![...entries.values()].some((e) => e.name === name)) await removeFiles([name]);
    }
  };

  const load = async (): Promise<Map<string, StoredPreviewImage>> => {
    launchMark('index-images-lecture');
    let raw: unknown = null;
    try {
      const text = await backend.readIndex();
      raw = text === null ? null : JSON.parse(text);
    } catch {
      raw = null;
    }
    const entries = parsePreviewImageIndex(raw);
    launchMark('index-images-lu');
    const loaded = [...entries];
    setTimeout(() => void tidy(entries, loaded), options.tidyDelayMs);
    return entries;
  };

  const entries = (): Promise<Map<string, StoredPreviewImage>> => (held ??= load());

  /** Oublie les entrées `keys` et leurs images. */
  const forget = async (known: Map<string, StoredPreviewImage>, keys: readonly string[]): Promise<void> => {
    if (keys.length === 0) return;
    const names: string[] = [];
    for (const key of keys) {
      const entry = known.get(key);
      if (entry) names.push(entry.name);
      known.delete(key);
    }
    schedule();
    await removeFiles(names);
  };

  return {
    open: async () => {
      await entries();
    },
    meta: async (sessionKey, fp) => {
      const meta = (await entries()).get(sessionKey)?.meta;
      return meta?.fp === fp ? { bounds: meta.bounds, suggested: meta.suggested } : null;
    },
    stored: async (ownerKey, imageKey) => {
      const known = await entries();
      const entry = known.get(ownerKey);
      if (!entry || entry.image !== imageKey) return null;
      let png: Blob | null = null;
      try {
        png = await backend.read(entry.name);
      } catch {
        png = null;
      }
      // Image perdue, ou coupée (son poids n'est pas celui rangé) : l'entrée part, la vignette sera redessinée et regardée.
      if (!png || png.size !== entry.bytes) {
        if (known.get(ownerKey) === entry) {
          known.delete(ownerKey);
          schedule();
        }
        return null;
      }
      entry.usedAt = Date.now();
      return png;
    },
    keep: async (ownerKey, imageKey, png, meta) => {
      const known = await entries();
      const current = known.get(ownerKey);
      if (current?.image === imageKey) {
        current.usedAt = Date.now();
        return;
      }
      if (png.size > options.maxBytes) {
        if (current) await forget(known, [ownerKey]);
        return;
      }
      const name = previewImageName(ownerKey, imageKey);
      writing.add(name);
      try {
        await backend.write(name, png);
      } catch {
        // Disque plein ou refusé : la vignette reste affichée, simplement pas gardée.
        writing.delete(name);
        return;
      }
      // Relue après l'écriture : une autre image de la session a pu être gardée entre-temps.
      const previous = known.get(ownerKey);
      // En fin d'index : à date de vue égale, la plus récente gardée part la dernière.
      known.delete(ownerKey);
      known.set(ownerKey, { image: imageKey, name, bytes: png.size, usedAt: Date.now(), meta });
      writing.delete(name);
      const evicted = previewEntriesToEvict(
        [...known].filter(([key]) => !isProfileMapPreviewKey(key)).map(([key, e]) => ({ key, bytes: e.bytes, usedAt: e.usedAt })),
        options.maxBytes
      );
      const stale = previous && previous.name !== name ? [previous.name] : [];
      for (const key of evicted) {
        const entry = known.get(key);
        if (!entry) continue;
        known.delete(key);
        stale.push(entry.name);
      }
      schedule();
      await removeFiles(stale);
    },
    prune: async (folderLabel, files) => {
      const known = await entries();
      const sessionKeys = [...known.keys()].filter((key) => !isRoutePreviewKey(key) && !isProfileMapPreviewKey(key));
      await forget(known, unknownPreviewKeys(sessionKeys, folderLabel, files));
    },
    pruneRoutes: async (folderLabel, bases) => {
      const known = await entries();
      const kept = new Set<string>();
      for (const base of bases) kept.add(routePreviewKey(folderLabel, base));
      await forget(known, [...known.keys()].filter((key) => isRoutePreviewKey(key) && !kept.has(key)));
    },
    flush,
  };
};

const createAppStore = (): PreviewImageStore => {
  const store = createPreviewImageStore(previewImageFiles);
  onPageHidden(() => void store.flush());
  return store;
};

/** Magasin de l'appareil. */
export const previewImageStore: PreviewImageStore = createAppStore();
