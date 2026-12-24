import { median } from '../core/basics';
import type { FlightSpan } from '../core/pumping';
import type { TrackPoint } from '../core/types';

/**
 * Trous entre les vols d'une session sur foil (lot 339) : le temps passé dans
 * l'eau ou à repartir d'un vol listé au suivant, ce que l'onglet « vols » ne
 * disait nulle part. Un vol trop court pour être listé en fait partie.
 */
export interface FlightGap {
  /** Numéro du vol qui précède ; le trou va jusqu'au suivant. */
  n: number;
  /** Index de points de la trace : fin du vol `n`, début du suivant. */
  start: number;
  end: number;
  startMs: number;
  /**
   * Durée du trou, pauses de l'enregistrement ôtées, en secondes. Elles sont
   * retranchées plutôt que d'écarter le trou : la pause automatique tombe
   * justement quand on attend dans l'eau.
   */
  durationS: number;
}

/** Trous entre deux vols qui se suivent, dans l'ordre de la session ; un trou qui n'est qu'une pause n'en est pas un. */
export const flightGaps = (
  track: ReadonlyArray<Pick<TrackPoint, 'timeMs' | 'segmentStart'>>, flights: readonly FlightSpan[]
): FlightGap[] => {
  const gaps: FlightGap[] = [];
  for (let k = 1; k < flights.length; k++) {
    const start = flights[k - 1].end;
    const end = flights[k].start;
    let ms = 0;
    for (let i = start + 1; i <= end; i++) if (!track[i].segmentStart) ms += track[i].timeMs - track[i - 1].timeMs;
    if (ms > 0) gaps.push({ n: flights[k - 1].n, start, end, startMs: track[start].timeMs, durationS: ms / 1000 });
  }
  return gaps;
};

/** Les `count` plus longs trous, du plus long au plus court ; à égalité, le premier de la session. */
export const longestFlightGaps = (gaps: readonly FlightGap[], count: number): FlightGap[] =>
  [...gaps].sort((a, b) => b.durationS - a.durationS || a.n - b.n).slice(0, count);

/** Reprise typique (médiane, qu'une longue attente ne fausse pas) et temps total entre les vols, en secondes ; `null` sans trou. */
export const flightGapSummary = (gaps: readonly FlightGap[]): { typicalS: number; totalS: number } | null =>
  gaps.length === 0
    ? null
    : { typicalS: median(gaps.map((g) => g.durationS)), totalS: gaps.reduce((sum, g) => sum + g.durationS, 0) };
