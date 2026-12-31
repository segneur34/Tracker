import type { DistanceUnit } from '../../core/units';
import type { RouteSurfaces, SurfaceCategory } from '../../planning/surface';
import { HelpText } from '../Help';
import SurfaceBar from '../SurfaceBar';
import Button from '../ui/Button';
import PlanBlock from './PlanBlock';

/** Onglet « surface » de la planification : le revêtement des voies suivies. */
export default function PlanSurfacePanel({ open, onToggle, surfaces, distanceUnit, onMap, onToggleMap, selected, onSelect, onRecompute }: {
  open: boolean;
  onToggle: () => void;
  surfaces: RouteSurfaces;
  distanceUnit: DistanceUnit;
  /** « Voir sur la carte » allumé. */
  onMap: boolean;
  onToggleMap: () => void;
  /** Revêtement en surbrillance sur la carte. */
  selected: SurfaceCategory | null;
  onSelect: (category: SurfaceCategory | null) => void;
  /** Recalcule les tronçons rangés sans leur revêtement. */
  onRecompute: () => void;
}) {
  return (
    <PlanBlock id="planning.surface" label="Surface" open={open} onToggle={onToggle} helpKey="plan:surface">
      <HelpText helpKey="plan:surface" note>
        Revêtement des voies d'OpenStreetMap. Lignes droites et traces importées : « Inconnu ». « Voir sur la carte » y colore
        le tracé selon le revêtement.
      </HelpText>
      {surfaces.totals.length > 0 ? (
        <SurfaceBar totals={surfaces.totals} distanceUnit={distanceUnit}
          shownOnMap={onMap} onToggleMap={onToggleMap}
          selected={selected} onSelect={onSelect} />
      ) : (
        <p className="plan-note">Le revêtement s'affiche dès le premier tronçon calculé.</p>
      )}
      {surfaces.pendingLegs > 0 && (
        <p className="plan-note">Tronçons en calcul : ils s'ajouteront une fois calculés.</p>
      )}
      {surfaces.missingLegs > 0 && (
        <div className="plan-surface__missing">
          <p className="plan-note">
            {surfaces.missingLegs > 1 ? `${surfaces.missingLegs} tronçons enregistrés` : 'Un tronçon enregistré'} avant
            qu'on garde le revêtement : compté « Inconnu ». Le calculer de nouveau le donne, mais le tracé peut
            changer si la carte a changé depuis.
          </p>
          <Button size="s" onClick={onRecompute}>Calculer</Button>
        </div>
      )}
    </PlanBlock>
  );
}
