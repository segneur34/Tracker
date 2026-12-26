import { describe, expect, it } from 'vitest';
import { SYNTH_WALL_MS, noiseSource, synthImu } from '../core/imuSynthetic.fixture';
import { SPORT_PROFILES, GRADE_ANALYSIS } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import {
  analyzeCadence, cadenceAt, cadenceBandPaths, cadenceFactor, cadenceSeries, cadenceWindows, gpxStrideCadence, joinCadence, measuredCadenceSegments, sessionCadence, stepCadenceSpm, stepPeriodDetail, timeSpanCadence,
  type CadenceDetection,
} from './cadence';

const P: CadenceDetection = SPORT_PROFILES.running.cadence!;

/** Choc d'un appui : une bosse de `widthS` centrée dans chaque pas, d'amplitude alternée (jambe du téléphone, l'autre). */
const impacts = (spm: number, strong: number, weak = strong, widthS = 0.06) => (t: number) => {
  const period = 60 / spm;
  const k = Math.floor(t / period);
  const phase = t - k * period - period / 2;
  const amp = k % 2 === 0 ? strong : weak;
  return amp * Math.exp(-((phase / widthS) ** 2)) - (amp * widthS * Math.sqrt(Math.PI)) / period;
};

/** Médiane des cadences mesurées entre deux instants (secondes depuis le début). */
const medianBetween = (spm: (number | null)[], from: number, to: number): number | null => {
  const v = spm.slice(from, to).filter((x): x is number => x !== null).sort((a, b) => a - b);
  return v.length > 0 ? v[Math.floor(v.length / 2)] : null;
};
const shareMeasured = (spm: (number | null)[], from: number, to: number) => spm.slice(from, to).filter((x) => x !== null).length / (to - from);

describe('cadenceSeries : pas par minute sur la capture', () => {
  it('course à 168 pas/min, appuis égaux', () => {
    const s = cadenceSeries(synthImu({ durationS: 60, az: impacts(168, 18) }), P)!;
    expect(s.stepS).toBe(1);
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(168, 0);
    expect(shareMeasured(s.spm, 5, 55)).toBeGreaterThan(0.95);
  });

  it('course à 180 pas/min : même résultat à 50 et à 100 Hz (règle 2)', () => {
    const at100 = cadenceSeries(synthImu({ durationS: 40, az: impacts(180, 20), rateHz: 100 }), P)!;
    const at50 = cadenceSeries(synthImu({ durationS: 40, az: impacts(180, 20), rateHz: 50 }), P)!;
    expect(medianBetween(at100.spm, 5, 35)).toBeCloseTo(180, 0);
    expect(Math.abs(medianBetween(at50.spm, 5, 35)! - medianBetween(at100.spm, 5, 35)!)).toBeLessThan(1);
  });

  it('marche à 108 pas/min : un balancement doux', () => {
    const f = 108 / 60;
    const az = (t: number) => 2.5 * Math.sin(2 * Math.PI * f * t) + 0.8 * Math.sin(4 * Math.PI * f * t + 0.5);
    const s = cadenceSeries(synthImu({ durationS: 60, az }), P)!;
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(108, 0);
  });

  it('téléphone en poche : un appui fort, un faible, c\'est le pas qui ressort, pas la foulée', () => {
    const s = cadenceSeries(synthImu({ durationS: 60, az: impacts(170, 20, 7) }), P)!;
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(170, 0);
  });

  it('marche en poche de pantalon : le téléphone ne sent que sa jambe, la foulée est doublée', () => {
    const s = cadenceSeries(synthImu({ durationS: 60, az: impacts(106, 7, 0) }), P)!;
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(106, 0);
    expect(shareMeasured(s.spm, 5, 55)).toBeGreaterThan(0.95);
  });

  it('crête sans demi-période, pas lent ou foulée : foulée sous les secousses de la course, pas lent sinon', () => {
    // Une fenêtre de 6 s qui ne bat qu'à 82 par minute (une seule jambe, ou des pas lents).
    const x = Float64Array.from({ length: 301 }, (_, k) => Math.sin(2 * Math.PI * (82 / 60) * k * P.gridStepS));
    const spmOf = (rms: number) => 60 / (stepPeriodDetail(x, P, rms).period! * P.gridStepS);
    expect(spmOf(P.strideRmsMs2 + 2)).toBeCloseTo(164, 0);
    // Moitié du seuil : les fenêtres de marche à la période d'un pas sont à 2,6 m/s² sur la poitrine (n° 26).
    expect(spmOf(P.strideRmsMs2 / 2)).toBeCloseTo(82, 0);
  });

  it('un balancement à la foulée en plus des appuis (bras, poche) ne divise pas la cadence', () => {
    const steps = impacts(164, 12);
    const az = (t: number) => steps(t) + 3 * Math.sin(Math.PI * (164 / 60) * t);
    const s = cadenceSeries(synthImu({ durationS: 60, az }), P)!;
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(164, 0);
  });

  it('à l\'arrêt, ou sur un bruit sans régularité : pas de cadence', () => {
    const still = cadenceSeries(synthImu({ durationS: 30, az: () => 0, noise: 0.05 }), P)!;
    expect(still.spm.every((x) => x === null)).toBe(true);
    const rand = noiseSource(7);
    const values = Array.from({ length: 3001 }, () => 4 * rand());
    const noisy = cadenceSeries(synthImu({ durationS: 30, az: (t) => values[Math.round(t * 100)] }), P)!;
    expect(shareMeasured(noisy.spm, 3, 27)).toBeLessThan(0.3);
  });

  it('un trou de la capture : rien dedans, la cadence de part et d\'autre', () => {
    const s = cadenceSeries(synthImu({ durationS: 80, az: impacts(172, 18), gaps: [[30, 45]] }), P)!;
    expect(s.spm.slice(34, 42).every((x) => x === null)).toBe(true);
    expect(medianBetween(s.spm, 5, 25)).toBeCloseTo(172, 0);
    expect(medianBetween(s.spm, 50, 75)).toBeCloseTo(172, 0);
  });

  it('un long trou n\'est pas comblé : aucune mesure tant que la fenêtre n\'a pas assez de signal vrai, à 50 et à 100 Hz', () => {
    for (const rateHz of [50, 100]) {
      const scan = cadenceWindows(synthImu({ durationS: 60, az: impacts(172, 18), gaps: [[30, 33]], rateHz }), P)!;
      // Trou de 3 s dans des fenêtres de 6 s : la moitié du signal y manque. Comblé, il donnerait une cadence.
      expect(scan.windows.slice(30, 34).map((w) => w.reason)).toEqual(['trou', 'trou', 'trou', 'trou']);
      expect(scan.windows.slice(30, 34).every((w) => w.spm === null)).toBe(true);
      expect(scan.windows[25].spm).toBeCloseTo(172, 0);
      expect(scan.windows[38].spm).toBeCloseTo(172, 0);
    }
  });

  it.each([1, 5])('capture reprise après une coupure de 10 min (lot 232), positions à %i Hz : chaque côté à sa cadence, rien dans le trou', (hz) => {
    // Course à 168 pas/min, coupure de 60 à 660 s, puis reprise à 180 pas/min dans le même fichier.
    const before = impacts(168, 18);
    const after = impacts(180, 20);
    const s = cadenceSeries(synthImu({ durationS: 720, az: (t) => (t < 60 ? before(t) : after(t)), gaps: [[60, 660]] }), P)!;
    expect(s.startMs).toBe(SYNTH_WALL_MS);
    expect(medianBetween(s.spm, 5, 55)).toBeCloseTo(168, 0);
    expect(medianBetween(s.spm, 665, 715)).toBeCloseTo(180, 0);
    expect(shareMeasured(s.spm, 665, 715)).toBeGreaterThan(0.95);
    expect(s.spm.slice(64, 656).every((x) => x === null)).toBe(true);
    // Les positions de la trace, qui continue pendant la coupure : cadence de son côté, aucune dans le trou.
    const fixes = Array.from({ length: 720 * hz }, (_, k) => ({ timeMs: SYNTH_WALL_MS + (k * 1000) / hz, lat: 0, lon: 0 }));
    const joined = joinCadence(fixes, s);
    const at = (t: number) => joined[t * hz].cadenceSpm;
    expect(at(30)).toBeCloseTo(168, 0);
    expect(at(690)).toBeCloseTo(180, 0);
    expect(joined.slice(64 * hz, 656 * hz).every((f) => f.cadenceSpm === undefined)).toBe(true);
    // Sans coupure, la même course mesurée de bout en bout.
    const whole = cadenceSeries(synthImu({ durationS: 720, az: (t) => (t < 60 ? before(t) : after(t)) }), P)!;
    expect(medianBetween(whole.spm, 665, 715)).toBe(medianBetween(s.spm, 665, 715));
  });

  it('une marche puis une course : chaque allure à sa cadence', () => {
    const walk = impacts(112, 6);
    const run = impacts(176, 18);
    const s = cadenceSeries(synthImu({ durationS: 90, az: (t) => (t < 45 ? walk(t) : run(t)) }), P)!;
    expect(medianBetween(s.spm, 5, 40)).toBeCloseTo(112, 0);
    expect(medianBetween(s.spm, 50, 85)).toBeCloseTo(176, 0);
  });

  it('cadenceAt : l\'heure de la capture, à la seconde près', () => {
    const s = cadenceSeries(synthImu({ durationS: 30, az: impacts(168, 18) }), P)!;
    expect(s.startMs).toBe(SYNTH_WALL_MS);
    expect(cadenceAt(s, SYNTH_WALL_MS + 15_200)).toBe(s.spm[15]);
    expect(cadenceAt(s, SYNTH_WALL_MS - 5000)).toBeNull();
    expect(cadenceAt(s, SYNTH_WALL_MS + 90_000)).toBeNull();
  });

  it('joinCadence : chaque position reçoit la cadence de son instant', () => {
    const s = cadenceSeries(synthImu({ durationS: 30, az: impacts(168, 18) }), P)!;
    const fixes = [{ timeMs: SYNTH_WALL_MS + 10_000, lat: 0, lon: 0 }, { timeMs: SYNTH_WALL_MS + 99_000, lat: 0, lon: 0 }];
    const joined = joinCadence(fixes, s);
    expect(joined[0].cadenceSpm).toBeCloseTo(168, 0);
    expect(joined[1].cadenceSpm).toBeUndefined();
  });
});

describe('cadence du GPX', () => {
  it('écrite en foulées par minute, entières', () => {
    expect(gpxStrideCadence(171)).toBe(86);
    expect(gpxStrideCadence(108.4)).toBe(54);
  });

  it('relue en pas par minute : multipliée par le facteur, rien sans valeur ou à 0', () => {
    expect(stepCadenceSpm([85, 86, undefined, 0, 88], 2)).toEqual([170, 172, null, null, 176]);
    expect(stepCadenceSpm([168, 170, 172], 1)).toEqual([168, 170, 172]);
    expect(stepCadenceSpm([undefined, undefined], 2)).toEqual([null, null]);
  });
});

describe('cadenceFactor : pas ou foulées, selon la longueur de pas (décision du 27/10)', () => {
  /** Trace à `speedMs` dont `cad` vaut `cad` partout. */
  const withCad = (speedMs: number, cad: number, seconds = 300) =>
    trackOf(seconds, () => speedMs, () => null).track.map((p) => ({ ...p, cadence: cad }));

  it('marche à 1,4 m/s : 110 déjà en pas, gardée ; 55 en foulées, doublée', () => {
    expect(cadenceFactor(withCad(1.4, 110), P)).toBe(1);
    expect(cadenceFactor(withCad(1.4, 55), P)).toBe(2);
    // Marche lente, 0,8 m/s à 90 pas/min.
    expect(cadenceFactor(withCad(0.8, 90), P)).toBe(1);
    expect(cadenceFactor(withCad(0.8, 45), P)).toBe(2);
  });

  it('course : 170 en pas gardée, 85 en foulées doublée, même rapide', () => {
    expect(cadenceFactor(withCad(3, 170), P)).toBe(1);
    expect(cadenceFactor(withCad(3, 85), P)).toBe(2);
    expect(cadenceFactor(withCad(5, 180), P)).toBe(1);
    expect(cadenceFactor(withCad(5, 90), P)).toBe(2);
  });

  it('sans mouvement, la médiane décide', () => {
    expect(cadenceFactor(withCad(0, 85), P)).toBe(2);
    expect(cadenceFactor(withCad(0, 170), P)).toBe(1);
    expect(cadenceFactor(withCad(0, 110), P)).toBe(2);
  });

  it('même choix à 1 Hz et à 5 Hz', () => {
    const at5 = trackOf(300, () => 1.4, () => null, 5).track.map((p) => ({ ...p, cadence: 110 }));
    expect(cadenceFactor(at5, P)).toBe(1);
  });
});

/** Trace synthétique à 1 Hz : vitesse et cadence imposées seconde par seconde. */
const trackOf = (seconds: number, speedAt: (k: number) => number, spmAt: (k: number) => number | null, hz = 1) => {
  const t0 = Date.UTC(2026, 9, 16, 7, 0, 0);
  const n = Math.round(seconds * hz);
  const track: TrackPoint[] = [];
  const spm: (number | null)[] = [];
  for (let j = 0; j <= n; j++) {
    const k = j / hz;
    const v = speedAt(k);
    track.push({
      lat: 43.6, lon: 3.8 + j * 1e-5, time: new Date(t0 + k * 1000), timeMs: t0 + k * 1000,
      speedMs: v, smoothedSpeedMs: v, bearing: 90, speedSource: 'doppler',
    } as TrackPoint);
    spm.push(spmAt(k));
  }
  return { track, spm };
};

describe('analyzeCadence : onglet « cadence »', () => {
  it('chiffres : moyenne, pas, longueur de pas, tranches de la course', () => {
    // 20 min à 3 m/s et 170 pas/min : 1,06 m par pas, 3 400 pas.
    const { track, spm } = trackOf(1200, () => 3, () => 170);
    const a = analyzeCadence(track, spm, track.map(() => true), null, P)!;
    expect(a.averageSpm).toBeCloseTo(170, 6);
    expect(a.steps).toBeCloseTo(3400, 0);
    expect(a.stepLengthM).toBeCloseTo(3 / (170 / 60), 6);
    expect(a.maxSpm).toBeCloseTo(170, 6);
    expect(a.measuredShare).toBeCloseTo(1, 6);
    expect(a.bands.running).toBe(true);
    expect(a.bands.timesS[3]).toBeCloseTo(1200, 0);
    expect(a.byGrade).toBeNull();
  });

  it('marche : les tranches de la marche ; arrêt et pas mesuré exclus des moyennes', () => {
    // 5 min de marche à 110 pas/min, 2 min d'arrêt sans cadence, 5 min à 100.
    const { track, spm } = trackOf(720, (k) => (k > 300 && k <= 420 ? 0 : 1.4), (k) => (k > 300 && k <= 420 ? null : k <= 300 ? 110 : 100));
    const active = track.map((p) => p.smoothedSpeedMs > 0.5);
    const a = analyzeCadence(track, spm, active, null, P)!;
    expect(a.bands.running).toBe(false);
    expect(a.averageSpm).toBeGreaterThan(104);
    expect(a.averageSpm).toBeLessThan(106);
    expect(a.bands.timesS[2]).toBeGreaterThan(290);
    expect(a.bands.timesS[3]).toBeGreaterThan(290);
  });

  it('maximum sur 30 s : une accélération courte', () => {
    const { track, spm } = trackOf(600, () => 3, (k) => (k >= 200 && k < 240 ? 190 : 165));
    const a = analyzeCadence(track, spm, track.map(() => true), null, P)!;
    expect(a.maxSpm).toBeCloseTo(190, 0);
    expect(a.maxWindowS).toBe(P.maxWindowS);
  });

  it('selon la vitesse : plus vite, la cadence et le pas montent', () => {
    // 10 min à 2,5 m/s et 160 pas/min, 10 min à 4 m/s et 180 pas/min.
    const { track, spm } = trackOf(1200, (k) => (k < 600 ? 2.5 : 4), (k) => (k < 600 ? 160 : 180));
    const a = analyzeCadence(track, spm, track.map(() => true), null, P)!;
    expect(a.bySpeed).toHaveLength(2);
    expect(a.bySpeed[0].spm).toBeCloseTo(160, 0);
    expect(a.bySpeed[1].spm).toBeCloseTo(180, 0);
    expect(a.bySpeed[1].stepLengthM!).toBeGreaterThan(a.bySpeed[0].stepLengthM!);
    expect(a.bySpeed[0].fromMs).toBeLessThanOrEqual(2.5);
    expect(a.bySpeed[0].toMs).toBeGreaterThan(2.5);
  });

  it("selon la pente : les zones de l'onglet des pentes", () => {
    const { track, spm } = trackOf(1200, () => 3, (k) => (k < 600 ? 175 : 160));
    const grades = track.map((_, i) => (i < 600 ? 0 : 0.06));
    const a = analyzeCadence(track, spm, track.map(() => true), { values: grades, zones: GRADE_ANALYSIS }, P)!;
    const zone = (key: string) => a.byGrade!.find((z) => z.zone.key === key)!;
    expect(zone('flat').spm).toBeCloseTo(175, 0);
    expect(zone('up').spm).toBeCloseTo(160, 0);
    expect(zone('steepUp').timeS).toBe(0);
  });

  it('dérive : premier et dernier tiers ; rien sous dix minutes', () => {
    const { track, spm } = trackOf(1800, () => 3, (k) => 175 - (k / 1800) * 10);
    const a = analyzeCadence(track, spm, track.map(() => true), null, P)!;
    expect(a.drift!.first.spm).toBeGreaterThan(a.drift!.last.spm + 5);
    const short = trackOf(300, () => 3, () => 170);
    expect(analyzeCadence(short.track, short.spm, short.track.map(() => true), null, P)!.drift).toBeNull();
  });

  it('même résultat à 1 Hz et à 5 Hz (règle 2)', () => {
    const at1 = trackOf(1200, (k) => (k < 600 ? 2.5 : 4), (k) => (k < 600 ? 160 : 180));
    const at5 = trackOf(1200, (k) => (k < 600 ? 2.5 : 4), (k) => (k < 600 ? 160 : 180), 5);
    const a1 = analyzeCadence(at1.track, at1.spm, at1.track.map(() => true), null, P)!;
    const a5 = analyzeCadence(at5.track, at5.spm, at5.track.map(() => true), null, P)!;
    expect(a5.averageSpm).toBeCloseTo(a1.averageSpm, 0);
    expect(a5.steps).toBeCloseTo(a1.steps, -1);
    expect(a5.maxSpm!).toBeCloseTo(a1.maxSpm!, 0);
  });

  it('sans cadence en mouvement : rien', () => {
    const { track, spm } = trackOf(300, () => 3, () => null);
    expect(analyzeCadence(track, spm, track.map(() => true), null, P)).toBeNull();
  });
});

describe('timeSpanCadence et cadenceBandPaths', () => {
  it("cadence et pas d'une répétition", () => {
    const { track, spm } = trackOf(600, (k) => (k >= 100 && k < 160 ? 5 : 2.5), (k) => (k >= 100 && k < 160 ? 190 : 160));
    const rep = timeSpanCadence(measuredCadenceSegments(track, spm, P.gapS), track, track[100].timeMs, track[159].timeMs)!;
    expect(rep.spm).toBeCloseTo(190, 0);
    expect(rep.stepLengthM!).toBeCloseTo(5 / (190 / 60), 1);
    expect(timeSpanCadence(measuredCadenceSegments(track, spm.map(() => null), P.gapS), track, track[100].timeMs, track[159].timeMs)).toBeNull();
  });

  it("passages d'une tranche, coupés à chaque sortie", () => {
    const { track, spm } = trackOf(300, () => 3, (k) => (k < 100 || k >= 200 ? 175 : 155));
    const paths = cadenceBandPaths(track, spm, track.map(() => true), P.runBands, 3, P.gapS);
    expect(paths).toHaveLength(2);
    expect(cadenceBandPaths(track, spm, track.map(() => true), P.runBands, 1, P.gapS)).toHaveLength(1);
  });
});

describe('sessionCadence : la cadence du GPX', () => {
  it('foulées doublées, couverture et lissage', () => {
    const { track } = trackOf(120, () => 3, () => null);
    const withCad = track.map((p, i) => ({ ...p, cadence: i < 100 ? 85 : undefined }));
    const s = sessionCadence(withCad, P);
    expect(s.spm[0]).toBe(170);
    expect(s.spm[110]).toBeNull();
    expect(s.coveredS).toBeCloseTo(99, 0);
    expect(s.present).toBe(true);
    expect(s.smoothed[50]).toBeCloseTo(170, 6);
    expect(sessionCadence(track, P).present).toBe(false);
  });
});

describe('segments mesurés : le pas de reprise après une pause est écarté (lot 81)', () => {
  for (const hz of [1, 5]) {
    it(`à ${hz} Hz, une pause de 6 s marquée segmentStart ne compte ni en pas ni en temps`, () => {
      // 5 min à 3 m/s et 170 pas/min ; à 150 s, une pause manuelle de 6 s (sous `gapS`).
      const { track, spm } = trackOf(300, () => 3, () => 170, hz);
      const k0 = 150 * hz + 1;
      const paused = track.map((p, j) => {
        const timeMs = j < k0 ? p.timeMs : p.timeMs + 6000;
        return { ...p, timeMs, time: new Date(timeMs), ...(j === k0 ? { segmentStart: true as const } : {}) };
      });
      const list = measuredCadenceSegments(paused, spm, P.gapS).list;
      expect(list.some((s) => s.i === k0)).toBe(false);
      expect(list).toHaveLength(300 * hz - 1);
      const a = analyzeCadence(paused, spm, paused.map(() => true), null, P)!;
      expect(a.steps).toBeCloseTo((170 / 60) * (300 - 1 / hz), 3);
      expect(a.averageSpm).toBeCloseTo(170, 6);
    });
  }
});

describe('sessionCadence : unité et couverture', () => {
  it('une marche déjà écrite en pas par minute n\'est pas doublée', () => {
    const { track } = trackOf(300, () => 1.4, () => null);
    const s = sessionCadence(track.map((p) => ({ ...p, cadence: 110 })), P);
    expect(s.spm[10]).toBe(110);
  });

  it('une pause ou un trou entre deux bouts de cadence ne compte pas dans la couverture', () => {
    // 40 s de cadence, 20 min d'arrêt, encore 10 s : 50 s mesurées, sous `minCoverageS`.
    const { track } = trackOf(50, () => 3, () => null);
    const shifted = (withPause: boolean) => track.map((p, k) => {
      const timeMs = k <= 40 ? p.timeMs : p.timeMs + 1200_000;
      return { ...p, timeMs, time: new Date(timeMs), cadence: 85, ...(withPause && k === 41 ? { segmentStart: true as const } : {}) };
    });
    for (const withPause of [true, false]) {
      const s = sessionCadence(shifted(withPause), P);
      expect(s.coveredS).toBeCloseTo(49, 0);
      expect(s.present).toBe(false);
    }
  });
});

describe('timeSpanCadence : segments calculés une fois, dichotomie (lot 56)', () => {
  /** Copie gelée d'avant le lot 56 : filtre de tous les segments, à chaque appel. */
  const frozenTimeSpanCadence = (track: TrackPoint[], spm: (number | null)[], startMs: number, endMs: number, gapS: number) => {
    let timeS = 0, spmTime = 0, steps = 0, distanceM = 0;
    for (const s of measuredCadenceSegments(track, spm, gapS).list) {
      if (track[s.i - 1].timeMs >= startMs && track[s.i].timeMs <= endMs) {
        timeS += s.dtS;
        spmTime += s.spm * s.dtS;
        steps += (s.spm / 60) * s.dtS;
        distanceM += s.d;
      }
    }
    return timeS > 0 ? { timeS, spm: timeS > 0 ? spmTime / timeS : 0, stepLengthM: steps > 0 ? distanceM / steps : null } : null;
  };

  it('identique à la version gelée : 1 Hz et 5 Hz, trous de cadence, dates qui reculent ou illisibles, bornes NaN ou inversées', () => {
    for (const hz of [1, 5]) {
      const base = trackOf(900, (k) => 3 + Math.sin(k / 30), (k) => (Math.floor(k) % 97 === 5 ? null : 160 + Math.round(10 * Math.sin(k / 20))), hz);
      const backwards = base.track.map((p, j) => (j === 400 * hz ? { ...p, timeMs: p.timeMs - 3000 } : p));
      const unreadable = base.track.map((p, j) => (j === 300 * hz ? { ...p, timeMs: NaN } : p));
      for (const track of [base.track, backwards, unreadable]) {
        const segments = measuredCadenceSegments(track, base.spm, P.gapS);
        const t0 = base.track[0].timeMs;
        const spans: [number, number][] = [
          ...Array.from({ length: 12 }, (_, k): [number, number] => [t0 + k * 70_000 + 333, t0 + k * 70_000 + 40_000 + k * 7]),
          [NaN, t0 + 1e6], [t0, NaN], [t0 - 1e9, t0 + 1e12], [t0 + 5000, t0 + 4000], [t0 + 1000, t0 + 1000],
        ];
        for (const [a, b] of spans) expect(timeSpanCadence(segments, track, a, b)).toEqual(frozenTimeSpanCadence(track, base.spm, a, b, P.gapS));
      }
    }
  });
});
