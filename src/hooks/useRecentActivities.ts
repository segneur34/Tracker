import { useMemo } from 'react';
import { tracelessActivities } from '../library/outingsView';
import { RECENT_ACTIVITIES_MAX, recentActivities, spotActivities, type RecentActivity } from '../library/recentActivities';
import type { LibrarySession } from '../library/record';
import { isStatsPeriod, statsPeriodBounds } from '../library/stats';
import { useEmptyOutings } from './useOutingsMap';
import { useNow } from './useNow';
import { useRouteLibrary } from './useRouteLibrary';
import { useLibraryFields } from './useSessionLibrary';
import { useVisibility } from './useSportSettings';

/**
 * Activités récentes (lots 285 et 285b) : les `RECENT_ACTIVITIES_MAX` dernières sessions et itinéraires, mêlés, du plus
 * récent au plus ancien, sans session à classer ni activité ou famille cachée (`recentActivities`). Une seule liste pour
 * la dernière activité et la carte de l'accueil comme pour leur page. `spot` (lot 300) : toutes les sessions de ce lieu
 * dans la période du Profil, sans itinéraire (`spotActivities`).
 */
export const useRecentActivities = (spot?: { name: string; period: string | null } | null) => {
  const { sessions } = useLibraryFields('sessions');
  const { routes } = useRouteLibrary();
  const { activities, isShown } = useVisibility();
  const nowMs = useNow();
  const name = spot?.name ?? null;
  const period = spot?.period ?? null;
  const recent = useMemo(() => {
    if (name === null) return recentActivities(sessions, routes, activities, isShown, RECENT_ACTIVITIES_MAX);
    const bounds = isStatsPeriod(period) ? statsPeriodBounds(period, nowMs) : null;
    return spotActivities(sessions, activities, isShown, name, bounds);
  }, [sessions, routes, activities, isShown, name, period, nowMs]);
  return { recent, activities };
};

/** Toutes les sorties sans trace (« Les voir » de la carte des sorties, lot 345), celles que la carte compte ; vide si `active` est faux. */
export const useTracelessActivities = (active: boolean): RecentActivity<LibrarySession, never>[] => {
  const { sessions } = useLibraryFields('sessions');
  const { activities, isShown } = useVisibility();
  const empty = useEmptyOutings();
  return useMemo(
    () => (active ? tracelessActivities(sessions, activities, isShown, empty) : []),
    [active, sessions, activities, isShown, empty]
  );
};
