import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import MapContainer from './map/MapContainer';
import { useMap } from './map/mapContext';
import { MAP_FIT_OPTIONS, initialMapView, type TrackBounds } from '../core/displayConfig';
import type { MapFocus } from '../hooks/useZoomOnMap';
import { pushBackLayer } from '../platform/backButton';
import MapAutoResize from './MapAutoResize';
import { MapOverlayContext } from './mapOverlayContext';
import './MapExpandedOverlay.css';

/** Cadre la carte qui la contient sur chaque nouvelle demande, et sur celle en cours à son montage. Ne dessine rien. */
export function MapFocusControl({ focus }: { focus: MapFocus | null }) {
  const map = useMap();
  useEffect(() => {
    if (focus) map.fitBounds(focus.bounds, MAP_FIT_OPTIONS);
  }, [map, focus]);
  return null;
}

/**
 * Contrôle Leaflet du coin bas droit qui porte `children`. Leaflet place un
 * contrôle du bas avant ceux qui y sont déjà : posé après la mention OSM, il
 * se range à sa gauche, le coin étant mis en ligne par `analysisMobile.css`
 * (`.an-map-corner`).
 */
export function MapCornerControl({ children }: { children: ReactNode }) {
  const map = useMap();
  const [container] = useState(() => L.DomUtil.create('div', 'an-map-legend'));
  useEffect(() => {
    const control = new L.Control({ position: 'bottomright' });
    control.onAdd = () => container;
    control.addTo(map);
    return () => {
      control.remove();
    };
  }, [map, container]);
  return createPortal(children, container);
}

/**
 * Carte en plein écran, posée par-dessus la page (téléphone) : fond, × de
 * fermeture, carte agrandie avec ses couches et sa légende, outils posés
 * dessus, et, s'il y en a, les graphes d'un panneau dessous (« +carte »,
 * `companion`, qui y montrent « Afficher » par `MapOverlayContext`). Le
 * retour d'Android la referme (`pushBackLayer`), comme un toucher sur le
 * fond ou le ×. Sortie d'`AnalysisMap`, commune aux analyses et à la
 * planification (`docs/MISE_EN_PAGE.md`).
 */
export default function MapExpandedOverlay({ mapKey, bounds, focus, layers, legend, tools, companion, onClose }: {
  /** Clé de la carte agrandie : une nouvelle trace la remonte. */
  mapKey: string;
  /** Emprise de la trace, où la carte se cadre à l'ouverture faute de cadrage demandé ; `null` sans trace. */
  bounds: TrackBounds | null;
  /** Cadrage demandé (« +carte » d'un graphe zoomé), qui prime à l'ouverture et cadre à chaque nouvelle demande. */
  focus: MapFocus | null;
  /** Couches de la carte. */
  layers: ReactNode;
  /** Légende posée en bas à droite, à gauche de la mention OSM ; `null` sans légende. */
  legend: ReactNode | null;
  /** Outils posés sur la carte (couche `an-map-tools`, donnée par l'appelant). */
  tools?: ReactNode;
  /** Graphes posés sous la carte ; sinon, la carte seule. */
  companion?: ReactNode;
  onClose: () => void;
}) {
  // Retour d'Android : il referme la vue agrandie, on retrouve la page telle qu'avant (onglet, défilement, zoom).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => pushBackLayer(() => onCloseRef.current()), []);

  return (
    <div className={companion ? 'an-map-overlay an-map-overlay--charts' : 'an-map-overlay'} onClick={onClose}>
      <button type="button" className="an-map-overlay__close theme-light" onClick={onClose} aria-label="Fermer la carte">×</button>
      <div className="an-map-overlay__map an-map-corner" onClick={(e) => e.stopPropagation()} style={{ position: 'relative' }}>
        <MapContainer key={mapKey} {...initialMapView(focus?.bounds ?? bounds)} className="ui-fill">
          <MapAutoResize />
          <MapFocusControl focus={focus} />
          {layers}
          {legend && <MapCornerControl>{legend}</MapCornerControl>}
        </MapContainer>
        {tools}
      </div>
      {companion && (
        <div className="an-map-overlay__charts" onClick={(e) => e.stopPropagation()}>
          <MapOverlayContext.Provider value>{companion}</MapOverlayContext.Provider>
        </div>
      )}
    </div>
  );
}
