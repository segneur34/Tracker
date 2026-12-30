import { useMemo } from 'react';
import { FAMILY_SHADES } from '../../core/activities';
import { trackBounds } from '../../core/displayConfig';
import type { CompareFamily } from '../../core/parentPage';
import type { ComparePath } from '../../core/pathGrid';
import type { CompareSection } from '../../library/compareTable';
import { END_COLOR, START_COLOR } from '../../planning/routeColors';
import BaseTileLayer from '../BaseTileLayer';
import HighlightPath from '../HighlightPath';
import MapAutoResize from '../MapAutoResize';
import { HIGHLIGHT_SHOWN_COLOR } from '../highlightColors';
import MapContainer from '../map/MapContainer';
import Marker from '../map/Marker';
import { CircleMarker, Polyline } from '../map/paths';
import { divIconCache, haloStyle } from '../mapStyles';

/** Sections en rouge, comme la sortie seule ; en gris, ce que les autres n'ont pas fait. Couleurs de données, en dur. */
const SECTION_COLOR = FAMILY_SHADES.course[0];
const PIN_COLOR = '#1b1f24';
const HALO = haloStyle(5);
const WHOLE = { color: SECTION_COLOR, weight: 4.5, opacity: 1, interactive: false } as const;
const ALONE = { color: '#8a9099', weight: 3.5, opacity: 1, interactive: false } as const;
const SECTION = { color: SECTION_COLOR, weight: 5, opacity: 1, interactive: false } as const;
const endStyle = (fillColor: string) => ({ color: '#ffffff', weight: 2, fillColor, fillOpacity: 1, interactive: false }) as const;
const START = endStyle(START_COLOR);
const END = endStyle(END_COLOR);

/** Marge du cadrage, en pixels ; à gauche, la place des boutons de la carte. */
const BOUNDS_OPTIONS = { paddingTopLeft: [46, 24] as [number, number], paddingBottomRight: [18, 24] as [number, number] };

/** Côté de la zone touchée d'un numéro, et son rond, en pixels. */
const PIN = { touch: 44, round: 25 } as const;
const pinIcons = divIconCache();
const pinIcon = (n: number, lit: boolean) => pinIcons(`${n}|${lit}`, () => ({
  className: 'compare-pin',
  iconSize: [PIN.touch, PIN.touch],
  iconAnchor: [PIN.touch / 2, PIN.touch / 2],
  html: `<span style="width:${PIN.round}px;height:${PIN.round}px;background:${lit ? HIGHLIGHT_SHOWN_COLOR : PIN_COLOR}">${n}</span>`,
}));

/** Numéro d'une section, à toucher : il l'allume, ou l'éteint. Hors du clavier, qui passe par le tableau. */
function SectionPin({ position, rank, lit, onLit }: { position: [number, number]; rank: number; lit: boolean; onLit: (section: number) => void }) {
  const handlers = useMemo(() => ({ click: () => onLit(rank) }), [onLit, rank]);
  return <Marker position={position} icon={pinIcon(rank + 1, lit)} keyboard={false} zIndexOffset={lit ? 1000 : 0} eventHandlers={handlers} />;
}

/**
 * Carte d'une comparaison (élément 388) : le chemin de la sortie de départ, ses sections numérotées, celle allumée en
 * violet. Elle dessine la trace de la comparaison, sans relire de GPX. `sections` vide : la sortie seule.
 */
function CompareMap({ path, sections, lit, onLit, family }: {
  path: ComparePath;
  /** Stable (`useMemo`). */
  sections: readonly CompareSection[];
  lit: number | null;
  /** Stable (`useCallback`). */
  onLit: (section: number) => void;
  family: CompareFamily;
}) {
  const positions = useMemo(() => Array.from(path.lat, (lat, i): [number, number] => [lat, path.lon[i]]), [path]);
  const bounds = useMemo(() => trackBounds(positions.map(([lat, lon]) => ({ lat, lon }))) ?? undefined, [positions]);
  const pieces = useMemo(() => sections.map(({ fromM, toM }) => {
    const [from, to] = [fromM, toM].map((m) => Math.round(m / path.stepM));
    return { fromM, line: positions.slice(from, to + 1), middle: positions[Math.round((from + to) / 2)] };
  }), [sections, positions, path]);
  const lines = useMemo(() => pieces.map((p) => p.line), [pieces]);
  const shown = lit === null ? undefined : pieces[lit];
  return (
    <div className="compare-map">
      <MapContainer key={path.startMs} bounds={bounds} boundsOptions={BOUNDS_OPTIONS} className="compare-map__leaflet">
        <BaseTileLayer family={family} />
        <MapAutoResize />
        <Polyline positions={positions} pathOptions={HALO} />
        <Polyline positions={positions} pathOptions={pieces.length > 0 ? ALONE : WHOLE} />
        <Polyline positions={lines} pathOptions={SECTION} />
        <CircleMarker center={positions[0]} radius={5.5} pathOptions={START} />
        <CircleMarker center={positions[positions.length - 1]} radius={5.5} pathOptions={END} />
        {shown && <HighlightPath key={shown.fromM} positions={shown.line} color={HIGHLIGHT_SHOWN_COLOR} interactive={false} />}
        {pieces.map((p, rank) => <SectionPin key={p.fromM} position={p.middle} rank={rank} lit={rank === lit} onLit={onLit} />)}
      </MapContainer>
    </div>
  );
}

export default CompareMap;
