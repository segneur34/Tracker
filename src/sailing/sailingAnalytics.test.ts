import { describe, expect, it } from 'vitest';
import type { PointData } from './pointData';
import { MISSING } from '../core/units';
import type { ManeuverLocation, ManeuverStats, WindReference } from './maneuvers';
import {
  calculateVmgStats, calculateWindStats, tackAngles, vmgBridgedHoles, vmgChartRows, vmgManeuverSpans, vmgSeries, windInputWarning, withWindAt, withoutWindAt,
  type VmgCell, type VmgStats,
} from './sailingAnalytics';

/** Forme des copies gelées : cases en chaînes `toFixed(1)`, comme avant le lot 79. */
type FrozenVmgStats = Omit<VmgStats, 'upStbd' | 'upPort' | 'downStbd' | 'downPort'> & Record<'upStbd' | 'upPort' | 'downStbd' | 'downPort', { max: string; avg: string }>;
/** Le résultat d'aujourd'hui dans la forme gelée, pour le comparer à l'identique. */
const asFrozen = (v: VmgStats): FrozenVmgStats => {
  const cell = (c: VmgCell) => ({ max: c.max.toFixed(1), avg: c.avg === null ? MISSING : c.avg.toFixed(1) });
  return { ...v, upStbd: cell(v.upStbd), upPort: cell(v.upPort), downStbd: cell(v.downStbd), downPort: cell(v.downPort) };
};
import { angleDiff } from '../core/angles';
import { analyzeSailing, segmentsRaw } from '../test/sailing.fixture';

const START_MS = Date.parse('2026-01-01T10:00:00Z');

/** Trace synthétique aux instants donnés (en secondes), cap et vitesse imposés. */
const buildTrackAt = (
  timesS: number[],
  bearingAt: (t: number) => number,
  speedAt: (t: number, bearing: number) => number,
  segmentStartAtS: number[] = []
): PointData[] =>
  timesS.map((t) => {
    const timeMs = START_MS + Math.round(t * 1000);
    const bearing = ((bearingAt(t) % 360) + 360) % 360;
    const speed = speedAt(t, bearing);
    return {
      lat: 43.6,
      lon: 3.8 + t * 0.0001,
      timeMs,
      smoothedSpeed: speed,
      bearing,
      ...(segmentStartAtS.includes(t) ? { segmentStart: true as const } : {}),
    };
  });

const regularTimes = (durationS: number, stepS: number): number[] => {
  const out: number[] = [];
  for (let t = 0; t <= durationS + 1e-9; t += stepS) out.push(Math.round(t * 1000) / 1000);
  return out;
};

/** Vitesse d'un wingfoil selon l'angle au vent : lent dans le cône, rapide au largue. */
const polar = (twa: number): number => {
  if (twa < 35) return 3;
  if (twa < 60) return 12;
  if (twa < 110) return 18;
  if (twa < 150) return 15;
  return 10;
};

/**
 * Session par bords, vent du nord : près tribord (315°), près bâbord (45°),
 * portant bâbord (135°), portant tribord (225°), chaque bord de `legS`
 * secondes avec des transitions de 6 s par l'arc court.
 */
const LEGS = [315, 45, 135, 225];
const legSession = (legS = 90, transitionS = 6) => {
  const bearingAt = (t: number): number => {
    const k = Math.min(LEGS.length - 1, Math.floor(t / legS));
    const from = LEGS[k];
    if (k === LEGS.length - 1) return from;
    const to = LEGS[k + 1];
    const into = t - k * legS;
    const start = legS - transitionS;
    if (into < start) return from;
    return from + angleDiff(to, from) * ((into - start) / transitionS);
  };
  // La vitesse ondule de ±1,5 nœud sur 20 s, pour que la pondération ait une prise.
  const speedAt = (t: number, bearing: number): number => polar(Math.abs(angleDiff(bearing, 0))) + 1.5 * Math.sin((2 * Math.PI * t) / 20);
  return { bearingAt, speedAt, durationS: LEGS.length * legS };
};

/**
 * Version d'avant le 27/10, moyennes par point : la référence que la version
 * en sommes cumulées doit retrouver sur une trace régulière. Les fenêtres au
 * travers sont sorties de ses moyennes comme du calcul (24/12).
 */
const legacyVmgStats = (trackData: PointData[], wind: WindReference, minSpeedKn: number, windowSeconds = 10): FrozenVmgStats => {
  const resolveWind = (w: WindReference, timeMs: number): number => (typeof w === 'function' ? w(timeMs) : w);
  const windowMs = windowSeconds * 1000;
  let maxUpStbd = 0, maxUpPort = 0, maxDownStbd = 0, maxDownPort = 0;
  let sumUpStbd = 0, sumUpPort = 0, sumDownStbd = 0, sumDownPort = 0;
  let cUpStbd = 0, cUpPort = 0, cDownStbd = 0, cDownPort = 0;
  const evaluateWindow = (i: number, j: number) => {
    let sumVmg = 0, sumSpeed = 0, sumTwa = 0, portCount = 0, stbdCount = 0, allAboveMin = true;
    for (let k = i; k <= j; k++) {
      const p = trackData[k];
      if (p.smoothedSpeed < minSpeedKn) allAboveMin = false;
      sumSpeed += p.smoothedSpeed;
      const diff = angleDiff(p.bearing, resolveWind(wind, p.timeMs));
      sumVmg += p.smoothedSpeed * Math.cos(diff * (Math.PI / 180));
      sumTwa += Math.abs(diff);
      if (diff < 0) stbdCount++; else portCount++;
    }
    const n = j - i + 1;
    return { avgSpeed: sumSpeed / n, avgVmg: sumVmg / n, twa: sumTwa / n, isStarboard: stbdCount > portCount, allAboveMin };
  };
  const windows: { start: number; end: number; avgVmg: number; allAboveMin: boolean }[] = [];
  let j = 0;
  for (let i = 0; i < trackData.length; i++) {
    if (j < i) j = i;
    while (j + 1 < trackData.length && trackData[j + 1].timeMs - trackData[i].timeMs <= windowMs) j++;
    if (trackData[j].timeMs - trackData[i].timeMs < windowMs * 0.8) {
      if (j === trackData.length - 1) break;
      continue;
    }
    const w = evaluateWindow(i, j);
    windows.push({ start: i, end: j, avgVmg: w.avgVmg, allAboveMin: w.allAboveMin });
    if (w.avgSpeed >= minSpeedKn) {
      const c = (w.avgVmg > 0 ? w.twa < 75 : w.twa > 105) ? 1 : 0;
      if (w.avgVmg > 0) {
        if (w.isStarboard) { if (w.avgVmg > maxUpStbd) maxUpStbd = w.avgVmg; sumUpStbd += w.avgVmg * c; cUpStbd += c; }
        else { if (w.avgVmg > maxUpPort) maxUpPort = w.avgVmg; sumUpPort += w.avgVmg * c; cUpPort += c; }
      } else {
        const absVmg = -w.avgVmg;
        if (w.isStarboard) { if (absVmg > maxDownStbd) maxDownStbd = absVmg; sumDownStbd += absVmg * c; cDownStbd += c; }
        else { if (absVmg > maxDownPort) maxDownPort = absVmg; sumDownPort += absVmg * c; cDownPort += c; }
      }
    }
  }
  const getTopVmg = (isUpwind: boolean) => {
    const candidates = windows
      .filter((w) => w.allAboveMin && (isUpwind ? w.avgVmg > 0 : w.avgVmg < 0))
      .map((w) => ({ start: w.start, end: w.end, val: Math.abs(w.avgVmg) }))
      .sort((a, b) => b.val - a.val);
    const tops: { val: string; path: [number, number][] }[] = [];
    const selected: { start: number; end: number }[] = [];
    for (const w of candidates) {
      if (tops.length >= 3) break;
      if (!selected.some((s) => Math.max(w.start, s.start) <= Math.min(w.end, s.end))) {
        tops.push({ val: w.val.toFixed(1), path: trackData.slice(w.start, w.end + 1).map((p) => [p.lat, p.lon] as [number, number]) });
        selected.push({ start: w.start, end: w.end });
      }
    }
    while (tops.length < 3) tops.push({ val: MISSING, path: [] });
    return tops;
  };
  return {
    upStbd: { max: maxUpStbd.toFixed(1), avg: cUpStbd > 0 ? (sumUpStbd / cUpStbd).toFixed(1) : '0.0' },
    upPort: { max: maxUpPort.toFixed(1), avg: cUpPort > 0 ? (sumUpPort / cUpPort).toFixed(1) : '0.0' },
    downStbd: { max: maxDownStbd.toFixed(1), avg: cDownStbd > 0 ? (sumDownStbd / cDownStbd).toFixed(1) : '0.0' },
    downPort: { max: maxDownPort.toFixed(1), avg: cDownPort > 0 ? (sumDownPort / cDownPort).toFixed(1) : '0.0' },
    topsUpwind: getTopVmg(true),
    topsDownwind: getTopVmg(false),
  };
};

const MIN_KN = 5;
const cells = (v: VmgStats | FrozenVmgStats): number[] =>
  [v.upStbd, v.upPort, v.downStbd, v.downPort].flatMap((c) => [Number(c.max), Number(c.avg)]);
const topVals = (v: VmgStats | FrozenVmgStats): number[] => [...v.topsUpwind, ...v.topsDownwind].map((t) => parseFloat(t.val));

const expectClose = (a: number[], b: number[], tolerance: number) => {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => expect(Math.abs(x - b[i]), `valeur ${i} : ${x} contre ${b[i]}`).toBeLessThanOrEqual(tolerance));
};

describe('calculateVmgStats', () => {
  const session = legSession();

  it('retrouve l\'ancienne version à 1 Hz et à 5 Hz, à 0,2 nœud près', () => {
    for (const stepS of [1, 0.2]) {
      const track = buildTrackAt(regularTimes(session.durationS, stepS), session.bearingAt, session.speedAt);
      const next = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!;
      const legacy = legacyVmgStats(track, 0, MIN_KN);
      expectClose(cells(next), cells(legacy), 0.2);
      expectClose(topVals(next), topVals(legacy), 0.2);
    }
  });

  it('donne le même résultat à 1 Hz et à 5 Hz', () => {
    const at1Hz = calculateVmgStats(buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt), 0, { minSpeedKn: MIN_KN })!;
    const at5Hz = calculateVmgStats(buildTrackAt(regularTimes(session.durationS, 0.2), session.bearingAt, session.speedAt), 0, { minSpeedKn: MIN_KN })!;
    expectClose(cells(at1Hz), cells(at5Hz), 0.15);
    expectClose(topVals(at1Hz), topVals(at5Hz), 0.15);
  });

  it('ne dépend pas de la répartition des points : un enregistreur au pas de 10 m donne la même VMG qu\'à 1 Hz', () => {
    // Un point tous les 10 m : la partie rapide d'une fenêtre a plus de points que la partie lente.
    const economic: number[] = [0];
    while (economic[economic.length - 1] < session.durationS) {
      const t = economic[economic.length - 1];
      const speedMs = session.speedAt(t, session.bearingAt(t)) * 0.514444;
      economic.push(Math.round((t + 10 / speedMs) * 1000) / 1000);
    }
    const regular = calculateVmgStats(buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt), 0, { minSpeedKn: MIN_KN })!;
    const sparse = calculateVmgStats(buildTrackAt(economic, session.bearingAt, session.speedAt), 0, { minSpeedKn: MIN_KN })!;
    cells(regular).forEach((x, i) => {
      const y = cells(sparse)[i];
      expect(Math.abs(x - y) / Math.max(x, 0.1), `case ${i} : ${x} contre ${y}`).toBeLessThanOrEqual(0.02);
    });
  });

  it('moyenne par bord pondérée par la durée : une cadence irrégulière donne la même moyenne que 1 Hz (lot 117)', () => {
    // Un seul bord au près tribord : 12 nœuds pendant 200 s, puis 8 nœuds pendant 200 s.
    const speedAt = (t: number) => (t < 200 ? 12 : 8);
    const regular = buildTrackAt(regularTimes(400, 1), () => 315, speedAt);
    // Premiers 200 s à 5 Hz, suivants à 0,5 Hz : les passages rapides ont dix fois plus de points.
    const irregular = buildTrackAt([...regularTimes(199.8, 0.2), ...regularTimes(400, 2).filter((t) => t >= 200)], () => 315, speedAt);
    const at1Hz = calculateVmgStats(regular, 0, { minSpeedKn: MIN_KN })!;
    const mixed = calculateVmgStats(irregular, 0, { minSpeedKn: MIN_KN })!;
    const middle = 10 * Math.cos(Math.PI / 4);
    expect(at1Hz.upStbd.avg).toBeCloseTo(middle, 0);
    // Pondérée par les points, la moyenne penchait vers le passage dense (écart d'environ 1,1 nœud ici) ; pondérée par la durée, elle reste au milieu.
    expect(Math.abs(mixed.upStbd.avg! - at1Hz.upStbd.avg!)).toBeLessThan(0.15);
  });

  it('compte tribord quand le cap est à gauche du vent, près positif et portant négatif', () => {
    const track = buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt);
    const v = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!;
    // 315° au près : tribord ; 45° : bâbord ; 135° portant bâbord ; 225° portant tribord.
    // La vitesse ondule de ±1,5 nœud : la moyenne des fenêtres retombe sur la polaire, le max un peu au-dessus.
    const up = 12 * Math.cos(Math.PI / 4);
    const down = 15 * Math.cos(Math.PI / 4);
    expect(Math.abs(v.upStbd.avg! - up)).toBeLessThan(0.5);
    expect(Math.abs(v.upPort.avg! - up)).toBeLessThan(0.5);
    expect(Math.abs(v.downPort.avg! - down)).toBeLessThan(0.5);
    expect(Math.abs(v.downStbd.avg! - down)).toBeLessThan(0.5);
    expect(v.upStbd.max).toBeGreaterThan(up);
    expect(v.upStbd.max).toBeLessThan(up + 1.2);
    expect(v.downPort.max).toBeGreaterThan(down);
    expect(v.downPort.max).toBeLessThan(down + 1.2);
    expect(v.topsUpwind[0].path.length).toBeGreaterThan(1);
    expect(v.topsDownwind[0].path.length).toBeGreaterThan(1);
  });

  it('accepte un vent fonction du temps, égal au vent fixe quand il ne tourne pas', () => {
    const track = buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt);
    const fixed = calculateVmgStats(track, 90, { minSpeedKn: MIN_KN })!;
    const timed = calculateVmgStats(track, () => 90, { minSpeedKn: MIN_KN })!;
    expect(cells(timed)).toEqual(cells(fixed));
    expect(topVals(timed)).toEqual(topVals(fixed));
  });

  it('ne compte rien sur le pas de reprise d\'une pause, ni les fenêtres trop courtes', () => {
    // Un bord au près à 12 nœuds, coupé par une pause de 8 s : le pas de reprise pèse zéro.
    const times = [...regularTimes(30, 1), ...regularTimes(30, 1).map((t) => t + 38)];
    const track = buildTrackAt(times, () => 315, () => 12, [38]);
    const v = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!;
    expect(v.upStbd.max).toBeCloseTo(12 * Math.cos(Math.PI / 4), 1);
    expect(v.upStbd.avg).toBeCloseTo(12 * Math.cos(Math.PI / 4), 1);
  });

  it("sans trou, la distance du pas n'a aucun effet (neutre)", () => {
    const plain = buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt);
    const withStep = plain.map((p) => ({ ...p, stepDistanceM: 1234 }));
    expect(calculateVmgStats(withStep, 0, { minSpeedKn: MIN_KN })).toEqual(calculateVmgStats(plain, 0, { minSpeedKn: MIN_KN }));
  });

  it('trou de trace (lot 100) : le pas du trou compte pour sa distance, pas pour la vitesse lissée du point de reprise', () => {
    // Bord au près à 12 nœuds ; trou de 60 s au milieu, bornée par la corde : le bateau n'a fait que 6 nœuds en moyenne.
    const build = (stepS: number): PointData[] => {
      const times = [...regularTimes(30, stepS), ...regularTimes(30, stepS).map((t) => t + 90)];
      const track = buildTrackAt(times, () => 315, () => 12);
      const resume = track.findIndex((p, k) => k > 0 && p.timeMs - track[k - 1].timeMs > 10_000);
      const gapDistanceM = 12 * 0.514444 * 60 * 0.5;
      return track.map((p, k) => (k === resume ? { ...p, stepDistanceM: gapDistanceM } : { ...p, stepDistanceM: 12 * 0.514444 * (stepS) }));
    };
    const at1 = calculateVmgStats(build(1), 0, { minSpeedKn: MIN_KN, windowSeconds: 120 })!;
    const at5 = calculateVmgStats(build(0.2), 0, { minSpeedKn: MIN_KN, windowSeconds: 120 })!;
    const full = 12 * Math.cos(Math.PI / 4);
    // Fenêtre de 120 s (au-delà du trou) : avant le lot 100 la vitesse lissée de 12 nœuds courait sur les 60 s du trou
    // (8,485 partout) ; maintenant le trou pèse 6 nœuds : 60 s à 12 + 60 s à 6, sur 120 s, soit 9 nœuds de vitesse, 6,364 de VMG.
    expect(at1.upStbd.max).toBeLessThan(full - 1);
    expect(at1.upStbd.avg).toBeCloseTo(9 * Math.cos(Math.PI / 4), 0);
    expect(at5.upStbd.avg).toBeCloseTo(at1.upStbd.avg!, 1);
  });

  it('rend null sans trace ou sans vent', () => {
    expect(calculateVmgStats([], 0, { minSpeedKn: MIN_KN })).toBeNull();
    const track = buildTrackAt(regularTimes(30, 1), () => 315, () => 12);
    expect(calculateVmgStats(track, null, { minSpeedKn: MIN_KN })).toBeNull();
  });

  it('rend null sans fenêtre de moyennage, plutôt que des zéros (lot 253), à 1 Hz comme à 5 Hz', () => {
    for (const stepS of [1, 0.2]) {
      const track = buildTrackAt(regularTimes(120, stepS), () => 315, () => 12);
      expect(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, windowSeconds: 0 })).toBeNull();
      expect(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, windowSeconds: -10 })).toBeNull();
      expect(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, windowSeconds: 10 })).not.toBeNull();
    }
  });
});

const fakeManeuver = (localWind: number, timeMs: number): ManeuverLocation => ({
  lat: 43.6, lon: 3.8, type: 'tack', success: true, lostFlightS: 0, tack: 'starboard', takeoff: false, vmin: 6, localWind, timeMs, trackIndex: 0, stableHeadings: true,
  windCriteria: { conservation: 0.5, success: true }, entrySpeed: 12, conservation: 0.5, relaunchS: 4, headingChange: 90,
  distanceM: 40, windwardGainM: 10, apexIndex: 0, entryIndex: 0, exitIndex: 0, rotationEndIndex: 0, entryHeading: 315, exitHeading: 45, path: [],
});

describe('calculateWindStats', () => {
  it('affiche 0° et non 360° pour un vent moyen à 359,8°', () => {
    const stats: ManeuverStats = {
      tackSuccess: 3, tackFail: 0, jibeSuccess: 0, jibeFail: 0, undecided: 0,
      rejected: { slowEntry: 0, incoherent: 0, still: 0, unclassified: 0, tooShort: 0, fullTurn: 0, noFlight: 0 },
      rejectedTurns: [],
      locations: [fakeManeuver(359.7, START_MS + 60_000), fakeManeuver(359.9, START_MS + 180_000), fakeManeuver(359.8, START_MS + 300_000)],
    };
    const wind = calculateWindStats(stats, 0)!;
    expect(wind.avgWind).toBe(0);
    expect(wind.minWind).toBe(0);
    expect(wind.maxWind).toBe(0);
  });

  it('ne suit pas le vent aux manœuvres de sens incertain (lot 44)', () => {
    const stats: ManeuverStats = {
      tackSuccess: 2, tackFail: 0, jibeSuccess: 0, jibeFail: 0, undecided: 2,
      rejected: { slowEntry: 0, incoherent: 0, still: 0, unclassified: 0, tooShort: 0, fullTurn: 0, noFlight: 0 },
      rejectedTurns: [],
      locations: [
        fakeManeuver(10, START_MS + 60_000),
        { ...fakeManeuver(190, START_MS + 120_000), type: 'undecided' },
        fakeManeuver(20, START_MS + 180_000),
        { ...fakeManeuver(200, START_MS + 240_000), type: 'undecided' },
      ],
    };
    const wind = calculateWindStats(stats, 15)!;
    expect(wind.count).toBe(2);
    expect(wind.avgWind).toBe(15);
    expect(wind.maneuverIndices).toHaveLength(2);
  });

  it('la tendance ne se dit qu\'à partir de 30 min de la première à la dernière manœuvre (24/12)', () => {
    // Neuf virements dont le vent tourne de 10° à droite en tout.
    const overMinutes = (minutes: number) =>
      calculateWindStats({
        tackSuccess: 9, tackFail: 0, jibeSuccess: 0, jibeFail: 0, undecided: 0,
        rejected: { slowEntry: 0, incoherent: 0, still: 0, unclassified: 0, tooShort: 0, fullTurn: 0, noFlight: 0 },
        rejectedTurns: [],
        locations: Array.from({ length: 9 }, (_, k) => fakeManeuver((k * 10) / 8, START_MS + (k * minutes * 60_000) / 8)),
      }, 5)!;
    expect(overMinutes(10).slopePerHour).toBeNull();
    expect(overMinutes(10).avgWind).toBe(5);
    expect(overMinutes(29.9).slopePerHour).toBeNull();
    expect(overMinutes(30).slopePerHour).toBeCloseTo(20, 6);
    expect(overMinutes(40).slopePerHour).toBeCloseTo(15, 6);
  });

  it('sans sa fonction, passé par un message puis rebâti par `withWindAt` : le même vent à chaque instant (lot 235)', () => {
    const stats: ManeuverStats = {
      tackSuccess: 4, tackFail: 0, jibeSuccess: 0, jibeFail: 0, undecided: 0,
      rejected: { slowEntry: 0, incoherent: 0, still: 0, unclassified: 0, tooShort: 0, fullTurn: 0, noFlight: 0 },
      rejectedTurns: [],
      // Un trou de 40 min entre la deuxième et la troisième : le vent n'y est pas interpolé, c'est le vent global (12°).
      locations: [
        fakeManeuver(350, START_MS + 60_000), fakeManeuver(10, START_MS + 300_000),
        fakeManeuver(30, START_MS + 2_700_000), fakeManeuver(20, START_MS + 3_000_000),
      ],
    };
    const wind = calculateWindStats(stats, 12)!;
    const data = withoutWindAt(wind);
    expect('windAt' in data).toBe(false);
    expect(data.samples).toHaveLength(4);
    const rebuilt = withWindAt(structuredClone(data), 12);
    const times = Array.from({ length: 200 }, (_, i) => START_MS - 300_000 + i * 20_000);
    const values = times.map((t) => wind.windAt(t));
    expect(times.map((t) => rebuilt.windAt(t))).toEqual(values);
    expect(values.some((v) => v === 12)).toBe(true);
    expect(values.some((v) => v !== 12)).toBe(true);
    expect(withoutWindAt(rebuilt)).toStrictEqual(data);
  });
});

/**
 * Copie gelée de `calculateVmgStats` d'avant le lot 56 (objets par fenêtre, filtre et tri du podium). Ses moyennes ont
 * suivi la décision du 24/12 : sans les fenêtres au travers (75° à 105° du vent), « — » sans aucune ; max et podiums
 * restent ceux d'avant le lot 56.
 */
const frozenVmgStats = (trackData: PointData[], wind: WindReference, minSpeedKn: number, windowSeconds = 10): FrozenVmgStats | null => {
  if (trackData.length === 0) return null;
  const resolveWind = (w: WindReference, timeMs: number): number => (typeof w === 'function' ? w(timeMs) : w);
  const windowMs = windowSeconds * 1000;
  const n = trackData.length;
  const cumDt = new Float64Array(n);
  const cumSpeedDt = new Float64Array(n);
  const cumVmgDt = new Float64Array(n);
  const cumStbdDt = new Float64Array(n);
  const cumTwaDt = new Float64Array(n);
  const cumBelow = new Int32Array(n);
  cumBelow[0] = trackData[0].smoothedSpeed < minSpeedKn ? 1 : 0;
  for (let k = 1; k < n; k++) {
    const p = trackData[k];
    const dt = p.segmentStart ? 0 : Math.max(0, (p.timeMs - trackData[k - 1].timeMs) / 1000);
    const diff = angleDiff(p.bearing, resolveWind(wind, p.timeMs));
    const vmg = p.smoothedSpeed * Math.cos(diff * (Math.PI / 180));
    cumDt[k] = cumDt[k - 1] + dt;
    cumSpeedDt[k] = cumSpeedDt[k - 1] + p.smoothedSpeed * dt;
    cumVmgDt[k] = cumVmgDt[k - 1] + vmg * dt;
    cumStbdDt[k] = cumStbdDt[k - 1] + (diff < 0 ? dt : 0);
    cumTwaDt[k] = cumTwaDt[k - 1] + Math.abs(diff) * dt;
    cumBelow[k] = cumBelow[k - 1] + (p.smoothedSpeed < minSpeedKn ? 1 : 0);
  }
  let maxUpStbd = 0, maxUpPort = 0, maxDownStbd = 0, maxDownPort = 0;
  let sumUpStbd = 0, sumUpPort = 0, sumDownStbd = 0, sumDownPort = 0;
  let cUpStbd = 0, cUpPort = 0, cDownStbd = 0, cDownPort = 0;
  const windows: { start: number; end: number; avgVmg: number; allAboveMin: boolean }[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (j < i) j = i;
    while (j + 1 < n && trackData[j + 1].timeMs - trackData[i].timeMs <= windowMs) j++;
    if (trackData[j].timeMs - trackData[i].timeMs < windowMs * 0.8) {
      if (j === n - 1) break;
      continue;
    }
    const durationS = cumDt[j] - cumDt[i];
    if (durationS <= 0) continue;
    const avgSpeed = (cumSpeedDt[j] - cumSpeedDt[i]) / durationS;
    const avgVmg = (cumVmgDt[j] - cumVmgDt[i]) / durationS;
    const isStarboard = cumStbdDt[j] - cumStbdDt[i] > durationS / 2;
    const allAboveMin = cumBelow[j] - (i > 0 ? cumBelow[i - 1] : 0) === 0;
    windows.push({ start: i, end: j, avgVmg, allAboveMin });
    if (avgSpeed >= minSpeedKn) {
      const twa = (cumTwaDt[j] - cumTwaDt[i]) / durationS;
      const w = (avgVmg > 0 ? twa < 75 : twa > 105) ? 1 : 0;
      if (avgVmg > 0) {
        if (isStarboard) { if (avgVmg > maxUpStbd) maxUpStbd = avgVmg; sumUpStbd += avgVmg * w; cUpStbd += w; }
        else { if (avgVmg > maxUpPort) maxUpPort = avgVmg; sumUpPort += avgVmg * w; cUpPort += w; }
      } else {
        const absVmg = -avgVmg;
        if (isStarboard) { if (absVmg > maxDownStbd) maxDownStbd = absVmg; sumDownStbd += absVmg * w; cDownStbd += w; }
        else { if (absVmg > maxDownPort) maxDownPort = absVmg; sumDownPort += absVmg * w; cDownPort += w; }
      }
    }
  }
  const getTopVmg = (isUpwind: boolean) => {
    const candidates = windows
      .filter((w) => w.allAboveMin && (isUpwind ? w.avgVmg > 0 : w.avgVmg < 0))
      .map((w) => ({ start: w.start, end: w.end, val: Math.abs(w.avgVmg) }))
      .sort((a, b) => b.val - a.val);
    const tops: { val: string; path: [number, number][] }[] = [];
    const selected: { start: number; end: number }[] = [];
    for (const w of candidates) {
      if (tops.length >= 3) break;
      const overlap = selected.some((s) => Math.max(w.start, s.start) <= Math.min(w.end, s.end));
      if (!overlap) {
        const path = trackData.slice(w.start, w.end + 1).map((p) => [p.lat, p.lon] as [number, number]);
        tops.push({ val: w.val.toFixed(1), path });
        selected.push({ start: w.start, end: w.end });
      }
    }
    while (tops.length < 3) tops.push({ val: MISSING, path: [] });
    return tops;
  };
  return {
    upStbd: { max: maxUpStbd.toFixed(1), avg: cUpStbd > 0 ? (sumUpStbd / cUpStbd).toFixed(1) : MISSING },
    upPort: { max: maxUpPort.toFixed(1), avg: cUpPort > 0 ? (sumUpPort / cUpPort).toFixed(1) : MISSING },
    downStbd: { max: maxDownStbd.toFixed(1), avg: cDownStbd > 0 ? (sumDownStbd / cDownStbd).toFixed(1) : MISSING },
    downPort: { max: maxDownPort.toFixed(1), avg: cDownPort > 0 ? (sumDownPort / cDownPort).toFixed(1) : MISSING },
    topsUpwind: getTopVmg(true),
    topsDownwind: getTopVmg(false),
  };
};

describe('moyennes de VMG sans le travers (24/12)', () => {
  /** Vent du nord : `[cap, vitesse]` tenus 120 s chacun. */
  const legsAt = (legs: [number, number][], stepS: number) =>
    buildTrackAt(regularTimes(legs.length * 120 - 1, stepS), (t) => legs[Math.floor(t / 120)][0], (t) => legs[Math.floor(t / 120)][1]);
  const statsAt = (legs: [number, number][], stepS: number) => calculateVmgStats(legsAt(legs, stepS), 0, { minSpeedKn: MIN_KN })!;
  const vmg = (kn: number, twa: number) => kn * Math.cos((twa * Math.PI) / 180);

  it('un bord à 50° du vent puis à 85° : la moyenne ne lit que le premier, le max et les tops restent entiers', () => {
    for (const stepS of [1, 0.2]) {
      const v = statsAt([[50, 12], [85, 18]], stepS);
      // Les fenêtres à cheval sur les deux bords, sous 75° en moyenne, y entrent encore pour quelques secondes.
      expect(Math.abs(v.upPort.avg! - vmg(12, 50)), `${stepS}`).toBeLessThan(0.3);
      expect(v.upPort.max).toBeCloseTo(vmg(12, 50), 6);
      expect(v.topsUpwind[2].val).toBe(vmg(12, 50).toFixed(1));
      // Le travers le plus rapide garde sa place au max quand il n'y a que lui.
      const reach = statsAt([[85, 18]], stepS);
      expect(reach.upPort.avg).toBeNull();
      expect(reach.upPort.max).toBeCloseTo(vmg(18, 85), 6);
      expect(reach.topsUpwind[0].val).toBe(vmg(18, 85).toFixed(1));
    }
  });

  it('au portant de même : à 140° puis à 95°, seul le premier fait la moyenne', () => {
    for (const stepS of [1, 0.2]) {
      const v = statsAt([[220, 14], [265, 18]], stepS);
      expect(Math.abs(v.downStbd.avg! + vmg(14, 140)), `${stepS}`).toBeLessThan(0.4);
      expect(v.downStbd.max).toBeCloseTo(-vmg(14, 140), 6);
      expect(statsAt([[265, 18]], stepS).downStbd.avg).toBeNull();
      expect(v.upStbd.avg).toBeNull();
      expect(v.upPort.avg).toBeNull();
    }
  });

  it('les mêmes moyennes à 1 Hz et à 5 Hz, au près, au travers et au portant', () => {
    const legs: [number, number][] = [[50, 12], [85, 18], [130, 15], [95, 17]];
    const [one, five] = [1, 0.2].map((stepS) => statsAt(legs, stepS));
    expect(Math.abs(one.upPort.avg! - five.upPort.avg!)).toBeLessThan(0.1);
    expect(Math.abs(one.downPort.avg! - five.downPort.avg!)).toBeLessThan(0.1);
    expectClose([one.upPort.max, one.downPort.max], [five.upPort.max, five.downPort.max], 0.05);
  });

  it('la courbe garde le travers', () => {
    const series = vmgSeries(legsAt([[85, 18]], 1), 0, { minSpeedKn: MIN_KN });
    expect(series[60]).toBeCloseTo(vmg(18, 85), 6);
  });
});

describe('tackAngles : d\'un bord de près à l\'autre (24/12)', () => {
  const tacks = (angles: number[], changes: Partial<ManeuverLocation> = {}) =>
    angles.map((headingChange, k) => ({ ...fakeManeuver(0, START_MS + k * 60_000), headingChange, ...changes }));

  it('la médiane et le dixième le plus serré, dès cinq virements de près', () => {
    const angles = tackAngles(tacks([140, 100, 130, 110, 120]))!;
    expect(angles.medianDeg).toBe(120);
    expect(angles.bestDeg).toBeCloseTo(104, 10);
    expect(tackAngles(tacks([100, 110, 120, 130]))).toBeNull();
    expect(tackAngles([])).toBeNull();
  });

  it('ni les virements de travers à travers, ni ceux sans cap tenu, ni les empannages', () => {
    const near = tacks([100, 110, 120, 130, 140]);
    const others = [...tacks([151, 165, 190]), ...tacks([80, 85], { stableHeadings: false }), ...tacks([70, 75], { type: 'jibe' })];
    expect(tackAngles([...near, ...others])).toEqual(tackAngles(near));
    expect(tackAngles([...near.slice(1), ...others])).toBeNull();
  });

  it('zigzag au près sous un vent qui tourne de 40° : l\'angle des bords, sans le vent', () => {
    for (const hz of [1, 5]) {
      // Bords à 50° de part et d'autre d'un vent qui passe de 0 à 40° en six virements de 100°, chacun décalé de la bascule.
      const shift = 40 / 6;
      const leg = { durationS: 60, rateDegS: 0, speedKn: 14 };
      const turns = Array.from({ length: 6 }, (_, k) => ({ durationS: 5, rateDegS: ((k % 2 === 0 ? 1 : -1) * 100 + shift) / 5, speedKn: 8 }));
      const raw = segmentsRaw(310, 14, [leg, ...turns.flatMap((t) => [t, leg])], hz);
      const { maneuvers } = analyzeSailing(raw, { thresholdKn: 6, windDeg: 20 });
      expect(maneuvers!.tackSuccess).toBe(6);
      const angles = tackAngles(maneuvers!.locations)!;
      expect(Math.abs(angles.medianDeg - 100), `${hz} Hz`).toBeLessThan(2);
      expect(Math.abs(angles.bestDeg - (100 - shift)), `${hz} Hz`).toBeLessThan(2);
    }
  });
});

describe('calculateVmgStats, podium sans tri (lot 56)', () => {
  const session = legSession();
  // Vitesse bruitée et arrondie au dixième : beaucoup de fenêtres égales, l'ordre des égalités compte.
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const noisySpeed = (t: number, bearing: number) => Math.round((session.speedAt(t, bearing) + (rnd() - 0.5) * 4) * 10) / 10;

  it('identique à la version gelée, à 1 Hz et à 5 Hz, vent fixe et tournant, pauses', () => {
    for (const stepS of [1, 0.2]) {
      seed = 3;
      const track = buildTrackAt(regularTimes(session.durationS, stepS), session.bearingAt, noisySpeed, [300, 1200]);
      for (const wind of [0, 20, (t: number) => (t / 5000) % 360] as WindReference[]) {
        for (const minKn of [0, MIN_KN, 9]) expect(asFrozen(calculateVmgStats(track, wind, { minSpeedKn: minKn, windowSeconds: 10 })!)).toEqual(frozenVmgStats(track, wind, minKn, 10));
      }
    }
  });

  it("vitesse constante : toutes les fenêtres égales, la première l'emporte", () => {
    const track = buildTrackAt(regularTimes(600, 1), () => 30, () => 10);
    expect(asFrozen(calculateVmgStats(track, 0, { minSpeedKn: 0 })!)).toEqual(frozenVmgStats(track, 0, 0));
  });
});

describe('windInputWarning (lot 149, C1-3)', () => {
  const stats = (counted: number, unclassified: number): ManeuverStats => ({
    tackSuccess: counted, tackFail: 0, jibeSuccess: 0, jibeFail: 0, undecided: 0,
    rejected: { slowEntry: 0, incoherent: 0, still: 0, unclassified, tooShort: 0, fullTurn: 0, noFlight: 0 },
    rejectedTurns: [], locations: [],
  });
  const auto = { direction: 20, confidence: 0.9, reliable: true, orientedBy: 'polaire' as const, maneuverCount: 10 };

  it('levé quand le vent saisi est à plus de 45° du vent calculé fiable et que les virages écartés dépassent les manœuvres comptées', () => {
    expect(windInputWarning({ manualDeg: 80, autoWind: auto, stats: stats(1, 22) })).toEqual({ manualDeg: 80, autoDeg: 20, unclassified: 22 });
    expect(windInputWarning({ manualDeg: 320, autoWind: auto, stats: stats(0, 3) })).toEqual({ manualDeg: 320, autoDeg: 20, unclassified: 3 });
  });

  it('muet sans vent saisi, sans vent calculé fiable, à 45° ou moins, ou quand les manœuvres comptées l’emportent', () => {
    expect(windInputWarning({ manualDeg: null, autoWind: auto, stats: stats(1, 22) })).toBeNull();
    expect(windInputWarning({ manualDeg: 80, autoWind: null, stats: stats(1, 22) })).toBeNull();
    expect(windInputWarning({ manualDeg: 80, autoWind: { ...auto, reliable: false }, stats: stats(1, 22) })).toBeNull();
    expect(windInputWarning({ manualDeg: 65, autoWind: auto, stats: stats(1, 22) })).toBeNull();
    expect(windInputWarning({ manualDeg: 80, autoWind: auto, stats: stats(22, 22) })).toBeNull();
    expect(windInputWarning({ manualDeg: 80, autoWind: auto, stats: null })).toBeNull();
  });
});

describe('VMG sans les manœuvres (lot 167)', () => {
  /** Vent du nord : près tribord à 315° pendant 120 s, virement de 8 s, près bâbord à 45°, à 12 nœuds ; la vitesse tombe à 6 dans le virement. */
  const TURN_S = 120;
  const tackSession = (stepS: number) => {
    const bearingAt = (t: number) => (t < TURN_S ? 315 : t < TURN_S + 8 ? 315 + 90 * ((t - TURN_S) / 8) : 45);
    const track = buildTrackAt(regularTimes(240, stepS), bearingAt, (t) => (t <= TURN_S || t >= TURN_S + 8 ? 12 : 6));
    const indexAt = (t: number) => Math.round(t / stepS);
    return { track, maneuvers: [{ entryIndex: indexAt(TURN_S), exitIndex: indexAt(TURN_S + 8) }], indexAt };
  };
  const UP = 12 * Math.cos(Math.PI / 4);

  it('une fenêtre qui touche une manœuvre sort des moyennes, des max et des podiums', () => {
    const { track, maneuvers } = tackSession(1);
    const without = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, maneuvers })!;
    const within = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!;
    // Avec le virement, le creux tire la moyenne vers le bas ; sans lui, chaque bord reste à la VMG du bord.
    expect(within.upPort.avg).toBeLessThan(UP);
    expect(without.upStbd.avg).toBeCloseTo(UP, 6);
    expect(without.upPort.avg).toBeCloseTo(UP, 6);
    expect(without.upStbd.max).toBeCloseTo(UP, 6);
    // Aucun podium ne passe par le virement.
    const turnLons = new Set(track.slice(maneuvers[0].entryIndex + 1, maneuvers[0].exitIndex).map((p) => p.lon));
    for (const top of without.topsUpwind) expect(top.path.some(([, lon]) => turnLons.has(lon))).toBe(false);
  });

  it('une manœuvre tenue dans un seul intervalle, ou en un seul point, est écartée aussi (règle 10)', () => {
    // Le cap bascule d'un bord à l'autre en un pas.
    const track = buildTrackAt(regularTimes(120, 1), (t) => (t < 60 ? 315 : 45), () => 12);
    for (const maneuvers of [[{ entryIndex: 59, exitIndex: 60 }], [{ entryIndex: 60, exitIndex: 60 }]]) {
      const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN, maneuvers });
      expect(series[60]).toBeNull();
      expect(series[50]).toBeCloseTo(UP, 6);
      expect(series[70]).toBeCloseTo(UP, 6);
      // À cheval, la fenêtre compterait un bord pour moitié dans la bonne case et un max faux dans le podium : plus aucune.
      const v = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, maneuvers })!;
      const crossing = track.slice(55, 66).map((p) => p.lon);
      for (const top of v.topsUpwind) {
        const lons = top.path.map(([, lon]) => lon);
        expect(lons.includes(crossing[0]) && lons.includes(crossing[10])).toBe(false);
      }
    }
  });

  it('une fenêtre voisine de la manœuvre, sans la toucher, reste comptée', () => {
    const { track, maneuvers, indexAt } = tackSession(1);
    const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN, maneuvers });
    // Fenêtre de 10 s centrée : se termine au début de la rotation, ou commence à la relance.
    expect(series[indexAt(TURN_S - 5)]).toBeCloseTo(UP, 6);
    expect(series[indexAt(TURN_S - 4)]).toBeNull();
    expect(series[indexAt(TURN_S + 12)]).toBeNull();
    expect(series[indexAt(TURN_S + 13)]).toBeCloseTo(UP, 6);
  });

  it("sans manœuvre, le résultat est celui d'avant", () => {
    const session = legSession();
    const track = buildTrackAt(regularTimes(session.durationS, 1), session.bearingAt, session.speedAt);
    expect(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, maneuvers: [] })).toEqual(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN }));
    expect(asFrozen(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!)).toEqual(frozenVmgStats(track, 0, MIN_KN));
  });

  it('la courbe est positive au près, négative au portant, en nœuds', () => {
    const track = buildTrackAt(regularTimes(120, 1), (t) => (t < 60 ? 315 : 135), () => 12);
    const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN, maneuvers: [{ entryIndex: 59, exitIndex: 62 }] });
    expect(series).toHaveLength(track.length);
    expect(series[30]).toBeCloseTo(UP, 6);
    expect(series[90]).toBeCloseTo(-UP, 6);
  });

  it('la courbe donne le même résultat à 1 Hz et à 5 Hz, au même instant', () => {
    const at1 = tackSession(1);
    const at5 = tackSession(0.2);
    const s1 = vmgSeries(at1.track, 0, { minSpeedKn: MIN_KN, maneuvers: at1.maneuvers });
    const s5 = vmgSeries(at5.track, 0, { minSpeedKn: MIN_KN, maneuvers: at5.maneuvers });
    for (let t = 0; t <= 240; t++) {
      const a = s1[at1.indexAt(t)];
      const b = s5[at5.indexAt(t)];
      expect(a === null, `instant ${t} s`).toBe(b === null);
      if (a !== null && b !== null) expect(Math.abs(a - b), `instant ${t} s`).toBeLessThan(0.05);
    }
  });

  it('rejoint les chiffres : le max de la courbe est celui du tableau', () => {
    const { track, maneuvers } = tackSession(1);
    const v = calculateVmgStats(track, 0, { minSpeedKn: MIN_KN, maneuvers })!;
    const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN, maneuvers }).filter((x): x is number => x !== null);
    expect(Math.max(...series)).toBeCloseTo(Math.max(v.upStbd.max, v.upPort.max), 6);
  });

  it('un trou de la trace coupe la courbe, sans fenêtre à travers lui, à 1 Hz et à 5 Hz', () => {
    for (const stepS of [1, 0.2]) {
      // 60 s, un silence de 30 s, puis 60 s.
      const times = [...regularTimes(60, stepS), ...regularTimes(60, stepS).map((t) => t + 90)];
      const track = buildTrackAt(times, () => 315, () => 12);
      const resume = track.findIndex((p, k) => k > 0 && p.timeMs - track[k - 1].timeMs > 10_000);
      const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN });
      const at = (k: number) => series[Math.round(k / stepS)];
      expect(at(40)).toBeCloseTo(UP, 6);
      expect(at(58)).toBeNull();
      expect(series[resume]).toBeNull();
      expect(series[resume + Math.round(2 / stepS)]).toBeNull();
      expect(series[resume + Math.round(10 / stepS)]).toBeCloseTo(UP, 6);
      // Même avec une fenêtre plus large que le trou : elle ne le traverse pas.
      expect(vmgSeries(track, 0, { minSpeedKn: MIN_KN, maneuvers: [], windowSeconds: 120 }).every((x) => x === null)).toBe(true);
    }
  });

  it('une reprise de pause pèse zéro, et une pause longue coupe la courbe', () => {
    const short = [...regularTimes(30, 1), ...regularTimes(30, 1).map((t) => t + 34)];
    const series = vmgSeries(buildTrackAt(short, () => 315, () => 12, [34]), 0, { minSpeedKn: MIN_KN });
    expect(series[29]).toBeCloseTo(UP, 6);
    const long = [...regularTimes(30, 1), ...regularTimes(30, 1).map((t) => t + 90)];
    const cut = vmgSeries(buildTrackAt(long, () => 315, () => 12, [90]), 0, { minSpeedKn: MIN_KN });
    expect(cut[30]).toBeNull();
    expect(cut[31]).toBeNull();
  });

  it("sous le seuil d'activité, la courbe est un trou", () => {
    const track = buildTrackAt(regularTimes(120, 1), () => 315, (t) => (t < 60 ? 12 : 2));
    const series = vmgSeries(track, 0, { minSpeedKn: MIN_KN });
    expect(series[30]).toBeCloseTo(UP, 6);
    expect(series[90]).toBeNull();
  });

  it('cadence économique (règle 10) : un point garde ses voisins, comme les chiffres', () => {
    const track = buildTrackAt(regularTimes(180, 9), () => 315, () => 12);
    expect(vmgSeries(track, 0, { minSpeedKn: MIN_KN })[5]).toBeCloseTo(UP, 6);
    expect(calculateVmgStats(track, 0, { minSpeedKn: MIN_KN })!.upStbd.avg).toBeCloseTo(UP, 6);
  });

  it('rend vide sans trace ou sans vent', () => {
    expect(vmgSeries([], 0, { minSpeedKn: MIN_KN })).toEqual([]);
    expect(vmgSeries(buildTrackAt(regularTimes(30, 1), () => 315, () => 12), null, { minSpeedKn: MIN_KN })).toEqual([]);
  });
});

describe('vmgChartRows (lot 167)', () => {
  const minutes = Array.from({ length: 100 }, (_, k) => k / 60);
  const toChart = (kn: number) => kn * 2;

  it("garde l'indice de la trace, le temps, et passe à l'unité du graphe", () => {
    const rows = vmgChartRows(minutes.map(() => 5), minutes, [0, 50, 99], toChart);
    expect(rows.map((r) => r.index)).toEqual([0, 50, 99]);
    expect(rows[1].minutes).toBeCloseTo(50 / 60);
    expect(rows[1].vmg).toBe(10);
  });

  it('une manœuvre entre deux lignes reste un trou', () => {
    const series = minutes.map((_, k): number | null => (k >= 20 && k <= 25 ? null : 5));
    expect(vmgChartRows(series, minutes, [0, 10, 30, 40], toChart).map((r) => r.vmg)).toEqual([10, 10, null, 10]);
  });

  it('un morceau réduit à une ligne reçoit son point, les autres non', () => {
    const series = minutes.map((_, k): number | null => (k === 20 || k === 40 ? null : 5));
    const rows = vmgChartRows(series, minutes, [0, 5, 25, 30, 45, 50, 55], toChart);
    expect(rows.map((r) => r.vmg)).toEqual([10, 10, null, 10, null, 10, 10]);
    expect(rows.map((r) => r.alone)).toEqual([false, false, false, true, false, false, false]);
  });

  it('sans série, aucune ligne', () => {
    expect(vmgChartRows([], minutes, [0, 1], toChart)).toEqual([]);
  });

  it('un trou franchi ne donne aucune ligne, le trait relie ses bords', () => {
    const series = minutes.map((_, k): number | null => (k >= 20 && k <= 25 ? null : 5));
    const bridged = vmgBridgedHoles(series, [{ entryIndex: 22, exitIndex: 23 }]);
    const rows = vmgChartRows(series, minutes, [0, 10, 22, 30, 40], toChart, bridged);
    expect(rows.map((r) => r.index)).toEqual([0, 10, 30, 40]);
    expect(rows.every((r) => r.vmg === 10)).toBe(true);
  });

  it("un trou non franchi reste un trou à côté d'un trou franchi", () => {
    const series = minutes.map((_, k): number | null => ((k >= 20 && k <= 25) || (k >= 60 && k <= 70) ? null : 5));
    const bridged = vmgBridgedHoles(series, [{ entryIndex: 22, exitIndex: 23 }]);
    expect(vmgChartRows(series, minutes, [0, 30, 65, 71, 80], toChart, bridged).map((r) => r.vmg)).toEqual([10, 10, null, null, 10]);
  });

  it('plage zoomée dans un trou franchi : ses deux bords, hors de la plage, tiennent le trait', () => {
    const series = minutes.map((_, k): number | null => (k >= 20 && k <= 25 ? null : 5));
    const bridged = vmgBridgedHoles(series, [{ entryIndex: 22, exitIndex: 23 }]);
    expect(vmgChartRows(series, minutes, [21, 22, 23], toChart, bridged).map((r) => r.index)).toEqual([19, 26]);
  });
});

describe('vmgManeuverSpans', () => {
  it('la rotation seule : un passage sous le seuil pendant la relance reste un trou', () => {
    const location = { ...fakeManeuver(0, 0), entryIndex: 10, rotationEndIndex: 14, exitIndex: 40 };
    const spans = vmgManeuverSpans([location]);
    expect(spans).toEqual([{ entryIndex: 10, exitIndex: 14 }]);
    const series = Array.from({ length: 60 }, (_, k): number | null => ((k >= 8 && k <= 16) || (k >= 30 && k <= 34) ? null : 5));
    expect([...vmgBridgedHoles(series, spans)].flatMap((v, k) => (v ? [k] : []))).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });
});

describe('vmgBridgedHoles', () => {
  const holes = (ranges: [number, number][], n = 50): (number | null)[] =>
    Array.from({ length: n }, (_, k) => (ranges.some(([a, b]) => k >= a && k <= b) ? null : 5));

  it('franchit tout le trou qui contient une manœuvre, pas les autres', () => {
    const bridged = vmgBridgedHoles(holes([[10, 15], [30, 35]]), [{ entryIndex: 12, exitIndex: 13 }]);
    expect([...bridged].flatMap((v, k) => (v ? [k] : []))).toEqual([10, 11, 12, 13, 14, 15]);
  });

  it('ni au tout début ni à la toute fin : il manque un bord pour relier', () => {
    const bridged = vmgBridgedHoles(holes([[0, 5], [45, 49]]), [{ entryIndex: 2, exitIndex: 3 }, { entryIndex: 47, exitIndex: 48 }]);
    expect(bridged.every((v) => v === 0)).toBe(true);
  });

  it("une manœuvre dans une seule ligne compte (règle 10), sans manœuvre rien n'est franchi", () => {
    expect([...vmgBridgedHoles(holes([[10, 12]]), [{ entryIndex: 11, exitIndex: 11 }])].filter(Boolean)).toHaveLength(3);
    expect(vmgBridgedHoles(holes([[10, 12]]), []).every((v) => v === 0)).toBe(true);
  });
});
