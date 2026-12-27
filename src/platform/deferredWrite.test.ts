import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeferredWrite } from './deferredWrite';

const DELAY_MS = 1000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const setup = (canWrite?: () => boolean) => {
  const write = vi.fn(async (): Promise<void> => undefined);
  return { write, deferred: createDeferredWrite({ delayMs: DELAY_MS, write, canWrite }) };
};

describe('createDeferredWrite', () => {
  it('écrit une fois, après le calme qui suit le dernier changement', async () => {
    const { write, deferred } = setup();
    deferred.schedule();
    await vi.advanceTimersByTimeAsync(DELAY_MS - 1);
    deferred.schedule();
    await vi.advanceTimersByTimeAsync(DELAY_MS - 1);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * DELAY_MS);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('flush écrit aussitôt, sans seconde écriture à la fin de l’attente ; rien à écrire, rien', async () => {
    const { write, deferred } = setup();
    await deferred.flush();
    expect(write).not.toHaveBeenCalled();
    deferred.schedule();
    await deferred.flush();
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * DELAY_MS);
    await deferred.flush();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('un changement pendant l’écriture est repris par la suivante', async () => {
    const { write, deferred } = setup();
    let done: () => void = () => undefined;
    write.mockImplementationOnce(() => new Promise<void>((resolve) => { done = resolve; }));
    deferred.schedule();
    const first = deferred.flush();
    deferred.schedule();
    done();
    await first;
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DELAY_MS);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('une écriture refusée ne lève pas, ne se reprogramme pas, et reste à faire', async () => {
    const { write, deferred } = setup();
    write.mockRejectedValueOnce(new Error('disque plein'));
    deferred.schedule();
    await vi.advanceTimersByTimeAsync(10 * DELAY_MS);
    expect(write).toHaveBeenCalledTimes(1);
    await deferred.flush();
    expect(write).toHaveBeenCalledTimes(2);
    await deferred.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('écriture suspendue : rien n’est écrit, et le changement reste à écrire', async () => {
    let allowed = false;
    const { write, deferred } = setup(() => allowed);
    deferred.schedule();
    await vi.advanceTimersByTimeAsync(10 * DELAY_MS);
    expect(write).not.toHaveBeenCalled();
    allowed = true;
    await deferred.flush();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('cancel oublie le changement en attente', async () => {
    const { write, deferred } = setup();
    deferred.schedule();
    deferred.cancel();
    await vi.advanceTimersByTimeAsync(10 * DELAY_MS);
    await deferred.flush();
    expect(write).not.toHaveBeenCalled();
  });
});
