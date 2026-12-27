import { computerSyncText } from '../library/computerLink';
import { useComputerSyncNow } from '../hooks/useComputerLink';

/**
 * Bandeau du téléphone pendant une synchronisation que l'ordinateur annonce (lot 369), dans le cadre de toutes les
 * pages : laisser Tracker à l'écran, ou dire que la liaison coupée se refait. Rien à y faire, rien à fermer : il part
 * avec la synchronisation, ou une minute après le dernier signe de l'ordinateur.
 */
function ComputerSyncNotice() {
  const now = useComputerSyncNow();
  return now === null ? null : (
    <div className="shell-notice" role="status">
      <span className="shell-notice__text">{computerSyncText(now)}</span>
    </div>
  );
}

export default ComputerSyncNotice;
