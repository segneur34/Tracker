import { describe, expect, it } from 'vitest';
import { computeKinematics } from '../core/kinematics';
import { kinematicsOptionsOf } from '../core/sessionSpeed';
import { SPORT_PROFILES } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import { msToKnots } from '../core/units';
import { compareWatch } from '../core/watchCompare';
import { gapAxisRange, watchCurves } from '../core/watchView';
import { sampled } from '../test/sampled.fixture';
import { trackToPointData } from './pointData';

const wing = SPORT_PROFILES.wingfoil;
const SPEED_MS = 8;

/** Bord à 8 m/s, avec un trou de 30 s et une reprise de pause ; `lateral` et `extraMs` : ce que l'appareil y ajoute, à `t` secondes. */
const reach = (hz: number, { lateral = () => 0, extraMs = () => 0 }: { lateral?: (t: number) => number; extraMs?: (t: number) => number } = {}): TrackPoint[] => {
  const raw = sampled(900, hz, (t) => ({ eastM: SPEED_MS * t, northM: lateral(t), speedMs: SPEED_MS + extraMs(t) }))
    .map((p, k) => ({ ...p, t: k / hz }))
    .filter(({ t }) => !(t > 200 && t < 230) && !(t > 500 && t < 520))
    .map(({ t, ...p }) => (t === 520 ? { ...p, segmentStart: true as const } : p));
  return computeKinematics(raw, kinematicsOptionsOf(wing, { scaleToSession: true, referenceMs: SPEED_MS }));
};

describe('trackToPointData', () => {
  // La montre se compare sur `track` (SI), les graphes de la voile lisent `trackData` (nœuds) : un indice y désigne le même point.
  it.each([1, 5])('garde les indices de la trace, donc ceux de la montre comparée (%i Hz)', (hz) => {
    const track = reach(hz);
    const trackData = trackToPointData(track);
    expect(trackData).toHaveLength(track.length);
    trackData.forEach((p, i) => {
      expect([p.timeMs, p.lat, p.lon, p.segmentStart]).toEqual([track[i].timeMs, track[i].lat, track[i].lon, track[i].segmentStart]);
      expect(p.smoothedSpeed).toBe(msToKnots(track[i].smoothedSpeedMs));
    });

    // Montre : 40 m sur le côté de 300 à 360 s, 3 m/s de trop de 700 à 760 s.
    const watch = reach(1, { lateral: (t) => (t >= 300 && t < 360 ? 40 : 0), extraMs: (t) => (t >= 700 && t < 760 ? 3 : 0) });
    const comparison = compareWatch(track, [watch], wing, { threshold: wing.defaultActiveThreshold })!;
    const curves = watchCurves(comparison, wing, 0);
    expect(curves.speedMs).toHaveLength(trackData.length);
    const minutes = trackData.map((p) => (p.timeMs - trackData[0].timeMs) / 60_000);
    const at = (s: number) => minutes.findIndex((m) => m * 60 >= s);
    expect(msToKnots(curves.speedMs[at(730)]!) - trackData[at(730)].smoothedSpeed).toBeCloseTo(msToKnots(3), 6);
    expect(msToKnots(curves.speedMs[at(650)]!)).toBeCloseTo(trackData[at(650)].smoothedSpeed, 6);

    // Les écarts tombent, sur l'axe des graphes, aux minutes où ils ont eu lieu, à un point près (leurs bornes sont interpolées).
    expect(comparison.gaps.map((g) => g.kind)).toEqual(['trace', 'vitesse']);
    comparison.gaps.forEach((gap, k) => {
      const { min, max } = gapAxisRange(minutes, gap);
      expect(Math.abs(min * 60 - (gap.startMs - trackData[0].timeMs) / 1000)).toBeLessThanOrEqual(1 / hz);
      expect(Math.abs(max * 60 - (gap.endMs - trackData[0].timeMs) / 1000)).toBeLessThanOrEqual(1 / hz);
      expect(Math.abs(min * 60 - [300, 700][k])).toBeLessThan(6);
    });
  });
});
