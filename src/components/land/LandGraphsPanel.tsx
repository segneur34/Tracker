import type { ReactNode } from 'react';
import { tabAnchorId } from '../../core/analysisTabs';
import { HelpText } from '../Help';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import { ChartModeSwitch } from '../TrackChartStack';
import type { ChartMode } from '../chartStack';
import { PANEL_BLOCK_STYLE } from '../styles';
import { zoomHint } from '../zoomHint';
import type { LandPanelProps } from './landPanelParts';

/** Onglet « graphiques » à pied, à vélo et en fractionné : la pile des graphes de la session, Séparés ou Superposés. */
export default function LandGraphsPanel({ panelId, open, onToggle, accent, mode, onMode, watched, inverse, foldable, narrow, stack, source }: LandPanelProps & {
  accent: string;
  /** Disposition choisie, gardée par la page : l'onglet refermé puis rouvert la retrouve. */
  mode: ChartMode;
  onMode: (mode: ChartMode) => void;
  /** « Montre » allumé : graphes séparés d'office, sans le choix. */
  watched: boolean;
  /** Vitesse en allure : son axe est renversé. */
  inverse: boolean;
  /** Plus d'un graphe : chacun se replie. */
  foldable: boolean;
  narrow: boolean;
  /** La pile (`LandGraphStack`). */
  stack: ReactNode;
  /** D'où vient l'altitude (`ElevationSource`), sous les graphes. */
  source: ReactNode;
}) {
  return (
    <ResizablePanel id={panelId('graphiques')} anchorId={tabAnchorId('graphiques')} minHeight={120} direction="vertical"
      style={{ ...PANEL_BLOCK_STYLE, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
      <div className="an-panel-head">
        <PanelTitle label="Graphiques" open={open} onToggle={onToggle} helpKey="analyse:graphiques" />
        <span className="ui-grow" />
        {!watched && <ChartModeSwitch accent={accent} value={mode} onChange={onMode} />}
      </div>
      <HelpText helpKey="analyse:graphiques" note>
        Vitesse lissée sur 10 s{inverse ? ', axe inversé : plus haut, plus vite' : ''}. Le survol d'un graphe déplace le repère sur l'autre graphe et sur la carte.
        {foldable && ' Chaque graphe se replie par son nom.'}
        {` ${zoomHint(narrow)}${narrow ? '' : ' Poignée en bas à droite pour redimensionner.'}`}
      </HelpText>

      {stack}
      {source}
    </ResizablePanel>
  );
}
