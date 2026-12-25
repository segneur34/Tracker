import { useMemo } from 'react';
import { heartRateStats, heldMaxBpm, smoothHeartRate, type HeartRatePoint, type HeartRateStats } from '../core/heartRate';
import type { HeartRateProfile } from '../core/sportProfiles';
import type { HeartDevice } from '../core/watchHeartRate';

/** FC d'une session affichée, commune aux trois modules. */
export interface SessionHeartRate {
  /** FC lissée, point par point ; `null` là où le point n'en a pas. */
  smoothed: (number | null)[];
  stats: HeartRateStats | null;
  /** Assez de FC pour l'onglet « cardio » et sa courbe dans les graphes (`minCoverageS`). */
  present: boolean;
  /** Appareil d'où vient la FC (`heartOriginOf`, lot 341), dit dans l'onglet ; `null` : la fiche ne le dit pas. */
  origin: HeartDevice | null;
  /** FC de la montre seulement : la plus haute tenue `wristHoldS`, proposée comme FC max à la place du pic ; `null` ailleurs. */
  heldMaxBpm: number | null;
}

export const useSessionHeartRate = (track: readonly HeartRatePoint[], params: HeartRateProfile, origin: HeartDevice | null): SessionHeartRate =>
  useMemo(() => {
    const smoothed = smoothHeartRate(track, params.smoothS, params.gapS);
    const stats = heartRateStats(track, smoothed, params.gapS);
    return {
      smoothed, stats, present: stats !== null && stats.coveredS >= params.minCoverageS, origin,
      heldMaxBpm: origin === 'montre' ? heldMaxBpm(track, params.wristHoldS, params.gapS) : null,
    };
  }, [track, params, origin]);
