import { describe, expect, it } from 'vitest';
import { kinematicsOptionsOf, referenceSpeedMs, samplingIntervalS, scalesFiltersToSession, sessionFilterThresholds } from './sessionSpeed';
import { SPORT_PROFILES } from './sportProfiles';
import { DEFAULT_MAX_ACCELERATION } from './speedFilter';
import type { RawTrackPoint } from './types';
import { computeKinematics, DEVICE_SPEED_FACTOR, detectTrackDeviceSpeedUnit, pointTimeMs, spreadEqualTimes } from './kinematics';
import { sameData } from '../test/sameData';
import { haversineDistance } from './geo';
import { kmhToMs, knotsToMs } from './units';
import { mPerDegLon } from '../test/geo.fixture';
import { sampled } from '../test/sampled.fixture';

const START_MS = Date.parse('2026-01-01T10:00:00Z');
const LAT = 43.6;
const M_PER_DEG_LON = mPerDegLon(LAT);

/**
 * Trace vers l'est dont chaque pas avance de `speedsMs[i] × stepSeconds`
 * mètres : la vitesse dérivée du point i vaut donc `speedsMs[i]`.
 */
const buildTrack = (speedsMs: number[], stepSeconds = 1): RawTrackPoint[] => {
  const points: RawTrackPoint[] = [{ lat: LAT, lon: 3.8, time: new Date(START_MS).toISOString() }];
  let meters = 0;
  for (let i = 0; i < speedsMs.length; i++) {
    meters += speedsMs[i] * stepSeconds;
    points.push({
      lat: LAT,
      lon: 3.8 + meters / M_PER_DEG_LON,
      time: new Date(START_MS + (i + 1) * stepSeconds * 1000).toISOString(),
    });
  }
  return points;
};

/** `count` points à la même vitesse. */
const steady = (count: number, speedMs: number): number[] => new Array(count).fill(speedMs);

describe('referenceSpeedMs', () => {
  it('retient le neuvième décile, pas la moyenne ni le maximum', () => {
    // Cinq pour cent de pointes ne déplacent pas le décile : il décrit le
    // gros de la session.
    expect(referenceSpeedMs(buildTrack([...steady(95, 4), ...steady(5, 10)]))).toBeCloseTo(4, 1);

    // Un cinquième de la session menée vite, et le décile le voit.
    expect(referenceSpeedMs(buildTrack([...steady(80, 4), ...steady(20, 10)]))).toBeCloseTo(10, 1);
  });

  it('ignore un pic isolé, là où un maximum s\'y laisserait prendre', () => {
    const calme = buildTrack(steady(300, 4));
    const avecPic = buildTrack([...steady(150, 4), 9.3, ...steady(149, 4)]);

    expect(referenceSpeedMs(avecPic)).toBeCloseTo(referenceSpeedMs(calme), 1);
  });

  it('donne la même allure à 1 Hz et à 5 Hz', () => {
    // Même session, deux fréquences : deux tiers de bord lent, un tiers rapide.
    const profil = (count: number) => [...steady(count * 2, 4), ...steady(count, 12)];
    const à1Hz = buildTrack(profil(100), 1);
    const à5Hz = buildTrack(profil(500), 0.2);

    expect(referenceSpeedMs(à5Hz)).toBeCloseTo(referenceSpeedMs(à1Hz), 1);
  });

  it('ne laisse pas un trou d\'enregistrement peser plus que la session', () => {
    // Un point lent suivi d'une coupure d'une heure : sans plafond sur la
    // durée d'un échantillon, il écraserait à lui seul tout le reste.
    const points = buildTrack(steady(200, 10));
    const coupure = new Date(START_MS + 3600 * 1000).toISOString();
    points.push({ lat: LAT, lon: points[points.length - 1].lon, time: coupure });

    expect(referenceSpeedMs(points)).toBeGreaterThan(5);
  });

  it('ne donne pas à un pas très long plus de poids que le trou admis, sur une trace faite de trous (T1-6)', () => {
    // Quarante pas de 15 s à 4 m/s, puis un seul de 50 minutes à 10 m/s : tous plus longs que `maxGapS`, donc tous
    // gardés faute d'autre mesure. Pesé à sa durée entière, le dernier ferait à lui seul l'allure de la session.
    const points = buildTrack(steady(40, 4), 15);
    points.push({ lat: LAT, lon: 3.8 + (40 * 60 + 30_000) / M_PER_DEG_LON, time: new Date(START_MS + (600 + 3000) * 1000).toISOString() });

    expect(referenceSpeedMs(points)).toBeCloseTo(4, 1);
  });

  it('renvoie zéro sur une trace trop courte', () => {
    expect(referenceSpeedMs([])).toBe(0);
    expect(referenceSpeedMs(buildTrack([]))).toBe(0);
  });
});

describe('samplingIntervalS', () => {
  it('donne la cadence d\'un enregistrement régulier', () => {
    expect(samplingIntervalS(buildTrack(steady(50, 5), 1))).toBeCloseTo(1, 3);
    expect(samplingIntervalS(buildTrack(steady(50, 5), 0.2))).toBeCloseTo(0.2, 3);
  });

  it('ne se laisse pas tirer par une coupure, là où une moyenne le serait', () => {
    // Cent points toutes les 6 secondes, puis un quart d'heure sans rien :
    // la cadence reste de 6 s, alors que la moyenne dirait 15 s.
    const points = buildTrack(steady(100, 5), 6);
    const dernier = points[points.length - 1];
    points.push({
      lat: dernier.lat,
      lon: dernier.lon,
      time: new Date(Date.parse(dernier.time as string) + 900 * 1000).toISOString(),
    });

    expect(samplingIntervalS(points)).toBeCloseTo(6, 1);
  });

  it('renvoie zéro sur une trace trop courte', () => {
    expect(samplingIntervalS([])).toBe(0);
  });

  it('dates tronquées à la seconde : 5 Hz donne 0,2 s, 1 Hz reste 1 s (lot 81)', () => {
    const truncated = (stepS: number) => buildTrack(steady(200, 5), stepS).map((p) => ({
      ...p, time: new Date(Math.floor(Date.parse(p.time as string) / 1000) * 1000).toISOString(),
    }));
    expect(samplingIntervalS(truncated(0.2))).toBeCloseTo(0.2, 6);
    expect(samplingIntervalS(truncated(1))).toBeCloseTo(1, 6);
  });

  it('points sans position (FC seule) : dates égales laissées telles quelles', () => {
    const t0 = Date.UTC(2026, 9, 30, 8, 0, 0);
    const points = Array.from({ length: 50 }, (_, k) => ({ time: new Date(t0 + Math.floor(k / 5) * 1000).toISOString(), hr: 120 }));
    expect(samplingIntervalS(points)).toBe(1);
  });
});

describe('sessionFilterThresholds', () => {
  it('resserre les seuils d\'une session lente', () => {
    const lente = sessionFilterThresholds(4, 30);
    expect(lente.maxAcceleration).toBeLessThan(DEFAULT_MAX_ACCELERATION);

    // Le cas réel : une session à 8 nœuds de croisière où l'enregistrement
    // saute à 18 nœuds en une seconde. Cette accélération doit désormais
    // paraître suspecte, ce qu'elle n'était pas sous les 10 m/s² du wingfoil.
    const accelerationDuPic = (9.3 - 2) / 1;
    expect(accelerationDuPic).toBeGreaterThan(lente.maxAcceleration);
    expect(accelerationDuPic).toBeLessThan(DEFAULT_MAX_ACCELERATION);
  });

  it('laisse une session rapide aux valeurs du support', () => {
    const rapide = sessionFilterThresholds(12.9, 30);
    expect(rapide.maxAcceleration).toBeGreaterThanOrEqual(DEFAULT_MAX_ACCELERATION);
    expect(rapide.maxSpeedMs).toBe(30);
  });

  it('n\'ouvre jamais le plafond au-delà de celui du support', () => {
    expect(sessionFilterThresholds(50, 30).maxSpeedMs).toBe(30);
  });

  it('garde un plancher d\'accélération sur une session presque immobile', () => {
    expect(sessionFilterThresholds(0.5, 30).maxAcceleration).toBeGreaterThan(1);
  });

  it('s\'en remet au support quand l\'allure est inconnue', () => {
    expect(sessionFilterThresholds(0, 30)).toEqual({
      maxAcceleration: DEFAULT_MAX_ACCELERATION,
      maxSpeedMs: 30,
    });
  });
});

describe('plafond de vitesse d\'une sortie peu volée (lot 339)', () => {
  const wing = SPORT_PROFILES.wingfoil;
  const optionsAt = (profile: typeof wing, referenceMs: number) => kinematicsOptionsOf(profile, { scaleToSession: true, referenceMs });

  it('jamais sous deux fois le seuil d\'activité du profil, ni au-dessus de celui du support', () => {
    expect(optionsAt(wing, 1).maxSpeedMs).toBeCloseTo(knotsToMs(16), 9);
    expect(optionsAt(SPORT_PROFILES.windsurf, 1).maxSpeedMs).toBeCloseTo(knotsToMs(20), 9);
    expect(optionsAt({ ...wing, maxPlausibleSpeedMs: 5 }, 1).maxSpeedMs).toBe(5);
    // Allure ordinaire : le plafond reste trois fois elle ; l'accélération ne bouge jamais.
    expect(optionsAt(wing, 7).maxSpeedMs).toBe(21);
    expect(optionsAt(wing, 1).maxAcceleration).toBe(sessionFilterThresholds(1, 30).maxAcceleration);
  });

  it('bateau, sans seuil : trois fois l\'allure, comme avant', () => {
    expect(optionsAt(SPORT_PROFILES.bateau, 1).maxSpeedMs).toBe(3);
  });

  for (const hz of [1, 5]) {
    it(`50 min à 1 m/s et un vol de 14 s à 6 m/s : le vol reste, une pointe d'un point à 15 m/s non, à ${hz} Hz`, () => {
      // Mise en vitesse et arrivée en 3 s.
      const speedAt = (t: number): number => 1 + 5 * Math.max(0, Math.min(1, (t - 1500) / 3, (1520 - t) / 3));
      let eastM = 0;
      const raw = sampled(3000, hz, (t) => {
        eastM += t > 0 ? speedAt(t) / hz : 0;
        return { eastM, speedMs: t === 2000 ? 15 : speedAt(t) };
      });
      const referenceMs = referenceSpeedMs(raw);
      expect(referenceMs).toBeCloseTo(1, 6);
      const maxMs = Math.max(...computeKinematics(raw, optionsAt(wing, referenceMs)).map((p) => p.speedMs));
      expect(maxMs).toBeCloseTo(6, 6);
      // Sans plancher, le vol était écrasé au plafond de l'allure.
      expect(Math.max(...computeKinematics(raw, optionsAt({ ...wing, minCeilingPerThreshold: null }, referenceMs)).map((p) => p.speedMs))).toBeLessThan(3.1);
    });
  }
});

/** Copie gelée de `referenceSpeedMs` d'avant le lot 56 : objets, tri, dates relues. */
const frozenReferenceSpeedMs = (points: RawTrackPoint[]): number => {
  if (points.length < 2) return 0;
  const deviceUnit = detectTrackDeviceSpeedUnit(points.map(({ lat, lon, time, speedMs }) => ({ lat, lon, time, speedMs })));
  const deviceFactor = deviceUnit === null ? 0 : DEVICE_SPEED_FACTOR[deviceUnit];
  const samples: { speed: number; weight: number }[] = [];
  const timesMs = spreadEqualTimes(points, points.map((p) => pointTimeMs(p.time)));
  for (let i = 1; i < points.length; i++) {
    const dt = (timesMs[i] - timesMs[i - 1]) / 1000;
    if (dt <= 0) continue;
    const p0 = points[i - 1];
    const p1 = points[i];
    const derived = haversineDistance(p0.lat, p0.lon, p1.lat, p1.lon) / dt;
    const speed = deviceUnit !== null && p1.speedMs !== undefined ? p1.speedMs * deviceFactor : derived;
    samples.push({ speed, weight: Math.min(dt, 10) });
  }
  if (samples.length === 0) return 0;
  samples.sort((a, b) => a.speed - b.speed);
  const totalWeight = samples.reduce((sum, x) => sum + x.weight, 0);
  const target = totalWeight * 0.9;
  let cumulated = 0;
  for (const sample of samples) {
    cumulated += sample.weight;
    if (cumulated >= target) return sample.speed;
  }
  return samples[samples.length - 1].speed;
};

/** Copie gelée de `samplingIntervalS` d'avant le lot 56. */
const frozenSamplingIntervalS = (points: ReadonlyArray<Pick<RawTrackPoint, 'time'>>): number => {
  if (points.length < 2) return 0;
  const gaps: number[] = [];
  let previousMs = pointTimeMs(points[0].time);
  for (let i = 1; i < points.length; i++) {
    const timeMs = pointTimeMs(points[i].time);
    if (timeMs > previousMs) gaps.push((timeMs - previousMs) / 1000);
    previousMs = timeMs;
  }
  if (gaps.length === 0) return 0;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return gaps.length % 2 === 0 ? (gaps[mid - 1] + gaps[mid]) / 2 : gaps[mid];
};

describe('dates lues une fois, tri par indices (lot 56)', () => {
  /** Trace bruitée, vitesses arrondies (égalités, 0 et −0), dates tronquées ou non, Doppler en km/h ou absent, reculs et dates illisibles. */
  const noisyTrace = (stepS: number, seed: number, o: { truncate?: boolean; doppler?: number; unreadable?: boolean } = {}): RawTrackPoint[] => {
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const points: RawTrackPoint[] = [];
    let lon = 3.8;
    for (let k = 0; k < 1500; k++) {
      const speed = Math.round((4 + 3 * Math.sin(k / 50) + (rnd() - 0.5) * 3) * 10) / 10;
      lon += (speed * stepS) / M_PER_DEG_LON;
      let ms = START_MS + Math.round(k * stepS * 1000) + (k % 301 === 7 ? -1500 : 0);
      if (o.truncate) ms = Math.floor(ms / 1000) * 1000;
      const time = o.unreadable && k % 409 === 11 ? 'illisible' : new Date(ms).toISOString();
      points.push({ lat: LAT + (rnd() - 0.5) * 1e-5, lon, time, ...(o.doppler && rnd() > 0.02 ? { speedMs: k % 13 === 0 ? (k % 2 ? -0 : 0) : speed * o.doppler } : {}) });
    }
    return points;
  };
  const withRaw = (points: RawTrackPoint[]) => points.map((p) => ({ ...p, rawTimeMs: pointTimeMs(p.time) }));
  const cases = (): [string, RawTrackPoint[]][] => [1, 0.2].flatMap((stepS) => [
    [`${stepS} s`, noisyTrace(stepS, 3)],
    [`${stepS} s, tronquées`, noisyTrace(stepS, 5, { truncate: true })],
    [`${stepS} s, Doppler`, noisyTrace(stepS, 7, { doppler: 1 })],
    [`${stepS} s, Doppler km/h`, noisyTrace(stepS, 9, { doppler: 3.6 })],
    [`${stepS} s, illisibles`, noisyTrace(stepS, 11, { unreadable: true, doppler: 1 })],
  ] as [string, RawTrackPoint[]][]);

  it('referenceSpeedMs : identique à la version gelée, avec et sans rawTimeMs, unité détectée ou donnée', () => {
    for (const [name, points] of cases()) {
      const want = frozenReferenceSpeedMs(points);
      expect(Object.is(referenceSpeedMs(points), want), name).toBe(true);
      expect(Object.is(referenceSpeedMs(withRaw(points)), want), name).toBe(true);
      expect(Object.is(referenceSpeedMs(points, detectTrackDeviceSpeedUnit(points)), want), name).toBe(true);
    }
  });

  it('vitesses à égalité, 0 et −0 : celle du tri stable', () => {
    for (const pattern of [[-0, 0, 0], [0, -0], [0, 0, -0, -0, 0]]) {
      const points = buildTrack(Array.from({ length: 10 }, () => 0)).map((p, k) => ({ ...p, speedMs: pattern[k % pattern.length] }));
      expect(Object.is(referenceSpeedMs(points), frozenReferenceSpeedMs(points))).toBe(true);
    }
  });

  it('samplingIntervalS : identique à la version gelée, avec et sans rawTimeMs (dates tronquées à 5 Hz exceptées, lot 81)', () => {
    for (const [name, points] of cases()) {
      // Lot 81 : les dates égales sont réparties ; 5 Hz tronqué donne 0,2 s, la copie gelée 1 s.
      const want = name === '0.2 s, tronquées' ? 0.2 : frozenSamplingIntervalS(points);
      if (name === '0.2 s, tronquées') {
        expect(frozenSamplingIntervalS(points)).toBe(1);
        expect(samplingIntervalS(points)).toBeCloseTo(want, 9);
        continue;
      }
      expect(Object.is(samplingIntervalS(points), want), name).toBe(true);
      expect(Object.is(samplingIntervalS(withRaw(points)), want), name).toBe(true);
    }
  });

  it('computeKinematics et unité du Doppler : mêmes résultats avec rawTimeMs', () => {
    for (const [name, points] of cases()) {
      const a = computeKinematics(points, { medianWindowSeconds: 3, maxGapS: 10 });
      const b = computeKinematics(withRaw(points), { medianWindowSeconds: 3, maxGapS: 10 });
      if (!sameData(a, b)) expect(b, name).toEqual(a);
      expect(detectTrackDeviceSpeedUnit(withRaw(points)), name).toBe(detectTrackDeviceSpeedUnit(points));
    }
  });
});

describe('options de la cinématique tirées du profil (lot 72)', () => {
  it("accorde les filtres à l'allure en voile seulement, bateau compris", () => {
    const scaled = Object.values(SPORT_PROFILES).filter(scalesFiltersToSession).map((p) => p.id).sort();
    expect(scaled).toEqual(['bateau', 'kite', 'windsurf', 'wingfoil']);
  });

  it("en voile, l'accélération et le plafond de la session, sous celui du support", () => {
    const wing = SPORT_PROFILES.wingfoil;
    const options = kinematicsOptionsOf(wing, { scaleToSession: true, referenceMs: 4 });
    expect(options).toEqual({
      medianWindowSeconds: wing.medianWindowSeconds,
      maxDetourRatio: wing.maxDetourRatio,
      ...sessionFilterThresholds(4, wing.maxPlausibleSpeedMs),
      maxGapS: wing.maxGapS,
      falseStart: wing.falseStart,
      // L'avance demandée est le plancher d'arrêt, 1 nœud, jamais accordé à l'allure.
      lostSpeed: { sideS: 3, minRunS: 3, maxRunS: 30, minSpeedMs: knotsToMs(1) },
      lowSpeed: wing.lowSpeed,
    });
  });

  it("ailleurs, le plafond du support seul, quelle que soit l'allure", () => {
    const run = SPORT_PROFILES.running;
    const options = kinematicsOptionsOf(run, { scaleToSession: false, referenceMs: 3 });
    expect(options).toEqual({
      medianWindowSeconds: run.medianWindowSeconds,
      maxDetourRatio: run.maxDetourRatio,
      maxAcceleration: undefined,
      maxSpeedMs: run.maxPlausibleSpeedMs,
      maxGapS: run.maxGapS,
      falseStart: run.falseStart,
      // À pied, vitesse des positions : plancher d'arrêt 1 km/h et reprise 2 km/h, ceux du masque d'activité.
      positionSpeed: { ...run.positionSpeed, stillMs: kmhToMs(1), resumeMs: kmhToMs(2) },
    });
    expect(kinematicsOptionsOf(run,{ scaleToSession: false, referenceMs: 9 })).toEqual(options);
  });
});

describe('pas de reprise et trous de la trace (lot 99)', () => {
  /** Un pas de la trace : vitesse en m/s, durée en secondes, reprise après une pause. */
  type Step = { speedMs: number; dt: number; resume?: boolean };

  /**
   * Trace vers l'est pas à pas : chaque pas avance de `speedMs × dt` mètres en
   * `dt` secondes ; une reprise avance de `speedMs` mètres en une seconde
   * après une pause de `dt` secondes sur place.
   */
  const buildSteps = (steps: Step[]): RawTrackPoint[] => {
    const points: RawTrackPoint[] = [{ lat: LAT, lon: 3.8, time: new Date(START_MS).toISOString() }];
    let meters = 0;
    let ms = START_MS;
    for (const step of steps) {
      meters += step.resume ? step.speedMs : step.speedMs * step.dt;
      ms += step.resume ? (step.dt + 1) * 1000 : step.dt * 1000;
      points.push({
        lat: LAT,
        lon: 3.8 + meters / M_PER_DEG_LON,
        time: new Date(ms).toISOString(),
        ...(step.resume ? { segmentStart: true as const } : {}),
      });
    }
    return points;
  };
  const steps = (count: number, speedMs: number, dt: number): Step[] => Array.from({ length: count }, () => ({ speedMs, dt }));

  it('neutre sans trou ni pause : identique au calcul d\'avant, à 1 Hz et à 5 Hz', () => {
    for (const stepS of [1, 0.2]) {
      const points = buildTrack(Array.from({ length: 600 }, (_, k) => 3 + 2 * Math.sin(k / 40)), stepS);
      expect(Object.is(referenceSpeedMs(points), frozenReferenceSpeedMs(points))).toBe(true);
    }
  });

  it('pas de 25 s (cadence économique, cas Komoot) : les pas ordinaires font l\'allure, qui monte', () => {
    // Cent pas de 25 s à 4,38 nd (2,25 m/s), vingt secondes à 1 Hz à 5,13 nd (2,64 m/s).
    const points = buildSteps([...steps(50, 2.25, 25), ...steps(20, 2.64, 1), ...steps(50, 2.25, 25)]);
    expect(frozenReferenceSpeedMs(points)).toBeCloseTo(2.25, 2);
    expect(referenceSpeedMs(points)).toBeCloseTo(2.64, 2);
  });

  it('même allure à 1 Hz et à 5 Hz, trous et pause compris (règle 2)', () => {
    const at = (stepS: number): Step[] => {
      const n = Math.round(1 / stepS);
      return [
        ...steps(40, 2.25, 25),
        ...steps(200 * n, 4, stepS),
        { speedMs: 4 * stepS, dt: 300, resume: true },
        ...steps(100 * n, 8, stepS),
        ...steps(10, 1, 25),
      ];
    };
    const à1Hz = referenceSpeedMs(buildSteps(at(1)));
    expect(à1Hz).toBeCloseTo(8, 2);
    expect(referenceSpeedMs(buildSteps(at(0.2)))).toBeCloseTo(à1Hz, 2);
  });

  it('pauses de 5 min puis reprise : la même allure que la trace sans les pauses', () => {
    // 899 s à 4 m/s, 101 s à 8 m/s : le décile tombe juste au-dessus du bord lent.
    const sansPause: Step[] = [...steps(899, 4, 1), ...steps(101, 8, 1)];
    // Trois reprises dans le bord lent, après une pause de 5 min sur place.
    const avecPauses = sansPause.map((step, k) => (k === 200 || k === 400 || k === 600 ? { ...step, dt: 300, resume: true } : step));
    const sans = referenceSpeedMs(buildSteps(sansPause));
    expect(sans).toBeCloseTo(8, 2);
    expect(referenceSpeedMs(buildSteps(avecPauses))).toBeCloseTo(sans, 6);
    // Avant : chaque reprise pesait 10 s à vitesse presque nulle, et l'allure tombait au bord lent.
    expect(frozenReferenceSpeedMs(buildSteps(avecPauses))).toBeCloseTo(4, 2);
  });

  it('trace faite uniquement de trous : ils restent la mesure, plafonnés à maxGapS', () => {
    const points = buildSteps(steps(100, 2.25, 25));
    expect(referenceSpeedMs(points)).toBeCloseTo(2.25, 2);
    expect(Object.is(referenceSpeedMs(points), frozenReferenceSpeedMs(points))).toBe(true);
  });

  it('trace faite uniquement de reprises : elles restent la mesure, comme avant', () => {
    const deuxPoints = buildSteps([{ speedMs: 3, dt: 300, resume: true }]);
    expect(referenceSpeedMs(deuxPoints)).toBeGreaterThan(0);
    expect(Object.is(referenceSpeedMs(deuxPoints), frozenReferenceSpeedMs(deuxPoints))).toBe(true);
    const reprises = buildSteps(Array.from({ length: 20 }, (_, k) => ({ speedMs: 2 + k / 10, dt: 60, resume: true })));
    expect(referenceSpeedMs(reprises)).toBeGreaterThan(0);
    expect(Object.is(referenceSpeedMs(reprises), frozenReferenceSpeedMs(reprises))).toBe(true);
  });

  it('maxGapS est un paramètre : un pas plus court que lui compte', () => {
    const points = buildSteps([...steps(50, 2.25, 25), ...steps(20, 2.64, 1), ...steps(50, 2.25, 25)]);
    expect(referenceSpeedMs(points, null, 30)).toBeCloseTo(2.25, 2);
  });
});
