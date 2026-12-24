import { smoothHeartRate } from './heartRate';
import { meanFilterByTime } from './speedFilter';
import type { SportProfile } from './sportProfiles';
import type { TrackPoint } from './types';
import type { XRange } from './chartZoom';
import { watchValuesOnPhone, type WatchComparison, type WatchGap } from './watchCompare';

/**
 * Ce que l'écran montre de la comparaison entre la montre et le téléphone (`core/watchCompare.ts`), sans rien dessiner :
 * les courbes de la montre sur les points du téléphone, l'écart suivant, la place d'un écart sur la trace et sur l'axe
 * d'un graphe, les moyennes d'une plage. Pur, le même pour toutes les analyses.
 */

/** Courbes de la montre, une valeur par point du téléphone ; `null` là où elle n'en a pas. */
export interface WatchCurves {
  /** Vitesse lissée comme celle du graphe de l'analyse, en m/s. */
  speedMs: (number | null)[];
  /** FC lissée comme celle de l'analyse, en bpm. */
  bpm: (number | null)[];
}

/** Courbes de la montre pour les graphes ; `smoothS` : le lissage de la vitesse des graphes de l'analyse, en secondes. */
export const watchCurves = (
  { watchTrack, alignment }: Pick<WatchComparison, 'watchTrack' | 'alignment'>, { heartRate }: Pick<SportProfile, 'heartRate'>, smoothS: number,
): WatchCurves => ({
  speedMs: watchValuesOnPhone(alignment, meanFilterByTime(watchTrack.map((p) => p.smoothedSpeedMs), watchTrack.map((p) => p.timeMs), smoothS)),
  bpm: watchValuesOnPhone(alignment, smoothHeartRate(watchTrack, heartRate.smoothS, heartRate.gapS)),
});

/**
 * Rang de l'écart où mène une flèche, `index` étant celui qui est choisi (-1 : aucun). La flèche suivante part du
 * premier ; elles s'arrêtent au premier et au dernier : `null`, rien où aller.
 */
export const nextGapIndex = (count: number, index: number, direction: 1 | -1): number | null => {
  const next = index + direction;
  return next >= 0 && next < count ? next : null;
};

/** Points du téléphone d'un écart, bornes comprises : deux au moins, un écart tenu par un seul point (règle 10) prend ses voisins. */
export const gapPoints = ({ startIndex, endIndex }: Pick<WatchGap, 'startIndex' | 'endIndex'>, pointCount: number): [number, number] =>
  endIndex > startIndex ? [startIndex, endIndex] : [Math.max(0, startIndex - 1), Math.min(pointCount - 1, endIndex + 1)];

/** Marge de chaque côté d'un écart choisi, dans un graphe : une part de sa largeur. */
export const GAP_MARGIN_SHARE = 0.35;

/** Place d'un écart sur l'axe d'un graphe (une valeur croissante par point du téléphone), avec `marginShare` de sa largeur de chaque côté. */
export const gapAxisRange = (axis: ArrayLike<number>, gap: Pick<WatchGap, 'startIndex' | 'endIndex'>, marginShare = 0): XRange => {
  const [start, end] = gapPoints(gap, axis.length);
  const margin = (axis[end] - axis[start]) * marginShare;
  return { min: axis[start] - margin, max: axis[end] + margin };
};

/**
 * Moyennes de plusieurs séries sur les mêmes instants, du point `first` au point `last`, pondérées par le temps : un pas
 * ne compte que si toutes y ont une valeur aux deux bouts, hors des pauses et des trous de plus de `maxGapS`. `null`
 * sans aucun pas commun.
 */
export const commonMeans = (
  track: readonly Pick<TrackPoint, 'timeMs' | 'segmentStart'>[], series: readonly ArrayLike<number | null | undefined>[], first: number, last: number, maxGapS: number,
): number[] | null => {
  const sums = series.map(() => 0);
  let weight = 0;
  for (let i = Math.max(1, first + 1); i <= last; i++) {
    const dt = track[i].timeMs - track[i - 1].timeMs;
    if (track[i].segmentStart || !(dt > 0) || dt > maxGapS * 1000) continue;
    if (series.some((values) => values[i] == null || values[i - 1] == null)) continue;
    series.forEach((values, k) => (sums[k] += ((values[i - 1]! + values[i]!) / 2) * dt));
    weight += dt;
  }
  return weight > 0 ? sums.map((sum) => sum / weight) : null;
};
