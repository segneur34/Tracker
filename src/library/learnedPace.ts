import { median } from '../core/basics';
import { KM_EFFORT_CLIMB_FACTOR, isValidFlatSpeed } from '../planning/duration';
import type { SessionSummary } from './record';

/**
 * Vitesse sur le plat apprise des sorties passées (lot 344), pour le niveau « D'après mes sorties » du temps estimé
 * d'un itinéraire, à pied seulement : la médiane des dernières sorties, chacune en km-effort comme l'estimation
 * (`runningDurationS`), d'après les seuls résumés des fiches.
 */

export interface LearnedPaceRules {
  /** Distance d'une sortie en dessous de laquelle elle ne compte pas, en mètres. */
  minDistanceM: number;
  /** Nombre de sorties retenues, les plus récentes. */
  maxSessions: number;
  /** Nombre de sorties sous lequel la vitesse n'est pas donnée. */
  minSessions: number;
  /** Mètres de plat comptés pour un mètre de D+. */
  climbFactor: number;
}

export const LEARNED_PACE_RULES: LearnedPaceRules = {
  minDistanceM: 2000,
  maxSessions: 10,
  minSessions: 5,
  climbFactor: KM_EFFORT_CLIMB_FACTOR,
};

export interface LearnedPace {
  /** Vitesse sur le plat, en m/s ; `null` : pas assez de sorties, ou vitesse hors de la plage d'une saisie. */
  speedMs: number | null;
  /** Sorties retenues, `maxSessions` au plus. */
  count: number;
}

export type LearnedPaceSummary = Pick<SessionSummary, 'startMs' | 'distanceM' | 'movingDistanceM' | 'movingTimeS' | 'elevationGainM'>;

/** Vitesse en km-effort d'une sortie, en m/s ; `null` si elle ne compte pas (trop courte, D+ ou mouvement inconnu). */
const effortSpeedMs = (s: LearnedPaceSummary, rules: LearnedPaceRules): number | null => {
  const { movingDistanceM, movingTimeS, elevationGainM } = s;
  if (s.distanceM < rules.minDistanceM || elevationGainM === null || !movingDistanceM || !movingTimeS) return null;
  return (movingDistanceM + rules.climbFactor * elevationGainM) / movingTimeS;
};

/** Vitesse apprise des sorties d'une activité, dans n'importe quel ordre. */
export const learnedPace = (summaries: readonly LearnedPaceSummary[], rules: LearnedPaceRules = LEARNED_PACE_RULES): LearnedPace => {
  const speeds = [...summaries]
    .sort((a, b) => b.startMs - a.startMs)
    .map((s) => effortSpeedMs(s, rules))
    .filter((v) => v !== null)
    .slice(0, rules.maxSessions);
  const speed = speeds.length >= rules.minSessions ? median(speeds) : null;
  return { speedMs: isValidFlatSpeed('course', speed) ? speed : null, count: speeds.length };
};
