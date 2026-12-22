import { afterEach, describe, expect, it, vi } from 'vitest';
import { createListeners } from './listeners';

afterEach(() => vi.restoreAllMocks());

describe('createListeners (core, partagé avec platform/)', () => {
  it('prévient chaque abonné avec ses arguments, et se désabonne', () => {
    const listeners = createListeners<[number, string]>();
    const a = vi.fn();
    const off = listeners.subscribe(a);
    listeners.notify(3, 'x');
    expect(a).toHaveBeenCalledWith(3, 'x');
    expect(listeners.size()).toBe(1);
    off();
    listeners.notify(4, 'y');
    expect(a).toHaveBeenCalledTimes(1);
    expect(listeners.size()).toBe(0);
  });

  it("mode sûr : l'abonné qui lève ne coupe pas les suivants, et son erreur est montrée", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const listeners = createListeners<[number]>({ safe: true });
    const after = vi.fn();
    const failure = new Error('échec');
    listeners.subscribe(() => {
      throw failure;
    });
    listeners.subscribe(after);
    expect(() => listeners.notify(7)).not.toThrow();
    expect(after).toHaveBeenCalledWith(7);
    expect(error).toHaveBeenCalledWith('Abonné en échec', failure);
  });

  it("mode ordinaire : l'erreur remonte à l'appelant", () => {
    const listeners = createListeners();
    listeners.subscribe(() => {
      throw new Error('échec');
    });
    expect(() => listeners.notify()).toThrow('échec');
  });
});
