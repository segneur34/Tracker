import { useEffect, useState } from 'react';
import { errorMessage } from '../core/basics';
import { askThen } from '../hooks/confirmDialog';
import { interruptedCopiesText, trashInterruptedQuestion } from '../library/syncReport';
import { interruptedSafetyCopies, trashInterruptedCopies, type InterruptedCopies as Interrupted } from '../platform/phoneCable';
import Button from './ui/Button';

/**
 * Les copies de sécurité interrompues d'une version précédente (dossiers « … incomplète ») : combien, leur poids, et
 * « Mettre à la corbeille de Windows », sur confirmation (lot 368). Dans Réglages › Mémoire et dans le compte rendu
 * d'une synchronisation réussie. Rien ne s'affiche s'il n'y en a pas. Le programme les reconnaît lui-même : la page ne
 * lui donne aucun chemin.
 */
function InterruptedCopies() {
  const [found, setFound] = useState<Interrupted | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Un dossier des copies illisible ne montre rien : ce ménage n'est jamais nécessaire.
    interruptedSafetyCopies().then((read) => { if (alive) setFound(read); }, () => undefined);
    return () => { alive = false; };
  }, []);

  if (found === null || found.count === 0) return null;

  const trash = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await trashInterruptedCopies();
    } catch (err) {
      setProblem(errorMessage(err));
    }
    // Relu dans tous les cas : après un échec, ce qui reste se dit encore.
    setFound(await interruptedSafetyCopies().catch(() => found));
    setBusy(false);
  };

  return (
    <div className="ui-stack-2">
      <p className="ui-hint ui-hint--m ui-m-0">{interruptedCopiesText(found.count, found.bytes)}</p>
      <div className="ui-row-s2 ui-wrap">
        <Button size="s" disabled={busy} onClick={() => askThen(trashInterruptedQuestion(found.count), () => void trash())}>
          Mettre à la corbeille de Windows
        </Button>
      </div>
      {problem !== null && <p className="ui-text-s ui-m-0 ui-danger-text" role="status">{problem}</p>}
    </div>
  );
}

export default InterruptedCopies;
