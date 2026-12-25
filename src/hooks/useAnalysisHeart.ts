import { useCallback, useMemo } from 'react';
import { heartRateZonePaths, type HeartRatePoint, type HeartRateZones } from '../core/heartRate';
import type { HeartRateProfile } from '../core/sportProfiles';
import type { HeartDevice } from '../core/watchHeartRate';
import { runnerHeartRateZones } from '../library/athleteProfile';
import { useRunnerProfile } from './useRunnerProfile';
import { useSessionHeartRate, type SessionHeartRate } from './useSessionHeartRate';

/**
 * FC d'une analyse, la même dans les quatre modules : le pratiquant (`runner`,
 * son âge, `retainHr` pour garder une FC), la FC de la session (`heart`) et ses
 * zones, décalées de celui de l'activité (`hrZones`). `retainSessionHrMax`
 * garde la FC max lue dans la séance, datée de son début ; stable, il peut
 * passer à un panneau mémoïsé. `origin` : l'appareil d'où vient la FC de la
 * trace ; celle de la montre ne propose que sa FC max tenue (lot 341).
 */
export const useAnalysisHeart = (track: readonly HeartRatePoint[], params: HeartRateProfile, hrOffsetBpm: number, origin: HeartDevice | null) => {
  const { profile: runner, age, retainHr } = useRunnerProfile();
  const heart = useSessionHeartRate(track, params, origin);
  const hrZones = useMemo(() => runnerHeartRateZones(runner, params, hrOffsetBpm), [runner, params, hrOffsetBpm]);
  const firstMs = track[0]?.timeMs ?? null;
  const retainSessionHrMax = useCallback((bpm: number) => retainHr('hrMax', bpm, { kind: 'seance', atMs: firstMs }), [retainHr, firstMs]);
  return { runner, age, retainHr, retainSessionHrMax, heart, hrZones };
};

/** Surbrillance de l'onglet « cardio » : la zone montrée, par son numéro en chaîne. */
export interface CardioHighlight {
  shownIn: (panel: 'cardio') => string | null;
  show: (panel: 'cardio', key: string | null) => void;
}

/**
 * Zone cardiaque montrée sur la carte depuis l'onglet « cardio » : son numéro
 * (`selectedZone`), le choix d'une autre (`select`, `null` l'efface) et ses
 * passages à tracer (`paths`), tant que l'onglet est ouvert et la FC présente.
 */
export const useHeartRateZoneHighlight = (
  highlight: CardioHighlight,
  cardioOpen: boolean,
  heart: SessionHeartRate,
  hrZones: HeartRateZones | null,
  track: readonly (HeartRatePoint & { lat: number; lon: number })[],
  gapS: number
) => {
  const shown = highlight.shownIn('cardio');
  const selectedZone = shown === null ? null : Number(shown);
  const paths = useMemo(
    () => (selectedZone !== null && cardioOpen && heart.present && hrZones
      ? heartRateZonePaths(track, heart.smoothed, hrZones.bounds, selectedZone, gapS)
      : []),
    [selectedZone, cardioOpen, heart, hrZones, track, gapS]
  );
  const { show } = highlight;
  const select = useCallback((zone: number | null) => show('cardio', zone === null ? null : String(zone)), [show]);
  return { selectedZone, select, paths };
};
