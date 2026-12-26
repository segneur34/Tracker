import { describe, expect, it } from 'vitest';
import { accumulateElevation, computeElevationStats } from '../core/elevation';
import { heartRateStats, smoothHeartRate, type HeartRatePoint } from '../core/heartRate';
import { ELEVATION_PRESETS, SPORT_PROFILES } from '../core/sportProfiles';
import { eastwardTrack } from '../test/track.fixture';
import { kilometerSplits } from './kilometerSplits';

const { smoothS, gapS } = SPORT_PROFILES.running.heartRate;

/** FC d'une trace, lissée et coupée aux trous comme celle de l'analyse. */
const heartOf = (track: readonly HeartRatePoint[]) => ({ smoothed: smoothHeartRate(track, smoothS, gapS), gapS });

const sumOf = (values: number[]): number => values.reduce((sum, v) => sum + v, 0);

/** `durationS` secondes à `speedMs`, `hz` points par seconde. */
const steady = (speedMs: number, durationS: number, hz: number, options: { altitudeAt?: (m: number) => number } = {}) =>
  eastwardTrack(new Array(Math.round(durationS * hz) + 1).fill(speedMs), 1 / hz, options);

describe('kilometerSplits', () => {
  it('ligne droite à 4 m/s pendant 2 600 m : deux kilomètres de 250 s, puis 600 m partiels', () => {
    const splits = kilometerSplits(steady(4, 650, 1), { splitM: 1000 });
    expect(splits).toHaveLength(3);
    for (const s of splits.slice(0, 2)) {
      expect(s.distanceM).toBeCloseTo(1000, 6);
      expect(s.durationS).toBeCloseTo(250, 6);
      expect(s.speedMs).toBeCloseTo(4, 6);
      expect(s.partial).toBe(false);
    }
    expect(splits[2].partial).toBe(true);
    expect(splits[2].distanceM).toBeCloseTo(600, 6);
    expect(splits[2].durationS).toBeCloseTo(150, 6);
    expect(splits.map((s) => s.rank)).toEqual([1, 2, 3]);
  });

  it('1 Hz et 5 Hz donnent les mêmes tranches, borne au milieu d’un pas comprise', () => {
    // 3,7 m/s : les bornes tombent entre deux points.
    const a = kilometerSplits(steady(3.7, 700, 1), { splitM: 1000 });
    const b = kilometerSplits(steady(3.7, 700, 5), { splitM: 1000 });
    expect(b).toHaveLength(a.length);
    a.forEach((s, k) => {
      expect(b[k].distanceM).toBeCloseTo(s.distanceM, 6);
      expect(b[k].durationS).toBeCloseTo(s.durationS, 6);
      expect(b[k].partial).toBe(s.partial);
    });
    expect(a[0].durationS).toBeCloseTo(1000 / 3.7, 6);
  });

  it('sans altitude ni FC ni masque : dénivelé, FC et temps en mouvement à null', () => {
    const [s] = kilometerSplits(steady(5, 300, 1), { splitM: 1000 });
    expect(s.gainM).toBeNull();
    expect(s.lossM).toBeNull();
    expect(s.heartRateBpm).toBeNull();
    expect(s.movingS).toBeNull();
  });

  it('montée régulière : D+ de chaque kilomètre, sans D-', () => {
    // 2 % : 20 m par kilomètre.
    const track = steady(4, 500, 1, { altitudeAt: (m) => 100 + 0.02 * m });
    const elevation = track.map((p) => p.ele ?? NaN);
    const splits = kilometerSplits(track, { splitM: 1000, elevation, minGainM: 3 });
    expect(splits).toHaveLength(2);
    for (const s of splits) {
      expect(s.gainM).toBeCloseTo(20, 6);
      expect(s.lossM).toBe(0);
    }
  });

  it('les dénivelés des tranches s’additionnent au total de la session, à 1 Hz et à 5 Hz', () => {
    // Montée de 1 % ondulée de ±2 m, puis la descente : à chaque borne, une montée ou une ondulation en cours.
    const altitudeAt = (m: number) => 100 + 0.01 * (m < 4200 ? m : 8400 - m) + 2 * Math.sin(m / 60);
    for (const origin of ['terrain', 'gps'] as const) {
      const totals = [1, 5].map((hz) => {
        const track = steady(3, 2700, hz, { altitudeAt });
        const { gainEleM, gainM, lossM } = computeElevationStats(track, ELEVATION_PRESETS.route, origin);
        const splits = kilometerSplits(track, { splitM: 1000, elevation: gainEleM, minGainM: ELEVATION_PRESETS.route.minGainM });
        expect(sumOf(splits.map((s) => s.gainM!))).toBeCloseTo(gainM, 6);
        expect(sumOf(splits.map((s) => s.lossM!))).toBeCloseTo(lossM, 6);
        expect(splits.every((s) => s.gainM! >= 0 && s.lossM! >= 0)).toBe(true);
        return splits;
      });
      totals[0].forEach((s, k) => expect(totals[1][k].gainM).toBeCloseTo(s.gainM!, 0));
    }
  });

  it('altitude absente autour d’une borne, et reste trop court oublié : le total est gardé', () => {
    const track = steady(4, 501, 1, { altitudeAt: (m) => 100 + 0.02 * m });
    const elevation = track.map((p, i) => (i > 240 && i < 260 ? NaN : p.ele!));
    const splits = kilometerSplits(track, { splitM: 1000, elevation, minGainM: 3 });
    expect(splits).toHaveLength(2);
    expect(sumOf(splits.map((s) => s.gainM!))).toBeCloseTo(accumulateElevation(elevation, 3).gainM, 6);
  });

  it('reste trop court oublié, en descente : ses D- vont au dernier kilomètre, à 1 Hz et à 5 Hz', () => {
    // 2 004 m : du plat, puis 1,5 m de descente par mètre sur les 4 derniers, après la borne des 2 km.
    for (const hz of [1, 5]) {
      const track = steady(4, 501, hz, { altitudeAt: (m) => 100 - 1.5 * Math.max(0, m - 2000) });
      const elevation = track.map((p) => p.ele!);
      const splits = kilometerSplits(track, { splitM: 1000, elevation, minGainM: 3 });
      const total = accumulateElevation(elevation, 3).lossM;
      expect(splits).toHaveLength(2);
      expect(total).toBeCloseTo(6, 6);
      expect(splits[1].lossM).toBeCloseTo(total, 6);
      expect(sumOf(splits.map((s) => s.lossM!))).toBeCloseTo(total, 6);
    }
  });

  it('FC pondérée par le temps, et temps en mouvement selon le masque', () => {
    const track = steady(4, 250, 1).map((p, i) => ({ ...p, hr: i <= 125 ? 140 : 160 }));
    const active = track.map((_, i) => i <= 200);
    const [s] = kilometerSplits(track, { splitM: 1000, active, heartRate: heartOf(track) });
    expect(s.heartRateBpm).toBeCloseTo(150, 0);
    expect(s.movingS).toBeCloseTo(200, 6);
    expect(s.durationS).toBeCloseTo(250, 6);
  });

  it('FC d’une tranche avec pause : celle des seuls pas courus, à 1 Hz et à 5 Hz', () => {
    for (const hz of [1, 5]) {
      // 3 m/s à 150 bpm, 300 s de pause au bout de 100 s, reprise à 105 bpm qui remonte en une seconde.
      const track = steady(3, 700, hz).map((p, i) => ({
        ...p,
        hr: i === 100 * hz ? 105 : 150,
        ...(i < 100 * hz ? {} : { timeMs: p.timeMs + 300_000 }),
        ...(i === 100 * hz ? { segmentStart: true as const } : {}),
      }));
      const splits = kilometerSplits(track, { splitM: 1000, heartRate: heartOf(track) });
      expect(splits[0].durationS).toBeGreaterThan(600);
      expect(splits[0].heartRateBpm).toBeGreaterThan(149);
      expect(splits[0].heartRateBpm).toBeLessThanOrEqual(150);
      expect(splits[1].heartRateBpm).toBeCloseTo(150, 6);
    }
  });

  it('FC aberrante (255, 10) hors des tranches ; leur moyenne pondérée est celle de la session', () => {
    const track = steady(4, 600, 1).map((p, i) => ({ ...p, hr: i > 100 && i < 105 ? 255 : i > 300 && i < 304 ? 10 : 130 + i / 20 }));
    const heartRate = heartOf(track);
    const splits = kilometerSplits(track, { splitM: 1000, heartRate });
    expect(splits).toHaveLength(3);
    expect(splits[0].heartRateBpm).toBeLessThan(145);
    const mean = sumOf(splits.map((s) => s.heartRateBpm! * s.durationS)) / sumOf(splits.map((s) => s.durationS));
    expect(mean).toBeCloseTo(heartRateStats(track, heartRate.smoothed, heartRate.gapS)!.avgBpm, 6);
  });

  it('FC à 1 Hz sur une trace à 5 Hz : la même moyenne que sur une trace à 1 Hz', () => {
    const slow = steady(3.7, 700, 1).map((p, i) => ({ ...p, hr: 120 + i / 10 }));
    const fast = steady(3.7, 700, 5).map((p, i) => (i % 5 === 0 ? { ...p, hr: 120 + i / 50 } : p));
    const a = kilometerSplits(slow, { splitM: 1000, heartRate: heartOf(slow) });
    const b = kilometerSplits(fast, { splitM: 1000, heartRate: heartOf(fast) });
    a.forEach((s, k) => expect(b[k].heartRateBpm).toBeCloseTo(s.heartRateBpm!, 6));
  });

  it('une pause reste dans la tranche où elle tombe (temps total)', () => {
    const track = steady(4, 300, 1);
    // 60 s d'arrêt au 100e point : la suite décalée d'une minute, la pause reprend sans distance.
    const shifted = track.map((p, i) => (i < 100 ? p : { ...p, timeMs: p.timeMs + 60000, ...(i === 100 ? { segmentStart: true as const } : {}) }));
    const [first] = kilometerSplits(shifted, { splitM: 1000 });
    // Le pas de reprise ne compte pas de distance : 4 m en moins, rattrapés une seconde plus tard.
    expect(first.durationS).toBeCloseTo(250 + 60 + 1, 6);
  });

  it('tranches d’un mille (1 852 m) ; reste trop court oublié', () => {
    const splits = kilometerSplits(steady(4, 463 + 1, 1), { splitM: 1852 });
    expect(splits).toHaveLength(1);
    expect(splits[0].distanceM).toBeCloseTo(1852, 6);
    expect(kilometerSplits(steady(4, 1, 1), { splitM: 1000 })).toEqual([]);
  });
});
