import { useMemo } from 'react';
import type { SportFamily } from '../../core/sportProfiles';
import { watchPositionAt, type WatchComparison, type WatchGap } from '../../core/watchCompare';
import { gapPoints } from '../../core/watchView';
import { useHoveredIndex } from '../../hooks/useChartHover';
import { HIGHLIGHT_SHOWN_COLOR, PHONE_TRACE_COLOR, WATCH_TRACE_COLOR } from '../highlightColors';
import Pane from '../map/Pane';
import { CircleMarker, Polyline } from '../map/paths';
import TrackSegmentsLayer, { type TrackSegment } from '../TrackSegmentsLayer';

/** Écart choisi : un ruban violet pâle SOUS les deux traces, qui restent lisibles dessus (volets des traces : 388 et 390). */
const GAP_PANE = { name: 'montre-ecart', style: { zIndex: 385 } };
const GAP_PATH = { color: HIGHLIGHT_SHOWN_COLOR, weight: 20, opacity: 0.35, lineCap: 'round', lineJoin: 'round', interactive: false } as const;
/** Point de la montre au survol d'un graphe, à côté du repère du téléphone (`HoverMarker`). */
const WATCH_DOT = { color: '#ffffff', weight: 2.5, fillColor: WATCH_TRACE_COLOR, fillOpacity: 1 } as const;

/** Montre plus large, dessous : là où les deux traces se suivent, l'orange dépasse de part et d'autre du bleu. */
const WATCH_WEIGHT = 6;
const PHONE_WEIGHT = 3;

const plainTrace = (points: ReadonlyArray<{ lat: number; lon: number }>, color: string): TrackSegment[] =>
  [{ positions: points.map((p): [number, number] => [p.lat, p.lon]), color }];

/** Où était la montre au point survolé ; rien si elle n'enregistrait pas. Seul à se redessiner sous la souris. */
function WatchHoverDot({ comparison: { alignment, watchTrack } }: { comparison: WatchComparison }) {
  const index = useHoveredIndex();
  const center = index === null ? null : watchPositionAt(alignment, watchTrack, index);
  return center && <CircleMarker center={center} radius={7} pathOptions={WATCH_DOT} />;
}

/**
 * Les deux traces, « Montre » allumé, à la place de la trace colorée : le téléphone en bleu uni, la montre en orange (seule
 * exception à la coloration par la vitesse, §8 de `DECISIONS.md`), l'écart choisi en violet, et la montre au point survolé.
 */
export default function WatchTraceLayers({ track, comparison, gap, family }: {
  /** Trace du téléphone. */
  track: ReadonlyArray<{ lat: number; lon: number }>;
  comparison: WatchComparison;
  gap: WatchGap | null;
  family: SportFamily;
}) {
  const { watchTrack } = comparison;
  const phone = useMemo(() => plainTrace(track, PHONE_TRACE_COLOR), [track]);
  const watch = useMemo(() => plainTrace(watchTrack, WATCH_TRACE_COLOR), [watchTrack]);
  const gapPath = useMemo(() => {
    if (!gap) return null;
    const [start, end] = gapPoints(gap, track.length);
    return track.slice(start, end + 1).map((p): [number, number] => [p.lat, p.lon]);
  }, [gap, track]);
  return (
    <>
      <TrackSegmentsLayer segments={watch} weight={WATCH_WEIGHT} family={family} under />
      <TrackSegmentsLayer segments={phone} weight={PHONE_WEIGHT} />
      {gapPath && (
        <Pane {...GAP_PANE}>
          <Polyline positions={gapPath} pathOptions={GAP_PATH} />
        </Pane>
      )}
      <WatchHoverDot comparison={comparison} />
    </>
  );
}
