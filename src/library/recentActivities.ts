import { sessionActivity, type Activity } from '../core/activities';
import { plural } from '../core/basics';
import { routeActivity, type WithActivity } from '../planning/routeShown';
import type { LibrarySession } from './record';
import { inBounds, type StatsBounds } from './stats';

/**
 * Dernières activités de la page Sport (lot 285) : sessions réalisées et
 * itinéraires planifiés mêlés, du plus récent au plus ancien. Une session se
 * date par sa sortie (début de son résumé, pas son import), un itinéraire par
 * sa création (`createdAt`). Comme le reste de l'accueil, ni session à classer
 * (activité pas encore choisie), ni activité ou famille cachée (`isShown`) ;
 * un itinéraire sans activité y est, comme dans le compte des itinéraires
 * planifiés (`shownRoutes`). Pur.
 */

/** Nombre de lignes de la page des activités récentes. */
export const RECENT_ACTIVITIES_MAX = 10;

/** Nom de la page des activités récentes (lot 285b), de sa carte sur l'accueil et du retour d'une analyse ouverte de là. */
export const RECENT_ACTIVITIES_TITLE = 'Activités récentes';

/** Sous-titre de la carte des activités récentes : combien de sorties et d'itinéraires, vide s'il n'y en a aucun. */
export const recentActivitiesCount = (entries: readonly { kind: 'session' | 'route' }[]): string => {
  const sessions = entries.filter((e) => e.kind === 'session').length;
  const routes = entries.length - sessions;
  const parts: string[] = [];
  if (sessions > 0) parts.push(plural(sessions, 'sortie'));
  if (routes > 0) parts.push(plural(routes, 'itinéraire'));
  return parts.join(', ');
};

type DatedSession = Pick<LibrarySession, 'record'>;
type DatedRoute = WithActivity & { record: { createdAt: string } };

export type RecentActivity<S, R> =
  | { kind: 'session'; session: S; activity: Activity; atMs: number }
  | { kind: 'route'; route: R; activity: Activity | null; atMs: number };

/**
 * Sessions faites à un lieu (lot 300, médaillon « Spot préféré » du Profil) : celles dont le lieu porte exactement ce
 * nom (`placeName`, comme `favoriteSpot`) et qui tombent dans la période (`bounds`, mêmes bornes que le Profil ; `null`
 * sans borne), toutes familles mêlées, du plus récent au plus ancien, sans itinéraire ni limite. Pur.
 */
export const spotActivities = <S extends DatedSession>(
  sessions: readonly S[],
  activities: Activity[],
  isShown: (activity: Activity) => boolean,
  name: string,
  bounds: StatsBounds | null,
): RecentActivity<S, never>[] =>
  recentActivities(
    sessions.filter((s) => s.record.place?.name === name && (bounds === null || inBounds(s.record.summary.startMs, bounds))),
    [], activities, isShown, Infinity,
  );

export const recentActivities = <S extends DatedSession, R extends DatedRoute>(
  sessions: readonly S[],
  routes: readonly R[],
  activities: Activity[],
  isShown: (activity: Activity) => boolean,
  max: number,
): RecentActivity<S, R>[] => {
  const entries: RecentActivity<S, R>[] = [];
  for (const session of sessions) {
    const activity = sessionActivity(activities, session.record.activityId, session.record.sport);
    const atMs = session.record.summary.startMs;
    if (activity === null || !isShown(activity) || !Number.isFinite(atMs)) continue;
    entries.push({ kind: 'session', session, activity, atMs });
  }
  for (const route of routes) {
    const activity = routeActivity(route, activities);
    const atMs = Date.parse(route.record.createdAt);
    if ((activity !== null && !isShown(activity)) || !Number.isFinite(atMs)) continue;
    entries.push({ kind: 'route', route, activity, atMs });
  }
  // Tri stable : à date égale, l'ordre reçu (sessions d'abord).
  return entries.sort((a, b) => b.atMs - a.atMs).slice(0, Math.max(0, max));
};
