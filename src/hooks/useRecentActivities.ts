import { useMemo } from 'react';
import { RECENT_ACTIVITIES_MAX, recentActivities } from '../library/recentActivities';
import { useRouteLibrary } from './useRouteLibrary';
import { useLibraryFields } from './useSessionLibrary';
import { useVisibility } from './useSportSettings';

/**
 * Activités récentes (lots 285 et 285b) : les `RECENT_ACTIVITIES_MAX` dernières sessions et itinéraires, mêlés, du plus
 * récent au plus ancien, sans session à classer ni activité ou famille cachée (`recentActivities`). Une seule liste pour
 * la dernière activité et la carte de l'accueil comme pour leur page.
 */
export const useRecentActivities = () => {
  const { sessions } = useLibraryFields('sessions');
  const { routes } = useRouteLibrary();
  const { activities, isShown } = useVisibility();
  const recent = useMemo(
    () => recentActivities(sessions, routes, activities, isShown, RECENT_ACTIVITIES_MAX),
    [sessions, routes, activities, isShown]
  );
  return { recent, activities };
};
