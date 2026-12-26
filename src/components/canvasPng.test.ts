import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PNG_WORKER_TIMEOUT_MS, canvasToPng, resetPngWorker } from './canvasPng';
import type { PngRequest, PngResponse } from './canvasPngWorker';

/** Faux worker : répond au tour suivant le nom de l'image reçue, sauf `mute`, où il garde les demandes. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  static mute = false;
  onmessage: ((event: { data: PngResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  held: PngRequest[] = [];
  readonly url: string;

  constructor(url: URL) {
    this.url = String(url);
    FakeWorker.instances.push(this);
  }

  postMessage(request: PngRequest, transfer: unknown[]): void {
    expect(transfer).toEqual([request.bitmap]);
    if (FakeWorker.mute) this.held.push(request);
    else queueMicrotask(() => this.answer(request));
  }

  answer({ id, bitmap }: PngRequest, png: Blob | null = new Blob([`worker ${(bitmap as unknown as { name: string }).name}`])): void {
    this.onmessage?.({ data: { id, png } });
  }

  terminate(): void {
    this.terminated = true;
  }
}

/** Canevas hors page factice : son image porte le nom du canevas dessiné. */
class FakeOffscreen {
  private name = '';

  getContext = () => ({ drawImage: (source: { name: string }) => { this.name = source.name; } });
  transferToImageBitmap = () => ({ name: this.name });
}

const canvas = (name: string) => ({
  name, width: 4, height: 3, toDataURL: () => `data:image/png;base64,${btoa(`page ${name}`)}`,
}) as unknown as HTMLCanvasElement;

const convert = async (name: string): Promise<string | undefined> => (await canvasToPng(canvas(name)))?.text();

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  resetPngWorker();
  FakeWorker.instances = [];
  FakeWorker.mute = false;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
});

afterEach(() => {
  resetPngWorker();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('canevas en PNG', () => {
  it('par un seul worker, gardé d’une demande à l’autre, sans délai qui traîne', async () => {
    expect(await Promise.all([convert('a'), convert('b')])).toEqual(['worker a', 'worker b']);
    expect(await convert('c')).toBe('worker c');
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0].url).toMatch(/canvasPngWorker\.ts/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('réponses dans le désordre : chacune à sa demande', async () => {
    FakeWorker.mute = true;
    const both = Promise.all([convert('a'), convert('b')]);
    const [fake] = FakeWorker.instances;
    for (const request of [...fake.held].reverse()) fake.answer(request);
    expect(await both).toEqual(['worker a', 'worker b']);
  });

  it('sans worker, worker refusé, ou sans canevas hors page : dans la page', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await convert('a')).toBe('page a');
    let attempts = 0;
    vi.stubGlobal('Worker', class {
      constructor() {
        attempts++;
        throw new Error('refusé');
      }
    });
    expect(await convert('b')).toBe('page b');
    expect(await convert('c')).toBe('page c');
    expect(attempts).toBe(1);
    resetPngWorker();
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('OffscreenCanvas', undefined);
    expect(await convert('d')).toBe('page d');
  });

  it('muet dès le départ : tout est refait dans la page à l’échéance, et le worker n’est plus appelé', async () => {
    FakeWorker.mute = true;
    const both = Promise.all([convert('a'), convert('b')]);
    await vi.advanceTimersByTimeAsync(PNG_WORKER_TIMEOUT_MS);
    expect(await both).toEqual(['page a', 'page b']);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    // Réponse tardive : sans effet.
    FakeWorker.instances[0].answer(FakeWorker.instances[0].held[0]);
    expect(await convert('c')).toBe('page c');
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('délai réarmé à chaque réponse : une longue file n’est pas prise pour un worker muet', async () => {
    FakeWorker.mute = true;
    const both = Promise.all([convert('a'), convert('b')]);
    const [fake] = FakeWorker.instances;
    await vi.advanceTimersByTimeAsync(PNG_WORKER_TIMEOUT_MS - 100);
    fake.answer(fake.held[0]);
    await vi.advanceTimersByTimeAsync(PNG_WORKER_TIMEOUT_MS - 100);
    fake.answer(fake.held[1]);
    expect(await both).toEqual(['worker a', 'worker b']);
  });

  it('mort avant toute réponse : dans la page jusqu’au rechargement', async () => {
    FakeWorker.mute = true;
    const first = convert('a');
    FakeWorker.instances[0].onerror?.();
    expect(await first).toBe('page a');
    expect(await convert('b')).toBe('page b');
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('mort après avoir servi : la demande en cours dans la page, la suivante par un worker neuf', async () => {
    expect(await convert('a')).toBe('worker a');
    FakeWorker.mute = true;
    const lost = convert('b');
    FakeWorker.instances[0].onerror?.();
    expect(await lost).toBe('page b');
    FakeWorker.mute = false;
    expect(await convert('c')).toBe('worker c');
    expect(FakeWorker.instances).toHaveLength(2);
  });

  it('conversion ratée dans le worker : celle-là seule dans la page ; ratée aussi dans la page : `null`', async () => {
    FakeWorker.mute = true;
    const first = convert('a');
    const [fake] = FakeWorker.instances;
    fake.answer(fake.held[0], null);
    expect(await first).toBe('page a');
    const second = canvasToPng({ ...canvas('b'), toDataURL: () => 'data:,' } as HTMLCanvasElement);
    fake.answer(fake.held[1], null);
    expect(await second).toBeNull();
    expect(fake.terminated).toBe(false);
  });
});

describe('le worker lui-même', () => {
  it('rend un PNG et libère l’image reçue ; un échec rend `null`', async () => {
    const answers: PngResponse[] = [];
    const png = new Blob(['png']);
    let refuse = false;
    vi.stubGlobal('postMessage', (answer: PngResponse) => answers.push(answer));
    vi.stubGlobal('onmessage', null);
    vi.stubGlobal('OffscreenCanvas', class {
      getContext = () => ({ drawImage: () => undefined });
      convertToBlob = async () => {
        if (refuse) throw new Error('refusé');
        return png;
      };
    });
    await import('./canvasPngWorker');
    const receive = (globalThis as unknown as { onmessage: (event: { data: PngRequest }) => void }).onmessage;
    const close = vi.fn();
    const bitmap = { width: 4, height: 3, close } as unknown as ImageBitmap;
    receive({ data: { id: 1, bitmap } });
    await flush();
    refuse = true;
    receive({ data: { id: 2, bitmap } });
    await flush();
    expect(answers).toEqual([{ id: 1, png }, { id: 2, png: null }]);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
