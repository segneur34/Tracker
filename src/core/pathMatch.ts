import { haversineDistance, planeProjection, type PlanePoint } from './geo';
import type { ComparePath } from './pathGrid';
import type { LatLon } from './types';

/**
 * Comparaison de sorties (élément 388), partie géométrique : les morceaux de chemin qu'une autre sortie refait dans le
 * même sens et dans l'ordre (`pathRuns`), l'instant où une sortie franchit une porte (`gateCrossing`), le temps entre
 * deux portes (`runTime`). Une porte est une ligne en travers du chemin, la même pour toutes les sorties : jamais « à
 * moins de 25 m du bout », qui fait gagner ou perdre plusieurs secondes. Pur ; mètres et secondes.
 */

/** Seuils de la comparaison, par calcul (`SportProfile.compare`). Des précisions de mesure, pas des réglages. */
export interface CompareProfile {
  /** Pas de la trace rangée (`ComparePath.stepM`), en mètres. */
  stepM: number;
  match: {
    /** Écart au plus entre deux passages au même endroit, en mètres. */
    corridorM: number;
    /** Cosinus au moins de l'angle entre les deux directions : le sens inverse et une rue en travers n'en sont pas. */
    minCos: number;
    /** Détour ou écart au plus qui ne coupe pas un morceau, en mètres. */
    maxGapM: number;
    /** Demi-longueur sur laquelle se lit la direction, en mètres. */
    headingHalfM: number;
    /** Avance au plus de l'autre sortie quand celle de départ avance d'une case, en mètres. */
    leadM: number;
    /** Avance au moins de l'autre sortie sur un morceau, en part de sa plus petite longueur : elle n'y fait pas du sur-place. */
    minAdvanceShare: number;
  };
  lengths: {
    /** Morceau commun d'un trait au moins pour qu'une sortie soit proposée, en mètres. */
    neighbourM: number;
    /** Section au moins, en mètres. */
    sectionM: number;
    /** Section tracée par l'utilisateur au moins, en mètres. */
    drawnM: number;
    /** Longueur vers laquelle une longue section est coupée, en mètres. */
    splitM: number;
  };
  climb: {
    /** Montée au moins, en mètres. */
    minGainM: number;
    /** Longueur au moins, en mètres. */
    minLengthM: number;
    /** Pente du plat, en fraction : le pied et le sommet sont là où la montée la dépasse. */
    flatGrade: number;
    /** Descente qui finit une montée, en mètres. */
    reversalM: number;
    /** Plus petit dénivelé compté dans les mètres montés d'une section, en mètres. */
    countedGainM: number;
  };
  gate: {
    /** Écart de côté au plus entre la porte et la sortie qui la franchit, en mètres. */
    maxSideM: number;
    /**
     * Franchissement cherché de part et d'autre de la case attendue, en mètres. Plus loin, une sortie qui arrive par le
     * côté passerait la porte avant d'être sur le chemin : jusqu'à 15 s de trop sur une même côte à 40 m.
     */
    searchM: number;
    /** Recul au plus d'une porte que toutes les sorties ne franchissent pas, en mètres… */
    maxShiftM: number;
    /** …et en part de la longueur de la section. */
    maxShiftShare: number;
    /**
     * Distance à vol d'oiseau au moins autour d'une porte, en part du chemin parcouru sur la longueur où se lit la
     * direction : 1 en ligne droite, 0,7 dans un angle droit, presque 0 sur un demi-tour. Sous cette part, pas de porte :
     * elle serait en biais, et deux sorties de même allure n'y passeraient pas au même temps.
     */
    minStraightness: number;
    /** Arrêt qui interdit une porte, en secondes… */
    stopS: number;
    /** …à moins de cette distance, en mètres : le GPS ne dit pas de quel côté de la porte on s'est arrêté. */
    stopClearM: number;
  };
  /** Part du temps d'une section où la FC doit être connue pour en donner la moyenne. */
  hrMinShare: number;
  display: {
    /** Arrêt écrit sous le temps à partir de, en secondes. */
    stopS: number;
    /** « Pareil » sous cet écart, en secondes. */
    sameS: number;
    /** Écart montré sans être mis en avant sous cette durée, en secondes. */
    smallS: number;
  };
}

/** Un chemin seul, sans temps : ce qu'il faut pour chercher qui y passe. Une sortie entière en est un. */
export type PathLine = Pick<ComparePath, 'stepM' | 'lat' | 'lon'>;

/** Morceau `[i0, i1]` d'un chemin refait par un autre ; `map[i - i0]` : la case de l'autre à la case `i`. */
export interface PathRun {
  i0: number;
  i1: number;
  map: Int32Array;
}

/** Morceau `[from, to]` d'un chemin, bouts compris, sans son temps. */
export const slicePath = (path: PathLine, from: number, to: number): PathLine =>
  ({ stepM: path.stepM, lat: path.lat.slice(from, to + 1), lon: path.lon.slice(from, to + 1) });

const lastOf = (values: ArrayLike<number>): number => values[values.length - 1];

/** Nombre de cases d'une longueur, au moins une. */
const cellsOf = (meters: number, stepM: number): number => Math.max(1, Math.round(meters / stepM));

/** Direction (vecteur unitaire, est puis nord) du chemin à la case `i`, lue de part et d'autre. */
const headingAt = (points: readonly PlanePoint[], i: number, half: number): PlanePoint => {
  const a = points[Math.max(0, i - half)];
  const b = points[Math.min(points.length - 1, i + half)];
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};

type Plane = (p: LatLon) => PlanePoint;

const flatten = (path: PathLine, to: Plane): PlanePoint[] => Array.from(path.lat, (lat, i) => to({ lat, lon: path.lon[i] }));

const headingsOf = (points: readonly PlanePoint[], stepM: number, rules: CompareProfile): PlanePoint[] =>
  points.map((_, i) => headingAt(points, i, cellsOf(rules.match.headingHalfM, stepM)));

/** Les deux chemins ont-ils une chance de se toucher ? Écarte presque toutes les paires avant tout appariement. */
const boxesTouch = (a: readonly PlanePoint[], b: readonly PlanePoint[], marginM: number): boolean => {
  const box = (points: readonly PlanePoint[]) => {
    const r = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const { x, y } of points) {
      if (x < r.minX) r.minX = x;
      if (x > r.maxX) r.maxX = x;
      if (y < r.minY) r.minY = y;
      if (y > r.maxY) r.maxY = y;
    }
    return r;
  };
  const [p, q] = [box(a), box(b)];
  return p.minX <= q.maxX + marginM && q.minX <= p.maxX + marginM && p.minY <= q.maxY + marginM && q.minY <= p.maxY + marginM;
};

/** Cases d'un chemin rangées par carré de `sizeM`, pour trouver celles qui entourent un point. */
const squaresOf = (points: readonly PlanePoint[], sizeM: number): ((p: PlanePoint) => number[]) => {
  // Le rang nord-sud tient dans ±2^19 carrés : la clé est sans collision sur toute la Terre.
  const keyOf = (col: number, row: number) => col * 2 ** 20 + row;
  const squares = new Map<number, number[]>();
  points.forEach(({ x, y }, j) => {
    const key = keyOf(Math.floor(x / sizeM), Math.floor(y / sizeM));
    const held = squares.get(key);
    if (held) held.push(j);
    else squares.set(key, [j]);
  });
  return ({ x, y }) => {
    const [col, row] = [Math.floor(x / sizeM), Math.floor(y / sizeM)];
    const around: number[] = [];
    for (let c = col - 1; c <= col + 1; c++) for (let r = row - 1; r <= row + 1; r++) around.push(...(squares.get(keyOf(c, r)) ?? []));
    return around;
  };
};

/**
 * Morceaux de `a` que `b` refait dans le même sens et dans l'ordre, d'au moins `minRunM` mètres, rangés le long de `a`.
 * Deux passages de `b` au même endroit donnent deux morceaux. Deux suites qui finissent à la même case n'en font qu'une,
 * la plus longue : ressortir du rond de départ puis y rentrer ne fait pas compter la même montée deux fois.
 */
export const pathRuns = (a: PathLine, b: PathLine, rules: CompareProfile, minRunM = rules.lengths.sectionM): PathRun[] => {
  const { corridorM, minCos, maxGapM, leadM, minAdvanceShare } = rules.match;
  if (a.lat.length < 2 || b.lat.length < 2) return [];
  const { to } = planeProjection(a.lat[0], { lat: a.lat[0], lon: a.lon[0] });
  const [pa, pb] = [flatten(a, to), flatten(b, to)];
  if (!boxesTouch(pa, pb, corridorM)) return [];
  const [ha, hb] = [headingsOf(pa, a.stepM, rules), headingsOf(pb, b.stepM, rules)];

  const distance = (i: number, j: number) => Math.hypot(pa[i].x - pb[j].x, pa[i].y - pb[j].y);
  const sameWay = (i: number, j: number) => ha[i].x * hb[j].x + ha[i].y * hb[j].y >= minCos;
  const gapA = Math.floor(maxGapM / a.stepM);
  const gapB = cellsOf(maxGapM, b.stepM);

  /** Suit `b` le long de `a` depuis un couple de cases, jusqu'à un trou trop long. */
  const follow = (i0: number, j0: number): PathRun => {
    const map = [j0];
    let j = j0;
    let missed = 0;
    for (let i = i0 + 1; i < pa.length; i++) {
      // Après un trou, l'autre peut avoir pris jusqu'à deux fois sa longueur.
      const reach = Math.min(pb.length - 1, j + cellsOf(leadM + 2 * missed * a.stepM, b.stepM));
      let best = -1;
      let bestM = corridorM;
      for (let q = j; q <= reach; q++) {
        const d = distance(i, q);
        if (d <= bestM && sameWay(i, q) && (best < 0 || d < bestM)) {
          best = q;
          bestM = d;
        }
      }
      if (best < 0) {
        if (++missed > gapA) break;
        continue;
      }
      for (let m = 1; m <= missed; m++) map.push(Math.round(j + ((best - j) * m) / (missed + 1)));
      map.push(best);
      j = best;
      missed = 0;
    }
    return { i0, i1: i0 + map.length - 1, map: Int32Array.from(map) };
  };

  const around = squaresOf(pb, corridorM);
  /** Couples de cases déjà suivis : un départ voisin d'un morceau trouvé rendrait le même. */
  const seen = new Set<number>();
  const found: PathRun[] = [];
  for (let i = 0; i < pa.length; i++) {
    const starts = around(pa[i]).filter((j) => distance(i, j) <= corridorM && sameWay(i, j)).sort((p, q) => distance(i, p) - distance(i, q));
    for (const j of starts) {
      if (seen.has(i * pb.length + j)) continue;
      const run = follow(i, j);
      run.map.forEach((q, k) => {
        for (let r = Math.max(0, q - gapB); r <= Math.min(pb.length - 1, q + gapB); r++) seen.add((run.i0 + k) * pb.length + r);
      });
      const longEnough = (run.i1 - run.i0) * a.stepM >= minRunM && (lastOf(run.map) - run.map[0]) * b.stepM >= minRunM * minAdvanceShare;
      if (longEnough) found.push(run);
    }
  }

  // Même passage : les deux suites sont au même endroit de `b` à leur dernière case commune ; elles ne se quittent plus.
  const samePassage = (r: PathRun, k: PathRun): boolean => {
    const end = Math.min(r.i1, k.i1);
    return end >= Math.max(r.i0, k.i0) && Math.abs(r.map[end - r.i0] - k.map[end - k.i0]) <= gapB;
  };
  const kept: PathRun[] = [];
  for (const run of found.sort((r, k) => k.i1 - k.i0 - (r.i1 - r.i0))) if (!kept.some((k) => samePassage(run, k))) kept.push(run);
  return kept.sort((r, k) => r.i0 - k.i0 || r.map[0] - k.map[0]);
};

/** Porte : une ligne en travers du chemin, en un point et dans un sens (vecteur unitaire, est puis nord). */
export interface PathGate extends LatLon {
  headingX: number;
  headingY: number;
}

/** Porte posée sur la case `i` d'un chemin, en travers de sa direction. */
export const gateAt = (line: PathLine, i: number, rules: CompareProfile): PathGate => {
  const half = cellsOf(rules.match.headingHalfM, line.stepM);
  const { to } = planeProjection(line.lat[i], { lat: line.lat[i], lon: line.lon[i] });
  // Seules les cases qui donnent la direction sont projetées.
  const near = slicePath(line, Math.max(0, i - half), Math.min(line.lat.length - 1, i + half));
  const { x, y } = headingAt(flatten(near, to), i - Math.max(0, i - half), half);
  return { lat: line.lat[i], lon: line.lon[i], headingX: x, headingY: y };
};

/**
 * Vrai si le chemin avance assez droit à la case `i` pour qu'une porte s'y pose : sur un demi-tour, sa direction n'est
 * que l'écart entre l'aller et le retour, et la porte se retrouve presque le long du chemin.
 */
export const straightAt = (line: PathLine, i: number, rules: CompareProfile): boolean => {
  const half = cellsOf(rules.match.headingHalfM, line.stepM);
  const [from, to] = [Math.max(0, i - half), Math.min(line.lat.length - 1, i + half)];
  const chordM = haversineDistance(line.lat[from], line.lon[from], line.lat[to], line.lon[to]);
  return chordM >= rules.gate.minStraightness * (to - from) * line.stepM;
};

/** Franchissement d'une porte : temps écoulé et temps d'arrêt depuis le départ, et place sur la trace, en cases. */
export interface GateCrossing {
  tS: number;
  stopS: number;
  at: number;
}

/** Valeur d'une colonne à la place `at`, entre deux cases. */
const columnAt = (values: Float64Array, at: number): number => {
  const k = Math.min(values.length - 2, Math.floor(at));
  return k < 0 ? values[0] : values[k] + (at - k) * (values[k + 1] - values[k]);
};

/** Passage d'une sortie à la place `at` (en cases) de sa propre trace. */
export const crossingAt = (path: ComparePath, at: number): GateCrossing => ({ tS: columnAt(path.tS, at), stopS: columnAt(path.stopS, at), at });

/**
 * Franchissement de `gate` par `path`, dans son sens, près de la case `near` ; `null` s'il n'y en a pas, ou trop de
 * côté. Le temps est pris entre les deux cases qui encadrent la porte. De plusieurs, le plus proche de `near` et de la porte.
 */
export const gateCrossing = (path: ComparePath, gate: PathGate, near: number, rules: CompareProfile): GateCrossing | null => {
  const { to } = planeProjection(gate.lat, gate);
  const reach = cellsOf(rules.gate.searchM, path.stepM);
  const from = Math.max(0, near - reach);
  const points = flatten(slicePath(path, from, Math.min(path.lat.length - 1, near + reach)), to);
  const along = (p: PlanePoint) => p.x * gate.headingX + p.y * gate.headingY;
  let best: { at: number; costM: number } | null = null;
  for (let k = 1; k < points.length; k++) {
    const [p, q] = [points[k - 1], points[k]];
    const [before, after] = [along(p), along(q)];
    // Une trace qui part de la porte même la franchit à sa première case.
    if (!(after >= 0 && (before < 0 || (before === 0 && from + k === 1)))) continue;
    const f = after > before ? -before / (after - before) : 0;
    const sideM = Math.hypot(p.x + f * (q.x - p.x), p.y + f * (q.y - p.y));
    if (sideM > rules.gate.maxSideM) continue;
    const at = from + k - 1 + f;
    const costM = Math.abs(at - near) * path.stepM + sideM;
    if (!best || costM < best.costM) best = { at, costM };
  }
  return best && crossingAt(path, best.at);
};

/** Vrai si la sortie s'est arrêtée près de la place `at` de sa trace : aucune porte ne s'y pose. */
export const stoppedNear = (path: ComparePath, at: number, rules: CompareProfile): boolean => {
  const clear = rules.gate.stopClearM / path.stepM;
  const last = path.stopS.length - 1;
  return path.stopS[Math.min(last, Math.ceil(at + clear))] - path.stopS[Math.max(0, Math.floor(at - clear))] >= rules.gate.stopS;
};

/** Temps d'une sortie entre deux portes. */
export interface SectionTime {
  /** Temps d'horloge, arrêts compris, en secondes. */
  clockS: number;
  /** Part passée à l'arrêt, en secondes. */
  stopS: number;
  /** FC moyenne, pondérée par le temps ; `null` si elle manque sur une trop grande part. */
  hrBpm: number | null;
}

/** Temps, arrêt et FC moyenne de `path` entre deux franchissements ; `null` s'ils ne se suivent pas. */
export const runTime = (path: ComparePath, start: GateCrossing, end: GateCrossing, rules: CompareProfile): SectionTime | null => {
  const clockS = end.tS - start.tS;
  if (!(clockS > 0)) return null;
  let heldS = 0;
  let beats = 0;
  for (let k = Math.floor(start.at); k < end.at && k + 1 < path.hr.length; k++) {
    const known = [path.hr[k], path.hr[k + 1]].filter((v) => !Number.isNaN(v));
    if (known.length === 0) continue;
    const seconds = columnAt(path.tS, Math.min(end.at, k + 1)) - columnAt(path.tS, Math.max(start.at, k));
    heldS += seconds;
    beats += (seconds * known.reduce((sum, v) => sum + v, 0)) / known.length;
  }
  return {
    clockS,
    stopS: Math.max(0, end.stopS - start.stopS),
    hrBpm: heldS > 0 && heldS >= rules.hrMinShare * clockS ? beats / heldS : null,
  };
};
