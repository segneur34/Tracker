import { trackBounds, type TrackBounds } from '../core/displayConfig';
import type { RoutePoint, Waypoint } from './route';
import { recordToRoute, type RouteRecord } from './routeRecord';

/**
 * Ce qu'il faut d'un itinéraire rangé pour sa vignette dans les listes
 * (`RouteList`, lot 270) : le tracé de chaque tronçon, tel que sa carte le
 * dessine (un tronçon à recalculer en ligne droite, `recordToRoute`), et, pour
 * un parcours de balises (voile, surf), les balises, reliées en ligne droite
 * par leurs tronçons. L'emprise couvre tronçons et balises. Le tracé reste
 * entier ici : il est réduit au zoom de la vignette au dessin (`thinForPreview`).
 */
export interface RoutePreviewShape {
  bounds: TrackBounds;
  /** Tracé de chaque tronçon, deux points au moins. */
  lines: RoutePoint[][];
  /** Balises à marquer d'un rond (parcours de balises seulement), sans l'arrivée d'une boucle répétée. */
  marks: Waypoint[];
}

/** Même position, au millionième de degré près (une boucle finit sur son départ). */
const samePlace = (a: Waypoint, b: Waypoint): boolean =>
  Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;

/** Vignette d'un itinéraire ; `null` sans tronçon (moins de deux points posés). */
export const routePreviewShape = (record: RouteRecord, markCourse: boolean): RoutePreviewShape | null => {
  const route = recordToRoute(record);
  const lines = route.legs.map((leg) => leg.points).filter((points) => points.length >= 2);
  if (lines.length === 0) return null;
  const { waypoints } = route;
  const last = waypoints.length - 1;
  const marks = markCourse
    ? waypoints.filter((w, i) => !(i === last && last > 0 && samePlace(w, waypoints[0])))
    : [];
  const bounds = trackBounds([...lines.flat(), ...marks]);
  return bounds ? { bounds, lines, marks } : null;
};
