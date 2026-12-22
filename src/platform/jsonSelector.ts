import { jsonStore } from './storage';

/** Même valeur au sens du texte JSON : la comparaison par défaut des lectures du magasin. */
export const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Lecture mémorisée d'une clé du magasin JSON (`createJsonSelector`). */
export interface JsonSelector<T> {
  /** Sélection du moment, la même référence tant qu'elle ne change pas : l'instantané de `useSyncExternalStore`. */
  get: () => T;
  /** Abonnement aux seules écritures de la clé. */
  subscribe: (listener: () => void) => () => void;
}

/**
 * Lecture d'une partie d'une clé du magasin JSON, une seule façon de la garder
 * pour tous : `select` n'est refait que si la valeur rangée change, et la
 * sélection précédente est rendue telle quelle tant que `equal` (même texte
 * JSON par défaut) la dit inchangée. Une écriture d'un autre réglage de la même
 * clé ne refait donc rien de ce qui en dépend.
 */
export const createJsonSelector = <T>(
  key: string,
  select: (raw: unknown) => T,
  equal: (previous: T, next: T) => boolean = sameJson
): JsonSelector<T> => {
  let cache: { raw: unknown; value: T } | null = null;
  return {
    get: () => {
      const raw = jsonStore.read<unknown>(key);
      if (cache && cache.raw === raw) return cache.value;
      const next = select(raw);
      cache = { raw, value: cache && equal(cache.value, next) ? cache.value : next };
      return cache.value;
    },
    subscribe: (listener) => jsonStore.subscribeKey(key, listener),
  };
};
