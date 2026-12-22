import type { CumulativeTrack } from './types';

/**
 * Coût aérobie de la course à pied, partagé par la dépense (`running/energy.ts`), la VO2max d'après une course
 * (`running/vdot.ts`), la VO2max du résumé (`library/vo2Summary.ts`, lot 263) et le test guidé de VO2max
 * (`running/fitnessTestResults.ts`, 263b) : un seul endroit, dans le noyau, pour que le résumé, qui ne lit pas
 * `running/` (règle 13), parle du même coût. Pur, unités SI.
 *
 * - Pente : courbe de Minetti et al. (2002), J Appl Physiol 93:1039-1046, mesurée sur tapis de −45 % à +45 %, en
 *   J/kg/m ; sa forme seule sert à ramener une vitesse en pente à la vitesse qui coûte autant sur le plat.
 * - Vitesse : coût en oxygène de Daniels et Gilbert (Oxygen Power, 1979), −4,60 + 0,182258·v + 0,000104·v² en
 *   ml/kg/min, v en m/min ; VO2 brute, repos compris.
 */

/** 1 MET, en ml d'O2 par kg et par minute : le repos de référence de la dépense (`running/energy.ts`) et de la VO2 (`library/vo2Summary.ts`). */
export const MET_ML_KG_MIN = 3.5;

/** Pente, en fraction, au-delà de laquelle la courbe de Minetti est bornée (son domaine mesuré). */
export const MINETTI_MAX_GRADE = 0.45;

/** Coût sur le plat du polynôme de Minetti, en J/kg/m. */
export const MINETTI_FLAT_JKGM = 3.6;

/** Courbe de Minetti (2002), en J/kg/m, bornée à ±`maxGrade`. */
export const minettiCost = (grade: number, maxGrade = MINETTI_MAX_GRADE): number => {
  const i = Math.max(-maxGrade, Math.min(maxGrade, grade));
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + MINETTI_FLAT_JKGM;
};

/**
 * Facteur « équivalent plat » d'une pente : le coût par mètre à cette pente sur celui du plat (×1,66 à +10 %,
 * ×0,5 vers −20 %). `NaN` (altitude manquante) compte comme plat.
 */
export const flatEquivalentFactor = (grade: number, maxGrade = MINETTI_MAX_GRADE): number =>
  Number.isFinite(grade) ? minettiCost(grade, maxGrade) / MINETTI_FLAT_JKGM : 1;

/** Coefficients de Daniels et Gilbert. */
export const DANIELS_GILBERT = {
  sustained: { base: 0.8, a: 0.1894393, ka: 0.012778, b: 0.2989558, kb: 0.1932605 },
  cost: { c0: -4.6, c1: 0.182258, c2: 0.000104 },
} as const;

const SECONDS_PER_MINUTE = 60;

/** Coût en oxygène de la course sur le plat à `speedMs` (m/s), en ml/kg/min (Daniels et Gilbert). */
export const danielsCostMlKgMin = (speedMs: number): number => {
  const v = speedMs * SECONDS_PER_MINUTE;
  const { cost: c } = DANIELS_GILBERT;
  return c.c0 + c.c1 * v + c.c2 * v * v;
};

/** Pente d'un pas : la moyenne de celles de ses deux points, celle qui existe, sinon `NaN` (compté au plat). */
export const stepGrade = (grades: readonly number[], i: number): number => {
  const a = grades[i - 1];
  const b = grades[i];
  const okA = Number.isFinite(a);
  const okB = Number.isFinite(b);
  return okA && okB ? (a + b) / 2 : okB ? b : okA ? a : Number.NaN;
};

/**
 * Cumul de la distance « équivalent plat », en mètres : chaque pas compté au coût de sa pente sur celui du plat
 * (Minetti). Sans pente (`grades` vide ou `NaN`), la distance retenue telle quelle.
 */
export const flatEquivalentCum = (cum: Pick<CumulativeTrack, 'cumDist'>, grades: readonly number[], maxGrade = MINETTI_MAX_GRADE): number[] => {
  const { cumDist } = cum;
  const out = cumDist.length > 0 ? [0] : [];
  for (let i = 1; i < cumDist.length; i++) out.push(out[i - 1] + (cumDist[i] - cumDist[i - 1]) * flatEquivalentFactor(stepGrade(grades, i), maxGrade));
  return out;
};

/**
 * VO2max tirée de la distance d'un effort minuté mené à fond (test guidé, 263b) : Léger, VO2 = `perKmh` × VMA en
 * km/h, la vitesse moyenne de l'effort (demi-Cooper, 6 min) ; Cooper, VO2 = (distance − `offsetM`) ÷ `perM`
 * (12 min).
 */
export type Vo2Formula = { kind: 'leger'; perKmh: number } | { kind: 'cooper'; offsetM: number; perM: number };

/** VO2max d'un effort de `effortS` secondes couvrant `distanceM` mètres, en ml/kg/min ; `null` sans distance ni durée. */
export const vo2FromEffort = (distanceM: number, effortS: number, formula: Vo2Formula): number | null => {
  if (!(distanceM > 0) || !(effortS > 0)) return null;
  if (formula.kind === 'leger') return formula.perKmh * ((distanceM / effortS) * 3.6);
  const vo2 = (distanceM - formula.offsetM) / formula.perM;
  return vo2 > 0 ? vo2 : null;
};
