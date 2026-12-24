import { describe, expect, it } from 'vitest';
import { computeKinematics } from './kinematics';
import { kinematicsOptionsOf } from './sessionSpeed';
import { SPORT_PROFILES } from './sportProfiles';
import type { TrackPoint } from './types';
import { alignWatch } from './watchCompare';
import { GAP_MARGIN_SHARE, commonMeans, gapAxisRange, gapPoints, nextGapIndex, watchCurves } from './watchView';
import { sampled } from '../test/sampled.fixture';

const running = SPORT_PROFILES.running;

/** Course à 3 m/s, puis à 4 dès `faster`, à `hz` points par seconde ; FC de 140, puis 160. */
const run = (hz: number, to = 600, faster = 300): TrackPoint[] =>
  computeKinematics(
    sampled(to, hz, (t) => ({ eastM: 3 * t + Math.max(0, t - faster), northM: 0, speedMs: t < faster ? 3 : 4 }))
      .map((p, k) => ({ ...p, hr: k / hz < faster ? 140 : 160 })),
    kinematicsOptionsOf(running, { scaleToSession: false, referenceMs: 0 })
  );

describe('nextGapIndex', () => {
  it('part du premier, avance d\'un, s\'arrête aux deux bouts', () => {
    expect(nextGapIndex(3, -1, 1)).toBe(0);
    expect(nextGapIndex(3, 0, 1)).toBe(1);
    expect(nextGapIndex(3, 2, 1)).toBeNull();
    expect(nextGapIndex(3, 1, -1)).toBe(0);
    expect(nextGapIndex(3, 0, -1)).toBeNull();
    expect(nextGapIndex(3, -1, -1)).toBeNull();
  });

  it('ne mène nulle part sans écart', () => {
    expect(nextGapIndex(0, -1, 1)).toBeNull();
    expect(nextGapIndex(0, -1, -1)).toBeNull();
  });
});

describe('place d\'un écart', () => {
  it('garde ses bornes, ou prend les voisins d\'un point seul, sans sortir de la trace', () => {
    expect(gapPoints({ startIndex: 4, endIndex: 9 }, 20)).toEqual([4, 9]);
    expect(gapPoints({ startIndex: 4, endIndex: 4 }, 20)).toEqual([3, 5]);
    expect(gapPoints({ startIndex: 0, endIndex: 0 }, 20)).toEqual([0, 1]);
    expect(gapPoints({ startIndex: 19, endIndex: 19 }, 20)).toEqual([18, 19]);
  });

  it('se lit sur l\'axe du graphe, avec sa marge de chaque côté', () => {
    const axis = [0, 10, 20, 30, 40, 50];
    expect(gapAxisRange(axis, { startIndex: 1, endIndex: 3 })).toEqual({ min: 10, max: 30 });
    const wide = gapAxisRange(axis, { startIndex: 1, endIndex: 3 }, GAP_MARGIN_SHARE);
    expect(wide.min).toBeCloseTo(3, 9);
    expect(wide.max).toBeCloseTo(37, 9);
  });
});

describe('watchCurves', () => {
  it('rend une valeur par point du téléphone, la même à 1 Hz et à 5 Hz', () => {
    const phone = run(1);
    const [slow, fast] = [1, 5].map((hz) => {
      const watchTrack = run(hz);
      return watchCurves({ watchTrack, alignment: alignWatch(phone, watchTrack, running.maxGapS) }, running, 10);
    });
    expect(slow.speedMs).toHaveLength(phone.length);
    for (const i of [60, 200, 400, 550]) {
      expect(slow.speedMs[i]).toBeCloseTo(i < 300 ? 3 : 4, 1);
      expect(fast.speedMs[i]).toBeCloseTo(slow.speedMs[i]!, 1);
      expect(slow.bpm[i]).toBeCloseTo(i < 300 ? 140 : 160, 0);
      expect(fast.bpm[i]).toBeCloseTo(slow.bpm[i]!, 0);
    }
  });

  it('se tait là où la montre n\'a rien : hors de sa trace', () => {
    const phone = run(1);
    const watchTrack = run(1).slice(100, 400);
    const { speedMs, bpm } = watchCurves({ watchTrack, alignment: alignWatch(phone, watchTrack, running.maxGapS) }, running, 10);
    for (const i of [0, 99, 400, 599]) expect([speedMs[i], bpm[i]]).toEqual([null, null]);
    expect(speedMs[100]).not.toBeNull();
    expect(speedMs[399]).not.toBeNull();
  });
});

describe('commonMeans', () => {
  const points = (hz: number, n: number, pauseAt = -1) =>
    Array.from({ length: n * hz + 1 }, (_, i) => ({ timeMs: (i * 1000) / hz, ...(i === pauseAt ? { segmentStart: true as const } : {}) }));

  it('pondère par le temps : le même résultat à 1 Hz et à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const track = points(hz, 100);
      const ramp = track.map((p) => p.timeMs / 1000);
      const [a, b] = commonMeans(track, [ramp, ramp.map((v) => 2 * v)], 0, track.length - 1, 10)!;
      expect(a).toBeCloseTo(50, 9);
      expect(b).toBeCloseTo(100, 9);
    }
  });

  it('ne compte que la plage, et que les instants où toutes ont une valeur', () => {
    const track = points(1, 10);
    const a = track.map((_, i) => (i < 5 ? 10 : 20));
    const b = track.map((_, i) => (i < 5 ? null : 1));
    expect(commonMeans(track, [a, b], 0, 10, 10)).toEqual([20, 1]);
    expect(commonMeans(track, [a], 0, 4, 10)).toEqual([10]);
    expect(commonMeans(track, [a, b], 0, 4, 10)).toBeNull();
  });

  it('saute une pause et un trou trop long ; rien sur un seul point', () => {
    const paused = points(1, 4, 2);
    expect(commonMeans(paused, [[0, 0, 100, 100, 100]], 0, 4, 10)).toEqual([200 / 3]);
    const holed = [{ timeMs: 0 }, { timeMs: 1000 }, { timeMs: 60_000 }, { timeMs: 61_000 }];
    expect(commonMeans(holed, [[1, 1, 3, 3]], 0, 3, 10)).toEqual([2]);
    expect(commonMeans(holed, [[1, 1, 3, 3]], 2, 2, 10)).toBeNull();
  });
});
