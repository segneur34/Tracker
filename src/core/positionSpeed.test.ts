import { describe, expect, it } from 'vitest';
import { computeKinematics, detourSpikes, resumeKinematics, type KinematicsRun } from './kinematics';
import { positionSpeedReachS, positionSpeedsFrom } from './positionSpeed';
import { kinematicsOptionsOf, positionSpeedOptionsOf } from './sessionSpeed';
import { buildCumulativeTrack, segmentDistanceM, thresholdActivityMask, thresholdMaskOptions } from './sessionStats';
import { SPORT_PROFILES, sportTreatment, type SportProfile } from './sportProfiles';
import type { RawTrackPoint } from './types';
import { computeLiveStats, createLiveStatsMemory, LIVE_STATS_DEFAULTS } from '../recording/liveStats';
import { computeSegmentParts, type SegmentMemory, type SegmentSettings } from '../recording/liveSegment';
import type { LocationFix } from '../platform/location';
import { T0, at } from '../test/geo.fixture';
import { sameData } from '../test/sameData';
import { pointAt, sampled, type Sample } from '../test/sampled.fixture';

const running = SPORT_PROFILES.running;
const optionsOf = (profile: SportProfile) => kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 });
const runningOptions = optionsOf(running);
/** Les mêmes réglages, sans la garde de la dérive. */
const withoutDriftGuard = { ...runningOptions, positionSpeed: { ...runningOptions.positionSpeed!, driftMinMs: Infinity } };
const trackOf = (raw: RawTrackPoint[], profile: SportProfile = running) => computeKinematics(raw, optionsOf(profile));
const cumOf = (raw: RawTrackPoint[], profile?: SportProfile): number[] => buildCumulativeTrack(trackOf(raw, profile)).cumDist;
const distanceM = (raw: RawTrackPoint[], profile?: SportProfile): number => cumOf(raw, profile).at(-1)!;

/** La même trace, dont la vitesse écrite est ignorée : distance de l'intégrale de la vitesse écrite, le calcul d'avant. */
const writtenDistanceM = (raw: RawTrackPoint[]): number =>
  buildCumulativeTrack(computeKinematics(raw, { ...runningOptions, positionSpeed: undefined })).cumDist.at(-1)!;

/** Pas d'intégration des sorties d'essai, en secondes. */
const FINE_S = 0.05;
/** Durée de la moyenne glissante du téléphone à pied (étude 329). */
const PHONE_MEAN_S = 11;

/**
 * Sortie vers l'est dont la vraie vitesse est `speedAt`, écrite comme le téléphone la donne à pied : moyenne des
 * `PHONE_MEAN_S` dernières secondes. `eastM` et `meanMs` sont tabulés au pas `FINE_S`.
 */
const phoneOuting = (seconds: number, speedAt: (t: number) => number): ((t: number) => Sample & { eastM: number }) => {
  const east = [0];
  for (let k = 1; k <= seconds / FINE_S; k++) east.push(east[k - 1] + speedAt((k - 0.5) * FINE_S) * FINE_S);
  const eastAt = (t: number) => east[Math.max(0, Math.min(east.length - 1, Math.round(t / FINE_S)))];
  return (t) => ({ eastM: eastAt(t), speedMs: (eastAt(t) - eastAt(t - PHONE_MEAN_S)) / Math.min(PHONE_MEAN_S, Math.max(t, 1)) });
};

/** Instants de la trace, en secondes depuis `T0`. */
const secondsOf = (raw: RawTrackPoint[]): number[] => raw.map((p) => (new Date(p.time).getTime() - T0) / 1000);

describe('réglages de la vitesse des positions', () => {
  it('à pied seulement, fractionné et test compris ; vélo, voile et surf gardent la vitesse de l\'appareil', () => {
    for (const profile of Object.values(SPORT_PROFILES)) {
      const onFoot = sportTreatment(profile.id) === 'course';
      expect(profile.positionSpeed !== null, profile.id).toBe(onFoot);
      expect(positionSpeedOptionsOf(profile) !== undefined, profile.id).toBe(onFoot);
    }
  });

  it('plancher et reprise d\'arrêt sont ceux du seuil d\'activité du profil, 1 et 2 km/h', () => {
    const options = positionSpeedOptionsOf(running)!;
    expect(options.stillMs).toBeCloseTo(1 / 3.6, 9);
    expect(options.resumeMs).toBeCloseTo(2 / 3.6, 9);
  });
});

describe.each([1, 5])('vitesse des positions, à %d Hz', (hz) => {
  it('une vitesse écrite en moyenne glissante de 11 s : la vraie vitesse en sortie', () => {
    const speedAt = (t: number) => (t % 120 < 60 ? 2.5 : 4);
    const raw = sampled(600, hz, phoneOuting(600, speedAt));
    const track = trackOf(raw);
    secondsOf(raw).forEach((t, i) => {
      // À 3 s au moins d'un changement d'allure, la corde de 4 s ne lit qu'elle.
      const phase = t % 60;
      if (t > 3 && phase > 3 && phase < 57) expect(track[i].speedMs).toBeCloseTo(speedAt(t), 1);
    });
    expect(Math.abs(distanceM(raw) - 1950)).toBeLessThan(5);
  });

  it('répétitions de 10 s pour 10 s de repos : chacune a sa distance, que la vitesse écrite perdait', () => {
    const outing = phoneOuting(300, (t) => (t % 20 < 10 ? 5 : 1.5));
    const raw = sampled(300, hz, outing);
    const cum = cumOf(raw);
    const written = buildCumulativeTrack(computeKinematics(raw, { ...runningOptions, positionSpeed: undefined })).cumDist;
    for (let rep = 2; rep < 14; rep++) {
      const [from, to] = [rep * 20 * hz, (rep * 20 + 10) * hz];
      expect(Math.abs(cum[to] - cum[from] - 50)).toBeLessThan(5);
      expect(written[to] - written[from]).toBeLessThan(40);
    }
  });

  it('demi-tour en courant : ni arrêt, ni chemin perdu au-delà du virage', () => {
    const raw = sampled(120, hz, (t) => ({ eastM: 3 * (60 - Math.abs(t - 60)), speedMs: 3 }));
    const track = trackOf(raw);
    expect(thresholdActivityMask(track, running, 0).slice(1).every(Boolean)).toBe(true);
    expect(distanceM(raw)).toBeGreaterThan(360 - 8);
    expect(distanceM(raw)).toBeLessThan(361);
  });

  it('arrêt dont la position tremble de moins d\'un mètre, vitesse écrite non nulle : 0', () => {
    const wobble = (t: number) => 0.45 * Math.sin(t * 2.1);
    const raw = sampled(180, hz, (t) => ({
      eastM: (t < 60 ? 3 * t : t < 120 ? 180 : 180 + 3 * (t - 120)) + (t >= 60 && t < 120 ? wobble(t) : 0),
      northM: t >= 60 && t < 120 ? 0.35 * Math.cos(t * 1.7) : 0, speedMs: t >= 60 && t < 120 ? 0.8 : 3,
    }));
    const track = trackOf(raw);
    secondsOf(raw).forEach((t, i) => { if (t > 66 && t < 114) expect(track[i].speedMs).toBe(0); });
    expect(Math.abs(distanceM(raw) - 360)).toBeLessThan(6);
  });

  it('vitesse écrite à 0 : un arrêt si la position dérive à peine, une vitesse perdue si elle avance', () => {
    // Dérive de 0,4 m/s, sous la reprise d'arrêt (2 km/h) ; puis 1,8 m/s, le téléphone écrivant toujours 0.
    const raw = sampled(120, hz, (t) => ({ eastM: t < 60 ? 0.4 * t : 24 + 1.8 * (t - 60), speedMs: 0 }));
    const track = trackOf(raw);
    secondsOf(raw).forEach((t, i) => {
      if (t < 54) expect(track[i].speedMs).toBe(0);
      if (t > 63 && t < 117) expect(track[i].speedMs).toBeCloseTo(1.8, 6);
    });
  });

  it('position qui saute de 40 m pendant 8 s : la vitesse écrite est gardée autour des deux sauts', () => {
    const straight = sampled(200, hz, (t) => ({ eastM: 3 * t, speedMs: 3 }));
    const jumping = sampled(200, hz, (t) => ({ eastM: 3 * t, northM: t >= 100 && t < 108 ? 40 : 0, speedMs: 3 }));
    expect(Math.abs(distanceM(jumping) - distanceM(straight))).toBeLessThan(0.5);
    expect(Math.max(...trackOf(jumping).map((p) => p.speedMs))).toBeLessThan(3.1);
  });

  it('dérive de 12 s à 6 m/s, la vitesse écrite restant à 2,6 : elle ne fait plus la vitesse max', () => {
    const drift = sampled(300, hz, (t) => ({ eastM: 2.6 * t + 3.4 * Math.max(0, Math.min(12, t - 100)), speedMs: 2.6 }));
    const maxMs = (options: typeof runningOptions) => Math.max(...computeKinematics(drift, options).map((p) => p.speedMs));
    // Sans la seconde garde, celle du saut n'y voit rien : 6 m/s, sous deux fois la vitesse écrite plus 2 m/s.
    expect(maxMs(withoutDriftGuard)).toBeGreaterThan(5.9);
    expect(maxMs(runningOptions)).toBeLessThan(2.61);
    // Loin de la dérive, rien ne bouge.
    const [guarded, plain] = [runningOptions, withoutDriftGuard].map((o) => computeKinematics(drift, o));
    secondsOf(drift).forEach((t, i) => { if (t < 90 || t > 122) expect(guarded[i].speedMs).toBe(plain[i].speedMs); });
  });

  it('vrais départs et vrais sprints, la vitesse écrite en retard : intacts, au bit près', () => {
    const outings = [
      phoneOuting(300, (t) => (t >= 100 && t < 112 ? 6.5 : 2.6)),
      phoneOuting(300, (t) => (t >= 100 && t < 106 ? 7.5 : 2.6)),
      // Parti de l'arrêt, et une série de 10/10.
      phoneOuting(300, (t) => (t < 100 ? 0 : t < 110 ? 6 : 2.6)),
      phoneOuting(300, (t) => (t % 20 < 10 ? 5.5 : 0.5)),
    ];
    // Une vitesse écrite qui ne confirme qu'en fin de retard (`lateEffort`) suffit.
    for (const raw of [...outings.map((outing) => sampled(300, hz, outing)), lateEffort(hz)]) {
      expect(sameData(computeKinematics(raw, runningOptions), computeKinematics(raw, withoutDriftGuard))).toBe(true);
    }
  });

  it('dérive lente (sous 3 m/s) ou coupée par une pause : pas jugée', () => {
    const slow = sampled(300, hz, (t) => ({ eastM: t + 1.8 * Math.max(0, Math.min(12, t - 100)), speedMs: 1 }));
    expect(sameData(computeKinematics(slow, runningOptions), computeKinematics(slow, withoutDriftGuard))).toBe(true);
    // Huit secondes à 6 m/s, une pause au milieu : à moins de 5 s d'elle, aucune fenêtre de 10 s ne tient, et de chaque
    // côté quatre secondes ne suffisent pas. Sans la pause, c'est une dérive.
    const whole = sampled(300, hz, (t) => ({ eastM: 2.6 * t + 3.4 * Math.max(0, Math.min(8, t - 100)), speedMs: 2.6 }));
    const cut = whole.map((p, i) => (i === 104 * hz ? { ...p, segmentStart: true as const } : p));
    const same = (raw: RawTrackPoint[]) => sameData(computeKinematics(raw, runningOptions), computeKinematics(raw, withoutDriftGuard));
    expect(same(whole)).toBe(false);
    expect(same(cut)).toBe(true);
  });

  it('un seul point déplacé de 40 m ne laisse rien', () => {
    const raw = sampled(200, hz, (t) => ({ eastM: 3 * t, northM: t === 100 ? 40 : 0, speedMs: 3 }));
    expect(Math.abs(distanceM(raw) - 600)).toBeLessThan(0.5);
  });

  it('départ mal calé, position rattrapée de 22 m en 4 s : pas de pic', () => {
    const lag = [22, 12.5, 6, 2, 0];
    const lagAt = (t: number) => (t >= 4 ? 0 : lag[Math.floor(t)] + (t % 1) * (lag[Math.floor(t) + 1] - lag[Math.floor(t)]));
    const raw = sampled(60, hz, (t) => ({ eastM: 2.7 * t - lagAt(t), speedMs: 2.7 }));
    expect(Math.max(...trackOf(raw).map((p) => p.speedMs))).toBeLessThan(5);
    // Après le calage de l'enregistreur (5 s), plus rien du rattrapage.
    const settled = raw.filter((_, i) => i >= 5 * hz);
    expect(Math.abs(distanceM(settled) - 2.7 * 55)).toBeLessThan(0.1);
  });

  it('une pause et un trou ne sont pas franchis, le trou garde sa borne', () => {
    // 3 m/s, pause de 60 s et reprise 100 m plus loin, puis trou de 30 s parcouru au même pas.
    const all = sampled(300, hz, (t) => ({ eastM: 3 * t + (t >= 100 ? 100 : 0), speedMs: 3 }));
    const raw = all.filter((_, i) => i / hz <= 200 || i / hz >= 230).map((p, i) => (i === 100 * hz ? { ...p, segmentStart: true as const } : p));
    const track = trackOf(raw);
    for (const p of track) expect(p.speedMs).toBeCloseTo(3, 6);
    const gapAt = track.findIndex((p) => p.gapDistanceM !== undefined);
    expect(track[gapAt].gapDistanceM).toBeCloseTo(90, 6);
    expect(distanceM(raw)).toBeCloseTo(900 - 3 / hz, 3);
  });

  it('le direct arrêté et l\'analyse de la même trace donnent la même distance, pauses comprises', () => {
    const outing = phoneOuting(400, (t) => (t % 90 < 70 ? 3 + Math.sin(t / 7) : 0));
    const raw = sampled(400, hz, outing);
    const cut = 200 * hz;
    const fixes: LocationFix[] = raw.map((p, i) => ({
      lat: p.lat, lon: p.lon, speedMs: p.speedMs, timeMs: new Date(p.time).getTime() + (i >= cut ? 45_000 : 0),
    }));
    const live = computeLiveStats([fixes.slice(0, cut), fixes.slice(cut)], running);
    const analysed = fixes.map((f, i): RawTrackPoint => ({
      lat: f.lat, lon: f.lon, speedMs: f.speedMs, time: new Date(f.timeMs), ...(i === cut ? { segmentStart: true as const } : {}),
    }));
    expect(live.distanceM).toBeCloseTo(distanceM(analysed), 6);
  });
});

describe.each([1, 5])('vitesse des positions, gardes, à %d Hz', (hz) => {
  it('marche à 2,5 km/h : jamais mise à zéro', () => {
    const walkMs = 2.5 / 3.6;
    const track = trackOf(sampled(120, hz, (t) => ({ eastM: walkMs * t, speedMs: walkMs })));
    for (const p of track) expect(p.speedMs).toBeCloseTo(walkMs, 2);
  });

  it('trou de 61 s sans déplacement : la corde ne le traverse pas, 3 m/s jusqu\'à ses deux bords', () => {
    // 0 à 19 s à 3 m/s (57 m), puis reprise à 80 s au même endroit.
    const leg = (fromS: number, fromM: number): RawTrackPoint[] =>
      Array.from({ length: 19 * hz + 1 }, (_, k) => ({ ...pointAt(fromM + (3 * k) / hz, fromS + k / hz), speedMs: 3 }));
    const track = trackOf([...leg(0, 0), ...leg(80, 57)]);
    expect(track[19 * hz].speedMs).toBeCloseTo(3, 2);
    expect(track[19 * hz + 1].speedMs).toBeCloseTo(3, 2);
  });

  it('pic isolé de 6 m : écarté de la corde, 3 m/s partout', () => {
    // Trop petit pour la garde des sauts de position : seul l'écart du pic le retire.
    const spike = 20 * hz;
    const raw = Array.from({ length: 39 * hz + 1 }, (_, k) => pointAt((3 * k) / hz, k / hz, k === spike ? 6 : 0));
    const speeds = positionSpeedsFrom(
      { points: raw, timesMs: raw.map((_, k) => T0 + (k * 1000) / hz), writtenMs: raw.map(() => 3), spikes: [spike], maxGapS: running.maxGapS },
      positionSpeedOptionsOf(running)!, 0, null,
    );
    for (const v of speeds) expect(v).toBeCloseTo(3, 2);
  });
});

describe('vitesse des positions, autres cas', () => {
  it('la même distance à 1 Hz, à 5 Hz et à un point toutes les 2 s', () => {
    const outing = phoneOuting(600, (t) => 3 + Math.sin(t / 20));
    const [slow, one, five] = [0.5, 1, 5].map((hz) => distanceM(sampled(600, hz, outing)));
    expect(Math.abs(one / five - 1)).toBeLessThan(0.003);
    expect(Math.abs(slow / five - 1)).toBeLessThan(0.007);
  });

  it('un point toutes les 5 s : la corde du pas, donc la longueur du chemin', () => {
    // Vitesse écrite trop basse, assez haute pour confirmer les positions (sous 1,8 m/s, 3 m/s serait une dérive).
    const raw = sampled(300, 0.2, (t) => ({ eastM: t < 150 ? 3 * t : 450, northM: t < 150 ? 0 : 2 * (t - 150), speedMs: 1.8 }));
    const track = trackOf(raw);
    expect(track[10].speedMs).toBeCloseTo(3, 6);
    expect(distanceM(raw)).toBeCloseTo(750, 3);
  });

  it('un fichier sans vitesse, ou sans réglage, garde le calcul d\'avant', () => {
    const raw = sampled(200, 1, (t) => ({ eastM: 3 * t + Math.sin(t) }));
    expect(trackOf(raw)).toEqual(computeKinematics(raw, { ...runningOptions, positionSpeed: undefined }));
  });

  it('vélo, voile et surf : la vitesse de l\'appareil, au bit près', () => {
    const raw = sampled(400, 1, phoneOuting(400, (t) => 4 + 2 * Math.sin(t / 9)));
    for (const profile of Object.values(SPORT_PROFILES)) {
      if (sportTreatment(profile.id) === 'course') continue;
      // En voile, une vitesse trop basse est relevée par une autre règle (`lowSpeed.test.ts`), mise de côté ici.
      const track = trackOf(raw, { ...profile, lowSpeed: null });
      raw.forEach((p, i) => { if (i > 0) expect(track[i].speedMs, profile.id).toBe(p.speedMs); });
      expect(track.every((p) => p.speedSource === 'doppler'), profile.id).toBe(true);
    }
  });

  it('la source d\'un point dit d\'où vient sa vitesse', () => {
    const raw = sampled(200, 1, (t) => ({ eastM: 3 * t, northM: t >= 100 && t < 108 ? 40 : 0, speedMs: 2.5 }));
    const track = trackOf(raw);
    expect(track[50].speedSource).toBe('derived');
    // Autour du saut, la vitesse écrite.
    expect(track[100]).toMatchObject({ speedMs: 2.5, speedSource: 'doppler' });
  });

  it('dates en double, qui reculent ou illisibles : jamais une vitesse infinie', () => {
    const raw = sampled(60, 1, (t) => ({ eastM: 3 * t, speedMs: 3 }));
    const odd = raw.map((p, i) => (i === 20 || i === 21 ? { ...p, time: raw[19].time } : i === 40 ? { ...p, time: raw[30].time } : p));
    for (const p of trackOf(odd)) expect(Number.isFinite(p.speedMs) && p.speedMs < running.maxPlausibleSpeedMs).toBe(true);
  });
});

/** Tirage reproductible dans [0 ; 1[. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

type Rhythm = '1 Hz' | '5 Hz' | 'irrégulier' | 'pas de 5 s';

/**
 * Sortie tirée au sort : allures, arrêts bruités, sauts tenus ou d'un point, vitesses à 0, points sans vitesse,
 * pauses, trous, dates en double et tronquées à la seconde.
 */
const randomOuting = (seed: number, rhythm: Rhythm, count: number): RawTrackPoint[] => {
  const random = seeded(seed);
  const points: RawTrackPoint[] = [];
  let [t, east, north, heading, speed, written] = [0, 0, 0, 0, 3, 3];
  let [jumpM, jumpUntil, zeroUntil, stopUntil] = [0, -1, -1, -1];
  for (let k = 0; k < count; k++) {
    let dt = rhythm === '1 Hz' ? 1 : rhythm === '5 Hz' ? 0.2 : rhythm === 'pas de 5 s' ? 5 : 0.3 + random() * 6;
    const event = random() * (rhythm === '5 Hz' ? 400 : 100);
    const segmentStart = event < 1;
    if (event < 1) dt += 40 * random();
    else if (event < 2) dt += 11 + 20 * random();
    else if (event < 4) { jumpM = 60 * random(); jumpUntil = t + (random() < 0.5 ? 0.1 : 10 * random()); }
    else if (event < 6) zeroUntil = t + 15 * random();
    else if (event < 8) stopUntil = t + 30 * random();
    else if (event < 9) dt = 0;
    t += k === 0 ? 0 : dt;
    speed = t < stopUntil ? 0 : Math.max(0.5, Math.min(6, speed + (random() - 0.5) * dt));
    heading += (random() - 0.5) * 0.6 * dt;
    east += speed * dt * Math.cos(heading);
    north += speed * dt * Math.sin(heading);
    written += (speed - written) * Math.min(1, dt / 5);
    const noise = () => (random() - 0.5) * 1.2;
    const timeMs = T0 + Math.round(t * 1000);
    points.push({
      ...at(east + noise() + (t < jumpUntil ? jumpM : 0), north + noise()),
      time: new Date(random() < 0.05 ? Math.floor(timeMs / 1000) * 1000 : timeMs),
      ...(random() < 0.03 ? {} : { speedMs: t < zeroUntil ? 0 : written }),
      ...(segmentStart && k > 0 ? { segmentStart: true as const } : {}),
    });
  }
  // Une date tronquée ne passe pas avant la précédente : les dates du direct ne reculent pas.
  for (let k = 1; k < points.length; k++) if (points[k].time < points[k - 1].time) points[k] = { ...points[k], time: points[k - 1].time };
  return points;
};

/** Dix secondes à 6 m/s, à 30 s, que la vitesse écrite ne confirme qu'à 44 s ; 1,2 m/s ailleurs, 1 écrit. */
const lateEffort = (hz: number) =>
  sampled(70, hz, (t) => ({ eastM: 1.2 * t + 4.8 * Math.max(0, Math.min(10, t - 30)), speedMs: t >= 44 && t < 47 ? 8 : 1 }));

describe('reprise du direct avec la vitesse des positions', () => {
  const settings: SegmentSettings = { mask: thresholdMaskOptions(running, 3), maxDurationS: 2, heartRate: running.heartRate, sailing: false };

  /**
   * Prolonge `raw` par paquets de `packet()` points, en chaîne, et compare chaque trace au calcul entier de ce qu'on en
   * a, au bit près, avec les cumuls du direct (distance, mouvement, max). Rend le nombre de reprises où des points ont
   * été gardés.
   */
  const chain = (raw: RawTrackPoint[], packet: () => number): number => {
    const growing: RawTrackPoint[] = [];
    let run: KinematicsRun | null = null;
    let memory: SegmentMemory | null = null;
    let kept = 0;
    for (let n = 2; ; n = Math.min(raw.length, n + packet())) {
      while (growing.length < n) growing.push(raw[growing.length]);
      const frozen: number = run?.frozenUpTo ?? 0;
      const anchor = frozen > 0 ? run!.track[frozen - 1] : null;
      run = resumeKinematics(growing, runningOptions, run)!;
      if (anchor && run.track[frozen - 1] === anchor) kept++;
      const whole = computeKinematics(raw.slice(0, n), runningOptions);
      if (!sameData(run.track, whole)) expect({ n, track: run.track }).toEqual({ n, track: whole });
      const fixes = growing.map((p) => ({ lat: p.lat, lon: p.lon, timeMs: new Date(p.time).getTime(), speedMs: p.speedMs }));
      const live = computeSegmentParts(fixes, run.track, run.frozenUpTo, settings, memory);
      memory = live.memory;
      const fresh = computeSegmentParts(fixes, whole, 0, settings, null).parts;
      if (!sameData(live.parts, fresh)) expect({ n, ...live.parts }).toEqual({ n, ...fresh });
      if (n === raw.length) return kept;
    }
  };

  for (const rhythm of ['1 Hz', '5 Hz', 'irrégulier', 'pas de 5 s'] as const) {
    it(`coupée à chaque point, égale au calcul entier au bit près : ${rhythm}`, () => {
      for (const seed of [11, 222, 3333]) {
        const kept = chain(randomOuting(seed, rhythm, 300), () => 1);
        expect(kept).toBeGreaterThan(rhythm === '5 Hz' ? 100 : 200);
      }
    });

    it(`par paquets de tailles variées, en chaîne : ${rhythm}`, () => {
      for (let seed = 1; seed <= 12; seed++) {
        const random = seeded(seed * 977);
        chain(randomOuting(seed * 7919, rhythm, 400), () => 1 + Math.floor(random() ** 3 * 60));
      }
    });
  }

  describe('la vitesse d\'un point ne dépend de rien au-delà de `positionSpeedReachS` après lui', () => {
    const options = positionSpeedOptionsOf(running)!;
    const reachMs = positionSpeedReachS(options, running.maxGapS) * 1000;
    const speedsOf = (raw: RawTrackPoint[]) => {
      const timesMs = raw.map((p) => new Date(p.time).getTime());
      return positionSpeedsFrom(
        { points: raw, timesMs, writtenMs: raw.map((p) => p.speedMs ?? 3), spikes: detourSpikes(raw, timesMs), maxGapS: running.maxGapS }, options, 0, null
      );
    };
    // Le cas le plus long : un sprint de 2 s que la vitesse écrite ne confirme que 11 s après.
    const lateSprint = (hz: number) => sampled(60, hz, (t) => ({ eastM: t < 30 ? t : t < 32 ? 30 + 8 * (t - 30) : 14 + t, speedMs: t >= 41 && t < 42 ? 8 : 1 }));
    for (const rhythm of ['sprint', 'effort', '1 Hz', '5 Hz', 'irrégulier', 'pas de 5 s'] as const) {
      it(rhythm, () => {
        for (let seed = 1; seed <= 10; seed++) {
          const raw = rhythm === 'sprint' ? lateSprint(seed) : rhythm === 'effort' ? lateEffort(seed) : randomOuting(seed * 104729, rhythm, 400);
          const whole = speedsOf(raw);
          // Le sprint et l'effort coupés à chaque point, les tirages un peu partout.
          for (let n = 3; n <= raw.length; n += rhythm === 'sprint' || rhythm === 'effort' ? 1 : 11) {
            const cut = speedsOf(raw.slice(0, n));
            // Le dernier point peut encore devenir un saut de position : l'avant-dernier est le premier sûr.
            const settledMs = new Date(raw[n - 2].time).getTime() - reachMs;
            for (let i = 0; i < n && new Date(raw[i].time).getTime() < settledMs; i++) {
              if (cut[i] !== whole[i]) expect({ rhythm, seed, n, i, speed: cut[i] }).toEqual({ rhythm, seed, n, i, speed: whole[i] });
            }
          }
        }
      });
    }
  });

  it('ne refait qu\'une fin de trace de longueur constante,quelle que soit la durée de la sortie', () => {
    const raw = sampled(7200, 1, phoneOuting(7200, (t) => 3 + Math.sin(t / 15)));
    const growing: RawTrackPoint[] = [];
    let run: KinematicsRun | null = null;
    let worst = 0;
    for (const p of raw) {
      growing.push(p);
      run = resumeKinematics(growing, runningOptions, run);
      if (run && growing.length > 120) worst = Math.max(worst, growing.length - run.frozenUpTo);
    }
    // La garde de la dérive (lot 342) porte la fin refaite d'une trentaine à une quarantaine de points.
    expect(worst).toBeLessThan(50);
    expect(sameData(run!.track, computeKinematics(raw, runningOptions))).toBe(true);
  });

  it('la distance du direct suit celle de l\'analyse à quelques mètres, sans recul sensible', () => {
    const raw = sampled(600, 1, phoneOuting(600, (t) => (t % 100 < 80 ? 3.2 : 0)));
    const cum = cumOf(raw);
    const fixes: LocationFix[] = raw.map((p) => ({ lat: p.lat, lon: p.lon, speedMs: p.speedMs, timeMs: new Date(p.time).getTime() }));
    const memory = createLiveStatsMemory();
    let before = 0;
    for (let n = 2; n <= fixes.length; n++) {
      const { distanceM: shown } = computeLiveStats([fixes.slice(0, n)], running, LIVE_STATS_DEFAULTS, memory);
      expect(Math.abs(shown - cum[n - 1])).toBeLessThan(8);
      expect(shown).toBeGreaterThan(before - 5);
      before = shown;
    }
    expect(before).toBeCloseTo(cum.at(-1)!, 9);
  });
});

describe('distance intégrée', () => {
  it('la règle 6 tient : la distance d\'un pas est sa vitesse retenue fois sa durée', () => {
    const track = trackOf(sampled(120, 1, phoneOuting(120, () => 3)));
    for (let i = 1; i < track.length; i++) expect(segmentDistanceM(track, i)).toBe(track[i].speedMs);
    expect(writtenDistanceM(sampled(120, 1, (t) => ({ eastM: 3 * t, speedMs: 2 })))).toBe(240);
  });
});
