import type { CumulativeTrack, TopSegment, TopTarget, TrackPoint } from './types';
import { MISSING } from './units';

/** Nombre de meilleurs segments retenus par cible. */
export const DEFAULT_TOP_COUNT = 3;

export interface TopSegmentOptions {
  /** Nombre de segments retenus. */
  count?: number;
  /** Décimales du libellé. */
  decimals?: number;
  /** Part de la durée d'un segment que des trous de la trace peuvent couvrir (`SportProfile.topMaxGapShare`) ; 0 par défaut : le moindre trou l'écarte. */
  maxGapShare?: number;
}

/** Interpolation linéaire d'une série au passage d'un seuil sur une autre série. */
const interpolateAt = (
  reference: number[],
  target: number,
  values: number[],
  lower: number,
  upper: number
): number => {
  const span = reference[upper] - reference[lower];
  if (span <= 0) return values[upper];

  const ratio = (target - reference[lower]) / span;
  return values[lower] + ratio * (values[upper] - values[lower]);
};

/**
 * Recherche les meilleurs segments d'une trace, sur une cible de temps ou de
 * distance, en écartant les segments qui se chevauchent.
 *
 * Une seule définition, quelle que soit la cible : la vitesse d'un segment est
 * la distance parcourue divisée par la durée écoulée. C'est la convention des
 * records de vitesse GPS, et elle reste juste même quand l'échantillonnage est
 * irrégulier, contrairement à une moyenne des vitesses instantanées point par
 * point qui donnerait un poids identique à des intervalles de durées
 * différentes.
 *
 * La borne de fin est interpolée : pour un top sur 10 secondes, on ne prend
 * pas le point le plus proche de la dixième seconde, on calcule la distance à
 * la dixième seconde exactement.
 *
 * Une fenêtre où les trous de la trace (pas qui portent `gapDistanceM`) durent
 * plus de `maxGapShare` de son temps est écartée : sur un pas plus long que la
 * cible, sa vitesse n'est que celle du point de reprise, une seule mesure
 * (27/10) ; sur un 10 km, un silence de 12 s ne change rien (lot 342). Un trou
 * à cheval sur le bout de la fenêtre compte entier.
 */
export const computeTopSegments = (
  track: TrackPoint[],
  cum: CumulativeTrack,
  target: TopTarget,
  toDisplaySpeed: (speedMs: number) => number,
  options: TopSegmentOptions = {}
): TopSegment[] => computeTopSegmentsWith(track, cum, target, toDisplaySpeed, options, holeSeconds(track, cum));

/**
 * Vitesse max d'une trace ou d'un passage, en m/s : la meilleure moyenne sur
 * `durationS` (`SportProfile.maxSpeedWindowS`, 2 s), une seule définition pour
 * la voile, le surf, le résumé de la bibliothèque et le direct (Q34, lot 81).
 * `from` et `to` bornent le passage, en index de points (la fenêtre reste
 * entre eux) ; `null` si aucune fenêtre ne tient, le moindre trou de la trace
 * écartant la sienne (`computeTopSegments` sans part admise).
 */
export const bestWindowSpeedMs = (
  track: TrackPoint[],
  cum: CumulativeTrack,
  durationS: number,
  from = 0,
  to = track.length - 1
): number | null => {
  if (to - from < 1) return null;
  const whole = from === 0 && to === track.length - 1;
  const part = whole ? track : track.slice(from, to + 1);
  const partCum = whole ? cum : { cumDist: cum.cumDist.slice(from, to + 1), cumTime: cum.cumTime.slice(from, to + 1) };
  const target: TopTarget = { key: 'max', label: '', value: durationS, kind: 'time' };
  const [top] = computeTopSegments(part, partCum, target, (speedMs) => speedMs, { count: 1, decimals: 6 });
  return top?.speed ?? null;
};

/**
 * Où en est le balayage de `scanBestWindow` : prochain début de fenêtre, fin
 * courante, meilleure vitesse des fenêtres déjà résolues (`null` : aucune).
 */
export interface WindowScan {
  next: number;
  j: number;
  best: number | null;
}

/** Balayage de départ. */
export const WINDOW_SCAN_START: WindowScan = { next: 0, j: 1, best: null };

/**
 * `bestWindowSpeedMs` d'une trace entière, en balayage repris : les cumuls
 * `cum` sont ceux de la trace (ou d'un passage, ses cumuls repartant de 0),
 * `holes[offset + k]` le nombre de trous parmi les pas qui mènent à ses
 * points 1 à k (`extendHoleCounts`, décalé de `offset` pour un passage).
 * Le balayage part de `from` ; rend la meilleure vitesse et l'état qui suit
 * la dernière fenêtre finie avant le point `frozenBefore` : sur une trace
 * prolongée dont ces points ne changent pas, il reprend de là les mêmes
 * calculs dans le même ordre, d'où la même vitesse que le calcul entier.
 * `frozenBefore` n'est jamais plus petit que celui qui a rendu `from`.
 */
export const scanBestWindow = (
  cum: CumulativeTrack,
  holes: ArrayLike<number>,
  offset: number,
  durationS: number,
  from: WindowScan,
  frozenBefore: number
): { best: number | null; frozen: WindowScan } => {
  const { cumDist, cumTime } = cum;
  const n = cumTime.length;
  let { j, best } = from;
  let { next: frozenNext, j: frozenJ, best: frozenBest } = from;
  for (let i = from.next; i < n - 1; i++) {
    const threshold = cumTime[i] + durationS;
    if (j <= i) j = i + 1;
    while (j < n && cumTime[j] < threshold) j++;
    if (j >= n) break;
    if (holes[offset + j] <= holes[offset + i]) {
      // Comme `computeTopSegments`, cible de temps, une seule fenêtre, vitesse en m/s.
      const distance = interpolateAt(cumTime, threshold, cumDist, j - 1, j) - cumDist[i];
      const duration = durationS;
      if (duration > 0 && distance > 0) {
        const speed = distance / duration;
        if (best === null || speed > best) best = speed;
      }
    }
    if (j < frozenBefore) {
      frozenNext = i + 1;
      frozenJ = j;
      frozenBest = best;
    }
  }
  return { best, frozen: { next: frozenNext, j: frozenJ, best: frozenBest } };
};

/**
 * Nombre de trous parmi les pas qui mènent aux points 1 à k (`scanBestWindow`), prolongé sur place : ceux des `from`
 * premiers points (au moins un) sont gardés.
 */
export const extendHoleCounts = (track: readonly TrackPoint[], holes: number[], from = holes.length): number[] => {
  holes.length = Math.max(1, from);
  holes[0] = 0;
  for (let k = holes.length; k < track.length; k++) holes.push(holes[k - 1] + (track[k].gapDistanceM !== undefined ? 1 : 0));
  return holes;
};

/**
 * Durée cumulée des trous, en secondes, parmi les pas qui mènent aux points 1 à k : la fenêtre [i, j] en porte
 * `gapS[j] - gapS[i]`, 0 sans trou.
 */
const holeSeconds = (track: TrackPoint[], { cumTime }: CumulativeTrack): Float64Array => {
  const gapS = new Float64Array(track.length);
  for (let k = 1; k < track.length; k++) {
    gapS[k] = gapS[k - 1] + (track[k].gapDistanceM !== undefined ? cumTime[k] - cumTime[k - 1] : 0);
  }
  return gapS;
};

const computeTopSegmentsWith = (
  track: TrackPoint[],
  cum: CumulativeTrack,
  target: TopTarget,
  toDisplaySpeed: (speedMs: number) => number,
  options: TopSegmentOptions,
  gapS: Float64Array
): TopSegment[] => {
  const count = options.count ?? DEFAULT_TOP_COUNT;
  const maxGapShare = options.maxGapShare ?? 0;
  const decimals = options.decimals ?? 2;

  const { cumDist, cumTime } = cum;
  const isDistance = target.kind === 'distance';
  const reference = isDistance ? cumDist : cumTime;
  // Fenêtres en tableaux typés (lot 56) : une par point au plus.
  const capacity = Math.max(0, track.length - 1);
  const starts = new Int32Array(capacity);
  const ends = new Int32Array(capacity);
  const vals = new Float64Array(capacity);
  let size = 0;

  let j = 1;

  for (let i = 0; i < track.length - 1; i++) {
    const threshold = reference[i] + target.value;

    if (j <= i) j = i + 1;
    while (j < track.length && reference[j] < threshold) j++;
    if (j >= track.length) break;
    // Sans trou, 0 : aucune part à comparer. Un trou, et aucune part admise : écartée sans rien calculer de plus.
    const holeS = gapS[j] - gapS[i];
    if (holeS > 0 && maxGapShare === 0) continue;

    let distance: number;
    let duration: number;

    if (isDistance) {
      const endTime = interpolateAt(cumDist, threshold, cumTime, j - 1, j);
      distance = target.value;
      duration = endTime - cumTime[i];
    } else {
      const endDist = interpolateAt(cumTime, threshold, cumDist, j - 1, j);
      distance = endDist - cumDist[i];
      duration = target.value;
    }

    if (holeS > maxGapShare * duration) continue;
    if (duration > 0 && distance > 0) {
      // Classées dans l'unité d'affichage, comme avant : deux vitesses distinctes en m/s peuvent y devenir égales.
      starts[size] = i;
      ends[size] = j;
      vals[size] = toDisplaySpeed(distance / duration);
      size++;
    }
  }

  const tops: TopSegment[] = [];
  for (const k of pickTopWindows(starts, ends, vals, size, count)) {
    const path = track.slice(starts[k], ends[k] + 1).map((p) => [p.lat, p.lon] as [number, number]);
    tops.push({ val: vals[k].toFixed(decimals), speed: vals[k], path });
  }

  while (tops.length < count) tops.push({ val: MISSING, speed: null, path: [] });
  return tops;
};

/**
 * Indices des `count` meilleures fenêtres `[starts[k], ends[k]]` (`k < size`)
 * qui ne se chevauchent pas, de la meilleure à la moins bonne : à chaque tour,
 * la plus grande valeur parmi celles qui ne touchent aucune retenue, la
 * première à égalité. C'est le résultat d'un tri stable décroissant parcouru
 * dans l'ordre, sans trier (lot 56). Une valeur NaN rend le tri imprévisible :
 * au-delà d'une fenêtre, on garde alors le tri. Meilleurs segments, podium de la VMG.
 */
export const pickTopWindows = (
  starts: ArrayLike<number>,
  ends: ArrayLike<number>,
  values: ArrayLike<number>,
  size: number,
  count: number
): number[] => {
  const selected: number[] = [];
  const overlaps = (k: number): boolean => {
    for (const s of selected) if (Math.max(starts[k], starts[s]) <= Math.min(ends[k], ends[s])) return true;
    return false;
  };

  let hasNaN = false;
  for (let k = 0; k < size; k++) if (Number.isNaN(values[k])) hasNaN = true;
  if (hasNaN && count !== 1) {
    const order = Array.from({ length: size }, (_, k) => k).sort((a, b) => values[b] - values[a]);
    for (const k of order) {
      if (selected.length >= count) break;
      if (!overlaps(k)) selected.push(k);
    }
    return selected;
  }

  while (selected.length < count) {
    let best = -1;
    for (let k = 0; k < size; k++) {
      if ((best < 0 || values[k] > values[best]) && !overlaps(k)) best = k;
    }
    if (best < 0) break;
    selected.push(best);
  }
  return selected;
};

/** Applique `computeTopSegments` à une liste de cibles et indexe le résultat par clé. */
export const computeAllTopSegments = (
  track: TrackPoint[],
  cum: CumulativeTrack,
  targets: readonly TopTarget[],
  toDisplaySpeed: (speedMs: number) => number,
  options: TopSegmentOptions = {}
): Record<string, TopSegment[]> => {
  const result: Record<string, TopSegment[]> = {};
  const gapS = holeSeconds(track, cum);
  for (const target of targets) {
    result[target.key] = computeTopSegmentsWith(track, cum, target, toDisplaySpeed, options, gapS);
  }
  return result;
};
