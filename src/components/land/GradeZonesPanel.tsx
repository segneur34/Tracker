import type { ReactNode } from 'react';
import { tabAnchorId } from '../../core/analysisTabs';
import type { XRange } from '../../core/chartZoom';
import { formatDistance, formatLandSpeed, speedUnitLabel, type DistanceUnit, type SpeedUnit } from '../../core/units';
import type { ChartZoom, ChartZoomSource } from '../../hooks/useChartZoom';
import type { useTerrainElevation } from '../../hooks/useTerrainElevation';
import type { GradeZoneKey } from '../../land/grade';
import type { ZoneStats } from '../../running/runningAnalytics';
import ChartFold, { GraphFoldHead } from '../ChartFold';
import type { Readout } from '../ChartReadout';
import EmptyTabPanel from '../EmptyTabPanel';
import { HelpText } from '../Help';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import ZoomView from '../ZoomView';
import { ALTITUDE_COLOR } from '../chartStyle';
import { HIGHLIGHT_SHOWN_COLOR } from '../highlightColors';
import { PANEL_BLOCK_STYLE } from '../styles';
import Button from '../ui/Button';
import MapToggle from '../ui/MapToggle';
import type { LandFolds, LandPanelProps, ZONES_FOLDS_DEFAULT } from './landPanelParts';

/** Pourquoi « zones de pente » n'a rien à montrer : d'où viendrait l'altitude, et ce qu'il en est (demande du 19/10). */
const zonesEmptyText = (hasElevation: boolean, terrainElevation: ReturnType<typeof useTerrainElevation>): string => {
  if (hasElevation) return 'Pas assez de mouvement pour des zones de pente.';
  switch (terrainElevation.status) {
    case 'searching':
      return "Pas d'altitude dans le fichier : celle de l'IGN est en cours de chargement…";
    case 'outside':
      return "Pas d'altitude dans le fichier, et la trace est hors de la couverture de l'IGN (France).";
    case 'error':
      return `Pas d'altitude dans le fichier, et celle de l'IGN n'a pas pu être chargée. ${terrainElevation.error ?? ''}`.trim();
    case 'off':
      return "Pas d'altitude dans le fichier, et celle de l'IGN est écartée dans l'onglet réglages de la session.";
    case 'ready':
      return "L'altitude de l'IGN ne couvre pas assez de la trace pour des zones de pente.";
  }
};

/** Onglet « zones de pente » à pied, à vélo et en fractionné : le tableau, puis le graphe d'altitude ; sans zone, une phrase dit pourquoi. */
export default function GradeZonesPanel({
  panelId, open, onToggle, title, zones: zoneStats, ungradedS, halfWindowM, speedUnit, distanceUnit, hasElevation, terrain: terrainElevation, folds: zonesFold,
  selected: selectedZone, onSelect: setSelectedZone, chart, source,
}: LandPanelProps & {
  title: string;
  /** Zones de pente ; vide si aucune n'a de temps. */
  zones: ZoneStats[];
  /** Temps en mouvement sans altitude, hors des zones. */
  ungradedS: number;
  /** Demi-largeur de la fenêtre où la pente est mesurée, en m. */
  halfWindowM: number;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  hasElevation: boolean;
  terrain: ReturnType<typeof useTerrainElevation>;
  /** Tableau et graphe, repliés ou dépliés. */
  folds: LandFolds<keyof typeof ZONES_FOLDS_DEFAULT>;
  /** Zone en surbrillance sur la carte. */
  selected: GradeZoneKey | null;
  onSelect: (zone: GradeZoneKey | null) => void;
  /** Graphe d'altitude : son zoom, sa lecture et son dessin dans une plage ; `null` : pas de lignes à tracer. */
  chart: {
    zoom: ChartZoomSource;
    readAt: (view: XRange | null) => (index: number) => Readout | null;
    altitude: (z: ChartZoom) => ReactNode;
  } | null;
  /** D'où vient l'altitude (`ElevationSource`), sous le graphe. */
  source: ReactNode;
}) {
  if (zoneStats.length === 0) {
    return (
      <EmptyTabPanel id={panelId('zones.vide')} anchorId={tabAnchorId('zones')} label={title} open={open} onToggle={onToggle}
        action={!hasElevation && terrainElevation.status === 'error'
          ? <Button size="s" onClick={terrainElevation.retry}>Réessayer</Button>
          : undefined}>
        {zonesEmptyText(hasElevation, terrainElevation)}
      </EmptyTabPanel>
    );
  }
  return (
    <ResizablePanel id={panelId('zones')} anchorId={tabAnchorId('zones')} direction="vertical"
      style={{ ...PANEL_BLOCK_STYLE, display: 'flex', flexDirection: 'column', overflow: 'auto', fontSize: 'var(--text-s)' }}>
      <div className="ui-mb-10">
        <PanelTitle
          label={title}
          extra={<span className="ui-muted ui-weight-normal ui-text-xs">(en mouvement)</span>}
          open={open}
          onToggle={onToggle}
          helpKey="analyse:zones" />
      </div>
      <HelpText helpKey="analyse:zones" note>
        Pente mesurée sur {2 * halfWindowM} m d'altitude lissée. Les pauses sont exclues de chaque zone. « Voir » montre ses passages sur la carte, en violet.
      </HelpText>
      {chart && (
        <ChartFold label="Tableau" open={zonesFold.open.tableau} onToggle={() => zonesFold.toggle('tableau')}
          title={zonesFold.open.tableau ? 'Replier le tableau des zones de pente' : 'Montrer le tableau des zones de pente'}
          className="ui-mb-6" />
      )}
      {(zonesFold.open.tableau || !chart) && (<>
      <table className="ui-table ui-no-shrink an-zones-table">
        <thead>
          <tr className="ui-sunken">
            <th className="ui-cell ui-cell--left">Zone</th>
            <th className="ui-cell ui-weight-normal ui-muted">Pente</th>
            <th className="ui-cell">Distance</th>
            <th className="ui-cell">Temps</th>
            <th className="ui-cell">Vitesse ({speedUnitLabel(speedUnit, distanceUnit)})</th>
            <th className="ui-cell">Carte</th>
          </tr>
        </thead>
        <tbody>
          {zoneStats.map((z) => {
            const reached = z.distanceM > 0;
            const shown = selectedZone === z.zone.key;
            return (
              <tr key={z.zone.key} className={z.timeMs > 0 ? 'ui-table__row' : 'ui-table__row ui-table__row--empty'}>
                <td className="ui-cell ui-cell--bold">{z.zone.label}</td>
                <td className="ui-cell ui-cell--center ui-muted ui-text-xs">{z.zone.range}</td>
                <td className="ui-cell ui-cell--center">{formatDistance(z.distanceM, distanceUnit)} <span className="ui-muted ui-text-xs">({Math.round(z.distanceShare * 100)} %)</span></td>
                <td className="ui-cell ui-cell--center">{z.time}</td>
                <td className="ui-cell ui-cell--center ui-cell--bold">{formatLandSpeed(z.avgSpeedMs, speedUnit, distanceUnit)}</td>
                <td className="ui-cell ui-cell--center">
                  <MapToggle shown={shown} disabled={!reached} color={HIGHLIGHT_SHOWN_COLOR} onClick={() => setSelectedZone(shown ? null : z.zone.key)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {ungradedS > 0 && (
        <p className="an-land-hint">
          Passages sans altitude : hors des zones ; l'énergie les compte au plat.
        </p>
      )}
      </>)}
      {/* Le graphe d'altitude de l'onglet « graphiques », avec ses options : même zoom, même survol, même « Voir sur la carte ». */}
      {chart && (
        <ZoomView zoom={chart.zoom}>
          {(z) => (
            <>
              <GraphFoldHead label="Altitude" color={ALTITUDE_COLOR} open={zonesFold.open.graphe} onToggle={() => zonesFold.toggle('graphe')}
                read={chart.readAt(z.view)} className="ui-mt-12"
                title={zonesFold.open.graphe ? "Replier le graphe d'altitude" : "Montrer le graphe d'altitude"} />
              {zonesFold.open.graphe && (
                <>
                  {chart.altitude(z)}
                  {source}
                </>
              )}
            </>
          )}
        </ZoomView>
      )}
    </ResizablePanel>
  );
}
