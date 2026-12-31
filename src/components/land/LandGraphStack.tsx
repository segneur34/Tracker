import type { XRange } from '../../core/chartZoom';
import type { GradientStop } from '../../core/speedGradient';
import type { DistanceUnit } from '../../core/units';
import type { ChartZoomSource } from '../../hooks/useChartZoom';
import type { TrackChartRow } from '../../land/chartRows';
import TrackChartStack, { type StackChart } from '../TrackChartStack';
import type { ChartMode } from '../chartStack';
import type { WatchCharts } from '../watch/watchChartParts';
import { landDistanceX, type GraphFold, type MarkLines } from './landGraphs';
import type { LandFolds } from './landPanelParts';

/**
 * Pile des graphes de « graphiques », Séparés ou Superposés, replis
 * compris : dans le panneau, et sous la carte en plein écran (`idSuffix`
 * y distingue leurs dégradés).
 */
export default function LandGraphStack({
  charts, folds, mode, zoom, rowsAt, stopsAt, trackDist, distanceUnit, atLabel, syncId, onShowOnMap, markLines, watchedCharts, gradientId, idSuffix,
}: {
  charts: readonly StackChart<TrackChartRow, GraphFold>[];
  folds: LandFolds<GraphFold>;
  mode: ChartMode;
  zoom: ChartZoomSource;
  /** Lignes et dégradé de pente d'une plage, partagés avec « zones de pente » et le plein écran. */
  rowsAt: (view: XRange | null) => TrackChartRow[];
  stopsAt: (view: XRange | null) => GradientStop[];
  /** Distance de chaque point, dans l'unité choisie. */
  trackDist: readonly number[];
  distanceUnit: DistanceUnit;
  atLabel: (index: number) => string;
  syncId: string;
  onShowOnMap: () => void;
  markLines: MarkLines;
  /** « Montre » allumé : ses écarts en bandes sur la vitesse. */
  watchedCharts: WatchCharts | null;
  gradientId: string;
  idSuffix: string;
}) {
  return (
    <TrackChartStack charts={charts} folds={folds} mode={mode} zoom={zoom} rowsAt={rowsAt} stopsAt={stopsAt}
      x={landDistanceX(distanceUnit)} axis={trackDist} atLabel={atLabel} syncId={syncId} onShowOnMap={onShowOnMap}
      marks={watchedCharts ? (yAxisId) => [yAxisId === 'speed' && watchedCharts.speed.areas('speed'), markLines(yAxisId)] : markLines}
      gradientId={gradientId} idSuffix={idSuffix} />
  );
}
