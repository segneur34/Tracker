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

/** Une semaine d'un graphe par jour : ses barres montrées et leur charge. */
export interface TrimpWeek {
  startMs: number;
  /** Nombre de barres (jours) de la semaine dans le graphe ; moins de 7 au bord de la période. */
  days: number;
  total: number;
}

/** Charge de chaque semaine d'un graphe par jour (lot 335), du lundi au dimanche, comptée sur les seuls jours montrés. */
export const trimpWeeks = (bars: readonly Pick<TrimpBar, 'startMs' | 'weekStart' | 'total'>[]): TrimpWeek[] => {
  const weeks: TrimpWeek[] = [];
  for (const b of bars) {
    const week = weeks.at(-1);
    if (week === undefined || b.weekStart) weeks.push({ startMs: b.startMs, days: 1, total: b.total });
    else {
      week.days += 1;
      week.total += b.total;
    }
  }
  return weeks;
};

/** Une ligne horizontale du graphe du TRIMP : sa valeur, et si elle porte son chiffre. */
export interface TrimpGridLine {
  value: number;
  labelled: boolean;
}

/** Pas des lignes, du plus fin au plus large : 25 d'abord (demande du 08/12, après 50), élargi si les lignes se serraient. */
const GRID_STEPS = [25, 50, 100, 250, 500, 1000, 2500, 5000];

/**
 * Lignes horizontales du graphe du TRIMP (demande du 08/12) : de 25 en 25, le chiffre une ligne sur deux (50, 100,
 * 150…), jusqu'à la plus haute barre. `pxPerUnit` : pixels par point de charge ; si deux lignes seraient à moins de
 * `minGapPx`, le pas passe au suivant (50, 100, 250…), le chiffre toujours une ligne sur deux.
 */
export const trimpGridLines = (highest: number, pxPerUnit: number, minGapPx: number): TrimpGridLine[] => {
  if (!(highest > 0) || !(pxPerUnit > 0)) return [];
  const step = GRID_STEPS.find((s) => s * pxPerUnit >= minGapPx) ?? GRID_STEPS[GRID_STEPS.length - 1];
  const lines: TrimpGridLine[] = [];
  for (let k = 1; k * step <= highest; k++) lines.push({ value: k * step, labelled: k % 2 === 0 });
  return lines;
};
