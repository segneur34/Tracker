import { linearSmoothByTime } from './speedFilter';
import type { ElevationOrigin, ElevationProfile } from './sportProfiles';
import type { TrackPoint } from './types';

/**
 * Dénivelé à partir de l'altitude enregistrée.
 *
 * L'altitude GPS est très bruitée, et l'altitude barométrique dérive. Une
 * somme naïve des écarts positifs entre points consécutifs peut doubler le
 * dénivelé réel. Deux protections, dans cet ordre :
 *
 * 1. un lissage passe-bas sur une fenêtre temporelle, par ajustement linéaire
 *    local, qui gomme le bruit haute fréquence sans raboter les pentes en
 *    bord de trace ;
 * 2. un accumulateur à seuil : une montée ou une descente n'est comptée que
 *    lorsqu'un renversement de pente d'au moins `minGainM` la confirme. Les
 *    oscillations plus petites que le seuil ne comptent jamais, mais une
 *    montée lente et continue est comptée en entier, du creux au sommet.
 */

export interface ElevationStats {
  /** Dénivelé positif cumulé, en mètres. */
  gainM: number;
  /** Dénivelé négatif cumulé, en mètres. */
  lossM: number;
  /** Extrêmes de la courbe d'altitude (`gradeEleM`). */
  minEleM: number;
  maxEleM: number;
  /** Altitude lissée de la pente et de la courbe (`gradeSmoothingS`), point par point, `NaN` là où elle manque. */
  gradeEleM: number[];
  /** Altitude lissée selon sa source (`gainSmoothingS`), dont se tirent tous les mètres de montée et de descente ; `NaN` là où elle manque. */
  gainEleM: number[];
  /** Part des points portant une altitude. */
  coverage: number;
}

export const EMPTY_ELEVATION: ElevationStats = {
  gainM: 0,
  lossM: 0,
  minEleM: 0,
  maxEleM: 0,
  gradeEleM: [],
  gainEleM: [],
  coverage: 0,
};

/** Altitude lissée sur une fenêtre temporelle, en ignorant les points sans altitude. */
export const smoothElevation = (track: TrackPoint[], smoothingSeconds: number): number[] => {
  const indices: number[] = [];
  const values: number[] = [];
  const times: number[] = [];

  track.forEach((p, i) => {
    if (p.ele !== undefined && isFinite(p.ele)) {
      indices.push(i);
      values.push(p.ele);
      times.push(p.timeMs);
    }
  });

  const out = new Array<number>(track.length).fill(NaN);
  if (values.length === 0) return out;

  const filtered = linearSmoothByTime(values, times, smoothingSeconds);
  indices.forEach((trackIndex, k) => {
    out[trackIndex] = filtered[k];
  });
  return out;
};

/**
 * Altitude lissée sur une fenêtre de `windowM` mètres le long d'un tracé sans
 * temps (un itinéraire), par le même ajustement linéaire local que
 * `smoothElevation` : une rampe ressort intacte. `cumDistM` : distance cumulée
 * de chaque point ; `NaN` là où l'altitude manque, ignorée par le lissage.
 */
export const smoothElevationAlong = (altitudes: ReadonlyArray<number>, cumDistM: ReadonlyArray<number>, windowM: number): number[] => {
  const indices: number[] = [];
  const values: number[] = [];
  const abscissa: number[] = [];
  altitudes.forEach((a, i) => {
    if (isFinite(a)) {
      indices.push(i);
      values.push(a);
      abscissa.push(cumDistM[i]);
    }
  });
  const out = new Array<number>(altitudes.length).fill(NaN);
  // `linearSmoothByTime` ne lit que les écarts d'abscisse : des mètres lus comme des millisecondes, la fenêtre en milliers.
  const filtered = linearSmoothByTime(values, abscissa, windowM / 1000);
  indices.forEach((i, k) => {
    out[i] = filtered[k];
  });
  return out;
};

/**
 * Montées et descentes confirmées, dans l'ordre : la seule écriture de
 * l'hystérésis du dénivelé.
 *
 * On suit l'extremum courant dans le sens de la pente. Quand l'altitude s'en
 * écarte de plus de `minGainM` dans l'autre sens, le tronçon est confirmé et
 * rendu, de l'ancre (`from`, rang dans `altitudes`) au sommet ou au creux
 * (`to`). La dernière pente en cours est rendue à la fin, quelle que soit son
 * amplitude. Les altitudes non finies sont ignorées.
 */
export const forEachClimb = (
  altitudes: ArrayLike<number>,
  minGainM: number,
  visit: (direction: 'up' | 'down', heightM: number, from: number, to: number) => void
) => {
  let anchorAt = 0;
  while (anchorAt < altitudes.length && !isFinite(altitudes[anchorAt])) anchorAt++;
  let anchor = altitudes[anchorAt];
  let extremeAt = anchorAt;
  let extreme = anchor;
  let direction: 'up' | 'down' | null = null;

  for (let i = anchorAt + 1; i < altitudes.length; i++) {
    const a = altitudes[i];
    if (!isFinite(a)) continue;

    if (direction === null) {
      if (a - anchor >= minGainM) direction = 'up';
      else if (anchor - a >= minGainM) direction = 'down';
      else continue;
    } else if (direction === 'up' ? a > extreme : a < extreme) {
      // La pente continue : l'extremum avance, plus bas.
    } else if (direction === 'up' && extreme - a >= minGainM) {
      visit('up', extreme - anchor, anchorAt, extremeAt);
      anchor = extreme;
      anchorAt = extremeAt;
      direction = 'down';
    } else if (direction === 'down' && a - extreme >= minGainM) {
      visit('down', anchor - extreme, anchorAt, extremeAt);
      anchor = extreme;
      anchorAt = extremeAt;
      direction = 'up';
    } else {
      continue;
    }
    extreme = a;
    extremeAt = i;
  }

  if (direction === 'up') visit('up', extreme - anchor, anchorAt, extremeAt);
  if (direction === 'down') visit('down', anchor - extreme, anchorAt, extremeAt);
};

/** Cumul du dénivelé par détection de renversements confirmés (`forEachClimb`). */
export const accumulateElevation = (altitudes: readonly number[], minGainM: number): { gainM: number; lossM: number } => {
  let gainM = 0;
  let lossM = 0;
  forEachClimb(altitudes, minGainM, (direction, heightM) => {
    if (direction === 'up') gainM += heightM;
    else lossM += heightM;
  });
  return { gainM, lossM };
};

/**
 * Dénivelés positif et négatif cumulés à chaque point, du même état que
 * `accumulateElevation` : le dernier point porte ses totaux, et l'écart entre
 * deux points est ce que la trace a pris entre eux. Dans une montée, le cumul
 * suit la plus haute altitude atteinte (un creux trop petit pour compter ne le
 * fait pas reculer) ; de même en descente.
 */
export const cumulativeElevation = (altitudes: readonly number[], minGainM: number): { cumGainM: number[]; cumLossM: number[] } => {
  // Ce que chaque point ajoute, puis la somme courante.
  const cumGainM = new Array<number>(altitudes.length).fill(0);
  const cumLossM = new Array<number>(altitudes.length).fill(0);
  forEachClimb(altitudes, minGainM, (direction, _heightM, from, to) => {
    const [cum, sign] = direction === 'up' ? [cumGainM, 1] : [cumLossM, -1];
    let reached = altitudes[from];
    for (let i = from + 1; i <= to; i++) {
      const added = (altitudes[i] - reached) * sign;
      if (!(added > 0)) continue;
      cum[i] = added;
      reached = altitudes[i];
    }
  });
  for (let i = 1; i < altitudes.length; i++) {
    cumGainM[i] += cumGainM[i - 1];
    cumLossM[i] += cumLossM[i - 1];
  }
  return { cumGainM, cumLossM };
};

/**
 * Dénivelé d'une trace, et ses deux altitudes lissées : celle de la pente et
 * celle des mètres montés. `origin` : la source de l'altitude, qui choisit le
 * lissage de la seconde.
 */
export const computeElevationStats = (
  track: TrackPoint[],
  profile: ElevationProfile,
  origin: ElevationOrigin
): ElevationStats => {
  if (track.length === 0) return EMPTY_ELEVATION;

  const withEle = track.filter((p) => p.ele !== undefined && isFinite(p.ele)).length;
  if (withEle < 2) return { ...EMPTY_ELEVATION, coverage: withEle / track.length };

  const gradeEleM = smoothElevation(track, profile.gradeSmoothingS);
  const gainEleM = smoothElevation(track, profile.gainSmoothingS[origin]);
  const { gainM, lossM } = accumulateElevation(gainEleM, profile.minGainM);

  // Boucle plutôt que Math.min(...tableau) : une longue trace dépasserait la
  // limite d'arguments d'un appel de fonction.
  let minEleM = Infinity;
  let maxEleM = -Infinity;
  for (const a of gradeEleM) {
    if (!isFinite(a)) continue;
    if (a < minEleM) minEleM = a;
    if (a > maxEleM) maxEleM = a;
  }

  return {
    gainM,
    lossM,
    minEleM,
    maxEleM,
    gradeEleM,
    gainEleM,
    coverage: withEle / track.length,
  };
};
