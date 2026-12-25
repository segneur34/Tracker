import { describe, expect, it } from 'vitest';
import { bandIndex } from './basics';
import {
  banisterTrimp, efficiencyBlocks, estimateHrMax, heartRateDrift, heartRateHistogram, heartRateStats, heartRateThresholds, heartRateZonePaths, heartRateZones,
  heldMaxBpm, histogramZoneTimes, isValidThresholds, isValidZoneBounds, resumeHeartRateSums, smoothHeartRate, spanHeartRate, timeInZones, timeSpanHeartRate, trimpBasis, trimpPerMinute,
  type HeartRatePoint, type HeartRateSumsState,
} from './heartRate';
import { SPORT_PROFILES } from './sportProfiles';

const P = SPORT_PROFILES.running.heartRate;
const T0 = Date.UTC(2026, 9, 15, 10, 0, 0);

/** Points à `hz` par seconde, de `startS` à `endS` exclu, FC `hrAt(t)` (`undefined` : sans mesure). */
const series = (startS: number, endS: number, hz: number, hrAt: (t: number) => number | undefined): HeartRatePoint[] => {
  const out: HeartRatePoint[] = [];
  for (let k = Math.round(startS * hz); k < Math.round(endS * hz); k++) {
    const t = k / hz;
    out.push({ timeMs: T0 + t * 1000, hr: hrAt(t) });
  }
  return out;
};

const analyze = (points: HeartRatePoint[]) => smoothHeartRate(points, P.smoothS, P.gapS);

describe('smoothHeartRate', () => {
  it('laisse vides les points sans FC ou à FC impossible', () => {
    const points = series(0, 5, 1, (t) => (t === 2 ? undefined : t === 3 ? 300 : 120));
    const smoothed = analyze(points);
    expect(smoothed[2]).toBeNull();
    expect(smoothed[3]).toBeNull();
    expect(smoothed[0]).toBe(120);
  });

  it('écarte un pic isolé du maximum', () => {
    const points = series(0, 120, 1, (t) => (t === 60 ? 200 : 130));
    const stats = heartRateStats(points, analyze(points), P.gapS)!;
    expect(stats.maxBpm).toBeLessThan(150);
  });
});

describe('heldMaxBpm : plus haute FC tenue 10 s, la FC max du poignet (lot 341)', () => {
  const held = (points: HeartRatePoint[]) => heldMaxBpm(points, P.wristHoldS, P.gapS);
  /** 180 bpm, avec une bosse à 205 de `s` secondes. */
  const bump = (s: number, hz: number) => series(0, 300, hz, (t) => (t >= 100 && t < 100 + s ? 205 : 180));

  it.each([1, 5])('une bosse de 3 s ou de 8 s à 205 n\'y entre pas, une de 12 s si (%i Hz)', (hz) => {
    expect(held(bump(3, hz))).toBe(180);
    expect(held(bump(8, hz))).toBe(180);
    expect(held(bump(12, hz))).toBe(205);
  });

  it('une montée régulière : la même à 1 Hz et à 5 Hz, le seuil franchi entre deux mesures', () => {
    // Sommet en pointe à 200 : un demi-battement par seconde de chaque côté, tenu 10 s à 197,5.
    const peak = (hz: number) => series(0, 200, hz, (t) => 200 - Math.abs(t - 100) / 2);
    expect(held(peak(1))).toBe(197);
    expect(held(peak(5))).toBe(197);
  });

  it('GPS à 5 Hz, FC à 1 Hz : les points sans FC sont sautés', () => {
    expect(held(series(0, 60, 5, (t) => (Number.isInteger(t) ? 170 : undefined)))).toBe(170);
  });

  it('un trou coupe la suite ; rien de tenu, ou sans FC : null', () => {
    // Deux fois 6 s à 190 de part et d'autre d'un trou de 20 s : 12 s en tout, mais pas de suite.
    const cut = [...series(0, 60, 1, () => 150), ...series(60, 67, 1, () => 190), ...series(87, 94, 1, () => 190), ...series(94, 160, 1, () => 150)];
    expect(held(cut)).toBeLessThan(190);
    expect(held(series(0, 8, 1, () => 150))).toBeNull();
    expect(held(series(0, 60, 1, () => undefined))).toBeNull();
    expect(held([])).toBeNull();
  });

  it('la durée est un paramètre', () => {
    expect(heldMaxBpm(bump(8, 1), 5, P.gapS)).toBe(205);
  });
});

describe('heartRateStats', () => {
  it('pondère par le temps et ne compte pas les trous', () => {
    // 100 s à 120, trou de 60 s, 100 s à 160.
    const points = [...series(0, 100, 1, () => 120), ...series(160, 260, 1, () => 160)];
    const stats = heartRateStats(points, analyze(points), P.gapS)!;
    expect(stats.coveredS).toBe(198);
    expect(stats.avgBpm).toBeCloseTo(140, 0);
    expect(stats.maxBpm).toBe(160);
  });

  it('rend null sans FC', () => {
    const points = series(0, 100, 1, () => undefined);
    expect(heartRateStats(points, analyze(points), P.gapS)).toBeNull();
  });

  it('donne le même résultat à 1 Hz et à 5 Hz', () => {
    const hrAt = (t: number) => 120 + 40 * Math.sin(t / 60);
    const a = series(0, 1200, 1, hrAt);
    const b = series(0, 1200, 5, hrAt);
    const sa = heartRateStats(a, analyze(a), P.gapS)!;
    const sb = heartRateStats(b, analyze(b), P.gapS)!;
    expect(sb.avgBpm).toBeCloseTo(sa.avgBpm, 0);
    expect(Math.abs(sb.maxBpm - sa.maxBpm)).toBeLessThanOrEqual(1);
    expect(Math.abs(sb.coveredS - sa.coveredS)).toBeLessThanOrEqual(1);
  });

  it('compte une FC écrite sur un point sur cinq, GPS à 5 Hz (A-B11)', () => {
    // FC à 1 Hz sur une trace à 5 Hz : 300 s à 130, puis 300 s à 150.
    const hrAt = (t: number) => (Math.abs(t - Math.round(t)) < 1e-9 ? (t < 300 ? 130 : 150) : undefined);
    const points = series(0, 600, 5, hrAt);
    const smoothed = analyze(points);
    const stats = heartRateStats(points, smoothed, P.gapS)!;
    expect(stats).not.toBeNull();
    expect(stats.avgBpm).toBeCloseTo(140, 0);
    expect(stats.coveredS).toBeCloseTo(599, 5);
    // Comme si tous les points avaient leur FC, une fois sur cinq.
    const dense = series(0, 600, 1, (t) => (t < 300 ? 130 : 150));
    expect(stats.avgBpm).toBeCloseTo(heartRateStats(dense, analyze(dense), P.gapS)!.avgBpm, 5);
    expect(timeInZones(points, smoothed, [100, 120, 140, 160, 180], P.gapS).reduce((a, b) => a + b, 0)).toBeCloseTo(599, 5);
  });
});

describe('heartRateThresholds', () => {
  const model = P.zoneModel;

  it('prend 70 et 85 % de la réserve cardiaque quand FC max et FC de repos sont connues', () => {
    expect(heartRateThresholds({ hrMax: 190, hrRest: 50 }, 40, model)).toMatchObject({ s1: 148, s2: 169, method: 'reserve', estimated: false });
  });

  it('prend 78 et 89 % de la FC max sans FC de repos', () => {
    expect(heartRateThresholds({ hrMax: 190, hrRest: null }, null, model)).toMatchObject({ s1: 148, s2: 169, method: 'max' });
    expect(heartRateThresholds({ hrMax: 200, hrRest: null }, null, model)).toMatchObject({ s1: 156, s2: 178 });
  });

  it("estime la FC max par l'âge et le dit", () => {
    const t = heartRateThresholds({ hrMax: null, hrRest: null }, 40, model)!;
    expect(t.hrMax).toBe(estimateHrMax(40));
    expect(t.hrMax).toBe(180);
    expect(t.estimated).toBe(true);
  });

  it('préfère des seuils saisis valides, ignore les autres', () => {
    expect(heartRateThresholds({ hrMax: 190, hrRest: 50, hrThresholds: [150, 172] }, null, model)).toMatchObject({ s1: 150, s2: 172, method: 'saisis' });
    expect(heartRateThresholds({ hrMax: 190, hrRest: 50, hrThresholds: [172, 150] }, null, model)!.method).toBe('reserve');
    expect(isValidThresholds([150])).toBe(false);
  });

  it("reprend des zones saisies avant les seuils : S1 au début de Z3, S2 d'après Z4", () => {
    const t = heartRateThresholds({ hrMax: 190, hrRest: 50, hrZones: [110, 130, 145, 160, 172] }, null, model)!;
    expect(t).toMatchObject({ method: 'saisis', s1: 145, s2: Math.round(145 + 15 / 0.68) });
    expect(heartRateThresholds({ hrMax: 190, hrRest: 50, hrZones: [110, 100, 145, 160, 172] }, null, model)!.method).toBe('reserve');
    expect(isValidZoneBounds([110, 130, 145, 160])).toBe(false);
  });

  it('rend null sans seuils saisis, FC max ni âge', () => {
    expect(heartRateThresholds({ hrMax: null, hrRest: 50 }, null, model)).toBeNull();
  });
});

describe('heartRateZones', () => {
  const model = P.zoneModel;

  it('cale les zones sur S1 et S2 : Z3 à S1, Z4 aux deux tiers, Z5 au-dessus de S2', () => {
    const zones = heartRateZones({ hrMax: 190, hrRest: 50 }, 40, model)!;
    expect(zones.bounds).toEqual([114, 133, 148, 162, 174]);
    expect(zones).toMatchObject({ s1: 148, s2: 169, method: 'reserve', offsetBpm: 0 });
  });

  it('donne les mêmes zones avec et sans FC de repos quand les seuils tombent au même endroit', () => {
    expect(heartRateZones({ hrMax: 190, hrRest: null }, null, model)!.bounds).toEqual([114, 133, 148, 162, 174]);
  });

  it('décale S1, S2 et les zones du sport', () => {
    const zones = heartRateZones({ hrMax: 190, hrRest: 50 }, null, model, -7)!;
    expect(zones).toMatchObject({ s1: 141, s2: 162, offsetBpm: -7 });
    expect(zones.bounds[2]).toBe(141);
    expect(zones.bounds[4]).toBe(Math.round(162 + 0.22 * 28));
  });

  it('suit des seuils saisis, Z5 juste au-dessus de S2 sans FC max', () => {
    const zones = heartRateZones({ hrMax: null, hrRest: null, hrThresholds: [150, 170] }, null, model)!;
    expect(zones.bounds).toEqual([Math.round(0.77 * 150), 135, 150, Math.round(150 + 0.68 * 20), 171]);
    expect(zones.hrMax).toBeNull();
  });

  it('rend des bornes toujours croissantes', () => {
    const { bounds } = heartRateZones({ hrMax: 120, hrRest: null, hrThresholds: [118, 119] }, null, model)!;
    for (let k = 1; k < bounds.length; k++) expect(bounds[k]).toBeGreaterThan(bounds[k - 1]);
  });

  it('rend null sans FC max ni âge', () => {
    expect(heartRateZones({ hrMax: null, hrRest: 50 }, null, model)).toBeNull();
  });
});

describe('zones et charge', () => {
  const bounds = [100, 120, 140, 160, 180];

  it('classe une FC par zone', () => {
    expect(bandIndex(90, bounds)).toBe(0);
    expect(bandIndex(100, bounds)).toBe(1);
    expect(bandIndex(150, bounds)).toBe(3);
    expect(bandIndex(195, bounds)).toBe(5);
  });

  it('compte le temps par zone', () => {
    // 10 min à 130 (Z2) puis 10 min à 170 (Z4).
    const points = series(0, 1200, 1, (t) => (t < 600 ? 130 : 170));
    const times = timeInZones(points, analyze(points), bounds, P.gapS);
    expect(times[2]).toBeCloseTo(600, -1);
    expect(times[4]).toBeCloseTo(600, -1);
  });

  describe('TRIMP de Banister', () => {
    const zones = { hrMax: 190, offsetBpm: 0, estimated: false };
    const man = { hrRest: 60, sex: 'm' as const };
    const basis = trimpBasis(man, zones, P.trimp)!;

    it('pèse une minute par la réserve cardiaque et son exponentielle', () => {
      // 125 bpm, à mi-chemin du repos (60) à la FC max (190) : 0,5 × 0,64 × e^0,96.
      expect(trimpPerMinute(125, basis)).toBeCloseTo(0.5 * 0.64 * Math.exp(0.96), 6);
      // Sous le repos rien, au-dessus de la FC max comme à la FC max.
      expect(trimpPerMinute(50, basis)).toBe(0);
      expect(trimpPerMinute(200, basis)).toBeCloseTo(trimpPerMinute(190, basis), 9);
      expect(trimpPerMinute(190, basis)).toBeCloseTo(0.64 * Math.exp(1.92), 6);
    });

    it("somme les minutes de l'histogramme", () => {
      expect(banisterTrimp({ fromBpm: 125, seconds: [600] }, basis)).toBeCloseTo(10 * 0.5 * 0.64 * Math.exp(0.96), 6);
      // Une minute dure compte plus que deux minutes faciles.
      expect(banisterTrimp({ fromBpm: 175, seconds: [60] }, basis)).toBeGreaterThan(banisterTrimp({ fromBpm: 100, seconds: [120] }, basis));
    });

    it('donne la même charge à 1 Hz et à 5 Hz', () => {
      const at = (hz: number) => {
        const points = series(0, 1800, hz, (t) => 110 + (t / 1800) * 70);
        return banisterTrimp(heartRateHistogram(points, analyze(points), P.gapS)!, basis);
      };
      // Histogramme au battement près : l'arrondi d'une rampe laisse un écart de l'ordre du pour cent.
      expect(Math.abs(at(5) - at(1)) / at(1)).toBeLessThan(0.02);
    });

    it('prend les coefficients du sexe, la FC max du sport et une FC de repos supposée', () => {
      expect(trimpBasis({ hrRest: 60, sex: 'f' }, zones, P.trimp)!.coefficients).toEqual(P.trimp.female);
      const unknown = trimpBasis({ hrRest: null, sex: null }, { ...zones, offsetBpm: -7 }, P.trimp)!;
      expect(unknown.coefficients).toEqual(P.trimp.male);
      expect(unknown.sexAssumed).toBe(true);
      expect(unknown.restBpm).toBe(P.trimp.defaultRestBpm);
      expect(unknown.restAssumed).toBe(true);
      expect(unknown.maxBpm).toBe(183);
    });

    it('rend null sans FC max, ou si elle ne dépasse pas le repos', () => {
      expect(trimpBasis(man, null, P.trimp)).toBeNull();
      expect(trimpBasis(man, { ...zones, hrMax: null }, P.trimp)).toBeNull();
      expect(trimpBasis({ hrRest: 190, sex: 'm' }, zones, P.trimp)).toBeNull();
    });
  });

  it("retrouve les mêmes temps par zone depuis l'histogramme", () => {
    const points = series(0, 1800, 1, (t) => 110 + (t / 1800) * 80);
    const smoothed = analyze(points);
    const direct = timeInZones(points, smoothed, bounds, P.gapS);
    const histogram = heartRateHistogram(points, smoothed, P.gapS)!;
    const fromHistogram = histogramZoneTimes(histogram, bounds);
    direct.forEach((s, z) => expect(Math.abs(fromHistogram[z] - s)).toBeLessThanOrEqual(1));
    expect(histogram.fromBpm).toBe(110);
  });

  it('histogramme de 200 000 valeurs à 5 Hz : bornes lues en boucle', () => {
    const points = series(0, 40_000, 5, (t) => 100 + Math.floor(t / 400));
    const smoothed = points.map((p) => p.hr ?? null);
    const histogram = heartRateHistogram(points, smoothed, P.gapS)!;
    expect(histogram.fromBpm).toBe(100);
    expect(histogram.seconds).toHaveLength(100);
  });
});

describe('heartRateDrift', () => {
  it('mesure la montée de la FC à vitesse égale', () => {
    // 40 min à 3 m/s, FC de 140 à 160 : la seconde moitié coûte plus de battements.
    const points = series(0, 2400, 1, (t) => 140 + (t / 2400) * 20);
    const speeds = points.map(() => 3);
    const active = points.map(() => true);
    const drift = heartRateDrift(points, analyze(points), speeds, active, P.gapS, P.driftMinS)!;
    expect(drift.driftPct).toBeGreaterThan(4);
    expect(drift.driftPct).toBeLessThan(10);
  });

  it('un arrêt de 15 min au milieu ne compte pas : dérive de 6,25 %', () => {
    // 30 min à 3 m/s et 150, 15 min à l'arrêt (0,2 m/s, FC 100), 30 min à 3 m/s et 160.
    // Moitiés du temps actif : 3/150 puis 3/160, soit une dérive de 1 − 150/160 = 6,25 %. FC non lissée.
    for (const hz of [1, 5]) {
      const points = series(0, 4500, hz, (t) => (t < 1800 ? 150 : t < 2700 ? 100 : 160));
      const stopped = (p: HeartRatePoint) => p.timeMs >= T0 + 1_800_000 && p.timeMs < T0 + 2_700_000;
      const speeds = points.map((p) => (stopped(p) ? 0.2 : 3));
      const drift = heartRateDrift(points, points.map((p) => p.hr!), speeds, points.map((p) => !stopped(p)), P.gapS, P.driftMinS)!;
      expect(drift.driftPct).toBeCloseTo(6.25, 1);
    }
  });

  it('ne dit rien sous la durée minimale', () => {
    const points = series(0, 600, 1, () => 150);
    expect(heartRateDrift(points, analyze(points), points.map(() => 3), points.map(() => true), P.gapS, P.driftMinS)).toBeNull();
  });
});

describe('efficiencyBlocks', () => {
  it('fait des blocs de durée fixe, rangés par moitié', () => {
    const points = series(0, 300, 1, () => 150);
    const blocks = efficiencyBlocks(points, analyze(points), points.map(() => 3), points.map(() => true), P.gapS, P.scatterBlockS);
    expect(blocks.length).toBe(9);
    expect(blocks[0]).toMatchObject({ speedMs: 3, bpm: 150, half: 0 });
    expect(blocks[blocks.length - 1].half).toBe(1);
  });

  it('abandonne un bloc coupé par une pause', () => {
    const points = series(0, 100, 1, () => 150);
    const active = points.map((_, i) => i % 20 !== 0);
    expect(efficiencyBlocks(points, analyze(points), points.map(() => 3), active, P.gapS, P.scatterBlockS)).toHaveLength(0);
  });
});

describe('spanHeartRate', () => {
  it('donne moyenne, max et récupération', () => {
    // Effort de 0 à 120 s à 170, puis récupération à 130.
    const points = series(0, 300, 1, (t) => (t <= 120 ? 170 : 130));
    const span = spanHeartRate(points, analyze(points), 0, 120, P.gapS, P.recoveryS)!;
    expect(span.avgBpm).toBe(170);
    expect(span.maxBpm).toBe(170);
    // La FC de fin d'effort est lissée sur 5 s : la baisse de 40 bpm en paraît un peu moins.
    expect(span.recoveryBpm).toBeGreaterThan(20);
    expect(span.recoveryBpm).toBeLessThanOrEqual(40);
  });

  it('laisse la récupération vide après la fin de la trace', () => {
    const points = series(0, 130, 1, () => 160);
    expect(spanHeartRate(points, analyze(points), 0, 120, P.gapS, P.recoveryS)!.recoveryBpm).toBeNull();
  });
});

describe('heartRateZonePaths', () => {
  it('coupe les passages aux changements de zone et aux trous', () => {
    const bounds = [100, 120, 140, 160, 180];
    // Z2, Z4, Z2, puis trou, puis Z2 encore.
    const hrAt = (t: number) => (t < 100 ? 130 : t < 200 ? 170 : t < 300 ? 130 : t < 330 ? undefined : 130);
    const points = series(0, 400, 1, hrAt).map((p, i) => ({ ...p, lat: 43.5 + i * 1e-5, lon: 3.9 }));
    const smoothed = analyze(points);
    expect(heartRateZonePaths(points, smoothed, bounds, 2, P.gapS)).toHaveLength(3);
    expect(heartRateZonePaths(points, smoothed, bounds, 4, P.gapS)).toHaveLength(1);
    expect(heartRateZonePaths(points, smoothed, bounds, 5, P.gapS)).toHaveLength(0);
  });
});

describe('timeSpanHeartRate', () => {
  it('retrouve la répétition par ses instants, à 1 Hz comme à 5 Hz', () => {
    const hrAt = (t: number) => (t >= 100 && t <= 220 ? 170 : 125);
    for (const hz of [1, 5]) {
      const points = series(0, 400, hz, hrAt);
      const span = timeSpanHeartRate(points, analyze(points), T0 + 100_000, T0 + 220_000, P.gapS, P.recoveryS)!;
      expect(Math.abs(span.avgBpm - 168)).toBeLessThanOrEqual(2);
      expect(span.maxBpm).toBe(170);
      expect(span.recoveryBpm).toBeGreaterThan(15);
    }
  });

  it("ne garde pas un point daté d'une fraction de milliseconde après la fin", () => {
    // Dates fractionnaires : le point à fin + 0,5 ms (FC 200) n'est pas dans la plage.
    for (const hz of [1, 5]) {
      const endMs = T0 + 60_000;
      const points = series(0, 120, hz, (t) => (t < 60 ? 150 : 200)).map((p) => ({ ...p, timeMs: p.timeMs + 0.5 }));
      const span = timeSpanHeartRate(points, points.map((p) => p.hr ?? null), T0 + 10_000, endMs, P.gapS, P.recoveryS)!;
      expect(span.maxBpm).toBe(150);
    }
  });

  it('rend null hors de la trace', () => {
    const points = series(0, 100, 1, () => 150);
    expect(timeSpanHeartRate(points, analyze(points), T0 + 500_000, T0 + 600_000, P.gapS, P.recoveryS)).toBeNull();
  });
});

describe('resumeHeartRateSums', () => {
  for (const hz of [1, 5]) {
    it(`repris sur des points qui s'allongent, donne les sommes du calcul entier, à ${hz} Hz`, () => {
      // Mesures manquantes ou impossibles, trou de 40 s (ceinture retirée), dates égales, FC qui ondule.
      const points = series(0, 400, hz, (t) =>
        (t >= 100 && t < 140) || Math.round(t * hz) % 11 === 3 ? undefined : Math.round(t * hz) % 29 === 7 ? 300 : 120 + 25 * Math.sin(t / 30)
      ).map((p, k) => (k % 47 === 12 && k > 0 ? { ...p, timeMs: T0 + Math.floor((p.timeMs - T0) / 2000) * 2000 } : p));
      let state: HeartRateSumsState | null = null;
      for (let n = 1; n <= points.length; n = n === points.length ? n + 1 : Math.min(points.length, n + 1 + ((n * 13) % 7))) {
        const prefix = points.slice(0, n);
        const resumed = resumeHeartRateSums(prefix, P.smoothS, P.gapS, state);
        state = resumed.state;
        const whole = heartRateStats(prefix, smoothHeartRate(prefix, P.smoothS, P.gapS), P.gapS);
        if (whole === null) {
          expect(resumed.sums.coveredS).toBe(0);
          continue;
        }
        expect(resumed.sums.sum / resumed.sums.coveredS).toBe(whole.avgBpm);
        expect(resumed.sums.coveredS).toBe(whole.coveredS);
      }
      expect(state!.next).toBe(points.length);
    });
  }
});
