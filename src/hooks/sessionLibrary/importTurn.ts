import { libraryState, setState, subscribe } from './store';

/**
 * Le tour d'écrire dans la mémoire (`LibraryState.importing`), pris par ce qui part de soi-même ou d'un bandeau : la montre
 * branchée (`watchPlug.ts`) et « Prendre celle de la montre » (`watchTake.ts`). Un import et une synchronisation le
 * tiennent aussi : un seul à la fois.
 */

/**
 * Prend `importing`, libre : aucune synchronisation ni aucun import ne court. Le test et la prise se font d'un même
 * geste, hors de la notification qui l'a réveillé.
 */
export const takeImport = (): Promise<void> =>
  new Promise((resolve) => {
    const tryTake = (): boolean => {
      if (libraryState().importing) return false;
      setState({ importing: true });
      return true;
    };
    if (tryTake()) {
      resolve();
      return;
    }
    let done = false;
    const stop = subscribe(() => {
      queueMicrotask(() => {
        if (done || !tryTake()) return;
        done = true;
        stop();
        resolve();
      });
    });
  });

export const releaseImport = (): void => setState({ importing: false });
