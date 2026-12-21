import Button from './ui/Button';
import Dialog from './ui/Dialog';

/**
 * Départ de la planification avec un itinéraire pas enregistré : le garder pour plus tard ou le supprimer ; fermer la
 * fenêtre, c'est rester sur la page. `changesSaved` : il modifie un itinéraire rangé, que « Supprimer » ne touche pas.
 */
function LeaveRouteDialog({ changesSaved, onKeep, onDiscard, onStay }: {
  changesSaved: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  return (
    <Dialog title="Itinéraire pas enregistré" onClose={onStay}>
      <p className="ui-hint">
        Gardé, vous le retrouverez en revenant sur cette page.{' '}
        {changesSaved
          ? "Supprimé, seules vos modifications sont perdues : l'itinéraire enregistré reste tel qu'il était."
          : 'Supprimé, il est perdu.'}
      </p>
      <div className="ui-dialog__actions">
        <Button variant="primary" onClick={onKeep}>Garder pour plus tard</Button>
        <Button variant="danger" onClick={onDiscard}>Supprimer</Button>
      </div>
    </Dialog>
  );
}

export default LeaveRouteDialog;
