import type { ReactNode } from 'react';
import type L from 'leaflet';
import type { MapFocus } from '../../hooks/useZoomOnMap';
import type { RoutePlanner } from '../../hooks/usePlannedRoute';
import type { Place } from '../../planning/geocoding';
import type { RouteMode, Waypoint } from '../../planning/route';
import MapAutoResize from '../MapAutoResize';
import { MapFocusControl } from '../MapExpandedOverlay';
import ResizablePanel from '../ResizablePanel';
import { IconPencil, IconPencilOff, IconTrash, IconUndo } from '../icons';
import MapContainer from '../map/MapContainer';
import { useMapEvents } from '../map/mapContext';
import Button from '../ui/Button';
import WayPicker from './WayPicker';
import { PLAN_MAP_ANCHOR, toWaypoint } from './planMapParts';

/** Vue de la carte, retenue pour la prochaine ouverture. */
export interface PlanMapView {
  lat: number;
  lon: number;
  zoom: number;
}

/** Toucher de la carte, prise en main (toucher, glisser, zoomer), et vue retenue pour la prochaine ouverture. */
function MapEvents({ onTap, onTakeOver, onView }: { onTap: (w: Waypoint) => void; onTakeOver: () => void; onView: (view: PlanMapView) => void }) {
  useMapEvents({
    click: (e) => {
      onTakeOver();
      onTap(toWaypoint(e.latlng));
    },
    dragstart: onTakeOver,
    zoomstart: onTakeOver,
    moveend: (e) => {
      const map = e.target as L.Map;
      const center = map.getCenter();
      onView({ lat: center.lat, lon: center.lng, zoom: map.getZoom() });
    },
  });
  return null;
}

/**
 * Carte de la planification, dans son bloc : les calques (`PlanMapLayers`), les outils posés dessus (corbeille, « Ma
 * position », « Précédent », crayon du verrou) et le bandeau du point touché ou du lieu proposé.
 */
export default function PlanMap({
  mapRef, initialView, onView, onTap, onTakeOver, focus, layers, planner, editMode, waysMode, markCourse, looped, loopOn, locked, onToggleLock,
  cannotErase, onErase, locating, onLocate, selected, onCloseSelected, pointLabel, candidate, onCloseCandidate,
}: {
  /** Reçoit la carte Leaflet une fois créée. */
  mapRef: (map: L.Map | null) => void;
  initialView: PlanMapView;
  onView: (view: PlanMapView) => void;
  onTap: (w: Waypoint) => void;
  onTakeOver: () => void;
  /** Cadrage demandé par « Afficher ». */
  focus: MapFocus | null;
  layers: ReactNode;
  planner: RoutePlanner;
  /** Mode des éditions : sur un parcours de balises, toujours la ligne droite. */
  editMode: RouteMode;
  /** Types de voie rendus à un tronçon dont on éteint la ligne droite, quand les éditions sont elles-mêmes en ligne droite. */
  waysMode: () => RouteMode;
  markCourse: boolean;
  looped: boolean;
  loopOn: boolean;
  /** Carte verrouillée : un toucher ou un glissement n'y change pas l'itinéraire. */
  locked: boolean;
  onToggleLock: () => void;
  cannotErase: boolean;
  onErase: () => void;
  locating: boolean;
  onLocate: () => void;
  /** Point au bandeau ouvert ; `null` : aucun. */
  selected: number | null;
  onCloseSelected: () => void;
  pointLabel: (index: number) => string;
  /** Lieu proposé (recherche, « Ma position »). */
  candidate: Place | null;
  onCloseCandidate: () => void;
}) {
  const { route } = planner;
  const selectedLeg = selected !== null && selected > 0 ? route.legs[selected - 1] : undefined;
  return (
    <ResizablePanel id="planning.carte" anchorId={PLAN_MAP_ANCHOR} direction="vertical" minHeight={240} className="plan-map ui-overflow-hidden">
      <MapContainer ref={mapRef} center={[initialView.lat, initialView.lon]} zoom={initialView.zoom} className="ui-fill">
        <MapAutoResize />
        <MapEvents onTap={onTap} onTakeOver={onTakeOver} onView={onView} />
        <MapFocusControl focus={focus} />
        {layers}
      </MapContainer>
      <div className="plan-map-tools theme-light">
        <div className="plan-map-tools__row">
          <Button size="s" variant="danger" onClick={onErase} disabled={cannotErase}
            aria-label="Effacer l'itinéraire" title="Effacer l'itinéraire : « Précédent » le rend">
            <IconTrash size={16} />
          </Button>
          <Button size="s" onClick={onLocate} disabled={locating}>
            {locating ? 'Recherche…' : 'Ma position'}
          </Button>
        </div>
        <Button size="s" onClick={planner.undo} disabled={!planner.canUndo} aria-label="Précédent : défaire la dernière modification">
          <IconUndo size={16} />
          Précédent
        </Button>
        <Button size="s" onClick={onToggleLock}
          aria-label={locked ? "Modifier l'itinéraire" : "Verrouiller l'itinéraire"}
          title={locked ? "Itinéraire verrouillé : toucher pour le modifier" : "Itinéraire modifiable : toucher pour le verrouiller, la carte ne posera plus de point"}>
          {/* L'icône dit l'état (crayon barré : verrouillé), pas le geste (n° 266, 29/11). */}
          {locked ? <IconPencilOff size={16} /> : <IconPencil size={16} />}
        </Button>
      </div>

      {selected !== null && route.waypoints[selected] && (
        <div className="plan-overlay theme-light">
          <strong>{markCourse ? 'Balise' : 'Point'} {pointLabel(selected)}</strong>
          {selectedLeg && !markCourse && (
            <div className="plan-overlay__field">
              <span>Pour y venir{selectedLeg.mode === 'imported' && ' (trace importée)'}</span>
              <WayPicker mode={selectedLeg.mode} label={`Façon de venir au point ${pointLabel(selected)}`} compact
                straightOff={editMode !== 'straight' ? editMode : waysMode()}
                onChange={(m) => planner.setLegMode(selected - 1, m)} />
            </div>
          )}
          {selected === 0 && route.waypoints.length >= 2 && !looped && !loopOn && (
            <>
              <Button size="s" variant="primary" onClick={() => { planner.closeLoop(editMode); onCloseSelected(); }}>Boucler ici</Button>
              {editMode !== 'straight' && (
                <Button size="s" onClick={() => { planner.closeLoop('straight'); onCloseSelected(); }}>En ligne droite</Button>
              )}
            </>
          )}
          <Button size="s" variant="danger" onClick={() => { planner.remove(selected, editMode); onCloseSelected(); }}>Retirer</Button>
          <button type="button" className="plan-overlay__close" aria-label="Fermer" onClick={onCloseSelected}>×</button>
          {selectedLeg?.status === 'error' && <p className="plan-overlay__error">{selectedLeg.error}</p>}
        </div>
      )}
      {candidate && (
        <div className="plan-overlay theme-light">
          <span className="plan-overlay__place"><strong>{candidate.label}</strong>{candidate.detail && ` · ${candidate.detail}`}</span>
          <Button size="s" variant="primary" onClick={() => { planner.add(candidate, editMode); onCloseCandidate(); }}>
            {markCourse ? 'Ajouter cette balise' : 'Ajouter ce point'}
          </Button>
          <button type="button" className="plan-overlay__close" aria-label="Fermer" onClick={onCloseCandidate}>×</button>
        </div>
      )}
    </ResizablePanel>
  );
}
