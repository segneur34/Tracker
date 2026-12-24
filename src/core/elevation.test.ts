import { describe, expect, it } from 'vitest';
import { accumulateElevation, computeElevationStats, cumulativeElevation, smoothElevation } from './elevation';
import { ELEVATION_PRESETS } from './sportProfiles';
import type { TrackPoint } from './types';

/** Trace immobile, un point par seconde (ou toutes les `stepMs`), altitude imposée. */
const buildTrack = (altitudes: (number | undefined)[], stepMs = 1000): TrackPoint[] => {
  const start = Date.parse('2026-01-01T10:00:00Z');
  return altitudes.map((ele, i) => ({
    lat: 43.6,
    lon: 3.8,
    time: new Date(start + i * stepMs).toISOString(),
    timeMs: start + i * stepMs,
    ele,
    speedMs: 3,
    smoothedSpeedMs: 3,
    bearing: 0,
    speedSource: 'derived' as const,
  }));
};

/** Rampe linéaire de `from` à `to` en `steps` pas. */
const ramp = (from: number, to: number, steps: number): number[] =>
  Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

describe('accumulateElevation', () => {
  it('ignore le bruit sous le seuil sur un terrain plat', () => {
    const noisy = Array.from({ length: 200 }, (_, i) => 100 + 2 * Math.sin(i));
    const { gainM, lossM } = accumulateElevation(noisy, 3);
    expect(gainM).toBe(0);
    expect(lossM).toBe(0);
  });

  it('compte en entier une montée lente et continue', () => {
    // Un mètre par pas : chaque pas est sous le seuil, la montée non.
    const { gainM, lossM } = accumulateElevation(ramp(100, 200, 100), 3);
    expect(gainM).toBeCloseTo(100, 6);
    expect(lossM).toBe(0);
  });

  it('après une descente, un frémissement de 1 m ne compte pas en montée', () => {
    expect(accumulateElevation([100, 90, 91, 90, 91, 90], 3)).toEqual({ gainM: 0, lossM: 10 });
  });

  it('sépare montée et descente', () => {
    const { gainM, lossM } = accumulateElevation([...ramp(100, 150, 50), ...ramp(150, 120, 30)], 3);
    expect(gainM).toBeCloseTo(50, 6);
    expect(lossM).toBeCloseTo(30, 6);
  });

  it('n\'additionne pas le bruit superposé à une montée', () => {
    // Montée de 50 m avec un bruit d'un mètre : sans seuil, chaque
    // oscillation ajouterait un mètre de faux dénivelé.
    const noisyClimb = ramp(100, 150, 100).map((a, i) => a + (i % 2 === 0 ? 1 : -1));
    const naive = noisyClimb.reduce((acc, a, i) => (i > 0 && a > noisyClimb[i - 1] ? acc + a - noisyClimb[i - 1] : acc), 0);
    const { gainM } = accumulateElevation(noisyClimb, 3);

    expect(naive).toBeGreaterThan(100);
    expect(gainM).toBeGreaterThan(48);
    expect(gainM).toBeLessThan(53);
  });

  it('ignore une bosse plus petite que le seuil', () => {
    expect(accumulateElevation([100, 102, 100, 102, 100], 3)).toEqual({ gainM: 0, lossM: 0 });
  });

  it('compte une bosse plus grande que le seuil, à la montée et à la descente', () => {
    const { gainM, lossM } = accumulateElevation([100, 105, 110, 105, 100], 3);
    expect(gainM).toBe(10);
    expect(lossM).toBe(10);
  });

  it('suit le seuil passé', () => {
    // Bosses de 4 m : comptées au seuil du profil (3 m), ignorées à 5 m.
    const bumps = [100, 104, 100, 104, 100, 104, 100];
    expect(accumulateElevation(bumps, ELEVATION_PRESETS.route.minGainM).gainM).toBe(12);
    expect(accumulateElevation(bumps, 5).gainM).toBe(0);
  });

  it('renvoie zéro en dessous de deux altitudes valides', () => {
    expect(accumulateElevation([], 3)).toEqual({ gainM: 0, lossM: 0 });
    expect(accumulateElevation([100, NaN], 3)).toEqual({ gainM: 0, lossM: 0 });
  });
});

describe('cumulativeElevation', () => {
  it('suit la montée puis la descente point par point, sans reculer dans un creux trop petit', () => {
    // +5, un creux de 1 m sous le seuil, +4 encore ; puis −10.
    const { cumGainM, cumLossM } = cumulativeElevation([NaN, 100, 105, 104, NaN, 108, 98], 3);
    expect(cumGainM).toEqual([0, 0, 5, 5, 5, 8, 8]);
    expect(cumLossM).toEqual([0, 0, 0, 0, 0, 0, 10]);
  });

  it('son dernier point porte les totaux d’`accumulateElevation`', () => {
    const rough = Array.from({ length: 900 }, (_, i) => 200 + 20 * Math.sin(i / 90) + 3 * Math.sin(i / 7));
    for (const minGainM of [0, 3, 10]) {
      const { gainM, lossM } = accumulateElevation(rough, minGainM);
      const { cumGainM, cumLossM } = cumulativeElevation(rough, minGainM);
      expect(cumGainM[cumGainM.length - 1]).toBeCloseTo(gainM, 6);
      expect(cumLossM[cumLossM.length - 1]).toBeCloseTo(lossM, 6);
    }
  });

  it('vide ou sans altitude : rien', () => {
    expect(cumulativeElevation([], 3)).toEqual({ cumGainM: [], cumLossM: [] });
    expect(cumulativeElevation([NaN, NaN], 3)).toEqual({ cumGainM: [0, 0], cumLossM: [0, 0] });
  });
});

describe('smoothElevation', () => {
  it('laisse une altitude constante inchangée', () => {
    const out = smoothElevation(buildTrack([100, 100, 100, 100]), 20);
    expect(out).toEqual([100, 100, 100, 100]);
  });

  it('atténue un pic isolé', () => {
    const altitudes = new Array(41).fill(100);
    altitudes[20] = 130;
    const out = smoothElevation(buildTrack(altitudes), 20);
    expect(out[20]).toBeLessThan(105);
  });

  it('marque NaN les points sans altitude et lisse les autres', () => {
    const out = smoothElevation(buildTrack([100, undefined, 100, 100]), 20);
    expect(Number.isNaN(out[1])).toBe(true);
    expect(out[0]).toBe(100);
  });
});

describe('computeElevationStats', () => {
  it('signale l\'absence d\'altitude', () => {
    const stats = computeElevationStats(buildTrack([undefined, undefined, undefined]), ELEVATION_PRESETS.route, 'gps');
    expect(stats.coverage).toBe(0);
    expect(stats.gainM).toBe(0);
  });

  it('mesure la couverture en altitude', () => {
    const stats = computeElevationStats(buildTrack([100, undefined, 100, 100]), ELEVATION_PRESETS.route, 'gps');
    expect(stats.coverage).toBe(0.75);
  });

  it('restitue une montée en entier, y compris aux extrémités de la trace', () => {
    // L'ajustement linéaire local suit la pente en bord de trace : rien n'est
    // raboté au départ ni à l'arrivée.
    for (const origin of ['terrain', 'gps'] as const) {
      const stats = computeElevationStats(buildTrack(ramp(100, 200, 100)), ELEVATION_PRESETS.route, origin);
      expect(stats.gainM).toBeCloseTo(100, 6);
      expect(stats.lossM).toBe(0);
      expect(stats.minEleM).toBeCloseTo(100, 6);
      expect(stats.maxEleM).toBeCloseTo(200, 6);
    }
  });

  it('restitue aussi une montée courte et raide', () => {
    // 30 m en 30 s, plus court que la fenêtre de lissage du GPS elle-même.
    const stats = computeElevationStats(buildTrack(ramp(100, 130, 30)), ELEVATION_PRESETS.route, 'gps');
    expect(stats.gainM).toBeCloseTo(30, 6);
  });

  it('lissage du dénivelé selon la source ; pente, courbe et extrêmes identiques pour les deux, à 1 Hz et à 5 Hz', () => {
    // Bosses courtes de ±4 m toutes les 40 s : du relief dans l'altitude du terrain, du bruit dans celle du GPS.
    const altitude = (t: number) => 200 + 30 * Math.sin(t / 150) + 4 * Math.sin((2 * Math.PI * t) / 40);
    const trackAt = (hz: number) => buildTrack(Array.from({ length: 900 * hz + 1 }, (_, i) => altitude(i / hz)), 1000 / hz);
    const [slow, fast] = [1, 5].map((hz) => {
      const terrain = computeElevationStats(trackAt(hz), ELEVATION_PRESETS.route, 'terrain');
      const gps = computeElevationStats(trackAt(hz), ELEVATION_PRESETS.route, 'gps');
      expect(gps.gradeEleM).toEqual(terrain.gradeEleM);
      expect([gps.minEleM, gps.maxEleM, gps.coverage]).toEqual([terrain.minEleM, terrain.maxEleM, terrain.coverage]);
      // Le relief lent seul fait 60 m de montée environ ; les 22 bosses, 8 m chacune, s'y ajoutent ou s'effacent.
      expect(gps.gainM).toBeLessThan(75);
      expect(terrain.gainM).toBeGreaterThan(2 * gps.gainM);
      return { terrain, gps };
    });
    expect(fast.terrain.gainM / slow.terrain.gainM).toBeCloseTo(1, 1);
    expect(fast.gps.gainM / slow.gps.gainM).toBeCloseTo(1, 1);
  });

  it('réduit le dénivelé d\'une trace bruitée par rapport au cumul naïf', () => {
    // Plat avec bruit GPS de ±4 m : naïvement, plusieurs centaines de mètres.
    const noisy = Array.from({ length: 600 }, (_, i) => 100 + 4 * Math.sin(i * 1.7));
    const naive = noisy.reduce((acc, a, i) => (i > 0 && a > noisy[i - 1] ? acc + a - noisy[i - 1] : acc), 0);

    expect(naive).toBeGreaterThan(200);
    for (const origin of ['terrain', 'gps'] as const) expect(computeElevationStats(buildTrack(noisy), ELEVATION_PRESETS.route, origin).gainM).toBeLessThan(20);
  });
});
