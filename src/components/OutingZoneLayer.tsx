import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { zoneOutline, zoneWithHandle, type Zone, type ZoneKind } from '../library/outingZone';
import Marker from './map/Marker';
import Pane from './map/Pane';
import { useMap } from './map/mapContext';
import { Polygon } from './map/paths';
import { haloStyle } from './mapStyles';
import './OutingZoneLayer.css';

/**
 * Zone de la carte des sorties (lot 373) : le trait qui la pose, sa forme, et ses deux poignées. Le trait et le glisser
 * d'une poignée ne redessinent que cette forme : la page n'apprend la zone qu'au relâcher.
 */

/** Trait plus court : ignoré, on reste en mode tracé. */
const MIN_STROKE_PX = 14;
/** Côtés du rond dessiné. */
const CIRCLE_SIDES = 72;
/** Au-dessus des traces et de la trace choisie (`OutingsLayer`), sous les repères. */
const ZONE_PANE = 'zone';
const ZONE_PANE_STYLE = { zIndex: 420 };
const OUTLINE = { color: '#1b1f24', weight: 2.5, dashArray: '7 5', fillColor: '#1b1f24', fillOpacity: 0.1, interactive: false } as const;
/** Liseré blanc dessous : le pointillé reste lisible sur la photo satellite. */
const HALO = { ...haloStyle(1), fill: false } as const;
const HANDLE = L.divIcon({ className: 'outing-zone-handle', iconSize: [44, 44], iconAnchor: [22, 22] });
/** Classe de la carte en mode tracé. */
const DRAWING_CLASS = 'outing-zone-drawing';

/**
 * Le trait : un doigt (ou la souris) pose la zone. Le glissement de la carte est coupé, pas le zoom à deux doigts : un
 * second doigt abandonne le trait et la carte lui revient. Le glissement est rendu quand le composant part, quelle
 * qu'en soit la raison. Un trait ne commence qu'avec le premier doigt posé (`isPrimary`) : celui qui reste après un
 * pincement ne trace rien.
 */
function ZoneDrawing({ kind, onDraft, onDrawn }: { kind: ZoneKind; onDraft: (zone: Zone | null) => void; onDrawn: (zone: Zone) => void }) {
  const map = useMap();
  const latest = useRef({ kind, onDraft, onDrawn });
  useLayoutEffect(() => {
    latest.current = { kind, onDraft, onDrawn };
  });
  // Avant `map.remove()`, qui passe avec les effets ordinaires : la carte vit encore quand le glissement lui est rendu.
  useLayoutEffect(() => {
    const container = map.getContainer();
    let stroke: { pointerId: number; fromX: number; fromY: number; zone: Zone } | null = null;
    const world = (e: PointerEvent): L.Point => map.project(map.mouseEventToLatLng(e), 0);
    const abandon = (): void => {
      if (!stroke) return;
      stroke = null;
      latest.current.onDraft(null);
    };
    const onDown = (e: PointerEvent): void => {
      if (stroke || !e.isPrimary) {
        abandon();
        return;
      }
      if (e.button !== 0 || (e.target as Element).closest('.leaflet-control')) return;
      const { x, y } = world(e);
      stroke = { pointerId: e.pointerId, fromX: e.clientX, fromY: e.clientY, zone: { kind: latest.current.kind, x0: x, y0: y, x1: x, y1: y } };
      // Le trait continue hors de la carte, et sur ses boutons.
      container.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent): void => {
      if (stroke?.pointerId !== e.pointerId) return;
      const { x, y } = world(e);
      stroke.zone = { ...stroke.zone, x1: x, y1: y };
      latest.current.onDraft(stroke.zone);
    };
    const onUp = (e: PointerEvent): void => {
      if (stroke?.pointerId !== e.pointerId) return;
      const { fromX, fromY, zone } = stroke;
      abandon();
      if (Math.hypot(e.clientX - fromX, e.clientY - fromY) >= MIN_STROKE_PX) latest.current.onDrawn(zone);
    };
    /** Doigt qui hésite avant de tracer : l'appui long n'ouvre rien. */
    const noMenu = (e: Event): void => e.preventDefault();
    map.dragging.disable();
    map.boxZoom.disable();
    container.classList.add(DRAWING_CLASS);
    container.addEventListener('pointerdown', onDown);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onUp);
    container.addEventListener('pointercancel', abandon);
    container.addEventListener('contextmenu', noMenu);
    return () => {
      abandon();
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp);
      container.removeEventListener('pointercancel', abandon);
      container.removeEventListener('contextmenu', noMenu);
      container.classList.remove(DRAWING_CLASS);
      map.boxZoom.enable();
      map.dragging.enable();
    };
  }, [map]);
  return null;
}

/** Poignée d'un des deux points de la zone, à la taille du doigt : elle glisse, la carte non. */
function ZoneHandle({ position, onMove, onRelease }: { position: L.LatLng; onMove: (at: L.LatLng) => void; onRelease: () => void }) {
  const latest = useRef({ onMove, onRelease });
  useLayoutEffect(() => {
    latest.current = { onMove, onRelease };
  });
  const [handlers] = useState<L.LeafletEventHandlerFnMap>(() => ({
    drag: (e) => latest.current.onMove((e.target as L.Marker).getLatLng()),
    dragend: () => latest.current.onRelease(),
  }));
  return <Marker position={position} icon={HANDLE} draggable keyboard={false} zIndexOffset={1000} eventHandlers={handlers} />;
}

/**
 * `drawing` : mode tracé, de la forme `kind`. `zone` : celle qui est posée, avec ses poignées si `editable`.
 * `onZone` : une zone vient d'être tracée, ou changée par une poignée.
 */
function OutingZoneLayer({ drawing, kind, zone, editable, onZone }: {
  drawing: boolean;
  kind: ZoneKind;
  zone: Zone | null;
  editable: boolean;
  onZone: (zone: Zone) => void;
}) {
  const map = useMap();
  /** Zone sous le doigt : seule cette forme se redessine jusqu'au relâcher. */
  const [draft, setDraft] = useState<Zone | null>(null);
  const shown = draft ?? zone;
  const shape = useMemo(() => shown && {
    outline: zoneOutline(shown, CIRCLE_SIDES).map(({ x, y }) => map.unproject([x, y], 0)),
    ends: [map.unproject([shown.x0, shown.y0], 0), map.unproject([shown.x1, shown.y1], 0)],
  }, [map, shown]);
  /** Zone d'une poignée tirée : le relâcher peut arriver avant le rendu du dernier mouvement. */
  const pulled = useRef<Zone | null>(null);
  const drag = (handle: 0 | 1) => (at: L.LatLng): void => {
    const from = pulled.current ?? zone;
    if (!from) return;
    const { x, y } = map.project(at, 0);
    pulled.current = zoneWithHandle(from, handle, x, y);
    setDraft(pulled.current);
  };
  const release = (): void => {
    const next = pulled.current;
    pulled.current = null;
    setDraft(null);
    if (next) onZone(next);
  };
  return (
    <>
      {drawing && <ZoneDrawing kind={kind} onDraft={setDraft} onDrawn={onZone} />}
      {shape && (
        <Pane name={ZONE_PANE} style={ZONE_PANE_STYLE}>
          <Polygon positions={shape.outline} pathOptions={HALO} />
          <Polygon positions={shape.outline} pathOptions={OUTLINE} />
        </Pane>
      )}
      {shape && zone && editable && (
        <>
          <ZoneHandle position={shape.ends[0]} onMove={drag(0)} onRelease={release} />
          <ZoneHandle position={shape.ends[1]} onMove={drag(1)} onRelease={release} />
        </>
      )}
    </>
  );
}

export default OutingZoneLayer;
