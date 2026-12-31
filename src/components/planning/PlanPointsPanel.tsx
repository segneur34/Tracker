import { formatDistance, type DistanceUnit } from '../../core/units';
import { routeModeLabel, type PlannedRoute, type waypointDistances } from '../../planning/route';
import { IconChevronRight } from '../icons';
import Button from '../ui/Button';
import PlanBlock from './PlanBlock';

/** Onglet « points » de la planification, hors balises : une ligne par point, avec sa distance et la façon d'y venir. */
export default function PlanPointsPanel({
  open, onToggle, route, distances, distanceUnit, looped, loopOn, selected, pointLabel, pointName, pointFill, onSelect, onReorder, onRemove,
}: {
  open: boolean;
  onToggle: () => void;
  route: PlannedRoute;
  distances: ReturnType<typeof waypointDistances>;
  distanceUnit: DistanceUnit;
  looped: boolean;
  /** Mode « Boucle » : A reste le départ, et le retour le dernier tronçon. */
  loopOn: boolean;
  /** Point au bandeau ouvert sur la carte ; `null` : aucun. */
  selected: number | null;
  pointLabel: (index: number) => string;
  /** Nom d'un point au milieu du parcours, en toutes lettres. */
  pointName: (index: number) => string;
  /** Fond de la lettre : départ en vert, arrivée en rouge, les autres en bleu. */
  pointFill: (index: number) => string;
  onSelect: (index: number) => void;
  onReorder: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}) {
  return (
    <PlanBlock id="planning.points" label={`Points (${route.waypoints.length})`} open={open} onToggle={onToggle}>
      {route.waypoints.length === 0 ? (
        <p className="plan-note">Aucun point : touchez la carte pour poser le départ.</p>
      ) : (
        <ol className="plan-points">
          {route.waypoints.map((_, i) => {
            const leg = i > 0 ? route.legs[i - 1] : undefined;
            const last = route.waypoints.length - 1;
            // En mode « Boucle », A reste le départ et le retour, le dernier tronçon : ni l'un ni l'autre ne change de place.
            const fixedLoop = loopOn && looped;
            return (
              <li key={i} className={selected === i ? 'plan-point plan-point--selected' : 'plan-point'}>
                <button type="button" className="plan-point__main" onClick={() => onSelect(i)}>
                  <span className="plan-point__dot" style={{ background: pointFill(i) }}>{pointLabel(i)}</span>
                  <span className="plan-point__text">
                    <strong>{i === 0 ? 'Départ' : i === last ? (looped ? 'Arrivée, retour au départ' : 'Arrivée') : pointName(i)}</strong>
                    <span className="num">
                      {i === 0
                        ? formatDistance(0, distanceUnit)
                        : `${formatDistance(distances[i].cumulativeM, distanceUnit)} · tronçon ${formatDistance(distances[i].legM, distanceUnit)}`}
                    </span>
                    {leg && <span className="plan-point__mode">{routeModeLabel(leg.mode)}</span>}
                  </span>
                </button>
                {!(fixedLoop && i === last) && (
                  <span className="plan-point__actions">
                    <Button size="s" variant="ghost" className="plan-point__move" aria-label={`Monter : ${pointName(i)}`}
                      disabled={i === 0 || (fixedLoop && i === 1)} onClick={() => onReorder(i, i - 1)}>
                      <IconChevronRight size={16} style={{ transform: 'rotate(-90deg)' }} />
                    </Button>
                    <Button size="s" variant="ghost" className="plan-point__move" aria-label={`Descendre : ${pointName(i)}`}
                      disabled={i === last || (fixedLoop && (i === 0 || i === last - 1))}
                      onClick={() => onReorder(i, i + 1)}>
                      <IconChevronRight size={16} style={{ transform: 'rotate(90deg)' }} />
                    </Button>
                    <Button size="s" variant="ghost" onClick={() => onRemove(i)}>Retirer</Button>
                  </span>
                )}
                {leg?.status === 'error' && <p className="plan-point__error">{leg.error}</p>}
                {leg?.status === 'pending' && <p className="plan-point__pending">Calcul du tronçon…</p>}
              </li>
            );
          })}
        </ol>
      )}
    </PlanBlock>
  );
}
