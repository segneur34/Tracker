/**
 * Graphes de l'onglet « graphiques » à pied, à vélo et en fractionné, décrits un par un pour leur pile
 * (`TrackChartStack`), et leurs lectures au point survolé ; aucun composant. L'altitude et la vitesse prennent les axes
 * et les courbes de `speedAltitudeGraph.ts`, communs avec Planifier.
 */
import type { ReactNode } from 'react';
import { toFixedNumber } from '../../core/basics';
import type { XRange } from '../../core/chartZoom';
import type { HeartRateZones } from '../../core/heartRate';
import {
  CHART_PACE_MIN_SPEED_MS, DISTANCE_UNIT_SYMBOL, commaDecimal, formatLandSpeed, type DistanceUnit, type SpeedUnit,
} from '../../core/units';
import { chartSpeedValue, type TrackChartRow } from '../../land/chartRows';
import type { ReadoutValue } from '../ChartReadout';
import HeartRateChart from '../HeartRateChart';
import type { StackChart, StackView } from '../TrackChartStack';
import { CADENCE_COLOR } from '../cadenceColors';
import { distanceX } from '../chartAxes';
import { heartRateValue } from '../chartReadouts';
import { CHART_HEIGHT_PX, chartBox, stackReadout } from '../chartStack';
import { ALTITUDE_COLOR, SPEED_COLOR } from '../chartStyle';
import { HEART_RATE_COLOR } from '../heartRateColors';
import { ALTITUDE_AXIS, altitudeSeries, speedAxis, speedSeries } from '../speedAltitudeGraph';
import { PAIR_AXIS_COLOR, PHONE_CURVE_COLOR, type WatchCharts } from '../watch/watchChartParts';

/**
 * Graphes de l'onglet « graphiques » dépliés, chacun replié à part pour ne
 * comparer que ceux qui restent ouverts (demande du 16/10) ; un graphe replié
 * n'est pas non plus tracé dans le mode superposé. Choix gardé sur l'appareil.
 */
export const GRAPH_FOLDS_DEFAULT = { vitesse: true, altitude: true, fc: true, cadence: true };
export type GraphFold = keyof typeof GRAPH_FOLDS_DEFAULT;
/** Un bloc de « graphiques » ou de « zones de pente » à une plage (`ZoomView`) : son zoom, ses lignes, le dégradé de pente de l'altitude. */
export type GraphView = StackView<TrackChartRow>;
/** Traits des repères sur les graphes, sur l'axe vertical nommé (`markReferenceLines`). */
export type MarkLines = (yAxisId?: string) => ReactNode;

/** Abscisse des graphes : la distance, graduations rondes zoom compris. */
export const landDistanceX = (distanceUnit: DistanceUnit) => distanceX(DISTANCE_UNIT_SYMBOL[distanceUnit]);

/** Pente lue en un point, « , pente 6 % », ou rien. */
export const gradeText = (grades: readonly number[], i: number) => (isFinite(grades[i]) ? `, pente ${Math.round(grades[i] * 100)} %` : '');

/** Lectures des graphes au point survolé, dans les tableaux complets : celles de leurs courbes. */
export const landGraphReaders = ({ trackDist, chartSpeed, altitudes, hasElevation, grades, hrSmoothed, cadenceSmoothed, speedUnit, distanceUnit, inverse }: {
  /** Distance de chaque point, dans l'unité choisie. */
  trackDist: readonly number[];
  /** Vitesse des graphes, lissée, en m/s. */
  chartSpeed: readonly number[];
  /** Altitude lissée, `NaN` là où elle manque. */
  altitudes: readonly number[];
  hasElevation: boolean;
  grades: readonly number[];
  hrSmoothed: readonly (number | null)[];
  /** Cadence lissée ; `null` sans cadence dans la session. */
  cadenceSmoothed: readonly (number | null)[] | null;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  inverse: boolean;
}) => {
  const distanceSymbol = DISTANCE_UNIT_SYMBOL[distanceUnit];
  /** Distance du point de trace `i`, au centième, dite dans la lecture des graphes. */
  const distanceAt = (i: number) => `${commaDecimal(toFixedNumber(trackDist[i], 2))} ${distanceSymbol}`;
  /** Valeur d'un graphe de « graphiques » au point de trace `i`, dans les tableaux complets : celle de sa courbe. */
  const graphValue = (key: GraphFold, i: number): ReadoutValue => {
    switch (key) {
      case 'vitesse': {
        const ms = chartSpeed[i];
        return { text: inverse && ms < CHART_PACE_MIN_SPEED_MS ? '—' : formatLandSpeed(ms, speedUnit, distanceUnit), color: SPEED_COLOR };
      }
      case 'altitude': {
        const altitude = altitudes[i];
        return { text: hasElevation && isFinite(altitude) ? `${Math.round(altitude)} m${gradeText(grades, i)}` : '—', color: ALTITUDE_COLOR };
      }
      case 'fc': {
        return heartRateValue(hrSmoothed[i]);
      }
      case 'cadence': {
        const spm = cadenceSmoothed?.[i];
        return { text: spm === null || spm === undefined ? '—' : `${Math.round(spm)} pas/min`, color: CADENCE_COLOR };
      }
    }
  };
  /** Lecture des graphes sur la distance (`HoverReadout`) au point survolé, s'il est dans la plage zoomée `view` (`ZoomView`). */
  const graphReadout = (keys: readonly GraphFold[], view: XRange | null) =>
    stackReadout(trackDist, view, distanceAt, (i) => keys.map((key) => graphValue(key, i)));
  return { distanceAt, graphValue, graphReadout };
};

/** Courbe de vitesse (ou d'allure), dans l'unité choisie. */
const SPEED_SERIES = speedSeries<TrackChartRow>('Vitesse');

/**
 * Graphes de l'onglet « graphiques » que la session peut montrer, dans l'ordre
 * de la pile (`TrackChartStack`) : chacun seul
 * (Séparés) et dans le graphe superposé, où la vitesse garde l'axe de
 * gauche, l'altitude prend la droite (la gauche sans vitesse), FC et cadence
 * n'ont d'axe que seules (leur valeur se lit au-dessus du graphe) ; l'aire
 * d'altitude passe dessous. « Montre » allumé, vitesse et FC ont deux courbes.
 */
export const landGraphCharts = ({
  value, speedUnit, distanceUnit, inverse, hasElevation, heartPresent, cadencePresent, hrZones, hrZoneLines, watchedCharts, markLines, gradeLegend,
  syncId, onShowOnMap,
}: {
  /** Valeur d'un graphe au point de trace (`landGraphReaders`). */
  value: (key: GraphFold, i: number) => ReadoutValue;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  inverse: boolean;
  hasElevation: boolean;
  heartPresent: boolean;
  cadencePresent: boolean;
  /** Zones cardiaques du pratiquant, et leurs limites en traits fins (case « Zones » de l'onglet cardio). */
  hrZones: HeartRateZones | null;
  hrZoneLines: boolean;
  /** « Montre » allumé : ce qui s'ajoute à la vitesse et à la FC. */
  watchedCharts: WatchCharts | null;
  markLines: MarkLines;
  /** Sous le graphe d'altitude : légende de la pente et « Voir sur la carte ». */
  gradeLegend: ReactNode;
  syncId: string;
  onShowOnMap: () => void;
}): StackChart<TrackChartRow, GraphFold>[] => {
  const axis = speedAxis(speedUnit, distanceUnit, inverse);
  const speedGraph: StackChart<TrackChartRow, GraphFold> = {
    key: 'vitesse', label: 'Vitesse', color: SPEED_COLOR, value: (i) => value('vitesse', i),
    separate: watchedCharts ? {
      axis: { ...axis, color: PAIR_AXIS_COLOR },
      series: () => ({ ...SPEED_SERIES, color: PHONE_CURVE_COLOR }),
      under: watchedCharts.speed.under('speed', 'speed', (ms) => chartSpeedValue(ms, { speedUnit, distanceUnit, inverse })),
    } : { axis, series: () => SPEED_SERIES },
    readout: watchedCharts?.speed.readout,
    overlay: { axis, series: () => SPEED_SERIES },
  };
  const altitudeGraph: StackChart<TrackChartRow, GraphFold> = {
    key: 'altitude', label: 'Altitude', color: ALTITUDE_COLOR, value: (i) => value('altitude', i),
    separate: { axis: ALTITUDE_AXIS, series: (v, gradientId) => altitudeSeries(v.stops, gradientId) },
    overlay: { axis: ALTITUDE_AXIS, series: (v, gradientId) => altitudeSeries(v.stops, gradientId, true) },
    below: gradeLegend,
  };
  const heartRateGraph: StackChart<TrackChartRow, GraphFold> = {
    key: 'fc', label: 'FC', color: HEART_RATE_COLOR, foldOf: 'de FC', value: (i) => value('fc', i),
    separate: {
      render: (v, showReset) => (
        <HeartRateChart data={v.rows} zoom={v.z} x={landDistanceX(distanceUnit)} zones={hrZones?.bounds ?? null} thresholds={hrZones ? { s1: hrZones.s1, s2: hrZones.s2 } : null}
          zoneLines={hrZoneLines} syncId={syncId} showReset={showReset} onShowOnMap={onShowOnMap}
          compare={watchedCharts?.heart?.compare} style={chartBox(CHART_HEIGHT_PX)}>
          {watchedCharts?.heart?.areas}
          {markLines('hr')}
        </HeartRateChart>
      ),
    },
    readout: watchedCharts?.heart?.readout,
    overlay: {
      axis: { id: 'hr', color: HEART_RATE_COLOR, domain: ['dataMin - 5', 'dataMax + 5'], width: 46 },
      quiet: true,
      series: () => ({ kind: 'line', key: 'hr', name: 'FC', yAxisId: 'hr', color: HEART_RATE_COLOR, width: 1.5, activeDotR: 4 }),
    },
  };
  const cadenceGraph: StackChart<TrackChartRow, GraphFold> = {
    key: 'cadence', label: 'Cadence', color: CADENCE_COLOR, value: (i) => value('cadence', i),
    separate: {
      axis: { id: 'cadence', color: CADENCE_COLOR, unit: 'pas/min', domain: ['dataMin - 5', 'dataMax + 5'], allowDecimals: false, width: 46, tickFormatter: (v) => `${Math.round(v)}` },
      series: () => ({ kind: 'line', key: 'cadence', name: 'Cadence', yAxisId: 'cadence', color: CADENCE_COLOR, width: 2, activeDotR: 5 }),
    },
    overlay: {
      axis: { id: 'cadence', color: CADENCE_COLOR, domain: ['dataMin - 5', 'dataMax + 5'], width: 46 },
      quiet: true,
      series: () => ({ kind: 'line', key: 'cadence', name: 'Cadence', yAxisId: 'cadence', color: CADENCE_COLOR, width: 1.5, activeDotR: 4 }),
    },
  };
  return [
    speedGraph,
    ...(hasElevation ? [altitudeGraph] : []),
    ...(heartPresent ? [heartRateGraph] : []),
    ...(cadencePresent ? [cadenceGraph] : []),
  ];
};
