import { Fragment } from 'react';
import type L from 'leaflet';
import type { SportFamily } from '../../core/sportProfiles';
import type { ZoomPathSource } from '../../hooks/useZoomOnMap';
import type { gradeColorPaths } from '../../land/grade';
import type { Place } from '../../planning/geocoding';
import type { PlannedRoute, ProfileRow } from '../../planning/route';
import { ROUTE_COLOR } from '../../planning/routeColors';
import type { SurfaceCategory, SurfacePath } from '../../planning/surface';
import BaseTileLayer from '../BaseTileLayer';
import { HoveredTrackMarker } from '../HoverMarker';
import SurfaceHighlight from '../SurfaceHighlight';
import SurfaceLayer from '../SurfaceLayer';
import ZoomPathLayer from '../ZoomPathLayer';
import Marker from '../map/Marker';
import { CircleMarker, Polyline } from '../map/paths';
import { HALO_STYLE, HIT_STYLE, gradeStyle, latLngOf, latLngsOf, legStyle, waypointIcon } from './planMapParts';

export interface PlanMapLayersProps {
  /** La carte de la page, où l'on touche le tracé et déplace les points ; faux : la vue plein écran, qui ne fait que montrer. */
  editable: boolean;
  /** Carte verrouillée : un toucher ou un glissement n'y change pas l'itinéraire. */
  locked: boolean;
  family: SportFamily;
  satellite: boolean;
  route: PlannedRoute;
  looped: boolean;
  /** Point au bandeau ouvert ; `null` : aucun. */
  selected: number | null;
  /** Lieu proposé (recherche, « Ma position »). */
  candidate: Place | null;
  /** Tracé coloré par la pente ; `null` : bleu, ou aux couleurs du revêtement. */
  gradePaths: ReturnType<typeof gradeColorPaths> | null;
  /** Morceaux de chaque tronçon par revêtement (« Voir sur la carte ») ; `null` : éteint. */
  legSurfacePaths: (SurfacePath[] | null)[] | null;
  /** Revêtement choisi dans la barre, et tous les morceaux où le chercher. */
  selectedSurface: SurfaceCategory | null;
  shownSurfacePaths: SurfacePath[] | null;
  /** Tronçon du graphe montré (« Afficher », « +carte »). */
  zoomPath: ZoomPathSource | null;
  /** Lignes du profil, dont la position porte le repère du survol. */
  profile: ProfileRow[];
  /** Nom d'un point : lettre, ou numéro de balise. */
  label: (index: number) => string;
  /** Fond d'un repère, couleur ou dégradé. */
  markerFill: (index: number) => string;
  /** Gestionnaires des tronçons et des repères, gardés d'un rendu à l'autre par la page (un trait les rebranche dès qu'ils changent). */
  legHandlers: L.LeafletEventHandlerFnMap[];
  markerHandlers: L.LeafletEventHandlerFnMap[];
}

/**
 * Calques de la carte, un seul jeu pour la carte de la page et sa vue plein écran. `editable` : la carte de la
 * page, où l'on touche le tracé et déplace les points (sauf verrouillée) ; la vue plein écran ne fait que montrer
 * (on modifie le tracé carte fermée). L'ordre de montage donne celui des traits.
 */
export default function PlanMapLayers({
  editable, locked, family, satellite, route, looped, selected, candidate, gradePaths, legSurfacePaths, selectedSurface, shownSurfacePaths, zoomPath,
  profile, label, markerFill, legHandlers, markerHandlers,
}: PlanMapLayersProps) {
  return (
    <>
      {/* Fond de la famille de l'activité planifiée : celui de ses analyses, changé ici aussi. */}
      <BaseTileLayer family={family} />
      {satellite && route.legs.map((leg, i) => (
        <Polyline key={`halo-${i}`} positions={latLngsOf(leg.points)} pathOptions={HALO_STYLE} />
      ))}
      {/* Sous les tronçons : un tronçon en calcul ou en échec garde son pointillé par-dessus. */}
      {gradePaths?.map((path, idx) => (
        <Polyline key={`grade-${idx}`} positions={path.positions} pathOptions={gradeStyle(path.color)} />
      ))}
      {route.legs.map((leg, i) => {
        const positions = latLngsOf(leg.points);
        const surfacePaths = legSurfacePaths?.[i];
        return (
          <Fragment key={i}>
            {surfacePaths
              ? <SurfaceLayer paths={surfacePaths} />
              : gradePaths && leg.status === 'ready' ? null
                : <Polyline positions={positions} pathOptions={legStyle(leg.status)} />}
            {editable && !locked && <Polyline positions={positions} pathOptions={HIT_STYLE} eventHandlers={legHandlers[i]} />}
          </Fragment>
        );
      })}
      {selectedSurface && shownSurfacePaths && <SurfaceHighlight paths={shownSurfacePaths} category={selectedSurface} />}
      {/* Tronçon du graphe montré (« Afficher », « +carte »), en violet ; il suit le zoom de son graphe. */}
      {zoomPath && <ZoomPathLayer source={zoomPath} />}
      {/* Sur une boucle, l'arrivée est au départ : un seul repère, A, qui les déplace ensemble. */}
      {(looped ? route.waypoints.slice(0, -1) : route.waypoints).map((w, i) => (
        <Marker
          key={i}
          position={latLngOf(w)}
          draggable={editable && !locked}
          interactive={editable}
          icon={waypointIcon(label(i), markerFill(i), selected === i)}
          eventHandlers={editable ? markerHandlers[i] : undefined} />
      ))}
      {editable && candidate && (
        <CircleMarker center={[candidate.lat, candidate.lon]} radius={9}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: ROUTE_COLOR, fillOpacity: 0.6 }} />
      )}
      <HoveredTrackMarker points={profile} />
    </>
  );
}
