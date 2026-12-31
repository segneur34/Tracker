import { DISTANCE_UNIT_SYMBOL, type DistanceUnit } from '../../core/units';
import type { EstimatedSpeedProfile } from '../../planning/duration';
import type { RouteChartRow } from '../../planning/routeChartRows';
import TrackChartStack, { type StackChart } from '../TrackChartStack';
import { distanceX } from '../chartAxes';
import type { ChartMode } from '../chartStack';
import type { RouteCharts } from '../routeProfileChart';
import { routeGraphAt, type RouteGraph } from './routeGraphCharts';

/** Pile des graphes de l'itinéraire, dans son panneau et sous la carte en plein écran (`idSuffix` y distingue les dégradés). */
export default function PlanGraphStack({ charts, folds, mode, routeCharts, profileDist, distanceUnit, speedProfile, onShowOnMap, gradientId, idSuffix }: {
  charts: readonly StackChart<RouteChartRow, RouteGraph>[];
  folds: { open: Readonly<Record<RouteGraph, boolean>>; toggle: (key: RouteGraph) => void };
  mode: ChartMode;
  /** Zoom et lignes de la pile, partagés par le panneau et le plein écran. */
  routeCharts: RouteCharts;
  /** Distance de chaque ligne du profil, dans l'unité affichée. */
  profileDist: number[];
  distanceUnit: DistanceUnit;
  speedProfile: EstimatedSpeedProfile | null;
  onShowOnMap: () => void;
  gradientId: string;
  idSuffix: string;
}) {
  return (
    <TrackChartStack charts={charts} folds={folds} mode={mode} zoom={routeCharts.zoom} rowsAt={routeCharts.rowsAt}
      stopsAt={routeCharts.stopsAt} x={distanceX(DISTANCE_UNIT_SYMBOL[distanceUnit])} axis={profileDist}
      atLabel={routeGraphAt(profileDist, distanceUnit, speedProfile)} syncId="planning"
      onShowOnMap={onShowOnMap} gradientId={gradientId} idSuffix={idSuffix} />
  );
}
