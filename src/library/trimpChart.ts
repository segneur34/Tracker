import { buildActivityChart, type ChartRange } from './activityChart';
import type { StatSession, TrimpOf } from './stats';

/**
 * Graphe du TRIMP (Profil, Statistiques) : les mêmes barres que le graphe
 * d'activités (`buildActivityChart`), une par jour jusqu'à 30 jours (« Semaine »,
 * « 30 jours »), par semaine ou par mois au-delà ; chacune porte la charge de
 * ses sessions, empilée par activité. Une session sans TRIMP n'y compte pas.
 */
export interface TrimpBarSession {
  file: string;
  startMs: number;
  activityId: string;
  trimp: number;
}

export interface TrimpBar {
  startMs: number;
  label: string;
  title: string;
  weekStart: boolean;
  future: boolean;
  /** Charge de la barre, somme de ses sessions. */
  total: number;
  /** Charge par activité, dans l'ordre des activités. */
  stacks: { activityId: string; trimp: number }[];
  sessions: TrimpBarSession[];
}

export interface TrimpChartData {
  bars: TrimpBar[];
  /** Charge de toute la période. */
  total: number;
  /** Une barre par jour (jusqu'à 30 jours), sinon par semaine ou par mois. */
  unit: 'jour' | 'semaine' | 'mois';
}

export const buildTrimpChart = (
  sessions: readonly Pick<StatSession, 'file' | 'startMs' | 'endMs' | 'distanceM' | 'activityId' | 'heartRate'>[],
  trimpOf: TrimpOf,
  period: ChartRange,
  nowMs: number,
  activityOrder: string[]
): TrimpChartData => {
  const trimps = new Map<string, number>();
  for (const s of sessions) {
    const t = trimpOf(s);
    if (t !== null) trimps.set(s.file, t);
  }
  const chart = buildActivityChart(
    sessions.filter((s) => trimps.has(s.file))
      .map((s) => ({ file: s.file, startMs: s.startMs, durationS: (s.endMs - s.startMs) / 1000, distanceM: s.distanceM, activityId: s.activityId })),
    period, nowMs, activityOrder
  );
  const bars = chart.bars.map((b): TrimpBar => {
    const own = b.sessions.map((s) => ({ file: s.file, startMs: s.startMs, activityId: s.activityId, trimp: trimps.get(s.file)! }));
    const stacks = b.stacks.map((st) => ({
      activityId: st.activityId,
      trimp: own.reduce((sum, s) => (s.activityId === st.activityId ? sum + s.trimp : sum), 0),
    }));
    return {
      startMs: b.startMs, label: b.label, title: b.title, weekStart: b.weekStart, future: b.future,
      total: own.reduce((sum, s) => sum + s.trimp, 0), stacks, sessions: own,
    };
  });
  const unit = period === 'semaine' || period === 'trente' ? 'jour' : period === 'tout' ? 'mois' : 'semaine';
  return { bars, total: bars.reduce((sum, b) => sum + b.total, 0), unit };
};
