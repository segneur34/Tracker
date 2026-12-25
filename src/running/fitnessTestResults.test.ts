import { describe, expect, it } from 'vitest';
import { smoothHeartRate, timeSpanHeartRate } from '../core/heartRate';
import type { TrackPoint } from '../core/types';
import { kmhToMs, msToKmh } from '../core/units';
import { FITNESS_TESTS, type SessionTest } from '../recording/fitnessTest';
import { effortTestResults, fitnessTestResults, summaryOfEffort, summaryOfTest } from './fitnessTestResults';
import { flatEquivalentFactor } from '../core/aerobicCost';

const PROTOCOL = FITNESS_TESTS['fc-max'];
const T0 = Date.UTC(2026, 9, 24, 8, 0, 0);

/** Même scénario que `fitnessTest.test.ts` : 6 paliers tenus depuis 6 km/h, le 7e lâché, récupération. */
const at = (t: number): { kmh: number; hr: number } => {
  if (t < 480) return { kmh: 6, hr: 84 };
  if (t < 870) return { kmh: 6 + 0.6 * Math.min(5, Math.floor((t - 480) / 60)), hr: 84 + ((180 - 84) * (t - 480)) / 390 };
  const r = t - 870;
  return { kmh: 4, hr: r <= 60 ? 180 - (30 * r) / 60 : 150 - (10 * (r - 60)) / 60 };
};

const track = (hz: number): TrackPoint[] => {
  const out: TrackPoint[] = [];
  for (let k = 0; k <= 1000 * hz; k++) {
    const t = k / hz;
    const { kmh, hr } = at(t);
    const timeMs = T0 + Math.round(t * 1000);
    out.push({
      lat: 45, lon: 3, time: new Date(timeMs), timeMs, hr, speedMs: kmhToMs(kmh), smoothedSpeedMs: kmhToMs(kmh), bearing: 0, speedSource: 'doppler',
    });
  }
  return out;
};

const steps = Array.from({ length: 7 }, (_, k) => ({ startMs: T0 + (480 + 60 * k) * 1000, targetMs: kmhToMs(6 + 0.6 * k) }));

const TEST: SessionTest = {
  protocol: 'fc-max',
  version: 1,
  settings: { warmupS: 480, age: 35, ageSource: 'defaut', lowBpm: 110, highBpm: 147, zoneMethod: 'max' },
  startMs: T0,
  rampStartMs: T0 + 480_000,
  v0Ms: kmhToMs(6),
  steps,
  rampEndMs: T0 + 870_000,
  dropMs: T0 + 850_000,
  endReason: 'auto',
  endMs: T0 + 990_000,
  signals: [],
};

describe('fitnessTestResults', () => {
  it('FC max, dernier palier tenu, récupération, à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const r = fitnessTestResults(track(hz), TEST, PROTOCOL);
      expect(r.hrMaxBpm).toBeGreaterThanOrEqual(178);
      expect(r.hrMaxBpm).toBeLessThanOrEqual(180);
      expect(r.stepsHeld).toBe(6);
      expect(msToKmh(r.lastStepSpeedMs!)).toBeCloseTo(9, 6);
      expect(msToKmh(r.maxSpeedMs!)).toBeCloseTo(9, 1);
      expect(r.rampS).toBe(370);
      expect(r.hrAfterBpm).toBeGreaterThanOrEqual(149);
      expect(r.hrAfterBpm).toBeLessThanOrEqual(151);
      expect(r.hrDropBpm).toBeGreaterThanOrEqual(27);
      expect(r.hrDropBpm).toBeLessThanOrEqual(31);
      expect(r.warmupAvgBpm).toBe(84);
    }
  });

  it('un palier lâché avant le début du suivant ne compte pas', () => {
    const r = fitnessTestResults(track(1), { ...TEST, dropMs: T0 + 830_000 }, PROTOCOL);
    expect(r.stepsHeld).toBe(5);
    expect(msToKmh(r.lastStepSpeedMs!)).toBeCloseTo(8.4, 6);
  });

  it('test arrêté pendant l’échauffement : rien de la rampe', () => {
    const r = fitnessTestResults(track(1), { ...TEST, rampStartMs: null, v0Ms: null, steps: [], rampEndMs: null, dropMs: null, endMs: null }, PROTOCOL);
    expect(r.stepsHeld).toBe(0);
    expect(r.lastStepSpeedMs).toBeNull();
    expect(r.maxSpeedMs).toBeNull();
    expect(r.hrAfterBpm).toBeNull();
  });

  it('la FC max n\'est jamais prise avant le début du test', () => {
    // 195 pendant la première minute, 120 ensuite ; le test part à 100 s.
    for (const hz of [1, 5]) {
      const points = track(hz).map((p) => ({ ...p, hr: p.timeMs < T0 + 60_000 ? 195 : 120 }));
      expect(fitnessTestResults(points, { ...TEST, startMs: T0 + 100_000 }, PROTOCOL).hrMaxBpm).toBe(120);
    }
  });

  it('FC max tenue : un pic faux de 8 s du poignet n\'y entre pas, ni une FC d\'avant le test (lot 341)', () => {
    for (const hz of [1, 5]) {
      const points = track(hz).map((p) => {
        const t = (p.timeMs - T0) / 1000;
        return { ...p, hr: t < 60 ? 210 : t >= 200 && t < 208 ? 205 : p.hr };
      });
      const r = fitnessTestResults(points, { ...TEST, startMs: T0 + 100_000 }, PROTOCOL);
      expect(r.hrMaxBpm).toBeGreaterThan(195);
      // Sommet à 180 : 0,25 battement par seconde en montant, 0,5 en descendant ; tenu 10 s à 178,3.
      expect(r.hrHeldBpm).toBe(178);
      expect(summaryOfTest(r)).toMatchObject({ hrHeldBpm: 178 });
    }
    const without = fitnessTestResults(track(1).map((p) => ({ ...p, hr: undefined })), TEST, PROTOCOL);
    expect(without.hrHeldBpm).toBeNull();
    expect(summaryOfTest(without)).not.toHaveProperty('hrHeldBpm');
  });

  it('enregistrement arrêté 46 s après la rampe : pas de récupération à 60 s', () => {
    // Rampe finie à 870 s, dernier point à 916 s : 14 s avant la lecture de 930 s.
    for (const hz of [1, 5]) {
      const points = track(hz).filter((p) => p.timeMs <= T0 + 916_000);
      const r = fitnessTestResults(points, { ...TEST, endMs: null }, PROTOCOL);
      expect(r.hrAtRampEndBpm).not.toBeNull();
      expect(r.hrAfterBpm).toBeNull();
      expect(r.hrDropBpm).toBeNull();
    }
  });

  it('summaryOfTest garde la FC max, le palier et leur nombre', () => {
    const summary = summaryOfTest(fitnessTestResults(track(1), TEST, PROTOCOL));
    expect(summary?.steps).toBe(6);
    expect(summaryOfTest({ ...fitnessTestResults(track(1), TEST, PROTOCOL), hrMaxBpm: null, stepsHeld: 0 })).toBeNull();
  });
});

describe('FC moyenne de l’échauffement', () => {
  /** Échauffement à 80 bpm puis 100 bpm, points serrés (`denseHz`) puis espacés de `sparseS`, la suite comme `track`. */
  const irregular = (denseHz: number, sparseS: number): TrackPoint[] => {
    const times: number[] = [];
    for (let t = 0; t < 240; t += 1 / denseHz) times.push(t);
    for (let t = 240; t < 480; t += sparseS) times.push(t);
    for (let t = 480; t <= 1000; t++) times.push(t);
    return times.map((t) => {
      const timeMs = T0 + Math.round(t * 1000);
      const { kmh, hr } = at(t);
      const v = kmhToMs(kmh);
      return {
        lat: 45, lon: 3, time: new Date(timeMs), timeMs, hr: t < 240 ? 80 : t < 480 ? 100 : hr,
        speedMs: v, smoothedSpeedMs: v, bearing: 0, speedSource: 'doppler',
      };
    });
  };

  it('pondérée par le temps : la même à cadence régulière et irrégulière (règle 2)', () => {
    const regular = fitnessTestResults(irregular(1, 1), TEST, PROTOCOL).warmupAvgBpm!;
    const uneven = fitnessTestResults(irregular(5, 4), TEST, PROTOCOL).warmupAvgBpm!;
    expect(Math.abs(regular - 90)).toBeLessThanOrEqual(1);
    expect(Math.abs(uneven - regular)).toBeLessThanOrEqual(1);
  });

  it('une pause pendant l’échauffement ne compte pas, à 1 Hz comme à 5 Hz : la règle de l’onglet cardio', () => {
    for (const hz of [1, 5]) {
      // Cinq pauses de 9 s (plus que `fixGapS`), chacune entre deux points à 150 bpm sur un échauffement à 84.
      const paused = track(hz).filter((p) => {
        const t = (p.timeMs - T0) / 1000;
        return !(t < 450 && t % 90 > 80 && t % 90 < 89);
      }).map((p) => {
        const t = (p.timeMs - T0) / 1000;
        return t < 450 && (t % 90 === 80 || t % 90 === 89) ? { ...p, hr: 150, ...(t % 90 === 89 ? { segmentStart: true as const } : {}) } : p;
      });
      const smoothed = smoothHeartRate(paused, PROTOCOL.resultHrSmoothS, PROTOCOL.fixGapS);
      const cardio = timeSpanHeartRate(paused, smoothed, T0, TEST.rampStartMs!, PROTOCOL.fixGapS, 0)!.avgBpm;
      expect(fitnessTestResults(paused, TEST, PROTOCOL).warmupAvgBpm).toBe(cardio);
    }
  });
});

describe('effortTestResults : test de VO2max (263b)', () => {
  const VO2 = FITNESS_TESTS.vo2max;
  /** 8 min d'échauffement à 9 km/h, puis l'effort à `kmh`, jusqu'à `endS` ; `pause` : secondes sans point, la première d'après en reprise. */
  const effortTrack = (hz: number, kmh: number, endS: number, pause: [number, number] | null = null, hr = true): TrackPoint[] => {
    const out: TrackPoint[] = [];
    for (let k = 0; k <= endS * hz; k++) {
      const t = k / hz;
      if (pause && t > pause[0] && t < pause[1]) continue;
      const v = kmhToMs(t < 480 ? 9 : kmh);
      const timeMs = T0 + Math.round(t * 1000);
      out.push({
        lat: 45, lon: 3, time: new Date(timeMs), timeMs, ...(hr ? { hr: t < 480 ? 130 : 175 } : {}), speedMs: v, smoothedSpeedMs: v, bearing: 0,
        speedSource: 'doppler', ...(pause && t === pause[1] ? { segmentStart: true as const } : {}),
      });
    }
    return out;
  };
  const vo2Test = (effortS: number, endS: number, extra: Partial<SessionTest> = {}): SessionTest => ({
    protocol: 'vo2max', version: 1,
    settings: { warmupS: 480, age: 35, ageSource: 'defaut', lowBpm: 110, highBpm: 147, zoneMethod: 'max', effortS },
    startMs: T0, rampStartMs: null, v0Ms: null, steps: [], rampEndMs: null, dropMs: null,
    endReason: 'auto', endMs: T0 + endS * 1000, signals: [], effortStartMs: T0 + 480_000, effortEndMs: T0 + endS * 1000,
    ...extra,
  });

  it('1500 m en 6 min : VO2max 52,5 (Léger), à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const r = effortTestResults(effortTrack(hz, 15, 900), vo2Test(360, 840), VO2, []);
      expect(r.complete).toBe(true);
      expect(r.name).toBe('demi-Cooper');
      expect(r.distanceM).toBeCloseTo(1500, 6);
      expect(r.flatDistanceM).toBeCloseTo(1500, 6);
      expect(r.vo2).toBeCloseTo(52.5, 6);
      expect(msToKmh(r.flatSpeedMs!)).toBeCloseTo(15, 6);
      expect(r.climbM).toBeNull();
      expect(r.hilly).toBe(false);
      expect(r.hrMaxBpm).toBe(175);
      expect(r.hrAvgBpm).toBe(175);
      expect(r.warmupAvgBpm).toBe(130);
      expect(summaryOfEffort('vo2max', r)).toEqual({
        hrMaxBpm: 175, hrHeldBpm: 175, lastStepSpeedMs: null, steps: 0, protocol: 'vo2max', effortS: 360, effortM: 1500, vo2: 52.5, climbM: null, hilly: false,
      });
    }
  });

  it('2400 m en 12 min : VO2max 42,4 (Cooper)', () => {
    const r = effortTestResults(effortTrack(1, 12, 1300), vo2Test(720, 1200), VO2, []);
    expect(r.name).toBe('Cooper');
    expect(r.distanceM).toBeCloseTo(2400, 6);
    expect(r.vo2).toBeCloseTo(42.4, 1);
  });

  it('une pause ne compte pas : la fin repoussée, la même distance', () => {
    for (const hz of [1, 5]) {
      const r = effortTestResults(effortTrack(hz, 15, 900, [600, 630]), vo2Test(360, 870), VO2, []);
      expect(r.distanceM).toBeCloseTo(1500, 6);
      expect(r.vo2).toBeCloseTo(52.5, 6);
    }
  });

  it('effort interrompu : la distance faite, pas de VO2max ; pas parti : rien', () => {
    const cut = effortTestResults(effortTrack(1, 15, 700), vo2Test(360, 700, { endReason: 'arret', endMs: null, effortEndMs: T0 + 700_000 }), VO2, []);
    expect(cut.complete).toBe(false);
    expect(cut.doneS).toBeCloseTo(220, 6);
    expect(cut.vo2).toBeNull();
    expect(summaryOfEffort('vo2max', cut)?.vo2).toBeNull();
    const none = effortTestResults(effortTrack(1, 9, 300), vo2Test(360, 300, { endReason: 'arret', endMs: null, effortStartMs: null, effortEndMs: null }), VO2, []);
    expect(none.distanceM).toBeNull();
    expect(none.vo2).toBeNull();
    expect(summaryOfEffort('vo2max', none)).toBeNull();
  });

  it('une montre qui écrit 255 en décrochant ne tire ni l’échauffement ni l’effort, à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const dropped = effortTrack(hz, 15, 900).map((p) => {
        const t = (p.timeMs - T0) / 1000;
        return (t >= 200 && t < 220) || (t >= 600 && t < 620) ? { ...p, hr: 255 } : p;
      });
      const r = effortTestResults(dropped, vo2Test(360, 840), VO2, []);
      expect(r.warmupAvgBpm).toBe(130);
      expect(r.hrAvgBpm).toBe(175);
      expect(r.hrMaxBpm).toBe(175);
    }
  });

  it('sans ceinture, le résultat est gardé', () => {
    const r = effortTestResults(effortTrack(1, 15, 900, null, false), vo2Test(360, 840), VO2, []);
    expect(r.hrMaxBpm).toBeNull();
    expect(summaryOfEffort('vo2max', r)).toMatchObject({ vo2: 52.5, hrMaxBpm: null });
  });

  it('en côte, la distance est ramenée au plat et le terrain dit vallonné ; sur le plat mesuré, rien', () => {
    for (const hz of [1, 5]) {
      const track = effortTrack(hz, 12, 900);
      const up = effortTestResults(track, vo2Test(360, 840), VO2, track.map(() => 0.05));
      expect(up.distanceM).toBeCloseTo(1200, 6);
      expect(up.flatDistanceM).toBeCloseTo(1200 * flatEquivalentFactor(0.05), 6);
      expect(up.vo2).toBeGreaterThan(3.5 * 12);
      expect(up.climbM).toBeCloseTo(60, 6);
      expect(up.hilly).toBe(true);
      const flat = effortTestResults(track, vo2Test(360, 840), VO2, track.map(() => 0));
      expect(flat.climbM).toBe(0);
      expect(flat.hilly).toBe(false);
    }
  });
});
