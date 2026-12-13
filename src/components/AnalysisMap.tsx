import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import MapContainer from './map/MapContainer';
import { initialMapView, type TrackBounds } from '../core/displayConfig';
import { useNarrowScreen, usePhoneLandscape } from '../hooks/useNarrowScreen';
import type { MapFocus } from '../hooks/useZoomOnMap';
import MapAutoResize from './MapAutoResize';
import MapExpandedOverlay, { MapCornerControl, MapFocusControl } from './MapExpandedOverlay';
import ResizablePanel from './ResizablePanel';

export interface AnalysisMapProps {
  /** Identifiant du bloc redimensionnable, clé de sa taille mémorisée : ne pas le renommer. */
  panelId: string;
  /** Ancre HTML du bloc, cible des boutons qui ramènent à la carte. */
  anchorId?: string;
  /** Identité de la trace chargée : une nouvelle trace remonte la carte. */
  sessionKey: string | null;
  /** Emprise de la trace, où la carte se cadre à l'ouverture ; `null` sans trace. */
  bounds: TrackBounds | null;
  /** Couches propres au module (fond, trace, repères), rendues dans la carte et dans sa vue agrandie. */
  layers: ReactNode;
  /**
   * Légende de la couleur de la trace, posée sur la carte : celle de la
   * vitesse (`SpeedGradientLegend`) ou de la pente (`GradeGradientLegend`) ;
   * `null` sans trace, ou quand la trace a d'autres couleurs (revêtement).
   */
  legend: ReactNode | null;
  /** Hauteur par défaut du bloc. */
  defaultHeight: number;
  /** Style propre au module ; la largeur, elle, est commune (`--analysis-map-width`, `analysisMobile.css`). */
  style?: CSSProperties;
  /**
   * Outil posé sur la carte, dans la carte et dans sa vue agrandie (réglage du
   * vent de la voile) : transparent aux gestes hors de ses pièces, marquées
   * `an-map-tool` pour qu'un toucher sur elles n'agrandisse pas la carte.
   */
  overlay?: ReactNode;
  /** Vue agrandie pilotée par le module (téléphone) ; sinon, la carte la tient seule. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /**
   * Cadrage demandé par le module (« +carte » d'un graphe zoomé,
   * `useZoomOnMap`) : chaque nouvelle demande cadre la carte et sa vue
   * agrandie, qui s'ouvre aussi dessus.
   */
  focus?: MapFocus | null;
  /** Graphes posés sous la carte agrandie (plein écran carte + graphes du téléphone) ; sinon, la carte seule. */
  companion?: ReactNode;
  /**
   * Barre du brouillon, posée dans la vue agrandie, sous le bandeau du réglage s'il y en a un (le
   * flux de la couche d'outils les empile) : la barre de la page, collante, passerait sous la
   * carte plein écran ou par-dessus la boussole. La page ne la rend alors plus elle-même.
   */
  saveBar?: ReactNode;
}

/**
 * Carte d'une page d'analyse, avec sa légende de couleur posée dessus, en bas
 * à droite, à gauche de la mention OSM. Sur ordinateur, en haut de la page,
 * centrée, plus étroite que la page et redimensionnable en hauteur ; sur
 * téléphone, pleine largeur en tête de page, et un toucher l'ouvre en plein
 * écran (`MapExpandedOverlay`), éventuellement avec des graphes dessous (`companion`). Tourner le
 * téléphone l'ouvre en plein écran, le remettre droit la referme ; fermée, la
 * carte du téléphone tourné tient le côté gauche. Commune à tous les modules
 * (`docs/MISE_EN_PAGE.md`).
 */
function AnalysisMap({
  panelId, anchorId, sessionKey, bounds, layers, legend, defaultHeight, style, overlay, expanded: expandedProp, onExpandedChange,
  focus = null, companion, saveBar,
}: AnalysisMapProps) {
  /** Carte agrandie en plein écran (toucher sur la carte compacte, écran étroit seulement). */
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const setExpanded = (next: boolean) => {
    if (expandedProp === undefined) setOwnExpanded(next);
    onExpandedChange?.(next);
  };
  // Téléphone tourné : la carte en plein écran, à l'ouverture comme à chaque rotation ; remis droit, elle se referme.
  const landscape = usePhoneLandscape();
  const narrow = useNarrowScreen();
  const wasLandscape = useRef<boolean | null>(null);
  useEffect(() => {
    if (wasLandscape.current !== landscape && (landscape || wasLandscape.current !== null)) setExpanded(landscape);
    wasLandscape.current = landscape;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la rotation compte, pas l'identité de setExpanded
  }, [landscape]);
  const legendControl = legend && <MapCornerControl>{legend}</MapCornerControl>;
  // Outils posés sur la carte : aux couleurs de la carte, qui reste claire en thème sombre (`tokens.css`).
  const tools = overlay && <div className="an-map-tools theme-light">{overlay}</div>;
  const expandedTools = (overlay || saveBar) && (
    <div className="an-map-tools theme-light">
      {overlay}
      {saveBar && <div className="an-map-tool an-map-tools__save">{saveBar}</div>}
    </div>
  );

  return (
    <>
      {/* En hauteur seulement : la largeur suit la page, et une largeur mémorisée sous l'ancienne disposition est ignorée. */}
      <ResizablePanel id={panelId} anchorId={anchorId} defaultHeight={defaultHeight} minHeight={240} direction="vertical"
        className="an-map-panel"
        style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', zIndex: 0, ...style }}>
        <div
          className="an-map-frame an-map-corner"
          onClick={(e) => {
            if ((e.target as Element).closest('.leaflet-control, .an-map-tool')) return;
            if (narrow) setExpanded(true);
          }}
          style={{ position: 'relative', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
          <MapContainer key={sessionKey ?? 'empty'} {...initialMapView(bounds)} className="ui-fill">
            <MapAutoResize />
            <MapFocusControl focus={focus} />
            {/* Vue agrandie ouverte : elle seule dessine les couches, la carte compacte garde son cadrage sous elle (27/10). */}
            {expanded ? null : layers}
            {legendControl}
          </MapContainer>
          {tools}
        </div>
      </ResizablePanel>

      {expanded && (
        <MapExpandedOverlay mapKey={`expanded-${sessionKey ?? 'empty'}`} bounds={bounds} focus={focus} layers={layers} legend={legend}
          tools={expandedTools} companion={companion} onClose={() => setExpanded(false)} />
      )}
    </>
  );
}

/** Ancre du bloc de la carte (`anchorId`), que « +carte » ramène à l'écran. */
export const ANALYSIS_MAP_ANCHOR = 'map-view';

export default AnalysisMap;
