import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import type { Activity } from '../core/activities';
import { sortedListOf } from '../core/parentPage';
import { commonSortUnits, keptAfter, orderFor, type KeptOrder, type SessionOrder, type SessionSortUnits } from '../library/sessionSort';
import { createStore } from './createStore';
import { effectiveDistanceUnit, effectiveSpeedUnit } from './useSportSettings';

/** Tris choisis, en mémoire vive seulement : un lancement ou un rechargement repart sur « récentes ». */
const keptStore = createStore<KeptOrder | null>(null);

/**
 * Tris de la liste de sessions affichée (lot 372) : « récentes » à chaque entrée dans la liste ; le choix ne reste
 * qu'au retour d'une sortie regardée (lot 386, `useForgetSessionSort`).
 */
export function useSessionSort(): [SessionOrder, (next: SessionOrder) => void] {
  const { pathname, search } = useLocation();
  const list = sortedListOf(pathname, search);
  const order = useSyncExternalStore(keptStore.subscribe, () => orderFor(keptStore.get(), list));
  const choose = useCallback((next: SessionOrder) => {
    if (list !== null) keptStore.set({ list, order: next });
  }, [list]);
  return [order, choose];
}

/**
 * Oublie les tris dès qu'on quitte leur liste pour autre chose que ses analyses. Posé une fois, par le cadre des pages
 * (`AppShell`), qui voit passer toutes les adresses.
 */
export function useForgetSessionSort(pathname: string, search: string): void {
  useLayoutEffect(() => {
    const kept = keptStore.get();
    const next = keptAfter(kept, sortedListOf(pathname, search));
    if (next !== kept) keptStore.set(next);
  }, [pathname, search]);
}

/** Unités du titre d'un palier, d'après les activités de ses lignes. */
export const sessionSortUnits = (activities: Iterable<Activity | null>): SessionSortUnits =>
  commonSortUnits([...new Set(activities)].flatMap((activity) =>
    (activity ? [{ speed: effectiveSpeedUnit(activity), distance: effectiveDistanceUnit(activity) }] : [])));
