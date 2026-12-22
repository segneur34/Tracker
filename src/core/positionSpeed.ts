import { haversineDistance } from './geo';
import { firstIndexAtOrAfter } from './search';

/**
 * Vitesse tirée des positions, à pied (lots 327 et 329, 22/12). La vitesse
 * que le téléphone écrit à pied n'est pas une mesure instantanée : c'est une
 * moyenne de ses 10 à 12 dernières secondes, en retard de 5 s et trop basse ;
 * celle de la montre est trop haute. Leurs positions, elles, sont d'accord.
 *
 * La vitesse retenue d'un point est la corde centrée de `chordS` secondes
 * entre les positions de sa trace, interpolées dans le temps, sans celles qui
 * ont sauté (`detourSpikes`) et sans franchir pause ni trou ; après un pas plus
 * long que `chordS`, la corde de ce pas. Deux gardes se servent encore de la
 * vitesse écrite :
 * - saut de position : un déplacement sur `jumpSpanS` que la vitesse écrite
 *   juste avant et dans les secondes qui suivent (elle est en retard) ne
 *   confirme pas ; tout point dont la corde y touche garde la vitesse écrite ;
 * - arrêt : vitesse 0 si la position reste sur place `stopHalfS` secondes de
 *   chaque côté, ou si la vitesse écrite est à 0 et que la position ne fait
 *   que dériver.
 *
 * Tout se lit autour du point, sans somme glissante : la valeur d'un point ne
 * dépend que des points à moins de `positionSpeedReachS` après lui. C'est ce
 * qui rend le calcul repris du direct (`resumeKinematics`) égal au calcul
 * entier au bit près.
 */
export interface PositionSpeedOptions {
  /** Durée de la corde centrée sur le point, en secondes. */
  chordS: number;
  /** Durée sur laquelle se juge un saut de position, en secondes. */
  jumpSpanS: number;
  /** Un saut : plus de `jumpRatio` fois la plus haute vitesse écrite autour, sans dimension… */
  jumpRatio: number;
  /** … et `jumpMarginMs` de plus, en m/s. */
  jumpMarginMs: number;
  /** Vitesses écrites qui peuvent confirmer un déplacement : de `jumpBeforeS` secondes avant lui… */
  jumpBeforeS: number;
  /** … à `jumpAfterS` après, le retard de la vitesse écrite. */
  jumpAfterS: number;
  /** Durée de chaque côté du point où se juge un arrêt, en secondes (au moins un pas, règle 10). */
  stopHalfS: number;
  /** Plancher d'arrêt, en m/s : sur place, c'est rester à moins de `stillMs × stopHalfS` mètres du point. */
  stillMs: number;
  /** Vitesse de reprise d'un arrêt, en m/s : dessous, une vitesse écrite à 0 est un arrêt. */
  resumeMs: number;
}

/** Jusqu'à combien de secondes après un point sa vitesse peut dépendre de la trace (majorant). */
export const positionSpeedReachS = (options: PositionSpeedOptions, maxGapS: number): number =>
  Math.max(options.jumpAfterS, options.stopHalfS + maxGapS) + options.chordS + options.jumpSpanS;

/** La trace où se lisent les positions. */
export interface PositionTrack {
  points: ReadonlyArray<{ lat: number; lon: number; segmentStart?: boolean }>;
  timesMs: readonly number[];
  /** Vitesse écrite par l'appareil, en m/s, faux départ et aberrations ôtés ; dérivée là où il n'a rien écrit. */
  writtenMs: readonly number[];
  /** Points dont la position a sauté puis est revenue (`detourSpikes`), croissants ; jamais deux de suite. */
  spikes: readonly number[];
  /** Pas plus long que cette durée : trou de la trace, en secondes. */
  maxGapS: number;
}

/**
 * Vitesse retenue de chaque point, en m/s, à partir de `from` : les valeurs
 * d'avant sont celles de `prefix`, tronqué puis prolongé sur place (calcul
 * précédent, `resumeKinematics`) ; `from` à 0 et `prefix` nul : toute la trace.
 */
export const positionSpeedsFrom = (track: PositionTrack, options: PositionSpeedOptions, from: number, prefix: number[] | null): number[] => {
  const { points, timesMs, writtenMs, spikes, maxGapS } = track;
  const n = points.length;
  const chordHalfMs = options.chordS * 500;
  const jumpHalfMs = options.jumpSpanS * 500;
  const stopHalfMs = options.stopHalfS * 1000;
  const stillM = options.stillMs * options.stopHalfS;

  /** Les points `i` et `i + step` se suivent : ni pause, ni trou, ni date qui recule entre eux. */
  const joined = (i: number, step: -1 | 1): boolean => {
    const arrival = step === 1 ? i + 1 : i;
    if (arrival < 1 || arrival >= n || points[arrival].segmentStart) return false;
    const dtMs = timesMs[arrival] - timesMs[arrival - 1];
    return dtMs >= 0 && dtMs <= maxGapS * 1000;
  };
  const isSpike = (i: number): boolean => spikes[firstIndexAtOrAfter(spikes, i)] === i;
  const netM = (a: number, b: number): number => haversineDistance(points[a].lat, points[a].lon, points[b].lat, points[b].lon);
  /** Dernier point suivi depuis `i` dans le sens `step`, au premier distant d'au moins `ms`. */
  const reach = (i: number, step: -1 | 1, ms: number): number => {
    let j = i;
    while (joined(j, step) && Math.abs(timesMs[j] - timesMs[i]) < ms) j += step;
    return j;
  };

  // Bout de corde trouvé par `findEnd` : position et date, posées là plutôt que dans un objet par point.
  let endLat = 0;
  let endLon = 0;
  let endMs = 0;
  /** Position de la trace `halfMs` avant ou après le point `i`, ou au bout de ce qui le suit. */
  const findEnd = (i: number, step: -1 | 1, halfMs: number): void => {
    // Dernier point sûr en deçà du bout ; d'un point qui a sauté, on part de son voisin de l'autre côté.
    let inner = !isSpike(i) ? i : joined(i, step === 1 ? -1 : 1) ? i - step : -1;
    const targetMs = timesMs[i] + step * halfMs;
    for (let j = i; joined(j, step);) {
      j += step;
      if (isSpike(j)) continue;
      if (Math.abs(timesMs[j] - timesMs[i]) >= halfMs) {
        if (inner < 0) {
          inner = j;
          break;
        }
        const f = (targetMs - timesMs[inner]) / (timesMs[j] - timesMs[inner]);
        endLat = points[inner].lat + f * (points[j].lat - points[inner].lat);
        endLon = points[inner].lon + f * (points[j].lon - points[inner].lon);
        endMs = targetMs;
        return;
      }
      inner = j;
    }
    const last = inner >= 0 ? inner : i;
    endLat = points[last].lat;
    endLon = points[last].lon;
    endMs = timesMs[last];
  };
  /** Vitesse de la corde centrée de deux fois `halfMs`, en m/s ; `NaN` si le point est seul entre deux coupures. */
  const chordSpeed = (i: number, halfMs: number): number => {
    findEnd(i, -1, halfMs);
    const startLat = endLat;
    const startLon = endLon;
    const startMs = endMs;
    findEnd(i, 1, halfMs);
    return endMs > startMs ? haversineDistance(startLat, startLon, endLat, endLon) / ((endMs - startMs) / 1000) : NaN;
  };
  /** Vitesse des positions au point, jugée sur la corde de deux fois `halfMs`, ou sur celle du pas s'il est plus long que `chordS`. */
  const speedAt = (i: number, halfMs: number): number => {
    const stepMs = joined(i, -1) ? timesMs[i] - timesMs[i - 1] : 0;
    return stepMs > 2 * chordHalfMs ? netM(i - 1, i) / (stepMs / 1000) : chordSpeed(i, halfMs);
  };

  /** Le déplacement au point est plus rapide que ce que la vitesse écrite autour de lui permet. */
  const isJump = (i: number): boolean => {
    const confirmMs = (speedAt(i, jumpHalfMs) - options.jumpMarginMs) / options.jumpRatio;
    // Presque toujours, la vitesse écrite au point confirme déjà.
    if (!(confirmMs > writtenMs[i])) return false;
    for (let j = i; joined(j, -1) && timesMs[i] - timesMs[j - 1] <= options.jumpBeforeS * 1000;) if (writtenMs[--j] >= confirmMs) return false;
    for (let j = i; joined(j, 1) && timesMs[j + 1] - timesMs[i] <= options.jumpAfterS * 1000;) if (writtenMs[++j] >= confirmMs) return false;
    return true;
  };

  /** Arrêt : sur place des deux côtés (d'un seul au bord d'une coupure), ou vitesse écrite à 0 et position qui dérive à peine. */
  const isStop = (i: number): boolean => {
    const a = reach(i, -1, stopHalfMs);
    const b = reach(i, 1, stopHalfMs);
    if (timesMs[i] - timesMs[a] >= stopHalfMs || timesMs[b] - timesMs[i] >= stopHalfMs) {
      let j = a;
      while (j <= b && netM(i, j) <= stillM) j++;
      if (j > b) return true;
    }
    return writtenMs[i] === 0 && timesMs[b] > timesMs[a] && netM(a, b) / ((timesMs[b] - timesMs[a]) / 1000) < options.resumeMs;
  };

  const retained = prefix ?? [];
  retained.length = from;
  for (let i = from; i < n; i++) {
    const speed = speedAt(i, chordHalfMs);
    retained.push(Number.isNaN(speed) ? writtenMs[i] : speed);
  }
  // Un saut juste avant `from` touche encore les cordes qui le suivent.
  const touchMs = chordHalfMs + jumpHalfMs;
  let first = from;
  while (first < n && joined(first, -1) && timesMs[from] - timesMs[first - 1] <= touchMs) first--;
  for (let i = first; i < n; i++) {
    if (!isJump(i)) continue;
    for (let j = i; ; j--) {
      if (j >= from) retained[j] = writtenMs[j];
      if (!joined(j, -1) || timesMs[i] - timesMs[j - 1] > touchMs) break;
    }
    for (let j = i; joined(j, 1) && timesMs[j + 1] - timesMs[i] <= touchMs;) {
      j++;
      if (j >= from) retained[j] = writtenMs[j];
    }
  }
  for (let i = from; i < n; i++) if (retained[i] > 0 && isStop(i)) retained[i] = 0;
  return retained;
};
