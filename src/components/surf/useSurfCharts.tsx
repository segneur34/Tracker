import { useMemo } from 'react';
import { ReferenceArea } from 'recharts';
import { markMinutes } from '../../core/sessionMarks';
import type { TrackPoint } from '../../core/types';
import { SPEED_UNIT_LABEL, formatSpeed, formatSpeedValue, type SpeedUnit } from '../../core/units';
import type { useAnalysisHeart } from '../../hooks/useAnalysisHeart';
import type { ChartZoom } from '../../hooks/useChartZoom';
import type { SessionHeartRate } from '../../hooks/useSessionHeartRate';
import type { SessionMarksView } from '../../hooks/useSessionMarks';
import { chartSpeed, type SurfChartRow, type SurfChartRows } from '../../hooks/useSurfChartRows';
import type { TimeChartAxis } from '../../hooks/useTimeChartAxis';
import type { SurfFlight, SurfWave } from '../../surfing/surfAnalysis';
import type { Readout } from '../ChartReadout';
import type { TrackSeries } from '../TrackChart';
import { heartRateReadout, speedReadout } from '../chartReadouts';
import { SPEED_COLOR } from '../chartStyle';
import { WAVE_DEPART_COLOR } from '../highlightColors';
import { markReferenceLines } from '../markReferenceLines';
import { PAIR_AXIS_COLOR, PHONE_CURVE_COLOR, type WatchCharts } from '../watch/watchChartParts';

/** Bandes des vagues et des vols sur le graphe de vitesse. */
const WAVE_BAND_COLOR = '#1e88e5';
const FLIGHT_BAND_COLOR = '#7e57c2';

/** Vitesse, puis sa montée pendant le départ de chaque vague, tracée par-dessus en orange. */
const SPEED_SERIES: TrackSeries<SurfChartRow>[] = [
  { kind: 'line', key: 'speed', name: 'Vitesse', color: SPEED_COLOR, width: 1.5, activeDotR: 4 },
  { kind: 'line', key: 'depart', name: 'Départ', color: WAVE_DEPART_COLOR, width: 2.5, activeDotR: false },
];

interface SurfChartsInput {
  track: TrackPoint[];
  /** Axe du temps de la session (`useTimeChartAxis`). */
  timeChart: TimeChartAxis;
  heart: SessionHeartRate;
  hrZones: ReturnType<typeof useAnalysisHeart>['hrZones'];
  /** Repères de la session, et celui montré depuis « général » (`shownMarkOf`). */
  marks: SessionMarksView;
  shownMark: number | null;
  foil: boolean;
  flights: SurfFlight[];
  waves: SurfWave[];
  speedUnit: SpeedUnit;
  /** « Montre » allumé : ce qui s'ajoute à la vitesse et à la FC. */
  watchedCharts: WatchCharts | null;
  chartDataAt: SurfChartRows['chartDataAt'];
  /** « +carte » d'un graphe zoomé ; stable. */
  onShowOnMap: () => void;
}

/**
 * Ce que lisent les graphes du surf (`SurfCharts.tsx`), dans l'onglet « graphiques » et sous la carte en plein écran :
 * axes, courbes, bandes, repères, seuils, lectures du point survolé. Appelé par la page, pas par l'onglet : chaque
 * pièce reste la même tant que la session, l'unité et les repères ne changent pas, et les graphes mémoïsés ne se
 * redessinent ni à un clic d'onglet ni à un tri.
 */
export function useSurfCharts({
  track, timeChart, heart, hrZones, marks, shownMark, foil, flights, waves, speedUnit, watchedCharts, chartDataAt, onShowOnMap,
}: SurfChartsInput) {
  /** Axes, repères et bandes des graphes : stables tant que la session, l'unité et les repères ne changent pas. */
  const speedYAxes = useMemo(
    () => [{
      color: watchedCharts ? PAIR_AXIS_COLOR : SPEED_COLOR, unit: SPEED_UNIT_LABEL[speedUnit], domain: [0, 'auto'] as [number, 'auto'], width: 46,
      tickFormatter: (v: number) => formatSpeedValue(v, speedUnit),
    }],
    [speedUnit, watchedCharts]
  );
  /** « Montre » allumé : la montre sous le téléphone, sans la montée des départs, dont l'orange serait celui de la montre. */
  const shownSpeedSeries = useMemo((): TrackSeries<SurfChartRow>[] => (watchedCharts
    ? [watchedCharts.speed.under('speed', undefined, (ms) => chartSpeed(ms, speedUnit)), { ...SPEED_SERIES[0], color: PHONE_CURVE_COLOR }]
    : SPEED_SERIES), [watchedCharts, speedUnit]);
  const speedOverlays = useMemo(() => {
    const t0 = track.length > 0 ? track[0].timeMs : 0;
    const minutes = (ms: number) => (track.length > 0 ? (ms - t0) / 60000 : 0);
    return [
      watchedCharts?.speed.areas(),
      ...markReferenceLines(marks.located, (m) => markMinutes(m.mark, track[0]?.timeMs), shownMark),
      // « Montre » allumé, le violet est aux écarts et l'orange à la montre : restent les vagues, en bleu.
      ...(foil && !watchedCharts ? flights : []).map((f) => (
        <ReferenceArea key={`vol-${f.n}`} x1={minutes(f.startMs)} x2={minutes(f.endMs)} fill={FLIGHT_BAND_COLOR} fillOpacity={0.1} ifOverflow="hidden" />
      )),
      // Le départ d'une vague en orange, puis la vague depuis son début compté.
      ...waves.flatMap((w) => [
        ...(w.departS > 0 && !watchedCharts ? [
          <ReferenceArea key={`depart-${w.n}`} x1={minutes(w.startMs)} x2={minutes(w.rideStartMs)} fill={WAVE_DEPART_COLOR} fillOpacity={0.18} ifOverflow="hidden" />,
        ] : []),
        <ReferenceArea key={`vague-${w.n}`} x1={minutes(w.rideStartMs)} x2={minutes(w.endMs)} fill={WAVE_BAND_COLOR} fillOpacity={0.18} ifOverflow="hidden" />,
      ]),
    ];
  }, [track, marks.located, shownMark, foil, flights, waves, watchedCharts]);
  const heartOverlays = useMemo(() => {
    return [watchedCharts?.heart?.areas, ...markReferenceLines(marks.located, (m) => markMinutes(m.mark, track[0]?.timeMs), shownMark, 'hr')];
  }, [track, marks.located, shownMark, watchedCharts]);
  const hrThresholds = useMemo(() => (hrZones ? { s1: hrZones.s1, s2: hrZones.s2 } : null), [hrZones]);

  return useMemo(() => {
    const { readAt, readable, timeX, zoom } = timeChart;
    /** Point survolé lu au-dessus des graphes (`HoverReadout`), s'il est dans la plage zoomée `z`. */
    const readSpeed = (z: ChartZoom) => (i: number): Readout | null => (readable(z, i)
      ? speedReadout(formatSpeed(track[i].smoothedSpeedMs, speedUnit), readAt(i))
      : null);
    const readHeart = (z: ChartZoom) => (i: number): Readout | null => (readable(z, i) ? heartRateReadout(heart.smoothed[i], readAt(i)) : null);
    return {
      zoom, timeX, chartDataAt, speedYAxes, shownSpeedSeries, speedOverlays, heartOverlays, hrZones, hrThresholds, watchedCharts, onShowOnMap,
      readSpeed, readHeart,
    };
  }, [
    timeChart, track, speedUnit, heart.smoothed, chartDataAt, speedYAxes, shownSpeedSeries, speedOverlays, heartOverlays, hrZones, hrThresholds,
    watchedCharts, onShowOnMap,
  ]);
}

/** Ce que lisent les graphes du surf, tel que le rend `useSurfCharts`. */
export type SurfChartsKit = ReturnType<typeof useSurfCharts>;
