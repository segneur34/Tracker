import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBackend } from '../platform/previewStore';
import { OUTING_TRACK_VERSION } from './outingTrack';
import { createOutingTrackStore } from './outingTrackStore';

const OPTIONS = { writeEvery: 3, writeDelayMs: 1000 };

/** Document factice : écritures comptées, refusées tant que `full`. */
const fakeBackend = (text: string | null = null) => {
  const backend = {
    text, writes: 0, full: false,
    read: async () => backend.text,
    write: async (next: string) => {
      if (backend.full) throw new Error('disque plein');
      backend.writes++;
      backend.text = next;
    },
  };
  return backend satisfies PreviewBackend;
};
const keysOf = (backend: { text: string | null }): string[] => Object.keys(JSON.parse(backend.text ?? '{"entries":{}}').entries).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('magasin des traces de la carte des sorties', () => {
  it('garde une trace d’un lancement à l’autre ; une autre empreinte est à relire ; une trace vide compte', async () => {
    const backend = fakeBackend();
    const store = createOutingTrackStore(backend, OPTIONS);
    await store.keep('T|a.gpx', 'fp1', [1, 2, 3, 4]);
    await store.keep('T|b.gpx', 'fp1', []);
    await store.flush();
    const next = createOutingTrackStore(backend, OPTIONS);
    expect(await next.stored('T|a.gpx', 'fp1')).toEqual([1, 2, 3, 4]);
    expect(await next.stored('T|a.gpx', 'fp2')).toBeNull();
    expect(await next.stored('T|b.gpx', 'fp1')).toEqual([]);
    expect(await next.stored('T|c.gpx', 'fp1')).toBeNull();
  });

  it('écrit toutes les trois traces, ou après une seconde', async () => {
    const backend = fakeBackend();
    const store = createOutingTrackStore(backend, OPTIONS);
    await store.keep('a', 'fp', [0, 0]);
    await store.keep('b', 'fp', [0, 0]);
    expect(backend.writes).toBe(0);
    await store.keep('c', 'fp', [0, 0]);
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.writes).toBe(1);
    await store.keep('d', 'fp', [0, 0]);
    await vi.advanceTimersByTimeAsync(999);
    expect(backend.writes).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(backend.writes).toBe(2);
    expect(keysOf(backend)).toEqual(['a', 'b', 'c', 'd']);
    await store.flush();
    expect(backend.writes).toBe(2);
  });

  it('une écriture refusée est reprise à la suivante', async () => {
    const backend = fakeBackend();
    const store = createOutingTrackStore(backend, OPTIONS);
    backend.full = true;
    await store.keep('a', 'fp', [0, 0]);
    await store.flush();
    expect(backend.writes).toBe(0);
    backend.full = false;
    await store.flush();
    expect(keysOf(backend)).toEqual(['a']);
  });

  it('ménage : les sessions parties, jamais sur une liste vide', async () => {
    const backend = fakeBackend();
    const store = createOutingTrackStore(backend, OPTIONS);
    await store.keep('T|a.gpx', 'fp', [0, 0]);
    await store.keep('T|b.gpx', 'fp', [0, 0]);
    await store.prune('T', []);
    expect(await store.stored('T|b.gpx', 'fp')).toEqual([0, 0]);
    await store.prune('T', ['a.gpx']);
    await store.flush();
    expect(keysOf(backend)).toEqual(['T|a.gpx']);
  });

  it('document abîmé ou d’une autre version : vide, puis remplacé', async () => {
    for (const text of ['{', JSON.stringify({ version: OUTING_TRACK_VERSION + 1, entries: { a: { fp: 'fp', p: [0, 0] } } })]) {
      const backend = fakeBackend(text);
      const store = createOutingTrackStore(backend, OPTIONS);
      expect(await store.stored('a', 'fp')).toBeNull();
      await store.keep('b', 'fp', [0, 0]);
      await store.flush();
      expect(keysOf(backend)).toEqual(['b']);
    }
  });
});
