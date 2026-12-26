import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TileContent } from '../platform/mapTiles';
import { TRACK_PREVIEW, drawTrackPreview, trackPreviewView } from './drawTrackPreview';

const tiles = vi.hoisted(() => ({ load: (): Promise<unknown> => Promise.resolve(null) }));
vi.mock('../platform/mapTiles', () => ({
  loadMapTile: () => tiles.load() as Promise<TileContent | null>,
  tileImage: async () => ({ close: () => undefined }),
}));

/** Conversions en PNG demandées, sans worker ici : dans la page (`canvasPng.test.ts` pour le worker). */
let conversions = 0;

const fakeCanvas = () => ({
  width: 0,
  height: 0,
  getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }),
  toDataURL: () => {
    conversions++;
    return `data:image/png;base64,${btoa('image')}`;
  },
});

beforeEach(() => {
  conversions = 0;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('Worker', undefined);
  vi.stubGlobal('document', { createElement: fakeCanvas });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('vignette dessinée', () => {
  const view = trackPreviewView([[43.6, 3.8], [43.61, 3.82]], 120, 90)!;
  const segments = [{ positions: [[43.6, 3.8], [43.61, 3.82]] as const, color: '#000' }];
  const tile = new Blob(['tuile'], { type: 'image/png' });
  const after = (ms: number) => () => new Promise((resolve) => setTimeout(() => resolve(tile), ms));

  const draw = (options: { withMap?: boolean; signal?: AbortSignal } = {}) => {
    const onTrace = vi.fn();
    const drawn = drawTrackPreview(
      { view, segments, pixelRatio: 2, withMap: options.withMap ?? true },
      { signal: options.signal ?? new AbortController().signal, onTrace }
    );
    return { drawn, onTrace };
  };

  it('fond déjà là : une seule conversion, pas de trace seule', async () => {
    tiles.load = after(20);
    const { drawn, onTrace } = draw();
    await vi.advanceTimersByTimeAsync(20);
    expect((await drawn)?.complete).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onTrace).not.toHaveBeenCalled();
    expect(conversions).toBe(1);
  });

  it('fond qui tarde : la trace seule d’abord, puis l’image finie', async () => {
    tiles.load = after(3000);
    const { drawn, onTrace } = draw();
    await vi.advanceTimersByTimeAsync(TRACK_PREVIEW.traceDelayMs);
    expect(onTrace).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await drawn)?.complete).toBe(true);
    expect(onTrace).toHaveBeenCalledTimes(1);
    expect(conversions).toBe(2);
  });

  it('dessin abandonné pendant l’attente : ni trace, ni image', async () => {
    tiles.load = after(3000);
    const controller = new AbortController();
    const { drawn, onTrace } = draw({ signal: controller.signal });
    controller.abort();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await drawn).toBeNull();
    expect(onTrace).not.toHaveBeenCalled();
    expect(conversions).toBe(0);
  });

  it('sans fond (économe) : la trace seule, en une conversion', async () => {
    const { drawn, onTrace } = draw({ withMap: false });
    expect((await drawn)?.complete).toBe(true);
    expect(onTrace).not.toHaveBeenCalled();
    expect(conversions).toBe(1);
  });
});
