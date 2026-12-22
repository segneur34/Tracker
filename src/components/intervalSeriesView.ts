import type { SpanHeartRate } from '../core/heartRate';
import { formatPace, formatSpeedValue, isInverseUnit, toDisplaySpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { IntervalWorkout } from '../recording/intervalTimer';
import type { CadenceShare } from '../running/cadence';
import type { RestHeartRate } from '../running/intervalSeries';
import type { IntervalRep, IntervalSummary } from '../running/intervalStats';
import { HIGHLIGHT_PODIUM_COLORS } from './highlightColors';

/** Une série de l'onglet « fractionné », mesurée sur la trace : ce que lisent sa carte, ses vues et son tableau. */
export interface IntervalSeriesView {
  /** Séance lancée au compteur, ou déduite des répétitions détectées. */
  workout: IntervalWorkout;
  detected: boolean;
  reps: IntervalRep[];
  summary: IntervalSummary;
  /** FC de l'effort de chaque répétition, dans l'ordre de `reps` ; absente sans FC dans la session. */
  heartRates?: (SpanHeartRate | null)[];
  /** FC à la fin de chaque effort et du repos qui le suit, dans l'ordre de `reps` ; absente sans FC dans la session. */
  rests?: RestHeartRate[];
  /** Cadence et longueur de pas de l'effort de chaque répétition (à pied) ; absentes sans cadence dans la session. */
  cadences?: (CadenceShare | null)[];
  /** Vitesse visée, indiquée après la sortie, en m/s ; `null` : on compare à la moyenne. */
  targetMs: number | null;
}

/** Unités de l'activité. */
export interface IntervalUnits {
  speed: SpeedUnit;
  distance: DistanceUnit;
}

/** Vitesse ou allure sans son unité, pour une colonne ou une graduation ; « — » si elle ne se dit pas. */
export const speedValue = (speedMs: number, units: IntervalUnits): string =>
  isInverseUnit(units.speed) ? formatPace(speedMs, units.distance) : formatSpeedValue(toDisplaySpeed(speedMs, units.speed), units.speed);

/** Vitesse à laquelle les répétitions se comparent : la visée, sinon la moyenne. */
export const seriesReference = (s: IntervalSeriesView): number | null => s.targetMs ?? s.summary.meanSpeedMs;

export const hasHeartRates = (s: IntervalSeriesView): boolean => s.heartRates?.some((h) => h !== null) ?? false;

export const hasCadences = (s: IntervalSeriesView): boolean => s.cadences?.some((c) => c !== null) ?? false;

/** Écart à la durée prévue, en secondes, au-delà duquel la durée de chaque répétition s'affiche. */
const DURATION_SLACK_S = 1.5;

/** Durée des répétitions à dire une à une : détectées, ou qui s'écartent de celle du compteur. */
export const showsDurations = (s: IntervalSeriesView): boolean =>
  s.detected || s.reps.some((r) => Math.abs(r.work.durationS - s.workout.workS) > DURATION_SLACK_S);

/**
 * Répétitions d'une série, de la première à la dernière : vert, orange puis
 * rouge, les couleurs des podiums, pour voir la progression.
 */
const REP_STOPS = [...HIGHLIGHT_PODIUM_COLORS].reverse().map((hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)));

/** Couleur de la répétition de rang `i` (depuis 0) sur `count` : vert pour la première, rouge pour la dernière. */
export const repColor = (i: number, count: number): string => {
  const f = (count > 1 ? i / (count - 1) : 0) * (REP_STOPS.length - 1);
  const k = Math.min(Math.floor(f), REP_STOPS.length - 2);
  const from = REP_STOPS[k];
  const to = REP_STOPS[k + 1];
  return `#${from.map((c, j) => Math.round(c + (f - k) * (to[j] - c)).toString(16).padStart(2, '0')).join('')}`;
};

/** Au-delà de ce nombre de répétitions, leurs numéros vont de 5 en 5 sous un graphe. */
const ALL_NUMBERS_MAX = 15;

/** Numéro de répétition écrit sous un graphe : tous jusqu'à 15 répétitions, sinon la première et de 5 en 5. */
export const showsRepNumber = (rep: number, index: number, count: number): boolean =>
  count <= ALL_NUMBERS_MAX || index === 0 || rep % 5 === 0;
