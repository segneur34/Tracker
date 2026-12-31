import { Fragment } from 'react';
import { WAY_TYPES } from '../../planning/brouterProfile';
import { WAY_TYPE_HINT, WAY_TYPE_LABEL } from '../../planning/route';
import PlanBlock from './PlanBlock';
import PlanRouteActions, { type PlanRouteActionsProps } from './PlanRouteActions';
import PlanTraceHelp from './PlanTraceHelp';

/** Onglet « tracé » de la planification, hors balises : son mode d'emploi et les actions sur le tracé entier. */
export default function PlanTracePanel({ open, onToggle, loopRatio, actions }: {
  open: boolean;
  onToggle: () => void;
  /** Retour d'une boucle : au plus tant de fois l'aller (Réglages). */
  loopRatio: number | null;
  actions: PlanRouteActionsProps;
}) {
  return (
    <PlanBlock id="planning.trace" label="Tracé" open={open} onToggle={onToggle} helpKey="plan:trace">
      <PlanTraceHelp>
        <li>Touchez la carte pour poser un point : A, puis B, puis C… Le départ est en vert, l'arrivée en rouge.</li>
        <li>Touchez le tracé pour insérer un point entre deux autres.</li>
        <li>Le crayon, sur la carte, verrouille l'itinéraire pour la déplacer sans poser de point ; un itinéraire rangé s'ouvre verrouillé, le crayon le rend modifiable.</li>
        <li>Faites glisser un point pour le déplacer : seuls ses deux tronçons sont recalculés.</li>
        <li>Touchez un point pour le retirer, ou changer la façon d'y venir ; touchez A pour boucler, par les chemins ou en ligne droite.</li>
        <li>
          « Boucle », au-dessus de la carte : posez l'aller, l'itinéraire revient toujours au départ. Le retour évite les voies de
          l'aller tant qu'il ne dépasse pas {loopRatio ?? '—'} fois sa longueur (réglable dans Réglages) ; sinon, c'est le retour le
          plus court. « Autre retour » en propose une variante ; touchez le retour pour y poser un point et le modeler. A reste le
          départ : faites-le glisser pour le déplacer.
        </li>
        <li>« Précédent », sur la carte, défait la dernière modification.</li>
        <li>La liste des points permet aussi de changer leur ordre.</li>
        <li>
          Les types de voie cochés au-dessus de la carte valent pour tout l'itinéraire, recalculé dès qu'on les change, et pour les points
          suivants ; on peut en cocher plusieurs. Choisir une activité coche les siens, réglés dans sa carte de Réglages. Une trace importée
          garde son tracé. Le calcul demande du réseau.
        </li>
        <li>
          {WAY_TYPES.map((t, i) => (
            <Fragment key={t}>
              « {WAY_TYPE_LABEL[t]} » : {WAY_TYPE_HINT[t]}{i < WAY_TYPES.length - 1 ? ' ; ' : '. '}
            </Fragment>
          ))}
          Une voie est rangée selon ce qu'elle est : une route en terre ou en gravier compte comme piste, une piste goudronnée comme route.
        </li>
        <li>
          Le calcul suit les types cochés et prend les autres quand ils évitent un détour. À vélo, un type plus facile reste permis
          (une route pour rejoindre une piste), un plus dur est évité d'autant plus qu'il est dur ; à pied, tous se valent.
          Les grandes routes non cochées sont toujours évitées.
        </li>
        <li>
          Les règles d'accès suivent l'activité : à pied, escaliers permis et sens interdits ignorés ; à vélo, sens interdits respectés,
          et voies notées difficiles sur la carte (difficulté VTT 3 ou plus, randonnée T3 ou plus, escaliers) évitées même cochées.
        </li>
        <li>« Charger un GPX » reprend telle quelle une trace téléchargée ailleurs. Touchez-la pour y poser un point ; un point déplacé refait ses tronçons dans le mode choisi.</li>
      </PlanTraceHelp>
      <PlanRouteActions className="plan-actions" {...actions} />
    </PlanBlock>
  );
}
