import { describe, expect, it } from 'vitest';
import { singleFlight } from './singleFlight';

/** Travail dont chaque tour attend `release` ; `turns` compte ceux qui ont commencé. */
const gated = () => {
  const releases: ((err?: Error) => void)[] = [];
  const work = (): Promise<void> => new Promise((resolve, reject) => {
    releases.push((err) => (err ? reject(err) : resolve()));
  });
  /** Laisse finir le dernier tour commencé, et tout ce qui s'ensuit sans attente. */
  const release = async (err?: Error): Promise<void> => {
    releases[releases.length - 1](err);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return { work, release, turns: () => releases.length };
};

describe('singleFlight', () => {
  it('un passage demandé pendant un autre part après lui, une seule fois pour plusieurs demandes', async () => {
    const { work, release, turns } = gated();
    const flight = singleFlight(async (takeAgain) => {
      do {
        takeAgain();
        await work();
      } while (takeAgain());
    }, () => undefined);
    expect(flight.running()).toBeNull();
    const first = flight.request();
    expect(flight.request()).toBe(first);
    expect(flight.request()).toBe(first);
    expect(turns()).toBe(1);
    await release();
    expect(turns()).toBe(2);
    expect(flight.running()).toBe(first);
    await release();
    await first;
    expect(turns()).toBe(2);
    expect(flight.running()).toBeNull();
    // Fini : la demande suivante part tout de suite.
    void flight.request();
    expect(turns()).toBe(3);
  });

  it('un passage qui s’arrête pour attendre laisse la demande de côté : elle ne relance rien, et le passage suivant repart de zéro', async () => {
    const { work, release, turns } = gated();
    const seen: boolean[] = [];
    const flight = singleFlight(async (takeAgain) => {
      seen.push(takeAgain());
      await work();
    }, () => undefined);
    // Demandé pendant le premier passage, qui finit sans le lire : le second, neuf, ne le voit pas.
    const first = flight.request();
    void flight.request();
    await release();
    await first;
    expect(turns()).toBe(1);
    const second = flight.request();
    await release();
    await second;
    expect(turns()).toBe(2);
    expect(seen).toEqual([false, false]);
  });

  it('une erreur finit le passage, est dite une fois, et n’empêche pas le suivant', async () => {
    const { work, release, turns } = gated();
    const errors: unknown[] = [];
    const flight = singleFlight(() => work(), (err) => {
      errors.push(err);
    });
    const failure = new Error('réseau');
    const first = flight.request();
    await release(failure);
    await expect(first).resolves.toBeUndefined();
    expect(errors).toEqual([failure]);
    expect(flight.running()).toBeNull();
    void flight.request();
    expect(turns()).toBe(2);
  });
});
