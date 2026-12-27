import { resumeFirstRun } from '../../hooks/firstRunGuide';
import { usePendingInstall } from '../../hooks/useFirstRun';
import Button from '../ui/Button';

/**
 * « Reprendre l'installation », dans Réglages › Mémoire du programme Windows (lot 367) : rouvre la fenêtre du premier
 * lancement à l'étape qui reste. Rien quand l'installation est finie, ou n'a jamais commencé sur ce PC.
 */
function ResumeInstallButton() {
  if (usePendingInstall() === null) return null;
  return (
    <div className="ui-row-s2 ui-wrap">
      <Button variant="primary" onClick={resumeFirstRun}>Reprendre l'installation</Button>
    </div>
  );
}

export default ResumeInstallButton;
