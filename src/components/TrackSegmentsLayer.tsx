import { memo, useEffect } from 'react';
import L from 'leaflet';
import { useMap } from './map/mapContext';
import type { SportFamily } from '../core/sportProfiles';
import { useMapBase } from '../hooks/useMapBase';
import { ColoredTrackPath } from './coloredTrackPath';
import { haloStyle } from './mapStyles';

/** Un trait de la trace : deux points consécutifs, ou une suite de points de même couleur (pente), et leur couleur. */
export interface TrackSegment {
  positions: ReadonlyArray<[number, number]>;
  color: string;
}

/**
 * Volet de la trace colorée, sous celui des autres tracés (`overlayPane`,
 * 400) : surbrillances, marqueurs et manœuvres restent au-dessus d'elle.
 */
const TRACE_PANE = 'trace';
/** Volet d'une seconde trace, sous la première : leur ordre ne dépend pas de celle qui se redessine la dernière. */
const UNDER_PANE = 'trace-dessous';
const PANE_Z_INDEX = { [TRACE_PANE]: '390', [UNDER_PANE]: '388' };

/**
 * Trace colorée d'une carte, sur un canevas à elle, en une seule couche
 * (`ColoredTrackPath`) : une trace de 3 h à 5 Hz compte 54 000 traits, trop
 * pour autant d'éléments SVG, de composants React ou de couches Leaflet. Les
 * traits ne captent ni clic ni survol. Seul un nouveau tableau `segments`
 * (autre trace, autres bornes de couleur) les redessine : l'appelant le
 * mémorise, et un rendu de la page (survol d'un graphe, surbrillance) ne
 * touche pas à la trace. Le reste de la carte reste en SVG (`components/map/`).
 *
 * Sur le fond satellite de `family` (`useMapBase`), un liseré blanc sous les
 * traits (`haloStyle`), d'un seul tracé : la trace reste lisible sur la mer,
 * la forêt ou les toits. Sans famille, le plan,
 * sans liseré.
 */
function TrackSegmentsLayer({ segments, weight, family, under = false }: {
  segments: ReadonlyArray<TrackSegment>;
  weight: number;
  family?: SportFamily;
  /** Seconde trace, dessinée sous la première (la montre sous le téléphone). */
  under?: boolean;
}) {
  const map = useMap();
  const halo = useMapBase(family ?? null)[0] === 'satellite';
  useEffect(() => {
    const pane = under ? UNDER_PANE : TRACE_PANE;
    if (!map.getPane(pane)) map.createPane(pane).style.zIndex = PANE_Z_INDEX[pane];
    const renderer = L.canvas({ pane });
    const track = new ColoredTrackPath(segments, { weight, halo: halo ? haloStyle(weight) : null, renderer });
    // Rien à dessiner : ni couche ni canevas.
    if (track.isEmpty()) return undefined;
    track.addTo(map);
    return () => {
      track.remove();
      renderer.remove();
    };
  }, [map, segments, weight, halo, under]);
  return null;
}

export default memo(TrackSegmentsLayer);
