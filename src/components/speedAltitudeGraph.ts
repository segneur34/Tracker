import type { GradientStop } from '../core/speedGradient';
import { formatSpeedValue, speedUnitLabel, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { TrackSeries, TrackYAxis } from './TrackChart';
import { ALTITUDE_COLOR, SPEED_COLOR } from './chartStyle';

/**
 * Axes et courbes de l'altitude et de la vitesse d'une pile de graphes
 * (`TrackChartStack`), seuls ou superposés : les mêmes d'une page à l'autre.
 */

/** Axe de l'altitude, à gauche, seul ou superposé. */
export const ALTITUDE_AXIS: TrackYAxis = { id: 'altitude', color: ALTITUDE_COLOR, unit: 'm', orientation: 'left', domain: ['auto', 'auto'], tickFormatter: (v) => `${v}`, width: 44 };

/** Axe de la vitesse, ou de l'allure (`inverse`), renversée. */
export const speedAxis = (speedUnit: SpeedUnit, distanceUnit: DistanceUnit, inverse: boolean): TrackYAxis => ({
  id: 'speed', color: SPEED_COLOR, unit: speedUnitLabel(speedUnit, distanceUnit), domain: inverse ? ['auto', 'auto'] : [0, 'auto'], reversed: inverse,
  tickFormatter: (v) => formatSpeedValue(v, speedUnit), width: 46,
});

/** Courbe de la vitesse, seule ou superposée. */
export const speedSeries = <R extends { speed: number | null }>(name: string): TrackSeries<R> => (
  { kind: 'line', key: 'speed', name, yAxisId: 'speed', color: SPEED_COLOR, width: 2, activeDotR: 5 }
);

/** Aire de l'altitude colorée par la pente, un peu plus légère superposée (`overlay`). */
export const altitudeSeries = <R extends { altitude: number | null }>(stops: GradientStop[], gradientId: string, overlay = false): TrackSeries<R> => ({
  kind: 'area', key: 'altitude', name: 'Altitude', yAxisId: 'altitude', color: ALTITUDE_COLOR,
  ...(overlay ? { width: 1.5, activeDotR: 4, fillOpacity: 0.3 } : { width: 2, activeDotR: 5, fillOpacity: 0.35 }),
  gradient: { id: gradientId, stops },
});
