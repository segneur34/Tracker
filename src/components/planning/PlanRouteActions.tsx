import type { ChangeEvent } from 'react';
import type { RoutePlanner } from '../../hooks/usePlannedRoute';
import type { RouteMode } from '../../planning/route';
import { isNativeApp } from '../../platform/runtime';
import { IconFile, IconUndo } from '../icons';
import Button from '../ui/Button';

/** Ce que les actions sur le tracé reçoivent de la page, dans l'onglet « tracé » et dans « tracé et balises ». */
export interface PlanRouteActionsProps {
  planner: RoutePlanner;
  /** Mode des éditions : sur un parcours de balises, toujours la ligne droite. */
  editMode: RouteMode;
  /** Mode « Boucle » : l'itinéraire est toujours bouclé, « Boucler » n'a rien à faire. */
  loopOn: boolean;
  looped: boolean;
  /** Rien à effacer, ou un enregistrement en cours. */
  cannotErase: boolean;
  onErase: () => void;
  onLoadGpx: (event: ChangeEvent<HTMLInputElement>) => void;
}

/** Rangée d'actions sur le tracé entier : défaire, inverser, boucler, charger un GPX, effacer. */
export default function PlanRouteActions({ className, planner, editMode, loopOn, looped, cannotErase, onErase, onLoadGpx }: PlanRouteActionsProps & {
  className: string;
}) {
  const tooShort = planner.route.waypoints.length < 2;
  return (
    <div className={className}>
      <Button size="s" onClick={planner.undo} disabled={!planner.canUndo}>
        <IconUndo size={16} />
        Précédent
      </Button>
      <Button size="s" onClick={planner.reverse} disabled={tooShort}>Inverser</Button>
      {/* En mode « Boucle », l'itinéraire est toujours bouclé. */}
      {!loopOn && (
        <Button size="s" onClick={() => planner.closeLoop(editMode)} disabled={tooShort || looped}>Boucler</Button>
      )}
      {!loopOn && editMode !== 'straight' && (
        <Button size="s" onClick={() => planner.closeLoop('straight')} disabled={tooShort || looped}>
          Boucler en ligne droite
        </Button>
      )}
      <label className="ui-btn ui-btn--secondary ui-btn--s">
        <IconFile size={16} />
        Charger un GPX
        {/* Sur le téléphone, pas de filtre : Android grise parfois les GPX. Le contenu est vérifié à la lecture. */}
        <input type="file" accept={isNativeApp() ? undefined : '.gpx'} hidden onChange={onLoadGpx} />
      </label>
      <Button size="s" variant="ghost" onClick={onErase} disabled={cannotErase}>Tout effacer</Button>
    </div>
  );
}
