import type { useSessionDraft } from '../hooks/useSessionDraft';
import Button from './ui/Button';

interface SessionSaveBarProps {
  draft: ReturnType<typeof useSessionDraft>;
}

/**
 * Barre « Enregistrer la session » d'une page d'analyse : ce qui a changé
 * depuis le dernier enregistrement, Annuler et Enregistrer. Rien sans
 * brouillon, ni pour une session hors de la mémoire, dont la fiche ne peut
 * pas être écrite.
 */
function SessionSaveBar({ draft }: SessionSaveBarProps) {
  if (!draft.savable || !draft.dirty) return null;
  return (
    <div className="ui-savebar ui-savebar--dirty">
      <span><strong>Non enregistré</strong> : {draft.changedText}.</span>
      <span className="ui-savebar__actions">
        <Button onClick={draft.cancel}>Annuler</Button>
        <Button variant="primary" onClick={draft.save}>Enregistrer la session</Button>
      </span>
    </div>
  );
}

export default SessionSaveBar;
