import L from 'leaflet';
import { END_COLOR, ROUTE_COLOR, START_COLOR } from '../../planning/routeColors';
import type { RoutePoint, Waypoint } from '../../planning/route';
import { divIconCache, haloStyle } from '../mapStyles';

/**
 * Styles, repères et positions de la carte de planification (données de carte, donc en dur), sans composant. Tout est
 * constant ou gardé au niveau du fichier : un trait de `components/map/` réapplique son style et ses positions dès que
 * leur objet change (règle 11).
 */

/** Ancre du bloc de la carte, que « Afficher » ramène à l'écran (`useZoomOnMap`). */
export const PLAN_MAP_ANCHOR = 'plan-carte';

/** Tronçon en échec, sur la carte (donnée de carte, donc en dur). */
const ERROR_COLOR = '#c62828';
/** Couleur de repli si celle de l'activité n'est pas un code couleur. */
export const FALLBACK_COLOR = '#6a1b9a';
/**
 * Tracé et points intermédiaires toujours en bleu, celui de la voile, quelle
 * que soit l'activité : une activité verte ou rouge se confondrait avec le
 * départ ou l'arrivée.
 */
/** Épaisseur du tracé prêt et des morceaux colorés par la pente. */
const ROUTE_WEIGHT = 5;
/** Liseré blanc sous le tracé, sur le fond satellite, le même que celui des analyses. */
export const HALO_STYLE = haloStyle(ROUTE_WEIGHT);
/**
 * Styles du tracé, constants : Leaflet ne refait `setStyle` que si l'objet
 * change. Un tronçon prêt garde `dashArray` explicite : Leaflet garderait
 * sinon le pointillé du tronçon en attente.
 */
const READY_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: ROUTE_WEIGHT, opacity: 0.9, dashArray: undefined, interactive: false };
const PENDING_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: 4, opacity: 0.55, dashArray: '6 8', interactive: false };
const ERROR_STYLE: L.PathOptions = { color: ERROR_COLOR, weight: 4, opacity: 0.9, dashArray: '6 8', interactive: false };
/** Trait invisible et large : le toucher qui insère un point n'a pas à viser un trait de 5 px. */
export const HIT_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: 24, opacity: 0, bubblingMouseEvents: false };
export const legStyle = (status: 'pending' | 'ready' | 'error'): L.PathOptions =>
  status === 'ready' ? READY_STYLE : status === 'error' ? ERROR_STYLE : PENDING_STYLE;

/** Style d'un morceau du tracé coloré par la pente, un par couleur. */
const gradeStyles = new Map<string, L.PathOptions>();
export const gradeStyle = (color: string): L.PathOptions => {
  let style = gradeStyles.get(color);
  if (!style) {
    style = { color, weight: ROUTE_WEIGHT, opacity: 0.9, interactive: false };
    gradeStyles.set(color, style);
  }
  return style;
};

/**
 * Positions Leaflet d'un tracé ou d'un point, gardées tant que la géométrie
 * ne change pas : un rendu de la page (survol du profil, saisie, onglet) ne
 * redonne pas à la carte des tableaux neufs, qu'elle reprojetterait.
 */
const pathPositions = new WeakMap<ReadonlyArray<RoutePoint>, [number, number][]>();
export const latLngsOf = (points: ReadonlyArray<RoutePoint>): [number, number][] => {
  let positions = pathPositions.get(points);
  if (!positions) {
    positions = points.map((p): [number, number] => [p.lat, p.lon]);
    pathPositions.set(points, positions);
  }
  return positions;
};
const pointPositions = new WeakMap<Waypoint, [number, number]>();
export const latLngOf = (w: Waypoint): [number, number] => {
  let position = pointPositions.get(w);
  if (!position) {
    position = [w.lat, w.lon];
    pointPositions.set(w, position);
  }
  return position;
};
/** Sur une boucle, un seul repère au départ, qui est aussi l'arrivée : moitié vert, moitié rouge. */
export const LOOP_FILL = `linear-gradient(90deg, ${START_COLOR} 50%, ${END_COLOR} 50%)`;

export const safeColor = (color: string): string => (/^#[0-9a-f]{3,8}$/i.test(color) ? color : FALLBACK_COLOR);

/**
 * Repères des points, lettrés, gardés d'un rendu à l'autre : Leaflet ne les
 * redessine que s'ils changent. `fill` : fond CSS, couleur ou dégradé.
 */
const waypointIcons = divIconCache();
export const waypointIcon = (label: string, fill: string, selected: boolean): L.DivIcon => waypointIcons(`${label}|${fill}|${selected}`, () => ({
  className: 'plan-marker',
  html: `<span class="plan-marker__dot${selected ? ' plan-marker__dot--selected' : ''}" style="background:${fill}">${label}</span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
}));

export const toWaypoint = (latlng: L.LatLng): Waypoint => ({ lat: latlng.lat, lon: latlng.lng });
