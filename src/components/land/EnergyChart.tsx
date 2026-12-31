import { roundTo } from '../../core/basics';
import type { XRange } from '../../core/chartZoom';
import type { TrackPoint } from '../../core/types';
import { formatClockMinutes, formatLandSpeed, type DistanceUnit, type SpeedUnit } from '../../core/units';
import type { ChartZoomSource } from '../../hooks/useChartZoom';
import type { useEnergyChart } from '../../hooks/useEnergyChart';
import { HoverReadout, type Readout } from '../ChartReadout';
import TrackChart from '../TrackChart';
import ZoomView from '../ZoomView';
import { elapsedX } from '../chartAxes';
import { inChartView } from '../chartHover';
import { ALTITUDE_COLOR, ENERGY_COLOR } from '../chartStyle';
import { gradeText } from './landGraphs';
import type { EnergyView } from './landModules';
import type { EnergyChartMode } from './landPanelParts';

/**
 * Hauteur du graphe d'énergie, celle d'un graphe de vitesse ou d'altitude : le
 * panneau suit son contenu. Agrandi à la poignée sur ordinateur, le graphe
 * prend la place gagnée.
 */
const ENERGY_CHART_HEIGHT_PX = 200;

/** Graphe de l'onglet énergie, avec sa lecture au-dessus : dans le panneau, et sous la carte en plein écran ; il suit son zoom lui-même. */
export default function EnergyChart({ energy, chart, mode: energyMode, zoom, minutes, track, grades, speedUnit, distanceUnit, onShowOnMap }: {
  energy: EnergyView;
  /** Lignes et puissance lissée (`useEnergyChart`). */
  chart: ReturnType<typeof useEnergyChart>;
  mode: EnergyChartMode;
  zoom: ChartZoomSource;
  /** Temps écoulé de chaque point, en minutes. */
  minutes: readonly number[];
  track: readonly TrackPoint[];
  grades: readonly number[];
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  onShowOnMap: () => void;
}) {
  /** Lecture du graphe d'énergie : puissance ou cumul, puis vitesse et pente, dans la plage zoomée `view`. */
  const energyReadout = (view: XRange | null) => (hoveredIndex: number): Readout | null => minutes[hoveredIndex] !== undefined
    && inChartView(view, minutes[hoveredIndex])
    ? (() => {
      const i = hoveredIndex;
      const power = chart.smoothedPower[i];
      const main = energyMode === 'power'
        ? (power !== undefined && isFinite(power) ? `${roundTo(power, 1)} ${energy.powerUnit}` : '—')
        : `${energy.cumulative[i]} ${energy.cumulativeUnit}`;
      return {
        values: [{ text: main, color: ALTITUDE_COLOR }, { text: `${formatLandSpeed(track[i].smoothedSpeedMs, speedUnit, distanceUnit)}${gradeText(grades, i)}` }],
        at: formatClockMinutes(minutes[i]),
      };
    })()
    : null;
  return (
    <ZoomView zoom={zoom}>
      {(z) => {
        const rows = chart.rowsAt(z.view);
        return rows.length > 1 ? (
          <>
            <HoverReadout line read={energyReadout(z.view)} label={energyMode === 'power' ? 'Puissance' : 'Énergie'} color={ENERGY_COLOR} />
            <TrackChart rows={rows} zoom={z} x={elapsedX()}
              yAxes={[{ color: ENERGY_COLOR, unit: energyMode === 'power' ? energy.powerUnit : energy.cumulativeUnit, domain: [0, 'auto'], width: 50 }]}
              series={energyMode === 'power'
                ? [{ kind: 'line', key: 'power', name: 'Puissance', color: ENERGY_COLOR, width: 2, activeDotR: 5 }]
                : [{ kind: 'area', key: 'cumulative', name: 'Énergie dépensée', color: ENERGY_COLOR, width: 2, activeDotR: 5, fillOpacity: 0.15 }]}
              onShowOnMap={onShowOnMap} style={{ width: '100%', flex: `1 0 ${ENERGY_CHART_HEIGHT_PX}px`, height: `${ENERGY_CHART_HEIGHT_PX}px`, marginTop: '6px' }} />
          </>
        ) : null;
      }}
    </ZoomView>
  );
}
