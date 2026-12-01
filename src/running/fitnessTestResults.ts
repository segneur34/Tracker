import { flatEquivalentCum, stepGrade, vo2FromEffort } from '../core/aerobicCost';
import { roundTo } from '../core/basics';
import { smoothHeartRate } from '../core/heartRate';
import { firstIndexAtOrAfterTime, lastIndexAtOrBeforeTime } from '../core/search';
import { buildCumulativeTrack } from '../core/sessionStats';
import { meanFilterByTime } from '../core/speedFilter';
import type { TrackPoint } from '../core/types';
import type { EffortProtocol, FitnessTestId, RampProtocol, SessionTest } from '../recording/fitnessTest';

/**
 * Résultats d'un test de FC max (`recording/fitnessTest.ts`), tirés de la
 * trace et du test rangé dans la fiche : FC max, vitesse du dernier palier
 * tenu en entier, vitesse max, récupération. Tout se mesure en temps.
 * Ceux d'un test de VO2max (263b) : `effortTestResults`.
 */
export interface FitnessTestResults {
  /** Pic de la FC lissée sur le test. */
  hrMaxBpm: number | null;
  hrMaxAtMs: number | null;
  /** Vitesse du dernier palier tenu en entier : son suivant a commencé avant le début du manque final. */
  lastStepSpeedMs: number | null;
  /** Paliers tenus en entier. */
  stepsHeld: number;
  /** Plus haute vitesse lissée pendant la rampe. */
  maxSpeedMs: number | null;
  v0Ms: number | null;
  /** Durée de la rampe, jusqu'au début du manque final (à l'appui pour une fin manuelle). */
  rampS: number | null;
  /** FC à la fin de la rampe, puis tant de secondes après, et leur différence. */
  hrAtRampEndBpm: number | null;
  hrAfterBpm: number | null;
  hrDropBpm: number | null;
  /** FC moyenne de l'échauffement, à comparer à la cible. */
  warmupAvgBpm: number | null;
}

/**
 * Ce que la bibliothèque montre d'un test : « FC max 192 · 14,2 km/h » ; d'un test de VO2max (263b), « VO2 max 52 ·
 * 1500 m en 6 min », que le Profil et les Statistiques lisent aussi (`library/statsLevel.ts`).
 */
export interface SummaryTest {
  hrMaxBpm: number | null;
  lastStepSpeedMs: number | null;
  steps: number;
  /** Test d'effort minuté (VO2max) ; absent pour la FC max. */
  protocol?: FitnessTestId;
  /** Durée de l'effort, en secondes. */
  effortS?: number;
  /** Distance retenue de l'effort, en mètres, pauses ôtées ; `null` si l'effort n'est pas parti. */
  effortM?: number | null;
  /** VO2max du test, d'après la distance ramenée au plat ; `null` si l'effort n'est pas allé au bout. */
  vo2?: number | null;
  /** D+ de l'effort, en mètres ; `null` sans altitude. */
  climbM?: number | null;
  /** Terrain vallonné : résultat moins sûr. */
  hilly?: boolean;
}

/** Valeur au point le plus proche de `t`, s'il en est à moins de `gapMs`. */
const valueAt = (track: TrackPoint[], values: (number | null)[], t: number, gapMs: number): number | null => {
  const i = lastIndexAtOrBeforeTime(track, t);
  const candidates = [i, i + 1].filter((k) => k >= 0 && k < track.length && values[k] !== null);
  let best: number | null = null;
  let bestDist = Infinity;
  for (const k of candidates) {
    const dist = Math.abs(track[k].timeMs - t);
    if (dist <= gapMs && dist < bestDist) {
      best = values[k];
      bestDist = dist;
    }
  }
  return best;
};

export const fitnessTestResults = (track: TrackPoint[], test: SessionTest, protocol: RampProtocol): FitnessTestResults => {
  const gapMs = protocol.fixGapS * 1000;
  const lastMs = track.length > 0 ? track[track.length - 1].timeMs : test.startMs;
  const testEndMs = test.endMs ?? lastMs;
  const hr = smoothHeartRate(track, protocol.resultHrSmoothS, protocol.fixGapS);

  let hrMaxBpm: number | null = null;
  let hrMaxAtMs: number | null = null;
  // FC moyenne de l'échauffement pondérée par le temps (règle 2) : chaque pas compte pour sa
  // durée, bornée à `fixGapS`, la moitié à chacun de ses bouts ; un point seul vaut pour lui-même.
  let warmupSum = 0;
  let warmupWeight = 0;
  let warmupLast: number | null = null;
  const warmupEndMs = test.rampStartMs ?? testEndMs;
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    const v = hr[i];
    if (v === null || p.timeMs < test.startMs || p.timeMs > testEndMs) continue;
    if (hrMaxBpm === null || v > hrMaxBpm) {
      hrMaxBpm = v;
      hrMaxAtMs = p.timeMs;
    }
    if (p.timeMs < warmupEndMs) {
      warmupLast = v;
      const prev = i > 0 ? track[i - 1] : null;
      const before = prev ? hr[i - 1] : null;
      if (prev && before !== null && prev.timeMs >= test.startMs) {
        const dtS = Math.min((p.timeMs - prev.timeMs) / 1000, protocol.fixGapS);
        if (dtS > 0) {
          warmupSum += ((before + v) / 2) * dtS;
          warmupWeight += dtS;
        }
      }
    }
  }

  const failMs = test.dropMs ?? test.rampEndMs;
  let held = -1;
  if (failMs !== null) {
    for (let i = 0; i + 1 < test.steps.length; i++) if (test.steps[i + 1].startMs <= failMs) held = i;
  }

  let maxSpeedMs: number | null = null;
  if (test.rampStartMs !== null) {
    const rampEndMs = test.rampEndMs ?? lastMs;
    const speed = meanFilterByTime(track.map((p) => p.smoothedSpeedMs), track.map((p) => p.timeMs), protocol.smoothS);
    for (let i = 0; i < track.length; i++) {
      const t = track[i].timeMs;
      if (t < test.rampStartMs || t > rampEndMs) continue;
      if (maxSpeedMs === null || speed[i] > maxSpeedMs) maxSpeedMs = speed[i];
    }
  }

  const hrAtRampEndBpm = test.rampEndMs !== null ? valueAt(track, hr, test.rampEndMs, gapMs) : null;
  const hrAfterBpm = test.rampEndMs !== null ? valueAt(track, hr, test.rampEndMs + protocol.recoveryReadS * 1000, gapMs) : null;

  return {
    hrMaxBpm: hrMaxBpm === null ? null : Math.round(hrMaxBpm),
    hrMaxAtMs,
    lastStepSpeedMs: held >= 0 ? test.steps[held].targetMs : null,
    stepsHeld: held + 1,
    maxSpeedMs,
    v0Ms: test.v0Ms,
    rampS: test.rampStartMs !== null && failMs !== null ? Math.max(0, (failMs - test.rampStartMs) / 1000) : null,
    hrAtRampEndBpm: hrAtRampEndBpm === null ? null : Math.round(hrAtRampEndBpm),
    hrAfterBpm: hrAfterBpm === null ? null : Math.round(hrAfterBpm),
    hrDropBpm: hrAtRampEndBpm !== null && hrAfterBpm !== null ? Math.round(hrAtRampEndBpm - hrAfterBpm) : null,
    warmupAvgBpm: warmupWeight > 0 ? Math.round(warmupSum / warmupWeight) : warmupLast === null ? null : Math.round(warmupLast),
  };
};

/** Résumé d'un test pour la bibliothèque ; `null` s'il n'a ni FC ni palier tenu. */
export const summaryOfTest = (results: FitnessTestResults): SummaryTest | null =>
  results.hrMaxBpm === null && results.stepsHeld === 0
    ? null
    : { hrMaxBpm: results.hrMaxBpm, lastStepSpeedMs: results.lastStepSpeedMs, steps: results.stepsHeld };

/** Résultats d'un test de VO2max (263b) : l'effort minuté, sa distance ramenée au plat et la VO2max qu'elle donne. */
export interface EffortTestResults {
  /** Durée prévue de l'effort, en secondes, et nom du test (demi-Cooper, Cooper). */
  effortS: number;
  name: string;
  /** L'effort est allé au bout de sa durée. */
  complete: boolean;
  /** Temps actif de l'effort lu sur la trace (pauses ôtées), en secondes : `effortS` s'il est complet. */
  doneS: number;
  /** Distance retenue de l'effort (règle 6, pauses ôtées) ; `null` si l'effort n'est pas parti. */
  distanceM: number | null;
  /** La même, ramenée au plat (coût de Minetti). */
  flatDistanceM: number | null;
  /** D+ de l'effort, `null` sans altitude. */
  climbM: number | null;
  /** D+ au-delà du repère du protocole (par kilomètre d'effort) : résultat moins sûr. */
  hilly: boolean;
  /** Vitesse moyenne ramenée au plat ; celle d'un demi-Cooper est la VMA. */
  flatSpeedMs: number | null;
  /** VO2max, `null` si l'effort n'est pas allé au bout. */
  vo2: number | null;
  /** FC de l'effort : pic de la FC lissée, moyenne. */
  hrMaxBpm: number | null;
  hrAvgBpm: number | null;
  /** FC moyenne de l'échauffement, à comparer à sa bande. */
  warmupAvgBpm: number | null;
}

/**
 * FC moyenne sur `[from, to]`, pondérée par le temps (règle 2) : chaque pas dont les deux bouts ont une FC compte
 * pour sa durée, bornée à `gapS`, à la moyenne de ses bouts ; `null` sans aucun pas.
 */
const meanHrOver = (track: readonly TrackPoint[], from: number, to: number, gapS: number): number | null => {
  let sum = 0;
  let weight = 0;
  for (let i = Math.max(1, firstIndexAtOrAfterTime(track, from)); i < track.length && track[i].timeMs <= to; i++) {
    const a = track[i - 1];
    const b = track[i];
    if (a.timeMs < from || a.hr === undefined || b.hr === undefined || b.segmentStart) continue;
    const dtS = Math.min((b.timeMs - a.timeMs) / 1000, gapS);
    if (dtS <= 0) continue;
    sum += ((a.hr + b.hr) / 2) * dtS;
    weight += dtS;
  }
  return weight > 0 ? sum / weight : null;
};

/**
 * Résultats d'un test de VO2max, tirés de la trace et du test de la fiche : à partir du départ de l'effort, sa durée
 * de temps actif (pauses ôtées, trous comptés, comme le guidage), le dernier pas coupé au prorata pour tomber pile
 * (une trace à 1 Hz et à 5 Hz donnent la même distance). Distance retenue (`buildCumulativeTrack`), ramenée au plat
 * sur `grades` (pente de l'altitude retenue, vide sans altitude : tout au plat), D+ tiré des mêmes pentes. VO2max
 * par la formule de la durée, seulement si l'effort est allé au bout.
 */
export const effortTestResults = (
  track: TrackPoint[],
  test: SessionTest,
  protocol: EffortProtocol,
  grades: readonly number[]
): EffortTestResults => {
  const effortS = test.settings.effortS ?? protocol.effortChoicesS[0];
  const effort = protocol.efforts[effortS] ?? protocol.efforts[protocol.effortChoicesS[0]];
  const startMs = test.effortStartMs ?? null;
  const warmupEndMs = startMs ?? test.endMs ?? (track.length > 0 ? track[track.length - 1].timeMs : test.startMs);
  const warmup = meanHrOver(track, test.startMs, warmupEndMs, protocol.fixGapS);
  const base: EffortTestResults = {
    effortS, name: effort.name, complete: false, doneS: 0, distanceM: null, flatDistanceM: null, climbM: null, hilly: false,
    flatSpeedMs: null, vo2: null, hrMaxBpm: null, hrAvgBpm: null, warmupAvgBpm: warmup === null ? null : Math.round(warmup),
  };
  const i0 = startMs === null ? track.length : firstIndexAtOrAfterTime(track, startMs);
  if (startMs === null || i0 >= track.length) return base;

  const { cumDist } = buildCumulativeTrack(track);
  const flat = flatEquivalentCum({ cumDist }, grades);
  const hasGrades = grades.some((g) => Number.isFinite(g));
  let doneS = 0;
  let distanceM = 0;
  let flatM = 0;
  let climbM = 0;
  let endMs = track[i0].timeMs;
  for (let i = i0 + 1; i < track.length && doneS < effortS; i++) {
    // Reprise après une pause : le pas qui la couvre ne compte ni en temps ni en distance.
    if (track[i].segmentStart) continue;
    const dtS = (track[i].timeMs - track[i - 1].timeMs) / 1000;
    if (!(dtS > 0)) continue;
    const share = Math.min(1, (effortS - doneS) / dtS);
    const stepM = (cumDist[i] - cumDist[i - 1]) * share;
    distanceM += stepM;
    flatM += (flat[i] - flat[i - 1]) * share;
    const grade = stepGrade(grades, i);
    if (Number.isFinite(grade) && grade > 0) climbM += grade * stepM;
    doneS += dtS * share;
    endMs = track[i - 1].timeMs + dtS * share * 1000;
  }
  // Fin de l'effort atteinte sur la trace, à la milliseconde près, et dite par le guidage.
  const complete = test.endReason === 'auto' && doneS >= effortS - 1e-3;
  const hrSmooth = smoothHeartRate(track, protocol.resultHrSmoothS, protocol.fixGapS);
  let hrMax: number | null = null;
  for (let i = i0; i < track.length && track[i].timeMs <= endMs; i++) {
    const v = hrSmooth[i];
    if (v !== null && (hrMax === null || v > hrMax)) hrMax = v;
  }
  const hrAvg = meanHrOver(track, startMs, endMs, protocol.fixGapS);
  const climb = hasGrades ? climbM : null;
  return {
    ...base,
    complete,
    doneS,
    distanceM,
    flatDistanceM: flatM,
    climbM: climb,
    hilly: climb !== null && distanceM > 0 && climb / (distanceM / 1000) > protocol.hillyClimbMPerKm,
    flatSpeedMs: doneS > 0 ? flatM / doneS : null,
    vo2: complete ? vo2FromEffort(flatM, effortS, effort.formula) : null,
    hrMaxBpm: hrMax === null ? null : Math.round(hrMax),
    hrAvgBpm: hrAvg === null ? null : Math.round(hrAvg),
  };
};

/** Résumé d'un test de VO2max pour la bibliothèque et le Profil ; gardé sans ceinture, `null` sans effort ni FC. */
export const summaryOfEffort = (protocol: FitnessTestId, results: EffortTestResults): SummaryTest | null =>
  results.distanceM === null && results.hrMaxBpm === null
    ? null
    : {
      hrMaxBpm: results.hrMaxBpm,
      lastStepSpeedMs: null,
      steps: 0,
      protocol,
      effortS: results.effortS,
      effortM: results.distanceM === null ? null : Math.round(results.distanceM),
      vo2: results.vo2 === null ? null : roundTo(results.vo2, 1),
      climbM: results.climbM === null ? null : Math.round(results.climbM),
      hilly: results.hilly,
    };
