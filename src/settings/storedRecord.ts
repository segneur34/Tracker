import { jsonStore } from '../platform/storage';

/**
 * Enregistrement persistant de l'appareil, rangé par espace de noms et par
 * clé, lu et écrit hors composant. Le hook qui le suit est
 * `hooks/useStoredRecord.ts`.
 */

/** Tous les enregistrements d'un espace de noms : l'objet du cache du stockage, à ne jamais modifier. */
export const readStoredRecords = <T,>(namespace: string): Record<string, T> =>
  jsonStore.read<Record<string, T>>(namespace) ?? {};

export const writeStoredRecords = <T,>(namespace: string, all: Record<string, T>): void => jsonStore.write(namespace, all);

/** Valeur rangée sous `key`, complétée par `defaults` : la même que le hook, hors composant. */
export const readStoredRecord = <T extends object>(namespace: string, key: string, defaults: T, read?: (raw: unknown) => T): T => {
  const stored = readStoredRecords<T>(namespace)[key];
  return !stored ? defaults : read ? read(stored) : { ...defaults, ...stored };
};
