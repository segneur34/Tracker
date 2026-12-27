import { STORAGE_KEYS } from '../core/storageKeys';
import { firstRunOpens, nextInstallStep, parseStoredFirstRun, resumeStillValid, type InstallStep, type StoredFirstRun } from '../library/firstRun';
import { desktopMemoryPlace } from '../platform/memoryFolder';
import { isDesktopApp } from '../platform/runtime';
import { jsonStore } from '../platform/storage';
import { wirelessAvailable, wirelessPhones } from '../platform/wirelessPhone';
import { createStore } from './createStore';
import { chooseFolder, phoneHistory, readLibraryState, type FolderChoice } from './useSessionLibrary';

/**
 * Où en est la fenêtre du premier lancement du programme Windows (lot 367), hors de tout composant : l'étape montrée,
 * et ce qui est rangé sur le PC (`tracker.premierLancement`) pour reprendre l'installation.
 *
 * - Elle s'ouvre seule tant qu'aucun dossier n'est retenu (`firstRunOpens`), une fois par lancement : « Plus tard » la
 *   ferme jusqu'au suivant. Un dossier choisi, elle ne revient que par « Reprendre l'installation ».
 * - `pending` est posé à la première ouverture et ôté quand une synchronisation a eu lieu. C'est une heure : une
 *   synchronisation d'avant (dossier repris d'un autre PC) ne compte pas pour cette installation. Absent (PC déjà servi
 *   avant ce lot), « Reprendre l'installation » ne se montre jamais.
 * - Un dossier qui porte des réglages fait recharger la page (`applySettingsChange`) : `resumeAt`, posé juste avant de
 *   l'adopter, rouvre la fenêtre à l'étape suivante. Il n'est pas ôté aussitôt le dossier choisi, la page n'étant pas
 *   encore partie à ce moment-là.
 */

interface FirstRunGuide {
  /** `next` : l'étape suivante se cherche (`resolveNextStep`) ; `null` : fenêtre fermée, ou pas encore ouverte. */
  step: InstallStep | 'next' | null;
  /** Fermée par l'utilisateur pendant ce lancement. */
  closed: boolean;
  /** Un dossier est en train d'être adopté. */
  choosing: boolean;
  /** Le dossier adopté quand ce n'est pas celui qui était proposé, redit à l'étape du téléphone. */
  elsewhere: string | null;
}

/** Le temps qu'une page qui se recharge met à partir ; au-delà, elle est toujours là et la reprise n'a plus d'objet. */
const RELOAD_WAIT_MS = 5000;

export const firstRunStore = createStore<FirstRunGuide>({ step: null, closed: false, choosing: false, elsewhere: null });

const stored = (): StoredFirstRun => parseStoredFirstRun(jsonStore.read<unknown>(STORAGE_KEYS.premierLancement));
const store = (patch: Partial<StoredFirstRun>): void => {
  const now = stored();
  const next = { ...now, ...patch };
  if (next.pending !== now.pending || next.resumeAt !== now.resumeAt) jsonStore.write(STORAGE_KEYS.premierLancement, next);
};

/** Heure où l'installation a commencé, `null` si elle est finie ou n'a jamais commencé sur ce PC. */
export const installPendingSince = (): number | null => stored().pending;
export const onInstallPending = (listener: () => void): (() => void) => jsonStore.subscribeKey(STORAGE_KEYS.premierLancement, listener);

/** L'étape montrée, fenêtre pas encore ouverte comprise ; `null` : rien à montrer. */
export const shownFirstRunStep = (guide: FirstRunGuide, status: string): FirstRunGuide['step'] =>
  guide.step ?? (firstRunOpens({ desktop: isDesktopApp(), status, place: desktopMemoryPlace()?.state ?? null, closed: guide.closed }) ? 'folder' : null);

/** Vrai tant que la fenêtre est à l'écran, ou sur le point d'y être : celle de « Synchroniser » ne s'ouvre pas par-dessus. */
export const firstRunShown = (): boolean => shownFirstRunStep(firstRunStore.get(), readLibraryState().status) !== null;

export const goToFirstRunStep = (step: InstallStep | 'next'): void => firstRunStore.patch({ step });

/** La fenêtre vient de s'ouvrir sur l'étape du dossier : l'installation est commencée. */
export const beginFirstRun = (): void => {
  if (stored().pending === null) store({ pending: Date.now() });
  if (firstRunStore.get().step === null) goToFirstRunStep('folder');
};

/** « Plus tard », ×, Échap, ou la fin : la fenêtre ne revient plus seule pendant ce lancement. */
export const closeFirstRun = (): void => {
  store({ resumeAt: null });
  firstRunStore.patch({ step: null, closed: true });
};

/** « Reprendre l'installation », dans Réglages › Mémoire. */
export const resumeFirstRun = (): void => firstRunStore.patch({ step: 'next', closed: false });

/** Une synchronisation a eu lieu : l'installation est finie. */
export const noteInstallDone = (): void => store({ pending: null });

/**
 * Adopte le dossier que la fenêtre montre. `elsewhere` : ce dossier quand ce n'est pas celui qui était proposé. Rend
 * l'issue ; la page peut se recharger avant.
 */
export const adoptFirstRunFolder = async (start: 'candidate' | 'advised', elsewhere: string | null): Promise<FolderChoice> => {
  firstRunStore.patch({ choosing: true });
  store({ resumeAt: Date.now() });
  try {
    const choice = await chooseFolder(start);
    // Fenêtre fermée pendant l'ouverture du dossier : rien à reprendre.
    const goesOn = choice.outcome === 'chosen' && firstRunStore.get().step !== null;
    store({ resumeAt: goesOn ? Date.now() : null });
    if (goesOn) {
      firstRunStore.patch({ elsewhere });
      setTimeout(() => store({ resumeAt: null }), RELOAD_WAIT_MS);
    }
    return choice;
  } finally {
    firstRunStore.patch({ choosing: false });
  }
};

/** L'étape qui reste à faire d'après les faits, `null` si l'installation est finie. */
export const installStepNow = async (): Promise<InstallStep | null> => {
  const { status, folderKind } = readLibraryState();
  const history = await phoneHistory();
  const since = stored().pending;
  const phones = wirelessAvailable() ? await wirelessPhones().catch(() => []) : null;
  return nextInstallStep({
    folder: status === 'ready' && folderKind === 'disk',
    phone: phones === null ? 'unavailable' : phones.length > 0 ? 'known' : 'unknown',
    synced: history !== null && history.syncedAtMs !== null && since !== null && history.syncedAtMs >= since,
  });
};

/**
 * À appeler au démarrage : la page vient d'être rechargée par l'adoption d'un dossier, la fenêtre reprend à l'étape
 * suivante. La marque ne sert qu'une fois.
 */
export const startFirstRunGuide = (): void => {
  if (!isDesktopApp()) return;
  const { resumeAt } = stored();
  if (resumeAt === null) return;
  store({ resumeAt: null });
  if (resumeStillValid(resumeAt, Date.now())) goToFirstRunStep('next');
};
