/**
 * Lignes des graphes de l'onglet « graphiques » de la planification :
 * altitude colorée par la pente et vitesse prévue, le long du profil à pas
 * régulier (`routeProfileRows`), sur la plage zoomée, en unités affichées
 * (sortie du noyau, `core/units`). Le pendant de `land/chartRows.ts` pour un
 * itinéraire.
 */
import { toFixedNumber } from '../core/basics';
import { sampledIndicesKeeping, visibleIndexRange, type XRange } from '../core/chartZoom';
import { CHART_MAX_POINTS } from '../core/displayConfig';
import { CHART_PACE_MIN_SPEED_MS, toDisplayDistance, toDisplaySpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { ProfileRow } from './route';

/** Une ligne des graphes : `index` est son rang dans le profil, dont la position sert au repère de la carte. */
export interface RouteChartRow {
  index: number;
  /** Distance depuis le départ, dans l'unité de l'activité. */
  dist: number;
  /** Altitude arrondie au mètre, `null` là où elle manque (ligne droite). */
  altitude: number | null;
  /** Pente locale en fraction, `null` là où elle manque. */
  grade: number | null;
  /** Vitesse prévue dans l'unité choisie, `null` sans temps estimé (ou allure d'un arrêt). */
  speed: number | null;
}

/** Distance de chaque ligne du profil, dans l'unité affichée : l'axe des graphes et de leur zoom. */
export const profileDistances = (profile: ReadonlyArray<Pick<ProfileRow, 'distM'>>, distanceUnit: DistanceUnit): number[] =>
  profile.map((row) => toDisplayDistance(row.distM, distanceUnit));

/** Ce que lisent les lignes. */
export interface RouteChartRowsInput {
  profile: ReadonlyArray<Pick<ProfileRow, 'eleM' | 'grade'>>;
  /** Distance de chaque ligne, dans l'unité affichée (`profileDistances`). */
  dist: ArrayLike<number>;
  /** Plage zoomée, ou `null` : tout l'itinéraire. */
  view: XRange | null;
  /** Vitesse prévue à chaque ligne, en m/s (`estimatedSpeedProfile`) ; `null` sans temps estimé. */
  speedMs: ArrayLike<number> | null;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  /** Unité d'allure (min/km) : une vitesse quasi nulle laisse un trou plutôt qu'une valeur absurde. */
  inverse: boolean;
}

/**
 * Lignes de la plage zoomée : au plus `CHART_MAX_POINTS` à pas régulier,
 * plus les extrêmes de l'altitude et de la vitesse que ce pas sauterait
 * (`sampledIndicesKeeping`). Zoomer montre plus de détail.
 */
export const routeChartRows = ({ profile, dist, view, speedMs, speedUnit, distanceUnit, inverse }: RouteChartRowsInput): RouteChartRow[] => {
  if (profile.length === 0) return [];
  const [first, last] = visibleIndexRange(dist, view);
  const altitudes = profile.map((row) => row.eleM);
  const kept: ArrayLike<number | null>[] = speedMs ? [altitudes, speedMs] : [altitudes];
  return sampledIndicesKeeping(first, last, CHART_MAX_POINTS, kept).map((i): RouteChartRow => {
    const { eleM, grade } = profile[i];
    const ms = speedMs ? speedMs[i] : undefined;
    const speed = ms === undefined || !isFinite(ms) || (inverse && ms < CHART_PACE_MIN_SPEED_MS)
      ? null
      : toFixedNumber(toDisplaySpeed(ms, speedUnit, distanceUnit), 2);
    return {
      index: i,
      dist: toFixedNumber(dist[i], 3),
      altitude: eleM !== null && isFinite(eleM) ? Math.round(eleM) : null,
      grade: grade !== null && isFinite(grade) ? grade : null,
      speed,
    };
  });
};
