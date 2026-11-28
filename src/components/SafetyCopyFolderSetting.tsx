import { useEffect, useState } from 'react';
import { errorMessage } from '../core/basics';
import { safetyFolderRefusedText } from '../library/syncReport';
import { chooseSafetyCopyFolder, safetyCopyFolder, safetyCopyFolderChoosable } from '../platform/phoneCable';
import { HelpText, HelpToggle } from './Help';
import Button from './ui/Button';
import './SafetyCopyFolderSetting.css';

/**
 * Dossier des copies de sécurité, dans Réglages › Mémoire, programme Windows seulement (et coquille qui le laisse
 * choisir ; lot 242-3, d'après Gtracker) : le dossier où Tracker copie les deux mémoires avant la première
 * synchronisation d'un téléphone, et « Choisir un autre dossier », qui ouvre la fenêtre de choix de Windows ; le
 * programme retient le dossier choisi et refuse un dossier de la mémoire, ce que la ligne sous le bouton dit.
 */
function SafetyCopyFolderSetting() {
  const [available] = useState(safetyCopyFolderChoosable);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!available) return;
    let alive = true;
    safetyCopyFolder().then(
      (read) => { if (alive) setFolder(read); },
      (err: unknown) => { if (alive) setProblem(errorMessage(err)); },
    );
    return () => { alive = false; };
  }, [available]);

  if (!available) return null;

  const choose = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const choice = await chooseSafetyCopyFolder('Dossier des copies de sécurité');
      setFolder(choice.folder);
      if (choice.outcome === 'insideMemory') setProblem(safetyFolderRefusedText());
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-stack-2">
      <strong className="safety-folder__title">
        Copies de sécurité<HelpToggle helpKey="memoire:copies" label="Copies de sécurité" />
      </strong>
      <HelpText helpKey="memoire:copies">
        Avant la première synchronisation avec un téléphone, Tracker copie les deux mémoires par sécurité dans ce dossier.
        Rien n'y est jamais effacé.
      </HelpText>
      {folder !== null && <p className="ui-hint ui-hint--m ui-m-0 safety-folder__path">{folder}</p>}
      <div className="ui-row-s2 ui-wrap">
        <Button size="s" disabled={busy} onClick={() => void choose()}>Choisir un autre dossier</Button>
      </div>
      {problem !== null && <p className="ui-text-s ui-m-0 ui-danger-text" role="status">{problem}</p>}
    </div>
  );
}

export default SafetyCopyFolderSetting;
