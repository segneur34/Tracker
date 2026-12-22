import { useSyncExternalStore } from 'react';
import { isPlaceSearchOn, setPlaceSearch, subscribePlaceSearch } from '../settings/placeSearch';

// Le choix lui-même, lisible hors composant, vit dans `settings/placeSearch.ts` ; réexporté ici.
export { isPlaceSearchOn, setPlaceSearch, subscribePlaceSearch };

/** La recherche du lieu est-elle active, et son changement. */
export const usePlaceSearch = (): [boolean, (on: boolean) => void] =>
  [useSyncExternalStore(subscribePlaceSearch, isPlaceSearchOn), setPlaceSearch];
