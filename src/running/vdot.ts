/**
 * VO2max estimée d'après une course (lot 146) : le VDOT de Daniels et Gilbert (Oxygen Power, 1979), celui des
 * tables de Jack Daniels. Deux régressions, sur le temps de course t en minutes et la vitesse v en m/min :
 * - part de la VO2max tenue sur la durée : 0,8 + 0,1894393·e^(−0,012778·t) + 0,2989558·e^(−0,1932605·t) ;
 * - coût en oxygène de la vitesse : −4,60 + 0,182258·v + 0,000104·v², en ml/kg/min ;
 * VDOT = coût ÷ part tenue. Une estimation : elle suppose une course menée à fond sur un parcours plat.
 * Le coût est un paramètre : la VO2max de l'application (`library/statsLevel.ts`) garde la part tenue de Daniels et
 * prend le coût de l'ACSM, pour parler l'échelle du test guidé et des tables (lot 342) ; ce n'est plus un VDOT.
 */

import { DANIELS_GILBERT, danielsCostMlKgMin } from '../core/aerobicCost';

/** Coefficients de Daniels et Gilbert : dans le noyau depuis le lot 263, avec le coût de la vitesse. */
export { DANIELS_GILBERT };

/**
 * VDOT d'une course de `distanceM` mètres en `timeS` secondes, en ml/kg/min ; `null` pour une course vide.
 * `costMlKgMin` : le coût en oxygène d'une vitesse en m/s, celui de Daniels par défaut (le VDOT des tables).
 */
export const vdotFromRace = (
  distanceM: number,
  timeS: number,
  costMlKgMin: (speedMs: number) => number = danielsCostMlKgMin
): number | null => {
  if (!Number.isFinite(distanceM) || !Number.isFinite(timeS) || distanceM <= 0 || timeS <= 0) return null;
  const t = timeS / 60;
  const { sustained: s } = DANIELS_GILBERT;
  const fraction = s.base + s.a * Math.exp(-s.ka * t) + s.b * Math.exp(-s.kb * t);
  const vo2 = costMlKgMin(distanceM / timeS);
  return vo2 > 0 ? vo2 / fraction : null;
};
