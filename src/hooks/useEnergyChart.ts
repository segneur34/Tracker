import { useMemo } from 'react';
import { roundTo, toFixedNumber } from '../core/basics';
import { lastByRange, sampledIndices, visibleIndexRange } from '../core/chartZoom';
import { CHART_MAX_POINTS } from '../core/displayConfig';
import type { TrackPoint } from '../core/types';
import { smoothMovingPower } from '../running/energy';
import type { EnergyViewData } from '../running/energyView';

/** Lissage de la puissance du graphe d'énergie, en secondes. */
export const ENERGY_POWER_SMOOTHING_S = 60;

/** Une ligne du graphe d'énergie, en fonction du temps écoulé. */
export interface EnergyChartRow {
  index: number;
  /** Temps écoulé depuis le départ, en minutes. */
  minutes: number;
  /** Puissance lissée, dans l'unité du modèle (`EnergyView.powerUnit`), `null` à l'arrêt. */
  power: number | null;
  /** Énergie totale dépensée depuis le départ, dans l'unité du modèle. */
  cumulative: number;
  speedMs: number;
  grade: number | null;
}

/** Lignes du graphe de l'onglet « énergie », à pied et à vélo ; il se dessine dans `components/land/EnergyChart.tsx`. */
export function useEnergyChart({ energy, open, track, minutes, grades }: {
  energy: Pick<EnergyViewData, 'power' | 'cumulative'> | null;
  /** Onglet « énergie » ouvert : la puissance n'est lissée qu'alors. */
  open: boolean;
  track: TrackPoint[];
  /** Temps écoulé de chaque point, en minutes (`useTimeChartAxis`). */
  minutes: number[];
  grades: number[];
}) {
  /** Puissance lissée, une fois pour toute la trace : zoomer ne la recalcule pas. */
  const smoothedPower = useMemo(
    () => (energy && open ? smoothMovingPower(energy.power, track, ENERGY_POWER_SMOOTHING_S) : []),
    [energy, open, track]
  );
  /**
   * Lignes du graphe d'énergie sur une plage, au plus `CHART_MAX_POINTS` : lues dans le bloc qui suit le zoom
   * (`ZoomView`), gardées pour la dernière plage (`lastByRange`) ; zoomer ne redessine pas le module (lot 127).
   */
  const rowsAt = useMemo(() => lastByRange((view): EnergyChartRow[] => {
    if (!energy || smoothedPower.length === 0) return [];
    const [first, last] = visibleIndexRange(minutes, view);
    return sampledIndices(first, last, CHART_MAX_POINTS, smoothedPower).map((i): EnergyChartRow => {
      const power = smoothedPower[i];
      return {
        index: i,
        minutes: toFixedNumber(minutes[i], 3),
        power: isFinite(power) ? roundTo(power, 1) : null,
        cumulative: energy.cumulative[i],
        speedMs: track[i].smoothedSpeedMs,
        grade: isFinite(grades[i]) ? grades[i] : null,
      };
    });
  }), [energy, smoothedPower, minutes, track, grades]);
  /** Le graphe d'énergie a des lignes, quelle que soit la plage (deux points au moins, `visibleIndexRange` en garde deux). */
  const shown = Boolean(energy) && smoothedPower.length > 0 && minutes.length > 1;

  return { smoothedPower, rowsAt, shown };
}
