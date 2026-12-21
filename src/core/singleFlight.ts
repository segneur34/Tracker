/**
 * File « un passage à la fois » : un travail de fond demandé de plusieurs endroits, dont un second demandé pendant le
 * premier ne part pas à côté de lui (deux imports de la même session, deux requêtes ensemble), mais après.
 */
export interface SingleFlight {
  /** Lance un passage ; pendant un passage, en demande un autre après lui. Rend la fin du passage en cours. Ne lève pas. */
  request: () => Promise<void>;
  /** Passage en cours, `null` s'il n'y en a pas. */
  running: () => Promise<void> | null;
}

/**
 * `pass` reçoit `takeAgain`, qui rend vrai si un autre passage a été demandé depuis le début de celui-ci ou le dernier
 * appel, et l'oublie : à lui d'en tenir compte, là où il a fini son travail (jamais s'il s'arrête pour attendre autre
 * chose, qui le relancera). Un passage neuf repart de zéro : il relit tout, et n'a rien à refaire pour une demande qu'un
 * passage d'avant a laissée. `onError` : l'erreur d'un passage, qui le finit.
 */
export const singleFlight = (pass: (takeAgain: () => boolean) => Promise<void>, onError: (err: unknown) => void): SingleFlight => {
  let current: Promise<void> | null = null;
  let again = false;
  const takeAgain = (): boolean => {
    const asked = again;
    again = false;
    return asked;
  };
  return {
    request: () => {
      if (current) {
        again = true;
        return current;
      }
      again = false;
      current = pass(takeAgain).catch(onError).finally(() => {
        current = null;
      });
      return current;
    },
    running: () => current,
  };
};
