import { useEffect, useState } from 'react';
import { errorMessage } from '../core/basics';
import { safetyFolderRefusedText } from '../library/syncReport';
import { chooseSafetyCopyFolder, phoneCableAvailable, safetyCopyFolder } from '../platform/phoneCable';
import { HelpText, HelpToggle } from './Help';
import InterruptedCopies from './InterruptedCopies';
import Button from './ui/Button';
import './SafetyCopyFolderSetting.css';

/**
 * Dossier des copies de sécurité, dans Réglages › Mémoire, programme Windows seulement (et coquille qui le laisse
 * choisir ; lot 242-3, d'après Gtracker) : le dossier où Tracker garde l'ancienne version des fichiers que remplace la
 * première synchronisation d'un téléphone (lot 368), et « Choisir un autre dossier », qui ouvre la fenêtre de choix de
 * Windows ; le programme retient le dossier choisi et refuse un dossier de la mémoire, ou un dossier où rien ne s'écrit
 * (lot 366), ce que la ligne sous le bouton dit, avec un dossier conseillé si le dossier actuel ne convient pas non
 * plus. Dessous, les copies interrompues d'une version précédente (`InterruptedCopies`).
 */
function SafetyCopyFolderSetting() {
  const [available] = useState(phoneCableAvailable);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Dossier conseillé à la place de celui qu'on vient de refuser (« Utiliser ce dossier »). */
  const [advised, setAdvised] = useState<string | null>(null);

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

  const choose = async (useAdvised = false) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setAdvised(null);
    try {
      const choice = await chooseSafetyCopyFolder('Dossier des copies de sécurité', useAdvised);
      setFolder(choice.folder);
      setAdvised(choice.advised ?? null);
      if (choice.outcome === 'insideMemory') setProblem(safetyFolderRefusedText());
      if (choice.outcome === 'refused') setProblem(choice.reason ?? null);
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
        Avant la première synchronisation d'un téléphone, Tracker garde ici l'ancienne version des fichiers qu'il remplace.
        Sur un ordinateur neuf, il n'y a rien à garder.
      </HelpText>
      {folder !== null && <p className="ui-hint ui-hint--m ui-m-0 safety-folder__path">{folder}</p>}
      <div className="ui-row-s2 ui-wrap">
        <Button size="s" disabled={busy} onClick={() => void choose()}>Choisir un autre dossier</Button>
      </div>
      {problem !== null && <p className="ui-text-s ui-m-0 ui-danger-text" role="status">{problem}</p>}
      {advised !== null && (
        <div className="ui-row-s2 ui-wrap">
          <Button size="s" variant="primary" disabled={busy} onClick={() => void choose(true)}>Utiliser ce dossier</Button>
        </div>
      )}
      <InterruptedCopies key={folder} />
    </div>
  );
}

export default SafetyCopyFolderSetting;
