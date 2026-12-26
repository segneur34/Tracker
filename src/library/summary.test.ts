import { describe, expect, it } from 'vitest';
import { computeKinematics, detectTrackDeviceSpeedUnit } from '../core/kinematics';
import { kinematicsOptionsOf, referenceSpeedMs, scalesFiltersToSession } from '../core/sessionSpeed';
import { buildCumulativeTrack, computeActiveDistanceM, computeActiveTimeMs, thresholdActivityMask } from '../core/sessionStats';
import { bestWindowSpeedMs } from '../core/topSegments';
import { FAMILY_BASE } from '../core/activities';
import { defaultActiveThresholdOf, getSportProfile } from '../core/sportProfiles';
import type { RawTrackPoint } from '../core/types';
import { msToKnots } from '../core/units';
import type { SessionTest } from '../recording/fitnessTest';
import { suggestActiveThresholdKn } from '../sailing/sailingConfig';
import { runSurfSession, surfProfileOf } from '../surfing/surfSession';
import { SUMMARY_CALC_VERSION } from './record';
import { ORIGIN, at, mPerDegLon } from '../test/geo.fixture';
import { hillyRun, phasesTrack } from '../test/track.fixture';
import { danielsCostMlKgMin, flatEquivalentFactor } from '../core/aerobicCost';
import { analysisTrack, summarizeHeartRateSession, summarizeSession } from './summary';

const START_MS = Date.parse('2026-09-20T10:00:00Z');

/**
 * Trace vers l'est, `hz` points par seconde, à la vitesse de chaque phase
 * (`[durée en s, vitesse en m/s]`). `climbPerS`, facultatif, fait monter
 * l'altitude d'autant de mètres par seconde.
 */
const buildTrack = (phases: [number, number][], hz = 1, climbPerS?: number): RawTrackPoint[] => phasesTrack(phases, hz, { startMs: START_MS, climbPerS });

describe('summarizeSession', () => {
  it("range le départ et l'arrivée de la trace (version 23, lot 215), les mêmes à 1 Hz et à 5 Hz", () => {
    const [one, five] = [1, 5].map((hz) => summarizeSession(buildTrack([[300, 3], [300, 4]], hz), 'running'));
    // Version 23 ou au-delà : celle qui a ajouté le départ et l'arrivée.
    expect(one?.calcVersion).toBeGreaterThanOrEqual(23);
    expect(one?.start).toEqual({ lat: ORIGIN.lat, lon: ORIGIN.lon });
    // 2,1 km vers l'est.
    expect(one?.end?.lat).toBe(ORIGIN.lat);
    expect(((one?.end?.lon ?? 0) - ORIGIN.lon) * mPerDegLon(ORIGIN.lat)).toBeCloseTo(2100, -1);
    expect(five?.start).toEqual(one?.start);
    expect(five?.end).toEqual(one?.end);
    // Sans positions (muscu, nuit) : ni départ ni arrivée.
    const timed = [0, 60_000].map((ms) => ({ time: new Date(START_MS + ms).toISOString(), hr: 80 }));
    const hr = summarizeHeartRateSession(timed, 'muscu');
    expect(hr).not.toBeNull();
    expect(hr).not.toHaveProperty('start');
  });

  it('FC sur moins de 60 s d\'une sortie de 10 min : pas de FC moyenne au résumé, à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      // FC à 90 pendant les `seconds` premières secondes, rien ensuite.
      const heartRateOf = (seconds: number) => summarizeSession(
        buildTrack([[600, 3]], hz).map((p, i) => (i < seconds * hz ? { ...p, hr: 90 } : p)), 'running',
      )!.heartRate;
      expect(heartRateOf(40)).toBeUndefined();
      expect(heartRateOf(120)?.avgBpm).toBe(90);
    }
  });

  it('range le meilleur kilomètre à pied et les meilleures 5 min à vélo (version 17), à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      // Course : 10 min à 3 m/s, dont 200 s à 4 m/s (800 m) ; le meilleur kilomètre : 800 m à 4 m/s et 200 m à 3 m/s.
      const run = summarizeSession(buildTrack([[200, 3], [200, 4], [200, 3]], hz), 'running')!;
      expect(run.best1kmS).toBeCloseTo(200 + 200 / 3, 0);
      expect(run.best5minMs).toBeUndefined();
      // Vélo : 10 min à 7 m/s, dont 5 min à 9 m/s.
      const ride = summarizeSession(buildTrack([[150, 7], [300, 9], [150, 7]], hz), 'cycling')!;
      expect(ride.best5minMs).toBeCloseTo(9, 1);
      expect(ride.best1kmS).toBeUndefined();
    }
    // Moins d'un kilomètre, moins de 5 min : rien.
    expect(summarizeSession(buildTrack([[200, 3]]), 'running')!.best1kmS).toBeUndefined();
    expect(summarizeSession(buildTrack([[200, 7]]), 'cycling')!.best5minMs).toBeUndefined();
    // Ni en voile ni en surf.
    expect(summarizeSession(buildTrack([[600, 6]]), 'wingfoil')!.best1kmS).toBeUndefined();
  });

  it('range la FC de la session, rien sans FC', () => {
    const points = buildTrack([[600, 3]]).map((p, i) => ({ ...p, hr: 140 + (i % 20) }));
    const hr = summarizeSession(points, 'running')!.heartRate!;
    expect(hr.avgBpm).toBeGreaterThan(140);
    expect(hr.avgBpm).toBeLessThan(160);
    expect(hr.coveredS).toBe(600);
    expect(hr.histogram.seconds.reduce((a, b) => a + b, 0)).toBeCloseTo(600, -1);
    expect(summarizeSession(buildTrack([[600, 3]]), 'running')!.heartRate).toBeUndefined();
  });

  it('range le test guidé de la fiche : FC max et dernier palier tenu, rien sans test', () => {
    // 3 min à 2 m/s, puis des paliers de 60 s à 2,5 et 3 m/s ; le troisième, à 3,5, lâché tout de suite. FC de 120 à 180.
    const points = buildTrack([[180, 2], [60, 2.5], [60, 3], [60, 2]]).map((p, i) => ({ ...p, hr: 120 + Math.min(60, i / 5) }));
    const test: SessionTest = {
      protocol: 'fc-max', version: 1,
      settings: { warmupS: 180, age: 35, ageSource: 'defaut', lowBpm: 110, highBpm: 147, zoneMethod: 'max' },
      startMs: START_MS, rampStartMs: START_MS + 180_000, v0Ms: 2.5,
      steps: [0, 1, 2].map((k) => ({ startMs: START_MS + (180 + 60 * k) * 1000, targetMs: 2.5 + 0.5 * k })),
      rampEndMs: START_MS + 330_000, dropMs: START_MS + 305_000, endReason: 'auto', endMs: START_MS + 360_000, signals: [],
    };
    const summary = summarizeSession(points, 'run-test', { test })!.test!;
    expect(summary.steps).toBe(2);
    expect(summary.lastStepSpeedMs).toBe(3);
    expect(summary.hrMaxBpm).toBe(180);
    expect(summarizeSession(points, 'run-test')!.test).toBeUndefined();
  });

  it('range le test de VO2max de la fiche (263b) : distance et VO2max de l’effort, sans ceinture', () => {
    // 3 min à 2,5 m/s, puis 6 min à 4,1667 m/s (15 km/h) : 1500 m.
    const points = buildTrack([[180, 2.5], [360, 15 / 3.6], [60, 2]]);
    const test: SessionTest = {
      protocol: 'vo2max', version: 1,
      settings: { warmupS: 180, age: 35, ageSource: 'defaut', lowBpm: 110, highBpm: 147, zoneMethod: 'max', effortS: 360 },
      startMs: START_MS, rampStartMs: null, v0Ms: null, steps: [], rampEndMs: null, dropMs: null, endReason: 'auto',
      endMs: START_MS + 540_000, signals: [], effortStartMs: START_MS + 180_000, effortEndMs: START_MS + 540_000,
    };
    const summary = summarizeSession(points, 'run-test', { test })!.test!;
    expect(summary).toMatchObject({ protocol: 'vo2max', effortS: 360, hrMaxBpm: null, hilly: false });
    expect(summary.effortM).toBeGreaterThan(1490);
    expect(summary.effortM).toBeLessThan(1510);
    expect(summary.vo2).toBeGreaterThan(52);
    expect(summary.vo2).toBeLessThan(53);
  });

  it('range la cadence à pied (cad du GPX, en foulées), rien sans elle ni à vélo', () => {
    const points = buildTrack([[600, 3]]).map((p) => ({ ...p, cadence: 85 }));
    const cad = summarizeSession(points, 'running')!.cadence!;
    expect(cad.avgSpm).toBeCloseTo(170, 0);
    expect(cad.steps).toBeCloseTo(1700, -1);
    expect(summarizeSession(buildTrack([[600, 3]]), 'running')!.cadence).toBeUndefined();
    expect(summarizeSession(points, 'cycling')!.cadence).toBeUndefined();
  });

  it('rend la distance intégrée, les bornes et la cadence', () => {
    const summary = summarizeSession(buildTrack([[600, 3]]), 'running')!;
    expect(summary.calcVersion).toBe(SUMMARY_CALC_VERSION);
    expect(summary.startMs).toBe(START_MS);
    expect(summary.endMs).toBe(START_MS + 600_000);
    expect(summary.distanceM).toBeCloseTo(1800, -1);
    expect(summary.pointCount).toBe(601);
    expect(summary.samplingS).toBeCloseTo(1, 5);
    expect(summary.maxSpeedMs).toBeCloseTo(3, 1);
  });

  it('trace clairsemée (un point toutes les 15 s, chaque pas est un trou) : vitesse max lissée, pas 0 (lot 81)', () => {
    const summary = summarizeSession(buildTrack([[1200, 4]], 1 / 15), 'running')!;
    expect(summary.maxSpeedMs).toBeCloseTo(4, 1);
  });

  it('un trou de 12 s dans 10,5 km n\'efface plus les meilleurs 5 et 10 km, tels quels et ramenés au plat (lot 342)', () => {
    const holed = buildTrack([[3500, 3]]).filter((_, i) => i <= 1750 || i >= 1762);
    const { bests, best1kmS } = summarizeSession(holed, 'running')!;
    expect(best1kmS).toBeCloseTo(1000 / 3, 0);
    for (const field of ['d5kmS', 'd5kmFlatS'] as const) expect(bests![field]).toBeCloseTo(5000 / 3, -1);
    for (const field of ['d10kmS', 'd10kmFlatS'] as const) expect(bests![field]).toBeCloseTo(10_000 / 3, -1);
  });

  it('part de la trace d\'analyse, celle que la vignette colore', () => {
    // Pic de 1 s à 60 m/s : au-delà de la vitesse plausible d'une course, il est écrêté.
    const raw = buildTrack([[300, 3], [1, 60], [300, 3]]);
    for (const sport of ['running', 'wingfoil'] as const) {
      const track = analysisTrack(raw, sport);
      const summary = summarizeSession(raw, sport)!;
      expect(summary.pointCount).toBe(track.length);
      // Vitesse max : la meilleure moyenne sur 2 s de la trace d'analyse (Q34, lot 81).
      expect(summary.maxSpeedMs).toBe(bestWindowSpeedMs(track, buildCumulativeTrack(track), 2));
    }
    expect(Math.max(...analysisTrack(raw, 'running').map((p) => p.smoothedSpeedMs))).toBeLessThan(20);
    // Sans support, aucun filtre : la trace brute enrichie.
    expect(analysisTrack(raw, null)).toEqual(computeKinematics(raw));
  });

  it("donne la trace de l'analyse, mêmes options de cinématique, pour chaque famille (lot 72)", () => {
    // Le module d'analyse (`useGpxSession`) calcule sa trace avec ces mêmes options.
    const raw = buildTrack([[120, 2], [1, 40], [240, 6], [60, 1]]);
    for (const sport of [...Object.values(FAMILY_BASE), 'bateau', 'kite'] as const) {
      const profile = getSportProfile(sport);
      const options = kinematicsOptionsOf(profile, { scaleToSession: scalesFiltersToSession(profile), referenceMs: referenceSpeedMs(raw) });
      expect(analysisTrack(raw, sport), sport).toEqual(computeKinematics(raw, options));
    }
  });

  it("voile, vitesse Doppler en km/h : la liste donne les chiffres de l'analyse, à 1 Hz comme à 5 Hz (lot 95)", () => {
    // Wingfoil 10 min à 20 nœuds puis 5 min à 2 nœuds, positions bruitées de ±0,5 m (bruit déterministe),
    // vitesse de l'appareil écrite en km/h, absente sur un point sur 37.
    const dopplerKmh = (hz: number): RawTrackPoint[] => {
      let seed = 95;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const clean = buildTrack([[600, 10.3], [300, 1]], hz);
      const eastM = clean.map((p) => (p.lon - clean[0].lon) * mPerDegLon(ORIGIN.lat));
      return clean.map((p, k) => {
        const speed = (eastM[Math.max(1, k)] - eastM[Math.max(1, k) - 1]) * hz;
        const noisy = at(eastM[k] + (rnd() - 0.5), rnd() - 0.5);
        return { ...p, ...noisy, ...(k % 37 === 5 ? {} : { speedMs: speed * 3.6 * (1 + (rnd() - 0.5) * 0.02) }) };
      });
    };
    for (const hz of [1, 5]) {
      const raw = dopplerKmh(hz);
      const unit = detectTrackDeviceSpeedUnit(raw);
      expect(unit).toBe('kmh');
      // Allure de l'analyse (`useGpxSession`) : unité détectée une fois, puis passée.
      const ref = referenceSpeedMs(raw, unit);
      // Garde-fou : l'unité change bien l'allure, sinon le test ne prouverait rien.
      expect(Math.abs(referenceSpeedMs(raw, null) - ref), `${hz} Hz`).toBeGreaterThan(0.01);
      expect(referenceSpeedMs(raw, 'ms') / ref, `${hz} Hz`).toBeCloseTo(3.6, 1);
      expect(ref, `${hz} Hz`).toBeCloseTo(10.3, 0);
      for (const sport of ['wingfoil', 'kite'] as const) {
        const name = `${sport}, ${hz} Hz`;
        const profile = getSportProfile(sport);
        const track = computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: true, referenceMs: ref }));
        expect(analysisTrack(raw, sport), name).toEqual(track);
        // Chiffres de l'analyse : seuil suggéré par l'allure, masque d'activité, ratio sur le temps en mouvement.
        const mask = thresholdActivityMask(track, profile, suggestActiveThresholdKn(sport, msToKnots(ref)));
        const summary = summarizeSession(raw, sport)!;
        expect(summary.movingTimeS, name).toBe(computeActiveTimeMs(track, mask) / 1000);
        expect(summary.movingDistanceM, name).toBe(computeActiveDistanceM(track, mask));
        expect(summary.inMotionS, name).toBe(computeActiveTimeMs(track, thresholdActivityMask(track, profile, 0)) / 1000);
        expect(summary.maxSpeedMs, name).toBe(bestWindowSpeedMs(track, buildCumulativeTrack(track), 2));
        expect(summary.pointCount, name).toBe(track.length);
        expect(summary.movingTimeS!, name).toBeGreaterThan(590);
        expect(summary.movingTimeS!, name).toBeLessThan(610);
      }
    }
  });

  it('ne compte en mouvement que le temps passé au-dessus du seuil du support', () => {
    // Course : 10 min à 10,8 km/h, puis 5 min à l'arrêt.
    const summary = summarizeSession(buildTrack([[600, 3], [300, 0]]), 'running')!;
    expect(summary.movingTimeS).toBeGreaterThan(590);
    expect(summary.movingTimeS).toBeLessThan(610);
  });

  it('accorde le seuil de la voile à l\'allure de la session, comme le module', () => {
    // Wingfoil à 20 nœuds pendant 10 min, puis 5 min à 2 nœuds : seul le vol compte.
    const summary = summarizeSession(buildTrack([[600, 10.3], [300, 1]]), 'wingfoil')!;
    expect(summary.movingTimeS).toBeGreaterThan(590);
    expect(summary.movingTimeS).toBeLessThan(610);
  });

  it('mesure la distance parcourue en action, avec le même masque que le temps', () => {
    // 10 min à 3 m/s, 5 min à 0,5 m/s (sous le seuil de la course) : seuls les 1 800 m courus comptent.
    const summary = summarizeSession(buildTrack([[600, 3], [300, 0.5]]), 'running')!;
    expect(summary.distanceM).toBeCloseTo(1950, -1);
    expect(summary.movingDistanceM!).toBeGreaterThan(1750);
    expect(summary.movingDistanceM!).toBeLessThan(1850);
    expect(summary.movingDistanceM! / summary.movingTimeS!).toBeCloseTo(3, 1);
    // Toute en action : la distance entière.
    const all = summarizeSession(buildTrack([[600, 3]]), 'running')!;
    expect(all.movingDistanceM!).toBeGreaterThan(all.distanceM - 20);
    // Voile : seul le vol.
    const wing = summarizeSession(buildTrack([[600, 10.3], [300, 1]]), 'wingfoil')!;
    expect(wing.movingDistanceM! / wing.movingTimeS!).toBeCloseTo(10.3, 0);
  });

  it('range le temps en mouvement de la voile à seuil, dénominateur du ratio de vol (version 12)', () => {
    // 5 min à l'arrêt, 10 min de vol à 20 nœuds, 5 min à 3 nœuds, 5 min à l'arrêt.
    for (const hz of [1, 5]) {
      const summary = summarizeSession(buildTrack([[300, 0], [600, 10.3], [300, 1.5], [300, 0]], hz), 'wingfoil', { activeThreshold: 7 })!;
      expect(summary.calcVersion).toBe(SUMMARY_CALC_VERSION);
      expect(summary.inMotionS!).toBeGreaterThan(890);
      expect(summary.inMotionS!).toBeLessThan(910);
      expect(summary.movingTimeS! / summary.inMotionS!).toBeCloseTo(2 / 3, 1);
    }
    // Pas la course, sans ratio de vol.
    expect('inMotionS' in summarizeSession(buildTrack([[600, 3]]), 'running')!).toBe(false);
  });

  it('range aussi le temps en mouvement du bateau, arrêts complets ôtés (version 19, lot 208)', () => {
    // 5 min à quai, 10 min à 4 nœuds, 5 min à quai : toute la session en navigation, 10 min en mouvement.
    for (const hz of [1, 5]) {
      const summary = summarizeSession(buildTrack([[300, 0], [600, 2.06], [300, 0]], hz), 'bateau')!;
      expect(summary.calcVersion).toBe(SUMMARY_CALC_VERSION);
      expect(summary.movingTimeS, `${hz} Hz`).toBeCloseTo((summary.endMs - summary.startMs) / 1000, 5);
      expect(summary.inMotionS!, `${hz} Hz`).toBeGreaterThan(590);
      expect(summary.inMotionS!, `${hz} Hz`).toBeLessThan(610);
    }
  });

  it('compte toute une session bateau en navigation, sans seuil, bords lents compris', () => {
    // 10 min à 4 nœuds, 5 min à 0,5 nœud : rien n'est écarté, même un seuil imposé.
    const raw = buildTrack([[600, 2.06], [300, 0.26]]);
    for (const summary of [summarizeSession(raw, 'bateau')!, summarizeSession(raw, 'bateau', { activeThreshold: 3 })!]) {
      expect(summary.movingTimeS).toBeCloseTo((summary.endMs - summary.startMs) / 1000, 5);
      expect(summary.movingDistanceM).toBeCloseTo(summary.distanceM, 5);
    }
  });

  it('suit un seuil imposé', () => {
    // À 10,8 km/h, un seuil de 12 km/h ne voit jamais la session en mouvement.
    const summary = summarizeSession(buildTrack([[600, 3]]), 'running', { activeThreshold: 12 })!;
    expect(summary.movingTimeS).toBe(0);
  });

  it('sans seuil (réglé à 0), ôte tout de même un arrêt complet du temps en mouvement (plancher, 27/10)', () => {
    // 10 min à 3 m/s, 5 min immobile : l'arrêt sort au plancher d'arrêt de la course.
    const summary = summarizeSession(buildTrack([[600, 3], [300, 0]]), 'running', { activeThreshold: 0 })!;
    expect(summary.movingTimeS!).toBeGreaterThan(595);
    expect(summary.movingTimeS!).toBeLessThan(605);
    // Seuls manquent les mètres des premières secondes, le temps de confirmer le départ.
    expect(summary.distanceM - summary.movingDistanceM!).toBeGreaterThanOrEqual(0);
    expect(summary.distanceM - summary.movingDistanceM!).toBeLessThan(10);
  });

  it("ne compte ni la distance ni le temps en mouvement d'une pause de l'enregistrement, à 1 Hz comme à 5 Hz", () => {
    // 5 min à 3 m/s, pause de 10 min (un second `<trkseg>`), 5 min à 3 m/s ; vitesse Doppler sur chaque point,
    // celle de la reprise comprise : intégrée sur la pause, elle ajoutait 1 800 m (bug du 17/10).
    const paused = (hz: number): RawTrackPoint[] => {
      const pauseStart = START_MS + 300_000;
      const pauseEnd = START_MS + 900_000;
      return buildTrack([[300, 3], [600, 0], [300, 3]], hz)
        .filter((p) => Date.parse(p.time as string) <= pauseStart || Date.parse(p.time as string) >= pauseEnd)
        .map((p) => ({ ...p, speedMs: 3, ...(Date.parse(p.time as string) === pauseEnd ? { segmentStart: true as const } : {}) }));
    };
    for (const hz of [1, 5]) {
      for (const activeThreshold of [0, undefined]) {
        const summary = summarizeSession(paused(hz), 'running', { activeThreshold })!;
        expect(summary.distanceM).toBeCloseTo(1800, -1);
        expect(summary.movingTimeS!).toBeGreaterThan(590);
        expect(summary.movingTimeS!).toBeLessThan(601);
        expect(summary.endMs - summary.startMs).toBe(1_200_000);
      }
    }
  });

  it('donne le même résumé à 1 Hz et à 5 Hz', () => {
    const phases: [number, number][] = [[300, 3], [120, 0], [300, 3.5]];
    const at1 = summarizeSession(buildTrack(phases, 1), 'running')!;
    const at5 = summarizeSession(buildTrack(phases, 5), 'running')!;
    expect(at5.distanceM).toBeCloseTo(at1.distanceM, -1);
    expect(Math.abs(at5.movingTimeS! - at1.movingTimeS!)).toBeLessThan(3);
    expect(Math.abs(at5.movingDistanceM! - at1.movingDistanceM!)).toBeLessThan(10);
    expect(at5.endMs - at5.startMs).toBe(at1.endMs - at1.startMs);
  });

  it('rend le dénivelé positif si la trace a des altitudes, `null` sinon', () => {
    // 100 m de montée régulière en 10 min.
    const withEle = summarizeSession(buildTrack([[600, 3]], 1, 100 / 600), 'running')!;
    expect(withEle.elevationGainM).toBeGreaterThan(90);
    expect(withEle.elevationGainM).toBeLessThan(105);
    expect(summarizeSession(buildTrack([[600, 3]]), 'running')!.elevationGainM).toBeNull();
  });

  it("prend le dénivelé sur l'altitude du terrain quand la fiche en porte une", () => {
    // GPS : 100 m de montée ; terrain : 50 m, un échantillon toutes les 10 s, même sans altitude GPS.
    const t = Array.from({ length: 61 }, (_, i) => i * 10_000);
    const terrainElevation = { startMs: START_MS, t, z: t.map((ms) => 50 + (50 * ms) / 600_000) };
    for (const raw of [buildTrack([[600, 3]], 1, 100 / 600), buildTrack([[600, 3]])]) {
      const summary = summarizeSession(raw, 'running', { terrainElevation })!;
      expect(summary.elevationGainM).toBeGreaterThan(45);
      expect(summary.elevationGainM).toBeLessThan(52);
    }
  });

  it('résume une trace sans support, sauf le temps en mouvement', () => {
    const summary = summarizeSession(buildTrack([[600, 3]]), null)!;
    expect(summary.distanceM).toBeCloseTo(1800, -1);
    expect(summary.movingTimeS).toBeNull();
    expect(summary.movingDistanceM).toBeNull();
  });

  it('rend `null` pour une trace de moins de deux points', () => {
    expect(summarizeSession([], 'running')).toBeNull();
    expect(summarizeSession(buildTrack([]), 'running')).toBeNull();
  });
});

describe("temps à l'eau du surf (lot 219)", () => {
  for (const hz of [1, 5]) {
    it(`à ${hz} Hz : toute la session, pauses déduites ; le temps en action reste la glisse`, () => {
      const raw = buildTrack([[1500, 2.2], [1500, 2.2]], hz);
      expect(summarizeSession(raw, 'surf')!.waterTimeS).toBeCloseTo(3000, -1);
      // Session de 1 h dont 10 min de pause : 50 min à l'eau (le pas qui couvre la pause ne compte pas).
      const ms = (p: RawTrackPoint): number => Date.parse(p.time as string);
      const paused = raw.map((p) => (ms(p) - START_MS >= 1500_000 ? { ...p, time: new Date(ms(p) + 600_000).toISOString() } : p));
      const idx = paused.findIndex((p) => ms(p) - START_MS >= 1500_000 + 600_000);
      paused[idx] = { ...paused[idx], segmentStart: true };
      const summary = summarizeSession(paused, 'surf')!;
      expect(summary.waterTimeS).toBeCloseTo(3000, -1);
      expect(summary.movingTimeS).toBeLessThan(summary.waterTimeS!);
    });
  }

  it('rien hors du surf', () => {
    expect(summarizeSession(buildTrack([[600, 3]]), 'running')!.waterTimeS).toBeUndefined();
  });
});

describe('vitesse max du surf : celle de la page, une vague (Q34)', () => {
  /** Vitesse max que la page d'analyse montre : `maxWaveSpeedMs`, de la même trace et du même seuil. */
  const pageMax = (raw: RawTrackPoint[], foil = false): number | null => {
    const profile = getSportProfile('surf');
    const track = analysisTrack(raw, 'surf');
    return runSurfSession(track, buildCumulativeTrack(track), surfProfileOf(profile)!, {
      threshold: defaultActiveThresholdOf(profile, foil), foil, waveThreshold: null,
    }).summary.maxWaveSpeedMs;
  };
  const session: [number, number][] = [[60, 0.2], [6, 1.6], [12, 5], [80, 1], [60, 0.2], [6, 1.6], [12, 4], [80, 1], [60, 0.2]];

  for (const hz of [1, 5]) {
    it(`à ${hz} Hz : le résumé et la page donnent la même, ni la rame ni le retour ne comptent`, () => {
      const raw = buildTrack(session, hz);
      const summary = summarizeSession(raw, 'surf')!;
      expect(summary.waveCount).toBe(2);
      expect(pageMax(raw)).not.toBeNull();
      expect(summary.maxSpeedMs).toBe(pageMax(raw));
      expect(summary.maxSpeedMs).toBeCloseTo(5, 0);
    });

    it(`à ${hz} Hz : une rame sans vague n'a pas de vitesse max (0, lu « absent » partout)`, () => {
      const raw = buildTrack([[1800, 2.2], [20, 2.4]], hz);
      const summary = summarizeSession(raw, 'surf')!;
      expect(pageMax(raw)).toBeNull();
      expect(summary.waveCount).toBe(0);
      expect(summary.maxSpeedMs).toBe(0);
    });

    it(`à ${hz} Hz : une pointe hors vague (trop courte pour en être une) ne compte pas`, () => {
      const raw = buildTrack([[60, 0.2], [6, 1.6], [12, 4], [80, 1], [2, 7], [60, 1], [60, 0.2]], hz);
      const summary = summarizeSession(raw, 'surf')!;
      expect(summary.maxSpeedMs).toBe(pageMax(raw));
      expect(summary.maxSpeedMs).toBeLessThan(5);
    });

    it(`à ${hz} Hz : sur foil, la même que la page`, () => {
      const raw = buildTrack([[60, 0.2], [6, 1.6], [10, 6], [20, 3.8], [10, 6], [60, 1], [60, 0.1]], hz);
      const summary = summarizeSession(raw, 'surf', { foil: true })!;
      expect(summary.maxSpeedMs).toBe(pageMax(raw, true));
      expect(summary.maxSpeedMs).toBeGreaterThan(0);
    });
  }

  it('voile et course gardent la meilleure moyenne de 2 s de toute la trace', () => {
    const raw = buildTrack([[300, 3], [20, 6], [300, 3]]);
    for (const sport of ['wingfoil', 'running', 'cycling'] as const) {
      const summary = summarizeSession(raw, sport)!;
      const track = analysisTrack(raw, sport);
      expect(summary.maxSpeedMs).toBe(bestWindowSpeedMs(track, buildCumulativeTrack(track), getSportProfile(sport).maxSpeedWindowS));
    }
  });
});

describe('summarizeHeartRateSession : nuit du test « FC de nuit » (lot 213)', () => {
  const T0 = Date.UTC(2026, 10, 12, 22, 0, 0);
  /** Nuit de 4 h à `hz` mesures par seconde : 60 bpm, un creux en pente douce jusqu'à 50 à 2 h, un sursaut de 30 s à 1 h. */
  const timed = (hz: number) => Array.from({ length: 4 * 3600 * hz + 1 }, (_, k) => {
    const tS = Math.floor(k / hz);
    const hr = tS >= 3600 && tS < 3630 ? 75 : Math.round(60 - Math.max(0, 10 - Math.abs(tS - 7200) / 60));
    return { time: new Date(T0 + (k * 1000) / hz).toISOString(), hr };
  });

  it('range les chiffres de la nuit, les mêmes à 1 Hz et à 5 Hz ; aucun bloc hors de ce calcul', () => {
    const [at1, at5] = [1, 5].map((hz) => summarizeHeartRateSession(timed(hz), 'night-hr')!);
    expect(at1.night).toMatchObject({ protocol: 2, surges: 1, coverage: 1, wakes: { movements: 1, brief: 0, long: 0 } });
    expect(at1.night!.calmShare).toBeGreaterThan(0.9);
    expect(at1.night!.regularityBpm).toBeGreaterThanOrEqual(0);
    expect(at1.night!.lowBpm).toBeGreaterThanOrEqual(50);
    expect(at1.night!.lowBpm).toBeLessThan(52);
    expect(Math.abs(at1.night!.lowAtMs! - (T0 + 7200_000))).toBeLessThanOrEqual(60_000);
    expect(at1.heartRate).toBeDefined();
    expect(at5.night).toMatchObject({ ...at1.night, lowAtMs: expect.any(Number) });
    expect(Math.abs(at5.night!.lowAtMs! - at1.night!.lowAtMs!)).toBeLessThanOrEqual(60_000);
    expect(summarizeHeartRateSession(timed(1), 'muscu')).not.toHaveProperty('night');
  });

  it('sans mesure lisible : pas de bloc de nuit', () => {
    const s = summarizeHeartRateSession(timed(1).map(({ time }) => ({ time })), 'night-hr')!;
    expect(s).not.toHaveProperty('night');
  });
});

describe('summarizeHeartRateSession (muscu, lot I du 25/10)', () => {
  const T0 = Date.UTC(2026, 9, 28, 18, 0, 0);
  const timed = Array.from({ length: 181 }, (_, k) => ({ time: new Date(T0 + k * 1000).toISOString(), hr: 100 + (k % 20) }));

  it('donne un résumé non nul : distance 0, durée hors pauses, FC présente', () => {
    const resumed = [...timed.slice(0, 91), ...timed.slice(91).map((p, k) => ({ ...p, time: new Date(T0 + (k + 120) * 1000).toISOString(), ...(k === 0 ? { segmentStart: true as const } : {}) }))];
    const s = summarizeHeartRateSession(resumed, 'muscu')!;
    expect(s.distanceM).toBe(0);
    expect(s.maxSpeedMs).toBe(0);
    expect(s.elevationGainM).toBeNull();
    expect(s.movingDistanceM).toBeNull();
    expect(s.movingTimeS).toBe(90 + 89);
    expect(s.startMs).toBe(T0);
    expect(s.heartRate?.maxBpm).toBeGreaterThan(110);
    expect(s.samplingS).toBe(1);
    expect(s.calcVersion).toBe(SUMMARY_CALC_VERSION);
  });

  it('moins de deux points : null', () => {
    expect(summarizeHeartRateSession(timed.slice(0, 1), 'muscu')).toBeNull();
  });

  it('sans ceinture (lot 210) : la durée hors pauses, sans FC, à 1 Hz comme à 5 Hz', () => {
    /** Points d'heure seule toutes les `stepS`, de 0 à 60 s puis de 120 à 180 s (une pause entre les deux). */
    const clock = (stepS: number) => [0, 120].flatMap((fromS) =>
      Array.from({ length: Math.round(60 / stepS) + 1 }, (_, k) => ({
        time: new Date(T0 + (fromS + k * stepS) * 1000).toISOString(),
        ...(fromS > 0 && k === 0 ? { segmentStart: true as const } : {}),
      })));
    for (const stepS of [1, 0.2]) {
      const s = summarizeHeartRateSession(clock(stepS), 'muscu')!;
      expect(s.movingTimeS).toBeCloseTo(120, 6);
      expect(s.endMs - s.startMs).toBe(180_000);
      expect(s.heartRate).toBeUndefined();
      expect('heartRate' in s).toBe(false);
      expect(s.distanceM).toBe(0);
    }
  });
});

describe('VO2max préparée au résumé, à pied (lot 263)', () => {
  /** Six tronçons de 8 min : plat, montée de 6 %, descente de 5 %, montée de 10 % (FC 141 seule dans sa tranche), plat, montée de 4 %. */
  const HILLY: [number, number, number, number][] = [
    [480, 2.6, 0, 148], [480, 1.95, 0.06, 152], [480, 3.4, -0.05, 147], [480, 1.5, 0.1, 141], [480, 2.75, 0, 157], [480, 2.2, 0.04, 155],
  ];

  it('course vallonnée : cases FC × coût pente comprise, meilleurs efforts ramenés au plat ; 1 Hz = 5 Hz', () => {
    const at1 = summarizeSession(hillyRun(HILLY, 1, START_MS), 'running')!;
    const bins = at1.aerobic!.bins;
    expect(bins.map(([bpm]) => bpm)).toEqual([140, 145, 150, 155]);
    // Tranche 140 : la montée de 10 % à 1,5 m/s, qui coûte comme 2,49 m/s au plat.
    const [, cost140] = bins.find(([bpm]) => bpm === 140)!;
    expect(cost140).toBeCloseTo(danielsCostMlKgMin(1.5 * flatEquivalentFactor(0.1)), 0);
    // Chaque tronçon garde ses fenêtres hors des 2 min qui suivent un changement d'allure (temps en minutes entières).
    for (const [, , seconds] of bins) expect(seconds % 60).toBe(0);
    expect(at1.bests!.d5kmFlatS).toBeDefined();
    expect(at1.bests!.d5kmFlatS).not.toBe(at1.bests!.d5kmS);
    expect(at1.bests!.t20minFlatM).toBeGreaterThan(0);

    const at5 = summarizeSession(hillyRun(HILLY, 5, START_MS), 'running')!;
    expect(at5.aerobic!.bins.map(([bpm]) => bpm)).toEqual([140, 145, 150, 155]);
    at5.aerobic!.bins.forEach(([, cost, seconds], k) => {
      expect(cost).toBeCloseTo(bins[k][1], 0);
      expect(Math.abs(seconds - bins[k][2])).toBeLessThanOrEqual(60);
    });
    expect(at5.bests!.t20minFlatM).toBeCloseTo(at1.bests!.t20minFlatM!, -1);
  });

  it('fractionné à pied (Q79) : répétitions du compteur seules, 6, 12 et 20 min sans 5 ni 10 km ; rien sans compteur, ni au fractionné à vélo ni au test', () => {
    // 10 min d'échauffement, 3 × 5 min à 4 m/s (FC 170) séparées de 2 min à 2 m/s (FC 140), 5 min de retour.
    const segments: [number, number, number, number][] = [
      [600, 2.5, 0, 130], [300, 4, 0, 170], [120, 2, 0, 140], [300, 4, 0, 170], [120, 2, 0, 140], [300, 4, 0, 170], [300, 2, 0, 135],
    ];
    const raw = hillyRun(segments, 1, START_MS);
    const lap = (fromS: number, toS: number, kind: 'travail' | 'repos', rep: number) => ({ kind, rep, startMs: START_MS + fromS * 1000, endMs: START_MS + toS * 1000 });
    const intervals = [{
      workout: { reps: 3, workS: 300, restS: 120 },
      laps: [lap(600, 900, 'travail', 1), lap(900, 1020, 'repos', 1), lap(1020, 1320, 'travail', 2), lap(1320, 1440, 'repos', 2), lap(1440, 1740, 'travail', 3)],
    }];
    const withCounter = summarizeSession(raw, 'run-intervals', { intervals })!;
    // 3 fenêtres par répétition de 5 min, passé 90 s ; ni échauffement, ni récupérations.
    expect(withCounter.aerobic!.bins.map(([bpm, , seconds]) => [bpm, seconds])).toEqual([[170, 3 * 3 * 60]]);
    expect(withCounter.bests!.t6minFlatM).toBeGreaterThan(0);
    expect(withCounter.bests!.t20minFlatM).toBeGreaterThan(0);
    expect(withCounter.bests!.d5kmFlatS).toBeUndefined();
    expect(withCounter.bests!.d5kmS).toBeDefined();
    expect(summarizeSession(raw, 'run-intervals')!.aerobic).toBeUndefined();
    for (const sport of ['bike-intervals', 'run-test'] as const) {
      const other = summarizeSession(raw, sport, { intervals })!;
      expect(other.aerobic).toBeUndefined();
      expect(other.bests?.t6minFlatM).toBeUndefined();
    }
  });

  it('ni à vélo, ni sans FC', () => {
    expect(summarizeSession(hillyRun(HILLY, 1, START_MS), 'cycling')!.aerobic).toBeUndefined();
    const noHr = hillyRun(HILLY, 1, START_MS).map(({ hr: _hr, ...p }) => p);
    expect(summarizeSession(noHr, 'running')!.aerobic).toBeUndefined();
  });
});
