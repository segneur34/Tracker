import { useEffect, useState, useSyncExternalStore } from 'react';
import type { InstallStep } from '../library/firstRun';
import { desktopMemoryPlace } from '../platform/memoryFolder';
import { firstRunStore, installPendingSince, installStepNow, noteInstallDone, onInstallPending, shownFirstRunStep } from './firstRunGuide';
import { useLibraryFields, usePhoneSync } from './useSessionLibrary';

/**
 * La fenêtre du premier lancement (lot 367) vue des composants : l'étape montrée, et ce qui reste à faire de
 * l'installation. Les gestes sont dans `firstRunGuide.ts`.
 */

export const useFirstRun = () => {
  const guide = useSyncExternalStore(firstRunStore.subscribe, firstRunStore.get);
  const { status } = useLibraryFields('status');
  return { ...guide, step: shownFirstRunStep(guide, status) };
};

/**
 * L'étape qui reste à faire d'une installation commencée, `null` s'il n'y en a pas (installation finie, jamais commencée
 * sur ce PC, ou dossier retenu que sa carte dit introuvable ou illisible).
 */
export const usePendingInstall = (): InstallStep | null => {
  const pending = useSyncExternalStore(onInstallPending, installPendingSince) !== null;
  const { status } = useLibraryFields('status');
  const { step: windowStep } = useFirstRun();
  const syncStep = usePhoneSync().step;
  const [left, setLeft] = useState<InstallStep | null>(null);
  const relevant = pending && (status === 'ready' || (status === 'unavailable' && desktopMemoryPlace()?.state === 'none'));

  useEffect(() => {
    if (!relevant) return;
    let alive = true;
    void installStepNow().then((step) => {
      if (!alive) return;
      setLeft(step);
      if (step === null) noteInstallDone();
    });
    return () => { alive = false; };
    // Relu quand la fenêtre se ferme et quand une synchronisation finit.
  }, [relevant, status, windowStep, syncStep]);

  return relevant ? left : null;
};
