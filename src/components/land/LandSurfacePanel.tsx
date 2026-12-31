import { tabAnchorId } from '../../core/analysisTabs';
import type { DistanceUnit } from '../../core/units';
import type { useSessionSurfaces } from '../../hooks/useSessionSurfaces';
import type { SurfaceCategory } from '../../planning/surface';
import { WAY_MATCH_DEFAULTS } from '../../planning/wayMatch';
import { HelpText } from '../Help';
import { PanelHeading } from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import SurfaceBar from '../SurfaceBar';
import { ANALYSIS_PANEL_STYLE } from '../styles';
import Button from '../ui/Button';
import type { LandPanelProps } from './landPanelParts';

/** Onglet « surface » à pied, à vélo et en fractionné : le revêtement des voies suivies. */
export default function LandSurfacePanel({
  panelId, open, onToggle, surfaces, distanceUnit, onMap: surfaceOnMap, onToggleMap, selected: selectedSurface, onSelect: setSelectedSurface,
}: LandPanelProps & {
  surfaces: ReturnType<typeof useSessionSurfaces>;
  distanceUnit: DistanceUnit;
  /** « Voir sur la carte » allumé. */
  onMap: boolean;
  /** Absent : pas de bouton (« Montre » allumé). */
  onToggleMap: (() => void) | undefined;
  /** Revêtement en surbrillance sur la carte. */
  selected: SurfaceCategory | null;
  onSelect: (category: SurfaceCategory | null) => void;
}) {
  return (
    <ResizablePanel id={panelId('surface')} anchorId={tabAnchorId('surface')} style={ANALYSIS_PANEL_STYLE}>
      <PanelHeading label="Surface" open={open} onToggle={onToggle} helpKey="analyse:surface" />
      <HelpText helpKey="analyse:surface" note>
        Revêtement des voies d'OpenStreetMap à moins de {WAY_MATCH_DEFAULTS.radiusM} m de la trace, demandées à la première
        ouverture de cet onglet puis gardées avec la session. Hors de toute voie : « Inconnu ». « Voir sur la carte » y colore
        la trace selon le revêtement, à la place de la vitesse.
      </HelpText>
      {surfaces.totals && (
        <SurfaceBar totals={surfaces.totals} distanceUnit={distanceUnit}
          shownOnMap={surfaceOnMap} onToggleMap={onToggleMap}
          selected={selectedSurface} onSelect={setSelectedSurface} />
      )}
      {surfaces.status === 'searching' && (
        <div className="ui-muted">Recherche des voies sur OpenStreetMap…</div>
      )}
      {surfaces.status === 'error' && (
        <div className="ui-row-8 ui-center ui-wrap">
          <span className="ui-danger-text">{surfaces.error}</span>
          <Button size="s" onClick={surfaces.retry}>Réessayer</Button>
        </div>
      )}
    </ResizablePanel>
  );
}
