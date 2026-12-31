import Button from '../ui/Button';

/** Sous la carte, hors des onglets : l'état du calcul se voit même onglet Tracé fermé. */
export default function PlanStatus({ loadError, tracePending, returnPending, returnStatus, onOtherReturn, firstError, errorLegs, onRetry }: {
  /** Échec du chargement d'un GPX. */
  loadError: string | null;
  /** Tronçons de l'aller encore en calcul. */
  tracePending: number;
  returnPending: boolean;
  /** Ligne d'état du retour calculé (`loopReturnText`). */
  returnStatus: string | null;
  onOtherReturn: () => void;
  /** Raison du premier tronçon en échec, et leur nombre. */
  firstError: string | null;
  errorLegs: number;
  onRetry: () => void;
}) {
  return (
    <>
      {loadError && <div className="ui-alert ui-alert--warning">{loadError}</div>}
      {tracePending > 0 && (
        <div className="plan-status">Calcul du tracé… ({tracePending} tronçon{tracePending > 1 ? 's' : ''})</div>
      )}
      {tracePending === 0 && returnPending && <div className="plan-status">Calcul du retour…</div>}
      {returnStatus && (
        <div className="plan-status plan-loop-status">
          <span>{returnStatus}</span>
          <Button size="s" onClick={onOtherReturn}>Autre retour</Button>
        </div>
      )}
      {firstError && (
        <div className="ui-alert ui-alert--warning plan-error">
          <span>{errorLegs > 1 ? `${errorLegs} tronçons en ligne droite. ` : ''}{firstError}</span>
          <Button size="s" onClick={onRetry}>Réessayer</Button>
        </div>
      )}
    </>
  );
}
