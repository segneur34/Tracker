import { createListeners } from '../core/listeners';
import type { SportType } from '../core/types';
import { decodeOutingTrack, type EncodedTrack, type OutingTrack } from '../library/outingTrack';
import { outingTrackStore, type TrackStore } from '../library/outingTrackStore';
import { isTrackJobTimeout, runInWorker } from '../library/trackWorkerClient';
import { readSessionGpx } from './useSessionLibrary';

/**
 * Lecture des traces de la carte des sorties (lot 345) et de la comparaison
 * (`useComparePaths.ts`, élément 388), sans React : celles gardées sur
 * l'appareil d'abord, toutes à la fois, puis les GPX qui manquent, un par un,
 * dans l'ordre demandé. Les traces prêtes restent en mémoire d'une visite de la
 * page à l'autre. Rien ne tourne hors de `start` et `stop` (page ouverte) ; un
 * enregistrement en cours (`pause`) n'arrête que les GPX, jamais les traces
 * gardées, et la lecture reprend ensuite ce qui manque.
 */

/** Une sortie dont on veut la trace. */
export interface TrackSource {
  file: string;
  /** Clé et empreinte de sa trace gardée (`previewKey`, `outingFingerprint` ou `compareFingerprint`). */
  key: string;
  fp: string;
}

/** Une sortie dont la carte veut la trace. */
export interface OutingSource extends TrackSource {
  sport: SportType | null;
}

export interface TrackQueueState<T> {
  /** Trace de chaque sortie prête, par fichier ; vide : GPX lu, sans trace. */
  tracks: ReadonlyMap<string, T>;
  /** Parmi les sorties qui n'étaient pas gardées sur l'appareil : celles réglées (lues, ou dont le GPX ne se lit pas aujourd'hui), sur toutes. */
  done: number;
  total: number;
}

export interface TrackQueueOptions {
  /** Traces lues au plus avant de les montrer. */
  publishEvery: number;
}

export const TRACK_QUEUE_DEFAULTS: TrackQueueOptions = { publishEvery: 10 };

/** Ce dont une file a besoin : `R`, ce qu'elle lit d'une sortie ; `E`, sa trace codée ; `T`, sa trace prête. */
export interface TrackQueueDeps<S extends TrackSource, R, E, T> {
  store: TrackStore<E>;
  /** Le GPX d'une sortie, et ce que son calcul demande ; `null` s'il n'est pas lisible aujourd'hui. */
  read(source: S): Promise<R | null>;
  /** Trace codée ; lève si le GPX est illisible. */
  reduce(content: R, source: S): Promise<E>;
  decode(encoded: E): T;
  /** Trace gardée d'un GPX illisible : aucune. */
  empty: E;
}

export const createTrackQueue = <S extends TrackSource, R, E, T>(
  { store, read, reduce, decode, empty }: TrackQueueDeps<S, R, E, T>, { publishEvery }: TrackQueueOptions = TRACK_QUEUE_DEFAULTS
) => {
  let sources: readonly S[] = [];
  /** Sorties à lire avant les autres (l'endroit affiché). */
  let first: ReadonlySet<string> = new Set();
  /** Traces prêtes, par clé ; valables tant que l'empreinte est la même. */
  const ready = new Map<string, { fp: string; track: T }>();
  /** Sorties dont le GPX ne s'est pas lu depuis `start` : réessayées au suivant. */
  let failed = new Set<string>();
  /** Sorties déjà cherchées dans le magasin. */
  let looked = new Set<string>();
  /** Sorties absentes du magasin, dont le GPX est à lire : ce que compte la lecture en cours. */
  let missing = new Set<string>();
  let state: TrackQueueState<T> = { tracks: new Map(), done: 0, total: 0 };
  let running = false;
  /** Change à chaque `start` et `stop` : une boucle d'avant s'arrête d'elle-même. */
  let run = 0;
  const listeners = createListeners();

  const idOf = ({ key, fp }: Pick<TrackSource, 'key' | 'fp'>): string => `${key}|${fp}`;
  const isReady = (s: S): boolean => ready.get(s.key)?.fp === s.fp;
  const isWanted = (s: S): boolean => sources.some((other) => other.key === s.key && other.fp === s.fp);

  /** Vrai entre `start` et `stop`. */
  let open = false;
  /** Vrai pendant un enregistrement : aucun GPX n'est lu. */
  let paused = false;

  /** Sorties voulues dont plus rien ne viendra, d'après le dernier envoi ; `null` : il en reste, ou la page est fermée. */
  let settledFor: readonly S[] | null = null;
  /** Met `settledFor` à jour, avec les traces publiées ou quand il se vide ; vrai s'il a changé. */
  const settle = (): boolean => {
    const previous = settledFor;
    settledFor = open && sources.every((s) => isReady(s) || failed.has(idOf(s))) ? sources : null;
    return settledFor !== previous;
  };

  const publish = (): void => {
    const turned = settle();
    const tracks = new Map<string, T>();
    let done = 0;
    let total = 0;
    for (const s of sources) {
      if (isReady(s)) tracks.set(s.file, ready.get(s.key)!.track);
      if (!missing.has(idOf(s))) continue;
      total++;
      if (isReady(s) || failed.has(idOf(s))) done++;
    }
    const same = tracks.size === state.tracks.size && [...tracks].every(([file, track]) => state.tracks.get(file) === track);
    const kept = same && done === state.done && total === state.total;
    // Mêmes traces : la même table, la page ne se redessine pas pour un compteur.
    if (!kept) state = { tracks: same ? state.tracks : tracks, done, total };
    if (!kept || turned) listeners.notify();
  };

  const hold = (s: S, encoded: E): void => {
    ready.set(s.key, { fp: s.fp, track: decode(encoded) });
  };

  /** Traces gardées sur l'appareil des sorties pas encore cherchées. */
  const lookUp = async (): Promise<boolean> => {
    const asked = sources.filter((s) => !isReady(s) && !looked.has(idOf(s)));
    if (asked.length === 0) return false;
    const found = await Promise.all(asked.map((s) => store.stored(s.key, s.fp)));
    // Tout était lu : ce qui arrive ensuite se compte à part.
    if (sources.every((s) => !missing.has(idOf(s)) || isReady(s) || failed.has(idOf(s)))) missing = new Set();
    asked.forEach((s, i) => {
      looked.add(idOf(s));
      const encoded = found[i];
      if (encoded) hold(s, encoded);
      else missing.add(idOf(s));
    });
    return true;
  };

  /** Une trace tirée de son GPX, puis gardée ; vide pour un GPX sans trace ou abîmé, qui serait sinon relu sans fin. */
  const readOne = async (s: S): Promise<void> => {
    let encoded: E | null = null;
    try {
      const content = await read(s);
      if (content !== null) encoded = await reduce(content, s).catch((err: unknown) => (isTrackJobTimeout(err) ? null : empty));
    } catch {
      encoded = null;
    }
    // Supprimée ou remplacée pendant sa lecture : rien n'en est gardé.
    if (!isWanted(s)) return;
    if (encoded === null) {
      failed.add(idOf(s));
      return;
    }
    hold(s, encoded);
    await store.keep(s.key, s.fp, encoded);
  };

  const next = (): S | undefined => {
    const waiting = (s: S): boolean => !isReady(s) && !failed.has(idOf(s));
    return sources.find((s) => first.has(s.file) && waiting(s)) ?? sources.find(waiting);
  };

  const loop = async (mine: number): Promise<void> => {
    let unpublished = 0;
    while (run === mine) {
      if (await lookUp()) {
        if (run === mine) publish();
        continue;
      }
      const source = paused ? undefined : next();
      if (!source) break;
      await readOne(source);
      unpublished++;
      if (unpublished < publishEvery && next() !== undefined) continue;
      unpublished = 0;
      publish();
    }
    // Arrêtée en route : ce qui a été lu depuis le dernier envoi compte quand même.
    publish();
    if (run === mine) {
      running = false;
      void store.flush();
    }
  };

  const wake = (): void => {
    if (running) return;
    running = true;
    void loop(++run);
  };

  return {
    subscribe: listeners.subscribe,
    state: (): TrackQueueState<T> => state,
    /**
     * Vrai quand plus rien ne viendra pour `wanted` : chaque trace est dans `state`, ou son GPX ne se lit pas aujourd'hui.
     * Faux tant que `want` n'a pas reçu ces sorties-là, avec ces empreintes, page ouverte.
     */
    isSettled: (wanted: readonly S[]): boolean =>
      settledFor !== null && settledFor.length === wanted.length && settledFor.every((s, i) => idOf(s) === idOf(wanted[i])),
    /**
     * Sorties voulues, dans l'ordre de lecture ; `priority` : fichiers à lire avant les autres. Les traces des sorties
     * qui n'y sont plus, ou dont le GPX a changé, disparaissent aussitôt.
     */
    want: (wanted: readonly S[], priority: ReadonlySet<string>): void => {
      sources = wanted;
      first = priority;
      const keys = new Map(wanted.map((s) => [s.key, s.fp]));
      for (const [key, { fp }] of ready) {
        if (keys.get(key) === fp) continue;
        ready.delete(key);
        // Redemandée, elle se cherche de nouveau dans le magasin, pas dans son GPX.
        looked.delete(idOf({ key, fp }));
      }
      publish();
      if (open) wake();
    },
    /** Commence, ou reprend, la lecture de ce qui manque. */
    start: (): void => {
      open = true;
      failed = new Set();
      looked = new Set();
      missing = new Set();
      if (settle()) listeners.notify();
      wake();
    },
    /** Suspend la lecture des GPX, après celle en cours, ou la reprend ; les traces gardées se montrent toujours. */
    pause: (on: boolean): void => {
      paused = on;
      if (open && !on) wake();
    },
    /** Arrête la lecture après la sortie en cours, et écrit ce qui est lu. */
    stop: (): void => {
      open = false;
      running = false;
      run++;
      if (settle()) listeners.notify();
      void store.flush();
    },
  };
};

export interface OutingQueueDeps {
  store: TrackStore<EncodedTrack>;
  /** Texte du GPX, `null` s'il n'est pas lisible aujourd'hui. */
  readGpx(file: string): Promise<string | null>;
  /** Trace réduite et codée d'un GPX ; lève s'il est illisible. */
  reduce(gpx: string, sport: SportType | null): Promise<EncodedTrack>;
}

/** File de la carte des sorties. */
export const createOutingTrackQueue = ({ store, readGpx, reduce }: OutingQueueDeps, options?: TrackQueueOptions) =>
  createTrackQueue<OutingSource, string, EncodedTrack, OutingTrack>({
    store, read: ({ file }) => readGpx(file), reduce: (gpx, { sport }) => reduce(gpx, sport), decode: decodeOutingTrack, empty: [],
  }, options);

/** Lecture de l'appareil : GPX du dossier mémoire, réduits hors du fil de l'affichage, dans la file du fond. */
const DEVICE_DEPS: OutingQueueDeps = {
  store: outingTrackStore,
  readGpx: readSessionGpx,
  reduce: (gpx, sport) => runInWorker('outingTrack', gpx, { sport }),
};

/** File de la page `/carte`. */
export const outingTrackQueue = createOutingTrackQueue(DEVICE_DEPS);

/**
 * Traces de `sources`, lues une fois par une file à part (carte du Profil, élément 381), sur le même magasin : celle de la
 * page `/carte` a ses propres `start`, `want` et `stop`. Rend les traces quand plus rien ne viendra, `null` si `signal`
 * est coupé avant ; ce qui était lu est alors gardé, et la lecture suivante reprend là.
 */
export const readOutingTracks = (
  sources: readonly OutingSource[], signal: AbortSignal, deps: OutingQueueDeps = DEVICE_DEPS
): Promise<ReadonlyMap<string, OutingTrack> | null> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const queue = createOutingTrackQueue(deps);
    const end = (tracks: ReadonlyMap<string, OutingTrack> | null): void => {
      signal.removeEventListener('abort', stop);
      unsubscribe();
      queue.stop();
      resolve(tracks);
    };
    const stop = (): void => end(null);
    const check = (): void => {
      if (queue.isSettled(sources)) end(queue.state().tracks);
    };
    const unsubscribe = queue.subscribe(check);
    signal.addEventListener('abort', stop);
    queue.want(sources, new Set());
    queue.start();
  });
