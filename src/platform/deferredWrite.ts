/**
 * Écriture différée d'un document tenu en mémoire (index des tuiles, traces et
 * images des vignettes) : réécrit après un temps de calme, ou aussitôt quand
 * la page est quittée ou cachée. Une écriture refusée ne remonte pas et n'est
 * pas reprogrammée : le document reste à écrire, le prochain changement ou le
 * prochain `flush` la retente.
 */

export interface DeferredWrite {
  /** Le document a changé : il sera écrit après `delayMs` sans autre changement. */
  schedule(): void;
  /** Écrit aussitôt le document s'il a changé depuis sa dernière écriture. */
  flush(): Promise<void>;
  /** Oublie le changement en attente : il n'y a plus rien à écrire. */
  cancel(): void;
}

export interface DeferredWriteOptions {
  /** Calme après le dernier changement, en ms, avant d'écrire. */
  delayMs: number;
  /** Écrit le document entier ; lève si l'écriture est refusée. */
  write: () => Promise<void>;
  /** Faux : rien n'est écrit pour l'instant, et le document reste à écrire. */
  canWrite?: () => boolean;
}

/** Écriture différée d'un document ou d'un index : après un temps de calme, ou aussitôt par `flush`. */
export const createDeferredWrite =({ delayMs, write, canWrite }: DeferredWriteOptions): DeferredWrite => {
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stopTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const flush = async (): Promise<void> => {
    stopTimer();
    if (!dirty || canWrite?.() === false) return;
    // Avant d'écrire : un changement pendant l'écriture est repris par la suivante.
    dirty = false;
    try {
      await write();
    } catch {
      dirty = true;
    }
  };

  return {
    schedule: () => {
      dirty = true;
      stopTimer();
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    cancel: () => {
      stopTimer();
      dirty = false;
    },
  };
};
