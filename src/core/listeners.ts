/**
 * Abonnés d'un magasin ou d'un capteur : `subscribe` rend le désabonnement, `notify` les prévient tous, avec ses
 * arguments (une position reçue, par exemple). Le seul ensemble d'abonnés de l'application (lot 72), rangé dans
 * `core/` pour que `platform/` et `hooks/` le partagent (lot 315). Pur : aucune dépendance.
 */
export interface Listeners<A extends unknown[] = []> {
  subscribe: (listener: (...args: A) => void) => () => void;
  notify: (...args: A) => void;
  size: () => number;
}

/**
 * `safe` : un abonné qui lève n'empêche pas les suivants d'être prévenus, ni l'appelant de poursuivre
 * (enregistrement, direct, notification, ceinture, position) ; son erreur est montrée dans la console, pas perdue.
 * Sans `safe`, l'erreur remonte à l'appelant de `notify`.
 */
export const createListeners = <A extends unknown[] = []>({ safe = false }: { safe?: boolean } = {}): Listeners<A> => {
  const listeners = new Set<(...args: A) => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: (...args) => {
      for (const listener of listeners) {
        if (!safe) {
          listener(...args);
          continue;
        }
        try {
          listener(...args);
        } catch (err) {
          // Un abonné en échec n'arrête ni les autres, ni l'appelant ; l'erreur reste visible.
          console.error('Abonné en échec', err);
        }
      }
    },
    size: () => listeners.size,
  };
};
