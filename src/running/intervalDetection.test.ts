import { describe, expect, it } from 'vitest';
import { computeKinematics } from '../core/kinematics';
import { kinematicsOptionsOf } from '../core/sessionSpeed';
import { buildCumulativeTrack } from '../core/sessionStats';
import { SPORT_PROFILES } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import { detectIntervals, otsuThreshold } from './intervalDetection';
import { T0, mPerDegLon } from '../test/geo.fixture';
import { sampled } from '../test/sampled.fixture';

const START = Date.parse('2026-10-08T18:00:00Z');

/** Les réglages du profil, ceux de l'application. */
const PARAMS = SPORT_PROFILES['run-intervals'].intervals!.detection;

const LAT = 43.6;
const METERS_PER_DEG_LON = mPerDegLon(LAT);

const point = (meters: number, timeMs: number, speedMs: number): TrackPoint => ({
  lat: LAT, lon: 3.8 + meters / METERS_PER_DEG_LON, time: new Date(timeMs).toISOString(), timeMs,
  speedMs, smoothedSpeedMs: speedMs, bearing: 90, speedSource: 'doppler',
});

/** Trace vers l'est, un point toutes les `stepS` secondes ; `speedAtS(k)` : vitesse de la seconde k. */
const buildTrack = (speedAtS: (s: number) => number, durationS: number, stepS = 1): TrackPoint[] => {
  const points: TrackPoint[] = [];
  let meters = 0;
  for (let t = 0; t <= durationS + 1e-9; t += stepS) {
    // Vitesse du segment qui mène au point : celle de la seconde où il tombe.
    const speedMs = speedAtS(Math.max(0, Math.ceil(t - 1e-9) - 1));
    meters += t > 0 ? speedMs * stepS : 0;
    points.push(point(meters, START + Math.round(t * 1000), speedMs));
  }
  return points;
};

/**
 * Trace d'une application qui ne pose un point qu'à chaque `everyM` mètres
 * parcourus (Komoot) : un toutes les 2 s en effort, un toutes les 25 s en
 * récupération. La vitesse d'un point est celle de son segment.
 */
const buildSparseTrack = (speedAtS: (s: number) => number, durationS: number, everyM = 10): TrackPoint[] => {
  const points = [point(0, START, speedAtS(0))];
  let meters = 0;
  let lastM = 0;
  let lastT = 0;
  for (let t = 0.1; t <= durationS + 1e-9; t += 0.1) {
    meters += speedAtS(Math.floor(t - 0.1 + 1e-9)) * 0.1;
    if (meters - lastM >= everyM || t >= durationS - 1e-9) {
      points.push(point(meters, START + Math.round(t * 1000), (meters - lastM) / (t - lastT)));
      lastM = meters;
      lastT = t;
    }
  }
  return points;
};

const allMoving = (track: TrackPoint[]) => track.map(() => true);
const detect = (track: TrackPoint[], override: number | null = null, mask = allMoving(track)) =>
  detectIntervals(track, buildCumulativeTrack(track), mask, PARAMS, override);
const works = (found: ReturnType<typeof detect>, series = 0) =>
  found.series[series]?.phases.filter((p) => p.kind === 'travail') ?? [];

/**
 * Échauffement de 5 min à 2,8 m/s, 8 × (1 min à 5 m/s, 1 min à 1,5 m/s),
 * sans repos après la dernière, retour au calme de 5 min à 2,5 m/s. Trois
 * accélérations de 3 s pendant l'échauffement.
 */
const WARMUP_S = 300;
const session = (s: number): number => {
  if (s < WARMUP_S) return s >= 200 && s % 30 < 3 ? 5 : 2.8;
  const t = s - WARMUP_S;
  if (t < 8 * 120 - 60) return t % 120 < 60 ? 5 : 1.5;
  return 2.5;
};
const SESSION_S = WARMUP_S + 8 * 120 - 60 + 300;

/**
 * Comme la séance réelle du 21/07 : 7 min de footing à 2,6 m/s, 12 × 10/10,
 * 3 min de marche, 14 × 20/20, 5 min de footing ; récupérations presque à
 * l'arrêt (0,4 m/s).
 */
const blocks = (s: number): number => {
  if (s < 420) return 2.6;
  let t = s - 420;
  if (t < 12 * 20) return t % 20 < 10 ? 5.3 : 0.4;
  t -= 12 * 20;
  if (t < 180) return 0.4;
  t -= 180;
  if (t < 14 * 40) return t % 40 < 20 ? 5 : 0.4;
  return 2.6;
};
const BLOCKS_S = 420 + 12 * 20 + 180 + 14 * 40 + 300;

describe('départ des efforts avec la vitesse des positions, à pied (lot 327)', () => {
  const sports = ['run-intervals', 'bike-intervals'] as const;

  /** Séance de `reps` × `workS` / `restS` entre 5 et 2 m/s, vitesse en exponentielle (moitié du chemin en 1 s), par toute la chaîne de l'analyse. */
  const found = (sport: (typeof sports)[number], hz: number, workS: number, restS: number, launchRiseFraction?: null) => {
    const reps = 10;
    let meters = 0;
    let speedMs = 2.5;
    const raw = sampled(600 + reps * (workS + restS) + 200, hz, (t) => {
      const inSet = t >= 600 && t < 600 + reps * (workS + restS);
      speedMs += ((inSet && (t - 600) % (workS + restS) < workS ? 5 : 2) - speedMs) * (1 - 0.5 ** (1 / hz));
      meters += speedMs / hz;
      return { eastM: meters, speedMs };
    });
    const profile = SPORT_PROFILES[sport];
    const track = computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 }));
    const params = profile.intervals!.detection;
    return detectIntervals(track, buildCumulativeTrack(track), allMoving(track), launchRiseFraction === null ? { ...params, launchRiseFraction } : params);
  };

  it.each([1, 5].flatMap((hz) => [[hz, 30, 30], [hz, 60, 60], [hz, 10, 20]]))('à %d Hz, %d s / %d s : partent au signal à 1 s près, durent leur durée à 2 s près', (hz, workS, restS) => {
    const efforts = works(found('run-intervals', hz, workS, restS));
    expect(efforts).toHaveLength(10);
    efforts.forEach((work, i) => {
      expect(Math.abs((work.startMs - T0) / 1000 - 600 - i * (workS + restS))).toBeLessThanOrEqual(1);
      expect(Math.abs((work.endMs - work.startMs) / 1000 - workS)).toBeLessThanOrEqual(2);
    });
  });

  it('effort à deux allures (30 s à 3,9 m/s puis 40 s à 5) : garde son début lent', () => {
    let meters = 0;
    let speedMs = 3;
    const raw = sampled(600 + 8 * 130 + 200, 1, (t) => {
      const k = t >= 600 && t < 600 + 8 * 130 ? (t - 600) % 130 : 130;
      speedMs += ((k < 30 ? 3.9 : k < 70 ? 5 : 3) - speedMs) * 0.5;
      meters += speedMs;
      return { eastM: meters, speedMs };
    });
    const profile = SPORT_PROFILES['run-intervals'];
    const track = computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 }));
    const efforts = works(detectIntervals(track, buildCumulativeTrack(track), allMoving(track), profile.intervals!.detection));
    expect(efforts).toHaveLength(8);
    efforts.forEach((work, i) => {
      expect(Math.abs((work.startMs - T0) / 1000 - 600 - i * 130)).toBeLessThanOrEqual(1);
      expect(Math.abs((work.endMs - work.startMs) / 1000 - 70)).toBeLessThanOrEqual(2);
    });
  });

  it('à vélo, vitesse de l\'appareil : l\'effort part toujours du creux', () => {
    expect(SPORT_PROFILES['bike-intervals'].intervals!.detection.launchRiseFraction).toBeNull();
    expect(found('bike-intervals', 1, 30, 30)).toEqual(found('bike-intervals', 1, 30, 30, null));
  });
});

describe('otsuThreshold', () => {
  it('sépare deux groupes pondérés au milieu de leurs valeurs voisines', () => {
    const result = otsuThreshold([1, 1.2, 5, 5.2, 1.1], [10, 10, 5, 5, 10]);
    expect(result?.threshold).toBeCloseTo(3.1, 9);
    expect(result?.lowMean).toBeCloseTo(1.1, 9);
    expect(result?.highMean).toBeCloseTo(5.1, 9);
    expect(result?.highWeight).toBe(10);
  });

  it('rend `null` sans deux valeurs distinctes', () => {
    expect(otsuThreshold([3, 3, 3], [1, 1, 1])).toBeNull();
  });
});

describe('detectIntervals', () => {
  it("retrouve les huit répétitions d'une séance, échauffement et retour au calme écartés", () => {
    const found = detect(buildTrack(session, SESSION_S));
    expect(found.miss).toBeNull();
    expect(found.series).toHaveLength(1);
    expect(found.series[0].phases.filter((p) => p.kind === 'repos')).toHaveLength(7);
    works(found).forEach((work, i) => {
      // Départ au creux qui précède l'effort, fin au passage sous la détente de sortie.
      expect(work.startMs).toBe(START + (WARMUP_S + i * 120) * 1000);
      expect((work.endMs - work.startMs) / 1000).toBe(60);
    });
    expect(works(found)).toHaveLength(8);
    expect(found.series[0].workout).toEqual({ reps: 8, workS: 60, restS: 60 });
  });

  it('écarte une accélération de 3 s', () => {
    const found = detect(buildTrack(session, SESSION_S));
    expect(works(found)[0].startMs).toBe(START + WARMUP_S * 1000);
  });

  it('donne les mêmes répétitions à 1 Hz et à 5 Hz', () => {
    const a = detect(buildTrack(session, SESSION_S, 1));
    const b = detect(buildTrack(session, SESSION_S, 0.2));
    expect(b.series.map((s) => s.phases)).toEqual(a.series.map((s) => s.phases));
  });

  it('suit une trace clairsemée, un point toutes les 5 s', () => {
    const found = detect(buildTrack(session, SESSION_S, 5));
    expect(works(found)).toHaveLength(8);
    expect(found.series[0].workout).toEqual({ reps: 8, workS: 60, restS: 60 });
  });

  it("fond un creux de 3 s dans l'effort qui l'entoure", () => {
    const withDip = (s: number) => (s >= WARMUP_S + 20 && s < WARMUP_S + 23 ? 1.5 : session(s));
    expect(works(detect(buildTrack(withDip, SESSION_S)))).toHaveLength(8);
  });

  it('range en deux séances un 10/10 et un 20/20 séparés par 3 min de marche, footing écarté', () => {
    const found = detect(buildTrack(blocks, BLOCKS_S));
    expect(found.series.map((s) => s.workout)).toEqual([
      { reps: 12, workS: 10, restS: 10 },
      { reps: 14, workS: 20, restS: 20 },
    ]);
    expect(works(found, 1)[0].startMs).toBe(START + (420 + 12 * 20 + 180) * 1000);
  });

  it("retrouve les deux séances sur une trace d'un point tous les 10 m (Komoot)", () => {
    const sparse = buildSparseTrack(blocks, BLOCKS_S);
    // Bien moins de points en récupération qu'en effort.
    expect(sparse.length).toBeLessThan(BLOCKS_S / 2);
    const found = detect(sparse);
    expect(found.series.map((s) => s.workout)).toEqual([
      { reps: 12, workS: 10, restS: 10 },
      { reps: 14, workS: 20, restS: 20 },
    ]);
  });

  /** 7 min de footing, 6 × 10/10 puis aussitôt 6 × 20/20, sans long repos entre les deux, 5 min de footing. */
  const chained = (s: number): number => {
    if (s < 420) return 2.6;
    let t = s - 420;
    if (t < 6 * 20) return t % 20 < 10 ? 5.3 : 0.4;
    t -= 6 * 20;
    if (t < 6 * 40) return t % 40 < 20 ? 5 : 0.4;
    return 2.6;
  };
  const CHAINED_S = 420 + 6 * 20 + 6 * 40 + 300;

  it('range en deux séances un 10/10 enchaîné sur un 20/20 sans long repos', () => {
    const found = detect(buildTrack(chained, CHAINED_S));
    expect(found.series.map((s) => s.workout)).toEqual([
      { reps: 6, workS: 10, restS: 10 },
      { reps: 6, workS: 20, restS: 20 },
    ]);
  });

  it.each([1, 5])('range en deux séances un 20/20 enchaîné sur un 30/25, à %d Hz (22/12)', (hz) => {
    /** 7 min de footing, 8 × 20/20 puis aussitôt 8 × 30/25, 5 min de footing. */
    const speedAt = (s: number): number => {
      let t = s - 420;
      if (t < 0) return 2.6;
      if (t < 8 * 40) return t % 40 < 20 ? 5 : 1;
      t -= 8 * 40;
      return t < 8 * 55 ? (t % 55 < 30 ? 4.8 : 1) : 2.6;
    };
    const found = detect(buildTrack(speedAt, 420 + 8 * 40 + 8 * 55 + 300, 1 / hz));
    expect(found.series.map((s) => s.workout)).toEqual([
      { reps: 8, workS: 20, restS: 20 },
      { reps: 8, workS: 30, restS: 25 },
    ]);
  });

  it('deux allures d’effort à 1,5 fois l’une de l’autre : le seuil reste sous la plus lente', () => {
    // 6 × 30/30 à 5,6 m/s, puis 6 × 60/30 à 3,7 m/s, repos à 1 m/s.
    const speedAt = (s: number): number => {
      if (s < 6 * 60) return s % 60 < 30 ? 5.6 : 1;
      const t = s - 6 * 60;
      return t < 6 * 90 && t % 90 < 60 ? 3.7 : 1;
    };
    const found = detect(buildTrack(speedAt, 6 * 60 + 6 * 90 + 60));
    expect(found.series.map((s) => s.workout)).toEqual([
      { reps: 6, workS: 30, restS: 30 },
      { reps: 6, workS: 60, restS: 30 },
    ]);
  });

  it("garde en une séance des efforts réguliers, même avec un effort deux fois plus long", () => {
    // La quatrième répétition dure 100 s au lieu de 60, son repos 20 : seule, elle ne coupe pas la séance.
    const longFourth = (s: number) => {
      const t = s - WARMUP_S;
      return t >= 3 * 120 + 60 && t < 3 * 120 + 100 ? 5 : session(s);
    };
    const found = detect(buildTrack(longFourth, SESSION_S));
    expect(found.series).toHaveLength(1);
    expect(works(found)).toHaveLength(8);
    // Des efforts un peu inégaux (de 50 à 70 s) restent aussi ensemble.
    const uneven = (s: number) => {
      const t = s - WARMUP_S;
      if (s < WARMUP_S || t >= 8 * 120 - 60) return session(s);
      return t % 120 < 50 + ((Math.floor(t / 120) * 7) % 21) ? 5 : 1.5;
    };
    expect(detect(buildTrack(uneven, SESSION_S)).series).toHaveLength(1);
  });

  it('ne voit pas de fractionné dans une course régulière, sauf seuil imposé', () => {
    const steady = (s: number) => 3 + 0.2 * Math.sin(s / 7);
    const track = buildTrack(steady, 1800);
    const found = detect(track);
    expect(found.miss).toBe('sans-contraste');
    expect(found.series).toEqual([]);
    expect(found.suggestedThresholdMs).not.toBeNull();
    const imposed = detect(track, 3.15);
    expect(imposed.thresholdMs).toBe(3.15);
    expect(imposed.series.length).toBeGreaterThan(0);
  });

  it('applique un seuil imposé au-dessus de tout effort', () => {
    const found = detect(buildTrack(session, SESSION_S), 6);
    expect(found.miss).toBe('aucun-effort');
    expect(found.suggestedThresholdMs).not.toBeNull();
  });

  it('écarte les arrêts du calcul du seuil', () => {
    // Une longue halte à l'arrêt, hors du masque d'activité, ne déplace pas le seuil.
    const withStop = (s: number) => (s < 600 ? 0 : session(s - 600));
    const track = buildTrack(withStop, SESSION_S + 600);
    const a = detect(track, null, track.map((p) => p.timeMs > START + 600_000));
    const b = detect(buildTrack(session, SESSION_S));
    expect(a.suggestedThresholdMs).toBeCloseTo(b.suggestedThresholdMs!, 6);
    expect(a.series.map((s) => s.workout)).toEqual(b.series.map((s) => s.workout));
  });
});
