import { cumulativeElevation, forEachClimb } from '../core/elevation';
import type { ComparePath } from '../core/pathGrid';
import {
  crossingAt, gateAt, gateCrossing, pathRuns, runTime, stoppedNear, straightAt,
  type CompareProfile, type GateCrossing, type PathLine, type PathRun, type SectionTime,
} from '../core/pathMatch';
import { spansOverlap } from './watchIntake';

/**
 * Sorties comparées entre elles (élément 388) : celles qui partagent du chemin avec une sortie (`neighboursOf`), le
 * tableau d'une sortie face à d'autres, section par section (`compareTable`), et tous les passages sur une section
 * tracée (`passagesOn`). Une section a les mêmes portes pour toutes les sorties, jamais posées près d'un arrêt. Deux
 * fichiers de la même sortie (mêmes heures) ne sont jamais comparés entre eux. Pur ; mètres et secondes.
 */

/** Morceau d'une sortie, en cases, bouts compris. */
interface Span {
  i0: number;
  i1: number;
}

// ---------- Sorties voisines ----------

/** Une sortie qui partage du chemin avec celle de départ. */
export interface Neighbour {
  /** Son rang dans la liste donnée. */
  index: number;
  /** Mètres de la sortie de départ qu'elle refait dans le même sens. */
  sharedM: number;
}

/**
 * Rangs des sorties à comparer : deux fichiers de la même sortie n'en font qu'une, la trace la plus longue (à égalité, la
 * première). `base` : la sortie de départ, dont l'autre fichier est écarté aussi.
 */
const withoutTwins = (paths: readonly ComparePath[], base?: ComparePath): number[] => {
  const kept: number[] = [];
  const longestFirst = paths.map((_, i) => i).sort((i, j) => paths[j].tS.length - paths[i].tS.length || i - j);
  for (const i of longestFirst) {
    if (base && (paths[i] === base || spansOverlap(paths[i], base))) continue;
    if (!kept.some((k) => spansOverlap(paths[i], paths[k]))) kept.push(i);
  }
  return kept.sort((i, j) => i - j);
};

/** Vrai pour chaque case de la sortie de départ que ces morceaux couvrent. */
const coveredCells = (cells: number, runs: readonly PathRun[]): boolean[] => {
  const covered = new Array<boolean>(cells).fill(false);
  for (const { i0, i1 } of runs) covered.fill(true, i0, i1 + 1);
  return covered;
};

/** Mètres couverts : les pas dont les deux bouts le sont. */
const coveredM = (covered: readonly boolean[], stepM: number): number =>
  stepM * covered.reduce((n, held, i) => n + (held && i > 0 && covered[i - 1] ? 1 : 0), 0);

const closestFirst = (a: Neighbour, b: Neighbour): number => b.sharedM - a.sharedM || a.index - b.index;

/**
 * Sorties qui refont au moins `neighbourM`d'un trait de `base`, dans le même sens, la plus proche d'abord. Une sortie
 * d'ailleurs s'écarte sur sa seule emprise ; une longue liste se cherche par tranches (`neighboursBySlices`).
 */
export const neighboursOf = (base: ComparePath, candidates: readonly ComparePath[], rules: CompareProfile): Neighbour[] =>
  withoutTwins(candidates, base)
    .flatMap((index) => {
      const runs = pathRuns(base, candidates[index], rules);
      if (!runs.some((r) => (r.i1 - r.i0) * base.stepM >= rules.lengths.neighbourM)) return [];
      return [{ index, sharedM: coveredM(coveredCells(base.lat.length, runs), base.stepM) }];
    })
    .sort(closestFirst);

/** Rangs des sorties par tranches d'au moins `size` (la dernière à part) ; celles aux mêmes heures restent ensemble, `neighboursOf` n'en gardant qu'une. */
const slicesOf = (paths: readonly ComparePath[], size: number): number[][] => {
  const slices: number[][] = [];
  let untilMs = -Infinity;
  for (const i of paths.map((_, k) => k).sort((a, b) => paths[a].startMs - paths[b].startMs || a - b)) {
    const slice = slices[slices.length - 1];
    if (!slice || (slice.length >= size && paths[i].startMs >= untilMs)) slices.push([i]);
    else slice.push(i);
    untilMs = Math.max(untilMs, paths[i].endMs);
  }
  // Dans l'ordre de la liste : de deux fichiers de même longueur, `withoutTwins` garde le premier.
  return slices.map((slice) => slice.sort((a, b) => a - b));
};

export interface SliceOptions {
  /** Sorties cherchées d'un trait. */
  size: number;
  /** Rend la main à l'affichage entre deux tranches. */
  breathe(): Promise<void>;
  /** Vrai quand le résultat ne sert plus (autre sortie de départ, écran fermé). */
  isCancelled(): boolean;
}

/** `neighboursOf` sans figer l'écran, le même résultat ; `null` si la recherche est abandonnée en route. */
export const neighboursBySlices = async (
  base: ComparePath, candidates: readonly ComparePath[], rules: CompareProfile, { size, breathe, isCancelled }: SliceOptions
): Promise<Neighbour[] | null> => {
  const found: Neighbour[] = [];
  for (const slice of slicesOf(candidates, size)) {
    await breathe();
    if (isCancelled()) return null;
    for (const { index, sharedM } of neighboursOf(base, slice.map((i) => candidates[i]), rules)) found.push({ index: slice[index], sharedM });
  }
  return found.sort(closestFirst);
};

// ---------- Tableau d'une sortie face à d'autres ----------

export interface CompareSection {
  /** Début et fin le long de la sortie de départ, en mètres. */
  fromM: number;
  toM: number;
  /** Mètres montés par la sortie de départ ; `null` sans altitude. */
  gainM: number | null;
  /** Section faite surtout d'une montée. */
  climb: boolean;
  /** La sortie de départ, puis les autres dans leur ordre ; `null` pour celle qui n'y est pas passée. */
  cells: (SectionTime | null)[];
}

export interface CompareTable {
  sections: CompareSection[];
  /** Mètres de la sortie de départ qu'aucune autre n'a faits. */
  aloneM: number;
}

/**
 * Passage de l'autre sortie retenu à chaque case de celle de départ (`runs`, de `pathRuns`), quand elle y est passée
 * plusieurs fois. Les deux sorties avancent ensemble : la suite de passages qui couvre le plus de chemin dans l'ordre des
 * deux, le premier passage à couverture égale (deux tours face à deux tours : premier avec premier). Ce qui reste, un tour
 * de plus, prend le passage le plus long.
 */
const chosenRuns = (cells: number, runs: readonly PathRun[], stepM: number, rules: CompareProfile): (PathRun | null)[] => {
  const picked = new Array<PathRun | null>(cells).fill(null);
  if (runs.length === 0) return picked;
  const sameCover = rules.match.maxGapM / stepM;
  const startOf = (r: PathRun) => r.map[0];
  const endOf = (r: PathRun) => r.map[r.map.length - 1];

  // Meilleure suite finissant par chaque morceau : cases couvertes et morceau d'avant.
  const cover: number[] = [];
  const previous: number[] = [];
  const bestOf = (ranks: number[]): number => {
    const most = Math.max(...ranks.map((k) => cover[k]));
    return ranks.filter((k) => cover[k] >= most - sameCover).reduce((a, b) => (endOf(runs[b]) < endOf(runs[a]) ? b : a));
  };
  runs.forEach((run, k) => {
    const before = runs.flatMap((p, q) =>
      (q < k && p.i0 < run.i0 && p.i1 < run.i1 && startOf(p) < startOf(run) && endOf(p) < endOf(run) ? [q] : []));
    previous[k] = before.length > 0 ? bestOf(before) : -1;
    cover[k] = previous[k] < 0 ? run.i1 - run.i0 + 1 : cover[previous[k]] + run.i1 - Math.max(run.i0 - 1, runs[previous[k]].i1);
  });
  const chain: PathRun[] = [];
  for (let k = bestOf(runs.map((_, i) => i)); k >= 0; k = previous[k]) chain.unshift(runs[k]);
  for (const run of chain) for (let i = run.i0; i <= run.i1; i++) picked[i] ??= run;

  // Le reste, seulement là où il fait une section à lui seul.
  const least = rules.lengths.sectionM / stepM;
  for (const run of runs.filter((r) => !chain.includes(r)).sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0))) {
    for (let i = run.i0; i <= run.i1; i++) {
      let end = i;
      while (end <= run.i1 && !picked[end]) end++;
      if (end - 1 - i >= least) picked.fill(run, i, end);
      i = end;
    }
  }
  return picked;
};

/**
 * Montées du chemin, du pied au sommet. Dans chaque montée confirmée du dénivelé, le morceau qui gagne le plus sur la
 * pente du plat : les faux plats qui la précèdent et la suivent tombent d'eux-mêmes, et un long replat la coupe en deux.
 */
const climbsOf = ({ ele, stepM }: ComparePath, { climb }: CompareProfile): Span[] => {
  const found: Span[] = [];
  const steepest = (lo: number, hi: number) => {
    if ((hi - lo) * stepM < climb.minLengthM) return;
    const above = (i: number) => ele[i] - climb.flatGrade * i * stepM;
    let foot = lo;
    let best = { i0: lo, i1: lo, excess: 0 };
    for (let i = lo; i <= hi; i++) {
      if (Number.isNaN(ele[i])) continue;
      if (above(i) < above(foot)) foot = i;
      if (above(i) - above(foot) > best.excess) best = { i0: foot, i1: i, excess: above(i) - above(foot) };
    }
    const { i0, i1, excess } = best;
    if (excess <= 0) return;
    steepest(lo, i0);
    if ((i1 - i0) * stepM >= climb.minLengthM && ele[i1] - ele[i0] >= climb.minGainM) found.push({ i0, i1 });
    steepest(i1, hi);
  };
  forEachClimb(ele, climb.reversalM, (direction, _heightM, from, to) => {
    if (direction === 'up') steepest(from, to);
  });
  return found;
};

interface Piece extends Span {
  climb: boolean;
}

/** Deux morceaux voisins réunis : le plus long dit si c'est une montée. */
const joined = (a: Piece, b: Piece): Piece => ({ i0: a.i0, i1: b.i1, climb: (a.i1 - a.i0 >= b.i1 - b.i0 ? a : b).climb });

/**
 * Coupe un morceau commun au pied et au sommet des montées, puis vers 1 km. Un reste trop court rejoint son voisin, de
 * préférence celui qui n'est pas une montée : elle garde son pied et son sommet.
 */
const piecesOf = ({ i0, i1 }: Span, climbs: readonly Span[], { ele, stepM }: ComparePath, rules: CompareProfile): Piece[] => {
  const { climb, lengths } = rules;
  const pieces: Piece[] = [];
  let from = i0;
  for (const c of climbs) {
    const [foot, top] = [Math.max(c.i0, i0), Math.min(c.i1, i1)];
    // Une montée dont une partie seulement est commune ne compte que si ce morceau en est encore une.
    if ((top - foot) * stepM < climb.minLengthM || ele[top] - ele[foot] < climb.minGainM) continue;
    if (foot > from) pieces.push({ i0: from, i1: foot, climb: false });
    pieces.push({ i0: foot, i1: top, climb: true });
    from = top;
  }
  if (from < i1) pieces.push({ i0: from, i1, climb: false });

  for (;;) {
    const short = pieces.findIndex((p) => !p.climb && (p.i1 - p.i0) * stepM < lengths.sectionM);
    if (short < 0 || pieces.length === 1) break;
    const [before, after] = [pieces[short - 1], pieces[short + 1]];
    const length = (p: Piece) => p.i1 - p.i0;
    const joinsBefore = before && (!after || (before.climb === after.climb ? length(before) <= length(after) : after.climb));
    const at = joinsBefore ? short - 1 : short;
    pieces.splice(at, 2, joined(pieces[at], pieces[at + 1]));
  }

  return pieces.flatMap((p) => {
    const length = p.i1 - p.i0;
    const parts = Math.max(1, Math.round((length * stepM) / lengths.splitM));
    return Array.from({ length: parts }, (_, k) =>
      ({ i0: p.i0 + Math.round((length * k) / parts), i1: p.i0 + Math.round((length * (k + 1)) / parts), climb: p.climb }));
  });
};

/** Recul au plus d'une porte d'un morceau de `length` cases, en cases. */
const maxShift = (length: number, stepM: number, { gate }: CompareProfile): number =>
  Math.floor(Math.min(gate.maxShiftM / stepM, length * gate.maxShiftShare));

/**
 * Tableau de `base` face à d'autres sorties : une ligne par morceau que les mêmes sorties refont dans le même passage,
 * coupé au pied et au sommet des montées puis vers 1 km, dans l'ordre du chemin. Les bouts d'un morceau reculent vers
 * l'intérieur jusqu'à une porte que toutes franchissent ; deux lignes qui se suivent dans un morceau partagent la leur.
 */
export const compareTable = (base: ComparePath, others: readonly ComparePath[], rules: CompareProfile): CompareTable => {
  const { stepM } = base;
  const cells = base.lat.length;
  const comparable = new Set(withoutTwins(others, base));
  const runs = others.map((other, k) => (comparable.has(k) ? pathRuns(base, other, rules) : []));
  const picked = runs.map((r) => chosenRuns(cells, r, stepM, rules));
  const climbs = climbsOf(base, rules);
  const { cumGainM } = cumulativeElevation(Array.from(base.ele), rules.climb.countedGainM);

  /** Franchissement de la porte de la case `i` par toutes les sorties du morceau (`null` pour une absente) ; `null` si elle ne vaut rien. */
  const crossingsAt = (i: number, held: readonly (PathRun | null)[]): (GateCrossing | null)[] | null => {
    if (!straightAt(base, i, rules) || stoppedNear(base, i, rules)) return null;
    const gate = gateAt(base, i, rules);
    const crossings: (GateCrossing | null)[] = [crossingAt(base, i)];
    for (const [k, run] of held.entries()) {
      const crossing = run && gateCrossing(others[k], gate, run.map[i - run.i0], rules);
      if (run && (!crossing || stoppedNear(others[k], crossing.at, rules))) return null;
      crossings.push(crossing);
    }
    return crossings;
  };
  type Border = { i: number; crossings: (GateCrossing | null)[] };
  /** Première porte qui vaille parmi ces cases. */
  const firstGate = (candidates: readonly number[], held: readonly (PathRun | null)[]): Border | null => {
    for (const i of candidates) {
      const crossings = crossingsAt(i, held);
      if (crossings) return { i, crossings };
    }
    return null;
  };

  const sections: CompareSection[] = [];
  const addStretch = ({ i0, i1 }: Span) => {
    const held = picked.map((p) => p[i0]);
    const inward = Array.from({ length: maxShift(i1 - i0, stepM, rules) + 1 }, (_, e) => e);
    const first = firstGate(inward.map((e) => i0 + e), held);
    const last = firstGate(inward.map((e) => i1 - e), held);
    if (!first || !last) return;

    // Coupes : la porte la plus proche de la coupe voulue, d'un côté ou de l'autre ; sans aucune, les deux lignes n'en font qu'une.
    const pieces = piecesOf({ i0: first.i, i1: last.i }, climbs, base, rules);
    let start = first;
    let open = pieces[0];
    const close = (end: Border) => {
      const times = start.crossings.map((from, k) => {
        const to = end.crossings[k];
        return from && to && runTime(k === 0 ? base : others[k - 1], from, to, rules);
      });
      const gainM = cumGainM[end.i] - cumGainM[start.i];
      const known = !Number.isNaN(base.ele[start.i]) && !Number.isNaN(base.ele[end.i]);
      sections.push({ fromM: start.i * stepM, toM: end.i * stepM, gainM: known ? gainM : null, climb: open.climb, cells: times });
      start = end;
    };
    for (const next of pieces.slice(1)) {
      const reach = maxShift(Math.min(next.i0 - start.i, next.i1 - next.i0), stepM, rules);
      const nearest = Array.from({ length: 2 * reach + 1 }, (_, e) => next.i0 + (e % 2 ? (e + 1) / 2 : -e / 2));
      const border = firstGate(nearest, held);
      if (!border) {
        open = joined(open, next);
        continue;
      }
      close(border);
      open = next;
    }
    close(last);
  };

  // Morceaux : suites de cases où les mêmes sorties sont là, chacune dans le même passage.
  const least = rules.lengths.sectionM / stepM;
  for (let i0 = 0; i0 < cells;) {
    let end = i0 + 1;
    while (end < cells && picked.every((p) => p[end] === p[i0])) end++;
    if (end - 1 - i0 >= least && picked.some((p) => p[i0])) addStretch({ i0, i1: end - 1 });
    i0 = end;
  }

  const shared = coveredM(coveredCells(cells, runs.flat()), stepM);
  return { sections, aloneM: Math.max(0, (cells - 1) * stepM - shared) };
};

// ---------- Passages sur une section ----------

/** Un passage sur une section : la sortie, l'heure du passage au départ de la section, et son temps. */
export interface Passage extends SectionTime {
  /** Rang de la sortie dans la liste donnée. */
  index: number;
  startMs: number;
}

/**
 * Tous les passages complets sur une section tracée, dans son sens, du plus récent au plus ancien ; une sortie qui y passe
 * deux fois en donne deux, une sortie qui la rejoint en route n'en donne pas. Les deux portes sont les mêmes pour tous :
 * aux bouts de la section, ou reculées vers l'intérieur jusque-là où le plus de passages les franchissent sans s'y arrêter.
 */
export const passagesOn = (line: PathLine, paths: readonly ComparePath[], rules: CompareProfile): Passage[] => {
  const length = line.lat.length - 1;
  if (length < 1) return [];
  const shift = maxShift(length, line.stepM, rules);
  // Un passage complet couvre au moins la section moins les deux reculs.
  const through = withoutTwins(paths).flatMap((index) =>
    pathRuns(line, paths[index], rules, (length - 2 * shift) * line.stepM)
      .filter((run) => run.i0 <= shift && run.i1 >= length - shift)
      .map((run) => ({ index, run })));

  const crossingsAt = (i: number) => {
    const gate = gateAt(line, i, rules);
    return through.map(({ index, run }) =>
      (i < run.i0 || i > run.i1 ? null : gateCrossing(paths[index], gate, run.map[i - run.i0], rules)));
  };
  const bestGate = (candidates: readonly number[]) => {
    let best: { clear: number; crossings: (GateCrossing | null)[] } | null = null;
    for (const i of candidates) {
      const crossings = crossingsAt(i);
      const clear = crossings.filter((c, k) => c && !stoppedNear(paths[through[k].index], c.at, rules)).length;
      if (!best || clear > best.clear) best = { clear, crossings };
      if (clear === through.length) break;
    }
    return best?.crossings ?? [];
  };
  const inward = Array.from({ length: shift + 1 }, (_, e) => e);
  // Jamais sur un demi-tour, sauf si la section ne fait que tourner : ses passages sont montrés quand même.
  const gateFrom = (cells: number[]) => {
    const straight = cells.filter((i) => straightAt(line, i, rules));
    return bestGate(straight.length > 0 ? straight : cells);
  };
  const starts = gateFrom(inward);
  const ends = gateFrom(inward.map((e) => length - e));

  return through
    .flatMap(({ index }, k) => {
      const [start, end] = [starts[k], ends[k]];
      const time = start && end && runTime(paths[index], start, end, rules);
      return time ? [{ index, startMs: paths[index].startMs + start.tS * 1000, ...time }] : [];
    })
    .sort((a, b) => b.startMs - a.startMs);
};

/** Ce que dit un écart de temps : `same`, sous la précision de la mesure ; `small`, réel mais mince ; sinon le sens. */
export type GapKind = 'same' | 'small' | 'faster' | 'slower';

/** Nature d'un écart de temps, en secondes : négatif, plus rapide que la référence. */
export const gapKind = (deltaS: number, { display }: CompareProfile): GapKind => {
  if (Math.abs(deltaS) < display.sameS) return 'same';
  if (Math.abs(deltaS) < display.smallS) return 'small';
  return deltaS < 0 ? 'faster' : 'slower';
};
