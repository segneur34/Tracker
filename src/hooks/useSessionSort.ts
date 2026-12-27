import { useCallback, useState } from 'react';
import type { Activity } from '../core/activities';
import { STORAGE_KEYS } from '../core/storageKeys';
import { commonSortUnits, readSessionOrder, type SessionOrder, type SessionSortUnits } from '../library/sessionSort';
import { jsonStore } from '../platform/storage';
import { effectiveDistanceUnit, effectiveSpeedUnit } from './useSportSettings';

/**
 * Tris choisis pour les listes de sessions (lot 372), propres à l'appareil : les mêmes dans toutes les bibliothèques,
 * la liste d'un lieu et les résultats de la carte des sorties. `then` était absent avant ce lot.
 */
export function useSessionSort(): [SessionOrder, (next: SessionOrder) => void] {
  const [order, setOrder] = useState<SessionOrder>(() => readSessionOrder(jsonStore.read(STORAGE_KEYS.triBibliotheque)));
  const choose = useCallback((next: SessionOrder) => {
    setOrder(next);
    jsonStore.write(STORAGE_KEYS.triBibliotheque, { sort: next.first, then: next.then });
  }, []);
  return [order, choose];
}

/** Unités du titre d'un palier, d'après les activités de ses lignes. */
export const sessionSortUnits = (activities: Iterable<Activity | null>): SessionSortUnits =>
  commonSortUnits([...new Set(activities)].flatMap((activity) =>
    (activity ? [{ speed: effectiveSpeedUnit(activity), distance: effectiveDistanceUnit(activity) }] : [])));
