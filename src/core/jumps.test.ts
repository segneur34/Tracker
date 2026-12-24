import { describe, expect, it } from 'vitest';
import { decodeImu, encodeImu, selectImuWindows, type ImuRecording } from './imuFile';
import { SYNTH_WALL_MS, synthImu as record, type SynthMotion as Motion } from './imuSynthetic.fixture';
import { pruneImuFile } from './imuPrune';
import { jumpCurveRows, jumpDoubtLabel, jumpTrackSpan, measureJumps, pruneWindows, type MeasuredJump, type SessionJump } from './jumps';
import { SPORT_PROFILES } from './sportProfiles';
import { nearestIndexAtTime as trackIndexAtTime } from './search';

const G = 9.80665;
const D = SPORT_PROFILES.wingfoil.jumps!.detection;
const WALL_MS = SYNTH_WALL_MS;

/**
 * Un saut : poussée pendant `pushS` jusqu'à la vitesse verticale `v0`, vol
 * de `flightS` à l'accélération verticale `−fall` (g sans portance),
 * atterrissage qui annule la vitesse en `landS`. Rend l'accélération
 * verticale à l'instant t, 0 hors du saut.
 */
const jump = (takeoffS: number, v0: number, fall = G, pushS = 0.3, landS = 0.3) => {
  const flightS = (2 * v0) / fall;
  return {
    flightS,
    heightM: (v0 * v0) / (2 * fall),
    az: (t: number) => {
      if (t >= takeoffS - pushS && t < takeoffS) return v0 / pushS;
      if (t >= takeoffS && t < takeoffS + flightS) return -fall;
      if (t >= takeoffS + flightS && t < takeoffS + flightS + landS) return v0 / landS;
      return 0;
    },
  };
};

/** Clapot : quelques sinus de 2 à 4 Hz, 0,3 g au plus. */
const chop = (t: number) => 0.15 * G * Math.sin(2 * Math.PI * 2.3 * t) + 0.1 * G * Math.sin(2 * Math.PI * 3.7 * t + 1) + 0.05 * G * Math.sin(2 * Math.PI * 1.1 * t + 2);

/** Sauts d'une capture ; la distance cumulée de la trace est intégrée pas à pas, comme `buildCumulativeTrack`. */
const jumpsOf = (rec: ImuRecording, track: { timeMs: number; smoothedSpeedMs: number; stepM?: number }[] = []): MeasuredJump[] => {
  const cumDist = [0];
  for (let i = 1; i < track.length; i++) {
    cumDist.push(cumDist[i - 1] + (track[i].stepM ?? (track[i].smoothedSpeedMs * (track[i].timeMs - track[i - 1].timeMs)) / 1000));
  }
  return measureJumps(rec, D, track, cumDist).jumps;
};

describe('sauts : hauteur', () => {
  it('mesure un vol libre de 2 m, téléphone penché de 30°, à g·T²/8 près', () => {
    const j = jump(30, Math.sqrt(2 * G * 2));
    const jumps = jumpsOf(record({ durationS: 60, az: (t) => j.az(t) + chop(t) * 0.3 }));
    expect(jumps).toHaveLength(1);
    expect(jumps[0].heightM).toBeCloseTo(2, 1);
    expect(Math.abs(jumps[0].heightM - 2)).toBeLessThan(0.05);
    expect(Math.abs(jumps[0].flightS - j.flightS)).toBeLessThan(0.05);
    expect(Math.abs(jumps[0].heightM - (G * jumps[0].flightS ** 2) / 8)).toBeLessThan(0.08);
    expect(jumps[0].doubts).toEqual([]);
  });

  it('mesure un vol porté par l\'aile sous la borne de la parabole', () => {
    // Portance verticale de 0,5 g et traction horizontale de 0,3 g en vol, 0,2 g de traction en navigation.
    const j = jump(30, 3.5, 0.5 * G);
    const inFlight = (t: number) => t >= 30 && t < 30 + j.flightS;
    const jumps = jumpsOf(record({ durationS: 60, az: j.az, ay: (t) => (inFlight(t) ? 0.3 * G : 0.2 * G) }));
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].heightM - j.heightM)).toBeLessThan(0.07);
    expect(jumps[0].heightM).toBeLessThan((G * jumps[0].flightS ** 2) / 8);
    expect(jumps[0].doubts).toEqual([]);
  });

  it('donne le même saut à 50, 100 et 200 Hz', () => {
    const j = jump(30, 4);
    const at = (rateHz: number) => jumpsOf(record({ durationS: 60, rateHz, az: (t) => j.az(t) + chop(t) * 0.3 }));
    const [a, b, c] = [at(50), at(100), at(200)];
    for (const r of [a, b, c]) expect(r).toHaveLength(1);
    expect(Math.abs(a[0].heightM - b[0].heightM)).toBeLessThan(0.03);
    expect(Math.abs(c[0].heightM - b[0].heightM)).toBeLessThan(0.03);
    expect(Math.abs(a[0].flightS - b[0].flightS)).toBeLessThan(0.03);
  });

  it('suit une rotation complète pendant un vol porté (360°/s, backloop)', () => {
    const j = jump(30, 3.5, 0.5 * G);
    const inFlight = (t: number) => t >= 30 && t < 30 + j.flightS;
    const tilt = (t: number) => Math.PI / 6 + (t < 30 ? 0 : t < 30 + j.flightS ? (2 * Math.PI * (t - 30)) / j.flightS : 2 * Math.PI);
    const jumps = jumpsOf(record({ durationS: 60, az: j.az, ay: (t) => (inFlight(t) ? 0.3 * G : 0.2 * G), tilt }));
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].heightM - j.heightM)).toBeLessThan(0.1);
  });

  it('résiste au biais, à l\'erreur d\'échelle et à la dérive du gyroscope', () => {
    const j = jump(30, Math.sqrt(2 * G * 1.5));
    const jumps = jumpsOf(record({
      durationS: 60, az: (t) => j.az(t) + chop(t) * 0.3, bias: 0.2, scale: 0.01, gyroDrift: (0.1 * Math.PI) / 180, gaps: [[10, 10.3]],
    }));
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].heightM - 1.5)).toBeLessThan(0.1);
    expect(jumps[0].doubts).toEqual([]);
  });

  it('rend la courbe du saut calée sur le décollage, au sommet à mi-vol', () => {
    const j = jump(30, Math.sqrt(2 * G * 1));
    const [only] = jumpsOf(record({ durationS: 60, az: j.az }));
    const { stepS, startS, heightsM } = only.curve;
    expect(stepS).toBeCloseTo(0.05, 6);
    expect(startS).toBeLessThan(0);
    expect(Math.abs(Math.round(startS / stepS) * stepS - startS)).toBeLessThan(1e-9);
    const top = heightsM.indexOf(Math.max(...heightsM));
    expect(Math.abs(startS + top * stepS - only.flightS / 2)).toBeLessThan(0.1);
    expect(Math.max(...heightsM)).toBeCloseTo(only.heightM, 1);
  });
});

describe('sauts : bornes du vol', () => {
  /**
   * La marche qui précède un petit saut (course du 31/10) : une foulée appuyée,
   * un pas dont l'accélération lissée dépasse à peine celle d'un atterrissage,
   * enfin le saut, 0,5 s de vol libre après une poussée douce (0,5 g).
   */
  const v0 = (G * 0.5) / 2;
  const hop = jump(30, v0, G, v0 / (0.5 * G));
  const walkThenHop = (t: number) => {
    if (t >= 28.6 && t < 28.8) return 0.8 * G;
    if (t >= 28.8 && t < 28.9) return -1.6 * G;
    if (t >= 28.9 && t < 29.3) return 0.5 * G * Math.sin(2 * Math.PI * 2.5 * (t - 28.9));
    return hop.az(t);
  };
  /**
   * Un biais vertical de −0,15 g, jamais retiré par la pesanteur locale :
   * échelle de l'accéléromètre fausse, téléphone qui tourne sans cesse, donc
   * aucun moment calme. Le pas et la poussée du saut, ainsi abaissés, ne
   * paraissent plus atteindre le seuil d'atterrissage.
   */
  const biased = (rateHz = 100) => record({ durationS: 60, rateHz, az: walkThenHop, scale: -0.15, tilt: (t) => Math.PI / 6 + 0.4 * t });

  it.each([50, 100, 200])('à %i Hz : un biais de la verticale ne fait pas avaler au vol la marche qui le précède', (hz) => {
    const jumps = jumpsOf(biased(hz));
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].flightS - hop.flightS)).toBeLessThan(0.05);
    expect(jumps[0].takeoffMs - WALL_MS).toBeGreaterThan(29_900);
  });

  it('une durée et une hauteur qui concordent, celles d\'un vol libre (à l\'échelle fausse près)', () => {
    const [only] = jumpsOf(biased());
    expect(Math.abs(only.heightM - hop.heightM)).toBeLessThan(0.07);
    expect(Math.abs(only.heightM - (G * only.flightS ** 2) / 8)).toBeLessThan(0.07);
    expect(only.doubts).toEqual([]);
  });

  it.each([1, 5])('trace à %i Hz : vitesse et longueur du seul vol, pas de la marche', (hz) => {
    const track = Array.from({ length: 60 * hz }, (_, i) => ({ timeMs: WALL_MS + (i * 1000) / hz, smoothedSpeedMs: 3 }));
    const [only] = jumpsOf(biased(), track);
    expect(only.speedMs).toBeCloseTo(3, 6);
    expect(Math.abs(only.lengthM! - 3 * hop.flightS)).toBeLessThan(0.15);
  });

  /**
   * Calme jusqu'à 25 s (l'aller se recale), puis le téléphone tourne sans cesse
   * à 2 rad/s (plus aucun recalage) ; arrêté et penché de 60° dans la dernière seconde,
   * où commence la passe retour. Moyennée à égalité, la verticale serait
   * fausse de 30° à l'heure du saut, et la force horizontale qui accompagne le
   * pas et la poussée y effacerait leur accélération verticale.
   */
  it.each([50, 100, 200])('à %i Hz : une passe de la verticale partie de travers ne fausse pas les bornes du vol', (rateHz) => {
    const leansBack = (t: number) => (t >= 28.9 && t < 29.3) || (t >= 29.5 && t < 30);
    const jumps = jumpsOf(record({
      durationS: 45,
      rateHz,
      az: walkThenHop,
      tilt: (t) => Math.PI / 6 + (t >= 25 ? 2 * (Math.min(t, 44) - 25) : 0),
      ay: (t) => (t >= 44 ? G * Math.tan(Math.PI / 3) : leansBack(t) ? -walkThenHop(t) : 0),
    }));
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].flightS - hop.flightS)).toBeLessThan(0.05);
    expect(Math.abs(jumps[0].heightM - hop.heightM)).toBeLessThan(0.05);
  });
});

describe('sauts : rebonds d\'un saut voisin', () => {
  /** Un saut de 1,2 m à 30 s (vol de 0,99 s). */
  const big = jump(30, Math.sqrt(2 * G * 1.2));
  const smallV0 = Math.sqrt(2 * G * 0.25);
  const smallFlightS = (2 * smallV0) / G;
  /** Appel : petit vol de 0,25 m qui atterrit 1,5 s avant le décollage du saut. */
  const before = jump(30 - 1.5 - smallFlightS, smallV0);
  /** Rebond : petit vol de 0,25 m qui décolle 2 s après l'atterrissage du saut. */
  const after = jump(30 + big.flightS + 2, smallV0);
  const withSatellites = (t: number) => big.az(t) + before.az(t) + after.az(t);

  it.each([50, 100, 200])('à %i Hz : l\'appel et le rebond autour d\'un saut ne sont pas des sauts', (rateHz) => {
    const rec = record({ durationS: 60, rateHz, az: withSatellites });
    const jumps = jumpsOf(rec);
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0].heightM - 1.2)).toBeLessThan(0.07);
    expect(jumps[0].takeoffMs - WALL_MS).toBeGreaterThan(29_900);
    const { satellites } = measureJumps(rec, D);
    expect(satellites).toHaveLength(2);
    for (const s of satellites) expect(Math.abs(s.heightM - 0.25)).toBeLessThan(0.07);
    // Sans la règle, les deux petits vols seraient rangés.
    expect(measureJumps(rec, { ...D, satelliteGapS: 0 }).jumps).toHaveLength(3);
  });

  it('deux sauts de hauteurs comparables à 2 s l\'un de l\'autre restent deux sauts', () => {
    const first = jump(30, Math.sqrt(2 * G * 1));
    const second = jump(30 + first.flightS + 2, Math.sqrt(2 * G * 1));
    const jumps = jumpsOf(record({ durationS: 60, az: (t) => first.az(t) + second.az(t) }));
    expect(jumps).toHaveLength(2);
    for (const j of jumps) expect(Math.abs(j.heightM - 1)).toBeLessThan(0.07);
  });

  it('un petit vol à 6 s d\'un saut est trop loin pour être son rebond', () => {
    const far = jump(30 + big.flightS + 6, smallV0);
    // Seul, le petit vol a la durée et la hauteur à ranger.
    const alone = jumpsOf(record({ durationS: 60, az: far.az }));
    expect(alone).toHaveLength(1);
    expect(Math.abs(alone[0].heightM - 0.25)).toBeLessThan(0.07);
    const rec = record({ durationS: 60, az: (t) => big.az(t) + far.az(t) });
    expect(jumpsOf(rec)).toHaveLength(2);
    expect(measureJumps(rec, D).satellites).toEqual([]);
  });

  it.each([1, 5])('trace à %i Hz : vitesse et longueur du seul saut, pas de ses rebonds', (hz) => {
    const track = Array.from({ length: 60 * hz }, (_, i) => ({ timeMs: WALL_MS + (i * 1000) / hz, smoothedSpeedMs: 6 }));
    const jumps = jumpsOf(record({ durationS: 60, az: withSatellites }), track);
    expect(jumps).toHaveLength(1);
    expect(jumps[0].speedMs).toBeCloseTo(6, 6);
    expect(Math.abs(jumps[0].lengthM! - 6 * big.flightS)).toBeLessThan(0.3);
  });
});

describe('sauts : ce qui n\'en est pas', () => {
  it('ne trouve rien dans 10 min de clapot', () => {
    const rec = record({ durationS: 600, az: chop, noise: 0.3 });
    expect(jumpsOf(rec)).toEqual([]);
    expect(pruneWindows(rec, D)).toEqual([]);
  });

  it('ne trouve rien dans une houle de 1,5 m à 8 s', () => {
    const swell = (t: number) => -0.75 * (2 * Math.PI / 8) ** 2 * Math.sin((2 * Math.PI * t) / 8);
    expect(jumpsOf(record({ durationS: 300, az: (t) => swell(t) + chop(t) * 0.5 }))).toEqual([]);
  });

  /**
   * Chute libre de 0,6 s à 30 s puis réception de 0,3 s, sans la moindre poussée juste avant ; une secousse de 0,35 g,
   * sous le seuil de poussée, la précède de plus d'une seconde.
   */
  const dropWithoutPush = (t: number) => {
    if (t >= 28.5 && t < 28.8) return 0.35 * G;
    if (t >= 30 && t < 30.6) return -G;
    if (t >= 30.6 && t < 30.9) return 2 * G;
    return 0;
  };

  it('ne trouve rien dans une descente sans poussée', () => {
    expect(jumpsOf(record({ durationS: 60, az: dropWithoutPush }))).toEqual([]);
  });

  it('ne trouve rien dans une poussée sans chute libre', () => {
    // Poussée de 0,7 g, puis 1,4 s à −0,15 g seulement (il en faut −0,2), et réception : de quoi compter en hauteur et en durée.
    const j = jump(30, 0.105 * G, 0.15 * G, 0.15, 0.15);
    expect(jumpsOf(record({ durationS: 60, az: j.az }))).toEqual([]);
  });

  it('ne range aucun pompage sur foil (1,5 Hz, ±1,4 m/s)', () => {
    const w = 2 * Math.PI * 1.5;
    const amplitude = 1.4 / w;
    const rec = record({ durationS: 120, az: (t) => -amplitude * w * w * Math.sin(w * t), ay: () => 0.2 * G });
    expect(jumpsOf(rec)).toEqual([]);
    expect(pruneWindows(rec, D)).toEqual([]);
  });
});

describe('sauts : mesures douteuses', () => {
  it('marque un capteur saturé pendant la poussée', () => {
    const j = jump(30, Math.sqrt(2 * G * 1.5), G, 0.05);
    const [only] = jumpsOf(record({ durationS: 60, az: j.az, accelRange: 78.45 }));
    expect(only.doubts).toContain('saturation');
  });

  it('marque un trou dans les mesures autour du vol', () => {
    const j = jump(30, Math.sqrt(2 * G * 1.5));
    const [only] = jumpsOf(record({ durationS: 60, az: j.az, gaps: [[31.5, 31.6]] }));
    expect(only.doubts).toContain('trou');
  });

  it('marque une hauteur au-delà de la parabole (aile qui tire vers le bas)', () => {
    const j = jump(30, 4, 1.3 * G);
    const [only] = jumpsOf(record({ durationS: 60, az: j.az }));
    expect(only.doubts).toContain('parabole');
  });
});

describe('sauts : élagage et trace', () => {
  // Trois sauts, dont un à 5 s du début et deux à 20 s l'un de l'autre.
  const jumps = [jump(5, 4), jump(200, 5), jump(220, 3.5)];
  const motion: Motion = { durationS: 400, az: (t) => jumps.reduce((s, j) => s + j.az(t), 0) + chop(t) * 0.3 };
  // Construit une fois pour les tests du bloc, qui ne font que le lire.
  let recorded: ImuRecording | null = null;
  const recording = (): ImuRecording => (recorded ??= record(motion));

  it('garde chaque saut dans une fenêtre, fenêtres fusionnées et rognées au début', () => {
    const rec = recording();
    const windows = pruneWindows(rec, D);
    expect(windows).toHaveLength(2);
    expect(windows[0][0]).toBe(0);
    expect(windows[1][0]).toBeLessThan(200e6 - 14e6);
    expect(windows[1][1]).toBeGreaterThan(220e6 + 14e6);
    const kept = windows.reduce((s, [a, b]) => s + b - a, 0) / 400e6;
    expect(kept).toBeLessThan(0.3);
  });

  it('donne les mêmes sauts depuis la séance entière et depuis le fichier élagué', async () => {
    const rec = recording();
    const whole = jumpsOf(rec);
    expect(whole).toHaveLength(3);
    const selected = selectImuWindows(rec, pruneWindows(rec, D));
    const pruned = (await decodeImu(await encodeImu(selected.header, selected.series, 1, true)))!;
    expect(pruned.header.windows).toHaveLength(2);
    expect(pruned.series[0].t.length).toBeLessThan(rec.series[0].t.length / 2);
    const fromPruned = jumpsOf(pruned);
    expect(fromPruned).toHaveLength(3);
    fromPruned.forEach((j, k) => {
      expect(Math.abs(j.heightM - whole[k].heightM)).toBeLessThan(0.005);
      expect(Math.abs(j.takeoffMs - whole[k].takeoffMs)).toBeLessThan(1);
    });
  });

  it('tire la vitesse au décollage et la longueur de la trace', () => {
    const track = Array.from({ length: 401 }, (_, s) => ({ timeMs: WALL_MS + s * 1000, smoothedSpeedMs: 8 }));
    const [first] = jumpsOf(recording(), track);
    expect(first.speedMs).toBeCloseTo(8, 6);
    expect(first.lengthM).toBeCloseTo(8 * first.flightS, 3);
    expect(jumpsOf(recording())[0].speedMs).toBeNull();
  });

  for (const hz of [1, 5]) {
    it(`à ${hz} Hz : vitesse lissée au décollage, longueur par la distance cumulée de la trace (Q41, lot 81)`, () => {
      // Vitesse lissée de 6 à 10 m/s en rampe : celle du décollage, interpolée.
      const n = 400 * hz;
      const at = (k: number) => 6 + (4 * k) / n;
      const track = Array.from({ length: n + 1 }, (_, k) => ({ timeMs: WALL_MS + (k * 1000) / hz, smoothedSpeedMs: at(k), speedMs: 99 }));
      const [first] = jumpsOf(recording(), track);
      const kAt = ((first.takeoffMs - WALL_MS) / 1000) * hz;
      expect(first.speedMs).toBeCloseTo(at(kAt), 6);
      // La longueur est l'écart des distances cumulées aux deux bouts : ni plus, ni moins.
      const cum = (ms: number) => {
        const k = ((ms - WALL_MS) / 1000) * hz;
        const k0 = Math.floor(k);
        let d = 0;
        for (let j = 1; j <= k0; j++) d += at(j) / hz;
        return d + (k - k0) * (at(k0 + 1) / hz);
      };
      expect(first.lengthM).toBeCloseTo(cum(first.landingMs) - cum(first.takeoffMs), 6);
    });
  }

  it('une pause de la trace pendant le vol ne compte rien, un trou compte sa distance bornée', () => {
    const base = Array.from({ length: 401 }, (_, s) => ({ timeMs: WALL_MS + s * 1000, smoothedSpeedMs: 8 }));
    const [ref] = jumpsOf(recording(), base);
    const step = Math.floor((ref.takeoffMs - WALL_MS) / 1000) + 1;
    const paused = base.map((p, s) => (s === step ? { ...p, stepM: 0 } : p));
    const [withPause] = jumpsOf(recording(), paused);
    expect(withPause.lengthM).toBeLessThan(ref.lengthM!);
    const holed = base.map((p, s) => (s === step ? { ...p, stepM: 2 } : p));
    const [withHole] = jumpsOf(recording(), holed);
    expect(withHole.lengthM).toBeLessThan(ref.lengthM!);
    expect(withHole.lengthM).toBeGreaterThan(withPause.lengthM!);
  });
});

describe('sauts : élagage du fichier', () => {
  const jumps = [jump(30, 4.5), jump(140, 3.5)];
  const motion: Motion = { durationS: 180, az: (t) => jumps.reduce((s, j) => s + j.az(t), 0) + chop(t) * 0.3 };
  // L'enregistrement et son fichier, construits une fois pour les tests du bloc, qui ne font que les lire.
  let encoded: Promise<Uint8Array> | null = null;
  const wholeFile = (): Promise<Uint8Array> => {
    if (encoded === null) {
      const rec = record(motion);
      encoded = encodeImu(rec.header, rec.series);
    }
    return encoded;
  };

  it('garde les fenêtres des vols, un fichier plus petit, et les mêmes sauts', async () => {
    const whole = await wholeFile();
    const pruned = await pruneImuFile(whole, D);
    expect(pruned.length).toBeLessThan(whole.length / 2);
    const read = (await decodeImu(pruned))!;
    expect(read.header.windows).toHaveLength(2);
    const before = jumpsOf((await decodeImu(whole))!);
    const after = jumpsOf(read);
    expect(after.map((j) => [j.takeoffMs, j.heightM])).toEqual(before.map((j) => [j.takeoffMs, j.heightM]));
  }, 20_000); // Délai explicite : la construction et le codage du fichier dépassaient 5 s sous charge.

  it('rend tel quel un fichier déjà élagué ou illisible', async () => {
    const once = await pruneImuFile(await wholeFile(), D);
    expect(await pruneImuFile(once, D)).toBe(once);
    const junk = new TextEncoder().encode('<gpx></gpx>');
    expect(await pruneImuFile(junk, D)).toBe(junk);
  });
});

describe('sauts sur la carte', () => {
  const at = (...seconds: number[]) => seconds.map((s) => ({ timeMs: WALL_MS + s * 1000 }));

  it('prend le point de trace le plus proche d’un instant', () => {
    const track = at(0, 1, 2, 3, 10);
    expect(trackIndexAtTime(track, WALL_MS + 1400)).toBe(1);
    expect(trackIndexAtTime(track, WALL_MS + 1600)).toBe(2);
    expect(trackIndexAtTime(track, WALL_MS + 8000)).toBe(4);
    expect(trackIndexAtTime(track, WALL_MS - 5000)).toBe(0);
    expect(trackIndexAtTime([], WALL_MS)).toBe(0);
  });

  it('encadre le saut, deux points au moins, même dans un seul intervalle de la trace', () => {
    // À 1 Hz : un vol de 2,3 s à 4,3 s va du point de 4 s à celui de 5 s.
    expect(jumpTrackSpan(at(0, 1, 2, 3, 4, 5, 6), { takeoffMs: WALL_MS + 2300, landingMs: WALL_MS + 4300 }))
      .toEqual({ from: 2, to: 5, start: 2 });
    // Trace clairsemée : tout le vol tient entre deux points.
    expect(jumpTrackSpan(at(0, 10, 20), { takeoffMs: WALL_MS + 12_000, landingMs: WALL_MS + 13_000 }))
      .toEqual({ from: 1, to: 2, start: 1 });
    expect(jumpTrackSpan(at(0), { takeoffMs: WALL_MS, landingMs: WALL_MS + 500 })).toBeNull();
  });
});

describe('jumpDoubtLabel', () => {
  it('dit la borne de la verticale en centimètres, celle du profil', () => {
    expect(jumpDoubtLabel('verticale', { attitudeMaxErrorM: 0.1 })).toBe("verticale incertaine : la hauteur peut s'écarter de plus de 10 cm");
    expect(jumpDoubtLabel('verticale', { attitudeMaxErrorM: 0.15 })).toContain('15 cm');
  });
});

/** Courbe d'un saut et lignes de la courbe, telles que `JumpsPanel` les faisait avant le lot 61 (copie gelée). */
const frozenCurvePoints = (j: SessionJump): Map<number, number> => {
  const points = new Map<number, number>();
  j.curve.heightsM.forEach((h, k) => points.set(Math.round((j.curve.startS + k * j.curve.stepS) * 100), h));
  return points;
};
const frozenCurveRows = (first: SessionJump, second: SessionJump | null, trackIndexAt: (ms: number) => number) => {
  const jumps = second ? [first, second] : [first];
  const points = jumps.map(frozenCurvePoints);
  const instants = [...new Set(points.flatMap((p) => [...p.keys()]))].sort((a, b) => a - b);
  return instants.map((c) => {
    const t = c / 100;
    const owner = points[0].has(c) ? first : second ?? first;
    return { t, premier: points[0].get(c) ?? null, second: points[1]?.get(c) ?? null, index: trackIndexAt(owner.takeoffMs + t * 1000) };
  });
};

/** Saut rangé synthétique : courbe en parabole au pas `stepS`, partie de `startS`. */
const sessionJump = (takeoffMs: number, flightS: number, stepS: number, startS: number): SessionJump => {
  const heightsM: number[] = [];
  for (let t = startS; t <= flightS + 0.5; t += stepS) heightsM.push(Math.round(Math.max(0, 4.9 * t * (flightS - t)) * 100) / 100);
  return {
    takeoffMs, landingMs: takeoffMs + flightS * 1000, flightS, heightM: Math.max(...heightsM), takeoffVerticalMs: 4.9 * flightS,
    speedMs: 8, lengthM: 8 * flightS, doubts: [], curve: { stepS, startS, heightsM },
  };
};

describe('jumpCurveRows, copie gelée de la courbe des sauts', () => {
  /** Trace à 1 Hz et à 5 Hz : point le plus proche d'un instant. */
  for (const hz of [1, 5]) {
    const trackIndexAt = (ms: number) => Math.round(((ms - WALL_MS) / 1000) * hz);
    it(`${hz} Hz : un saut`, () => {
      const one = sessionJump(WALL_MS + 30_000, 1.23, 0.02, -0.3);
      const rows = jumpCurveRows(one, null, trackIndexAt);
      expect(rows).toEqual(frozenCurveRows(one, null, trackIndexAt));
      expect(JSON.stringify(rows)).toBe(JSON.stringify(frozenCurveRows(one, null, trackIndexAt)));
      expect(rows.every((r) => r.second === null)).toBe(true);
    });

    it(`${hz} Hz : deux sauts, pas et durées différents`, () => {
      const a = sessionJump(WALL_MS + 30_000, 1.23, 0.02, -0.3);
      const b = sessionJump(WALL_MS + 95_000, 1.71, 0.05, -0.25);
      for (const [x, y] of [[a, b], [b, a]] as const) {
        const rows = jumpCurveRows(x, y, trackIndexAt);
        expect(rows).toEqual(frozenCurveRows(x, y, trackIndexAt));
        expect(JSON.stringify(rows)).toBe(JSON.stringify(frozenCurveRows(x, y, trackIndexAt)));
      }
    });
  }
});

describe('sauts : capture reprise après une coupure (lot 232)', () => {
  /**
   * Capture coupée de 60 s à 60 s + `holeS`, puis reprise dans le même fichier :
   * un saut de 1 m qui atterrit à 1 s du début du trou, un de 1,5 m qui décolle
   * `afterS` après sa fin. Le téléphone n'est plus tenu pareil à la reprise
   * (penché de 30°, puis de −60°), ni tiré pareil par l'aile.
   */
  const first = jump(56, Math.sqrt(2 * G * 1));
  const resumed = (holeS: number, rateHz = 100, afterS = 2) => {
    const second = jump(60 + holeS + afterS, Math.sqrt(2 * G * 1.5));
    return {
      second,
      rec: record({
        durationS: 120 + holeS, rateHz, gaps: [[60, 60 + holeS]],
        az: (t) => first.az(t) + second.az(t) + chop(t) * 0.3,
        tilt: (t) => (t < 60 ? Math.PI / 6 : -Math.PI / 3),
        ay: (t) => (t < 60 ? 0.2 * G : 0.1 * G),
      }),
    };
  };

  it.each([100, 200])('à %i Hz : sauts juste avant et juste après un trou de 20 s, la verticale ne se calcule pas à travers', (rateHz) => {
    const { rec } = resumed(20, rateHz);
    const jumps = jumpsOf(rec);
    expect(jumps).toHaveLength(2);
    expect(Math.abs(jumps[0].heightM - 1)).toBeLessThan(0.05);
    expect(Math.abs(jumps[1].heightM - 1.5)).toBeLessThan(0.05);
    // Calculée à travers le trou, la verticale d'avant fausse le second saut.
    const across = measureJumps(rec, { ...D, captureBreakS: Infinity }).jumps;
    expect(across).toHaveLength(2);
    expect(Math.abs(across[1].heightM - 1.5)).toBeGreaterThan(0.1);
  });

  it('fenêtres de part et d\'autre du trou, jamais à travers, et les mêmes sauts depuis le fichier élagué', async () => {
    const { rec } = resumed(20);
    const windows = pruneWindows(rec, D);
    expect(windows).toHaveLength(2);
    expect(windows[0][1]).toBeLessThanOrEqual(60e6);
    expect(windows[1][0]).toBeGreaterThanOrEqual(80e6);
    const selected = selectImuWindows(rec, windows);
    const pruned = (await decodeImu(await encodeImu(selected.header, selected.series, 1, true)))!;
    const whole = jumpsOf(rec);
    const fromPruned = jumpsOf(pruned);
    expect(fromPruned).toHaveLength(2);
    fromPruned.forEach((j, k) => expect(Math.abs(j.heightM - whole[k].heightM)).toBeLessThan(0.005));
  });

  it('trou de 10 min : les sauts de part et d\'autre, aucun dans le trou, les mêmes à 100 et 200 Hz', () => {
    const [at100, at200] = [100, 200].map((rateHz) => jumpsOf(resumed(600, rateHz).rec));
    for (const jumps of [at100, at200]) {
      expect(jumps).toHaveLength(2);
      expect(jumps.some((j) => j.takeoffMs > WALL_MS + 60_000 && j.takeoffMs < WALL_MS + 660_000)).toBe(false);
      expect(Math.abs(jumps[0].heightM - 1)).toBeLessThan(0.05);
      expect(Math.abs(jumps[1].heightM - 1.5)).toBeLessThan(0.05);
    }
    at200.forEach((j, k) => expect(Math.abs(j.heightM - at100[k].heightM)).toBeLessThan(0.03));
  });

  it.each([1, 5])('trace à %i Hz, sans trou : vitesse et longueur de chaque saut, de part et d\'autre du trou de la capture', (hz) => {
    const { rec, second } = resumed(600);
    // La trace GPS continue pendant la coupure de la capture : 4 m/s avant, 6 m/s après.
    const speed = (t: number) => (t < 300 ? 4 : 6);
    const track = Array.from({ length: 720 * hz }, (_, i) => ({ timeMs: WALL_MS + (i * 1000) / hz, smoothedSpeedMs: speed(i / hz) }));
    const jumps = jumpsOf(rec, track);
    expect(jumps).toHaveLength(2);
    expect(jumps[0].speedMs).toBeCloseTo(4, 6);
    expect(jumps[1].speedMs).toBeCloseTo(6, 6);
    expect(Math.abs(jumps[0].lengthM! - 4 * first.flightS)).toBeLessThan(0.3);
    expect(Math.abs(jumps[1].lengthM! - 6 * second.flightS)).toBeLessThan(0.3);
  });

  it('sans trou : les mêmes fenêtres et les mêmes sauts que la capture d\'un seul morceau', () => {
    const j = jump(30, 4);
    const rec = record({ durationS: 400, az: (t) => j.az(t) + chop(t) * 0.3 });
    expect(pruneWindows(rec, D)).toEqual(pruneWindows(rec, { ...D, captureBreakS: Infinity }));
    expect(jumpsOf(rec)).toEqual(measureJumps(rec, { ...D, captureBreakS: Infinity }).jumps);
  });
});
