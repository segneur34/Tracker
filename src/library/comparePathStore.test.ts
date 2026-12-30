import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_PATH } from './comparePath';
import { COMPARE_STORE_DEFAULTS, createComparePathStore } from './comparePathStore';

/** Le magasin lui-même est éprouvé par `outingTrackStore.test.ts` ; ici, ce que la comparaison y règle. */
describe('magasin des traces de la comparaison', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('première préparation de 120 sorties : trois écritures, pas une par sortie ; celles des sorties supprimées partent', async () => {
    let text: string | null = null;
    let writes = 0;
    const backend = {
      read: async () => text,
      write: async (next: string) => {
        writes++;
        text = next;
      },
    };
    const store = createComparePathStore(backend);
    const files = Array.from({ length: 120 }, (_, i) => `${i}.gpx`);
    for (const file of files) {
      await store.keep(`T|${file}`, 'fp', EMPTY_PATH);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(writes).toBe(2);
    await vi.advanceTimersByTimeAsync(COMPARE_STORE_DEFAULTS.writeDelayMs);
    expect(writes).toBe(3);
    await store.prune('T', files.slice(0, 5));
    await store.flush();
    const again = createComparePathStore(backend);
    expect(await again.stored('T|4.gpx', 'fp')).toEqual(EMPTY_PATH);
    expect(await again.stored('T|5.gpx', 'fp')).toBeNull();
  });
});
