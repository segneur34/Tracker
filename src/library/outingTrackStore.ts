import { onPageHidden, outingTracksDocument, type PreviewBackend } from '../platform/previewStore';
import { OUTING_TRACK_VERSION, parseOutingDocument, type EncodedTrack, type StoredTrack, type TrackDocument } from './outingTrack';
import { unknownPreviewKeys } from './previewTracks';

/**
 * Traces tirées des GPX, gardées sur l'appareil d'un lancement à l'autre :
 * celles, réduites, de la carte des sorties (lot 345), et celles de la
 * comparaison (`comparePathStore.ts`, élément 388), chacune dans son document
 * (`platform/previewStore.ts`), lu une fois au premier besoin et tenu en
 * mémoire. Aucune trace n'est oubliée pour son âge, à la différence des
 * vignettes : la carte les montre toutes, la comparaison cherche dans toutes, et
 * l'on relirait sans fin celles qu'on oublierait. Un document illisible est vide ;
 * aucune erreur ne remonte.
 *
 * Son écriture ne passe pas par `platform/deferredWrite.ts`, dont la règle est
 * autre : ici l'attente court depuis la première trace neuve (la lecture de
 * toute la bibliothèque repousserait sinon l'écriture sans fin), un nombre de
 * traces la devance, et les écritures se suivent.
 */

export interface TrackStoreOptions {
  /** Traces neuves au plus avant d'écrire le document. */
  writeEvery: number;
  /** Attente au plus, en ms, avant d'écrire une trace neuve. */
  writeDelayMs: number;
}

export const OUTING_STORE_DEFAULTS: TrackStoreOptions = { writeEvery: 25, writeDelayMs: 10_000 };

/** Magasin de traces codées en `E`. */
export interface TrackStore<E> {
  /** Trace codée gardée sous `key` si son empreinte est `fp` ; `null` : à lire. Vide : GPX lu, sans trace. */
  stored(key: string, fp: string): Promise<E | null>;
  /** Garde la trace d'une sortie, à la place de celle de même clé. */
  keep(key: string, fp: string, track: E): Promise<void>;
  /** Oublie les traces des sessions que la bibliothèque complète ne porte pas ; une liste vide n'oublie rien. */
  prune(folderLabel: string | null, files: readonly string[]): Promise<void>;
  /** Écrit le document s'il a changé depuis sa dernière écriture. */
  flush(): Promise<void>;
}

/** Contenu d'un document : sa version, écrite avec lui, et la lecture de ses entrées, vide s'il est d'une autre. */
export interface TrackDocumentFormat<E> {
  version: number;
  parse(raw: unknown): Map<string, StoredTrack<E>>;
}

/** Magasin sur `backend`. Les écritures se suivent, jamais deux à la fois : la dernière porte tout. */
export const createTrackStore = <E>({ version, parse }: TrackDocumentFormat<E>, backend: PreviewBackend, options: TrackStoreOptions): TrackStore<E> => {
  let held: Promise<Map<string, StoredTrack<E>>> | null = null;
  /** Changements pas encore écrits. */
  let unwritten = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const load = async (): Promise<Map<string, StoredTrack<E>>> => {
    try {
      const text = await backend.read();
      return parse(text === null ? null : JSON.parse(text));
    } catch {
      return new Map();
    }
  };
  const entries = (): Promise<Map<string, StoredTrack<E>>> => (held ??= load());

  const write = async (): Promise<void> => {
    if (unwritten === 0) return;
    const count = unwritten;
    const doc: TrackDocument<E> = { version, entries: Object.fromEntries(await entries()) };
    unwritten -= count;
    try {
      await backend.write(JSON.stringify(doc));
    } catch {
      // Disque plein ou refusé : la page garde ses traces en mémoire, la prochaine écriture les reprend.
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

/** Le même magasin, écrit aussi quand la page est quittée ou cachée. */
export const flushedWhenHidden = <E>(store: TrackStore<E>): TrackStore<E> => {
  onPageHidden(() => void store.flush());
  return store;
};

/** Magasin des traces réduites de la carte des sorties. */
export const createOutingTrackStore = (backend: PreviewBackend, options: TrackStoreOptions = OUTING_STORE_DEFAULTS): TrackStore<EncodedTrack> =>
  createTrackStore({ version: OUTING_TRACK_VERSION, parse: parseOutingDocument }, backend, options);

/** Celui de l'appareil. */
export const outingTrackStore: TrackStore<EncodedTrack> = flushedWhenHidden(createOutingTrackStore(outingTracksDocument));
