import { useMemo } from 'react';
import { toFixedNumber } from '../core/basics';
import { lastByRange, sampledIndicesKeeping, visibleIndexRange } from '../core/chartZoom';
import { CHART_MAX_POINTS } from '../core/displayConfig';
import type { TrackPoint } from '../core/types';
import { toDisplaySpeed, type SpeedUnit } from '../core/units';
import type { WatchCurves } from '../core/watchView';
import type { SurfWave } from '../surfing/surfAnalysis';
import type { SessionHeartRate } from './useSessionHeartRate';

/** Vitesse d'une ligne du graphe, dans l'unité de l'activité. */
export const chartSpeed = (ms: number, unit: SpeedUnit): number => toFixedNumber(toDisplaySpeed(ms, unit), 2);

/** Index de `extra` ajoutés aux index croissants `indices`, sans doublon, dans l'ordre. */
const withIndices = (indices: number[], extra: number[]): number[] =>
  extra.length === 0 ? indices : [...new Set([...indices, ...extra])].sort((a, b) => a - b);

/** Une ligne du graphe : `index` renvoie au point de trace d'origine. */
export interface SurfChartRow {
  index: number;
  /** Temps écoulé depuis le départ, en minutes : l'axe et son zoom. */
  minutes: number;
  speed: number;
  /** Vitesse affichée pendant le départ d'une vague, `null` ailleurs. */
  depart: number | null;
  speedMs: number;
  /** FC lissée, `null` là où elle manque. */
  hr: number | null;
}

interface SurfChartRowsInput {
  /** L'onglet « graphiques » est ouvert : fermé, aucune ligne. */
  open: boolean;
  track: TrackPoint[];
  /** Axe du temps de la session (`useTimeChartAxis`), en minutes. */
  trackMinutes: number[];
  /** Vitesse de chaque point, en m/s. */
  speedSeries: number[];
  heart: SessionHeartRate;
  waves: SurfWave[];
  speedUnit: SpeedUnit;
  /** « Montre » allumé : ses courbes, dont les extrêmes restent aussi. */
  watchedCurves: WatchCurves | null;
}

/** Lignes des graphes du surf (vitesse, départ des vagues, FC), communes à l'onglet « graphiques » et à la carte en plein écran. */
export function useSurfChartRows({ open, track, trackMinutes, speedSeries, heart, waves, speedUnit, watchedCurves }: SurfChartRowsInput) {
  /** Points des départs des vagues sur la courbe, et leurs bornes, gardées à l'échantillonnage. */
  const departPoints = useMemo(() => {
    const inDepart = new Uint8Array(track.length);
    const bounds: number[] = [];
    for (const w of waves) {
      if (w.departS <= 0) continue;
      inDepart.fill(1, w.start, w.rideStart + 1);
      bounds.push(w.start, w.rideStart);
    }
    return { inDepart, bounds };
  }, [track.length, waves]);
  /**
   * Lignes des graphes sur une plage, au plus `CHART_MAX_POINTS` : lues dans le bloc qui suit le zoom (`ZoomView`),
   * gardées pour la dernière plage (`lastByRange`) : le panneau et la carte en plein écran ne les refont pas.
   */
  const chartDataAt = useMemo(() => lastByRange((view): SurfChartRow[] => {
    if (track.length === 0 || !open) return [];
    const [first, last] = visibleIndexRange(trackMinutes, view);
    // Les extrêmes de la vitesse et de la FC restent : un pic bref de FC ne disparaît pas ; les bornes des départs aussi.
    const sampled = sampledIndicesKeeping(first, last, CHART_MAX_POINTS, [
      speedSeries, heart.smoothed, ...(watchedCurves ? [watchedCurves.speedMs, watchedCurves.bpm] : []),
    ]);
    const indices = withIndices(sampled, departPoints.bounds.filter((i) => i >= first && i <= last));
    return indices.map((i): SurfChartRow => {
      const speed = chartSpeed(track[i].smoothedSpeedMs, speedUnit);
      return {
        index: i,
        minutes: trackMinutes[i],
        speed,
        depart: departPoints.inDepart[i] ? speed : null,
        speedMs: track[i].smoothedSpeedMs,
        hr: heart.smoothed[i] === null || heart.smoothed[i] === undefined ? null : Math.round(heart.smoothed[i]!),
      };
    });
  }), [track, open, trackMinutes, speedUnit, heart.smoothed, speedSeries, departPoints, watchedCurves]);
  /**
   * Les graphes ont des lignes, quelle que soit la plage : au moins deux points, la plage zoomée en garde toujours deux
   * (`visibleIndexRange` prend un voisin de chaque côté). Lu hors du bloc du zoom : le panneau ne dépend pas de la plage.
   */
  const chartsShown = open && track.length > 1;

  return { chartDataAt, chartsShown };
}

/** Lignes des graphes du surf, telles que les rend `useSurfChartRows`. */
export type SurfChartRows = ReturnType<typeof useSurfChartRows>;
