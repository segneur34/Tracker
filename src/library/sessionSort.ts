import { plural } from '../core/basics';
import { monthYearLong, startOfMonth } from '../core/calendar';
import { hasPositions } from '../core/sportProfiles';
import { formatDistance, formatDuration, formatLandSpeed, toDisplayDistance, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { LibrarySession } from './record';
import { summaryAverageSpeedMs } from './shareStats';

/**
 * Tri d'une liste de sessions réalisées (lot 109), un ou deux à la suite (lot 372) : toujours du plus grand au plus
 * petit. La valeur vient du résumé de la fiche. Une session sans la valeur (muscu sans distance ni vitesse, résumé
 * inutilisable) passe en fin de liste, rangée par date ; à valeur égale, la plus récente d'abord.
 *
 * Avec un second tri, le premier range par paliers de valeurs proches (par mois pour « récentes »), et le second classe
 * dans chaque palier : deux distances ne sont presque jamais égales, il ne servirait sinon à rien.
 */

export type SessionSort = 'recent' | 'distance' | 'duration' | 'maxSpeed' | 'avgSpeed';

/** Tris à la suite : `then` classe dans chaque palier de `first` ; `null`, un seul tri. */
export interface SessionOrder {
  first: SessionSort;
  then: SessionSort | null;
}

/** Tris proposés ; `none` : titre du palier des sessions qui n'ont pas la valeur. */
export const SESSION_SORTS: { key: SessionSort; label: string; none: string }[] = [
  { key: 'recent', label: 'récentes', none: 'sans date' },
  { key: 'distance', label: 'distance', none: 'sans distance' },
  { key: 'duration', label: 'durée', none: 'sans durée' },
  { key: 'maxSpeed', label: 'v. max', none: 'sans vitesse max' },
  { key: 'avgSpeed', label: 'v. moyenne', none: 'sans vitesse moyenne' },
];

export const SESSION_ORDER_DEFAULT: SessionOrder = { first: 'recent', then: null };

export interface SessionSortOptions {
  /** Étalement d'un palier : sa plus grande valeur sur sa plus petite, au plus. */
  spread: number;
}

/** Paliers « valeurs proches », à 15 % près (choix de l'utilisateur, 27/12). */
export const SESSION_SORT_OPTIONS: SessionSortOptions = { spread: 1.15 };

/** Un second tri égal au premier ne sert à rien : il est ôté. */
export const sessionOrder = (first: SessionSort, then: SessionSort | null): SessionOrder => ({ first, then: then === first ? null : then });

/**
 * Tris choisis, gardés en mémoire vive pour la seule liste où ils l'ont été (lot 386) ; `list` : `sortedListOf`
 * (`core/parentPage.ts`).
 */
export interface KeptOrder {
  list: string;
  order: SessionOrder;
}

/** Tris d'une liste à son affichage : les siens s'ils sont gardés, sinon « récentes » sans second tri. */
export const orderFor = (kept: KeptOrder | null, list: string | null): SessionOrder =>
  kept && kept.list === list ? kept.order : SESSION_ORDER_DEFAULT;

/** Ce qui reste gardé en arrivant sur une page rattachée à `list` : rien, dès qu'on a quitté la liste et ses analyses. */
export const keptAfter = (kept: KeptOrder | null, list: string | null): KeptOrder | null =>
  kept && kept.list === list ? kept : null;

/** Vrai si l'un des deux tris est `sort`. */
export const ordersBy = ({ first, then }: SessionOrder, sort: SessionSort): boolean => first === sort || then === sort;

/**
 * Un palier de la liste rangée : `all`, la liste entière (un seul tri, sans titre) ; `near`, des valeurs proches, de
 * `from` à `to` (unités SI, durée en ms) ; `month`, un mois du calendrier, de la plus ancienne date à la plus récente ;
 * `none`, les sessions sans la valeur.
 */
export type SessionGroup<T> =
  | { kind: 'all'; from: null; to: null; items: T[] }
  | { kind: 'none'; from: null; to: null; items: T[] }
  | { kind: 'near'; from: number; to: number; items: T[] }
  | { kind: 'month'; from: number; to: number; items: T[] };

type Sortable = Pick<LibrarySession, 'record'>;

/** Valeur de tri d'une session, `null` si elle n'en a pas pour ce tri. */
const sortValue = (session: Sortable, sort: SessionSort): number | null => {
  const { summary, sport } = session.record;
  let value: number | null;
  if (sort === 'recent') value = summary.startMs;
  else if (sort === 'duration') value = summary.endMs - summary.startMs;
  else if (sort === 'avgSpeed') value = summaryAverageSpeedMs(summary, sport);
  else {
    // Sans trace (muscu), ni distance ni vitesse.
    if (sport !== null && !hasPositions(sport)) return null;
    value = sort === 'distance' ? summary.distanceM : summary.maxSpeedMs;
  }
  return value !== null && Number.isFinite(value) ? value : null;
};

/** Copie de `items` du plus grand au plus petit selon `sort` ; sans la valeur en fin de liste, à égalité la plus récente d'abord. */
const ranked = <T>(items: readonly T[], sessionOf: (item: T) => Sortable, sort: SessionSort): { item: T; value: number | null }[] =>
  items
    .map((item) => ({ item, value: sortValue(sessionOf(item), sort), startMs: sessionOf(item).record.summary.startMs }))
    .sort((a, b) => {
      if (a.value !== null && b.value === null) return -1;
      if (a.value === null && b.value !== null) return 1;
      if (a.value !== null && b.value !== null && a.value !== b.value) return b.value - a.value;
      return b.startMs - a.startMs;
    });

/**
 * Coupe des valeurs positives décroissantes en paliers : chaque morceau trop étalé (`max / min > spread`) est coupé à
 * son plus grand écart relatif, le plus haut à égalité, jusqu'à ce que tous tiennent. Rend le début de chaque palier.
 */
const nearStarts = (values: readonly number[], spread: number): number[] => {
  const starts: number[] = [];
  /** Morceaux `[début, fin[` à examiner, le plus haut au sommet : une pile, pas de récursion sur une liste très étalée. */
  const pending: [number, number][] = values.length > 0 ? [[0, values.length]] : [];
  for (let piece = pending.pop(); piece; piece = pending.pop()) {
    const [start, end] = piece;
    if (values[start] / values[end - 1] <= spread) {
      starts.push(start);
      continue;
    }
    let cut = start + 1;
    for (let i = start + 2; i < end; i++) {
      if (values[i - 1] / values[i] > values[cut - 1] / values[cut]) cut = i;
    }
    pending.push([cut, end], [start, cut]);
  }
  return starts;
};

/** Début de chaque mois du calendrier local dans des dates décroissantes. */
const monthStarts = (values: readonly number[]): number[] =>
  values.flatMap((ms, i) => (i === 0 || startOfMonth(ms) !== startOfMonth(values[i - 1]) ? [i] : []));

/**
 * Range `items` selon `order` et rend ses paliers, dans l'ordre d'affichage : un seul (`all`) sans second tri, aucun
 * pour une liste vide. `sessionOf` donne la session d'un élément (une sortie de la carte, une ligne d'un lieu) ; la
 * liste reçue n'est pas modifiée. Pour des sessions, `sortSessions`.
 */
export const sortBySession = <T>(
  items: readonly T[],
  sessionOf: (item: T) => Sortable,
  { first, then }: SessionOrder,
  { spread }: SessionSortOptions = SESSION_SORT_OPTIONS,
): SessionGroup<T>[] => {
  if (items.length === 0) return [];
  const byFirst = ranked(items, sessionOf, first);
  if (then === null || then === first) return [{ kind: 'all', from: null, to: null, items: byFirst.map((r) => r.item) }];

  const inGroup = (group: typeof byFirst): T[] => ranked(group.map((r) => r.item), sessionOf, then).map((r) => r.item);
  // Une valeur nulle (surf sans vague : vitesse max à 0) ne se montre pas : avec les sessions qui n'en ont pas.
  const firstWithout = byFirst.findIndex((r) => r.value === null || r.value <= 0);
  const count = firstWithout < 0 ? byFirst.length : firstWithout;
  const values = byFirst.slice(0, count).map((r) => r.value as number);
  const starts = first === 'recent' ? monthStarts(values) : nearStarts(values, spread);
  const groups: SessionGroup<T>[] = starts.map((start, i) => {
    const end = starts[i + 1] ?? count;
    return { kind: first === 'recent' ? 'month' : 'near', from: values[end - 1], to: values[start], items: inGroup(byFirst.slice(start, end)) };
  });
  if (count < byFirst.length) groups.push({ kind: 'none', from: null, to: null, items: inGroup(byFirst.slice(count)) });
  return groups;
};

/** Paliers d'une liste de sessions (`sortBySession`). */
export const sortSessions = <T extends Sortable>(
  sessions: readonly T[],
  order: SessionOrder,
  options: SessionSortOptions = SESSION_SORT_OPTIONS,
): SessionGroup<T>[] => sortBySession(sessions, (session) => session, order, options);

/** Unités d'écriture des titres de palier. */
export interface SessionSortUnits {
  speed: SpeedUnit;
  distance: DistanceUnit;
}

/** Unités communes à un palier : celles de ses activités si toutes ont les mêmes, sinon km/h et kilomètres. */
export const commonSortUnits = (units: readonly SessionSortUnits[]): SessionSortUnits => {
  const same = <K extends keyof SessionSortUnits>(key: K, mixed: SessionSortUnits[K]): SessionSortUnits[K] =>
    units.length > 0 && units.every((u) => u[key] === units[0][key]) ? units[0][key] : mixed;
  return { speed: same('speed', 'kmh'), distance: same('distance', 'km') };
};

/** Titre d'un palier : « 8,4 à 8,9 km », « octobre 2026 », « sans distance » ; une seule borne si les deux s'écrivent pareil ; `null` pour la liste entière. */
export const sessionGroupLabel = (group: SessionGroup<unknown>, first: SessionSort, units: SessionSortUnits): string | null => {
  if (group.kind === 'all') return null;
  if (group.kind === 'none') return SESSION_SORTS.find((s) => s.key === first)?.none ?? null;
  if (group.kind === 'month') return monthYearLong(group.to);
  const { from, to } = group;
  if (first === 'duration') {
    const [low, high] = [formatDuration(from), formatDuration(to)];
    return low === high ? high : `${low} à ${high}`;
  }
  // Même nombre de décimales aux deux bornes ; deux sous une unité, où une seule ne dirait plus rien.
  const decimals = toDisplayDistance(to, units.distance) < 1 ? 2 : 1;
  const write = (value: number): string =>
    first === 'distance' ? formatDistance(value, units.distance, decimals) : formatLandSpeed(value, units.speed, units.distance);
  const [low, high] = [write(from), write(to)];
  // L'unité une seule fois, à la fin.
  return low === high ? high : `${low.slice(0, low.lastIndexOf(' '))} à ${high}`;
};

/** « 12 sorties » : le nombre écrit au bout d'un titre de palier. */
export const sessionGroupCount = (group: SessionGroup<unknown>): string => plural(group.items.length, 'sortie');
