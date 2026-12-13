import type { ReactNode } from 'react';
import type { LocatedMark } from '../core/sessionMarks';
import type { SportFamily } from '../core/sportProfiles';
import { MapBaseSessionContext } from '../hooks/useMapBase';
import type { ZoomPathSource } from '../hooks/useZoomOnMap';
import BaseTileLayer from './BaseTileLayer';
import { HoveredTrackMarker } from './HoverMarker';
import { SessionMarksLayer } from './SessionMarks';
import HighlightPath from './HighlightPath';
import { HIGHLIGHT_SHOWN_COLOR } from './highlightColors';
import ZoomPathLayer from './ZoomPathLayer';

/**
 * Couches de la carte communes aux analyses (voile, course, vélo, fractionné,
 * surf), dans leur ordre de pose, qui fait le dessus et le dessous : le fond
 * de carte, puis celles du sport (`children` : trace colorée, surbrillances
 * propres), la zone cardiaque montrée, le tronçon du graphe zoomé, les
 * fanions des repères et le point survolé des graphes, au-dessus de tout.
 */
function AnalysisBaseLayers({ family, file, track, zonePaths, zonePathsKey, zoomPath, marks, shownMark, children }: {
  family: SportFamily;
  /** Fichier de la session dans la mémoire (`null` : GPX hors de la mémoire) : son fond de carte est celui de sa fiche. */
  file: string | null;
  /** Points de la trace : le point survolé des graphes s'y lit. */
  track: ReadonlyArray<{ lat: number; lon: number }>;
  /** Passages de la zone cardiaque montrée (onglet « cardio »), vides sinon. */
  zonePaths: [number, number][][];
  /** Zone montrée : change la clé de ses tracés. */
  zonePathsKey: number | null;
  /** Partie vue du graphe montré (`useZoomOnMap`), `null` sinon. */
  zoomPath: ZoomPathSource | null;
  marks: ReadonlyArray<Pick<LocatedMark, 'mark' | 'n'>>;
  shownMark: number | null;
  children?: ReactNode;
}) {
  return (
    <MapBaseSessionContext.Provider value={file}>
      <BaseTileLayer family={family} />
      {children}
      {zonePaths.map((path, idx) => (
        <HighlightPath key={`cardio-${zonePathsKey}-${idx}`} positions={path} color={HIGHLIGHT_SHOWN_COLOR} />
      ))}
      {zoomPath && <ZoomPathLayer source={zoomPath} />}
      <SessionMarksLayer located={marks} shownMs={shownMark} />
      <HoveredTrackMarker points={track} />
    </MapBaseSessionContext.Provider>
  );
}

export default AnalysisBaseLayers;
