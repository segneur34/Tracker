import { useMemo } from 'react';
import type { Activity } from '../core/activities';
import { banisterTrimp, type TrimpBasis } from '../core/heartRate';
import { trimpFor } from '../library/athleteProfile';
import type { TrimpOf } from '../library/stats';
import { useRunnerProfile } from './useRunnerProfile';
import { effectiveHrOffset } from './useSportSettings';

/**
 * TRIMP de chaque session des statistiques et du Profil (`banisterTrimp` sur
 * l'histogramme de FC du résumé), avec le pratiquant du moment et la FC max
 * décalée pour l'activité de la session ; `null` quand aucune FC max n'est
 * connue (ni saisie, ni âge), donc aucune charge à montrer.
 */
export const useTrimpOf = (activityById: ReadonlyMap<string, Activity>): TrimpOf | null => {
  const { profile: runner } = useRunnerProfile();
  return useMemo(() => {
    if (trimpFor(runner, null, effectiveHrOffset) === null) return null;
    const bases = new Map<string, TrimpBasis | null>();
    const basisOf = (activityId: string): TrimpBasis | null => {
      if (!bases.has(activityId)) bases.set(activityId, trimpFor(runner, activityById.get(activityId) ?? null, effectiveHrOffset));
      return bases.get(activityId)!;
    };
    return (s) => {
      if (!s.heartRate) return null;
      const basis = basisOf(s.activityId);
      return basis ? banisterTrimp(s.heartRate.histogram, basis) : null;
    };
  }, [runner, activityById]);
};
