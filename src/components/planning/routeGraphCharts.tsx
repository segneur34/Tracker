import { formatDuration, formatLandSpeed, type DistanceUnit, type SpeedUnit } from '../../core/units';
import type { EstimatedSpeedProfile } from '../../planning/duration';
import type { GradeRange, ProfileRow } from '../../planning/route';
import type { RouteChartRow } from '../../planning/routeChartRows';
import GradeLegendRow from '../GradeLegendRow';
import type { StackChart } from '../TrackChartStack';
import { ALTITUDE_COLOR, SPEED_COLOR } from '../chartStyle';
import { profileAltitudeText, profileDistanceText } from '../routeProfileChart';
import { ALTITUDE_AXIS, altitudeSeries, speedAxis, speedSeries } from '../speedAltitudeGraph';

/**
 * Graphes de l'onglet « graphiques » de la planification (lot 293), sans composant : altitude colorée par la pente et
 * vitesse prévue, la pile des analyses (`TrackChartStack`).
 */

/**
 * Graphes dépliés (`TrackChartStack`), chacun replié
 * à part ; choix gardé sur l'appareil. Altitude d'abord : elle garde l'axe de
 * gauche du graphe superposé.
 */
export const ROUTE_GRAPH_FOLDS_DEFAULT = { altitude: true, vitesse: true };
export type RouteGraph = keyof typeof ROUTE_GRAPH_FOLDS_DEFAULT;

/** Courbe de la vitesse prévue, seule ou superposée. */
const SPEED_SERIES = speedSeries<RouteChartRow>('Vitesse prévue');

/** Graphes que l'itinéraire peut montrer : l'altitude s'il en a (`hasElevation`), la vitesse prévue s'il a un temps estimé. */
export const routeGraphCharts = ({ profile, hasElevation, speedProfile, speedUnit, distanceUnit, inverse, gradeRange, gradeOnMap, onToggleGrade }: {
  profile: ProfileRow[];
  hasElevation: boolean;
  speedProfile: EstimatedSpeedProfile | null;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  inverse: boolean;
  gradeRange: GradeRange | null;
  /** « Voir sur la carte » de la pente, sous l'altitude. */
  gradeOnMap: boolean;
  onToggleGrade: () => void;
}): StackChart<RouteChartRow, RouteGraph>[] => {
  const axis = speedAxis(speedUnit, distanceUnit, inverse);
  const altitudeGraph: StackChart<RouteChartRow, RouteGraph> = {
    key: 'altitude', label: 'Altitude', color: ALTITUDE_COLOR,
    value: (i) => ({ text: profile[i] ? profileAltitudeText(profile[i]) : '—', color: ALTITUDE_COLOR }),
    separate: { axis: ALTITUDE_AXIS, series: (v, id) => altitudeSeries(v.stops, id) },
    overlay: { axis: ALTITUDE_AXIS, series: (v, id) => altitudeSeries(v.stops, id, true) },
    below: gradeRange && (
      <GradeLegendRow label="Altitude colorée par la pente, montée ou descente :" gradeRange={gradeRange} onMap={gradeOnMap} onToggleMap={onToggleGrade} />
    ),
  };
  const speedGraph: StackChart<RouteChartRow, RouteGraph> = {
    key: 'vitesse', label: 'Vitesse prévue', color: SPEED_COLOR,
    value: (i) => ({ text: formatLandSpeed(speedProfile?.speedMs[i] ?? null, speedUnit, distanceUnit), color: SPEED_COLOR }),
    separate: { axis, series: () => SPEED_SERIES },
    overlay: { axis, series: () => SPEED_SERIES },
  };
  return [
    ...(hasElevation ? [altitudeGraph] : []),
    ...(speedProfile ? [speedGraph] : []),
  ];
};

/** Distance du point survolé, et le temps écoulé estimé quand il y en a un : « 12,3 km · ≈ 1 h 05 ». */
export const routeGraphAt = (profileDist: readonly number[], distanceUnit: DistanceUnit, speedProfile: EstimatedSpeedProfile | null) => (i: number): string => {
  const at = profileDistanceText(profileDist[i], distanceUnit);
  const elapsed = speedProfile?.elapsedS[i];
  return elapsed !== undefined ? `${at} · ≈ ${formatDuration(elapsed * 1000)}` : at;
};
