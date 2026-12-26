import { useCallback, useMemo, useRef } from 'react';
import { createHeldCache } from '../core/heldCache';
import type { ShareView } from '../core/shareImage';
import { useNearViewport } from '../hooks/useNearViewport';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { previewImageStore } from '../library/previewImageStore';
import { routePreviewImageKey, routePreviewKey } from '../library/previewImages';
import type { RouteRecord } from '../planning/routeRecord';
import { ROUTE_COLOR } from '../planning/routeColors';
import { routePreviewShape, type RoutePreviewShape } from '../planning/routePreview';
import { TRACK_PREVIEW, thinForPreview } from './drawTrackPreview';
import { TrackPreviewFrame, TrackPreviewImage, TrackPreviewStatus } from './TrackPreviewFrame';
import { useTrackPreviewImage, type KeptTrackPreview, type TrackPreviewFrameParts, type TrackPreviewPaint } from './useTrackPreviewImage';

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

/** Tracé de l'itinéraire au cadrage de la vignette, dans le bleu de la planification, et ses balises. */
const paintRoute = (view: ShareView, shape: RoutePreviewShape): TrackPreviewPaint => ({
  segments: shape.lines.map((line) => ({
    positions: thinForPreview(line, view).map((p) => [p.lat, p.lon] as const),
    color: ROUTE_COLOR,
  })),
  dots: shape.marks.length > 0 ? { points: shape.marks, color: ROUTE_COLOR } : undefined,
});

/**
 * Vignette carte d'un itinéraire planifié (lot 270), à la place et à la
 * taille de celle d'une session (`TrackPreviewFrame`), préparée par le même
 * hook (`useTrackPreviewImage`, lot 282) : le tracé dans le bleu de la
 * planification, et en voile et en surf les balises, reliées en ligne droite.
 * Fond du plan d'OSM par le cache des tuiles, comme les sessions ; en économe,
 * le tracé seul. Rien n'est lu ni dessiné avant que la ligne n'approche de
 * l'écran ; le tracé, réduit au demi-pixel du zoom de la vignette, est
 * redessiné seulement si la vignette change de taille ou l'itinéraire est
 * réécrit. L'image finie est gardée d'un lancement à l'autre
 * (`previewImageStore`, lot 272b), jamais en économe.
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
  const shapeKey = `${base}|${record.updatedAt}|${markCourse ? 'balises' : 'trace'}`;
  const near = useNearViewport(frame, false, TRACK_PREVIEW.preloadMargin);
  // Lue une fois par clé (`shapes`), jamais avant que la ligne approche.
  const shape = near ? shapeOf(shapeKey, record, markCourse) : undefined;
  const imageKey = useCallback((parts: TrackPreviewFrameParts) => routePreviewImageKey({ shapeKey, ...parts }), [shapeKey]);
  /** Image finie gardée d'un lancement à l'autre, comme celle d'une session (lot 272b). */
  const { folderLabel } = useLibraryFields('folderLabel');
  const storeKey = routePreviewKey(folderLabel, base);
  const kept = useMemo<KeptTrackPreview<RoutePreviewShape>>(() => ({
    read: (key) => previewImageStore.stored(storeKey, key),
    write: (key, png) => void previewImageStore.keep(storeKey, key, png, null),
  }), [storeKey]);
  const { image, withMap } = useTrackPreviewImage(frame, { source: shape ?? null, cache: images, imageKey, paint: paintRoute, kept });

  return (
    <TrackPreviewFrame ref={frame} label="Ouvrir l'itinéraire" onOpen={onOpen}>
      {image
        ? <TrackPreviewImage src={image} withMap={withMap} />
        : <TrackPreviewStatus>{shape === null ? 'Carte indisponible' : 'Carte…'}</TrackPreviewStatus>}
    </TrackPreviewFrame>
  );
}

export default RoutePreviewMap;
