import type { ReactNode } from 'react';
import type { DistanceUnit } from '../../core/units';
import TrackChart from '../TrackChart';
import { CHART_HEIGHT_PX, chartBox } from '../chartStack';
import { ALTITUDE_AXIS, altitudeSeries } from '../speedAltitudeGraph';
import { landDistanceX, type GraphView, type MarkLines } from './landGraphs';

/**
 * Graphe d'altitude de l'onglet « zones de pente », le même que celui de « graphiques », et sa légende, dans la
 * plage `view` (`ZoomView`) : dans son panneau, et sous la carte en plein écran (`gradientId` les distingue).
 */
export default function ZonesAltitude({ view: v, gradientId, distanceUnit, syncId, onShowOnMap, markLines, gradeLegend }: {
  view: GraphView;
  gradientId: string;
  distanceUnit: DistanceUnit;
  syncId: string;
  onShowOnMap: () => void;
  markLines: MarkLines;
  gradeLegend: ReactNode;
}) {
  return (
    <>
      <TrackChart rows={v.rows} zoom={v.z} x={landDistanceX(distanceUnit)} yAxes={[ALTITUDE_AXIS]} series={[altitudeSeries(v.stops, gradientId)]}
        syncId={syncId} showReset onShowOnMap={onShowOnMap} style={chartBox(CHART_HEIGHT_PX)}>
        {markLines('altitude')}
      </TrackChart>
      {gradeLegend}
    </>
  );
}
