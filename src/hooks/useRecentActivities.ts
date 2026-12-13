import { useMemo } from 'react';
import { RECENT_ACTIVITIES_MAX, recentActivities, spotActivities } from '../library/recentActivities';
import { isStatsPeriod, statsPeriodBounds } from '../library/stats';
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
