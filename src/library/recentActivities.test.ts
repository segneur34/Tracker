import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES, isActivityShown, type Activity } from '../core/activities';
import { RECENT_ACTIVITIES_MAX, recentActivities, recentActivitiesCount, spotActivities } from './recentActivities';

const DAY = 86_400_000;
const T0 = Date.parse('2026-11-01T08:00:00Z');

const session = (name: string, day: number, sport: string | null, activityId: string | null = sport) =>
  ({ name, record: { sport, activityId, summary: { startMs: T0 + day * DAY } } }) as never as {
    name: string;
    record: Parameters<typeof recentActivities>[0][number]['record'];
  };

const route = (name: string, day: number, activityId: string | null) =>
  ({ name, record: { activityId, createdAt: new Date(T0 + day * DAY).toISOString() } });

const all = () => true;
const names = (list: ReturnType<typeof recentActivities<{ name: string; record: never }, { name: string; record: never }>>) =>
  list.map((e) => (e.kind === 'session' ? e.session.name : e.route.name)).join(',');

describe('recentActivities', () => {
  it('sessions et itinéraires mêlés, du plus récent au plus ancien', () => {
    const list = recentActivities(
      [session('s1', 1, 'running'), session('s3', 3, 'wingfoil')],
      [route('r2', 2, 'running'), route('r4', 4, null)],
      DEFAULT_ACTIVITIES, all, RECENT_ACTIVITIES_MAX,
    );
    expect(names(list as never)).toBe('r4,s3,r2,s1');
    expect(list.map((e) => e.kind)).toEqual(['route', 'session', 'route', 'session']);
  });

  it('au plus `max` lignes, les plus récentes', () => {
    const sessions = Array.from({ length: 8 }, (_, i) => session(`s${i}`, i * 2, 'running'));
    const routes = Array.from({ length: 8 }, (_, i) => route(`r${i}`, i * 2 + 1, 'running'));
    const list = recentActivities(sessions, routes, DEFAULT_ACTIVITIES, all, RECENT_ACTIVITIES_MAX);
    expect(list).toHaveLength(RECENT_ACTIVITIES_MAX);
    expect(names(list as never)).toBe('r7,s7,r6,s6,r5,s5,r4,s4,r3,s3');
    expect(recentActivities(sessions, routes, DEFAULT_ACTIVITIES, all, 3)).toHaveLength(3);
    expect(recentActivities(sessions, routes, DEFAULT_ACTIVITIES, all, 0)).toEqual([]);
  });

  it('une session à classer n’y est pas', () => {
    const list = recentActivities([session('classée', 1, 'running'), session('à classer', 2, null)], [], DEFAULT_ACTIVITIES, all, 10);
    expect(names(list as never)).toBe('classée');
  });

  it('ni activité cachée, ni famille cachée ; un itinéraire sans activité reste', () => {
    const activities: Activity[] = DEFAULT_ACTIVITIES.map((a) => (a.id === 'running' ? { ...a, hidden: true } : a));
    const shown = (a: Activity) => isActivityShown(a, activities, ['voile']);
    const list = recentActivities(
      [session('course', 5, 'running'), session('voile', 4, 'wingfoil'), session('vélo', 3, 'cycling')],
      [route('itin. course', 6, 'running'), route('itin. libre', 2, null)],
      activities, shown, 10,
    );
    expect(names(list as never)).toBe('vélo,itin. libre');
  });

  it('activité de la session : celle de sa fiche, sinon celle de son calcul', () => {
    const [entry] = recentActivities([session('s', 1, 'running', 'activité-supprimée')], [], DEFAULT_ACTIVITIES, all, 10);
    expect(entry.kind === 'session' && entry.activity.base).toBe('running');
  });

  it('sous-titre de la carte : sorties et itinéraires comptés, rien sans ligne (lot 285b)', () => {
    expect(recentActivitiesCount([])).toBe('');
    expect(recentActivitiesCount([{ kind: 'session' }])).toBe('1 sortie');
    expect(recentActivitiesCount([{ kind: 'route' }])).toBe('1 itinéraire');
    expect(recentActivitiesCount([{ kind: 'session' }, { kind: 'route' }, { kind: 'session' }, { kind: 'route' }, { kind: 'route' }]))
      .toBe('2 sorties, 3 itinéraires');
  });

  it('spot : sessions du lieu et de la période, familles mêlées, sans itinéraire, du plus récent au plus ancien (lot 300)', () => {
    const at = (name: string, day: number, sport: string, place: string | null) => {
      const s = session(name, day, sport) as never as { record: Record<string, unknown> };
      s.record.place = place === null ? undefined : { name: place };
      return s as never as ReturnType<typeof session>;
    };
    const sessions = [
      at('vieille', 1, 'running', 'Palavas'), at('wing', 5, 'wingfoil', 'Palavas'), at('autre', 6, 'running', 'Sète'),
      at('sans', 7, 'running', null), at('surf', 9, 'surf', 'Palavas'), at('hors', 20, 'cycling', 'Palavas'),
    ];
    const bounds = { fromMs: T0 + 2 * DAY, toMs: T0 + 10 * DAY };
    expect(names(spotActivities(sessions, DEFAULT_ACTIVITIES, all, 'Palavas', bounds) as never)).toBe('surf,wing');
    expect(names(spotActivities(sessions, DEFAULT_ACTIVITIES, all, 'Palavas', null) as never)).toBe('hors,surf,wing,vieille');
    expect(spotActivities(sessions, DEFAULT_ACTIVITIES, all, 'palavas', null)).toEqual([]);
  });

  it('une date illisible écarte la ligne', () => {
    const broken = { name: 'cassé', record: { activityId: null, createdAt: 'pas une date' } };
    expect(recentActivities([], [broken, route('ok', 1, null)], DEFAULT_ACTIVITIES, all, 10).map((e) => e.kind === 'route' && e.route.name)).toEqual(['ok']);
  });
});
