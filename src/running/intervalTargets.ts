import { fromDisplaySpeed, isInverseUnit, parseDecimal, type DistanceUnit, type SpeedUnit } from '../core/units';

/**
 * Vitesse visée d'une série de répétitions, facultative, indiquée après la
 * sortie (lot 330). Rattachée à la série par un instant qu'elle contient, pas
 * par son rang : les séries du compteur ne bougent pas, mais celles retrouvées
 * dans la vitesse se redécoupent quand le seuil d'effort ou le calcul change.
 * Une visée dont l'instant ne tombe plus dans aucune série est ignorée, et
 * gardée : elle revient si la série revient.
 */
export interface IntervalTarget {
  /** Instant de la série, en millisecondes. */
  atMs: number;
  /** Vitesse visée, en m/s. */
  speedMs: number;
}

/** Étendue d'une série dans le temps, de son premier effort à la fin de sa dernière phase. */
export interface SeriesSpan {
  startMs: number;
  endMs: number;
}

/** Visées relues de la fiche ; une entrée mal formée est écartée, `null` s'il n'en reste aucune. */
export const readIntervalTargets = (raw: unknown): IntervalTarget[] | null => {
  if (!Array.isArray(raw)) return null;
  const targets = raw.flatMap((item: unknown): IntervalTarget[] => {
    if (typeof item !== 'object' || item === null) return [];
    const { atMs, speedMs } = item as Record<string, unknown>;
    return typeof atMs === 'number' && isFinite(atMs) && typeof speedMs === 'number' && isFinite(speedMs) && speedMs > 0 ? [{ atMs, speedMs }] : [];
  });
  return targets.length > 0 ? targets : null;
};

/** Mêmes visées, par leurs valeurs ; aucune et `null` se valent, comme une fiche d'avant elles. */
export const sameIntervalTargets = (a: readonly IntervalTarget[] | null | undefined, b: readonly IntervalTarget[] | null | undefined): boolean => {
  const x = a ?? [];
  const y = b ?? [];
  return x === y || (x.length === y.length && x.every((t, i) => t.atMs === y[i].atMs && t.speedMs === y[i].speedMs));
};

/** Étendue d'une suite de phases, `null` si elle est vide. */
export const seriesSpan = (phases: readonly SeriesSpan[]): SeriesSpan | null =>
  phases.length === 0 ? null : phases.reduce((span, p) => ({ startMs: Math.min(span.startMs, p.startMs), endMs: Math.max(span.endMs, p.endMs) }), { startMs: Infinity, endMs: -Infinity });

const middleOf = (span: SeriesSpan): number => (span.startMs + span.endMs) / 2;

const within = (target: IntervalTarget, span: SeriesSpan): boolean => target.atMs >= span.startMs && target.atMs <= span.endMs;

/** Vitesse visée d'une série, en m/s : celle dont l'instant y tombe, la plus proche de son milieu si deux séries se sont fondues ; `null` sans visée. */
export const seriesTarget = (targets: readonly IntervalTarget[] | null | undefined, span: SeriesSpan | null): number | null => {
  if (!targets || !span) return null;
  const middle = middleOf(span);
  const own = targets.filter((t) => within(t, span));
  return own.length === 0 ? null : own.reduce((best, t) => (Math.abs(t.atMs - middle) < Math.abs(best.atMs - middle) ? t : best)).speedMs;
};

/** Visées de la session une fois celle de la série changée, ou retirée (`speedMs` à `null`) ; celles des autres séries restent. */
export const withSeriesTarget = (targets: readonly IntervalTarget[] | null | undefined, span: SeriesSpan, speedMs: number | null): IntervalTarget[] | null => {
  const others = (targets ?? []).filter((t) => !within(t, span));
  const next = speedMs === null ? others : [...others, { atMs: Math.round(middleOf(span)), speedMs }].sort((a, b) => a.atMs - b.atMs);
  return next.length > 0 ? next : null;
};

/**
 * Répétitions qui ont tenu la vitesse visée, sur celles que la trace mesure.
 * `tolerance` : part de la visée admise en dessous (`IntervalProfile.targetTolerance`).
 */
export const targetTally = (speedsMs: readonly (number | null)[], targetMs: number, tolerance: number): { held: number; of: number } => {
  const measured = speedsMs.filter((v): v is number => v !== null);
  return { held: measured.filter((v) => v >= targetMs * (1 - tolerance)).length, of: measured.length };
};

/**
 * Vitesse visée saisie dans l'unité de l'activité, en m/s : « 18,5 » en km/h,
 * « 4:30 » en allure (« 4 » : 4 min tout rond). `null` pour un texte vide,
 * incomplet, ou hors de `range` (`IntervalProfile.targetRangeMs`) : « 430 »
 * tapé pour 4:30. « 4,30 » en allure est refusé, il se lirait 4 min 18 s.
 */
export const targetFromText = (text: string, unit: SpeedUnit, distanceUnit: DistanceUnit, range: { min: number; max: number }): number | null => {
  const trimmed = text.trim();
  let value: number;
  if (isInverseUnit(unit)) {
    const pace = /^(\d{1,3})(?::([0-5]\d))?$/.exec(trimmed);
    if (!pace) return null;
    value = Number(pace[1]) + Number(pace[2] ?? 0) / 60;
  } else {
    if (!/^\d+(?:[.,]\d*)?$/.test(trimmed)) return null;
    value = parseDecimal(trimmed);
  }
  const speedMs = value > 0 ? fromDisplaySpeed(value, unit, distanceUnit) : 0;
  return speedMs >= range.min && speedMs <= range.max ? speedMs : null;
};
