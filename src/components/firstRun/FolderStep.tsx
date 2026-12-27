import { useEffect, useState } from 'react';
import { adoptFirstRunFolder } from '../../hooks/firstRunGuide';
import { useFirstRun } from '../../hooks/useFirstRun';
import { inspectFolder, type FolderChoice, type FolderInspection } from '../../hooks/useSessionLibrary';
import { IN_ONEDRIVE_TEXT, countSessions, firstRunRefusalText, foundSessionsText } from '../../library/firstRun';
import { desktopMemoryPlace, type DesktopCandidate } from '../../platform/memoryFolder';
import Button from '../ui/Button';
import FirstRunFrame from './FirstRunFrame';

/** Ce que montre l'étape : le dossier proposé, un dossier déjà rempli, un refus, ou rien à proposer. */
type View =
  | { kind: 'proposed'; path: string }
  | { kind: 'filled'; path: string; count: number }
  | { kind: 'refused'; text: string; advised: string | null }
  | { kind: 'choose' };

/** Le dossier proposé par le programme, `null` s'il n'a pas pu en donner un. */
const proposalNow = () => {
  const place = desktopMemoryPlace();
  return place?.state === 'none' ? place.proposal : null;
};

/** Ce dossier, sauf si c'est celui qui était proposé : l'étape du téléphone le redit. */
const elsewhereOf = (path: string, proposed: string | null): string | null =>
  proposed !== null && path.toLowerCase() === proposed.toLowerCase() ? null : path;

/** L'écran d'un dossier qui n'a pas été pris. `added` : le refus porte sur le `Tracker` à créer dedans. */
const refusedView = (outcome: Extract<FolderChoice | FolderInspection, { outcome: 'refused' | 'failed' }>, added: boolean): View =>
  outcome.outcome === 'failed' ? { kind: 'refused', text: outcome.text, advised: null }
    : { kind: 'refused', text: outcome.refusal ? firstRunRefusalText(outcome.refusal, added) : outcome.text, advised: outcome.advised };

/**
 * Première étape : où garder les sorties. Le dossier proposé d'abord ; un autre, désigné dans la fenêtre de Windows, est
 * pris aussitôt s'il est vide, et montré avec ce qu'il contient sinon ; un dossier où Windows refuse d'écrire se dit, avec
 * un dossier qui marche. Rien n'est écrit avant le clic, et l'étape avance d'elle-même une fois le dossier ouvert.
 */
function FolderStep({ onClose }: { onClose: () => void }) {
  const { choosing } = useFirstRun();
  const [proposal] = useState(proposalNow);
  /** `null` : le dossier proposé se lit encore. */
  const [view, setView] = useState<View | null>(proposal === null ? { kind: 'choose' } : null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (proposal === null) return;
    let alive = true;
    void inspectFolder('proposed').then((read) => {
      if (!alive) return;
      if (read.outcome === 'found') {
        const count = countSessions(read.folder.sessions);
        setView(count > 0 ? { kind: 'filled', path: read.folder.memory, count } : { kind: 'proposed', path: read.folder.memory });
      } else setView(read.outcome === 'cancelled' ? { kind: 'choose' } : refusedView(read, false));
    });
    return () => { alive = false; };
  }, [proposal]);

  /** Prend le dossier lu (`candidate`) ou conseillé ; ouvert, la fenêtre passe à l'étape suivante. */
  const adopt = async (start: 'candidate' | 'advised', path: string, added: boolean) => {
    const choice = await adoptFirstRunFolder(start, elsewhereOf(path, proposal?.chemin ?? null));
    if (choice.outcome === 'refused' || choice.outcome === 'failed') setView(refusedView(choice, added));
  };

  /** `added` d'un dossier choisi : gardé avec lui pour le refus qui suivrait. */
  const [candidate, setCandidate] = useState<DesktopCandidate | null>(null);

  const pick = async () => {
    setPicking(true);
    const read = await inspectFolder('documents');
    setPicking(false);
    if (read.outcome === 'cancelled') return;
    if (read.outcome !== 'found') return setView(refusedView(read, false));
    const { folder } = read;
    setCandidate(folder);
    const count = countSessions(folder.sessions);
    if (count > 0) return setView({ kind: 'filled', path: folder.memory, count });
    await adopt('candidate', folder.memory, folder.inside);
  };

  if (choosing) {
    return (
      <FirstRunFrame title="Ouverture du dossier…" step="folder" screen="ouverture" later={false} onClose={onClose}>
        <p className="first-run__quiet" role="status">Tracker lit ce qui s'y trouve.</p>
      </FirstRunFrame>
    );
  }
  if (view === null) return null;

  const title = view.kind === 'refused' ? 'Ce dossier ne convient pas' : view.kind === 'filled' ? 'Ce dossier contient déjà vos sorties' : 'Bienvenue dans Tracker';
  const usable = view.kind === 'refused' ? view.advised : view.kind === 'choose' ? null : view.path;
  const use = () => void (view.kind === 'refused' ? adopt('advised', usable ?? '', false) : adopt('candidate', usable ?? '', candidate?.inside ?? false));
  const actions = (
    <>
      <Button variant={usable === null ? 'primary' : 'secondary'} disabled={picking} onClick={() => void pick()}>Choisir un autre endroit</Button>
      {usable !== null && <Button variant="primary" disabled={picking} onClick={use}>Utiliser ce dossier</Button>}
    </>
  );

  return (
    <FirstRunFrame title={title} step="folder" screen={view.kind} onClose={onClose} actions={actions}>
      {view.kind === 'refused' && <div className="first-run__alert" role="alert">{view.text}</div>}
      {view.kind === 'refused' && <p>{view.advised === null ? 'Choisissez un autre endroit.' : "Celui-ci marche, Tracker vient de l'essayer :"}</p>}
      {view.kind === 'proposed' && <p>Vos sorties seront gardées dans ce dossier de votre PC :</p>}
      {view.kind === 'choose' && <p>Choisissez où garder vos sorties sur ce PC.</p>}
      {usable !== null && <div className="first-run__path">{usable}</div>}
      {view.kind === 'filled' && <p>{foundSessionsText(view.count)}</p>}
      {view.kind === 'proposed' && (
        <p className="first-run__quiet">
          Tracker le crée tout seul. Si vous choisissez un autre endroit, il y crée aussi son dossier «&nbsp;Tracker&nbsp;».
        </p>
      )}
      {view.kind === 'choose' && <p className="first-run__quiet">Tracker y crée son dossier «&nbsp;Tracker&nbsp;».</p>}
      {view.kind === 'proposed' && proposal?.documentsOneDrive && (
        <p className="first-run__quiet">
          Vos Documents sont dans OneDrive, qui peut gêner l'enregistrement des fichiers : le dossier proposé est hors de OneDrive.
        </p>
      )}
      {view.kind === 'proposed' && proposal?.oneDrive && <p className="first-run__quiet">{IN_ONEDRIVE_TEXT}</p>}
    </FirstRunFrame>
  );
}

export default FolderStep;
