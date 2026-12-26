import { EMPTY_ELEVATION } from '../core/elevation';
import { flightSpans, type FlightSpan } from '../core/pumping';
import {
  activeRuns, buildCumulativeTrack, buildBaseSessionStats, computeActiveTimeMs, inMotionMask, thresholdActivityMask, type ActiveRun,
} from '../core/sessionStats';
import { getActiveThresholds, getSportProfile, hasActiveThreshold, type SportProfile } from '../core/sportProfiles';
import { computeAllTopSegments } from '../core/topSegments';
import type { CumulativeTrack, SportType, TrackPoint } from '../core/types';
import { knotsToMs, msToKnots } from '../core/units';
import type { SessionStats } from './types';
import { longestUnderMs, type SpeedSample } from './maneuvers';
import { MANEUVER_LOST_FLIGHT_S, SAILING_TOP_TARGETS } from './sailingConfig';

export interface SailingStatsOptions {
  /** Support analysé, qui fixe les défauts d'hystérésis ; obligatoire (lot 253 : plus de défaut caché sur le wingfoil). */
  sport: SportType;
  /**
   * Seuil d'activité en nœuds. Paramètre injecté : il vaut 8 en wingfoil mais
   * change selon le support, et l'utilisateur peut le régler. Ignoré en
   * bateau, sans seuil : toute la session y compte en navigation.
   */
  activeThresholdKn: number;
  /** Cumuls déjà calculés, pour ne pas reparcourir la trace. */
  cumulative?: CumulativeTrack;
  /**
   * Tops de vitesse déjà calculés (`computeSailingTops`) : ils ne dépendent
   * que de la trace, pas du seuil, et ne sont pas refaits à chaque réglage.
   */
  tops?: SessionStats['tops'];
  /** Masque d'activité au seuil déjà calculé (`sailingActivityMask`), partagé avec les vols. */
  activityMask?: boolean[];
  /**
   * Masque du ratio déjà calculé (`sailingRatioMask`) : il ne dépend pas du
   * seuil et n'est pas refait à chaque réglage. Ignoré en bateau, sans ratio.
   */
  ratioMask?: boolean[];
}

/** Masque d'activité d'une session à voile au seuil `activeThresholdKn` (tout en navigation en bateau, sans seuil). */
export const sailingActivityMask = (track: TrackPoint[], profile: SportProfile, activeThresholdKn: number): boolean[] =>
  thresholdActivityMask(track, profile, activeThresholdKn);

/**
 * Masque du dénominateur du ratio de vol (ou de navigation, de planing) : le
 * temps en mouvement, arrêts complets ôtés au plancher d'arrêt (décision du
 * 28/10) ; sur toute la session, une demi-heure passée à l'arrêt le divisait
 * par deux. Le bateau, sans seuil, n'a pas de ratio.
 */
export const sailingRatioMask = (track: TrackPoint[], profile: SportProfile): boolean[] | undefined =>
  hasActiveThreshold(profile) ? thresholdActivityMask(track, profile, 0) : undefined;

/** Tops de vitesse de la voile, en nœuds, sur les sept cibles du calcul. */
export const computeSailingTops = (track: TrackPoint[], cumulative: CumulativeTrack, profile: Pick<SportProfile, 'topMaxGapShare'>): SessionStats['tops'] => {
  const tops = computeAllTopSegments(track, cumulative, SAILING_TOP_TARGETS, msToKnots, { maxGapShare: profile.topMaxGapShare });
  return Object.fromEntries(SAILING_TOP_TARGETS.map(({ key }) => [key, tops[key]])) as SessionStats['tops'];
};

/**
 * Statistiques d'une session à voile : la base générique, plus les tops de
 * vitesse.
 */
export const buildSailingSessionStats = (
  track: TrackPoint[],
  options: SailingStatsOptions
): SessionStats | null => {
  if (track.length === 0) return null;

  const profile = getSportProfile(options.sport);
  const { activeThresholdKn } = options;
  const thresholds = getActiveThresholds(profile, activeThresholdKn);

  const cumulative = options.cumulative ?? buildCumulativeTrack(track);
  // Sans seuil (bateau) : toute la session en navigation, pauses de l'enregistrement et trous immobiles ôtés.
  const activityMask = options.activityMask ?? sailingActivityMask(track, profile, activeThresholdKn);
  // Ratio sur le temps en mouvement (`sailingRatioMask`) ; aucun en bateau.
  const ratioMask = hasActiveThreshold(profile) ? options.ratioMask ?? sailingRatioMask(track, profile) : undefined;

  const base = buildBaseSessionStats(track, {
    enterThresholdMs: knotsToMs(thresholds.enter),
    exitThresholdMs: knotsToMs(thresholds.exit),
    minStateDurationS: profile.minStateDurationS,
    cumulative,
    activityMask,
    ratioMask,
    // La voile n'affiche pas l'altitude (DECISIONS §2, « Rien en voile ») : pas de dénivelé à calculer.
    elevationStats: EMPTY_ELEVATION,
  });

  // Bateau, sans ratio : son temps en mouvement, arrêts complets ôtés, pour la ligne de « général » (lot 208).
  const inMotionTimeS = ratioMask ? base.inMotionTimeS : computeActiveTimeMs(track, inMotionMask(track, profile)) / 1000;
  return { ...base, inMotionTimeS, tops: options.tops ?? computeSailingTops(track, cumulative, profile) };
};

/**
 * Suites en vol recousues par-dessus un creux trop bref pour être un vol perdu
 * (lot 339) : la règle des manœuvres (`MANEUVER_LOST_FLIGHT_S`), pour qu'un
 * virement dit réussi ne coupe pas le vol de la même page. Entre deux suites,
 * la vitesse se lit du dernier point au seuil avant le creux au premier point
 * au seuil après lui, la plus basse des vitesses lissée ou non ; moins de 2 s
 * d'affilée sous le seuil, bornes interpolées, et les deux n'en font qu'une.
 * Rien n'est recousu par-dessus une pause ou un trou de la trace.
 */
const stitchedRuns = (track: TrackPoint[], runs: ActiveRun[], thresholdKn: number): ActiveRun[] => {
  const speedKn = (i: number): number => msToKnots(Math.min(track[i].speedMs, track[i].smoothedSpeedMs));
  const staysUp = (before: ActiveRun, after: ActiveRun): boolean => {
    let from = before.end;
    while (from > before.start && speedKn(from) < thresholdKn) from--;
    let to = after.start;
    while (to < after.end && speedKn(to) < thresholdKn) to++;
    const samples: SpeedSample[] = [];
    for (let i = from; i <= to; i++) {
      if (i > from && (track[i].segmentStart || track[i].gapDistanceM !== undefined)) return false;
      samples.push({ timeMs: track[i].timeMs, speedKn: speedKn(i) });
    }
    return longestUnderMs(samples, thresholdKn) < MANEUVER_LOST_FLIGHT_S * 1000;
  };
  const stitched: ActiveRun[] = [];
  for (const run of runs) {
    const last = stitched.at(-1);
    if (last && staysUp(last, run)) last.end = run.end;
    else stitched.push({ ...run });
  }
  return stitched;
};

/**
 * Vols d'une session de voile sur foil (pumping, lot 22) : les suites du
 * masque d'activité au seuil `thresholdKn` de la session, celui des
 * statistiques (temps et ratio de vol) ; un trou de la trace parcouru en vol
 * reste dans le vol, comme dans le temps de vol (Q56, `activeRuns`) ; un creux
 * de moins de 2 s ne coupe pas (`stitchedRuns`) ; ceux de moins de `minFlightS`
 * secondes, une fois recousus, ne sont pas listés. Le masque n'est pas
 * retouché : « général » garde son temps de vol et son ratio. Rien en bateau,
 * sans seuil. `mask` : le masque déjà calculé à ce seuil (`sailingActivityMask`).
 */
export const sailingFlights = (
  track: TrackPoint[], cumulative: CumulativeTrack, profile: SportProfile, thresholdKn: number, minFlightS: number,
  mask: boolean[] = sailingActivityMask(track, profile, thresholdKn)
): FlightSpan[] => {
  if (track.length < 2 || !hasActiveThreshold(profile)) return [];
  // Seuil à 0 (« aucun seuil ») : le plancher d'arrêt, comme le masque ; lu à 0, aucun arrêt ne couperait un vol.
  const dipKn = thresholdKn > 0 ? thresholdKn : profile.stillThreshold;
  return flightSpans(track, cumulative, stitchedRuns(track, activeRuns(track, mask), dipKn), minFlightS);
};
