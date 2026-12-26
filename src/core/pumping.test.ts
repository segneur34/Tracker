import { describe, expect, it } from 'vitest';
import { selectImuWindows, type ImuRecording } from './imuFile';
import { SYNTH_WALL_MS, synthImu } from './imuSynthetic.fixture';
import {
  capturedWindows, flightCapture, flightSpans, keepsWholeCaptureForPumping, liftoffFloorMs, longestPumpSeries, measureFlightPumping, pumpSeries, pumpStrokes,
  sessionPumpSeries, strokesCadence, summarizePumping, type FlightPumping, type FlightSpan, type MeasuredPumpSeries, type PumpDetection,
} from './pumping';
import { activeRuns, buildCumulativeTrack } from './sessionStats';
import { SPORT_PROFILES } from './sportProfiles';
import type { TrackPoint } from './types';

const G = 9.80665;
const P = SPORT_PROFILES.surf.pump!;
const W = SYNTH_WALL_MS;

/** Chocs de la planche sur l'eau : quelques sinus de 3 à 8 Hz, 0,9 g au plus. */
const water = (t: number) => 0.4 * G * Math.sin(2 * Math.PI * 5.3 * t) + 0.3 * G * Math.sin(2 * Math.PI * 7.1 * t + 1) + 0.2 * G * Math.sin(2 * Math.PI * 3.3 * t + 2);
/** Clapot léger ressenti en vol : 2 à 4 Hz, 0,1 g au plus. */
const chop = (t: number) => 0.045 * G * Math.sin(2 * Math.PI * 2.3 * t) + 0.03 * G * Math.sin(2 * Math.PI * 3.7 * t + 1) + 0.015 * G * Math.sin(2 * Math.PI * 1.1 * t + 2);

interface Session {
  /** Fin des chocs de l'eau : le décollage, en secondes. */
  liftoffS: number;
  /** Pumping : fréquence en Hz (0 : aucun), de `pumpFromS` à `pumpToS`. */
  pumpHz: number;
  pumpFromS?: number;
  pumpToS?: number;
  durationS?: number;
}

/** Capture du téléphone sur la poitrine : sur l'eau, puis en vol, pumping vertical de 0,3 g, buste qui bascule à chaque pompe. */
const capture = (s: Session): ImuRecording => {
  const from = s.pumpFromS ?? s.liftoffS + 1;
  const to = s.pumpToS ?? 95;
  const pumping = (t: number) => (s.pumpHz > 0 && t >= from && t < to ? Math.sin(2 * Math.PI * s.pumpHz * (t - from)) : 0);
  return synthImu({
    durationS: s.durationS ?? 120,
    az: (t) => (t < s.liftoffS ? water(t) : chop(t) + 0.3 * G * pumping(t)),
    ay: (t) => 0.1 * G * pumping(t),
    tilt: (t) => Math.PI / 6 + 0.2 * Math.sin(2 * Math.PI * 0.1 * t) + 0.1 * pumping(t),
  });
};

/** Vitesse de la trace, en m/s : 2 sur l'eau, puis 5 qui ondule en vol. */
const speedAt = (t: number) => (t < 38 ? 2 : t < 42 ? 2 + (t - 38) * 0.75 : 5 + 0.5 * Math.sin((2 * Math.PI * t) / 20));

/** Trace GPS à `hz` points par seconde, vitesses tirées de `speedAt`. */
const trackAt = (hz: number, durationS = 120): TrackPoint[] =>
  Array.from({ length: durationS * hz + 1 }, (_, k) => {
    const t = k / hz;
    const timeMs = W + t * 1000;
    return { lat: 43.4, lon: 3.6, time: new Date(timeMs), timeMs, speedMs: speedAt(t), smoothedSpeedMs: speedAt(t), bearing: 0, speedSource: 'doppler' };
  });

/** Vol vu par le GPS, de `fromS` à `toS`. */
const flightSpan = (track: TrackPoint[], fromS: number, toS: number, n = 1): FlightSpan => {
  const start = track.findIndex((p) => p.timeMs >= W + fromS * 1000);
  const end = track.findIndex((p) => p.timeMs >= W + toS * 1000);
  return { n, start, end, startMs: track[start].timeMs, endMs: track[end].timeMs, durationS: toS - fromS, distanceM: 0 };
};

const measure = (rec: ImuRecording, hz = 1, fromS = 41, toS = 100, p: PumpDetection = P): FlightPumping => {
  const track = trackAt(hz);
  const result = measureFlightPumping(rec, p, track, buildCumulativeTrack(track), [flightSpan(track, fromS, toS)])[0];
  expect(result).not.toBeNull();
  return result!;
};

describe('pumping : coups', () => {
  it.each([1, 2])('compte un pumping à %s Hz, et sa fréquence', (hz) => {
    const p = measure(capture({ liftoffS: 40, pumpHz: hz, pumpFromS: 45, pumpToS: 95 }));
    expect(Math.abs(p.strokes - 50 * hz)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.strokesPerMin! - 60 * hz) / (60 * hz)).toBeLessThan(0.05);
    expect(Math.abs(p.pumpS - 50)).toBeLessThan(2);
    expect(p.covered).toBe(true);
  });

  it('donne la même distance par coup avec une trace à 1 Hz et à 5 Hz', () => {
    const rec = capture({ liftoffS: 40, pumpHz: 1.5, pumpFromS: 45, pumpToS: 95 });
    const at1 = measure(rec, 1);
    const at5 = measure(rec, 5);
    expect(at1.strokes).toBe(at5.strokes);
    expect(Math.abs(at1.perStrokeM! - at5.perStrokeM!) / at5.perStrokeM!).toBeLessThan(0.02);
    // Vers 5 m/s, 1,5 coup par seconde : un peu plus de 3 m par coup.
    expect(at5.perStrokeM!).toBeGreaterThan(2.9);
    expect(at5.perStrokeM!).toBeLessThan(3.8);
    expect(Math.abs(at5.pumpDistanceM - at5.perStrokeM! * at5.strokes)).toBeLessThan(1e-6);
  });

  it('ne compte rien sur un vol sans pumping, clapot léger compris', () => {
    const p = measure(capture({ liftoffS: 40, pumpHz: 0 }));
    expect(p.strokes).toBe(0);
    expect(p.strokesPerMin).toBeNull();
    expect(p.perStrokeM).toBeNull();
  });

  it('écarte des coups isolés, trop peu nombreux pour une série', () => {
    // Deux pompes seulement : sous les 3 coups d'une série.
    const p = measure(capture({ liftoffS: 40, pumpHz: 1, pumpFromS: 60, pumpToS: 62 }), 1, 41, 100, { ...P, minSeriesS: 0 });
    expect(p.strokes).toBe(0);
  });
});

describe('pumping : décollage', () => {
  it("le trouve à la fin des chocs de l'eau, avec la vitesse GPS de cet instant", () => {
    const p = measure(capture({ liftoffS: 40, pumpHz: 1.5 }));
    expect(p.liftoffMs).not.toBeNull();
    expect(Math.abs(p.liftoffMs! - (W + 40_000))).toBeLessThan(500);
    expect(Math.abs(p.takeoffSpeedMs! - speedAt(40))).toBeLessThan(0.4);
  });

  it("ne le trouve pas quand l'eau n'a laissé aucun choc", () => {
    // Pas d'eau dans la capture : calme de bout en bout de la recherche.
    const p = measure(capture({ liftoffS: 0, pumpHz: 1.5 }));
    expect(p.liftoffMs).toBeNull();
    expect(p.takeoffSpeedMs).toBeNull();
  });
});

describe('pumping : capture partielle', () => {
  it('marque un vol que la capture élaguée ne couvre qu’en partie, et ignore celui qu’elle ne touche pas', () => {
    const rec = selectImuWindows(capture({ liftoffS: 40, pumpHz: 1, pumpFromS: 45, pumpToS: 95 }), [[30e6, 70e6]]);
    const track = trackAt(1);
    const [partial, outside] = measureFlightPumping(rec, P, track, buildCumulativeTrack(track), [flightSpan(track, 41, 100), flightSpan(track, 105, 115, 2)]);
    expect(partial?.covered).toBe(false);
    expect(Math.abs(partial!.strokes - 25)).toBeLessThanOrEqual(1);
    expect(outside).toBeNull();
    expect(summarizePumping([partial, outside]).measured).toBe(1);
  });

  it('ne cherche pas le décollage quand la capture commence au milieu du vol', () => {
    // Chocs en plein vol (un saut, du clapot) à 60 s, capture gardée de 58 à 100 s : leur fin n'est pas un décollage.
    const whole = synthImu({ durationS: 120, az: (t) => (t < 40 || (t >= 60 && t < 62) ? water(t) : chop(t)) });
    const p = measure(selectImuWindows(whole, [[58e6, 100e6]]));
    expect(p.covered).toBe(false);
    expect(p.liftoffMs).toBeNull();
    expect(p.takeoffSpeedMs).toBeNull();
  });
});

describe('pumping : capture reprise après une coupure (lot 232)', () => {
  /**
   * Deux sorties de 120 s comme `capture`, séparées par un trou de la capture
   * de `holeS` (reprise dans le même fichier) : pumping à 1 Hz, puis à 1,5 Hz,
   * téléphone penché autrement à la reprise. La trace GPS, elle, continue.
   */
  const resumed = (holeS: number) => {
    const off = 120 + holeS;
    const local = (t: number) => (t < off ? t : t - off);
    const pumping = (t: number) => {
      const u = local(t);
      return u >= 45 && u < 95 ? Math.sin(2 * Math.PI * (t < off ? 1 : 1.5) * (u - 45)) : 0;
    };
    const rec = synthImu({
      durationS: off + 120, gaps: [[120, off]],
      az: (t) => (local(t) < 40 ? water(t) : chop(t) + 0.3 * G * pumping(t)),
      ay: (t) => 0.1 * G * pumping(t),
      tilt: (t) => (t < off ? Math.PI / 6 : -Math.PI / 4) + 0.2 * Math.sin(2 * Math.PI * 0.1 * t) + 0.1 * pumping(t),
    });
    const track = (hz: number): TrackPoint[] =>
      Array.from({ length: (off + 120) * hz + 1 }, (_, k) => {
        const t = k / hz;
        const timeMs = W + t * 1000;
        return { lat: 43.4, lon: 3.6, time: new Date(timeMs), timeMs, speedMs: speedAt(local(t)), smoothedSpeedMs: speedAt(local(t)), bearing: 0, speedSource: 'doppler' };
      });
    return { rec, off, track };
  };

  it.each([1, 5])('trace à %i Hz : un vol de part et d\'autre d\'un trou de 10 min, chacun compté et décollé à sa place', (hz) => {
    const { rec, off, track: trackOf } = resumed(600);
    const track = trackOf(hz);
    const [before, after] = measureFlightPumping(rec, P, track, buildCumulativeTrack(track), [flightSpan(track, 41, 100), flightSpan(track, off + 41, off + 100, 2)]);
    expect(before?.covered).toBe(true);
    expect(after?.covered).toBe(true);
    expect(Math.abs(before!.strokes - 50)).toBeLessThanOrEqual(1);
    expect(Math.abs(after!.strokes - 75)).toBeLessThanOrEqual(1);
    expect(Math.abs(before!.liftoffMs! - (W + 40_000))).toBeLessThan(500);
    expect(Math.abs(after!.liftoffMs! - (W + (off + 40) * 1000))).toBeLessThan(500);
  });

  it('un vol GPS qui franchit le trou n\'est pas couvert : la capture n\'est pas calculée à travers', () => {
    const { rec, off, track: trackOf } = resumed(20);
    const track = trackOf(1);
    const across = [flightSpan(track, 41, off + 100)];
    const [measured] = measureFlightPumping(rec, P, track, buildCumulativeTrack(track), across);
    expect(measured?.covered).toBe(false);
    // Sans la coupure, le trou passait pour mesuré.
    const [whole] = measureFlightPumping(rec, { ...P, captureBreakS: Infinity }, track, buildCumulativeTrack(track), across);
    expect(whole?.covered).toBe(true);
  });

  it('sans trou, les fenêtres mesurées sont la capture entière, comme avant', () => {
    const rec = capture({ liftoffS: 40, pumpHz: 1 });
    const t = rec.series[0].t;
    expect(capturedWindows(rec, P)).toEqual([[t[0], t[t.length - 1]]]);
    expect(capturedWindows(rec, P)).toEqual(capturedWindows(rec, { captureBreakS: Infinity }));
  });
});

describe('pumping en voile sur foil', () => {
  const S = SPORT_PROFILES.wingfoil.pump!;

  it('a les constantes du pumping en wing, planche et kite, pas en bateau ni hors foil', () => {
    expect(SPORT_PROFILES.windsurf.pump).toBe(S);
    expect(SPORT_PROFILES.kite.pump).toBe(S);
    expect(SPORT_PROFILES.bateau.pump).toBeNull();
    expect(SPORT_PROFILES.running.pump).toBeNull();
    expect(S.minFlightS).toBeGreaterThan(0);
  });

  it("compte un pumping à 1,5 Hz en vol, pas les chocs de l'eau avant le décollage", () => {
    const p = measure(capture({ liftoffS: 40, pumpHz: 1.5, pumpFromS: 45, pumpToS: 95 }), 1, 41, 100, S);
    expect(Math.abs(p.strokes - 75)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.strokesPerMin! - 90) / 90).toBeLessThan(0.05);
  });

  it('ne fait pas une série d’un saut isolé en vol', () => {
    // Chute libre de 0,6 s, puis le choc de l'arrivée : un seul aller-retour de l'accélération.
    const jump = (t: number) => (t >= 70 && t < 70.6 ? -G : t >= 70.6 && t < 70.75 ? 3 * G : 0);
    const rec = synthImu({ durationS: 120, az: (t) => (t < 40 ? water(t) : chop(t) + jump(t)) });
    expect(measure(rec, 1, 41, 100, S).strokes).toBe(0);
  });

  it('donne les mêmes coups avec une capture à 50 Hz et à 200 Hz, une trace à 1 Hz et à 5 Hz', () => {
    const at = (rateHz: number) => {
      const from = 45;
      const pumping = (t: number) => (t >= from && t < 95 ? Math.sin(2 * Math.PI * 1.5 * (t - from)) : 0);
      return synthImu({
        durationS: 120, rateHz,
        az: (t) => (t < 40 ? water(t) : chop(t) + 0.3 * G * pumping(t)),
        ay: (t) => 0.1 * G * pumping(t),
        tilt: (t) => Math.PI / 6 + 0.1 * pumping(t),
      });
    };
    const results = [measure(at(50), 1, 41, 100, S), measure(at(200), 1, 41, 100, S), measure(at(200), 5, 41, 100, S)];
    for (const r of results) expect(Math.abs(r.strokes - results[0].strokes)).toBeLessThanOrEqual(1);
    for (const r of results) expect(Math.abs(r.perStrokeM! - results[0].perStrokeM!) / results[0].perStrokeM!).toBeLessThan(0.03);
  });
});

/** Pompe verticale de 0,3 g sur des plages [début, fin, Hz], buste qui bascule à chaque pompe ; chocs de l'eau avant `liftoffS`, clapot léger après. */
const pumpCapture = (plages: [number, number, number][], liftoffS: number, durationS: number, rateHz = 100, extra: (t: number) => number = () => 0): ImuRecording => {
  const pumping = (t: number) => {
    for (const [a, b, hz] of plages) if (t >= a && t < b) return Math.sin(2 * Math.PI * hz * (t - a));
    return 0;
  };
  return synthImu({
    durationS, rateHz,
    az: (t) => (t < liftoffS ? water(t) : chop(t) + 0.3 * G * pumping(t) + extra(t)),
    ay: (t) => 0.1 * G * pumping(t),
    tilt: (t) => Math.PI / 6 + 0.2 * Math.sin(2 * Math.PI * 0.1 * t) + 0.1 * pumping(t),
  });
};

/** Trace à `hz` points par seconde sur `durationS`, vitesse tirée de `speed` (m/s). */
const trackWith = (hz: number, durationS: number, speed: (t: number) => number = speedAt): TrackPoint[] =>
  Array.from({ length: durationS * hz + 1 }, (_, k) => {
    const t = k / hz;
    const timeMs = W + t * 1000;
    return { lat: 43.4, lon: 3.6, time: new Date(timeMs), timeMs, speedMs: speed(t), smoothedSpeedMs: speed(t), bearing: 0, speedSource: 'doppler' };
  });

/** Pumping des vols [début, fin] (secondes) sur une trace à `hz`. */
const measureFlights = (rec: ImuRecording, track: TrackPoint[], vols: [number, number][], p: PumpDetection = P): (FlightPumping | null)[] =>
  measureFlightPumping(rec, p, track, buildCumulativeTrack(track), vols.map(([a, b], k) => flightSpan(track, a, b, k + 1)));

/** Séries de l'ancien calcul, sans la cadence : tous les coups du vol, groupés par leur seul écart. */
const seriesWithoutCadence = (rec: ImuRecording, track: TrackPoint[], fromS: number, toS: number, p: PumpDetection = P) => {
  const c = flightCapture(rec, p, capturedWindows(rec, p), flightSpan(track, fromS, toS));
  expect(c).not.toBeNull();
  return pumpSeries(pumpStrokes(c!.v, c!.from, c!.v.n, p).map((i) => i * c!.v.dt), p);
};

describe('pumping : séries validées par leur cadence', () => {
  it('trouve la série de 20 s d’un vol de 60 s, et la part du vol pompée', () => {
    const rec = pumpCapture([[50, 70, 1.5]], 40, 120);
    const [p] = measureFlights(rec, trackWith(1, 120), [[40, 100]]);
    expect(p!.series).toHaveLength(1);
    const [s] = p!.series;
    expect(Math.abs(s.durationS - 20)).toBeLessThan(1);
    expect(Math.abs(s.strokes - 30)).toBeLessThanOrEqual(1);
    expect(Math.abs(s.strokesPerMin - 90) / 90).toBeLessThan(0.03);
    expect(s.flight).toBe(1);
    expect(Math.abs(s.startMs - (W + 50_000))).toBeLessThan(1000);
    expect(Math.abs(p!.measuredS - 60)).toBeLessThan(1);
    expect(Math.abs(p!.pumpShare - 1 / 3)).toBeLessThan(0.03);
    // Les sommes du vol sont celles de ses séries.
    expect(p!.strokes).toBe(s.strokes);
    expect(p!.pumpS).toBeCloseTo(s.durationS, 9);
  });

  it('un coup manqué ne baisse pas la cadence (V5-4)', () => {
    // 20 coups à 0,6 s, le dixième effacé.
    const strokesS = Array.from({ length: 20 }, (_, k) => k * 0.6).filter((_, k) => k !== 9);
    expect(strokesCadence(strokesS)).toBeCloseTo(100, 6);
  });

  it.each([1, 5])('dans une capture, un coup sauté laisse la cadence de la série et du vol (%i Hz)', (hz) => {
    const [p] = measureFlights(pumpCapture([[50, 58, 1.5], [58 + 2 / 3, 66, 1.5]], 40, 120), trackWith(hz, 120), [[40, 100]]);
    expect(p!.series).toHaveLength(1);
    const [s] = p!.series;
    expect(Math.max(...s.strokesMs.slice(1).map((t, k) => t - s.strokesMs[k]))).toBeGreaterThan(1200);
    expect((s.strokes / s.durationS) * 60).toBeLessThan(88);
    expect(Math.abs(s.strokesPerMin - 90)).toBeLessThan(1);
    expect(p!.strokesPerMin).toBeCloseTo(s.strokesPerMin, 9);
  });

  it('cadence du vol et de la session : moyenne des séries, pondérée par leur durée', () => {
    const [p] = measureFlights(pumpCapture([[45, 55, 1.5], [65, 85, 2]], 40, 120), trackWith(1, 120), [[40, 100]]);
    expect(p!.series).toHaveLength(2);
    const [a, b] = p!.series;
    const mean = (a.strokesPerMin * a.durationS + b.strokesPerMin * b.durationS) / (a.durationS + b.durationS);
    expect(p!.strokesPerMin).toBeCloseTo(mean, 9);
    const other = { ...p!, strokesPerMin: 60, pumpS: 10 };
    expect(summarizePumping([p, other, { ...p!, strokesPerMin: null, pumpS: 0 }]).strokesPerMin)
      .toBeCloseTo((mean * p!.pumpS + 600) / (p!.pumpS + 10), 9);
  });

  it('ne fait pas de série d’un clapot irrégulier, que l’ancien calcul prenait pour du pumping', () => {
    // Bosses de 0,3 g (une oscillation de 0,5 s) espacées de 0,6 à 2,4 s, sans régularité, tout le vol.
    const gaps = [0.6, 1.9, 1.1, 2.4, 0.8, 1.6, 2.2, 0.7, 1.35, 2.05, 0.95, 1.75];
    const bumps: number[] = [];
    for (let t = 42, k = 0; t < 99; t += gaps[k++ % gaps.length]) bumps.push(t);
    const bump = (t: number) => {
      for (const b of bumps) if (t >= b && t < b + 0.5) return -0.3 * G * Math.sin((2 * Math.PI * (t - b)) / 0.5);
      return 0;
    };
    const rec = pumpCapture([], 40, 120, 100, bump);
    const track = trackWith(1, 120);
    const [p] = measureFlights(rec, track, [[40, 100]]);
    expect(p!.series).toHaveLength(0);
    expect(p!.strokes).toBe(0);
    expect(p!.pumpShare).toBe(0);
    // Contre-épreuve : sans la cadence, les bosses faisaient une série.
    expect(seriesWithoutCadence(rec, track, 40, 100).length).toBeGreaterThan(0);
  });

  it.each([3.5, 0.5])('ne fait pas de série d’une oscillation régulière hors de la plage de cadence (%s Hz)', (hz) => {
    const rec = pumpCapture([[45, 95, hz]], 40, 120);
    const track = trackWith(1, 120);
    const [p] = measureFlights(rec, track, [[40, 100]]);
    expect(p!.series).toHaveLength(0);
    expect(seriesWithoutCadence(rec, track, 40, 100).length).toBeGreaterThan(0);
  });

  it('garde entière une pompe régulière de 3 min : aucune durée plafond', () => {
    const rec = pumpCapture([[50, 230, 1.5]], 40, 320);
    const [p] = measureFlights(rec, trackWith(1, 320), [[40, 300]]);
    expect(p!.series).toHaveLength(1);
    expect(Math.abs(p!.series[0].strokes - 270)).toBeLessThanOrEqual(2);
    expect(Math.abs(p!.series[0].durationS - 180)).toBeLessThan(1);
  });

  it('donne la vitesse avant et après la série, et la distance par coup', () => {
    // 6 m/s jusqu'à 50 s, puis la vitesse tombe à 4 m/s pendant la série, jusqu'à 70 s.
    const speed = (t: number) => (t < 50 ? 6 : t < 70 ? 6 - (t - 50) * 0.1 : 4);
    const rec = pumpCapture([[50, 70, 1.5]], 40, 120);
    const [p] = measureFlights(rec, trackWith(1, 120, speed), [[40, 100]]);
    const [s] = p!.series;
    expect(s.speedBeforeMs).toBeGreaterThan(s.speedAfterMs);
    expect(Math.abs(s.speedBeforeMs - 6)).toBeLessThan(0.2);
    expect(Math.abs(s.speedAfterMs - 4)).toBeLessThan(0.2);
    expect(Math.abs(s.perStrokeM - s.distanceM / s.strokes)).toBeLessThan(1e-9);
    // Vers 5 m/s, 1,5 coup par seconde.
    expect(s.perStrokeM).toBeGreaterThan(3);
    expect(s.perStrokeM).toBeLessThan(3.7);
    expect(s.end).toBeGreaterThan(s.start);
  });

  it('donne les mêmes séries avec une capture à 50 et à 200 Hz, une trace à 1 et à 5 Hz', () => {
    const plages: [number, number, number][] = [[48, 60, 1.5], [72, 92, 1.2]];
    const at = (rateHz: number, trackHz: number) => measureFlights(pumpCapture(plages, 40, 120, rateHz), trackWith(trackHz, 120), [[40, 100]])[0]!.series;
    const results = [at(50, 1), at(200, 1), at(200, 5), at(50, 5)];
    for (const r of results) {
      expect(r).toHaveLength(2);
      r.forEach((s, k) => {
        const ref = results[0][k];
        expect(Math.abs(s.strokes - ref.strokes)).toBeLessThanOrEqual(1);
        expect(Math.abs(s.durationS - ref.durationS)).toBeLessThan(0.5);
        expect(Math.abs(s.startMs - ref.startMs)).toBeLessThan(500);
        expect(Math.abs(s.perStrokeM - ref.perStrokeM) / ref.perStrokeM).toBeLessThan(0.03);
        expect(Math.abs(s.strokesPerMin - ref.strokesPerMin)).toBeLessThan(2);
      });
    }
  });
});

describe('pumping : séries de la session', () => {
  // Deux vols : le premier pompe deux fois (10 s, puis 25 s), le second une fois (15 s).
  const rec = pumpCapture([[45, 55, 1.5], [70, 95, 1.5], [125, 140, 1.5]], 40, 180);
  const track = trackWith(1, 180);
  const list = measureFlights(rec, track, [[40, 100], [110, 170]]);

  it('numérote les séries de tous les vols dans l’ordre', () => {
    const series = sessionPumpSeries([list[0], null, list[1]]);
    expect(series.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(series.map((s) => s.flight)).toEqual([1, 1, 2]);
    // Le premier coup compté vient une demi-pompe après le début de la pompe : un peu moins que la durée pompée.
    [10, 25, 15].forEach((d, k) => expect(Math.abs(series[k].durationS - d)).toBeLessThan(1));
  });

  it('range le podium des plus longues séries', () => {
    const podium = longestPumpSeries(sessionPumpSeries(list), 3);
    expect(podium.map((s) => s.n)).toEqual([2, 3, 1]);
    expect(longestPumpSeries(sessionPumpSeries(list), 2)).toHaveLength(2);
  });

  it('résume la session : séries, temps de vol mesuré, part pompée', () => {
    const sum = summarizePumping([...list, null]);
    expect(sum.series).toBe(3);
    expect(sum.measured).toBe(2);
    expect(sum.flightS).toBeCloseTo(list[0]!.measuredS + list[1]!.measuredS, 9);
    expect(Math.abs(sum.pumpS - 50)).toBeLessThan(2);
    expect(sum.pumpShare).toBeCloseTo(sum.pumpS / sum.flightS, 9);
    expect(sum.strokesPerMin! / 90).toBeCloseTo(1, 1);
  });

  it('range à égalité de durée la première de la session en tête', () => {
    const s = (n: number, durationS: number) => ({ n, durationS } as MeasuredPumpSeries & { n: number });
    expect(longestPumpSeries([s(1, 10), s(2, 12), s(3, 12)], 3).map((x) => x.n)).toEqual([2, 3, 1]);
  });
});

describe('vols d’une suite de plages actives', () => {
  /** Trace à `hz` points par seconde, en action de 10 à 40 s, de 50 à 55 s, puis de 70 à 100 s, avec un trou de 20 s à 85 s. */
  const setup = (hz: number) => {
    const points: TrackPoint[] = [];
    for (let k = 0; k <= 120 * hz; k++) {
      const t = k / hz;
      if (t > 85 && t < 105) continue;
      const timeMs = W + t * 1000;
      points.push({ lat: 43.4, lon: 3.6, time: new Date(timeMs), timeMs, speedMs: 5, smoothedSpeedMs: 5, bearing: 0, speedSource: 'doppler' });
    }
    const t = (i: number) => (points[i].timeMs - W) / 1000;
    // Le trou, immobile (points posés au même endroit), est inactif dans le masque, comme `computeActivityMask`
    // le poserait ; c'est le masque seul qui coupe (Q56), pas la durée du pas.
    const mask = points.map((_, i) => ((t(i) > 10 && t(i) <= 40) || (t(i) > 50 && t(i) <= 55) || (t(i) > 70 && t(i) <= 120)) && t(i) !== 105);
    return { points, runs: activeRuns(points, mask) };
  };

  it.each([1, 5])('garde les vols assez longs, numérotés dans l’ordre, coupés au trou de la trace (%s Hz)', (hz) => {
    const { points, runs } = setup(hz);
    const spans = flightSpans(points, buildCumulativeTrack(points), runs, 10);
    expect(spans.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(spans.map((s) => s.durationS)).toEqual([30, 15, 15]);
    // 5 m/s le long du vol.
    expect(spans[0].distanceM).toBeCloseTo(150, 6);
    expect(spans[0].startMs).toBe(W + 10_000);
    expect(spans[2].startMs).toBe(W + 105_000);
  });

  it('les garde tous sans durée minimale', () => {
    const { points, runs } = setup(1);
    expect(flightSpans(points, buildCumulativeTrack(points), runs, 0).map((s) => s.durationS)).toEqual([30, 5, 15, 15]);
  });
});

describe('pumping en voile sur foil : réglage du 06/11 (n° 27)', () => {
  const S = SPORT_PROFILES.wingfoil.pump!;
  /** Saut de 70 à 70,9 s, en heures. */
  const jump = { takeoffMs: W + 70_000, landingMs: W + 70_900 };
  const seriesOf = (rec: ImuRecording, track: TrackPoint[], p: PumpDetection, jumps: { takeoffMs: number; landingMs: number }[] = []) =>
    measureFlightPumping(rec, p, track, buildCumulativeTrack(track), [flightSpan(track, 41, 100)], jumps)[0]!.series;

  it('un saut n’a aucun coup et coupe la série en deux', () => {
    const rec = pumpCapture([[50, 90, 1.7]], 40, 120);
    const track = trackWith(1, 120);
    expect(seriesOf(rec, track, S)).toHaveLength(1);
    const cut = seriesOf(rec, track, S, [jump]);
    expect(cut).toHaveLength(2);
    // Un demi-coup de part et d'autre des coups comptés : aucun coup de −0,5 s à +1 s.
    const halfPeriodMs = 500 / 1.7;
    expect(cut[0].endMs - halfPeriodMs).toBeLessThanOrEqual(jump.takeoffMs - S.jumpMaskBeforeS * 1000);
    expect(cut[1].startMs + halfPeriodMs).toBeGreaterThanOrEqual(jump.landingMs + S.jumpMaskAfterS * 1000);
    expect(cut[0].strokes + cut[1].strokes).toBeLessThan(seriesOf(rec, track, S)[0].strokes);
  });

  it('donne les mêmes séries autour d’un saut à 50 et 200 Hz, à 1 et 5 Hz', () => {
    const at = (rateHz: number, hz: number) => seriesOf(pumpCapture([[50, 90, 1.7]], 40, 120, rateHz), trackWith(hz, 120), S, [jump]);
    const reference = at(100, 1);
    for (const [rateHz, hz] of [[50, 1], [200, 1], [100, 5]]) {
      const other = at(rateHz, hz);
      expect(other).toHaveLength(reference.length);
      other.forEach((s, k) => expect(Math.abs(s.strokes - reference[k].strokes)).toBeLessThanOrEqual(1));
    }
  });

  it('ne compte pas un rythme à 42 coups par minute ; le surf, si', () => {
    const rec = pumpCapture([[50, 90, 0.7]], 40, 120);
    const track = trackWith(1, 120);
    expect(seriesOf(rec, track, S)).toHaveLength(0);
    expect(seriesOf(rec, track, P).length).toBeGreaterThan(0);
  });

  it('valide une pompe à 140 coups par minute', () => {
    const [s] = seriesOf(pumpCapture([[50, 80, 140 / 60]], 40, 120), trackWith(1, 120), S);
    expect(Math.abs(s.strokesPerMin - 140) / 140).toBeLessThan(0.05);
  });

  it('demande 5 coups : 4 ne font pas une série, 6 oui', () => {
    const track = trackWith(1, 120);
    const burst = (strokes: number) => seriesOf(pumpCapture([[60, 60 + strokes / 1.7, 1.7]], 40, 120), track, { ...S, minSeriesS: 0 });
    expect(burst(4)).toHaveLength(0);
    expect(burst(6)).toHaveLength(1);
  });

  it('ne compte pas une relance de moins de 5 s, ni dans les séries ni dans les totaux, en voile comme en surf', () => {
    const track = trackWith(1, 120);
    const rec = pumpCapture([[50, 53.5, 1.7], [70, 80, 1.7]], 40, 120);
    for (const p of [S, P]) {
      const at = (minSeriesS: number) => measureFlightPumping(rec, { ...p, minSeriesS }, track, buildCumulativeTrack(track), [flightSpan(track, 41, 100)])[0]!;
      const all = at(0);
      const kept = at(p.minSeriesS);
      expect(all.series).toHaveLength(2);
      expect(kept.series).toEqual([all.series[1]]);
      expect(kept.strokes).toBe(all.series[1].strokes);
      expect(kept.pumpS).toBeCloseTo(all.series[1].durationS);
    }
  });

  it('garde une série de 5 s juste, pas une de 4,9 s', () => {
    const strokes = (durationS: number) => Array.from({ length: 10 }, (_, k) => (k * durationS) / 10);
    expect(pumpSeries(strokes(5.01), S)).toHaveLength(1);
    expect(pumpSeries(strokes(4.9), S)).toHaveLength(0);
  });

  it('retire les coups isolés aux bords d’une série en voile, pas en surf', () => {
    const strokes = [0, 1.4, 1.9, 2.4, 2.9, 3.4, 3.9, 5.3];
    const [trimmed] = pumpSeries(strokes, { ...S, minSeriesS: 0 });
    expect(trimmed.strokes).toBe(6);
    expect(trimmed.startS).toBeCloseTo(1.15);
    expect(trimmed.endS).toBeCloseTo(4.15);
    expect(pumpSeries(strokes, P)[0].strokes).toBe(8);
  });

  it('ne prend pas pour décollage le calme d’avant le creux de vitesse', () => {
    // Chocs jusqu'à 32 s, puis calme ; la vitesse tombe à 36 s sans choc, et le vol part à 40 s.
    const rec = synthImu({ durationS: 120, az: (t) => (t < 32 ? water(t) : chop(t)) });
    const track = trackWith(1, 120, (t) => (t < 34 ? 5 : t < 36 ? 5 - (t - 34) * 2 : t < 40 ? 1 + (t - 36) : 5));
    const flight = flightSpan(track, 40, 100);
    expect(liftoffFloorMs(track, flight, S)).toBe(W + 36_000);
    const without = flightCapture(rec, S, capturedWindows(rec, S), flight);
    expect(Math.abs(without!.liftoff! * without!.v.dt - (32 - (40 - S.liftoffSearchBeforeS)))).toBeLessThan(1);
    expect(measureFlightPumping(rec, S, track, buildCumulativeTrack(track), [flight])[0]!.liftoffMs).toBeNull();
  });

  it('dit la part du vol que couvre la capture, sans ce qui précède le vol', () => {
    // Capture coupée à 70 s, vol de 50 à 90 s : 20 s couvertes, quel que soit le décollage trouvé avant le vol.
    const rec = synthImu({ durationS: 70, az: (t) => (t < 47 ? water(t) : chop(t)) });
    const track = trackWith(1, 120, (t) => (t < 49 ? 2 : 5));
    const list = measureFlightPumping(rec, S, track, buildCumulativeTrack(track), [flightSpan(track, 50, 90)]);
    expect(Math.abs(list[0]!.coveredS - 20)).toBeLessThan(0.1);
    expect(Math.abs(summarizePumping(list).coveredS - 20)).toBeLessThan(0.1);
    expect(list[0]!.measuredS).toBeGreaterThan(list[0]!.coveredS);
  });

  it('garde le décollage d’une trace sans creux avant le vol', () => {
    const rec = synthImu({ durationS: 120, az: (t) => (t < 42 ? water(t) : chop(t)) });
    const track = trackWith(1, 120, (t) => (t < 41 ? 2 : 5));
    const [p] = measureFlightPumping(rec, S, track, buildCumulativeTrack(track), [flightSpan(track, 41, 100)]);
    expect(Math.abs(p!.liftoffMs! - (W + 42_000))).toBeLessThan(1000);
  });
});

describe('capture gardée entière pour le pumping', () => {
  it('sur foil, Pumping coché, pour un calcul qui le mesure sans l’élaguer', () => {
    const S = SPORT_PROFILES.wingfoil.pump;
    expect(keepsWholeCaptureForPumping(S, true, true)).toBe(true);
    expect(keepsWholeCaptureForPumping(S, false, true)).toBe(false);
    expect(keepsWholeCaptureForPumping(S, true, false)).toBe(false);
    expect(keepsWholeCaptureForPumping(null, true, true)).toBe(false);
    expect(keepsWholeCaptureForPumping({ ...S!, pruneCapture: true }, true, true)).toBe(false);
  });
});
