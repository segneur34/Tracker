import { useCallback, useRef, useSyncExternalStore } from 'react';
import { jsonStore } from '../platform/storage';
import { readStoredRecord, readStoredRecords, writeStoredRecords } from '../settings/storedRecord';

// La lecture hors composant vit dans `settings/storedRecord.ts` ; réexportée ici pour les hooks.
export { readStoredRecord };

/**
 * Enregistrement persistant de l'appareil, rangé par espace de noms et par
 * clé : sections ouvertes d'un module, profil du coureur.
 *
 * Sans clé, rien n'est lu ni écrit.
 *
 * `read` : relecture contrôlée de la valeur rangée (`raw`, de n'importe quelle
 * forme : elle peut venir d'un fichier), à la place de la fusion aux défauts.
 */
export const useStoredRecord = <T extends object>(
  namespace: string,
  key: string | null,
  defaults: T,
  read?: (raw: unknown) => T
) => {
  /**
   * Dernière valeur rendue, et l'objet rangé dont elle vient : tant que celui-ci
   * ne change pas (le stockage rend le même objet tant que la valeur ne change
   * pas), la même valeur est rendue, et le composant n'est pas redessiné.
   */
  const snapshot = useRef<{ namespace: string; key: string | null; stored: T | undefined; value: T } | null>(null);
  const getValue = (): T => {
    const stored = key === null ? undefined : readStoredRecords<T>(namespace)[key];
    const last = snapshot.current;
    if (last && last.namespace === namespace && last.key === key && last.stored === stored) return last.value;
    const value = !stored ? defaults : read ? read(stored) : { ...defaults, ...stored };
    snapshot.current = { namespace, key, stored, value };
    return value;
  };
  // Abonné au stockage : deux composants qui lisent la même clé (l'accueil et le pop-up du profil)
  // voient chacun les écritures de l'autre, dès le premier rendu (E-B11).
  const value = useSyncExternalStore(jsonStore.subscribe, getValue);

  const update = useCallback(
    (patch: Partial<T> | ((current: T) => Partial<T>)) => {
      if (key === null) return;
      // Relue au moment d'écrire : deux `update` qui s'enchaînent sans rendu se cumulent.
      const current = readStoredRecord(namespace, key, defaults, read);
      const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
      // Copie : l'objet lu est celui du cache du stockage, partagé.
      writeStoredRecords(namespace, { ...readStoredRecords<T>(namespace), [key]: next });
    },
    // `defaults` et `read` sont des constantes de module chez tous les appelants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [namespace, key]
  );

  return { value, update };
};
