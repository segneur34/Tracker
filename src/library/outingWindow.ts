import { addDays, dayMonthYear, daysBetween, formatLocalDate, startOfDay } from '../core/calendar';
import type { StatsBounds } from './stats';

/**
 * Fenêtre de temps de la carte des sorties (lot 379) : deux jours choisis sur une barre logarithmique, aujourd'hui à
 * gauche (0), la première sortie à droite (1), les jours récents au large et les années anciennes resserrées. Pur.
 */
export interface OutingWindow {
  /** Minuit local du premier jour montré ; `null` : depuis la première sortie. */
  from: number | null;
  /** Minuit local du dernier jour montré, compris ; `null` : jusqu'à maintenant. */
  to: number | null;
}

export const WHOLE_WINDOW: OutingWindow = { from: null, to: null };

/** Bornes d'une fenêtre, `[fromMs, toMs[`. */
export const windowBounds = ({ from, to }: OutingWindow): StatsBounds => ({ fromMs: from, toMs: to === null ? null : addDays(to, 1) });

/** Jours que couvre la barre, d'aujourd'hui à la première sortie ; au moins un. */
export const windowSpan = (firstMs: number, nowMs: number): number => Math.max(1, daysBetween(startOfDay(firstMs), startOfDay(nowMs)));

/** Place sur la barre, de 0 à 1, d'un jour vieux de `age` jours. */
export const agePosition = (age: number, span: number): number => Math.log1p(age) / Math.log1p(span);

/** Âge en jours entiers d'une place sur la barre. */
export const positionAge = (position: number, span: number): number => Math.round(Math.expm1(position * Math.log1p(span)));

/** Âges des deux curseurs, bornés à la barre : `from`, le plus vieux, n'est jamais plus récent que `to`. */
export const windowAges = ({ from, to }: OutingWindow, span: number, nowMs: number): { from: number; to: number } => {
  const today = startOfDay(nowMs);
  const age = (day: number): number => Math.min(span, Math.max(0, daysBetween(day, today)));
  const last = to === null ? 0 : age(to);
  return { from: from === null ? span : Math.max(last, age(from)), to: last };
};

/** Fenêtre après le déplacement d'un curseur, arrêté par l'autre ; au bout de la barre, plus de borne. */
export const moveWindow = (current: OutingWindow, end: keyof OutingWindow, age: number, span: number, nowMs: number): OutingWindow => {
  const ages = windowAges(current, span, nowMs);
  const next = end === 'from' ? Math.min(span, Math.max(age, ages.to)) : Math.max(0, Math.min(age, ages.from));
  const day = next === (end === 'from' ? span : 0) ? null : addDays(startOfDay(nowMs), -next);
  return { ...current, [end]: day };
};

/**
 * « Depuis le début », « Du 12 avr. 2026 au 3 mars 2026 », « D'aujourd'hui au… », « Aujourd'hui », « Du… au début », « Le… ». Dans
 * l'ordre des curseurs, pas du calendrier : la date de gauche est celle du curseur de gauche, la plus récente.
 */
export const windowText = ({ from, to }: OutingWindow, nowMs: number = Date.now()): string => {
  if (from === null && to === null) return 'Depuis le début';
  if (to === null && from === startOfDay(nowMs)) return "Aujourd'hui";
  if (from !== null && from === to) return `Le ${dayMonthYear(from)}`;
  return `${to === null ? "D'aujourd'hui" : `Du ${dayMonthYear(to)}`} au ${from === null ? 'début' : dayMonthYear(from)}`;
};

const TICKS = [[7, '1 sem.'], [30, '1 mois'], [182, '6 mois'], [365, '1 an'], [1826, '5 ans'], [3652, '10 ans']] as const;
/** Place que prend un repère, en part de la barre. */
const TICK_GAP = 0.17;

/** Repères de la barre qui tiennent sans se toucher, entre « Auj. » et « Début ». */
export const windowTicks = (span: number): { position: number; label: string }[] => {
  const ticks: { position: number; label: string }[] = [];
  for (const [age, label] of TICKS) {
    const position = agePosition(age, span);
    if (position - (ticks.at(-1)?.position ?? 0) >= TICK_GAP && position <= 1 - TICK_GAP) ticks.push({ position, label: label.replace(' ', '\u00a0') });
  }
  return ticks;
};

/** Fenêtre dans une adresse : « 2026-03-01..2026-04-15 », un côté vide sans borne ; `null` pour toutes les sorties. */
export const windowParam = ({ from, to }: OutingWindow): string | null =>
  from === null && to === null ? null : [from, to].map((day) => (day === null ? '' : formatLocalDate(day))).join('..');

/** Fenêtre d'une adresse ; abîmée ou absente : toutes les sorties. */
export const windowOf = (param: string | null): OutingWindow => {
  const sides = (param ?? '').split('..');
  if (sides.length !== 2) return WHOLE_WINDOW;
  const [from, to] = sides.map((text): number | null | undefined => {
    if (text === '') return null;
    const [year, month, day] = text.split('-').map(Number);
    const ms = new Date(year, month - 1, day).getTime();
    return Number.isFinite(ms) && formatLocalDate(ms) === text ? ms : undefined;
  });
  if (from === undefined || to === undefined || (from !== null && to !== null && from > to)) return WHOLE_WINDOW;
  return { from, to };
};
