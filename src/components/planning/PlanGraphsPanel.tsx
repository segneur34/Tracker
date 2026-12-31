import type { ReactNode } from 'react';
import { HelpText } from '../Help';
import { ChartModeSwitch } from '../TrackChartStack';
import type { ChartMode } from '../chartStack';
import { zoomHint } from '../zoomHint';
import PlanBlock from './PlanBlock';

/** Onglet « graphiques » de la planification : la pile des graphes de l'itinéraire, Séparés ou Superposés. */
export default function PlanGraphsPanel({ open, onToggle, accent, mode, onMode, chartCount, hasSpeed, hasTrack, narrow, stack }: {
  open: boolean;
  onToggle: () => void;
  accent: string;
  /** Disposition choisie, gardée par la page : l'onglet refermé puis rouvert la retrouve. */
  mode: ChartMode;
  onMode: (mode: ChartMode) => void;
  /** Graphes que l'itinéraire peut montrer. */
  chartCount: number;
  /** La vitesse prévue en fait partie. */
  hasSpeed: boolean;
  /** Au moins deux points posés. */
  hasTrack: boolean;
  narrow: boolean;
  /** La pile (`PlanGraphStack`) ; `null` : rien à montrer, une phrase à sa place. */
  stack: ReactNode;
}) {
  return (
    <PlanBlock id="planning.graphes" label="Graphiques" open={open} onToggle={onToggle} helpKey="plan:graphiques"
      aside={chartCount > 1 ? <ChartModeSwitch accent={accent} value={mode} onChange={onMode} /> : undefined}>
      <HelpText helpKey="plan:graphiques" note>
        Altitude colorée par la pente{hasSpeed
          ? ', et vitesse prévue par le temps estimé, pente par pente ; la lecture donne aussi le temps écoulé estimé'
          : ''}. Le survol d'un graphe déplace le repère sur l'autre graphe et sur la carte.
        {chartCount > 1 && ' Chaque graphe se replie par son nom.'}
        {` ${zoomHint(narrow)}`}
      </HelpText>
      {stack ?? (
        <p className="plan-note">
          {!hasTrack
            ? 'Posez au moins deux points : les graphes suivent le tracé.'
            : "Pas d'altitude sur ce tracé (lignes droites seulement), ni de temps estimé : pas de graphe."}
        </p>
      )}
    </PlanBlock>
  );
}
