import { describe, expect, it } from 'vitest';
import type { PumpCurveParams, PumpingSeries } from './pumping';
import { meanPumpCurve, pumpCurve, pumpHeartRate, pumpMeanSpeedMs, rankPumpSeries, type PumpCurve } from './pumpingCurves';
import { SPORT_PROFILES } from './sportProfiles';
import type { TrackPoint } from './types';

const P: PumpCurveParams = SPORT_PROFILES.surf.pump!.curves;
const GAP_S = SPORT_PROFILES.surf.maxGapS;

/** Trace dont la vitesse vaut le temps en secondes ÷ 10, à `hz`. */
const track = (seconds: number, hz = 1): TrackPoint[] =>
  Array.from({ length: seconds * hz + 1 }, (_, i) => ({ timeMs: (i / hz) * 1000, smoothedSpeedMs: i / hz / 10 }) as TrackPoint);

/** Série de `strokes` coups espacés de `periodS`, le premier à `firstS`. */
const serie = (n: number, firstS: number, strokes: number, periodS: number, over: Partial<PumpingSeries> = {}): PumpingSeries => {
  const strokesMs = Array.from({ length: strokes }, (_, k) => (firstS + k * periodS) * 1000);
  const startMs = strokesMs[0] - periodS * 500;
  const endMs = strokesMs[strokes - 1] + periodS * 500;
  const durationS = (endMs - startMs) / 1000;
  return {
    n, start: 0, end: 1, startMs, endMs, durationS, distanceM: durationS * 4, flight: 1, strokes, strokesMs,
    strokesPerMin: 60 / periodS, perStrokeM: 4 * periodS, speedBeforeMs: 4, speedAfterMs: 5, ...over,
  };
};

describe('classement des séries', () => {
  const list = [
    serie(1, 10, 11, 1, { distanceM: 40, speedBeforeMs: 5, speedAfterMs: 3 }),
    serie(2, 40, 21, 0.5, { distanceM: 60 }),
    serie(3, 80, 31, 1, { distanceM: 60 }),
  ];

  it('va de la plus grande valeur à la plus petite, la première de la session à égalité', () => {
    expect(rankPumpSeries(list, 'distance').map((s) => s.n)).toEqual([2, 3, 1]);
    expect(rankPumpSeries(list, 'duration').map((s) => s.n)).toEqual([3, 1, 2]);
    expect(rankPumpSeries(list, 'speed').map((s) => s.n)).toEqual([2, 1, 3]);
    expect(rankPumpSeries(list, 'speedGain').map((s) => s.n)).toEqual([2, 3, 1]);
    expect(rankPumpSeries(list, 'cadence').map((s) => s.n)).toEqual([2, 1, 3]);
    expect(list.map((s) => s.n)).toEqual([1, 2, 3]);
  });

  it('la vitesse moyenne est la distance sur la durée', () => {
    expect(pumpMeanSpeedMs({ distanceM: 60, durationS: 12 })).toBe(5);
    expect(pumpMeanSpeedMs({ distanceM: 0, durationS: 0 })).toBe(0);
  });
});

describe('courbes d\'une série', () => {
  const at = (s: number) => Math.round((s + P.beforeS) / P.stepS);

  it('va d\'avant le début à après la fin, la vitesse lue sur la trace, à 1 comme à 5 Hz', () => {
    const s = serie(1, 50.5, 20, 1);
    for (const hz of [1, 5]) {
      const c = pumpCurve(track(200, hz), [], s, P, GAP_S);
      expect(c.speedMs).toHaveLength((20 + P.beforeS + P.afterS) / P.stepS + 1);
      expect(c.speedMs[at(0)]).toBeCloseTo(5, 6);
      expect(c.speedMs[at(20.5)]).toBeCloseTo(7.05, 6);
      expect(c.bpm.every((v) => v === null)).toBe(true);
    }
  });

  it('la cadence se lit pendant la série seulement, et suit un rythme qui change', () => {
    const steady = pumpCurve(track(200), [], serie(1, 50, 21, 0.6), P, GAP_S);
    expect(steady.perMin[at(-1)]).toBeNull();
    expect(steady.perMin[at(14)]).toBeNull();
    const values = steady.perMin.filter((v): v is number => v !== null);
    expect(values).toHaveLength(26);
    for (const v of values) expect(v).toBeCloseTo(100, 6);

    const slowing = [...Array.from({ length: 11 }, (_, k) => 50_000 + k * 500), ...Array.from({ length: 10 }, (_, k) => 56_000 + k * 1000)];
    const c = pumpCurve(track(200), [], { startMs: 49_750, endMs: 65_500, strokesMs: slowing }, P, GAP_S);
    expect(c.perMin[at(0)]).toBeCloseTo(120, 6);
    expect(c.perMin[at(15)]).toBeCloseTo(60, 6);
  });

  it('une série plus courte que la fenêtre garde sa cadence', () => {
    const c = pumpCurve(track(200), [], serie(1, 50, 5, 0.6), P, GAP_S);
    for (const v of c.perMin.filter((x) => x !== null)) expect(v).toBeCloseTo(100, 6);
  });

  it('un trou de la trace, ou ses bouts, ne donnent ni vitesse ni cœur', () => {
    const points = track(100).filter((p) => p.timeMs <= 40_000 || p.timeMs >= 60_000);
    const c = pumpCurve(points, points.map(() => 120), serie(1, 30.5, 5, 1), P, GAP_S);
    expect(c.speedMs[at(5)]).toBeCloseTo(3.5, 6);
    expect(c.speedMs[at(15)]).toBeNull();
    expect(c.bpm[at(15)]).toBeNull();
    expect(c.speedMs[at(32)]).toBeCloseTo(6.2, 6);
    expect(pumpCurve(track(100), [], serie(1, 5.5, 5, 1), P, GAP_S).speedMs[at(-8)]).toBeNull();
    expect(pumpCurve([], [], serie(1, 5.5, 5, 1), P, GAP_S).speedMs.every((v) => v === null)).toBe(true);
  });

  it('le cœur : son plus haut après l\'effort compris, et sa hausse depuis le début', () => {
    const points = track(200);
    const bpm = points.map((p) => (p.timeMs <= 50_000 ? 110 : Math.min(140, 110 + (p.timeMs / 1000 - 50))));
    const c = pumpCurve(points, bpm, serie(1, 50.5, 10, 1), P, GAP_S);
    expect(pumpHeartRate(c, P)).toEqual({ maxBpm: 140, riseBpm: 30 });
    expect(pumpHeartRate(pumpCurve(points, points.map(() => null), serie(1, 50.5, 10, 1), P, GAP_S), P)).toBeNull();
  });
});

describe('moyenne des courbes', () => {
  const curve = (speedMs: (number | null)[], bpm: (number | null)[] = speedMs.map(() => null)): PumpCurve => ({ speedMs, perMin: speedMs, bpm });

  it('se dit là où la moitié des séries au moins ont une valeur', () => {
    const mean = meanPumpCurve([curve([4, 4, null]), curve([6, 6, null]), curve([8, null, null, 9])]);
    expect(mean.speedMs).toEqual([6, 5, null, null]);
    expect(mean.bpm).toEqual([null, null, null, null]);
  });

  it('compte la moitié du cœur sur les séries qui en ont', () => {
    expect(meanPumpCurve([curve([4]), curve([4]), curve([4], [150])]).bpm).toEqual([150]);
  });
});
