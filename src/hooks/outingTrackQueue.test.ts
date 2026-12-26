import { describe, expect, it } from 'vitest';
import type { EncodedTrack } from '../library/outingTrack';
import { createOutingTrackStore } from '../library/outingTrackStore';
import { TRACK_JOB_TIMEOUT } from '../library/trackWorkerClient';
import { createOutingTrackQueue, type OutingSource } from './outingTrackQueue';

const source = (file: string, fp = 'fp'): OutingSource => ({ file, key: `T|${file}`, fp, sport: 'running' });
const NONE: ReadonlySet<string> = new Set();

/** Tours de la boucle d'événements : la lecture n'attend que des promesses. */
const turns = async (n = 200): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

const setup = ({ text = null as string | null, publishEvery = 2 } = {}) => {
  const backend = {
    text,
    read: async () => backend.text,
    write: async (next: string) => {
      backend.text = next;
    },
  };
  /** Fichiers lus, dans l'ordre ; ceux de `gone` sont introuvables, ceux de `bad` illisibles, ceux de `slow` trop longs. */
  const files = { read: [] as string[], gone: new Set<string>(), bad: new Set<string>(), slow: new Set<string>(), blank: new Set<string>() };
  const reads: (() => void)[] = [];
  let held = false;
  const queue = createOutingTrackQueue({
    store: createOutingTrackStore(backend, { writeEvery: 1000, writeDelayMs: 1e6 }),
    readGpx: async (file) => {
      files.read.push(file);
      if (held) await new Promise<void>((resolve) => reads.push(resolve));
      return files.gone.has(file) ? null : file;
    },
    reduce: async (gpx): Promise<EncodedTrack> => {
      if (files.bad.has(gpx)) throw new Error('illisible');
      if (files.slow.has(gpx)) throw Object.assign(new Error('trop long'), { name: TRACK_JOB_TIMEOUT });
      return files.blank.has(gpx) ? [] : [4_360_000, 380_000, 10, 10];
    },
  }, { publishEvery });
  return {
    queue, files, backend,
    /** Retient les lectures suivantes ; `release` finit la plus ancienne. */
    hold: () => { held = true; },
    release: () => reads.shift()?.(),
    ready: () => [...queue.state().tracks.keys()].sort().join(','),
  };
};

describe('lecture des traces de la carte des sorties', () => {
  it('lit ce qui manque dans l’ordre demandé, l’endroit affiché d’abord, et le garde', async () => {
    const { queue, files, ready, backend } = setup();
    queue.want(['a', 'b', 'c', 'd'].map((f) => source(f)), new Set(['c']));
    await turns();
    expect(files.read).toEqual([]);
    queue.start();
    await turns();
    expect(files.read).toEqual(['c', 'a', 'b', 'd']);
    expect(ready()).toBe('a,b,c,d');
    expect(queue.state()).toMatchObject({ done: 4, total: 4 });
    // Au lancement suivant, rien n'est relu.
    const next = setup({ text: backend.text });
    next.queue.want(['a', 'b', 'c', 'd'].map((f) => source(f)), NONE);
    next.queue.start();
    await turns();
    expect(next.files.read).toEqual([]);
    expect(next.ready()).toBe('a,b,c,d');
  });

  it('montre les traces par paquets', async () => {
    const { queue } = setup();
    const seen: number[] = [];
    queue.subscribe(() => seen.push(queue.state().tracks.size));
    queue.want(['a', 'b', 'c', 'd', 'e'].map((f) => source(f)), NONE);
    queue.start();
    await turns();
    expect(seen).toEqual([0, 2, 4, 5]);
  });

  it('s’arrête après la sortie en cours, et reprend ce qui manque', async () => {
    const { queue, files, hold, release, ready } = setup();
    hold();
    queue.want(['a', 'b', 'c'].map((f) => source(f)), NONE);
    queue.start();
    await turns();
    queue.stop();
    release();
    await turns();
    expect(files.read).toEqual(['a']);
    expect(ready()).toBe('a');
    queue.start();
    await turns();
    release();
    await turns();
    release();
    await turns();
    expect(files.read).toEqual(['a', 'b', 'c']);
    expect(ready()).toBe('a,b,c');
  });

  it('pendant un enregistrement : les traces gardées se montrent, seuls les GPX qui manquent attendent', async () => {
    const first = setup();
    first.queue.want(['a', 'b', 'c'].map((f) => source(f)), NONE);
    first.queue.start();
    await turns();
    // Application relancée, enregistrement en cours, deux sorties de plus.
    const { queue, files, ready } = setup({ text: first.backend.text });
    queue.pause(true);
    queue.want(['a', 'b', 'c', 'd', 'e'].map((f) => source(f)), NONE);
    queue.start();
    await turns();
    expect(ready()).toBe('a,b,c');
    expect(files.read).toEqual([]);
    expect(queue.state()).toMatchObject({ done: 0, total: 2 });
    // Une sortie de plus pendant ce temps : cherchée dans le magasin, pas lue.
    queue.want(['a', 'b', 'c', 'd', 'e', 'f'].map((f) => source(f)), NONE);
    await turns();
    expect(files.read).toEqual([]);
    expect(queue.state()).toMatchObject({ done: 0, total: 3 });
    queue.pause(false);
    await turns();
    expect(files.read).toEqual(['d', 'e', 'f']);
    expect(ready()).toBe('a,b,c,d,e,f');
    expect(queue.state()).toMatchObject({ done: 3, total: 3 });
  });

  it('un enregistrement qui commence laisse finir le GPX en cours ; tout gardé, il n’y a rien à compter', async () => {
    const { queue, files, hold, release, ready, backend } = setup();
    hold();
    queue.want(['a', 'b'].map((f) => source(f)), NONE);
    queue.start();
    await turns();
    queue.pause(true);
    release();
    await turns();
    expect(files.read).toEqual(['a']);
    expect(ready()).toBe('a');
    expect(queue.state()).toMatchObject({ done: 1, total: 2 });
    queue.pause(false);
    await turns();
    release();
    await turns();
    expect(ready()).toBe('a,b');
    const next = setup({ text: backend.text });
    next.queue.pause(true);
    next.queue.want(['a', 'b'].map((f) => source(f)), NONE);
    next.queue.start();
    await turns();
    expect(next.ready()).toBe('a,b');
    expect(next.queue.state()).toMatchObject({ done: 0, total: 0 });
  });

  it('une sortie reçue une fois tout lu se compte seule', async () => {
    const { queue, hold } = setup();
    queue.want([source('a'), source('b')], NONE);
    queue.start();
    await turns();
    hold();
    queue.want([source('a'), source('b'), source('c')], NONE);
    await turns();
    expect(queue.state()).toMatchObject({ done: 0, total: 1 });
  });

  it('une sortie renommée n’est pas relue, une sortie remplacée l’est, une sortie supprimée disparaît', async () => {
    const { queue, files, ready } = setup();
    queue.want([source('a'), source('b')], NONE);
    queue.start();
    await turns();
    const { tracks } = queue.state();
    // Autre fiche, même GPX : mêmes clé et empreinte, même table.
    queue.want([source('a'), source('b')], NONE);
    await turns();
    expect(queue.state().tracks).toBe(tracks);
    queue.want([source('a', 'fp2')], NONE);
    expect(ready()).toBe('');
    await turns();
    expect(files.read).toEqual(['a', 'b', 'a']);
    expect(ready()).toBe('a');
  });

  it('une sortie supprimée pendant sa lecture n’est pas gardée ; une sortie reçue ensuite est lue', async () => {
    const { queue, files, hold, release, ready } = setup();
    hold();
    queue.want([source('a'), source('b')], NONE);
    queue.start();
    await turns();
    queue.want([source('b'), source('c')], NONE);
    release();
    await turns();
    release();
    await turns();
    release();
    await turns();
    expect(files.read).toEqual(['a', 'b', 'c']);
    expect(ready()).toBe('b,c');
    expect(queue.state()).toMatchObject({ done: 2, total: 2 });
  });

  it('GPX sans trace ou abîmé : gardé vide ; introuvable ou trop long : réessayé à l’ouverture suivante', async () => {
    const { queue, files } = setup();
    files.blank.add('vide');
    files.bad.add('abime');
    files.gone.add('absent');
    files.slow.add('long');
    queue.want(['vide', 'abime', 'absent', 'long'].map((f) => source(f)), NONE);
    queue.start();
    await turns();
    expect(queue.state()).toMatchObject({ done: 4, total: 4 });
    expect([...queue.state().tracks].map(([file, track]) => [file, track.length])).toEqual([['vide', 0], ['abime', 0]]);
    queue.stop();
    files.gone.clear();
    files.slow.clear();
    files.read.length = 0;
    queue.start();
    await turns();
    expect(files.read).toEqual(['absent', 'long']);
    expect(queue.state().tracks.size).toBe(4);
  });
});
