import { useMemo } from 'react';
import type { SportProfile } from '../core/sportProfiles';
import { timeSpanHeartRate } from '../core/heartRate';
import type { CumulativeTrack, TrackPoint } from '../core/types';
import { editSpeedUnit, formatLandSpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import { seriesBlocks, type IntervalSeries, type IntervalWorkout } from '../recording/intervalTimer';
import { measuredCadenceSegments, timeSpanCadence, type SessionCadence } from '../running/cadence';
import { detectIntervals } from '../running/intervalDetection';
import { restHeartRates } from '../running/intervalSeries';
import { analyzeIntervals, type IntervalPhaseSpan } from '../running/intervalStats';
import { seriesSpan, seriesTarget, withSeriesTarget } from '../running/intervalTargets';
import type { useSessionDraft } from './useSessionDraft';
import type { SessionHeartRate } from './useSessionHeartRate';

interface LandIntervalsInput {
  /** Onglet « fractionné » ouvert : les répétitions ne sont mesurées qu'alors. */
  open: boolean;
  /** Répétitions à retrouver dans la vitesse : famille Fractionné, session faite sans le compteur. */
  detectionOn: boolean;
  /** Répétitions du compteur rangées dans la fiche. */
  sessionIntervals: IntervalSeries[];
  profile: SportProfile;
  track: TrackPoint[];
  cumulative: CumulativeTrack;
  activityMask: boolean[];
  heart: SessionHeartRate;
  /** Cadence à pied de la session ; `null` : aucune. */
  cadence: SessionCadence | null;
  /** Brouillon de la session : seuil d'effort et vitesses visées. */
  draft: ReturnType<typeof useSessionDraft>;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  /** Répétition montrée sur la carte, `série-répétition`. */
  selectedLap: string | null;
}

/**
 * Répétitions de l'onglet « fractionné » : celles du compteur, sinon celles
 * retrouvées dans la vitesse, mesurées sur la trace ; leurs vitesses visées,
 * et le tracé de celle que la carte montre.
 */
export function useLandIntervals({
  open, detectionOn, sessionIntervals, profile, track, cumulative, activityMask, heart, cadence, draft, speedUnit, distanceUnit, selectedLap,
}: LandIntervalsInput) {
  const cadenceParams = profile.cadence;
  const cadencePresent = cadence?.present === true;
  /**
   * Répétitions retrouvées dans la vitesse (famille Fractionné, sans
   * compteur), au seuil d'effort de la session s'il est imposé (brouillon,
   * puis fiche), sinon à celui tiré de la session.
   */
  const effortOverrideMs = draft.edits.effortThresholdMs;
  const detected = useMemo(
    () => (detectionOn && profile.intervals && track.length > 1
      ? detectIntervals(track, cumulative, activityMask, profile.intervals.detection, effortOverrideMs)
      : null),
    [detectionOn, profile.intervals, track, cumulative, activityMask, effortOverrideMs]
  );
  /** Séries de la session : celles du compteur, sinon celles retrouvées dans la vitesse. */
  const intervalSeries = useMemo((): { workout: IntervalWorkout; laps: IntervalPhaseSpan[]; detected: boolean }[] => {
    // Une séance à plusieurs blocs de séries : chaque bloc à part, comme une séance d'un seul bloc ; les blocs libres sont hors des répétitions.
    if (sessionIntervals.length > 0) {
      return sessionIntervals.flatMap((s) => seriesBlocks(s).map((b) => ({ workout: b.workout, laps: b.laps, detected: false })));
    }
    return (detected?.series ?? []).map((s) => ({ workout: s.workout, laps: s.phases, detected: true }));
  }, [sessionIntervals, detected]);
  /** Segments où la cadence est mesurée, une fois pour toutes les répétitions de la session (lot 56). */
  const cadenceSegments = useMemo(
    () => (open && cadencePresent && cadence && cadenceParams
      ? measuredCadenceSegments(track, cadence.spm, cadenceParams.gapS)
      : null),
    [open, cadencePresent, cadence, cadenceParams, track]
  );
  /**
   * Séries mesurées sur la trace : chaque répétition avec le repos qui la
   * suit, son profil, et la synthèse. Clé d'une répétition : `série-répétition`.
   */
  const measuredSeries = useMemo(
    () => (open && profile.intervals && track.length > 1
      ? intervalSeries.map((s) => {
        const analyzed = analyzeIntervals(track, cumulative, s.laps, profile.intervals!, s.detected ? null : s.workout.workS);
        // FC de chaque effort, si la session en a (ceinture, montre).
        const heartRates = heart.present
          ? analyzed.reps.map((r) => timeSpanHeartRate(track, heart.smoothed, r.work.startMs, r.work.endMs, profile.heartRate.gapS, profile.heartRate.recoveryS))
          : undefined;
        const rests = heart.present
          ? restHeartRates(analyzed.reps, track, heart.smoothed, s.workout.restS, profile.heartRate.gapS)
          : undefined;
        // Cadence et longueur de pas de chaque effort, à pied, si la session a de la cadence.
        const cadences = cadenceSegments
          ? analyzed.reps.map((r) => timeSpanCadence(cadenceSegments, track, r.work.startMs, r.work.endMs))
          : undefined;
        return { workout: s.workout, detected: s.detected, ...analyzed, heartRates, rests, cadences, span: seriesSpan(s.laps) };
      })
      : []),
    [open, profile.intervals, intervalSeries, track, cumulative, heart, profile.heartRate, cadenceSegments]
  );
  /**
   * Vitesse visée de chaque série (brouillon, puis fiche) : la saisir ne remesure rien. Des `IntervalSeriesView`
   * (`components/intervalSeriesView.ts`), sans les nommer : un hook ne lit pas les composants.
   */
  const { intervalTargets } = draft.edits;
  const views = useMemo(
    () => measuredSeries.map(({ span, ...s }) => ({ ...s, targetMs: seriesTarget(intervalTargets, span) })),
    [measuredSeries, intervalTargets]
  );
  const setTarget = (series: number, speedMs: number | null) => {
    const span = measuredSeries[series]?.span;
    if (span) draft.update({ intervalTargets: withSeriesTarget(intervalTargets, span, speedMs) });
  };
  /** Ce que dit l'onglet quand la vitesse ne livre aucune répétition. */
  const emptyText = (() => {
    if (intervalSeries.length > 0 || !detected) return null;
    switch (detected.miss) {
      case 'sans-contraste':
        return "Pas de fractionné reconnu : la vitesse ne se partage pas nettement entre efforts et récupérations. Un seuil d'effort imposé dans l'onglet réglages force la recherche.";
      case 'aucun-effort':
        return `Aucun effort au-dessus du seuil d'effort (${formatLandSpeed(detected.thresholdMs, editSpeedUnit(speedUnit), distanceUnit)}) : il se baisse dans l'onglet réglages.`;
      default:
        return 'Trop peu de mouvement pour y chercher des répétitions.';
    }
  })();
  /** Tracé de la répétition montrée sur la carte. */
  const lapPath = useMemo(() => {
    if (selectedLap === null || !open) return [];
    const [series, rep] = selectedLap.split('-').map(Number);
    return views[series]?.reps.find((r) => r.rep === rep)?.work.path ?? [];
  }, [selectedLap, open, views]);

  return { detected, views, setTarget, emptyText, lapPath };
}
