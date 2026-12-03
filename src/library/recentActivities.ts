import { sessionActivity, type Activity } from '../core/activities';
import { routeActivity, type WithActivity } from '../planning/routeShown';
import type { LibrarySession } from './record';

/**
 * Dernières activités de la page Sport (lot 285) : sessions réalisées et
 * itinéraires planifiés mêlés, du plus récent au plus ancien. Une session se
 * date par sa sortie (début de son résumé, pas son import), un itinéraire par
 * sa création (`createdAt`). Comme le reste de l'accueil, ni session à classer
 * (activité pas encore choisie), ni activité ou famille cachée (`isShown`) ;
 * un itinéraire sans activité y est, comme dans le compte des itinéraires
 * planifiés (`shownRoutes`). Pur.
 */

/** Nombre de lignes de la rangée « Dernières activités ». */
export const RECENT_ACTIVITIES_MAX = 10;

type DatedSession = Pick<LibrarySession, 'record'>;
type DatedRoute = WithActivity & { record: { createdAt: string } };

export type RecentActivity<S, R> =
  | { kind: 'session'; session: S; activity: Activity; atMs: number }
  | { kind: 'route'; route: R; activity: Activity | null; atMs: number };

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
