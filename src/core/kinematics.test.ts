import { describe, expect, it } from 'vitest';
import {
  computeKinematics, detectDeviceSpeedUnit, detectTrackDeviceSpeedUnit, detourSpikes, findFalseStart, pointTimeMs, resumeKinematics,
  spreadEqualTimes, type KinematicsOptions, type KinematicsRun,
} from './kinematics';
import { sameData } from '../test/sameData';
import { buildCumulativeTrack, segmentDistanceM } from './sessionStats';
import { kinematicsOptionsOf } from './sessionSpeed';
import { SPORT_PROFILES } from './sportProfiles';
import type { RawTrackPoint } from './types';
import { haversineDistance, initialBearing } from './geo';
import { M_PER_DEG_LAT, T0 as T0_MS, mPerDegLon } from '../test/geo.fixture';
import { pointAt, sampled, type Sample } from '../test/sampled.fixture';

/** Construit une trace rectiligne vers l'est, à vitesse et cadence constantes. */
const buildEastwardTrack = (
  count: number,
  metersPerStep: number,
  stepSeconds: number,
  deviceSpeedMs?: number
) => {
  const startTime = Date.parse('2026-01-01T10:00:00Z');
  const lat = 43.6;
  const metersPerDegLon = mPerDegLon(lat);

  const points: RawTrackPoint[] = [];
  for (let i = 0; i < count; i++) {
    points.push({
      lat,
      lon: 3.8 + (i * metersPerStep) / metersPerDegLon,
      time: new Date(startTime + i * stepSeconds * 1000).toISOString(),
      speedMs: deviceSpeedMs,
    });
  }
  return points;
};

describe('haversineDistance', () => {
  it('renvoie zéro pour deux positions identiques', () => {
    expect(haversineDistance(43.6, 3.8, 43.6, 3.8)).toBe(0);
  });

  it('mesure un degré de latitude à environ 111 km', () => {
    const d = haversineDistance(43.0, 3.8, 44.0, 3.8);
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });

  it('est symétrique', () => {
    const ab = haversineDistance(43.6, 3.8, 43.7, 3.9);
    const ba = haversineDistance(43.7, 3.9, 43.6, 3.8);
    expect(ab).toBeCloseTo(ba, 9);
  });
});

describe('initialBearing', () => {
  it('donne 0° vers le nord', () => {
    expect(initialBearing(43.6, 3.8, 43.7, 3.8)).toBeCloseTo(0, 6);
  });

  it('donne 90° vers l\'est', () => {
    expect(initialBearing(43.6, 3.8, 43.6, 3.9)).toBeCloseTo(90, 1);
  });

  it('donne 180° vers le sud', () => {
    expect(initialBearing(43.6, 3.8, 43.5, 3.8)).toBeCloseTo(180, 6);
  });

  it('reste dans l\'intervalle [0, 360[', () => {
    const bearing = initialBearing(43.6, 3.8, 43.6, 3.7);
    expect(bearing).toBeGreaterThanOrEqual(0);
    expect(bearing).toBeLessThan(360);
  });
});

describe('computeKinematics', () => {
  it('renvoie une trace vide en dessous de deux points', () => {
    expect(computeKinematics([])).toEqual([]);
    expect(computeKinematics([{ lat: 43.6, lon: 3.8, time: '2026-01-01T10:00:00Z' }])).toEqual([]);
  });

  it('produit des vitesses en m/s, pas en nœuds', () => {
    // 10 m toutes les secondes, donc 10 m/s, soit environ 19,4 nœuds.
    const track = computeKinematics(buildEastwardTrack(10, 10, 1));
    expect(track[5].speedMs).toBeCloseTo(10, 2);
    expect(track[5].speedSource).toBe('derived');
  });

  it('précalcule l\'horodatage en millisecondes', () => {
    const track = computeKinematics(buildEastwardTrack(3, 10, 1));
    expect(track[1].timeMs - track[0].timeMs).toBe(1000);
  });

  it('prête au premier point la vitesse et le cap du second', () => {
    // Un zéro artificiel au départ passerait pour un démarrage aberrant, et un
    // cap nul pour un virage de 90° sur cette trace qui part vers l'est.
    const track = computeKinematics(buildEastwardTrack(5, 10, 1));
    expect(track[0].speedMs).toBeCloseTo(track[1].speedMs, 9);
    expect(track[0].bearing).toBeCloseTo(track[1].bearing, 9);
    expect(track[0].bearing).toBeCloseTo(90, 1);
  });

  it('oriente une trace vers l\'est à environ 90°', () => {
    const track = computeKinematics(buildEastwardTrack(5, 10, 1));
    expect(track[3].bearing).toBeCloseTo(90, 1);
  });

  it('met une vitesse nulle quand toute la trace partage le même horodatage, faute d\'écart où répartir les points', () => {
    const points: RawTrackPoint[] = [
      { lat: 43.6, lon: 3.8, time: '2026-01-01T10:00:00Z' },
      { lat: 43.6, lon: 3.9, time: '2026-01-01T10:00:00Z' },
    ];
    expect(computeKinematics(points)[1].speedMs).toBe(0);
  });

  it('conserve altitude, fréquence cardiaque et cadence du point brut', () => {
    const points: RawTrackPoint[] = [
      { lat: 43.6, lon: 3.8, time: '2026-01-01T10:00:00Z', ele: 12, hr: 140, cadence: 85 },
      { lat: 43.6, lon: 3.81, time: '2026-01-01T10:00:01Z', ele: 15, hr: 142, cadence: 86 },
    ];
    const track = computeKinematics(points);
    expect(track[1].ele).toBe(15);
    expect(track[1].hr).toBe(142);
    expect(track[1].cadence).toBe(86);
  });

  it('préfère la vitesse de l\'appareil quand elle existe', () => {
    // Positions à 10 m/s, mais l'appareil annonce 7 m/s : c'est lui qui gagne.
    const track = computeKinematics(buildEastwardTrack(10, 10, 1, 7));
    expect(track[5].speedMs).toBeCloseTo(7, 6);
    expect(track[5].speedSource).toBe('doppler');
  });

  it('peut forcer la dérivation depuis les positions', () => {
    const track = computeKinematics(buildEastwardTrack(10, 10, 1, 7), { forceDerivedSpeed: true });
    expect(track[5].speedMs).toBeCloseTo(10, 2);
    expect(track[5].speedSource).toBe('derived');
  });

  it('écrête un saut de position aberrant', () => {
    // Trace régulière à 5 m/s, sauf un point téléporté 500 m plus loin.
    const points = buildEastwardTrack(20, 5, 1);
    const lat = 43.6;
    const metersPerDegLon = mPerDegLon(lat);
    points[10] = { ...points[10], lon: points[10].lon + 500 / metersPerDegLon };

    const track = computeKinematics(points);
    // Sans écrêtage, le point 10 afficherait plus de 500 m/s.
    expect(track[10].speedMs).toBeLessThan(20);
    expect(Math.max(...track.map((p) => p.smoothedSpeedMs))).toBeLessThan(20);
  });

  it('reconnaît une vitesse appareil écrite en km/h et la convertit', () => {
    // Positions à 3 m/s, appareil qui annonce 10,8, soit 3 m/s exprimés en km/h.
    const points = buildEastwardTrack(40, 3, 1, 10.8);
    expect(detectTrackDeviceSpeedUnit(points)).toBe('kmh');

    const track = computeKinematics(points);
    expect(track[20].speedMs).toBeCloseTo(3, 2);
    expect(track[20].speedSource).toBe('doppler');
  });

  it('reconnaît une vitesse appareil en m/s et la garde telle quelle', () => {
    const points = buildEastwardTrack(40, 3, 1, 3.2);
    expect(detectTrackDeviceSpeedUnit(points)).toBe('ms');
    expect(computeKinematics(points)[20].speedMs).toBeCloseTo(3.2, 6);
  });

  it('reconnaît des nœuds', () => {
    // 5 m/s valent 9,72 nœuds.
    const points = buildEastwardTrack(40, 5, 1, 9.72);
    expect(detectTrackDeviceSpeedUnit(points)).toBe('kn');
    expect(computeKinematics(points)[20].speedMs).toBeCloseTo(5, 1);
  });

  it('suppose des m/s faute d\'échantillons comparables', () => {
    expect(detectDeviceSpeedUnit([2, 2, 2], [0, 0, 0])).toBe('ms');
    expect(detectTrackDeviceSpeedUnit(buildEastwardTrack(5, 3, 1))).toBeNull();
  });

  it('donne le même lissage à 1 Hz et à 5 Hz sur la même durée', () => {
    // Même trajet, même vitesse, deux fréquences d'échantillonnage.
    const at1Hz = computeKinematics(buildEastwardTrack(30, 10, 1));
    const at5Hz = computeKinematics(buildEastwardTrack(150, 2, 0.2));

    // Milieu de trace, loin des bords : les deux doivent lire 10 m/s.
    expect(at1Hz[15].smoothedSpeedMs).toBeCloseTo(10, 1);
    expect(at5Hz[75].smoothedSpeedMs).toBeCloseTo(10, 1);
  });
});

describe('resumeKinematics', () => {
  const lat = 43.6;
  const metersPerDegLon = mPerDegLon(lat);
  const startTime = Date.parse('2026-01-01T10:00:00Z');

  /**
   * Trace de `seconds` s à `hz`, vitesse qui ondule, avec ce qui met chaque étape à l'épreuve : des positions qui
   * sautent (toutes les 97 s), des dates tronquées à la seconde (de 200 à 230 s), une pause et un trou de 20 s
   * (à 300 s), la vitesse Doppler sur un point sur deux si `doppler`, un point immobile répété (à 400 s).
   */
  const build = (seconds: number, hz: number, doppler: boolean): RawTrackPoint[] => {
    const points: RawTrackPoint[] = [];
    let meters = 0;
    for (let k = 0; k <= seconds * hz; k++) {
      const t = k / hz;
      const speed = 3 + 2 * Math.sin(t / 25);
      if (k > 0 && !(t >= 400 && t < 405)) meters += speed / hz;
      let lon = 3.8 + meters / metersPerDegLon;
      if (k % Math.round(97 * hz) === 0 && k > 0) lon += 40 / metersPerDegLon;
      const timeMs = startTime + (t >= 300 ? (t + 20) * 1000 : t * 1000);
      const time = new Date(t >= 200 && t < 230 ? Math.floor(timeMs / 1000) * 1000 : timeMs).toISOString();
      points.push({
        lat, lon, time,
        ...(doppler && k % 2 === 0 ? { speedMs: speed } : {}),
        ...(Math.abs(t - 300) < 1e-9 ? { segmentStart: true as const } : {}),
      });
    }
    return points;
  };
  const options = { medianWindowSeconds: 3, maxDetourRatio: 3, maxSpeedMs: 20, maxGapS: 10 };
  /** Instants de `build` (en secondes de trace) où une étape change de cas : sauts, dates tronquées, pause et trou, arrêt. */
  const EVENTS_S = [97, 194, 291, 388, 200, 230, 300, 400, 405];

  for (const hz of [1, 5]) {
    for (const doppler of [false, true]) {
      it(`donne la trace de computeKinematics à chaque point ajouté, à ${hz} Hz, ${doppler ? 'avec' : 'sans'} Doppler`, () => {
        const points = build(480, hz, doppler);
        let run: KinematicsRun | null = null;
        let resumed = 0;
        // La reprise suit chaque point ajouté ; le calcul entier, plus cher, la contrôle au début, à 2 s de chaque
        // événement de la trace, sur un point sur 37 ailleurs et au dernier.
        for (let n = 2; n <= points.length; n++) {
          const prefix = points.slice(0, n);
          // La reprise prolonge sur place les tableaux de `run` : ce qu'on en compare est lu avant.
          const firstBefore = run ? run.track[0] : null;
          const next = resumeKinematics(prefix, options, run);
          expect(next).not.toBeNull();
          if (next!.track[0] === firstBefore && n > 60 * hz) resumed++;
          run = next;
          const lastS = (n - 1) / hz;
          const checked = n <= 40 || n % 37 === 0 || n === points.length || EVENTS_S.some((e) => Math.abs(lastS - e) <= 2 + 1e-9);
          if (!checked) continue;
          const whole = computeKinematics(prefix, options);
          if (!sameData(run!.track, whole)) expect(run!.track).toEqual(whole);
        }
        // La reprise a bien servi : passé le début, les premiers points sont repris tels quels.
        expect(resumed).toBeGreaterThan(50);
      });
    }
  }

  for (const hz of [1, 5]) {
    it(`garde à la reprise suivante les \`frozenUpTo\` premiers points, mêmes objets, à ${hz} Hz`, () => {
      const points = build(480, hz, true);
      let run: KinematicsRun | null = null;
      let near = 0;
      for (let n = 2; n <= points.length; n++) {
        // La reprise prolonge sur place les tableaux de `run` : les points figés sont relevés avant.
        const frozen = run ? run.track.slice(0, run.frozenUpTo) : [];
        const trackBefore = run ? run.track : null;
        const firstBefore = run ? run.track[0] : null;
        const next: KinematicsRun = resumeKinematics(points.slice(0, n), options, run)!;
        if (run && next.track[0] === firstBefore) {
          // Reprise : la trace du calcul précédent est prolongée, pas recopiée.
          if (next.track !== trackBefore) expect.fail(`trace recopiée (n = ${n})`);
          for (let k = 0; k < frozen.length; k++) if (next.track[k] !== frozen[k]) expect.fail(`point ${k} recréé (n = ${n})`);
          if (n > 60 * hz && run.frozenUpTo >= n - 1 - 10 * hz) near++;
        }
        run = next;
      }
      // Le figé suit la fin de la trace à quelques secondes près, hors dates égales.
      expect(near).toBeGreaterThan(points.length / 2);
    });
  }

  /**
   * Reprend `points` point par point et compare chaque trace rendue au calcul entier, une fois sur des tableaux
   * neufs, une fois sur un même tableau allongé sur place (comme le direct). `every` : un point ajouté sur combien est
   * comparé, le calcul entier étant le plus cher.
   */
  const resumesLikeWhole = (points: RawTrackPoint[], opts: KinematicsOptions, every = 1) => {
    let run: KinematicsRun | null = null;
    let grown: KinematicsRun | null = null;
    const growing: RawTrackPoint[] = [points[0]];
    for (let n = 2; n <= points.length; n++) {
      const prefix = points.slice(0, n);
      growing.push(points[n - 1]);
      run = resumeKinematics(prefix, opts, run)!;
      grown = resumeKinematics(growing, opts, grown)!;
      if (n % every !== 0 && n !== points.length) continue;
      const whole = computeKinematics(prefix, opts);
      if (!sameData(run.track, whole)) expect({ n, track: run.track }).toEqual({ n, track: whole });
      if (!sameData(grown.track, whole)) expect({ n, grown: grown.track }).toEqual({ n, grown: whole });
    }
  };

  for (const hz of [1, 5]) {
    it(`départ immobile à positions identiques, vitesse Doppler non nulle, à ${hz} Hz`, () => {
      // 90 s sans bouger (positions identiques, aucun cap), puis un bord vers le nord-est qui tourne doucement :
      // le premier cap connu ne l'est qu'au départ, et vaut pour tous les pas immobiles d'avant.
      const points: RawTrackPoint[] = [];
      let north = 0;
      let east = 0;
      for (let k = 0; k <= 240 * hz; k++) {
        const t = k / hz;
        const speed = t < 90 ? 0 : 4;
        const heading = ((45 + (t > 90 ? (t - 90) / 2 : 0)) * Math.PI) / 180;
        north += (speed / hz) * Math.cos(heading);
        east += (speed / hz) * Math.sin(heading);
        points.push({
          lat: lat + north / M_PER_DEG_LAT, lon: 3.8 + east / metersPerDegLon,
          time: new Date(startTime + t * 1000).toISOString(), speedMs: t < 90 ? 1.5 : speed,
        });
      }
      resumesLikeWhole(points, options);
    });

    it(`cadence de 1 à 15 s, pas plus longs que le trou permis à la suite, à ${hz} Hz`, () => {
      // Après 60 s régulières, des pas de 1 à 15 s, puis une longue suite de trous (pas au-delà de `maxGapS`), un
      // cap qui tourne et un virage entier dans un seul pas, puis la cadence régulière revient.
      const steps = [12, 13, 1, 15, 11, 2, 14, 14, 12, 1, 1, 15, 3, 11, 12, 13, 1];
      const gaps = [11, 12, 13, 14, 15];
      const points: RawTrackPoint[] = [];
      let t = 0;
      let north = 0;
      let east = 0;
      let k = 0;
      while (t <= 800) {
        const heading = ((k % 40 < 20 ? 60 : 300) * Math.PI) / 180;
        points.push({ lat: lat + north / M_PER_DEG_LAT, lon: 3.8 + east / metersPerDegLon, time: new Date(startTime + t * 1000).toISOString() });
        const dt = t < 60 || t > 700 ? 1 / hz : t < 300 ? steps[k % steps.length] : gaps[k % gaps.length];
        north += 5 * dt * Math.cos(heading);
        east += 5 * dt * Math.sin(heading);
        t += dt;
        k++;
      }
      resumesLikeWhole(points, options);
    });

    it(`faux départ du GPS écarté, montre puis téléphone, à ${hz} Hz (lot 298)`, () => {
      const falseStart = SPORT_PROFILES.surf.falseStart;
      resumesLikeWhole(sampled(90, hz, watchFalseStart), { ...options, falseStart });
      resumesLikeWhole(sampled(90, hz, zigzagFalseStart), { ...options, falseStart });
    });

    it(`vitesse perdue reprise des positions, à ${hz} Hz : chaque reprise tombe avant, dans ou après une suite`, () => {
      resumesLikeWhole(lostSpeedOuting(hz), { ...options, ...kinematicsOptionsOf(SPORT_PROFILES.surf, { scaleToSession: false, referenceMs: 0 }) });
    });

    it(`vitesse trop basse relevée, à ${hz} Hz : chaque reprise tombe avant, dans ou après un passage, un 0, un saut, une pause`, () => {
      const points = lowSpeedOuting(hz);
      const optionsAt = (scaleToSession: boolean) => kinematicsOptionsOf(SPORT_PROFILES.wingfoil, { scaleToSession, referenceMs: 7 });
      // La règle sert bien ici : la trace n'est pas celle d'une vitesse crue.
      expect(sameData(computeKinematics(points, optionsAt(true)), computeKinematics(points, { ...optionsAt(true), lowSpeed: undefined }))).toBe(false);
      // Aux filtres du support puis de la session ; à 5 Hz ceux de la session seuls, un point ajouté sur trois comparé.
      if (hz === 1) resumesLikeWhole(points, optionsAt(false));
      resumesLikeWhole(points, optionsAt(true), hz === 1 ? 1 : 3);
    });

    it(`saut de position suivi d'un recalage, à ${hz} Hz : chaque reprise tombe avant, dans ou après lui`, () => {
      for (const at of [spikeThenShift, spikeThenStop]) {
        for (const doppler of [false, true]) {
          // Plusieurs sauts, dont un juste après une pause et un juste après un autre : la vitesse d'avant de l'un est
          // celle que l'autre a réparée. Vitesse de l'appareil sur un point sur trois avec `doppler`.
          const points = [...sampled(70, hz, at(20, 3, 30)), ...sampled(70, hz, at(1, 3, 30)).map((p, k) => ({ ...p, ...(k === 0 ? { segmentStart: true as const } : {}) }))]
            .map((p, k) => ({ ...p, time: new Date(startTime + (k * 1000) / hz + (k > 70 * hz ? 60_000 : 0)).toISOString(), ...(doppler && k % 3 === 0 ? { speedMs: 3 } : {}) }));
          for (const k of [40 * hz, 40 * hz + 2]) points[k] = { ...points[k], lat: points[k].lat + 200 / M_PER_DEG_LAT };
          resumesLikeWhole(points, { ...options, maxSpeedMs: 25, maxAcceleration: 10 });
        }
      }
    });
  }

  it('refait tout si les points, les réglages ou la vitesse appareil changent', () => {
    const points = build(120, 1, false);
    const run = resumeKinematics(points.slice(0, 100), options, null)!;
    const other = points.slice(0, 110).map((p) => ({ ...p }));
    expect(resumeKinematics(other, options, run)!.track).toEqual(computeKinematics(other, options));
    expect(resumeKinematics(points, { ...options, medianWindowSeconds: 5 }, run)!.track).toEqual(computeKinematics(points, { ...options, medianWindowSeconds: 5 }));
    const withDoppler = [...points.slice(0, 110), { ...points[110], speedMs: 4 }];
    expect(resumeKinematics(withDoppler, options, run)!.track).toEqual(computeKinematics(withDoppler, options));
    expect(resumeKinematics([points[0]], options, run)).toBeNull();
    const withFalseStart = { ...options, falseStart: SPORT_PROFILES.surf.falseStart };
    expect(resumeKinematics(points, withFalseStart, run)!.track).toEqual(computeKinematics(points, withFalseStart));
  });
});

describe('detourSpikes', () => {
  const lat = 43.6;
  const metersPerDegLon = mPerDegLon(lat);
  const metersPerDegLat = M_PER_DEG_LAT;
  const startTime = Date.parse('2026-01-01T10:00:00Z');

  /** Trace plane à partir de positions en mètres (est, nord) et d'instants en secondes. */
  const buildTrack = (steps: { x: number; y: number; t: number }[]): RawTrackPoint[] =>
    steps.map(({ x, y, t }) => ({
      lat: lat + y / metersPerDegLat,
      lon: 3.8 + x / metersPerDegLon,
      time: new Date(startTime + t * 1000).toISOString(),
    }));

  /**
   * Ligne droite à 6 m/s jusqu'à 20 s, puis arrêt (une chute), un point
   * toutes les `stepS` secondes ; à 22 s, un point déplacé de 50 m sur le côté,
   * suivi d'un trou jusqu'à 29 s : le cas de la session Komoot à 41 nd, que la
   * fenêtre de 3 s de `clampByAccelerationFrom` laissait passer.
   */
  const spikeThenGap = (stepS = 2) => {
    const steps: { x: number; y: number; t: number }[] = [];
    for (let k = 0; k * stepS <= 20 + 1e-9; k++) steps.push({ x: 6 * k * stepS, y: 0, t: k * stepS });
    steps.push({ x: 120, y: 50, t: 22 });
    for (let k = 0; 29 + k * stepS <= 49 + 1e-9; k++) steps.push({ x: 121, y: 0, t: 29 + k * stepS });
    return buildTrack(steps);
  };

  it('écarte un point déplacé suivi d\'un trou', () => {
    const points = spikeThenGap();
    const times = points.map((p) => pointTimeMs(p.time));
    expect(detourSpikes(points, times)).toEqual([11]);
  });

  it('ramène la vitesse max à l\'allure de la trace', () => {
    const track = computeKinematics(spikeThenGap());
    const max = Math.max(...track.map((p) => p.speedMs));
    expect(max).toBeLessThan(6.5);
    // Sans le filtre, le point déplacé donne 25 m/s.
    const unfiltered = computeKinematics(spikeThenGap(), { maxDetourRatio: Infinity });
    expect(Math.max(...unfiltered.map((p) => p.speedMs))).toBeGreaterThan(20);
  });

  it('garde un demi-tour serré parcouru à vitesse constante', () => {
    // Empannage de 8 m de rayon à 8 m/s, un point toutes les 2 s, quel que
    // soit l'instant du premier point par rapport au virage.
    const radius = 8;
    const arc = Math.PI * radius;
    const along = (s: number) => {
      if (s <= 80) return { x: s, y: 0 };
      if (s <= 80 + arc) {
        const angle = (s - 80) / radius - Math.PI / 2;
        return { x: 80 + radius * Math.cos(angle), y: radius + radius * Math.sin(angle) };
      }
      return { x: 80 - (s - 80 - arc), y: 2 * radius };
    };
    for (const offset of [0, 0.5, 1, 1.5]) {
      const steps: { x: number; y: number; t: number }[] = [];
      for (let t = offset; t <= 30; t += 2) steps.push({ ...along(8 * t), t });
      const points = buildTrack(steps);
      const times = points.map((p) => pointTimeMs(p.time));
      expect(detourSpikes(points, times, 3, 2)).toEqual([]);
    }
  });

  it('n\'écarte rien à l\'arrêt, malgré le bruit de position', () => {
    const offsets = [0, 0.4, -0.3, 0.2, 0.5, -0.4, 0.1, -0.2, 0.3, 0];
    const points = buildTrack(offsets.map((o, k) => ({ x: o, y: -o, t: k })));
    const times = points.map((p) => pointTimeMs(p.time));
    expect(detourSpikes(points, times, 3, 2)).toEqual([]);
  });

  it('donne la même vitesse max à 1 Hz et à 5 Hz', () => {
    const max = (stepS: number) => Math.max(...computeKinematics(spikeThenGap(stepS)).map((p) => p.speedMs));
    expect(max(1)).toBeLessThan(6.5);
    expect(max(0.2)).toBeLessThan(6.5);
  });

  it('ne change pas une trace qui a la vitesse de l\'appareil', () => {
    const points = spikeThenGap().map((p) => ({ ...p, speedMs: 6 }));
    const track = computeKinematics(points);
    const unfiltered = computeKinematics(points, { maxDetourRatio: Infinity });
    expect(track.map((p) => [p.speedMs, p.bearing])).toEqual(unfiltered.map((p) => [p.speedMs, p.bearing]));
  });
});

/** Saut de position à `atS`, 200 m en arrière, puis recalage du GPS de `shiftM` mètres en avant, à `speedMs` tout du long. */
const spikeThenShift = (atS: number, speedMs: number, shiftM: number) => (t: number): Sample =>
  ({ eastM: speedMs * t + (Math.abs(t - atS) < 1e-9 ? -200 : t > atS ? shiftM : 0) });

/** Le même saut, puis un arrêt de 30 s à la position recalée ; à la reprise, le recalage disparaît. */
const spikeThenStop = (atS: number, speedMs: number, shiftM: number) => (t: number): Sample => {
  if (Math.abs(t - atS) < 1e-9) return { eastM: speedMs * atS - 200 };
  if (t < atS) return { eastM: speedMs * t };
  return { eastM: speedMs * atS + (t < atS + 30 ? shiftM : speedMs * (t - atS - 30)) };
};

describe('computeKinematics, saut de position suivi d\'un recalage du GPS', () => {
  const cycling = kinematicsOptionsOf(SPORT_PROFILES.cycling, { scaleToSession: false, referenceMs: 0 });
  const measured = (points: RawTrackPoint[], options: KinematicsOptions = cycling) => {
    const track = computeKinematics(points, options);
    return {
      max: Math.max(...track.map((p) => p.speedMs)),
      distanceM: buildCumulativeTrack(track).cumDist.at(-1)!,
    };
  };
  const SECONDS = 1200;

  for (const hz of [1, 5]) {
    it(`garde la vitesse d'avant sur le saut, à vélo, à ${hz} Hz`, () => {
      const { max, distanceM } = measured(sampled(SECONDS, hz, spikeThenShift(600, 3, 30)));
      expect(max).toBeCloseTo(3, 1);
      expect(Math.abs(distanceM - 3 * SECONDS)).toBeLessThan(5);
    });

    it(`même chose à 8 m/s, recalé de 25 m, et sur un arrêt recalé, à ${hz} Hz`, () => {
      expect(measured(sampled(SECONDS, hz, spikeThenShift(600, 8, 25))).max).toBeCloseTo(8, 1);
      expect(measured(sampled(SECONDS, hz, spikeThenStop(600, 3, 30))).max).toBeCloseTo(3, 1);
    });

    it(`un saut seul et un recalage seul restent écartés comme avant, à ${hz} Hz`, () => {
      expect(measured(sampled(SECONDS, hz, spikeThenShift(600, 3, 0))).max).toBeCloseTo(3, 1);
      expect(measured(sampled(SECONDS, hz, (t) => ({ eastM: 3 * t + (t >= 600 ? 30 : 0) }))).max).toBeCloseTo(3, 1);
    });

    it(`un saut au tout début, sans vitesse d'avant à laquelle se comparer, garde l'allure, à ${hz} Hz`, () => {
      // Départ lancé à 12 m/s : comparer à la vitesse nulle du premier point mettrait le départ à l'arrêt.
      const track = computeKinematics(sampled(60, hz, spikeThenShift(1 / hz, 12, 0)), cycling);
      for (const p of track) expect(p.speedMs).toBeCloseTo(12, 1);
    });

    it(`un saut juste après une reprise de pause garde l'allure, à ${hz} Hz`, () => {
      const points = sampled(60, hz, spikeThenShift(30 + 1 / hz, 12, 0)).map((p, k) => (k === 30 * hz ? { ...p, segmentStart: true as const } : p));
      for (const p of computeKinematics(points, cycling)) expect(p.speedMs).toBeCloseTo(12, 1);
    });
  }

  it('le point garde sa place et le cap du chemin direct', () => {
    const points = sampled(60, 1, spikeThenShift(30, 3, 30));
    const track = computeKinematics(points, cycling);
    expect([track[30].lat, track[30].lon]).toEqual([points[30].lat, points[30].lon]);
    expect([track[30].bearing, track[31].bearing].every((b) => Math.abs(b - 90) < 0.1)).toBe(true);
  });
});

describe('spreadEqualTimes et points d\'une même seconde (A-B5)', () => {
  it('répartit des points à 5 Hz datés à la seconde : distance et vitesse justes', () => {
    // 600 s à 5 m/s, 5 Hz, heures tronquées à la seconde, sans vitesse de l'appareil.
    const raw: RawTrackPoint[] = [];
    for (let k = 0; k <= 3000; k++) raw.push(pointAt(k, Math.floor(k / 5)));
    const track = computeKinematics(raw);
    let distanceM = 0;
    for (let i = 1; i < track.length; i++) distanceM += segmentDistanceM(track, i);
    expect(Math.abs(distanceM - 3000) / 3000).toBeLessThan(0.01);
    const smoothed = track.map((p) => p.smoothedSpeedMs).sort((a, b) => a - b);
    expect(smoothed[Math.floor(smoothed.length / 2)]).toBeCloseTo(5, 1);
  });

  it('laisse un vrai doublon (même date, même position) à sa date, son pas nul', () => {
    const raw = [0, 1, 2, 3].map((s) => pointAt(10 * s, s));
    raw.splice(2, 0, { ...raw[2] });
    const spread = spreadEqualTimes(raw, raw.map((p) => pointTimeMs(p.time)));
    expect(spread[3]).toBe(spread[2]);
    const track = computeKinematics(raw);
    expect(segmentDistanceM(track, 3)).toBe(0);
    expect(track[4].timeMs - track[3].timeMs).toBe(1000);
  });

  it('étale la dernière suite de la trace sur l\'écart qui la précède', () => {
    const raw = [pointAt(0, 0), pointAt(10, 2), pointAt(15, 2)];
    expect(spreadEqualTimes(raw, raw.map((p) => pointTimeMs(p.time)))).toEqual([T0_MS, T0_MS + 2000, T0_MS + 3000]);
  });
});

describe('computeKinematics, positions répétées et reprises', () => {
  it('garde le cap du pas précédent sur une position répétée (A-B6)', () => {
    // Trace vers l'est ; le point de la 5e seconde est répété à la 6e (arrêt sur place).
    const raw = [0, 10, 20, 30, 40, 40, 50, 60].map((m, s) => pointAt(m, s));
    for (const p of computeKinematics(raw)) expect(p.bearing).toBeCloseTo(90, 1);
    // Positions répétées dès le départ : le cap du premier pas qui avance.
    const still = [0, 0, 0, 10, 20].map((m, s) => pointAt(m, s));
    for (const p of computeKinematics(still)) expect(p.bearing).toBeCloseTo(90, 1);
  });

  it('ne prend pas un pic juste avant une reprise pour un saut de position (A-B8)', () => {
    // Vers l'est à 3 m/s ; le point de la 10e seconde saute de 200 m au nord, puis pause de 10 min.
    const raw: RawTrackPoint[] = [];
    for (let s = 0; s < 10; s++) raw.push(pointAt(3 * s, s));
    raw.push(pointAt(30, 10, 200));
    raw.push({ ...pointAt(33, 610), segmentStart: true });
    for (let s = 611; s < 620; s++) raw.push(pointAt(33 + 3 * (s - 610), s));
    const times = raw.map((p) => pointTimeMs(p.time));
    // Sans le drapeau de reprise, le point qui précède la pause passerait pour un saut.
    expect(detourSpikes(raw.map((p) => ({ lat: p.lat, lon: p.lon })), times)).toContain(10);
    expect(detourSpikes(raw, times)).not.toContain(10);
    const track = computeKinematics(raw);
    const resume = 11;
    expect(track[resume].segmentStart).toBe(true);
    // La reprise garde la vitesse et le cap du pas suivant, pas la corde de part et d'autre de la pause.
    expect(track[resume].speedMs).toBeCloseTo(3, 1);
    expect(track[resume].bearing).toBeCloseTo(90, 1);
  });

  it('donne au dernier point en reprise la vitesse et le cap du pas précédent (A-B9)', () => {
    const raw: RawTrackPoint[] = [];
    for (let s = 0; s < 20; s++) raw.push(pointAt(3 * s, s));
    raw.push({ ...pointAt(57, 620, 100), segmentStart: true });
    const track = computeKinematics(raw);
    const last = track[track.length - 1];
    expect(last.speedMs).toBeCloseTo(3, 1);
    expect(last.bearing).toBeCloseTo(90, 1);
  });

  it('ne compte aucune distance sur le pas de reprise, même avec la vitesse de l\'appareil', () => {
    const raw: RawTrackPoint[] = [];
    for (let s = 0; s < 20; s++) raw.push({ ...pointAt(3 * s, s), speedMs: 3 });
    raw.push({ ...pointAt(200, 620), speedMs: 3, segmentStart: true });
    for (let s = 621; s < 640; s++) raw.push({ ...pointAt(200 + 3 * (s - 620), s), speedMs: 3 });
    const track = computeKinematics(raw, { maxGapS: 10 });
    expect(segmentDistanceM(track, 20)).toBe(0);
    // Une reprise n'est pas un trou : la pause a déjà sa règle.
    expect(track[20].gapDistanceM).toBeUndefined();
  });
});

describe('computeKinematics, cap du point qui suit un trou de la trace (lot 149, C1-1)', () => {
  /** Vers l'est à 3 m/s pendant 20 s, silence de `silenceS`, puis vers le nord à 3 m/s depuis le point atteint. */
  const turnThroughSilence = (silenceS: number): RawTrackPoint[] => {
    const raw: RawTrackPoint[] = [];
    for (let s = 0; s <= 20; s++) raw.push(pointAt(3 * s, s));
    for (let s = 1; s <= 20; s++) raw.push(pointAt(60, 20 + silenceS + s, 3 * s));
    return raw;
  };

  it('un trou (pas plus long que maxGapS) : le point de reprise prend le cap du pas suivant, pas celui de la corde', () => {
    const track = computeKinematics(turnThroughSilence(30), { maxGapS: 10 });
    const resume = 21;
    expect(track[resume].gapDistanceM).toBeDefined();
    // La corde du silence pointe à 45° (60 m à l'est, 3 m au nord, puis le nord) ; le cap de bord est le nord.
    expect(track[resume].bearing).toBeCloseTo(track[resume + 1].bearing, 6);
    expect(track[resume].bearing).toBeCloseTo(0, 0);
    expect(track[resume - 1].bearing).toBeCloseTo(90, 0);
  });

  it('un pas ordinaire (au plus maxGapS) garde le cap de sa corde', () => {
    const track = computeKinematics(turnThroughSilence(8), { maxGapS: 10 });
    const resume = 21;
    expect(track[resume].gapDistanceM).toBeUndefined();
    expect(track[resume].bearing).toBeCloseTo(initialBearing(track[resume - 1].lat, track[resume - 1].lon, track[resume].lat, track[resume].lon), 6);
  });

  it('un dernier point après un trou garde la corde, faute de pas suivant', () => {
    const raw: RawTrackPoint[] = [];
    for (let s = 0; s <= 20; s++) raw.push(pointAt(3 * s, s));
    raw.push(pointAt(60, 50, 30));
    const track = computeKinematics(raw, { maxGapS: 10 });
    const last = track.length - 1;
    expect(track[last].gapDistanceM).toBeDefined();
    expect(track[last].bearing).toBeCloseTo(0, 0);
  });
});

/**
 * Montre qui s'amorce mal (sortie de paddle foil du 07/12, 14 h 23) : 5,9 m/s annoncés au premier point, puis
 * 5,3, 4,6, 4,3 et l'arrêt, alors que la position ne bouge que de 4 m ; immobile jusqu'à 60 s, puis rame à 1,3 m/s.
 */
const watchFalseStart = (t: number): Sample =>
  t < 4 ? { eastM: 7 - t, speedMs: 5.9 - 0.4 * t } : t < 60 ? { eastM: 3, speedMs: 0 } : { eastM: 3 + 1.3 * (t - 60), speedMs: 1.3 };

/**
 * Faux départ long (même jour, 15 h 31) : 15 s de 3,6 à 2,4 m/s annoncés pendant que la position revient de 13 m
 * en louvoyant ; immobile jusqu'à 60 s, puis rame à 1,2 m/s.
 */
const longFalseStart = (t: number): Sample =>
  t < 15
    ? { eastM: 13 * (1 - t / 15), northM: 3 * Math.sin(t), speedMs: 3.6 - 0.08 * t }
    : t < 60 ? { eastM: 0, speedMs: 0 } : { eastM: 1.2 * (t - 60), speedMs: 1.2 };

/** Téléphone sans vitesse de l'appareil : la position oscille en se calant pendant 6 s, puis immobile, puis rame à 1,2 m/s. */
const zigzagFalseStart = (t: number): Sample =>
  t < 6 ? { eastM: 10 * Math.cos((Math.PI * t) / 2) * (1 - t / 6) } : t < 60 ? { eastM: 0 } : { eastM: 1.2 * (t - 60) };

/**
 * Sortie de 6 min dont le téléphone perd la vitesse (0 pile) par passages de 2 à 100 s, positions qui avancent à une
 * allure changeante ; un arrêt vrai, un silence de 14 s dans un passage perdu, une pause, un saut de position isolé.
 */
const lostSpeedOuting = (hz: number): RawTrackPoint[] => {
  const lost: [number, number][] = [[20, 22], [30, 40], [50, 80], [90, 125], [130, 150], [185, 200], [205, 226], [230, 330], [345, 360]];
  let eastM = 0;
  const raw = sampled(360, hz, (t) => {
    const speedMs = t >= 160 && t < 170 ? 0 : 2 + Math.sin(t / 7);
    eastM += speedMs / hz;
    return { eastM: eastM + (Math.round(t * hz) === 75 * hz ? 60 : 0), speedMs: lost.some(([from, to]) => t >= from && t < to) ? 0 : speedMs };
  });
  const seconds = (p: RawTrackPoint) => (pointTimeMs(p.time) - T0_MS) / 1000;
  const kept = raw.filter((p) => seconds(p) < 138 || seconds(p) > 152);
  const resume = kept.findIndex((p) => seconds(p) >= 215);
  return kept.map((p, k) => (k === resume ? { ...p, segmentStart: true } : p));
};

/**
 * Sortie en wing de 330 s dont la vitesse écrite tombe à moins de la moitié par passages, et ce qui met la reprise à
 * l'épreuve : une suite de 0 repris et une trop longue dans un passage, un point qui saute, un recalage, un pas de 3 s
 * et un de 6 s, une pause en plein passage.
 */
const lowSpeedOuting = (hz: number): RawTrackPoint[] => {
  const low: [number, number][] = [[20, 60], [75, 120], [130, 215], [222, 300]];
  const zero: [number, number][] = [[35, 45], [140, 175]];
  const within = (ranges: [number, number][], t: number): boolean => ranges.some(([from, to]) => t >= from && t < to);
  let eastM = 0;
  const raw = sampled(330, hz, (t) => {
    const speedMs = 7 + 2 * Math.sin(t / 9);
    eastM += speedMs / hz;
    const offM = (t === 100 ? 60 : 0) + (t >= 110 ? 12 : 0);
    return { eastM: eastM + offM, speedMs: within(zero, t) ? 0 : within(low, t) ? speedMs * 0.4 : speedMs };
  });
  const seconds = (p: RawTrackPoint) => (pointTimeMs(p.time) - T0_MS) / 1000;
  const cut = (s: number): boolean => (s > 240 && s < 243) || (s > 255 && s < 261);
  const kept = raw.filter((p) => !cut(seconds(p)));
  const resume = kept.findIndex((p) => seconds(p) >= 200);
  return kept.map((p, k) => (k === resume ? { ...p, segmentStart: true } : p));
};

describe('faux départ du GPS (lot 298)', () => {
  const falseStart = SPORT_PROFILES.surf.falseStart;
  const options: KinematicsOptions = { medianWindowSeconds: 3, maxDetourRatio: 3, maxSpeedMs: 20, maxGapS: 10, falseStart };
  const without: KinematicsOptions = { ...options, falseStart: undefined };
  const maxSmoothed = (track: { smoothedSpeedMs: number }[]): number => Math.max(...track.map((p) => p.smoothedSpeedMs));
  const distanceM = (track: Parameters<typeof buildCumulativeTrack>[0]): number => buildCumulativeTrack(track).cumDist.at(-1)!;
  const startOfS = <P extends { timeMs: number }>(track: P[], s: number): P[] => track.filter((p) => p.timeMs - track[0].timeMs < s * 1000);

  it('les mêmes réglages pour tous les calculs', () => {
    for (const profile of Object.values(SPORT_PROFILES)) expect(profile.falseStart).toEqual(falseStart);
  });

  for (const hz of [1, 5]) {
    it(`écarte le pic d'une montre qui s'amorce mal : vitesse, max et distance, à ${hz} Hz`, () => {
      const raw = sampled(120, hz, watchFalseStart);
      const before = computeKinematics(raw, without);
      const after = computeKinematics(raw, options);
      expect(maxSmoothed(before)).toBeGreaterThan(5);
      for (const p of startOfS(after, 4)) expect(p.speedMs).toBe(0);
      expect(maxSmoothed(after)).toBeCloseTo(1.3, 6);
      // Seule la rame compte : 60 s à 1,3 m/s, au pas près.
      expect(Math.abs(distanceM(after) - 78)).toBeLessThanOrEqual(1.3 / hz + 1e-6);
      expect(distanceM(before) - distanceM(after)).toBeGreaterThan(15);
      // Rien ne change passé le faux départ.
      for (let i = 0; i < after.length; i++) if (after[i].timeMs - after[0].timeMs >= 10_000) expect(after[i].speedMs).toBe(before[i].speedMs);
    });

    it(`écarte un faux départ de 15 s, positions qui reviennent en louvoyant, à ${hz} Hz`, () => {
      const raw = sampled(120, hz, longFalseStart);
      const after = computeKinematics(raw, options);
      expect(maxSmoothed(computeKinematics(raw, without))).toBeGreaterThan(3);
      for (const p of startOfS(after, 15)) expect(p.speedMs).toBe(0);
      expect(maxSmoothed(after)).toBeCloseTo(1.2, 6);
    });

    it(`écarte le calage d'un téléphone sans vitesse de l'appareil, à ${hz} Hz`, () => {
      const raw = sampled(120, hz, zigzagFalseStart);
      expect(maxSmoothed(computeKinematics(raw, without))).toBeGreaterThan(3);
      expect(maxSmoothed(computeKinematics(raw, options))).toBeCloseTo(1.2, 2);
    });
  }

  it('donne les mêmes vitesses et la même distance à 1 Hz et à 5 Hz', () => {
    for (const at of [watchFalseStart, longFalseStart]) {
      const at1Hz = computeKinematics(sampled(120, 1, at), options);
      const at5Hz = computeKinematics(sampled(120, 5, at), options);
      // Aux mêmes instants, les mêmes vitesses retenues.
      for (let s = 0; s <= 120; s++) expect(at5Hz[5 * s].speedMs).toBeCloseTo(at1Hz[s].speedMs, 9);
      expect(maxSmoothed(at5Hz)).toBeCloseTo(maxSmoothed(at1Hz), 9);
      expect(Math.abs(distanceM(at5Hz) - distanceM(at1Hz))).toBeLessThan(1.3);
    }
  });

  /** Vrais départs rapides : ni la vitesse, ni le max, ni la distance ne bougent. */
  const realStarts: [string, (t: number) => Sample][] = [
    ['course partie en sprint, montre', (t) => ({ eastM: 7 * t, speedMs: 7 })],
    ['course partie en sprint, téléphone', (t) => ({ eastM: 7 * t })],
    ['vélo lancé, arrêt à 10 s', (t) => (t < 10 ? { eastM: 10 * t, speedMs: 10 } : { eastM: 100, speedMs: 0 })],
    ['vélo lancé, arrêt à 10 s, téléphone', (t) => (t < 10 ? { eastM: 10 * t } : { eastM: 100 })],
    ['wing au planing dès le départ, en courbe', (t) => ({ eastM: 300 * Math.sin((9 * t) / 300), northM: 300 * (1 - Math.cos((9 * t) / 300)), speedMs: 9 })],
    ['départ arrêté, sans pic', (t) => (t < 20 ? { eastM: 0, speedMs: 0 } : { eastM: 3 * (t - 20), speedMs: 3 })],
  ];
  for (const hz of [1, 5]) {
    for (const [label, at] of realStarts) {
      it(`garde un vrai départ : ${label}, à ${hz} Hz`, () => {
        const raw = sampled(90, hz, at);
        expect(computeKinematics(raw, options)).toEqual(computeKinematics(raw, without));
      });
    }
  }

  it('la vitesse perdue reprise des positions ne change rien au faux départ, ni à l\'immobilité qui le suit', () => {
    const { lostSpeed } = kinematicsOptionsOf(SPORT_PROFILES.surf, { scaleToSession: false, referenceMs: 0 });
    expect(lostSpeed).toBeDefined();
    for (const hz of [1, 5]) {
      for (const at of [watchFalseStart, longFalseStart, zigzagFalseStart]) {
        const raw = sampled(120, hz, at);
        expect(computeKinematics(raw, { ...options, lostSpeed })).toEqual(computeKinematics(raw, options));
      }
    }
  });

  for (const hz of [1, 5]) {
    it(`un départ 1,5 fois plus vif que la suite n'est pas un faux départ, même avec des positions presque immobiles, à ${hz} Hz`, () => {
      // 10 s annoncées à 4,5 m/s, puis 3 m/s : sous le double exigé. Les positions, elles, n'avancent que de 0,1 m/s.
      const raw = sampled(60, hz, (t) => ({ eastM: 0.1 * t, speedMs: t < 10 ? 4.5 : 3 }));
      const found = findFalseStart(raw, raw.map((p) => pointTimeMs(p.time)), raw.map((p) => p.speedMs!), falseStart);
      expect(found.falseStart).toBeNull();
    });
  }

  it('ne décide rien sur une trace plus courte que les deux fenêtres, sans planter', () => {
    for (const seconds of [0.2, 1, 10, 19, 34]) {
      const raw = sampled(seconds, 5, watchFalseStart);
      expect(computeKinematics(raw, options)).toEqual(computeKinematics(raw, without));
    }
    expect(findFalseStart([], [], [], falseStart)).toEqual({ falseStart: null, decidedBy: -1 });
  });

  it('ne cherche rien à travers une pause du début', () => {
    const raw = sampled(120, 1, watchFalseStart);
    raw[8] = { ...raw[8], segmentStart: true };
    expect(computeKinematics(raw, options)).toEqual(computeKinematics(raw, without));
  });

  for (const hz of [1, 5]) {
    it(`ne cherche rien quand une pause commencée avant 35 s reprend au-delà, comme le direct, à ${hz} Hz`, () => {
      // Pause de 25 à 60 s : la reprise est le premier point au-delà des deux fenêtres (`decidedBy`).
      const raw = sampled(120, hz, watchFalseStart).filter((p) => {
        const s = (pointTimeMs(p.time) - T0_MS) / 1000;
        return s <= 25 || s >= 60;
      });
      const resume = raw.findIndex((p) => pointTimeMs(p.time) - T0_MS >= 60_000);
      raw[resume] = { ...raw[resume], segmentStart: true };
      const times = raw.map((p) => pointTimeMs(p.time));
      const decision = findFalseStart(raw, times, raw.map((p) => p.speedMs ?? 0), falseStart);
      expect(decision).toEqual({ falseStart: null, decidedBy: resume });
      expect(computeKinematics(raw, options)).toEqual(computeKinematics(raw, without));
      // Le premier segment seul, tel que le direct le calcule, ne décide rien non plus.
      expect(findFalseStart(raw.slice(0, resume), times.slice(0, resume), raw.slice(0, resume).map((p) => p.speedMs ?? 0), falseStart).falseStart).toBeNull();
    });
  }

  it('cadence lâche : un point toutes les 30 s ne prend pas un vrai mouvement pour un faux départ', () => {
    // Un seul point dans chaque fenêtre (règle 10) : le premier annonce 5 m/s, et la position avance d'autant.
    const raw = sampled(300, 1 / 30, (t) => ({ eastM: 5 * Math.min(t, 30), speedMs: t < 30 ? 5 : 0 }));
    expect(computeKinematics(raw, options)).toEqual(computeKinematics(raw, without));
  });
});
