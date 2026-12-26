import { memo, useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import type { OutingTrack } from '../library/outingTrack';
import Pane from './map/Pane';
import { useMap } from './map/mapContext';
import { Polyline } from './map/paths';
import { haloStyle } from './mapStyles';
import { OutingsPath, type OutingLine } from './outingsPath';

/** Volet de toutes les traces, sous celui des autres tracés (`overlayPane`, 400), et volet de la trace touchée, au-dessus. */
const OUTINGS_PANE = 'sorties';
const CHOSEN_PANE = 'sortie-choisie';
const PANE_Z_INDEX = { [OUTINGS_PANE]: 390, [CHOSEN_PANE]: 410 };

/** Trait d'une sortie parmi les autres : fin et transparent. Sur la photo satellite, un peu plus dense. */
const LINE_OPACITY = { plan: 0.35, satellite: 0.6 } as const;
/** Opacité du volet quand une trace est choisie : les autres s'estompent sans être redessinées. */
const FADED_OPACITY = '0.35';
const CHOSEN_WEIGHT = 5;
const CHOSEN_HALO = haloStyle(CHOSEN_WEIGHT);

/** Trace d'une sortie choisie, au-dessus des autres, sous un liseré blanc. */
function ChosenOuting({ track, color }: { track: OutingTrack; color: string }) {
  const positions = useMemo(
    () => Array.from({ length: track.length / 2 }, (_, i): [number, number] => [track[2 * i], track[2 * i + 1]]),
    [track]
  );
  const style = useMemo(() => ({ color, weight: CHOSEN_WEIGHT, opacity: 1, interactive: false }), [color]);
  return (
    <Pane name={CHOSEN_PANE} style={{ zIndex: PANE_Z_INDEX[CHOSEN_PANE] }}>
      <Polyline positions={positions} pathOptions={CHOSEN_HALO} />
      <Polyline positions={positions} pathOptions={style} />
    </Pane>
  );
}

/**
 * Traces de la carte des sorties (lot 345) : toutes en une couche sur un
 * canevas à elle (`OutingsPath`), et celle que l'on a touchée, en relief.
 * Seuls un autre tableau `lines`, un autre fond ou une autre épaisseur les
 * redessinent ; `hidden` (la vue des endroits) les cache.
 */
function OutingsLayer({ lines, weight, satellite, hidden, chosen }: {
  lines: readonly OutingLine[];
  weight: number;
  satellite: boolean;
  hidden: boolean;
  chosen: { file: string; track: OutingTrack; color: string } | null;
}) {
  const map = useMap();
  const layer = useRef<OutingsPath | null>(null);
  useEffect(() => {
    if (!map.getPane(OUTINGS_PANE)) map.createPane(OUTINGS_PANE).style.zIndex = String(PANE_Z_INDEX[OUTINGS_PANE]);
    const renderer = L.canvas({ pane: OUTINGS_PANE });
    const added = new OutingsPath(renderer).addTo(map);
    layer.current = added;
    return () => {
      layer.current = null;
      added.remove();
      renderer.remove();
    };
  }, [map]);
  const opacity = LINE_OPACITY[satellite ? 'satellite' : 'plan'];
  useEffect(() => layer.current?.show(hidden ? [] : lines, weight, opacity), [map, lines, weight, opacity, hidden]);
  const faded = chosen !== null;
  useEffect(() => {
    const pane = map.getPane(OUTINGS_PANE);
    if (pane) pane.style.opacity = faded ? FADED_OPACITY : '';
  }, [map, faded]);
  return chosen && !hidden ? <ChosenOuting key={chosen.file} track={chosen.track} color={chosen.color} /> : null;
}

export default memo(OutingsLayer);
