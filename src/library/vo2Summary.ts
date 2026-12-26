import { roundTo } from '../core/basics';
import { MET_ML_KG_MIN, MINETTI_MAX_GRADE, acsmRunCostMlKgMin, danielsCostMlKgMin, danielsSpeedMs, flatEquivalentCum } from '../core/aerobicCost';
import { validBpm } from '../core/heartRate';
import { firstIndexAtOrAfter, firstIndexAfter } from '../core/search';
import type { IntervalSeries } from '../core/domainTypes';
import { isIntervalSport, sportFamily, sportTreatment } from '../core/sportProfiles';
import { computeTopSegments } from '../core/topSegments';
import type { CumulativeTrack, SportType, TopTarget, TrackPoint } from '../core/types';
import type { SummaryAerobic, SummaryBests } from './record';

/**
 * VO2max d'une session à pied, calculée une fois au résumé (lot 263, étude `docs/backlog/263-vo2max-etude.md`) :
 * rien qui dépende du pratiquant n'y est gardé, FC max et FC de repos ne s'appliquent qu'à la lecture
 * (`library/statsLevel.ts`, `vo2maxEstimate`).
 *
 * - Voie B, FC et vitesse : la trace est coupée en fenêtres de `windowS` ; une fenêtre compte quand la vitesse
 *   « équivalent plat » (pente comprise, Minetti) est restée stable depuis `steadyBeforeS` avant elle (la FC a eu le
 *   temps de rejoindre l'effort), sans trou ni pause, et que la ceinture la couvre. Son coût (Daniels, à la vitesse
 *   équivalent plat) est rangé dans la tranche de `binBpm` de sa FC moyenne : `[fcBpm, coûtMlKgMin, secondes]`. La
 *   lecture (`aerobicEstimate`) en retrouve la vitesse et lui donne le coût de l'ACSM : les fiches gardent leur format.
 * - Voie A, pente comprise : les meilleurs 5 km et 10 km et les meilleures 6, 12 et 20 min sur le cumul de la
 *   distance « équivalent plat » (chaque mètre compté au coût de sa pente sur celui du plat), par les tops.
 * - Fractionné à pied (réponse de l'utilisateur du 01/12, Q79) : la voie A n'y garde que les 6, 12 et 20 min,
 *   récupérations comprises ; la voie B n'y lit que les répétitions du compteur d'au moins `repMinS`, passé leurs
 *   `repSkipS` premières secondes (`vo2ReadingOf`, `repSpansS`).
 *
 * Tout en temps (règle 2 : une trace à 1 Hz et à 5 Hz donne les mêmes cases), aucun repère dans les fonctions
 * (règle 3 : `VO2_RULES`, surchargeable), une cadence clairsemée écartée (règle 10). Pur, n'importe que le noyau : la
 * pente arrive déjà calculée (`land/grade`, par `library/summary.ts`).
 */

export interface Vo2Rules {
  /** Durée d'une fenêtre de la voie B, en secondes. */
  windowS: number;
  /** Vitesse stable exigée avant la fenêtre, en secondes : le temps que la FC rejoigne l'effort. */
  steadyBeforeS: number;
  /** Tranches où la stabilité se mesure (moyenne de chacune), en secondes. */
  steadyBlockS: number;
  /** Coefficient de variation maximal des vitesses équivalent plat des tranches (écart type sur moyenne). */
  maxSpeedCv: number;
  /** Vitesse équivalent plat la plus basse d'une tranche, en m/s : en dessous, arrêt ou marche, la fenêtre ne compte pas. */
  minFlatSpeedMs: number;
  /** Pas le plus long admis entre deux points, en secondes : au-delà (cadence clairsemée, trou), la fenêtre ne compte pas. */
  maxStepS: number;
  /** Fractionné à pied, voie B : répétitions retenues dès cette durée, en secondes ; les plus courtes ne comptent pas. */
  repMinS: number;
  /** Fractionné à pied, voie B : début de chaque répétition sauté, en secondes, le temps que la FC rattrape l'effort. */
  repSkipS: number;
  /** Part minimale de la fenêtre couverte par la ceinture. */
  minHrCoverage: number;
  /** Largeur d'une tranche de FC, en bpm. */
  binBpm: number;
  /** Pente bornée de la courbe de Minetti, en fraction. */
  maxGrade: number;
  /** Voie A : meilleurs efforts équivalent plat sur une distance (mètres) et sur une durée (secondes). */
  flatDistancesM: Readonly<Record<FlatDistanceField, number>>;
  flatDurationsS: Readonly<Record<FlatDurationField, number>>;
  /** Lecture : un test guidé prime ce nombre de jours (263b). */
  testDays: number;
  /** Lecture, voie B : sorties de ce nombre de derniers jours. */
  hrDays: number;
  /** Lecture, voie A : sorties de ce nombre de derniers jours. */
  flatDays: number;
  /** Lecture, voies A et B : vitesse équivalent plat la plus basse d'un meilleur effort ou d'une tranche de FC retenus, en
   *  m/s ; en dessous (vitesse de passage de la marche à la course, environ 2 m/s), c'est de la marche, et les coûts de la
   *  course (Daniels, ACSM) ne s'y appliquent pas. */
  minRunSpeedMs: number;
  /** Lecture, voie B : la médiane des meilleures sorties, en nombre. */
  bestSessions: number;
  /** Lecture, voie B : part minimale de la réserve cardiaque d'une tranche comptée (Swain : % FC de réserve ≈ % VO2 de réserve). */
  minReserveShare: number;
  /** Lecture, voie B : temps minimal compté dans une sortie, en secondes. */
  minSessionS: number;
  /** VO2 de repos, en ml/kg/min (1 MET). */
  restVo2MlKgMin: number;
}

export type FlatDistanceField = 'd5kmFlatS' | 'd10kmFlatS';
export type FlatDurationField = 't6minFlatM' | 't12minFlatM' | 't20minFlatM';

/** Repères de la VO2max (lot 263), calés sur les tests synthétiques et l'étude (coureur vallonné : 47 au coût de l'ACSM). */
export const VO2_RULES: Vo2Rules = Object.freeze({
  windowS: 60,
  steadyBeforeS: 120,
  steadyBlockS: 30,
  maxSpeedCv: 0.1,
  minFlatSpeedMs: 1.5,
  maxStepS: 10,
  repMinS: 180,
  repSkipS: 90,
  minHrCoverage: 0.8,
  binBpm: 5,
  maxGrade: MINETTI_MAX_GRADE,
  flatDistancesM: Object.freeze({ d5kmFlatS: 5000, d10kmFlatS: 10_000 }),
  flatDurationsS: Object.freeze({ t6minFlatM: 360, t12minFlatM: 720, t20minFlatM: 1200 }),
  testDays: 120,
  hrDays: 90,
  flatDays: 365,
  minRunSpeedMs: 2,
  bestSessions: 3,
  minReserveShare: 0.6,
  minSessionS: 300,
  restVo2MlKgMin: MET_ML_KG_MIN,
});

/**
 * Ce que la VO2max lit d'une session (lot 263) : toute la sortie à pied (famille et traitement course), les
 * répétitions du fractionné à pied (Q79 : jamais le fractionné à vélo), rien ailleurs (tests guidés, vélo, voile,
 * surf). La marche, du même calcul que la course, est écartée à la lecture (`library/statsLevel.ts`).
 */
export type Vo2Reading = 'sortie' | 'repetitions';

export const vo2ReadingOf = (sport: SportType): Vo2Reading | null => {
  if (sportTreatment(sport) !== 'course') return null;
  if (sportFamily(sport) === 'course') return 'sortie';
  return isIntervalSport(sport) ? 'repetitions' : null;
};

/**
 * Répétitions des séances du compteur (phases de travail ; repos et blocs libres écartés), en secondes depuis le
 * premier point de la trace (`t0Ms`, l'origine de `cumTime`), dans l'ordre.
 */
export const repSpansS = (series: readonly IntervalSeries[], t0Ms: number): [number, number][] =>
  series
    .flatMap((s) => s.laps.filter((lap) => lap.kind === 'travail').map((lap): [number, number] => [(lap.startMs - t0Ms) / 1000, (lap.endMs - t0Ms) / 1000]))
    .sort(([a], [b]) => a - b);

/** Cumul de la distance « équivalent plat », descendu dans le noyau (263b : le test guidé le lit aussi). */
export { flatEquivalentCum };

/** Valeur d'un cumul à l'instant `x` (secondes depuis le départ), interpolée entre les deux points qui l'encadrent. */
const valueAt = (cumTime: readonly number[], values: readonly number[], x: number): number => {
  const j = firstIndexAtOrAfter(cumTime, x);
  if (j <= 0) return values[0];
  if (j >= cumTime.length) return values[values.length - 1];
  const span = cumTime[j] - cumTime[j - 1];
  return span > 0 ? values[j - 1] + ((x - cumTime[j - 1]) / span) * (values[j] - values[j - 1]) : values[j];
};

/** FC moyenne sur `[a, b]` (pas où les deux points ont une FC, valeur interpolée au milieu du recouvrement) et temps couvert. */
const heartRateOver = (track: readonly TrackPoint[], cumTime: readonly number[], a: number, b: number): { avg: number; coveredS: number } => {
  let covered = 0;
  let sum = 0;
  for (let k = Math.max(1, firstIndexAfter(cumTime, a)); k < cumTime.length && cumTime[k - 1] < b; k++) {
    const from = Math.max(a, cumTime[k - 1]);
    const to = Math.min(b, cumTime[k]);
    const h0 = track[k - 1].hr;
    const h1 = track[k].hr;
    if (to <= from || !validBpm(h0) || !validBpm(h1)) continue;
    const span = cumTime[k] - cumTime[k - 1];
    const mid = (from + to) / 2;
    const hr = span > 0 ? h0 + ((mid - cumTime[k - 1]) / span) * (h1 - h0) : h1;
    covered += to - from;
    sum += hr * (to - from);
  }
  return { avg: covered > 0 ? sum / covered : Number.NaN, coveredS: covered };
};

/**
 * Cases de la voie B (`SessionSummary.aerobic`) : par tranche de FC, le coût moyen des fenêtres stables et leur
 * temps. Sans `reps`, toute la sortie, en fenêtres de `windowS` dont l'allure est restée stable depuis
 * `steadyBeforeS` avant elles ; avec `reps` (fractionné à pied, `repSpansS`), seulement dans les répétitions d'au
 * moins `repMinS`, à partir de leur `repSkipS`-ième seconde, la stabilité mesurée depuis ce point (au plus
 * `steadyBeforeS` avant la fenêtre) ; les récupérations jamais. `undefined` sans aucune fenêtre retenue (pas de
 * ceinture, trace clairsemée, allure jamais régulière, aucune répétition assez longue).
 */
export const aerobicBins = (
  track: readonly TrackPoint[],
  cum: CumulativeTrack,
  flatCum: readonly number[],
  rules: Vo2Rules = VO2_RULES,
  reps?: readonly (readonly [number, number])[]
): SummaryAerobic | undefined => {
  const { cumTime } = cum;
  const n = track.length;
  if (n < 2) return undefined;
  // Pas qui rompent une fenêtre : reprise après pause, trou de trace, pas trop long.
  const breaks = new Int32Array(n);
  for (let k = 1; k < n; k++) {
    const dt = cumTime[k] - cumTime[k - 1];
    const broken = track[k].segmentStart === true || track[k].gapDistanceM !== undefined || dt > rules.maxStepS;
    breaks[k] = breaks[k - 1] + (broken ? 1 : 0);
  }
  const endS = cumTime[n - 1];
  const bins = new Map<number, { costS: number; seconds: number }>();

  /** La fenêtre `[start, start + windowS]`, l'allure mesurée depuis `a` : rangée dans sa tranche si elle tient. */
  const countWindow = (a: number, start: number) => {
    const b = start + rules.windowS;
    const lo = Math.max(0, firstIndexAfter(cumTime, a) - 1);
    const hi = Math.min(n - 1, firstIndexAtOrAfter(cumTime, b));
    if (breaks[hi] - breaks[lo] > 0) return;

    // Allure équivalent plat stable sur toute la durée, sans arrêt.
    const blockCount = Math.max(1, Math.round((b - a) / rules.steadyBlockS));
    const blockS = (b - a) / blockCount;
    const speeds: number[] = [];
    for (let k = 0; k < blockCount; k++) {
      const x = a + k * blockS;
      speeds.push((valueAt(cumTime, flatCum, x + blockS) - valueAt(cumTime, flatCum, x)) / blockS);
    }
    if (speeds.some((v) => !(v >= rules.minFlatSpeedMs))) return;
    const mean = speeds.reduce((s, v) => s + v, 0) / speeds.length;
    const sd = Math.sqrt(speeds.reduce((s, v) => s + (v - mean) ** 2, 0) / speeds.length);
    if (sd / mean > rules.maxSpeedCv) return;

    const hr = heartRateOver(track, cumTime, start, b);
    if (hr.coveredS < rules.minHrCoverage * rules.windowS) return;
    const speed = (valueAt(cumTime, flatCum, b) - valueAt(cumTime, flatCum, start)) / rules.windowS;
    // Arrondie avant la tranche : une FC de 155 tenue ne tombe pas dans la tranche 150 par une erreur d'arrondi (5 Hz).
    const bin = Math.floor(roundTo(hr.avg, 6) / rules.binBpm) * rules.binBpm;
    const cell = bins.get(bin) ?? { costS: 0, seconds: 0 };
    cell.costS += danielsCostMlKgMin(speed) * rules.windowS;
    cell.seconds += rules.windowS;
    bins.set(bin, cell);
  };

  if (reps === undefined) {
    for (let start = rules.steadyBeforeS; start + rules.windowS <= endS; start += rules.windowS) countWindow(start - rules.steadyBeforeS, start);
  } else {
    for (const [from, to] of reps) {
      if (!(to - from >= rules.repMinS)) continue;
      // La FC rattrape l'effort pendant les `repSkipS` premières secondes ; la répétition bornée à la trace.
      const first = Math.max(0, from + rules.repSkipS);
      const last = Math.min(endS, to);
      for (let start = first; start + rules.windowS <= last; start += rules.windowS) countWindow(Math.max(first, start - rules.steadyBeforeS), start);
    }
  }
  if (bins.size === 0) return undefined;
  return {
    bins: [...bins.entries()]
      .sort(([x], [y]) => x - y)
      .map(([bpm, { costS, seconds }]) => [bpm, roundTo(costS / seconds, 2), Math.round(seconds)]),
  };
};

/**
 * Meilleurs efforts équivalent plat de la voie A : temps des 5 et 10 km, mètres des 6, 12 et 20 min, par les tops
 * sur le cumul équivalent plat ; `maxGapShare` : part de trous admise dans un effort, comme pour les autres meilleurs
 * efforts (`SportProfile.topMaxGapShare`). Un champ manque quand la session est trop courte pour lui. `withDistances` faux (fractionné à pied, Q79) : les durées seules.
 */
export const flatBests = (
  track: TrackPoint[],
  cum: CumulativeTrack,
  flatCum: number[],
  maxGapShare = 0,
  rules: Vo2Rules = VO2_RULES,
  withDistances = true
): Pick<SummaryBests, FlatDistanceField | FlatDurationField> => {
  const flat: CumulativeTrack = { cumDist: flatCum, cumTime: cum.cumTime };
  const best = (target: TopTarget): number | null => {
    const [top] = computeTopSegments(track, flat, target, (v) => v, { count: 1, decimals: 6, maxGapShare });
    return top?.speed ? top.speed : null;
  };
  const out: Pick<SummaryBests, FlatDistanceField | FlatDurationField> = {};
  for (const [field, value] of (withDistances ? Object.entries(rules.flatDistancesM) : []) as [FlatDistanceField, number][]) {
    const speed = best({ key: field, label: '', value, kind: 'distance' });
    if (speed !== null) out[field] = roundTo(value / speed, 1);
  }
  for (const [field, value] of Object.entries(rules.flatDurationsS) as [FlatDurationField, number][]) {
    const speed = best({ key: field, label: '', value, kind: 'time' });
    if (speed !== null) out[field] = roundTo(speed * value, 1);
  }
  return out;
};

/** VO2max d'une sortie d'après ses cases (voie B), avec le temps compté ; `null` sous `minSessionS`. */
export interface AerobicEstimate {
  vo2: number;
  countedS: number;
}

/**
 * Lecture de la voie B pour une sortie : chaque tranche à au moins `minReserveShare` de la réserve cardiaque (FC au
 * milieu de la tranche, jamais au-dessus de la FC max) donne VO2max = repos + (coût − repos) ÷ part de la réserve
 * (Swain) ; la moyenne pondérée par le temps. Le coût est celui de l'ACSM à la vitesse de la tranche, retrouvée du coût
 * de Daniels rangé dans la fiche ; une tranche à une allure de marche (`minRunSpeedMs`) ne compte pas. `null` sans
 * assez de temps compté, ou sans réserve (FC max ≤ repos).
 */
export const aerobicEstimate = (
  aerobic: SummaryAerobic,
  hrMax: number,
  hrRest: number,
  rules: Vo2Rules = VO2_RULES
): AerobicEstimate | null => {
  const reserve = hrMax - hrRest;
  if (!(reserve > 0)) return null;
  let counted = 0;
  let sum = 0;
  for (const [bpm, storedCost, seconds] of aerobic.bins) {
    const share = (bpm + rules.binBpm / 2 - hrRest) / reserve;
    if (share < rules.minReserveShare || share > 1 || !(seconds > 0)) continue;
    const speedMs = danielsSpeedMs(storedCost);
    if (speedMs < rules.minRunSpeedMs) continue;
    counted += seconds;
    sum += seconds * (rules.restVo2MlKgMin + (acsmRunCostMlKgMin(speedMs) - rules.restVo2MlKgMin) / share);
  }
  return counted >= rules.minSessionS ? { vo2: sum / counted, countedS: counted } : null;
};
