import { createStore, type Store } from './createStore';

/**
 * Question de confirmation posée dans la fenêtre de l'application (`components/ConfirmHost.tsx`), à la place de celle
 * du navigateur (lot 332). Celle du navigateur arrêtait tout jusqu'à la réponse ; ici la page continue : l'action
 * attend dans `onYes`, et ne part que sur « Confirmer », une seule fois.
 */
export interface ConfirmQuestion {
  message: string;
  /** Suppression ou effacement : bouton rouge. */
  danger: boolean;
}

export interface ConfirmDesk {
  store: Store<ConfirmQuestion | null>;
  ask: (message: string, onYes: () => void, options?: { danger?: boolean }) => void;
  /** Répond à `question` ; sans effet si elle n'est plus celle qui est posée (seconde réponse, page quittée). */
  answer: (question: ConfirmQuestion, yes: boolean) => void;
  /** Retire la question posée sans rien faire (page quittée). */
  dismiss: () => void;
}

export const createConfirmDesk = (): ConfirmDesk => {
  const store = createStore<ConfirmQuestion | null>(null);
  let pending: (() => void) | null = null;
  const close = (): (() => void) | null => {
    const go = pending;
    pending = null;
    store.set(null);
    return go;
  };
  return {
    store,
    // Une question à la fois : une seconde (double appui) est refusée, son action ne part pas.
    ask: (message, onYes, { danger = false } = {}) => {
      if (store.get() !== null) return;
      pending = onYes;
      store.set({ message, danger });
    },
    answer: (question, yes) => {
      if (store.get() !== question) return;
      const go = close();
      if (yes) go?.();
    },
    dismiss: () => {
      if (store.get() !== null) close();
    },
  };
};

export const confirmDesk = createConfirmDesk();

/**
 * Fait `go` après confirmation, ou tout de suite si `question` est `null` (rien à demander). `go` part plus tard : il
 * relit ce qui a pu changer pendant que la fenêtre était ouverte.
 */
export const askThen = (question: string | null, go: () => void, options?: { danger?: boolean }): void => {
  if (question === null) go();
  else confirmDesk.ask(question, go, options);
};
