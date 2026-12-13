import { useSyncExternalStore } from 'react';
import { STORAGE_KEYS } from '../core/storageKeys';
import { jsonStore } from '../platform/storage';

/**
 * Recherche en ligne du lieu des sessions et des itinéraires (lot 246, Réglages › Mémoire), choix propre à
 * l'appareil (clé `tracker.rechercheLieu`), active d'office. Coupée, aucune position ne part sur le réseau ; les
 * lieux corrigés tout près (appris) et ceux déjà trouvés tout près jouent toujours.
 */

const STORAGE_KEY = STORAGE_KEYS.rechercheLieu;

/** Vrai sauf si l'utilisateur l'a coupée sur cet appareil. */
export const isPlaceSearchOn = (): boolean => jsonStore.read<unknown>(STORAGE_KEY) !== false;

export const setPlaceSearch = (on: boolean): void => jsonStore.write(STORAGE_KEY, on);

/** Prévient `listener` à chaque changement du choix. */
export const subscribePlaceSearch = (listener: () => void): (() => void) => jsonStore.subscribeKey(STORAGE_KEY, listener);

/** La recherche du lieu est-elle active, et son changement. */
export const usePlaceSearch = (): [boolean, (on: boolean) => void] =>
  [useSyncExternalStore(subscribePlaceSearch, isPlaceSearchOn), setPlaceSearch];
