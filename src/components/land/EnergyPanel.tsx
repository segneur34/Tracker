import type { ReactNode } from 'react';
import { tabAnchorId } from '../../core/analysisTabs';
import type { TrimpBasis } from '../../core/heartRate';
import type { TrackPoint } from '../../core/types';
import { ENERGY_POWER_SMOOTHING_S } from '../../hooks/useEnergyChart';
import type { SessionHeartRate } from '../../hooks/useSessionHeartRate';
import ChartFold from '../ChartFold';
import { HelpText } from '../Help';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import TrimpCard from '../TrimpCard';
import { PANEL_BLOCK_STYLE } from '../styles';
import SegmentedControl from '../ui/SegmentedControl';
import StatTile from '../ui/StatTile';
import type { EnergyView, LandTreatmentConfig } from './landModules';
import type { ENERGY_FIGURES_DEFAULT, EnergyChartMode, LandFolds, LandPanelProps } from './landPanelParts';

/** Onglet « énergie » à pied, à vélo et en fractionné : chiffres, charge, courbe de puissance ou cumulée, et tableau par zone de pente. */
export default function EnergyPanel({
  panelId, open, onToggle, model, energy, hasElevation, accent, mode: energyMode, onMode: setEnergyMode, folds: energyFold, track, heart, gapS, trimpBase, chart,
}: LandPanelProps & {
  /** Libellés du traitement (`LAND_TREATMENTS`). */
  model: LandTreatmentConfig;
  energy: EnergyView;
  hasElevation: boolean;
  accent: string;
  /** Puissance ou cumul, gardé par la page : l'onglet refermé puis rouvert le retrouve. */
  mode: EnergyChartMode;
  onMode: (mode: EnergyChartMode) => void;
  /** Chiffres et tableau des zones, repliés ou dépliés. */
  folds: LandFolds<keyof typeof ENERGY_FIGURES_DEFAULT>;
  track: TrackPoint[];
  heart: SessionHeartRate;
  /** Trou de FC au-delà duquel la charge ne compte plus (`HeartRateProfile.gapS`). */
  gapS: number;
  /** Base du pratiquant pour la charge (TRIMP) ; `null` sans FC max connue. */
  trimpBase: TrimpBasis | null;
  /** La courbe (`EnergyChart`) ; `null` : rien à tracer. */
  chart: ReactNode;
}) {
  return (
    <ResizablePanel id={panelId('energie')} anchorId={tabAnchorId('energie')} minHeight={320} direction="vertical"
      style={{ ...PANEL_BLOCK_STYLE, display: 'flex', flexDirection: 'column', overflow: 'auto', fontSize: 'var(--text-s)' }}>
      <div className="an-panel-head an-panel-head--mb10">
        <PanelTitle label={model.energyLabel} open={open} onToggle={onToggle} helpKey="analyse:energie" />
        <span className="ui-grow" />
        {energy.power.length > 0 && (
          <SegmentedControl<EnergyChartMode> label="Courbe d'énergie" accent={accent} value={energyMode} onChange={setEnergyMode}
            items={[{ key: 'power', label: 'Puissance' }, { key: 'cumulative', label: 'Cumulée' }]} />
        )}
        <ChartFold label="Chiffres" open={energyFold.open.chiffres} onToggle={() => energyFold.toggle('chiffres')}
          title={energyFold.open.chiffres ? 'Replier les chiffres pour voir le graphe et la carte ensemble' : 'Montrer les chiffres'}
          style={{ alignSelf: 'auto', padding: '4px 8px 4px 12px' }} />
      </div>
      <HelpText helpKey="analyse:energie" note>
        {energy.note}
        {' '}Puissance lissée sur {ENERGY_POWER_SMOOTHING_S} s, moins près du départ et des arrêts, interrompue aux pauses.
        {hasElevation && ' Puissance d\'une zone : sa moyenne en mouvement, roue libre et arrêts courts compris.'}
      </HelpText>
      {energyFold.open.chiffres && (
        <>
          {energy.warning && (
            <div className="ui-alert ui-alert--warning ui-mb-10">
              {energy.warning}
            </div>
          )}
          <div className="an-sheet__stats an-sheet__stats--always ui-no-shrink">
            {energy.stats.map((stat) => (
              <StatTile key={stat.label} label={stat.label} value={stat.value} detail={stat.detail} />
            ))}
          </div>
          {!hasElevation && (
            <div className="ui-danger-text ui-text-s ui-mb-6">{model.flatWarning}</div>
          )}
          {heart.present && <TrimpCard track={track} smoothed={heart.smoothed} gapS={gapS} basis={trimpBase} />}
        </>
      )}

      {chart}

      {/* À la place du tableau : flèche vers le haut pour le replier, vers le bas pour le montrer. */}
      {hasElevation && energy.zones.length > 0 && (
        <ChartFold label="Énergie par zone de pente" open={energyFold.open.zones} onToggle={() => energyFold.toggle('zones')}
          title={energyFold.open.zones ? 'Replier le tableau des zones de pente' : 'Montrer le tableau des zones de pente'}
          style={{ marginTop: '12px', padding: '4px 8px 4px 12px' }} />
      )}
      {hasElevation && energy.zones.length > 0 && energyFold.open.zones && (
        <table className="ui-table ui-mt-6 ui-no-shrink">
          <thead>
            <tr className="ui-sunken">
              <th className="ui-cell ui-cell--left">Zone</th>
              <th className="ui-cell">Énergie</th>
              <th className="ui-cell">Part</th>
              <th className="ui-cell">Par km</th>
              <th className="ui-cell" title="Puissance mécanique moyenne en mouvement dans la zone">Puissance</th>
            </tr>
          </thead>
          <tbody>
            {energy.zones.map((z) => (
              <tr key={z.zone.key} className={z.distanceM > 0 ? 'ui-table__row' : 'ui-table__row ui-table__row--empty'}>
                <td className="ui-cell ui-cell--bold">{z.zone.label} <span className="ui-muted ui-weight-normal ui-text-xs">{z.zone.range}</span></td>
                <td className="ui-cell ui-cell--center">{z.energy}</td>
                <td className="ui-cell ui-cell--center">{Math.round(z.share * 100)} %</td>
                <td className="ui-cell ui-cell--center ui-cell--bold">{z.perKm}</td>
                <td className="ui-cell ui-cell--center">{z.power}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ResizablePanel>
  );
}
