import { useEffect } from 'react';
import { beginFirstRun, closeFirstRun, goToFirstRunStep, installStepNow, noteInstallDone } from '../../hooks/firstRunGuide';
import { useFirstRun } from '../../hooks/useFirstRun';
import { useLibraryFields, usePhoneSync } from '../../hooks/useSessionLibrary';
import { desktopMemoryPlace } from '../../platform/memoryFolder';
import FolderStep from './FolderStep';
import PhoneStep from './PhoneStep';
import SyncStep from './SyncStep';
import './firstRun.css';

/**
 * La fenêtre du premier lancement du programme Windows (lot 367, maquette acceptée le 27/12) : le dossier, le téléphone,
 * la première synchronisation, chaque étape pouvant attendre (« Plus tard »). Posée une fois par le cadre (`AppShell`),
 * dans le programme seulement ; elle s'ouvre seule tant qu'aucun dossier n'est retenu, et par « Reprendre
 * l'installation » ensuite. Quand elle s'ouvre et où elle en est : `hooks/firstRunGuide.ts`.
 */
function FirstRunWindow() {
  const { step, choosing } = useFirstRun();
  const { status } = useLibraryFields('status');
  const sync = usePhoneSync();

  // Une synchronisation a eu lieu, même lancée hors de cette fenêtre : il n'y a plus rien à reprendre.
  const synced = sync.step === 'over' && sync.result.kind === 'synced' ? sync.result.outcome : null;
  const done = synced !== null && synced.refusal === null && synced.linkLost === null && synced.error === null && !synced.recordingStarted;
  useEffect(() => {
    if (done) noteInstallDone();
  }, [done]);

  useEffect(() => {
    if (step === 'folder' && status === 'unavailable') beginFirstRun();
    // Dossier ouvert, par cette fenêtre ou par la carte de dessous.
    else if (step === 'folder' && status === 'ready' && !choosing) goToFirstRunStep('next');
  }, [step, status, choosing]);

  useEffect(() => {
    if (step !== 'next' || status === 'opening') return;
    // Dossier retenu introuvable ou illisible : sa carte le dit, ce n'est pas une installation à reprendre.
    if (status === 'needs-permission' || (status === 'unavailable' && desktopMemoryPlace()?.state !== 'none')) {
      closeFirstRun();
      return;
    }
    let alive = true;
    void installStepNow().then((next) => {
      if (!alive) return;
      if (next === null) {
        noteInstallDone();
        closeFirstRun();
      } else goToFirstRunStep(next);
    });
    return () => { alive = false; };
  }, [step, status]);

  switch (step) {
    case 'folder':
      return <FolderStep onClose={closeFirstRun} />;
    case 'phone':
      return <PhoneStep onClose={closeFirstRun} />;
    case 'sync':
      return <SyncStep onClose={closeFirstRun} />;
    default:
      return null;
  }
}

export default FirstRunWindow;
