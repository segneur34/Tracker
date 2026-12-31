import { roundBearingDeg } from '../../core/angles';
import { formatDistance, toDisplayDistance, type DistanceUnit } from '../../core/units';
import type { CourseLeg, RouteTotals } from '../../planning/route';
import { IconChevronDown } from '../icons';
import Button from '../ui/Button';
import PlanBlock from './PlanBlock';
import PlanRouteActions, { type PlanRouteActionsProps } from './PlanRouteActions';
import PlanTraceHelp from './PlanTraceHelp';

/** Onglet « tracé et balises » d'un parcours (voile et surf, lot 236) : ses chiffres, ses actions et une ligne par balise. */
export default function PlanMarksPanel({
  open, onToggle, totals, distanceUnit, legs, markCount, pointLabel, pointFill, openMark, setOpenMark, onMove, onRemove, actions,
}: {
  open: boolean;
  onToggle: () => void;
  totals: RouteTotals;
  distanceUnit: DistanceUnit;
  /** Bords du parcours : le i-ième va de la balise i à la suivante. */
  legs: CourseLeg[];
  /** Balises du parcours, sans le retour au départ d'une boucle. */
  markCount: number;
  pointLabel: (index: number) => string;
  /** Fond du numéro : départ en vert, arrivée en rouge, les autres en bleu. */
  pointFill: (index: number) => string;
  /** Balise dépliée (Monter, Descendre, Retirer) ; `null` : aucune. L'état est à la page. */
  openMark: number | null;
  setOpenMark: (index: number | null) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  actions: PlanRouteActionsProps;
}) {
  const { planner: { route }, looped } = actions;
  return (
    <PlanBlock id="planning.trace-balises" label={`Tracé et balises (${markCount})`} open={open}
      onToggle={onToggle} helpKey="plan:trace">
      <PlanTraceHelp>
        <li>Touchez la carte pour poser les balises : 1, puis 2, puis 3… Le départ est en vert, l'arrivée en rouge.</li>
        <li>Les balises sont reliées en ligne droite : sur l'eau, pas de chemin à suivre.</li>
        <li>Touchez le parcours pour insérer une balise entre deux autres ; faites glisser une balise pour la déplacer.</li>
        <li>Touchez une balise pour la retirer ; touchez la 1 pour boucler, retour au départ.</li>
        <li>« Précédent » défait la dernière modification. Touchez une balise de la liste pour la monter, la descendre ou la retirer.</li>
        <li>Le crayon, sur la carte, verrouille le parcours pour la déplacer sans poser de balise ; un parcours rangé s'ouvre verrouillé, le crayon le rend modifiable.</li>
        <li>
          En navigation (« Partir »), chaque balise, départ compris, se valide en passant près d'elle, avec des bips de plus en plus
          rapides à l'approche ; « Passer » saute une balise. Distances, rythme et vibration se règlent dans Réglages.
        </li>
        <li>« Charger un GPX » reprend telle quelle une trace téléchargée ailleurs ; touchez-la pour y poser des balises.</li>
      </PlanTraceHelp>
      <div className="plan-stats">
        <div className="plan-stat"><span>Distance</span><strong className="num">{formatDistance(totals.distanceM, distanceUnit, toDisplayDistance(totals.distanceM, distanceUnit) >= 100 ? 1 : 2)}</strong></div>
        <div className="plan-stat"><span>Balises</span><strong className="num">{markCount}</strong></div>
        <div className="plan-stat">
          <span>Plus long bord</span>
          <strong className="num">{legs.length > 0 ? formatDistance(Math.max(...legs.map((l) => l.distanceM)), distanceUnit) : '—'}</strong>
        </div>
      </div>
      <PlanRouteActions className="plan-actions plan-actions--course" {...actions} />
      {route.waypoints.length === 0 ? (
        <p className="plan-note">Touchez la carte pour poser le départ, puis les balises.</p>
      ) : (
        <ol className="plan-points plan-marks">
          {route.waypoints.map((_, i) => {
            const last = route.waypoints.length - 1;
            const bord = i > 0 ? legs[i - 1] : undefined;
            const leg = i > 0 ? route.legs[i - 1] : undefined;
            const unfolded = openMark === i;
            const end = i === last && i > 0 ? (looped ? ' · retour au départ' : ' · arrivée') : '';
            return (
              <li key={i} className={unfolded ? 'plan-point plan-mark plan-point--selected' : 'plan-point plan-mark'}>
                <button type="button" className="plan-mark__main" aria-expanded={unfolded}
                  onClick={() => setOpenMark(unfolded ? null : i)}>
                  <span className="plan-point__dot" style={{ background: pointFill(i) }}>{pointLabel(i)}</span>
                  <span className="plan-mark__text num">
                    {bord ? <><strong>{formatDistance(bord.distanceM, distanceUnit)}</strong> · {roundBearingDeg(bord.bearingDeg)}°</> : <strong>Départ</strong>}
                    {end && <span className="plan-mark__end">{end}</span>}
                  </span>
                  <IconChevronDown size={16} className={unfolded ? 'plan-mark__chevron plan-mark__chevron--open' : 'plan-mark__chevron'} />
                </button>
                {unfolded && (
                  <span className="plan-mark__actions">
                    <Button size="s" disabled={i === 0} onClick={() => onMove(i, i - 1)}>Monter</Button>
                    <Button size="s" disabled={i === last} onClick={() => onMove(i, i + 1)}>Descendre</Button>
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
