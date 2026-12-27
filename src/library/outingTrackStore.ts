import { onPageHidden, outingTracksDocument, type PreviewBackend } from '../platform/previewStore';
import { OUTING_TRACK_VERSION, parseOutingDocument, type EncodedTrack, type OutingDocument, type StoredOuting } from './outingTrack';
import { unknownPreviewKeys } from './previewTracks';

/**
 * Traces réduites de la carte des sorties (lot 345), gardées sur l'appareil
 * d'un lancement à l'autre : un seul document (`platform/previewStore.ts`), lu
 * une fois au premier besoin et tenu en mémoire. Aucune trace n'est oubliée
 * pour son âge, à la différence des vignettes : la carte les montre toutes, et
 * relirait sans fin celles qu'on oublierait. Un document illisible est vide ;
 * aucune erreur ne remonte.
 *
 * Son écriture ne passe pas par `platform/deferredWrite.ts`, dont la règle est
 * autre : ici l'attente court depuis la première trace neuve (la lecture de
 * toute la bibliothèque repousserait sinon l'écriture sans fin), un nombre de
 * traces la devance, et les écritures se suivent.
 */

export interface OutingStoreOptions {
  /** Traces neuves au plus avant d'écrire le document. */
  writeEvery: number;
  /** Attente au plus, en ms, avant d'écrire une trace neuve. */
  writeDelayMs: number;
}

export const OUTING_STORE_DEFAULTS: OutingStoreOptions = { writeEvery: 25, writeDelayMs: 10_000 };

export interface OutingTrackStore {
  /** Points codés gardés sous `key` si leur empreinte est `fp` ; `null` : à lire. Vides : GPX lu, sans trace. */
  stored(key: string, fp: string): Promise<EncodedTrack | null>;
  /** Garde la trace d'une sortie, à la place de celle de même clé. */
  keep(key: string, fp: string, track: EncodedTrack): Promise<void>;
  /** Oublie les traces des sessions que la bibliothèque complète ne porte pas ; une liste vide n'oublie rien. */
  prune(folderLabel: string | null, files: readonly string[]): Promise<void>;
  /** Écrit le document s'il a changé depuis sa dernière écriture. */
  flush(): Promise<void>;
}

/** Magasin sur `backend`. Les écritures se suivent, jamais deux à la fois : la dernière porte tout. */
export const createOutingTrackStore = (backend: PreviewBackend, options: OutingStoreOptions = OUTING_STORE_DEFAULTS): OutingTrackStore => {
  let held: Promise<Map<string, StoredOuting>> | null = null;
  /** Changements pas encore écrits. */
  let unwritten = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const load = async (): Promise<Map<string, StoredOuting>> => {
    try {
      const text = await backend.read();
      return parseOutingDocument(text === null ? null : JSON.parse(text));
    } catch {
      return new Map();
    }
  };
  const entries = (): Promise<Map<string, StoredOuting>> => (held ??= load());

  const write = async (): Promise<void> => {
    if (unwritten === 0) return;
    const count = unwritten;
    const doc: OutingDocument = { version: OUTING_TRACK_VERSION, entries: Object.fromEntries(await entries()) };
    unwritten -= count;
    try {
      await backend.write(JSON.stringify(doc));
    } catch {
      // Disque plein ou refusé : la carte garde ses traces en mémoire, la prochaine écriture les reprend.
      unwritten += count;
    }
  };

  const flush = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    writing = writing.then(write);
    return writing;
  };

  const changed = (): void => {
    unwritten++;
    if (unwritten >= options.writeEvery) void flush();
    else timer ??= setTimeout(() => void flush(), options.writeDelayMs);
  };

  return {
    stored: async (key, fp) => {
      const entry = (await entries()).get(key);
      return entry && entry.fp === fp ? entry.p : null;
    },
    keep: async (key, fp, track) => {
      (await entries()).set(key, { fp, p: track });
      changed();
    },
    prune: async (folderLabel, files) => {
      if (files.length === 0) return;
      const known = await entries();
      const unknown = unknownPreviewKeys(known.keys(), folderLabel, files);
      if (unknown.length === 0) return;
      for (const key of unknown) known.delete(key);
      changed();
    },
    flush,
  };
};

const createAppStore = (): OutingTrackStore => {
  const store = createOutingTrackStore(outingTracksDocument);
  onPageHidden(() => void store.flush());
  return store;
};

/** Magasin de l'appareil. */
export const outingTrackStore: OutingTrackStore = createAppStore();
