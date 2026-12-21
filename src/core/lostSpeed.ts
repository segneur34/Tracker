import { haversineDistance } from './geo';
import { firstIndexAtOrAfter } from './search';

/**
 * Vitesse perdue par le téléphone (20/12) : sur l'eau, le corps cache le
 * signal GPS (téléphone sur la poitrine) ; Android continue de donner des
 * positions, mais écrit une vitesse de 0 pile, qui passait pour un arrêt. À
 * l'arrêt vrai, le GPS donne de petites valeurs, et surtout les positions ne
 * vont nulle part.
 *
 * Principe : en cas de perte de signal, on n'invente rien. Un 0 pile n'est
 * repris des positions que si elles avancent nettement des deux côtés du
 * point, à la plus basse des deux vitesses : un saut de position isolé ne
 * touche qu'un côté. Une suite de points repris dure au moins `minRunS` (les
 * vraies immobilités, dont la position tremble, restent à 0) et au plus
 * `maxRunS` : au-delà, tout le passage reste à 0. Un silence plus long que
 * `maxGapS` et une pause bornent les côtés ; rien n'y est compté.
 *
 * Une suite encore ouverte à la fin de la trace, ou à une pause, n'est pas
 * reprise : sa durée n'est pas connue. C'est ce qui rend le calcul repris du
 * direct (`resumeKinematics`) égal au calcul entier, et sa distance sans
 * recul : une suite n'y compte qu'une fois close, et pour de bon.
 */
export interface LostSpeedOptions {
  /** Durée de chaque côté du point où se lit l'avance des positions, en secondes (au moins un pas, règle 10). */
  sideS: number;
  /** Durée minimale d'une suite de points repris, en secondes. */
  minRunS: number;
  /** Durée maximale d'une suite de points repris, en secondes ; au-delà, elle reste entière à 0. */
  maxRunS: number;
  /** Avance minimale de chaque côté (déplacement net sur la durée), en m/s : le plancher d'arrêt du support. */
  minSpeedMs: number;
}

/** Où en est la recherche : premier point pas encore jugé, et début de la suite ouverte juste avant lui (-1 : aucune). */
export interface LostSpeedCursor {
  next: number;
  runStart: number;
}

/** Un point dont la vitesse est reprise des positions, en m/s. */
export interface RecoveredSpeed {
  index: number;
  speedMs: number;
}

/** Ce que la recherche lit d'un point. */
type LostSpeedPoint = { lat: number; lon: number; speedMs?: number; segmentStart?: boolean };

/**
 * Bout d'un côté du point `i` : le premier point distant d'au moins `sideMs`
 * dans le sens `step`. -1 si un silence ou le début du segment l'en empêche ;
 * `null` si le segment, ou ce qu'on en connaît (`end`), s'arrête avant : on ne
 * sait pas encore.
 */
const sideEnd = (
  points: ReadonlyArray<LostSpeedPoint>, timesMs: readonly number[], i: number, step: -1 | 1, end: number, sideMs: number, maxGapMs: number
): number | null => {
  for (let j = i + step; ; j += step) {
    if (j < 0) return -1;
    if (j >= end) return null;
    // Point d'arrivée du pas qu'on vient de franchir.
    const arrival = step === 1 ? j : j + 1;
    if (points[arrival].segmentStart) return step === 1 ? null : -1;
    if (timesMs[arrival] - timesMs[arrival - 1] > maxGapMs) return -1;
    if (Math.abs(timesMs[j] - timesMs[i]) >= sideMs) return j;
  }
};

/**
 * Points dont la vitesse perdue se reprend des positions, de `from.next` à
 * `end` exclu, la trace étant lue comme si elle s'arrêtait à `end`.
 * `timesMs` : dates croissantes, en ms ; `spikes` : points dont la position a
 * sauté (`detourSpikes`, croissants), dont les deux côtés sont faux et qui ne
 * se reprennent pas ; `maxDetourRatio` : la même règle à l'échelle des côtés,
 * un point parti puis revenu n'avance pas (un saut vu à cadence lâche, ou qui
 * dure plusieurs points) ; `maxGapS` : trou de la trace, en secondes.
 *
 * `cursor` : d'où reprendre la recherche sur une trace prolongée. `settled` :
 * tout point d'avant lui a sa vitesse définitive. Une suite ouverte déjà plus
 * longue que `maxRunS` est jugée (elle reste à 0), ce qui borne le recul. La
 * durée d'une suite compte le pas qui mène à son premier point : la même à 1 Hz,
 * à 5 Hz et à un point toutes les 5 s, et celle sur laquelle la distance s'ajoute.
 */
export const recoverLostSpeeds = (
  points: ReadonlyArray<LostSpeedPoint>,
  timesMs: readonly number[],
  options: LostSpeedOptions,
  { from, end, maxGapS, maxDetourRatio, spikes }: {
    from: LostSpeedCursor; end: number; maxGapS: number; maxDetourRatio: number; spikes: readonly number[];
  }
): { recovered: RecoveredSpeed[]; cursor: LostSpeedCursor; settled: number } => {
  const recovered: RecoveredSpeed[] = [];
  const netM = (a: number, b: number): number => haversineDistance(points[a].lat, points[a].lon, points[b].lat, points[b].lon);

  /**
   * Vitesse reprise du point ; 0 : sa position ne dit rien, il garde son 0 sans couper la suite (sinon un saut au
   * milieu d'un passage trop long en ferait deux acceptés) ; `NaN` : hors d'une suite ; `null` : pas encore décidable.
   */
  const speedAt = (i: number): number | null => {
    if (points[i].speedMs !== 0) return NaN;
    if (spikes[firstIndexAtOrAfter(spikes, i)] === i) return 0;
    const before = sideEnd(points, timesMs, i, -1, end, options.sideS * 1000, maxGapS * 1000);
    if (before === null || before < 0) return NaN;
    const beforeM = netM(before, i);
    const beforeMs = beforeM / ((timesMs[i] - timesMs[before]) / 1000);
    if (beforeMs < options.minSpeedMs) return NaN;
    const after = sideEnd(points, timesMs, i, 1, end, options.sideS * 1000, maxGapS * 1000);
    if (after === null) return null;
    if (after < 0) return NaN;
    const afterM = netM(i, after);
    const afterMs = afterM / ((timesMs[after] - timesMs[i]) / 1000);
    if (afterMs < options.minSpeedMs) return NaN;
    return beforeM + afterM > maxDetourRatio * netM(before, after) ? 0 : Math.min(beforeMs, afterMs);
  };
  /** Durée des pas qui mènent aux points `start` à `last`, en secondes. */
  const runS = (start: number, last: number): number => (timesMs[last] - timesMs[start - 1]) / 1000;
  /** Suite close, de `start` à `last` : ses points repris, ou aucun si elle est trop longue ou qu'elle en reprend trop peu. */
  const closed = (start: number, last: number): RecoveredSpeed[] => {
    if (runS(start, last) > options.maxRunS) return [];
    const kept: RecoveredSpeed[] = [];
    let keptMs = 0;
    for (let k = start; k <= last; k++) {
      const speedMs = speedAt(k)!;
      if (speedMs === 0) continue;
      kept.push({ index: k, speedMs });
      keptMs += timesMs[k] - timesMs[k - 1];
    }
    return keptMs >= options.minRunS * 1000 ? kept : [];
  };

  let { next: i, runStart } = from;
  while (i < end) {
    if (points[i].segmentStart) runStart = -1;
    const speed = speedAt(i);
    if (speed === null) {
      // Trop près de la fin du segment : rien n'est décidé jusqu'à elle, la suite ouverte non plus.
      let segmentEnd = i + 1;
      while (segmentEnd < end && !points[segmentEnd].segmentStart) segmentEnd++;
      if (segmentEnd >= end) break;
      i = segmentEnd;
      continue;
    }
    if (Number.isNaN(speed)) {
      if (runStart >= 0) recovered.push(...closed(runStart, i - 1));
      runStart = -1;
    } else if (speed > 0 && runStart < 0) runStart = i;
    i++;
  }
  const open = runStart >= 0 && runS(runStart, i - 1) <= options.maxRunS;
  return { recovered, cursor: { next: i, runStart }, settled: open ? runStart : i };
};
