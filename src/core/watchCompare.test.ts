import { describe, expect, it } from 'vitest';
import { computeKinematics } from './kinematics';
import { kinematicsOptionsOf } from './sessionSpeed';
import { buildCumulativeTrack, computeActiveDistanceM, computeActiveTimeMs, inMotionMask, thresholdActivityMask } from './sessionStats';
import { SPORT_PROFILES, hasActiveThreshold, type SportProfile } from './sportProfiles';
import type { TrackPoint } from './types';
import { formatSpeed, kmhToMs } from './units';
import {
  alignWatch, clipWatchTrack, compareSummary, compareWatch, coverageText, describeGap, joinWatchTracks, trackOffsetsM, watchPositionAt, watchValuesOnPhone,
  type WatchComparison,
} from './watchCompare';
import type { HeartDevice } from './watchHeartRate';
import { T0 } from '../test/geo.fixture';
import { sampled, type Sample } from '../test/sampled.fixture';

const running = SPORT_PROFILES.running;
const cycling = SPORT_PROFILES.cycling;
const kmh = (ms: number) => formatSpeed(ms, 'kmh');

type Sortie = (t: number) => Sample & { hr?: number };

interface Take {
  hz?: number;
  profile?: SportProfile;
  /** Départ et fin de l'enregistrement, en secondes depuis `T0`. */
  from?: number;
  to?: number;
  /** Points ôtés (trou), et reprise après une pause. */
  without?: (t: number) => boolean;
  resumeAt?: number;
}

/** La trace qu'un appareil tire de la sortie, passée par la cinématique du calcul. */
const take = (sortie: Sortie, { hz = 1, profile = running, from = 0, to = 900, without, resumeAt }: Take = {}): TrackPoint[] => {
  const raw = sampled(to, hz, sortie)
    .map((p, k) => ({ ...p, t: k / hz, hr: sortie(k / hz).hr }))
    .filter(({ t }) => t >= from && !without?.(t))
    .map(({ t, ...p }) => (resumeAt !== undefined && Math.abs(t - resumeAt) < 1e-6 ? { ...p, segmentStart: true as const } : p));
  return computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 }));
};

/** Ligne droite à `speedMs`, décalée de `lateral(t)` mètres sur le côté. */
const straight = (speedMs: number, lateral: (t: number) => number = () => 0, hr?: (t: number) => number): Sortie => (t) => ({
  eastM: speedMs * t, northM: lateral(t), speedMs, ...(hr ? { hr: hr(t) } : {}),
});

const compare = (
  phone: TrackPoint[], watch: TrackPoint[] | TrackPoint[][], profile = running, heartOrigin: HeartDevice | null = 'ceinture',
): WatchComparison => {
  const tracks = (Array.isArray(watch[0]) ? watch : [watch]) as TrackPoint[][];
  const result = compareWatch(phone, tracks, profile, { threshold: profile.defaultActiveThreshold, heartOrigin });
  expect(result).not.toBeNull();
  return result!;
};
const secondsOf = (ms: number) => (ms - T0) / 1000;
/** Déplacement sur le côté de `m` mètres entre `a` et `b`, d'un coup. */
const jump = (m: number, a = 300, b = 360) => (t: number) => (t >= a && t < b ? m : 0);
/** Le même, pris et rendu en `ramp` secondes. */
const drift = (m: number, a: number, b: number, ramp: number) => (t: number) => m * Math.max(0, Math.min(1, (t - a) / ramp, (b - t) / ramp));

describe('alignWatch', () => {
  it('lit la montre à l\'heure du téléphone, entre deux de ses points', () => {
    const phone = take(straight(3), { hz: 5, to: 60 });
    const watch = take(straight(3), { to: 60 });
    const alignment = alignWatch(phone, watch, running.maxGapS);
    const east = watchValuesOnPhone(alignment, watch.map((_, i) => 3 * i));
    phone.forEach((_, i) => expect(east[i]).toBeCloseTo((3 * i) / 5, 6));
    expect(watchPositionAt(alignment, watch, 7)![1]).toBeCloseTo(phone[7].lon, 7);
  });

  it('ne rend rien hors de la montre, à travers un trou ou une pause', () => {
    const phone = take(straight(3), { to: 300 });
    const watch = take(straight(3), { from: 35, to: 250, without: (t) => (t > 100 && t < 120) || (t > 200 && t < 206), resumeAt: 206 });
    const { from } = alignWatch(phone, watch, running.maxGapS);
    const absent = phone.map((_, i) => i).filter((i) => from[i] < 0);
    expect(absent).toContain(34);
    expect(absent).not.toContain(35);
    // Trou de 20 s, puis pause de 6 s : leurs deux bords existent.
    expect(absent.filter((i) => i >= 100 && i <= 120)).toEqual(Array.from({ length: 19 }, (_, k) => 101 + k));
    expect(absent.filter((i) => i >= 200 && i <= 206)).toEqual([201, 202, 203, 204, 205]);
    expect(absent).not.toContain(250);
    expect(absent).toContain(251);
  });

  it('suit une montre qui n\'écrit qu\'un point toutes les 8 s (règle 10)', () => {
    const phone = take(straight(3), { to: 80 });
    const watch = take(straight(3), { hz: 1 / 8, to: 80 });
    const alignment = alignWatch(phone, watch, running.maxGapS);
    expect(Array.from(alignment.from).every((j) => j >= 0)).toBe(true);
    for (const m of trackOffsetsM(phone, watch, alignment, 3, running.maxGapS)) expect(m).toBeLessThan(0.1);
  });
});

describe('trackOffsetsM', () => {
  it('mesure la distance à la ligne, pas l\'écart à la même seconde : 1 s de décalage à 11 m/s ne compte pas', () => {
    const phone = take(straight(11), { profile: cycling });
    const late = take((t) => straight(11)(t - 1), { profile: cycling });
    const result = compare(phone, late, cycling);
    for (const m of result.offsetsM.slice(5, -5)) expect(m).toBeLessThan(0.5);
    expect(result.gaps).toEqual([]);
  });

  it('rend la distance sur le côté, à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const { offsetsM } = compare(take(straight(3), { hz }), take(straight(3, () => 9), { hz }));
      for (const m of offsetsM) expect(m).toBeCloseTo(9, 1);
    }
  });

  it('ne tire pas de ligne à travers une pause de la montre', () => {
    // La montre s'arrête avant un détour et reprend après : sa corde passerait à côté du téléphone.
    const phone = take(straight(3), { to: 300 });
    const watch = take(straight(3), { to: 300, without: (t) => t > 100 && t < 200, resumeAt: 200 });
    const { offsetsM } = compare(phone, watch);
    expect(offsetsM.slice(101, 200).every((m) => m === null)).toBe(true);
    expect(offsetsM[100]).toBeLessThan(0.1);
  });
});

describe('findGaps', () => {
  it.each([1, 5])('croit la montre quand la position du téléphone saute, et l\'inverse (%i Hz)', (hz) => {
    const jumped = take(straight(3, jump(38)), { hz });
    const steady = take(straight(3), { hz });
    const phoneJumps = compare(jumped, steady).gaps;
    expect(phoneJumps).toHaveLength(1);
    const [gap] = phoneJumps;
    expect(gap).toMatchObject({ kind: 'trace', trust: 'montre' });
    expect(Math.abs(secondsOf(gap.startMs) - 300)).toBeLessThan(1.5);
    expect(Math.abs(gap.durationS - 60)).toBeLessThan(2);
    expect(gap.maxOffsetM).toBeCloseTo(38, 0);
    expect(gap.runawayMs!).toBeGreaterThan(8);
    expect(compare(steady, jumped).gaps).toMatchObject([{ kind: 'trace', trust: 'telephone' }]);
  });

  it.each([1, 5])('ne tranche pas quand une trace s\'écarte sans s\'emballer (%i Hz)', (hz) => {
    const { gaps } = compare(take(straight(3), { hz }), take(straight(3, drift(25, 300, 420, 30)), { hz }));
    expect(gaps).toMatchObject([{ kind: 'trace', trust: null, runawayMs: null }]);
    // Au-dessus de 12 m : de 300 + 14,4 à 420 − 14,4.
    expect(Math.abs(gaps[0].durationS - 91.2)).toBeLessThan(1.5);
  });

  it('ne tranche pas quand les deux positions sautent', () => {
    const { gaps } = compare(take(straight(3, jump(38, 300, 340))), take(straight(3, jump(38, 330, 370))));
    expect(gaps).toMatchObject([{ kind: 'trace', trust: null }]);
    expect(gaps[0].runawayMs!).toBeGreaterThan(8);
    expect(describeGap(gaps[0], kmh)).toMatchObject({
      detail: 'Jusqu\'à 38 m entre les deux. Les deux positions sautent.', trust: 'Impossible à dire d\'office : regardez laquelle suit le chemin.',
    });
    expect(describeGap({ ...gaps[0], kind: 'vitesse' }, kmh).detail).toMatch(/Les deux positions sautent\.$/);
  });

  it.each([1, 5])('n\'accuse pas l\'appareil juste quand l\'autre est figé, puis perdu (%i Hz)', (hz) => {
    // Course à 3 m/s ; un appareil reste sur place 30 s, puis n'a plus rien pendant 15 s et reprend au bon endroit.
    const frozen = (speedMs: number): Sortie => (t) => ({ eastM: 3 * (t >= 300 && t <= 330 ? 300 : t), speedMs: t >= 300 && t <= 330 ? speedMs : 3 });
    const lost = { hz, without: (t: number) => t > 330 && t < 345 };
    const good = take(straight(3), { hz });
    // Vitesse écrite tombée à 0, ou restée à 3 m/s.
    for (const written of [0, 3]) {
      const stuck = take(frozen(written), lost);
      const phoneStuck = compare(stuck, good).gaps;
      expect(phoneStuck.length).toBeGreaterThan(0);
      for (const gap of phoneStuck) expect(gap.trust).not.toBe('telephone');
      const watchStuck = compare(good, stuck).gaps;
      expect(watchStuck.length).toBeGreaterThan(0);
      for (const gap of watchStuck) expect(gap.trust).not.toBe('montre');
    }
  });

  it.each([1, 5])('croit l\'autre quand un appareil figé rattrape d\'un coup (%i Hz)', (hz) => {
    const catchUp: Sortie = (t) => ({ eastM: 3 * (t >= 300 && t < 330 ? 300 : t), speedMs: 3 });
    const good = take(straight(3), { hz });
    expect(compare(take(catchUp, { hz }), good).gaps).toMatchObject([{ kind: 'trace', trust: 'montre' }]);
    expect(compare(good, take(catchUp, { hz })).gaps).toMatchObject([{ kind: 'trace', trust: 'telephone' }]);
  });

  it('réunit deux passages proches, ignore les trop courts et garde séparés les éloignés', () => {
    // La tolérance de 3 s mord sur chaque bord d'un saut de la montre : 30 s en font 24.
    const twice = (second: number) => (t: number) => jump(30, 300, 330)(t) + jump(30, second, second + 30)(t);
    expect(compare(take(straight(3)), take(straight(3, twice(340)))).gaps).toHaveLength(1);
    expect(compare(take(straight(3)), take(straight(3, twice(400)))).gaps).toHaveLength(2);
    expect(compare(take(straight(3)), take(straight(3, jump(30, 300, 312)))).gaps).toEqual([]);
    // Deux éclairs de 3 s à 15 s l'un de l'autre : réunis, mais 6 s au-dessus du seuil.
    const flashes = (t: number) => jump(30, 300, 303)(t) + jump(30, 318, 321)(t);
    expect(compare(take(straight(3)), take(straight(3, flashes))).gaps).toEqual([]);
  });

  it('compte la durée d\'un écart sur une trace qui n\'a qu\'un point toutes les 8 s (règle 10)', () => {
    const { gaps } = compare(take(straight(3), { hz: 1 / 8, to: 896 }), take(straight(3, drift(30, 296, 368, 8))));
    expect(gaps).toMatchObject([{ kind: 'trace' }]);
    // Au demi-pas près.
    expect(Math.abs(gaps[0].durationS - 65.6)).toBeLessThan(4);
  });

  it('ne cherche rien là où la montre manque : partie 35 s avant, trou, pause', () => {
    const phone = take(straight(3), { from: 35 });
    const watch = take(straight(3), { without: (t) => (t > 200 && t < 260) || (t > 500 && t < 530), resumeAt: 530 });
    const result = compare(phone, watch);
    expect(result.gaps).toEqual([]);
    expect(result.clipped).toBeNull();
    // 865 s, moins un trou de 60 s et une pause de 30 s.
    expect(result.common.durationS).toBeCloseTo(775, 6);
    expect(result.common.watchDistanceM / result.common.phoneDistanceM).toBeCloseTo(1, 2);
    // Les chiffres de la montre portent sur toute sa trace.
    expect(result.watch.durationMs).toBe(900_000);
  });

  it.each([1, 5])('trouve un écart de cœur et croit la ceinture (%i Hz)', (hz) => {
    const belt = straight(3, undefined, () => 150);
    const wrist = straight(3, undefined, (t) => (t >= 300 && t < 600 ? 105 : 151));
    const { gaps } = compare(take(belt, { hz }), take(wrist, { hz }));
    expect(gaps).toMatchObject([{ kind: 'coeur', trust: 'ceinture', maxOffsetM: null }]);
    expect(Math.abs(gaps[0].durationS - 300)).toBeLessThan(3);
    expect(gaps[0].phoneMean).toBeCloseTo(150, 0);
    expect(Math.abs(gaps[0].watchMean - 105)).toBeLessThan(1);
    // Moins d'une minute : rien.
    expect(compare(take(belt, { hz }), take(straight(3, undefined, (t) => (t >= 300 && t < 350 ? 105 : 151)), { hz })).gaps).toEqual([]);
  });

  it('lit la ceinture à 1 Hz sur une trace à 5 Hz', () => {
    const sparse: Sortie = (t) => ({ ...straight(3)(t), ...(Number.isInteger(t) ? { hr: 150 } : {}) });
    const wrist = straight(3, undefined, (t) => (t >= 300 && t < 600 ? 105 : 151));
    const { gaps } = compare(take(sparse, { hz: 5 }), take(wrist));
    expect(gaps).toMatchObject([{ kind: 'coeur' }]);
    expect(Math.abs(gaps[0].durationS - 300)).toBeLessThan(3);
  });

  it('ne trouve aucun écart de cœur sans ceinture, ni si la FC de la session vient de la montre', () => {
    const wrist = take(straight(3, undefined, () => 105));
    const without = compare(take(straight(3)), wrist);
    expect(without.gaps).toEqual([]);
    expect(without.heart).toBe('absent');
    expect(without.watch.heart!.avgBpm).toBeCloseTo(105, 6);
    expect(compare(take(straight(3, undefined, () => 150)), wrist, running, 'montre')).toMatchObject({ gaps: [], heart: 'montre' });
  });

  it('origine non dite par la fiche : cherchée en comparant les deux FC ; inconnue, elle ne dit pas lequel croire (lot 341)', () => {
    const bpm = (t: number) => 140 + Math.round(12 * Math.sin(t / 11));
    const wrist = straight(3, undefined, bpm);
    // La montre diffusait : la même FC, une seconde plus tard.
    expect(compare(take(straight(3, undefined, (t) => bpm(Math.max(0, t - 1)))), take(wrist), running, null)).toMatchObject({ heart: 'montre', gaps: [] });
    // Une ceinture, plus haute.
    const belt = compare(take(straight(3, undefined, (t) => bpm(t) + 25)), take(wrist), running, null);
    expect(belt).toMatchObject({ heart: 'compare', heartDevice: 'ceinture', gaps: [{ kind: 'coeur', trust: 'ceinture' }] });
    // Sur 4 min, on ne sait pas.
    const short = compare(take(straight(3, undefined, (t) => bpm(t) + 25), { to: 240 }), take(wrist, { to: 240 }), running, null);
    expect(short).toMatchObject({ heart: 'compare', heartDevice: 'telephone', gaps: [{ kind: 'coeur', trust: null }] });
    expect(describeGap(short.gaps[0], kmh)).toMatchObject({
      detail: expect.stringMatching(/^La montre lit \d+ bpm en moyenne, le téléphone \d+\.$/), trust: 'Impossible à dire d\'office.',
    });
    expect(compareSummary(short, running.watchCompare)).toMatch(/^D'accord sur la distance, pas sur le cœur : la montre s'en écarte pendant /);
  });

  it.each([1, 5])('départage par les positions une vitesse perdue par le téléphone (%i Hz)', (hz) => {
    const speed = kmhToMs(27);
    // 40 s à 0 pile : trop long pour être repris des positions, l'écart reste à montrer.
    const lost: Sortie = (t) => ({ eastM: speed * t, speedMs: t >= 300 && t < 340 ? 0 : speed });
    const profile = SPORT_PROFILES.wingfoil;
    const good = take(straight(speed), { hz, profile });
    const { gaps } = compare(take(lost, { hz, profile }), good, profile);
    expect(gaps).toMatchObject([{ kind: 'vitesse', trust: 'montre', runawayMs: null }]);
    expect(gaps[0].positionMs).toBeCloseTo(speed, 1);
    expect(compare(good, take(lost, { hz, profile }), profile).gaps).toMatchObject([{ kind: 'vitesse', trust: 'telephone' }]);
    // Seulement trop basse, elle est relevée d'avance (`lowSpeed.ts`) : plus d'écart.
    const low: Sortie = (t) => ({ eastM: speed * t, speedMs: t >= 300 && t < 340 ? speed * 0.6 : speed });
    expect(compare(take(low, { hz, profile }), good, profile).gaps).toEqual([]);
  });

  it('fond un écart de vitesse dans l\'écart de trace qui le contient', () => {
    // La montre part en zigzag, loin et vite, pendant une minute.
    const zigzag = (t: number) => (t >= 300 && t < 360 ? 40 + 20 * Math.sin((t - 300) / 2) : 0);
    const { gaps } = compare(take(straight(3)), take((t) => ({ eastM: 3 * t, northM: zigzag(t), speedMs: t >= 300 && t < 360 ? 8 : 3 })));
    // Sa propre vitesse confirme ses positions : ce n'est pas un saut, rien ne départage.
    expect(gaps).toMatchObject([{ kind: 'trace', trust: null, runawayMs: null }]);
  });
});

describe('traces de la montre', () => {
  it('réunit deux traces pour une session : le raccord est une pause, un point qui recule est ôté', () => {
    const first = take(straight(3), { to: 400 });
    const second = take(straight(3), { from: 400, to: 900, without: (t) => t > 400 && t < 450 });
    const joined = joinWatchTracks([second, first]);
    expect(joined).toHaveLength(401 + 451);
    expect(joined.filter((p) => p.segmentStart)).toHaveLength(1);
    expect(joined[401].segmentStart).toBe(true);
    expect(joined.every((p, i) => i === 0 || p.timeMs > joined[i - 1].timeMs)).toBe(true);
    const result = compare(take(straight(3)), [second, first]);
    expect(result.gaps).toEqual([]);
    expect(result.common.durationS).toBe(850);
    expect(joinWatchTracks([])).toEqual([]);
  });

  it('coupe la montre à la session quand elle en couvre deux', () => {
    const watch = take(straight(3));
    const phone = take(straight(3), { from: 500 });
    const { clipped, watchTrack, watch: numbers } = compare(phone, watch);
    expect(clipped).toBe('avant');
    expect(compare(take(straight(3), { to: 500 }), watch).clipped).toBe('apres');
    expect(compare(take(straight(3), { from: 300, to: 600 }), watch).clipped).toBe('avant-apres');
    expect(secondsOf(watchTrack[0].timeMs)).toBe(500);
    expect(numbers.durationMs).toBe(400_000);
    expect(clipWatchTrack(watch, { startMs: T0 + 35_000, endMs: T0 + 900_000 }, 0.1)).toEqual({ track: watch, clipped: null });
  });

  it('ne compare rien sous une minute commune, ni sans trace', () => {
    const phone = take(straight(3));
    const options = { threshold: 3 };
    expect(compareWatch(phone, [take(straight(3), { from: 850, to: 1000 })], running, options)).toBeNull();
    expect(compareWatch(phone, [], running, options)).toBeNull();
    expect(compareWatch([], [phone], running, options)).toBeNull();
  });
});

describe('ce que la montre n\'a pas suivi (lot 341)', () => {
  /** La phrase de la bande, `null` sans rien à dire. */
  const said = (phone: TrackPoint[], watch: TrackPoint[] | TrackPoint[][], profile = running) => {
    const { coverage, common } = compare(phone, watch, profile);
    return coverageText(coverage, common);
  };
  const text = (what: string, onS: string) => `La montre ${what} : la comparaison porte sur ${onS}.`;

  it.each([
    ['running', 1], ['running', 5], ['wingfoil', 1], ['wingfoil', 5], ['surf', 1], ['surf', 5],
  ] as const)('partie après, arrêtée avant, les deux, ou elle a continué (%s, %i Hz)', (sport, hz) => {
    const profile = SPORT_PROFILES[sport];
    const along = straight(6);
    const phone = take(along, { hz, profile });
    const watch = (from: number, to: number) => take(along, { hz, profile, from, to });
    expect(said(phone, watch(300, 900), profile)).toEqual({ text: text('est partie 5 min après le téléphone', '10 min'), continued: false });
    expect(said(phone, watch(0, 600), profile)).toEqual({ text: text('s\'est arrêtée 5 min avant le téléphone', '10 min'), continued: false });
    expect(said(phone, watch(300, 780), profile)).toEqual({ text: text('est partie 5 min après le téléphone et s\'est arrêtée 2 min avant', '8 min'), continued: false });
    expect(said(phone, watch(300, 1500), profile)).toEqual({ text: text('est partie 5 min après le téléphone et a continué 10 min de plus', '10 min'), continued: true });
  });

  it.each([1, 5])('un trou de la montre au milieu : elle n\'a pas tout suivi ; une pause ou un trou du téléphone n\'en est pas un (%i Hz)', (hz) => {
    const whole = take(straight(3), { hz });
    const holed = take(straight(3), { hz, without: (t) => t > 300 && t < 420, resumeAt: 420 });
    expect(said(whole, holed)).toEqual({ text: text('n\'a pas tout suivi', '13 min'), continued: false });
    expect(said(holed, whole)).toBeNull();
    // Les deux en pause ensemble : rien non plus.
    expect(said(holed, holed)).toBeNull();
  });

  it('moins d\'une minute de manque : rien ; à la minute, dit', () => {
    const phone = take(straight(3));
    expect(said(phone, take(straight(3), { from: 30, to: 870 }))).toBeNull();
    expect(said(phone, take(straight(3), { from: 59 }))).toBeNull();
    expect(said(phone, take(straight(3), { from: 60 }))?.text).toBe(text('est partie 60 s après le téléphone', '14 min'));
    expect(said(phone, phone)).toBeNull();
  });

  it('montre partie avant et arrêtée après : rien à dire ici, elle a tout suivi', () => {
    expect(said(take(straight(3), { from: 300, to: 600 }), take(straight(3)))).toBeNull();
  });
});

describe('watchOverview', () => {
  it('donne les chiffres de l\'analyse, avec le seuil de la session', () => {
    const stopped: Sortie = (t) => ({ eastM: t < 600 ? 3 * t : 1800, speedMs: t < 600 ? 3 : 0, hr: 140 });
    const track = take(stopped);
    const { watch } = compare(take(straight(3)), track);
    expect(watch.distanceM).toBe(buildCumulativeTrack(track).cumDist.at(-1));
    expect(watch.activeTimeMs).toBe(computeActiveTimeMs(track, thresholdActivityMask(track, running, 3)));
    expect(watch.activeDistanceM).toBe(computeActiveDistanceM(track, thresholdActivityMask(track, running, 3)));
    expect(watch.avgSpeedMs).toBeCloseTo(2, 1);
    expect(watch.activeAvgSpeedMs).toBeCloseTo(3, 1);
    expect(watch.maxSpeedMs).toBeCloseTo(3, 1);
    expect(Object.keys(watch.topsMs)).toEqual(running.topTargets.map((t) => t.key));
    expect(watch.topsMs[running.topTargets[0].key]).toBeCloseTo(3, 1);
    expect(watch.heart).toMatchObject({ maxBpm: 140 });
  });

  it.each([1, 5])('bateau, sans seuil : le temps en mouvement, arrêts ôtés, comme sa tuile (%i Hz)', (hz) => {
    const boat = Object.values(SPORT_PROFILES).find((p) => !hasActiveThreshold(p))!;
    const stopped: Sortie = (t) => ({ eastM: t < 600 ? 3 * t : 1800, speedMs: t < 600 ? 3 : 0 });
    const track = take(stopped, { hz, profile: boat });
    const { watch } = compare(take(straight(3), { profile: boat }), track, boat);
    expect(watch.activeTimeMs).toBe(computeActiveTimeMs(track, inMotionMask(track, boat)));
    expect(Math.abs(watch.activeTimeMs / 1000 - 600)).toBeLessThan(10);
    expect(watch.durationMs).toBe(900_000);
  });
});

describe('phrases', () => {
  const belt = straight(3, undefined, () => 150);
  const wrist = (speed: number, low: boolean) => straight(speed, undefined, (t) => (low && t >= 100 && t < 580 ? 104 : 150));
  const summary = (phone: Sortie, watch: Sortie, heartOrigin: HeartDevice = 'ceinture') =>
    compareSummary(compare(take(phone), take(watch), running, heartOrigin), running.watchCompare);

  it('résume la sortie', () => {
    expect(summary(belt, wrist(3, true))).toBe('D\'accord sur la distance, pas sur le cœur : la montre lit trop bas pendant 8 min.');
    expect(summary(belt, wrist(3, false))).toBe('D\'accord sur la distance et sur le cœur.');
    expect(summary(straight(3), wrist(3, false))).toBe('D\'accord sur la distance.');
    expect(summary(belt, wrist(3, false), 'montre')).toBe('D\'accord sur la distance. Le cœur vient de la montre.');
    expect(summary(belt, wrist(3.15, false))).toBe('D\'accord sur le cœur, pas sur la distance : la montre compte 5,0 % de plus.');
    expect(summary(belt, wrist(2.85, true))).toBe('Pas d\'accord sur la distance (la montre compte 5,0 % de moins) ni sur le cœur : la montre lit trop bas pendant 8 min.');
    expect(summary(straight(3), straight(3.15))).toBe('Pas d\'accord sur la distance : la montre compte 5,0 % de plus.');
  });

  it('décrit chaque sorte d\'écart, dans l\'unité donnée', () => {
    const [heart] = compare(take(belt), take(wrist(3, true))).gaps;
    expect(describeGap(heart, kmh)).toEqual({
      title: 'Le cœur, pendant 8 min',
      detail: 'La montre lit 104 bpm en moyenne, la ceinture 150.',
      trust: 'Croire la ceinture : elle mesure le cœur mieux que le poignet.',
    });
    const [jumped] = compare(take(straight(3, jump(38))), take(straight(3))).gaps;
    const text = describeGap(jumped, kmh);
    expect(text.title).toBe('La trace, pendant 60 s');
    expect(text.detail).toMatch(/^Jusqu'à 38 m entre les deux\. Les positions du téléphone filent d'un coup à \d+,\d km\/h\.$/);
    expect(text.trust).toBe('Croire la montre : la position du téléphone a sauté.');
    const [unsure] = compare(take(straight(3)), take(straight(3, drift(25, 300, 420, 30)))).gaps;
    expect(describeGap(unsure, kmh)).toMatchObject({
      detail: 'Jusqu\'à 25 m entre les deux. Aucune des deux ne saute.', trust: 'Impossible à dire d\'office : regardez laquelle suit le chemin.',
    });
    const speed = { ...unsure, kind: 'vitesse' as const, phoneMean: kmhToMs(18), watchMean: kmhToMs(27), trust: 'montre' as const, positionMs: kmhToMs(26.5) };
    expect(describeGap(speed, kmh)).toMatchObject({
      title: 'La vitesse, pendant 90 s',
      detail: 'Téléphone 18,0 km/h en moyenne, montre 27,0 km/h.',
      trust: 'Croire la montre : les deux traces avancent à 26,5 km/h.',
    });
    expect(describeGap({ ...speed, trust: null, positionMs: null }, kmh).trust).toBe('Impossible à dire d\'office.');
  });
});
