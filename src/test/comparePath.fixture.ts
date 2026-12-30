import { bracketIndex } from '../core/search';
import type { ComparePath } from '../core/pathGrid';
import { at, T0 } from './geo.fixture';
import { gaussOf, seededRandom } from './sailing.fixture';

/**
 * Sorties d'essai de la comparaison (élément 388) : un chemin suivi à une allure et avec des arrêts connus, enregistré à
 * une cadence donnée, puis ramené au pas de `ComparePath`. Le vrai temps à chaque mètre reste connu (`trueTimeAt`).
 */

/** Est puis nord, en mètres autour de l'origine. */
export type Vertex = [number, number];

export interface Walk {
  /** Secondes entre deux positions : 1 à 1 Hz, 0,2 à 5 Hz. */
  everyS?: number;
  /** Allure en m/s, fixe ou selon les mètres parcourus. */
  speedMs?: number | ((alongM: number) => number);
  /** Arrêts : à quel mètre, combien de secondes ; `paused`, l'enregistrement est en pause (aucune position pendant l'arrêt). */
  stops?: { atM: number; s: number; paused?: boolean }[];
  /** Écart type du bruit de position, qui dérive lentement comme celui d'un GPS, en mètres. */
  noiseM?: number;
  seed?: number;
  /** Heure de départ, en secondes après `T0`. */
  startS?: number;
  ele?: (alongM: number) => number;
  hr?: (alongM: number) => number;
  stepM?: number;
}

export interface WalkedPath {
  path: ComparePath;
  /** Vrai temps écoulé à `alongM` mètres du départ, arrêts d'avant compris. */
  trueTimeAt: (alongM: number) => number;
  lengthM: number;
}

/** Valeur interpolée de `ys` à l'abscisse `x` de `xs`, croissante. */
const lerpAt = (xs: readonly number[], ys: readonly number[], x: number): number => {
  // Premier passage à `x` : devant un arrêt, l'heure d'arrivée et non celle du départ.
  const k = bracketIndex(xs.length, (i) => xs[i] < x);
  const span = xs[k + 1] - xs[k];
  return span > 0 ? ys[k] + ((ys[k + 1] - ys[k]) * (x - xs[k])) / span : ys[k];
};

/** Suit `vertices` et rend la sortie ramenée à un pas fixe. */
export const walk = (vertices: readonly Vertex[], options: Walk = {}): WalkedPath => {
  const { everyS = 1, speedMs = 3, stops = [], noiseM = 0, seed = 1, startS = 0, ele, hr, stepM = 10 } = options;
  const cornerM = [0];
  for (let i = 1; i < vertices.length; i++) cornerM.push(cornerM[i - 1] + Math.hypot(vertices[i][0] - vertices[i - 1][0], vertices[i][1] - vertices[i - 1][1]));
  const lengthM = cornerM[cornerM.length - 1];
  const speedAt = typeof speedMs === 'number' ? () => speedMs : speedMs;

  // Vrai temps, tous les demi-mètres, hors arrêts.
  const metres: number[] = [0];
  const seconds: number[] = [0];
  while (metres[metres.length - 1] < lengthM) {
    const m = metres[metres.length - 1];
    const next = Math.min(lengthM, m + 0.5);
    metres.push(next);
    seconds.push(seconds[seconds.length - 1] + (next - m) / speedAt((m + next) / 2));
  }
  const trueTimeAt = (alongM: number) => lerpAt(metres, seconds, alongM) + stops.reduce((sum, s) => sum + (s.atM < alongM ? s.s : 0), 0);

  /** Mètres parcourus à l'instant `t`, et l'arrêt en cours. */
  const alongAt = (t: number): { m: number; stop?: { paused?: boolean } } => {
    let moved = t;
    for (const s of [...stops].sort((a, b) => a.atM - b.atM)) {
      const reached = lerpAt(metres, seconds, s.atM);
      if (moved <= reached) break;
      if (moved < reached + s.s) return { m: s.atM, stop: s };
      moved -= s.s;
    }
    return { m: lerpAt(seconds, metres, moved) };
  };

  const gauss = gaussOf(seededRandom(seed));
  const keep = 0.95 ** everyS;
  const fresh = Math.sqrt(1 - keep * keep) * noiseM;
  const totalS = trueTimeAt(lengthM);
  const fix = { t: [] as number[], m: [] as number[], lat: [] as number[], lon: [] as number[], stop: [] as number[] };
  let [driftE, driftN] = [0, 0];
  for (let k = 0; k * everyS < totalS + everyS; k++) {
    const t = Math.min(totalS, k * everyS);
    const { m, stop } = alongAt(t);
    driftE = keep * driftE + fresh * gauss();
    driftN = keep * driftN + fresh * gauss();
    if (stop?.paused) continue;
    const p = at(lerpAt(cornerM, vertices.map((v) => v[0]), m) + driftE, lerpAt(cornerM, vertices.map((v) => v[1]), m) + driftN);
    const last = fix.t.length - 1;
    // À l'arrêt : un pas parcouru à moins de 0,5 m/s, comme le masque d'activité de l'application.
    const still = last >= 0 && m - fix.m[last] < 0.5 * (t - fix.t[last]);
    fix.stop.push(last < 0 ? 0 : fix.stop[last] + (still ? t - fix.t[last] : 0));
    fix.t.push(t);
    fix.m.push(m);
    fix.lat.push(p.lat);
    fix.lon.push(p.lon);
  }

  const cells = Array.from({ length: Math.floor(lengthM / stepM) + 1 }, (_, i) => i * stepM);
  const column = (of: (m: number) => number) => Float64Array.from(cells, of);
  return {
    path: {
      startMs: T0 + startS * 1000,
      endMs: T0 + (startS + totalS) * 1000,
      stepM,
      lat: column((m) => lerpAt(fix.m, fix.lat, m)),
      lon: column((m) => lerpAt(fix.m, fix.lon, m)),
      tS: column((m) => lerpAt(fix.m, fix.t, m)),
      stopS: column((m) => lerpAt(fix.m, fix.stop, m)),
      ele: column(ele ?? (() => NaN)),
      hr: column(hr ?? (() => NaN)),
    },
    trueTimeAt,
    lengthM,
  };
};

/** Chemin sinueux vers l'est, de `fromE` à `toE` : des virages larges, comme une route. */
export const winding = (fromE: number, toE: number): Vertex[] =>
  Array.from({ length: Math.round((toE - fromE) / 10) + 1 }, (_, i) => [fromE + i * 10, 60 * Math.sin((fromE + i * 10) / 150)]);
