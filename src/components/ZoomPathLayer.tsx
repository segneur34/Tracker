import { useMemo } from 'react';
import { axisRangePath, zoomPathRange } from '../core/chartZoom';
import { useZoomState } from '../hooks/useChartZoom';
import type { ZoomPathSource } from '../hooks/useZoomOnMap';
import HighlightPath from './HighlightPath';
import { HIGHLIGHT_SHOWN_COLOR } from './highlightColors';

/**
 * Tronçon du graphe montré, en violet : il suit le zoom de ce graphe (§2,
 * « le violet suit le zoom ») en ne redessinant que lui, pas la page ni
 * ses autres couches (lot 127). Commun aux analyses (`AnalysisBaseLayers`)
 * et à la planification.
 */
export default function ZoomPathLayer({ source }: { source: ZoomPathSource }) {
  const { view, full } = useZoomState(source.zoom);
  const range = zoomPathRange(view, full, source.whole);
  const { points, axis } = source;
  const path = useMemo(() => (range ? axisRangePath(points, axis, range) : []), [range, points, axis]);
  return path.length > 1 ? <HighlightPath positions={path} color={HIGHLIGHT_SHOWN_COLOR} /> : null;
}
