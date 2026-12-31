/**
 * Graphes du surf sur le temps de la session, vitesse et FC : posés dans l'onglet « graphiques », et sous la carte en
 * plein écran au téléphone (`SurfCompanionCharts`). Axes, courbes et bandes viennent de `useSurfCharts`.
 */
import { memo, type CSSProperties } from 'react';
import type { SurfTab } from '../../core/analysisTabs';
import type { ChartZoom, ChartZoomSource } from '../../hooks/useChartZoom';
import type { SessionHeartRate } from '../../hooks/useSessionHeartRate';
import type { SurfChartRow } from '../../hooks/useSurfChartRows';
import { HoverReadout } from '../ChartReadout';
import HeartRateChart from '../HeartRateChart';
import { CardioCompanion } from '../HeartRatePanel';
import TrackChart from '../TrackChart';
import ZoomView from '../ZoomView';
import { SPEED_COLOR } from '../chartStyle';
import { HEART_RATE_COLOR } from '../heartRateColors';
import { CHART_STYLE, type SurfGraphFold } from './surfPanelParts';
import type { SurfChartsKit } from './useSurfCharts';

/** Curseur commun aux graphes de vitesse et de FC (Q38) : ils lisent les mêmes lignes. */
const SURF_SYNC_ID = 'surf';
/** Graphes mémoïsés : sans changement de leurs props, un clic d'onglet ou un tri ne refait pas le dessin Recharts. */
const MemoTrackChart = memo(TrackChart) as typeof TrackChart;
const MemoHeartRateChart = memo(HeartRateChart) as typeof HeartRateChart;

interface SurfChartProps {
  kit: SurfChartsKit;
  z: ChartZoom;
  /** Lignes à la plage de `z` (`kit.chartDataAt`), les mêmes pour les deux graphes. */
  chartData: SurfChartRow[];
}

/** Graphe de vitesse : bandes des vagues et des vols, repères ; dans l'onglet, et sous la carte en plein écran. */
export function SurfSpeedChart({ kit, z, chartData, style }: SurfChartProps & { style: CSSProperties }) {
  return (
    <MemoTrackChart rows={chartData} zoom={z} x={kit.timeX} series={kit.shownSpeedSeries} syncId={SURF_SYNC_ID}
      yAxes={kit.speedYAxes} onShowOnMap={kit.onShowOnMap} style={style}>
      {kit.speedOverlays}
    </MemoTrackChart>
  );
}

/** Courbe de FC de « graphiques » ; ses boutons de zoom quand la vitesse est repliée. */
export function SurfHeartChart({ kit, z, chartData, speedShown }: SurfChartProps & { speedShown: boolean }) {
  return (
    <MemoHeartRateChart data={chartData} zoom={z} x={kit.timeX} zones={kit.hrZones?.bounds ?? null} thresholds={kit.hrThresholds}
      compare={kit.watchedCharts?.heart?.compare} syncId={SURF_SYNC_ID} showReset={!speedShown} onShowOnMap={kit.onShowOnMap} style={CHART_STYLE}>
      {kit.heartOverlays}
    </MemoHeartRateChart>
  );
}

/**
 * Graphes de l'onglet d'où vient « +carte », sous la carte en plein écran (téléphone). La page ne le pose que quand
 * l'onglet en a (`AnalysisMap` lit `companion` comme une présence).
 */
export function SurfCompanionCharts({ panel, kit, folds, minutes, heart, cardioZoom, onShowCardioOnMap }: {
  panel: Extract<SurfTab, 'graphiques' | 'cardio'>;
  kit: SurfChartsKit;
  /** Graphes de « graphiques » dépliés. */
  folds: Record<SurfGraphFold, boolean>;
  minutes: readonly number[];
  heart: SessionHeartRate;
  cardioZoom: ChartZoomSource;
  onShowCardioOnMap: () => void;
}) {
  switch (panel) {
    case 'graphiques': {
      const speedShown = !heart.present || folds.vitesse;
      return (
        <ZoomView zoom={kit.zoom}>
          {(z) => {
            const chartData = kit.chartDataAt(z.view);
            return chartData.length > 1 ? (
              <>
                {speedShown && (
                  <>
                    <HoverReadout line read={kit.readSpeed(z)} label="Vitesse" color={SPEED_COLOR} />
                    <SurfSpeedChart kit={kit} z={z} chartData={chartData} style={CHART_STYLE} />
                  </>
                )}
                {heart.present && folds.fc && (
                  <>
                    <HoverReadout line read={kit.readHeart(z)} label="FC" color={HEART_RATE_COLOR} />
                    <SurfHeartChart kit={kit} z={z} chartData={chartData} speedShown={speedShown} />
                  </>
                )}
              </>
            ) : null;
          }}
        </ZoomView>
      );
    }
    case 'cardio':
      return <CardioCompanion minutes={minutes} heart={heart} zoom={cardioZoom} zones={kit.hrZones} onShowOnMap={onShowCardioOnMap} style={CHART_STYLE} />;
  }
}
