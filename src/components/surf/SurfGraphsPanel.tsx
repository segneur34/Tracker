/**
 * Onglet « graphiques » du surf : la vitesse au fil de la session, vagues en bandes, et la FC si la session en a, chacune
 * repliée à part. Les replis sont tenus par la page (la carte en plein écran les lit).
 */
import type { CSSProperties } from 'react';
import { tabAnchorId } from '../../core/analysisTabs';
import { GraphFoldHead } from '../ChartFold';
import { HoverReadout } from '../ChartReadout';
import { HelpText } from '../Help';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import ZoomView from '../ZoomView';
import { SPEED_COLOR } from '../chartStyle';
import { HEART_RATE_COLOR } from '../heartRateColors';
import { PANEL_BLOCK_STYLE } from '../styles';
import { zoomHint } from '../zoomHint';
import { SurfHeartChart, SurfSpeedChart } from './SurfCharts';
import { CHART_STYLE, panelId, type SurfGraphFold } from './surfPanelParts';
import type { SurfChartsKit } from './useSurfCharts';

const FILL_STYLE: CSSProperties = { width: '100%', flex: 1, minHeight: 0 };

interface SurfGraphsPanelProps {
  open: boolean;
  onToggle: () => void;
  /** Axes, courbes, bandes et lectures des graphes (`useSurfCharts`). */
  kit: SurfChartsKit;
  /** Graphes dépliés et leur repli (`useOpenSections` de la page). */
  graphFolds: { open: Record<SurfGraphFold, boolean>; toggle: (key: SurfGraphFold) => void };
  /** La session a de la FC. */
  heartPresent: boolean;
  foil: boolean;
  /** Écran de téléphone, pour l'aide du zoom. */
  narrow: boolean;
}

export default function SurfGraphsPanel({ open, onToggle, kit, graphFolds, heartPresent, foil, narrow }: SurfGraphsPanelProps) {
  const { watchedCharts, readSpeed, readHeart } = kit;
  // Sans FC, un seul graphe : pas de repli. Avec, chacun le sien, « Tout voir » sur le premier montré.
  const folds = heartPresent;
  const speedShown = !folds || graphFolds.open.vitesse;
  const hrShown = heartPresent && graphFolds.open.fc;
  return (
    <ResizablePanel id={panelId('graphiques')} anchorId={tabAnchorId('graphiques')} defaultHeight={folds ? undefined : 360} minHeight={folds ? 120 : 200} direction="vertical"
      style={{ ...PANEL_BLOCK_STYLE, display: 'flex', flexDirection: 'column', overflow: folds ? 'auto' : 'hidden' }}>
      {/* Le panneau suit le zoom, pas le module (lot 127). */}
      <ZoomView zoom={kit.zoom}>
        {(z) => {
          const chartData = kit.chartDataAt(z.view);
          return (
            <>
              <div className="chart-head ui-mb-8 ui-pr-28">
                <PanelTitle label="Vitesse" open={open} onToggle={onToggle} helpKey="surf:graphiques" />
                {!folds && (watchedCharts ? watchedCharts.speed.readout(z.view) : <HoverReadout read={readSpeed(z)} />)}
              </div>
              <HelpText helpKey="surf:graphiques" note>
                Le survol déplace le repère sur la carte.
                {foil || watchedCharts ? '' : ' En bleu, les vagues ; en orange, leur départ.'}
                {folds ? ' Chaque graphe se replie par son nom.' : ''}
                {` ${zoomHint(narrow)}`}
              </HelpText>
              {folds && (
                <GraphFoldHead label="Vitesse" color={SPEED_COLOR} open={graphFolds.open.vitesse} onToggle={() => graphFolds.toggle('vitesse')}
                  read={speedShown ? readSpeed(z) : undefined} readout={watchedCharts?.speed.readout(z.view)}
                  title={graphFolds.open.vitesse ? 'Replier le graphe de vitesse' : 'Montrer le graphe de vitesse'} />
              )}
              {speedShown && <SurfSpeedChart kit={kit} z={z} chartData={chartData} style={folds ? CHART_STYLE : FILL_STYLE} />}
              {folds && (
                <GraphFoldHead label="FC" color={HEART_RATE_COLOR} open={graphFolds.open.fc} onToggle={() => graphFolds.toggle('fc')}
                  read={hrShown ? readHeart(z) : undefined} readout={watchedCharts?.heart?.readout(z.view)} style={{ marginTop: '8px' }}
                  title={graphFolds.open.fc ? 'Replier le graphe de FC' : 'Montrer le graphe de FC'} />
              )}
              {hrShown && <SurfHeartChart kit={kit} z={z} chartData={chartData} speedShown={speedShown} />}
            </>
          );
        }}
      </ZoomView>
      <div className="ui-muted ui-text-xs ui-mt-6 ui-no-shrink">
        Bandes bleues : les vagues{watchedCharts ? ', violettes : les écarts entre la montre et le téléphone' : foil ? ', violettes : les vols' : ''}.
      </div>
    </ResizablePanel>
  );
}
