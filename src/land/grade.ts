import { GRADIENT_END, SLOW_COLOR, gradientColor, type GradientStop } from '../core/speedGradient';
import type { GradeProfile } from '../core/sportProfiles';
import type { CumulativeTrack } from '../core/types';

/**
 * Pente locale, zones de pente et couleurs de pente, communes à la course, au
 * vélo, à la planification et au direct. La fenêtre et les seuils des zones
 * viennent du profil (`SportProfile.grade`).
 */

export type GradeZoneKey = 'steepDown' | 'down' | 'flat' | 'up' | 'steepUp';

export interface GradeZone {
  key: GradeZoneKey;
  label: string;
  /** Description de la plage de pente, pour l'affichage. */
  range: string;
}

/** Les zones de pente, de la montée raide à la descente raide, avec leurs plages. */
export const gradeZones = (p: GradeProfile): GradeZone[] => {
  const flat = p.flatMaxGrade * 100;
  const steep = p.steepMinGrade * 100;
  return [
    { key: 'steepUp', label: 'Montée raide', range: `≥ ${steep} %` },
    { key: 'up', label: 'Montée', range: `${flat} à ${steep} %` },
    { key: 'flat', label: 'À peu près plat', range: `± ${flat} %` },
    { key: 'down', label: 'Descente', range: `-${flat} à -${steep} %` },
    { key: 'steepDown', label: 'Descente raide', range: `≤ -${steep} %` },
  ];
};

export const classifyGrade = (grade: number, p: GradeProfile): GradeZoneKey | null => {
  if (!isFinite(grade)) return null;
  if (grade >= p.steepMinGrade) return 'steepUp';
  if (grade >= p.flatMaxGrade) return 'up';
  if (grade > -p.flatMaxGrade) return 'flat';
  if (grade > -p.steepMinGrade) return 'down';
  return 'steepDown';
};

/**
 * Pente locale en chaque point, en fraction (0,05 = 5 %), mesurée entre
 * l'altitude à `halfWindowM` avant et après lui le long de la trace.
 *
 * Une pente calculée entre deux points consécutifs serait dominée par le bruit
 * de l'altitude : quelques dizaines de centimètres d'erreur sur cinq mètres
 * font dix pour cent. Sur cinquante mètres, l'erreur devient négligeable.
 *
 * L'altitude aux bornes de la fenêtre est interpolée entre les deux points
 * qui les encadrent : des points espacés de plus de `halfWindowM` (montre
 * économe, vélo rapide) ont leur pente comme les autres (règle 10). La fenêtre
 * ne franchit pas une reprise après pause (`segmentStart` des `points`, s'ils
 * sont donnés) : la distance n'y avance pas, l'altitude peut y sauter.
 *
 * `NaN` là où l'altitude manque à une borne, ou là où la fenêtre, tronquée au
 * bord de la trace ou du segment, couvre moins de `halfWindowM`.
 */
export const computeGrades = (
  smoothedEle: readonly number[],
  cum: Pick<CumulativeTrack, 'cumDist'>,
  halfWindowM: number,
  points?: ReadonlyArray<{ segmentStart?: true }>
): number[] => {
  const n = smoothedEle.length;
  const grades = new Array<number>(n).fill(NaN);
  if (n < 2) return grades;
  const dist = cum.cumDist;

  /** Altitude à la distance `x`, entre les points `k` et `k + 1` qui l'encadrent. */
  const eleBetween = (k: number, x: number): number => {
    const span = dist[k + 1] - dist[k];
    const t = span > 0 ? (x - dist[k]) / span : 0;
    return smoothedEle[k] + t * (smoothedEle[k + 1] - smoothedEle[k]);
  };

  let first = 0;
  while (first < n) {
    // Segment [first, last] : jusqu'à la prochaine reprise.
    let last = first;
    while (last + 1 < n && !points?.[last + 1]?.segmentStart) last++;
    const segStart = dist[first];
    const segEnd = dist[last];
    // Points encadrant les bornes basse et haute : ils n'avancent qu'avec la trace.
    let lowK = first;
    let highK = first;
    for (let i = first; i <= last; i++) {
      const d = dist[i];
      const lo = Math.max(segStart, d - halfWindowM);
      const hi = Math.min(segEnd, d + halfWindowM);
      const span = hi - lo;
      if (!(span >= halfWindowM) || last === first) continue;
      while (lowK + 1 < last && dist[lowK + 1] <= lo) lowK++;
      while (highK + 1 < last && dist[highK + 1] < hi) highK++;
      const eleLo = eleBetween(lowK, lo);
      const eleHi = eleBetween(highK, hi);
      if (!isFinite(eleLo) || !isFinite(eleHi)) continue;
      grades[i] = (eleHi - eleLo) / span;
    }
    first = last + 1;
  }

  return grades;
};

/** Bornes du dégradé de couleur de la pente, en fraction (0,25 = 25 %). */
export interface GradeRange {
  min: number;
  max: number;
}

/**
 * Bornes par défaut de la couleur de la courbe d'altitude : du plat à 25 %
 * (rouge), puis violet et noir au-delà (noir dès 37,5 %, `gradientBlackAt`).
 */
export const DEFAULT_GRADE_RANGE: GradeRange = { min: 0, max: 0.25 };

/** Vrai pour des bornes utilisables : finies, basse positive ou nulle, haute au-dessus. */
export const isValidGradeRange = (range: { min?: unknown; max?: unknown }): range is GradeRange =>
  typeof range.min === 'number' && typeof range.max === 'number' &&
  isFinite(range.min) && isFinite(range.max) && range.min >= 0 && range.max > range.min;

/** Place de la raideur entre les bornes (1 à la borne haute, au-delà ensuite) ; `null` sous la borne basse ou sans pente. */
const steepnessShare = (grade: number, range: GradeRange): number | null => {
  const steepness = Math.abs(grade);
  if (!isFinite(steepness) || steepness < range.min) return null;
  return (steepness - range.min) / (range.max - range.min);
};

/**
 * Couleur d'une pente, sur la palette de la trace (rouge à la borne haute,
 * violet puis noir au-dessus). La raideur seule compte :
 * une descente à 20 % a la couleur d'une montée à 20 %, le sens se lit sur la
 * courbe. Gris sous la borne basse et là où la pente manque. `night` (graphes
 * en thème sombre) finit en blanc cassé au lieu du noir.
 */
export const gradeGradientColor = (grade: number, range: GradeRange, night = false): string => {
  const share = steepnessShare(grade, range);
  return share === null ? SLOW_COLOR : gradientColor(share, night);
};

/**
 * Nombre de paliers de la couleur de pente sur la carte : le dégradé reste
 * lisible, et les segments voisins de même palier se fondent en un seul trait.
 */
export const GRADE_COLOR_STEPS = 20;

/**
 * Couleur d'une pente ramenée au plus proche palier, `steps` paliers entre les
 * bornes, puis de même jusqu'au noir au-dessus de la borne haute ; gris comme
 * `gradeGradientColor`.
 */
export const gradeStepColor = (grade: number, range: GradeRange, steps = GRADE_COLOR_STEPS): string => {
  const share = steepnessShare(grade, range);
  return share === null ? SLOW_COLOR : gradientColor(Math.round(Math.min(GRADIENT_END, share) * steps) / steps);
};

/** Un trait de couleur sur la carte : suite de positions `[lat, lon]`. */
export interface ColoredPath {
  positions: [number, number][];
  color: string;
}

/**
 * Trace colorée par la pente, pour la carte : le segment qui arrive au point
 * `i` porte la pente de `i` (comme `gradeZonePaths`), à la couleur de son
 * palier (`gradeStepColor`). Les segments voisins de même couleur forment un
 * seul trait, qui reprend la dernière position du précédent.
 */
export const gradeColorPaths = (
  positions: ReadonlyArray<[number, number]>,
  grades: ReadonlyArray<number | null>,
  range: GradeRange,
  steps = GRADE_COLOR_STEPS
): ColoredPath[] => {
  const paths: ColoredPath[] = [];
  let current: ColoredPath | null = null;
  for (let i = 1; i < positions.length; i++) {
    const color = gradeStepColor(grades[i] ?? NaN, range, steps);
    if (current !== null && current.color === color) {
      current.positions.push(positions[i]);
    } else {
      current = { color, positions: [positions[i - 1], positions[i]] };
      paths.push(current);
    }
  }
  return paths;
};

/**
 * Arrêts du dégradé horizontal qui colore la courbe d'altitude, un par ligne
 * du graphe, placés selon la distance entre la première et la dernière ligne
 * (l'étendue de l'aire tracée). Dans une suite de couleurs identiques, seuls
 * le premier et le dernier arrêt sont gardés : le rendu ne change pas, le
 * nombre d'arrêts fond sur le plat. `night` : couleurs de nuit des graphes
 * (`gradeGradientColor`).
 */
export const gradeGradientStops = (
  rows: { dist: number; grade: number | null }[],
  range: GradeRange,
  night = false
): GradientStop[] => {
  if (rows.length === 0) return [];
  const start = rows[0].dist;
  const span = rows[rows.length - 1].dist - start;
  const stops: GradientStop[] = [];
  for (const row of rows) {
    const stop = {
      offset: span > 0 ? (row.dist - start) / span : 0,
      color: gradeGradientColor(row.grade ?? NaN, range, night),
    };
    const n = stops.length;
    // Troisième arrêt de même couleur à la suite : il prolonge le précédent.
    if (n >= 2 && stops[n - 1].color === stop.color && stops[n - 2].color === stop.color) stops[n - 1] = stop;
    else stops.push(stop);
  }
  return stops;
};
