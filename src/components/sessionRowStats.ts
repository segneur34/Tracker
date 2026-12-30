import type { Activity } from '../core/activities';
import { plural } from '../core/basics';
import { getSportProfile, hasActiveThreshold, hasPositions, sportTreatment } from '../core/sportProfiles';
import { formatDecimal, formatDistanceAuto, formatDuration, formatLandSpeed, formatMeters, formatShortDuration, formatSpeed } from '../core/units';
import { effectiveDistanceUnit, effectiveFoil, effectiveSpeedUnit } from '../hooks/useSportSettings';
import { repsDone } from '../land/heartRateSession';
import type { LibrarySession } from '../library/record';
import { summaryAverageSpeedMs, summaryMovingSpeedMs } from '../library/shareStats';
import { sessionFoil } from '../library/summaryOptions';
import { isSailingSealBroken, shownAnalysisValues } from '../library/summarySeals';
import { heartOriginOf } from '../library/watchHeart';

/**
 * Chiffres d'une session en une ligne, selon le traitement de son calcul : ligne d'une liste (`SessionRow`) et fiche de la carte des sorties (`OutingCard`).
 * `withAverage` : en voile, en surf et sur un test guidé, qui ne la montrent pas d'ordinaire, la vitesse moyenne en plus, quand la liste est triée par elle.
 * `withMax` : partout ailleurs qu'en voile, de même, la vitesse max.
 */
export const rowStats = (session: LibrarySession, activity: Activity | null, withAverage = false, withMax = false): string[] => {
  const { summary } = session.record;
  // Sans trace (muscu, lot I du 25/10) : durée, FC moyenne et max, répétitions ; ni distance ni vitesse.
  if (session.record.sport !== null && !hasPositions(session.record.sport)) {
    const stats = [formatDuration(summary.endMs - summary.startMs)];
    // Nuit du test « FC de nuit » (lot 213) : sa FC la plus basse (le nom de l'activité est déjà sur la ligne).
    if (summary.night?.lowBpm != null) return [...stats, `creux ${Math.round(summary.night.lowBpm)} bpm`];
    if (summary.heartRate) stats.push(`FC moy. ${summary.heartRate.avgBpm}`, `FC max ${summary.heartRate.maxBpm}`);
    const reps = repsDone(session.record.intervals);
    if (reps > 0) stats.push(`${reps} rép.`);
    return stats;
  }
  const distanceUnit = activity ? effectiveDistanceUnit(activity) : 'km';
  const stats = [formatDuration(summary.endMs - summary.startMs), formatDistanceAuto(summary.distanceM, distanceUnit)];
  if (activity === null) return stats;
  const pushAverage = () => {
    const averageMs = withAverage ? summaryAverageSpeedMs(summary, session.record.sport) : null;
    if (averageMs !== null) stats.push(`moy. ${formatSpeed(averageMs, effectiveSpeedUnit(activity), distanceUnit)}`);
  };
  const pushMax = () => {
    if (withMax && summary.maxSpeedMs > 0) stats.push(`max ${formatLandSpeed(summary.maxSpeedMs, effectiveSpeedUnit(activity), distanceUnit)}`);
  };
  if (sportTreatment(activity.base) === 'voile') {
    pushAverage();
    stats.push(`max ${formatSpeed(summary.maxSpeedMs, effectiveSpeedUnit(activity))}`);
    if (summary.maneuverCount !== undefined) stats.push(plural(summary.maneuverCount, 'manœuvre'));
  } else if (sportTreatment(activity.base) === 'surf') {
    pushAverage();
    pushMax();
    // Vagues, plus longue vague ; sur foil, le plus long vol.
    if (summary.waveCount !== undefined) stats.push(`${summary.waveCount} vague${summary.waveCount > 1 ? 's' : ''}`);
    if (summary.longestWaveM != null) stats.push(`plus longue ${Math.round(summary.longestWaveM)} m`);
    if (summary.longestFlightS != null) stats.push(`vol ${formatShortDuration(summary.longestFlightS)}`);
  } else if (summary.test?.effortS !== undefined) {
    // Test de VO2max (263b) : sa VO2max, sinon l'effort interrompu, et la distance de l'effort.
    const { vo2, effortM, effortS } = summary.test;
    stats.push(vo2 != null ? `VO2 max ${formatDecimal(vo2, 0)}` : 'effort interrompu');
    if (effortM != null) stats.push(vo2 != null ? `${formatMeters(effortM)} en ${Math.round(effortS / 60)} min` : formatMeters(effortM));
    pushAverage();
    pushMax();
  } else if (summary.test) {
    // Test guidé : FC max (tenue, si la FC vient de la montre) et vitesse du dernier palier tenu.
    const hrMaxBpm = heartOriginOf(session.record) === 'montre' ? summary.test.hrHeldBpm ?? null : summary.test.hrMaxBpm;
    if (hrMaxBpm !== null) stats.push(`FC max ${hrMaxBpm}`);
    if (summary.test.lastStepSpeedMs !== null) stats.push(formatLandSpeed(summary.test.lastStepSpeedMs, effectiveSpeedUnit(activity), distanceUnit));
    pushAverage();
    pushMax();
  } else {
    const movingSpeedMs = summaryMovingSpeedMs(summary);
    if (movingSpeedMs !== null && movingSpeedMs > 0) {
      stats.push(formatLandSpeed(movingSpeedMs, effectiveSpeedUnit(activity), distanceUnit));
    }
    pushMax();
    if (summary.elevationGainM !== null) stats.push(`D+ ${Math.round(summary.elevationGainM)} m`);
  }
  // Répétitions du compteur, quand la session en a (fractionné).
  const reps = repsDone(session.record.intervals);
  if (reps > 0) stats.push(`${reps} rép.`);
  return stats;
};

/** Une case de la deuxième rangée : le chiffre et son nom. */
export interface RowTile {
  value: string;
  label: string;
}

/** « 8/12 virements » : réussis sur comptés ; rien sans aucun compté. */
const successTile = (success: number, fail: number, noun: string): RowTile[] => {
  const total = success + fail;
  return total > 0 ? [{ value: `${success}/${total}`, label: total > 1 ? `${noun}s` : noun }] : [];
};

const timeTile = (s: number | null | undefined, label: string, format = (seconds: number) => formatDuration(seconds * 1000)): RowTile[] =>
  s != null && s > 0 ? [{ value: s < 60 ? formatShortDuration(s) : format(s), label }] : [];

/**
 * Deuxième rangée de chiffres d'une session, sur ordinateur (lot 383, choix du 30/12) : ceux du sport, trois au plus,
 * lus du résumé sans rien recalculer. Un chiffre que la session n'a pas n'y est pas ; rien pour une session à classer,
 * sans trace ou un test guidé.
 */
export const rowTiles = ({ record }: LibrarySession, activity: Activity | null): RowTile[] => {
  const { summary, sport } = record;
  if (activity === null || sport === null || !hasPositions(sport) || summary.test) return [];
  switch (sportTreatment(activity.base)) {
    case 'voile': {
      // Manœuvres réécrites par une version ancienne : tues jusqu'à ce que le résumé soit refait.
      const results = isSailingSealBroken(summary) ? undefined : summary.maneuverResults;
      const maneuvers = results
        ? [...successTile(results.tackSuccess, results.tackFail, 'virement'), ...successTile(results.jibeSuccess, results.jibeFail, 'empannage')]
        : [];
      if (hasActiveThreshold(getSportProfile(sport))) {
        return [...maneuvers, ...timeTile(summary.movingTimeS, sessionFoil(record, effectiveFoil(activity)) ? 'en vol' : 'temps actif')];
      }
      // Bateau : son temps en mouvement (`summaryShareStats`), tu quand il s'écrit comme la durée de la ligne du dessus.
      const total = formatDuration(summary.endMs - summary.startMs);
      return [...maneuvers, ...timeTile(summary.inMotionS, 'en mouvement').filter((tile) => tile.value !== total)];
    }
    case 'surf':
      return [...timeTile(summary.waterTimeS, "à l'eau"), ...timeTile(summary.flightS, 'en vol', formatShortDuration)];
    case 'velo': {
      const { avgPowerW } = shownAnalysisValues(summary);
      return [
        ...(summary.best5minMs ? [{ value: formatLandSpeed(summary.best5minMs, effectiveSpeedUnit(activity), effectiveDistanceUnit(activity)), label: 'meilleures 5 min' }] : []),
        ...(avgPowerW ? [{ value: `${Math.round(avgPowerW)} W`, label: 'puissance' }] : []),
      ];
    }
    case 'course':
      return [
        ...timeTile(summary.best1kmS, 'meilleur km', formatShortDuration),
        ...(summary.heartRate ? [{ value: `${Math.round(summary.heartRate.avgBpm)} bpm`, label: 'FC moyenne' }] : []),
      ];
    default:
      return [];
  }
};
