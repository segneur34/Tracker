import { useEffect, useRef, useState } from 'react';
import { createHeldCache } from '../core/heldCache';
import { useElementSize } from '../hooks/useElementSize';
import { useNearViewport } from '../hooks/useNearViewport';
import { useAppliedTheme } from '../hooks/useTheme';
import type { RouteRecord } from '../planning/routeRecord';
import { ROUTE_COLOR } from '../planning/routeColors';
import { routePreviewShape, type RoutePreviewShape } from '../planning/routePreview';
import { TRACK_PREVIEW, drawTrackPreview, thinForPreview, trackPreviewView, type PaintedSegment } from './drawTrackPreview';
import { TrackPreviewFrame, TrackPreviewImage, TrackPreviewStatus } from './TrackPreviewFrame';

/**
 * Formes des itinéraires déjà lues (`routePreviewShape`), par itinéraire et
 * date de rangement : une fiche réécrite a une autre date, donc une autre clé.
 * Au plus `SHAPES_MAX`, les moins récentes oubliées d'abord.
 */
const shapes = new Map<string, RoutePreviewShape | null>();
const SHAPES_MAX = 300;

const shapeOf = (key: string, record: RouteRecord, markCourse: boolean): RoutePreviewShape | null => {
  const known = shapes.get(key);
  if (known !== undefined) return known;
  const shape = routePreviewShape(record, markCourse);
  if (shapes.size >= SHAPES_MAX) shapes.delete(shapes.keys().next().value!);
  shapes.set(key, shape);
  return shape;
};

/** Vignettes dessinées (PNG en adresse d'objet), en mémoire le temps du lancement ; une vignette affichée n'est jamais libérée. */
const images = createHeldCache<string>(100, (url) => URL.revokeObjectURL(url));

/**
 * Vignette carte d'un itinéraire planifié (lot 270), à la place et à la
 * taille de celle d'une session (`TrackPreviewFrame`), dessinée par la même
 * pièce (`drawTrackPreview`) : le tracé dans le bleu de la planification, et
 * en voile et en surf les balises, reliées en ligne droite. Fond du plan
 * d'OSM par le cache des tuiles, comme les sessions ; en économe, le tracé
 * seul. Rien n'est lu ni dessiné avant que la ligne n'approche de l'écran ;
 * le tracé, réduit au demi-pixel du zoom de la vignette, est redessiné
 * seulement si la vignette change de taille ou l'itinéraire est réécrit.
 * Aucune image gardée d'un lancement à l'autre : les tuiles, si.
 */
function RoutePreviewMap({ base, record, markCourse, onOpen }: {
  /** Clé de l'itinéraire (`SavedRoute.base`). */
  base: string;
  record: RouteRecord;
  /** Parcours de balises (voile, surf) : les balises marquées. */
  markCourse: boolean;
  onOpen: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const { eco } = useAppliedTheme();
  const size = useElementSize(frame);
  const shapeKey = `${base}|${record.updatedAt}|${markCourse ? 'balises' : 'trace'}`;
  const near = useNearViewport(frame, false, TRACK_PREVIEW.preloadMargin);
  // Lue une fois par clé (`shapes`), jamais avant que la ligne approche.
  const shape = near ? shapeOf(shapeKey, record, markCourse) : undefined;
  const [image, setImage] = useState<string | null>(null);
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;

  useEffect(() => {
    if (!shape || width < 1 || height < 1) return undefined;
    const view = trackPreviewView(shape.bounds, width, height);
    if (!view) return undefined;
    const pixelRatio = window.devicePixelRatio || 1;
    const imageKey = `${shapeKey}|${width}|${height}|${pixelRatio}|${eco ? 'econome' : 'plan'}`;
    const controller = new AbortController();
    let held = false;
    let draft: string | null = null;
    const dropDraft = () => {
      if (draft) URL.revokeObjectURL(draft);
      draft = null;
    };
    void (async () => {
      const cached = images.acquire(imageKey);
      if (cached) {
        held = true;
        setImage(cached);
        return;
      }
      const segments: PaintedSegment[] = shape.lines.map((line) => ({
        positions: thinForPreview(line, view).map((p) => [p.lat, p.lon] as const),
        color: ROUTE_COLOR,
      }));
      const drawn = await drawTrackPreview(
        { view, segments, pixelRatio, withMap: !eco, dots: shape.marks.length > 0 ? { points: shape.marks, color: ROUTE_COLOR } : undefined },
        {
          signal: controller.signal,
          onTrace: (trace) => {
            dropDraft();
            draft = URL.createObjectURL(trace);
            setImage(draft);
          },
        }
      );
      if (controller.signal.aborted || !drawn) return;
      held = true;
      setImage(images.put(imageKey, URL.createObjectURL(drawn.png)));
      // L'image d'attente, remplacée, part après le rendu.
      setTimeout(dropDraft, 0);
    })();
    return () => {
      controller.abort();
      dropDraft();
      if (held) images.release(imageKey);
    };
  }, [shape, shapeKey, width, height, eco]);

  return (
    <TrackPreviewFrame ref={frame} label="Ouvrir l'itinéraire" onOpen={onOpen}>
      {image
        ? <TrackPreviewImage src={image} withMap={!eco} />
        : <TrackPreviewStatus>{shape === null ? 'Carte indisponible' : 'Carte…'}</TrackPreviewStatus>}
    </TrackPreviewFrame>
  );
}

export default RoutePreviewMap;
