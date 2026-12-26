import { meanOf } from '../core/basics';
import type { HeartRatePoint } from '../core/heartRate';
import { nearestIndexAtTime } from '../core/search';
import { formatDecimal, isInverseUnit, minutesSeconds, msToPace, shownGap, toDisplaySpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { IntervalRep, IntervalSummary } from './intervalStats';

/**
 * Ce que dit la carte d'une série de l'onglet « fractionné » (lot 330), tiré
 * des répétitions déjà mesurées (`intervalStats.ts`) : ai-je faibli, combien
 * le cœur est redescendu pendant le repos, et l'écart d'une répétition à la
 * moyenne, à la visée ou à une autre, en graphe comme en mots.
 */

// --- Du début à la fin ---

export type TrendVerdict = 'a faibli' | 'régulier' | 'a accéléré';

/**
 * Écart de vitesse du début à la fin de la série, sur sa droite de tendance,
 * et son mot : régulier sous `tolerance` (`IntervalProfile.trendTolerance`).
 * `null` sous trois répétitions, faute de tendance.
 */
export const trendVerdict = (trend: IntervalSummary['trend'], tolerance: number): { change: number; verdict: TrendVerdict } | null => {
  if (!trend || !(trend.firstMs > 0)) return null;
  const change = trend.lastMs / trend.firstMs - 1;
  return { change, verdict: Math.abs(change) < tolerance ? 'régulier' : change < 0 ? 'a faibli' : 'a accéléré' };
};

// --- Baisse du cœur pendant le repos ---

/** Cœur autour d'un repos : à la fin de l'effort, et à la fin du repos qui le suit. */
export interface RestHeartRate {
  /** FC à la fin de l'effort, en bpm ; `null` sans FC à ce moment. */
  endBpm: number | null;
  /** FC à la fin du repos, en bpm ; `null` sans repos enregistré ou sans FC à ce moment. */
  restBpm: number | null;
  /** Baisse de l'une à l'autre, en bpm (négative : le cœur a monté) ; `null` si l'une manque. */
  dropBpm: number | null;
  /** Durée du repos lu, en secondes ; 0 sans repos. */
  restS: number;
}

/**
 * Baisse du cœur de chaque répétition, lue à la fin de son repos (réponse du
 * 22/12) : à un délai fixe, l'instant tombait dans l'effort suivant dès que le
 * repos était plus court. Le repos qui suit la dernière répétition n'a pas
 * d'effort après lui : on n'en lit pas plus que le repos prévu de la série
 * (`seriesRestS`). `gapS` : écart au-delà duquel une FC ne vaut plus pour l'instant lu.
 */
export const restHeartRates = (
  reps: readonly Pick<IntervalRep, 'work' | 'rest'>[],
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  seriesRestS: number,
  gapS: number
): RestHeartRate[] => {
  // Point à FC le plus proche de l'instant : à 5 Hz, la plupart des points n'en ont pas (ceinture à 1 Hz).
  const readAt = (ms: number): { index: number; bpm: number } | null => {
    if (points.length === 0) return null;
    const start = nearestIndexAtTime(points, ms);
    const gapMs = (index: number) => (index >= 0 && index < points.length ? Math.abs(points[index].timeMs - ms) : Infinity);
    let before = start;
    let after = start + 1;
    while (true) {
      const index = gapMs(before) <= gapMs(after) ? before-- : after++;
      if (!(gapMs(index) <= gapS * 1000)) return null;
      const bpm = smoothed[index] ?? null;
      if (bpm !== null) return { index, bpm: Math.round(bpm) };
    }
  };
  return reps.map(({ work, rest }, i) => {
    const end = readAt(work.endMs);
    const restEndMs = rest === null ? null : i === reps.length - 1 ? Math.min(rest.endMs, rest.startMs + seriesRestS * 1000) : rest.endMs;
    const later = restEndMs !== null && restEndMs > work.endMs ? readAt(restEndMs) : null;
    // Trace clairsemée : les deux instants sur le même point ne mesurent aucune baisse.
    const restBpm = later && later.index > (end?.index ?? -1) ? later.bpm : null;
    return {
      endBpm: end?.bpm ?? null,
      restBpm,
      dropBpm: end && restBpm !== null ? end.bpm - restBpm : null,
      restS: rest !== null && restEndMs !== null ? Math.max(0, restEndMs - rest.startMs) / 1000 : 0,
    };
  });
};

/**
 * Baisse moyenne de la série et durée moyenne des repos lus ; `null` si aucune
 * n'est mesurée. Le repos de la dernière répétition ne compte que s'il a duré
 * autant que le plus court des autres : coupé par l'arrêt, il baisserait la moyenne.
 * `reps` : les répétitions de la série, une par repos ; celles écourtées ne comptent pas.
 */
export const meanRestDrop = (
  rests: readonly RestHeartRate[],
  reps: readonly Pick<IntervalRep, 'cutShort'>[]
): { dropBpm: number; restS: number } | null => {
  const measured = (list: readonly RestHeartRate[]) => list.filter((r): r is RestHeartRate & { dropBpm: number } => r.dropBpm !== null);
  const whole = (from: number, to: number) => rests.slice(from, to).filter((_, i) => !reps[from + i].cutShort);
  const last = Math.max(0, rests.length - 1);
  const others = measured(whole(0, last));
  const shortest = Math.min(...others.map((r) => r.restS));
  const kept = [...others, ...measured(whole(last, rests.length)).filter((r) => others.length === 0 || r.restS >= shortest)];
  const dropBpm = meanOf(kept.map((r) => r.dropBpm));
  const restS = meanOf(kept.map((r) => r.restS));
  return dropBpm === null || restS === null ? null : { dropBpm: Math.round(dropBpm), restS };
};

/** Baisse du cœur en clair : « −20 bpm », « +3 bpm » s'il a monté, « 0 bpm ». */
export const heartDropText = (dropBpm: number): string => signedBpm(-dropBpm);

/** Écart de FC signé : « +7 bpm ». */
export const signedBpm = (bpm: number): string => {
  const n = Math.round(bpm);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} bpm`;
};

// --- Écart d'une répétition à une référence ---

/** Échelle des barres d'écart : 5 % au moins de part et d'autre, sinon une petite variation paraîtrait énorme. */
const BAR_MIN_SPREAD = 0.05;
/** Marge au bout de la plus longue barre, en part de l'échelle. */
const BAR_MARGIN = 1.04;
/** Pas possibles des repères horizontaux, en part de la référence. */
const BAR_STEPS = [0.05, 0.1, 0.2, 0.5];

/**
 * Demi-échelle des barres, en part de la référence, la même pour toutes les séries d'une session. Seules les vitesses
 * des répétitions gardées (`keptReps`) s'y donnent : une répétition abandonnée écraserait les barres de toutes les séries.
 */
export const barSpread = (series: readonly { speedsMs: readonly (number | null)[]; refMs: number | null }[]): number =>
  BAR_MARGIN * Math.max(BAR_MIN_SPREAD, ...series.flatMap(({ speedsMs, refMs }) => (
    refMs !== null && refMs > 0 ? speedsMs.map((v) => (v === null ? 0 : Math.abs(v / refMs - 1))) : []
  )));

/** Écart qu'une barre dessine, en part de la référence : borné à la demi-échelle, qu'une répétition écourtée peut dépasser. */
export const barGap = (speedMs: number, refMs: number, spread: number): number => Math.max(-spread, Math.min(spread, speedMs / refMs - 1));

/** Repère horizontal des barres, de part et d'autre de la référence : le plus large qui tient dans l'échelle. */
export const barStep = (spread: number): number => [...BAR_STEPS].reverse().find((s) => s <= spread) ?? BAR_STEPS[0];

/**
 * Écart de vitesse dans l'unité affichée, sans signe (« 0,7 », « 0:12 » en
 * allure), et son sens : 1 plus vite que la référence, −1 plus lent, 0 si
 * l'affichage n'y voit pas de différence. C'est l'écart des deux valeurs
 * affichées (`shownGap`) : il se lit à côté d'elles. `null` si l'une ne se dit pas.
 */
export const speedGap = (speedMs: number | null, refMs: number | null, unit: SpeedUnit, distanceUnit: DistanceUnit): { text: string; sense: -1 | 0 | 1 } | null => {
  if (speedMs === null || refMs === null || !(speedMs > 0) || !(refMs > 0)) return null;
  if (isInverseUnit(unit)) {
    const pace = msToPace(speedMs, distanceUnit);
    const refPace = msToPace(refMs, distanceUnit);
    if (pace === null || refPace === null) return null;
    // Une allure s'affiche à la seconde ; moins de secondes, plus vite.
    const gapS = shownGap(pace * 60, refPace * 60, 0);
    return { text: minutesSeconds(Math.abs(gapS) / 60), sense: gapS === 0 ? 0 : gapS < 0 ? 1 : -1 };
  }
  const decimals = unit === 'ms' ? 2 : 1;
  const gap = shownGap(toDisplaySpeed(speedMs, unit), toDisplaySpeed(refMs, unit), decimals);
  return { text: formatDecimal(Math.abs(gap), decimals), sense: gap === 0 ? 0 : gap > 0 ? 1 : -1 };
};
