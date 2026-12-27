import { planeProjection, type PlanePoint } from '../core/geo';
import { pointSegmentDistanceM } from '../core/geoPlane';
import { simplifyPlane } from '../core/simplify';
import type { SportFamily } from '../core/sportProfiles';
import type { OutingTrack } from './outingTrack';

/**
 * Sorties semblables de la carte des sorties (lot 374) : presque le même trajet d'un bout à l'autre, dans un sens ou
 * dans l'autre, d'où que l'on parte sur la boucle. Chaque trace est comparée à l'autre par le couloir qui l'entoure :
 * la part de son trajet qui y tient, dans les deux comparaisons. Une boucle faite deux fois tient tout entière dans le
 * couloir de la boucle simple : c'est la longueur qui les sépare. Pur ; mètres.
 */

export interface OutingSimilarityOptions {
  /** Écart au plus entre deux passages au même endroit : deux trottoirs, le bruit de deux GPS et la trace réduite. */
  corridorM: number;
  /** Part au moins de chaque trajet dans le couloir de l'autre. */
  minShare: number;
  /** Rapport au moins de la plus petite longueur à la plus grande. */
  minLengthRatio: number;
  /** Trace encore simplifiée avant de la mesurer : le bruit d'un mauvais GPS allonge la même route d'un quart. */
  lengthToleranceM: number;
  /** Points du trajet cherchés dans le couloir de l'autre, à égale distance les uns des autres. */
  samples: number;
  /** Une trace plus courte n'est semblable à rien : le trajet y est du bruit. */
  minLengthM: number;
}

export const OUTING_SIMILARITY_DEFAULTS: OutingSimilarityOptions = {
  corridorM: 40, minShare: 0.8, minLengthRatio: 0.8, lengthToleranceM: 20, samples: 200, minLengthM: 100,
};

/** Une famille dont les trajets se comparent : pas la voile ni le surf, dont les bords couvrent tout le plan d'eau. */
export const hasSimilarOutings = (family: SportFamily): boolean => family !== 'voile' && family !== 'surf';

/** Trajet dans le plan local de la sortie de départ, avec son emprise et sa longueur. */
interface Route {
  points: PlanePoint[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  lengthM: number;
}

const routeOf = (points: PlanePoint[]): Route => {
  const route = { points, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, lengthM: 0 };
  points.forEach(({ x, y }, i) => {
    if (x < route.minX) route.minX = x;
    if (x > route.maxX) route.maxX = x;
    if (y < route.minY) route.minY = y;
    if (y > route.maxY) route.maxY = y;
    if (i > 0) route.lengthM += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
  });
  return route;
};

/** Le point `p` est-il dans l'emprise du trajet élargie de `marginM` ? */
const nearBox = ({ x, y }: PlanePoint, { minX, minY, maxX, maxY }: Route, marginM: number): boolean =>
  x >= minX - marginM && x <= maxX + marginM && y >= minY - marginM && y <= maxY + marginM;

/**
 * Rang d'un segment du trajet à `corridorM` au plus de `p`, -1 sans aucun ; cherché de part et d'autre du rang `from`,
 * où passait le point d'avant : le suivant est presque toujours à côté, dans un sens ou dans l'autre.
 */
const segmentNear = (p: PlanePoint, route: Route, from: number, corridorM: number): number => {
  if (!nearBox(p, route, corridorM)) return -1;
  const { points } = route;
  const last = points.length - 2;
  const near = (i: number): boolean => {
    if (i < 0 || i > last) return false;
    const [a, b] = [points[i], points[i + 1]];
    // Les deux bouts du même côté, hors du couloir : le segment entier y est, sans mesurer sa distance.
    if (Math.min(a.x, b.x) > p.x + corridorM || Math.max(a.x, b.x) < p.x - corridorM) return false;
    if (Math.min(a.y, b.y) > p.y + corridorM || Math.max(a.y, b.y) < p.y - corridorM) return false;
    return pointSegmentDistanceM(p, a, b) <= corridorM;
  };
  for (let k = 0; from - k >= 0 || from + k <= last; k++) {
    if (near(from + k)) return from + k;
    if (k > 0 && near(from - k)) return from - k;
  }
  return -1;
};

/** Une part au moins `minShare` du trajet `a` est-elle dans le couloir de `b` ? S'arrête dès que ce n'est plus possible. */
const staysAlong = (a: Route, b: Route, { corridorM, minShare, samples }: OutingSimilarityOptions): boolean => {
  const { points, lengthM } = a;
  let left = samples;
  let segment = 0;
  /** Longueur parcourue au début du segment en cours, et place du point d'essai à venir. */
  let beforeM = 0;
  let k = 0;
  for (let i = 1; i < points.length && k < samples; i++) {
    const [p, q] = [points[i - 1], points[i]];
    const segmentM = Math.hypot(q.x - p.x, q.y - p.y);
    // Au milieu de sa tranche : chaque point d'essai vaut la même part du trajet.
    for (; k < samples; k++) {
      const alongM = ((k + 0.5) / samples) * lengthM - beforeM;
      if (alongM > segmentM) break;
      const t = segmentM > 0 ? alongM / segmentM : 0;
      const found = segmentNear({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }, b, segment, corridorM);
      if (found >= 0) segment = found;
      else if (--left < minShare * samples) return false;
    }
    beforeM += segmentM;
  }
  return true;
};

/** Longueurs voisines ? */
const closeLengths = (oneM: number, otherM: number, minRatio: number): boolean => Math.min(oneM, otherM) >= minRatio * Math.max(oneM, otherM);

/**
 * Rend de quoi juger si une trace est semblable à celle de la sortie de départ. Une trace déjà jugée ne l'est pas deux
 * fois : la carte redemande toutes les sorties à chaque lot de traces lues.
 */
export const similarTo = (source: OutingTrack, options: OutingSimilarityOptions = OUTING_SIMILARITY_DEFAULTS): ((other: OutingTrack) => boolean) => {
  const { corridorM, minLengthRatio, lengthToleranceM, minLengthM } = options;
  if (source.length < 4) return () => false;
  const { to } = planeProjection(source[0], { lat: source[0], lon: source[1] });
  const fullRoute = (track: OutingTrack): Route =>
    routeOf(Array.from({ length: track.length / 2 }, (_, i) => to({ lat: track[2 * i], lon: track[2 * i + 1] })));
  const simplified = ({ points }: Route): Route => routeOf(simplifyPlane(points, lengthToleranceM));
  const from = simplified(fullRoute(source));
  if (from.lengthM < minLengthM) return () => false;

  const judge = (other: OutingTrack): boolean => {
    if (other.length < 4) return false;
    // Du moins cher au plus cher : l'emprise, la longueur (simplifier ne peut que la réduire), puis le trajet.
    const full = fullRoute(other);
    if (full.minX > from.maxX + corridorM || full.maxX < from.minX - corridorM || full.minY > from.maxY + corridorM || full.maxY < from.minY - corridorM) return false;
    if (full.lengthM < minLengthRatio * from.lengthM) return false;
    const route = simplified(full);
    return route.lengthM >= minLengthM && closeLengths(route.lengthM, from.lengthM, minLengthRatio)
      && staysAlong(from, route, options) && staysAlong(route, from, options);
  };
  const judged = new WeakMap<OutingTrack, boolean>();
  return (other) => {
    const known = judged.get(other) ?? judge(other);
    judged.set(other, known);
    return known;
  };
};
