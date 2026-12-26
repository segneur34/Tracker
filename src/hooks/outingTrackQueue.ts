import { createListeners } from '../core/listeners';
import type { SportType } from '../core/types';
import { decodeOutingTrack, type EncodedTrack, type OutingTrack } from '../library/outingTrack';
import { outingTrackStore, type OutingTrackStore } from '../library/outingTrackStore';
import { isTrackJobTimeout, runInWorker } from '../library/trackWorkerClient';
import { readSessionGpx } from './useSessionLibrary';

/**
 * Lecture des traces de la carte des sorties (lot 345), sans React : celles
 * gardées sur l'appareil d'abord, toutes à la fois, puis les GPX qui manquent,
 * un par un, dans l'ordre demandé. Les traces prêtes restent en mémoire d'une
 * visite de la page à l'autre. Rien ne tourne hors de `start` et `stop` (page
 * ouverte) ; un enregistrement en cours (`pause`) n'arrête que les GPX, jamais
 * les traces gardées, et la lecture reprend ensuite ce qui manque.
 */

/** Une sortie dont la carte veut la trace. */
export interface OutingSource {
  file: string;
  /** Clé et empreinte de sa trace gardée (`previewKey`, `outingFingerprint`). */
  key: string;
  fp: string;
  sport: SportType | null;
}

export interface OutingTracksState {
  /** Trace de chaque sortie prête, par fichier ; vide : GPX lu, sans trace. */
  tracks: ReadonlyMap<string, OutingTrack>;
  /** Parmi les sorties qui n'étaient pas gardées sur l'appareil : celles réglées (lues, ou dont le GPX ne se lit pas aujourd'hui), sur toutes. */
  done: number;
  total: number;
}

export interface OutingQueueOptions {
  /** Traces lues au plus avant de les montrer. */
  publishEvery: number;
}

export const OUTING_QUEUE_DEFAULTS: OutingQueueOptions = { publishEvery: 10 };

export interface OutingQueueDeps {
  store: OutingTrackStore;
  /** Texte du GPX, `null` s'il n'est pas lisible aujourd'hui. */
  readGpx(file: string): Promise<string | null>;
  /** Trace réduite et codée d'un GPX ; lève s'il est illisible. */
  reduce(gpx: string, sport: SportType | null): Promise<EncodedTrack>;
}

const NO_STATE: OutingTracksState = { tracks: new Map(), done: 0, total: 0 };

export const createOutingTrackQueue = ({ store, readGpx, reduce }: OutingQueueDeps, { publishEvery }: OutingQueueOptions = OUTING_QUEUE_DEFAULTS) => {
  let sources: readonly OutingSource[] = [];
  /** Sorties à lire avant les autres (l'endroit affiché). */
  let first: ReadonlySet<string> = new Set();
  /** Traces prêtes, par clé ; valables tant que l'empreinte est la même. */
  const ready = new Map<string, { fp: string; track: OutingTrack }>();
  /** Sorties dont le GPX ne s'est pas lu depuis `start` : réessayées au suivant. */
  let failed = new Set<string>();
  /** Sorties déjà cherchées dans le magasin. */
  let looked = new Set<string>();
  /** Sorties absentes du magasin, dont le GPX est à lire : ce que compte la lecture en cours. */
  let missing = new Set<string>();
  let state = NO_STATE;
  let running = false;
  /** Change à chaque `start` et `stop` : une boucle d'avant s'arrête d'elle-même. */
  let run = 0;
  const listeners = createListeners();

  const idOf = ({ key, fp }: OutingSource): string => `${key}|${fp}`;
  const isReady = (s: OutingSource): boolean => ready.get(s.key)?.fp === s.fp;
  const isWanted = (s: OutingSource): boolean => sources.some((other) => other.key === s.key && other.fp === s.fp);

  const publish = (): void => {
    const tracks = new Map<string, OutingTrack>();
    let done = 0;
    let total = 0;
    for (const s of sources) {
      if (isReady(s)) tracks.set(s.file, ready.get(s.key)!.track);
      if (!missing.has(idOf(s))) continue;
      total++;
      if (isReady(s) || failed.has(idOf(s))) done++;
    }
    const same = tracks.size === state.tracks.size && [...tracks].every(([file, track]) => state.tracks.get(file) === track);
    if (same && done === state.done && total === state.total) return;
    // Mêmes traces : la même table, la carte ne se redessine pas pour un compteur.
    state = { tracks: same ? state.tracks : tracks, done, total };
    listeners.notify();
  };

  const hold = (s: OutingSource, encoded: EncodedTrack): void => {
    ready.set(s.key, { fp: s.fp, track: decodeOutingTrack(encoded) });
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
  const readOne = async (s: OutingSource): Promise<void> => {
    let encoded: EncodedTrack | null = null;
    try {
      const gpx = await readGpx(s.file);
      if (gpx !== null) encoded = await reduce(gpx, s.sport).catch((err: unknown) => (isTrackJobTimeout(err) ? null : []));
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

  const next = (): OutingSource | undefined => {
    const waiting = (s: OutingSource): boolean => !isReady(s) && !failed.has(idOf(s));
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

  /** Vrai entre `start` et `stop`. */
  let open = false;
  /** Vrai pendant un enregistrement : aucun GPX n'est lu. */
  let paused = false;

  return {
    subscribe: listeners.subscribe,
    state: (): OutingTracksState => state,
    /**
     * Sorties voulues, dans l'ordre de lecture ; `priority` : fichiers à lire avant les autres. Les traces des sorties
     * qui n'y sont plus, ou dont le GPX a changé, disparaissent aussitôt.
     */
    want: (wanted: readonly OutingSource[], priority: ReadonlySet<string>): void => {
      sources = wanted;
      first = priority;
      const keys = new Map(wanted.map((s) => [s.key, s.fp]));
      for (const [key, { fp }] of ready) if (keys.get(key) !== fp) ready.delete(key);
      publish();
      if (open) wake();
    },
    /** Commence, ou reprend, la lecture de ce qui manque. */
    start: (): void => {
      open = true;
      failed = new Set();
      looked = new Set();
      missing = new Set();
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
      void store.flush();
    },
  };
};

/** Lecture de l'appareil : GPX du dossier mémoire, réduits hors du fil de l'affichage, dans la file du fond. */
export const outingTrackQueue = createOutingTrackQueue({
  store: outingTrackStore,
  readGpx: readSessionGpx,
  reduce: (gpx, sport) => runInWorker('outingTrack', gpx, { sport }),
});
