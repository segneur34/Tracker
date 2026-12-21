import { describe, expect, it } from 'vitest';
import { indicesInTimeOrder } from './timeOrder';

const HOUR_S = 3600;

/** Dates (ms) de `seconds` secondes à `hz`, la date de chaque point décalée de `shiftS(t)` secondes. */
const dates = (seconds: number, hz: number, shiftS: (t: number) => number): number[] =>
  Array.from({ length: seconds * hz }, (_, k) => Math.round((k / hz + shiftS(k / hz)) * 1000));

/** Rangs de la règle d'avant : tout point daté avant le dernier gardé est écarté. */
const onlyForward = (timesMs: number[]): number[] => {
  const kept: number[] = [];
  timesMs.forEach((ms, i) => {
    if (kept.length === 0 || ms >= timesMs[kept[kept.length - 1]]) kept.push(i);
  });
  return kept;
};

const kept = (timesMs: number[]): number[] => {
  const indices = indicesInTimeOrder(timesMs);
  for (let k = 1; k < indices.length; k++) {
    if (indices[k] <= indices[k - 1] || timesMs[indices[k]] < timesMs[indices[k - 1]]) expect.fail(`ordre rompu au rang ${k}`);
  }
  return indices;
};

/** Tous les rangs sauf ceux dont l'instant répond à `dropped`. */
const allBut = (timesMs: number[], hz: number, dropped: (t: number) => boolean): number[] =>
  timesMs.map((_, i) => i).filter((i) => !dropped(i / hz));

describe('indicesInTimeOrder', () => {
  it('garde tout d\'une trace en ordre, dates égales comprises', () => {
    expect(kept([])).toEqual([]);
    expect(kept([5])).toEqual([0]);
    expect(kept([0, 1, 1, 1, 2, 2])).toEqual([0, 1, 2, 3, 4, 5]);
  });

  for (const hz of [1, 5]) {
    describe(`à ${hz} Hz`, () => {
      const lasts = (t: number, from: number, seconds: number) => t >= from - 1e-9 && t < from + seconds - 1e-9;

      it('un point daté douze heures trop tard : lui seul est écarté', () => {
        const at = (t: number) => Math.abs(t - 300) < 1e-9;
        const times = dates(600, hz, (t) => (at(t) ? 12 * HOUR_S : 0));
        expect(onlyForward(times)).toHaveLength(300 * hz + 1);
        expect(kept(times)).toEqual(allBut(times, hz, at));
      });

      it('une courte suite datée trop tard est écartée, elle seule', () => {
        const at = (t: number) => lasts(t, 300, 5);
        const times = dates(600, hz, (t) => (at(t) ? 12 * HOUR_S : 0));
        expect(kept(times)).toEqual(allBut(times, hz, at));
      });

      it('un premier point daté trop tard est écarté', () => {
        const times = dates(600, hz, (t) => (t === 0 ? 12 * HOUR_S : 0));
        expect(onlyForward(times)).toEqual([0]);
        expect(kept(times)).toEqual(allBut(times, hz, (t) => t === 0));
      });

      it('deux points faux séparés sont écartés, le second plus ou moins tard que le premier', () => {
        for (const second of [6, 12, 18]) {
          const times = dates(600, hz, (t) => (t === 200 ? 12 * HOUR_S : t === 400 ? second * HOUR_S : 0));
          expect(kept(times)).toEqual(allBut(times, hz, (t) => t === 200 || t === 400));
        }
      });

      it('un intrus de quelques secondes seulement est écarté aussi', () => {
        const times = dates(600, hz, (t) => (t === 300 ? 30 : 0));
        expect(kept(times)).toEqual(allBut(times, hz, (t) => t === 300));
      });

      it('une horloge reculée en route garde ce qui a été enregistré avant', () => {
        const times = dates(600, hz, (t) => (t >= 300 ? -100 : 0));
        expect(kept(times)).toEqual(onlyForward(times));
      });

      it('une horloge reculée d\'une heure après un début court garde la suite, la plus longue', () => {
        const times = dates(4300, hz, (t) => (t >= 300 ? -HOUR_S : 0));
        expect(kept(times)).toEqual(allBut(times, hz, (t) => t < 300));
      });

      it('deux morceaux dans le désordre : le plus long reste', () => {
        const shortLast = dates(900, hz, (t) => (t < 600 ? 5 * HOUR_S : 0));
        expect(kept(shortLast)).toEqual(allBut(shortLast, hz, (t) => t >= 600));
        const longLast = dates(900, hz, (t) => (t < 300 ? 5 * HOUR_S : 0));
        expect(kept(longLast)).toEqual(allBut(longLast, hz, (t) => t < 300));
      });

      it('des points datés trop tôt sont écartés, eux seuls', () => {
        const at = (t: number) => t === 100 || lasts(t, 300, 5);
        const times = dates(600, hz, (t) => (at(t) ? -HOUR_S : 0));
        expect(kept(times)).toEqual(allBut(times, hz, at));
      });

      it('une pause d\'une heure n\'est pas un intrus, même suivie d\'un point qui recule', () => {
        const times = dates(600, hz, (t) => (t === 310 ? HOUR_S - 5 : t >= 300 ? HOUR_S : 0));
        expect(kept(times)).toEqual(onlyForward(times));
        expect(kept(times)).toHaveLength(600 * hz - 1);
      });
    });
  }

  it('un intrus à date double, et des dates égales autour de lui', () => {
    expect(kept([0, 1, 1, 90, 90, 1, 2, 2, 3])).toEqual([0, 1, 2, 5, 6, 7, 8]);
  });

  it('à autant de points des deux côtés, le premier gardé l\'emporte (deux points permutés, dernier point trop tardif)', () => {
    expect(kept([0, 2, 1, 3])).toEqual([0, 1, 3]);
    expect(kept([5, 4, 6])).toEqual([0, 2]);
    expect(kept([0, 1, 2, 90])).toEqual([0, 1, 2, 3]);
    expect(kept([0, 1, 90, 2])).toEqual([0, 1, 2]);
  });

  it('reste linéaire quand un point sur deux recule', () => {
    // Un bloc loin devant, puis des dates tantôt loin derrière lui, tantôt juste sous son dernier point.
    const times: number[] = [0];
    for (let k = 0; k < 60_000; k++) times.push(1e9 + k);
    for (let k = 0; k < 60_000; k++) times.push(k % 2 === 0 ? 1 + k : 1e9 + 59_998);
    const start = performance.now();
    kept(times);
    // Quelques millisecondes ; une recherche quadratique prendrait des secondes.
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
