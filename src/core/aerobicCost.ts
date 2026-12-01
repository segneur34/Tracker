/**
 * Coût aérobie de la course à pied, partagé par la dépense (`running/energy.ts`), la VO2max d'après une course
 * (`running/vdot.ts`) et la VO2max du résumé (`library/vo2Summary.ts`, lot 263) : un seul endroit, dans le noyau,
 * pour que le résumé, qui ne lit pas `running/` (règle 13), parle du même coût. Pur, unités SI.
 *
 * - Pente : courbe de Minetti et al. (2002), J Appl Physiol 93:1039-1046, mesurée sur tapis de −45 % à +45 %, en
 *   J/kg/m ; sa forme seule sert à ramener une vitesse en pente à la vitesse qui coûte autant sur le plat.
 * - Vitesse : coût en oxygène de Daniels et Gilbert (Oxygen Power, 1979), −4,60 + 0,182258·v + 0,000104·v² en
 *   ml/kg/min, v en m/min ; VO2 brute, repos compris.
 */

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
