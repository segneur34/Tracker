import { describe, expect, it } from 'vitest';
import { kmhToMs } from '../core/units';
import { runningDurationS } from '../planning/duration';
import { LEARNED_PACE_RULES, learnedPace, type LearnedPaceSummary } from './learnedPace';

const DAY = 86_400_000;

/** Course du jour `day`, courue à `kmh` en km-effort : 8 km en mouvement et 200 m de D+ d'office. */
const run = (day: number, kmh: number, over: Partial<LearnedPaceSummary> = {}): LearnedPaceSummary => {
  const movingDistanceM = 8000;
  const elevationGainM = 200;
  return {
    startMs: day * DAY, distanceM: 8100, movingDistanceM, elevationGainM,
    movingTimeS: (movingDistanceM + 10 * elevationGainM) / kmhToMs(kmh), ...over,
  };
};

const days = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

describe('learnedPace', () => {
  it('cinq courses à vitesse connue : cette vitesse, montée comprise', () => {
    const pace = learnedPace(days(5).map((d) => run(d, 9.8)));
    expect(pace.count).toBe(5);
    expect(pace.speedMs).toBeCloseTo(kmhToMs(9.8), 9);
    // Le même km-effort que le temps estimé : refaire une de ces courses donne le temps qu'elle a pris.
    const again = runningDurationS({ distanceM: 8000, gainM: 200 }, { flatSpeedMs: pace.speedMs!, climbFactor: 10 });
    expect(again).toBeCloseTo(run(1, 9.8).movingTimeS!, 6);
  });

  it('quatre courses : pas de vitesse, leur nombre', () => {
    expect(learnedPace(days(4).map((d) => run(d, 9.8)))).toEqual({ speedMs: null, count: 4 });
    expect(learnedPace([])).toEqual({ speedMs: null, count: 0 });
  });

  it('une course aberrante : la médiane tient', () => {
    const pace = learnedPace([...days(6).map((d) => run(d, 10)), run(7, 40)]);
    expect(pace.speedMs).toBeCloseTo(kmhToMs(10), 9);
  });

  it('les dix dernières seulement, quel que soit l’ordre reçu', () => {
    const sessions = [...days(20).map((d) => run(d, 6)), ...days(10).map((d) => run(100 + d, 11))];
    expect(learnedPace(sessions)).toEqual(learnedPace([...sessions].reverse()));
    expect(learnedPace(sessions).count).toBe(LEARNED_PACE_RULES.maxSessions);
    expect(learnedPace(sessions).speedMs).toBeCloseTo(kmhToMs(11), 9);
  });

  it('écartées : sans D+ connu, sous 2 km, sans distance ou temps en mouvement', () => {
    const good = days(4).map((d) => run(d, 10));
    for (const bad of [
      run(9, 10, { elevationGainM: null }),
      run(9, 10, { distanceM: 1999 }),
      run(9, 10, { movingDistanceM: undefined }),
      run(9, 10, { movingDistanceM: null }),
      run(9, 10, { movingTimeS: null }),
      run(9, 10, { movingTimeS: 0 }),
    ]) expect(learnedPace([...good, bad])).toEqual({ speedMs: null, count: 4 });
    // Un D+ nul est connu : la sortie compte.
    expect(learnedPace([...good, run(9, 10, { elevationGainM: 0, distanceM: 2000 })]).count).toBe(5);
  });

  it('vitesse hors de la plage d’une saisie : aucune', () => {
    expect(learnedPace(days(5).map((d) => run(d, 1)))).toEqual({ speedMs: null, count: 5 });
  });
});
