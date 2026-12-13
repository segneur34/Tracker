import { useEffect, useState, type RefObject } from 'react';
import type { TrackBounds } from '../core/displayConfig';
import type { HeldCache } from '../core/heldCache';
import { launchMark } from '../core/launchTiming';
import type { ShareView } from '../core/shareImage';
import { useElementSize } from '../hooks/useElementSize';
import { useAppliedTheme } from '../hooks/useTheme';
import { drawTrackPreview, trackPreviewView, type TrackPreviewContent } from './drawTrackPreview';

/** Ce que l'image dessine : les traits de la trace et, s'il y en a, ses ronds (`drawTrackPreview`). */
export type TrackPreviewPaint = Pick<TrackPreviewContent, 'segments' | 'dots'>;

/** Ce dont dépend une image, hors de la trace : taille du cadre, densité de l'écran, thème économe. */
export interface TrackPreviewFrameParts {
  width: number;
  height: number;
  pixelRatio: number;
  eco: boolean;
}

/** Image finie gardée d'un lancement à l'autre (sessions, `previewImageStore`), jamais en économe. */
export interface KeptTrackPreview<S> {
  /** Image gardée sous `imageKey`, `null` si elle manque. */
  read: (imageKey: string) => Promise<Blob | null>;
  /** Appelé quand l'image gardée est montrée, à la place du dessin. */
  onRead?: (view: ShareView, source: S) => void;
  /** Garde une image dont le fond est entier. */
  write: (imageKey: string, png: Blob) => void;
}

export interface TrackPreviewImageOptions<S extends { bounds: TrackBounds }> {
  /** Ce que la vignette montre, avec son emprise ; `null` tant qu'il n'y a rien à dessiner. */
  source: S | null;
  /** Images déjà dessinées (adresses d'objet), propres à la liste. */
  cache: HeldCache<string>;
  /** Clé de l'image : tout ce dont elle dépend. Rappel stable (`useCallback`) : le changer redessine. */
  imageKey: (frame: TrackPreviewFrameParts, source: S) => string;
  /**
   * Traits à peindre au cadrage `view`, `null` si la trace manque (« indisponible »).
   * Un dessin abandonné (`signal`) ne garde rien de son cadrage : à tester après toute attente.
   * Rappel stable (`useCallback`) : le changer redessine.
   */
  paint: (view: ShareView, source: S, signal: AbortSignal) => TrackPreviewPaint | null | Promise<TrackPreviewPaint | null>;
  /** Image gardée sur l'appareil ; objet stable (`useMemo`). Sans lui, rien n'est gardé d'un lancement à l'autre. */
  kept?: KeptTrackPreview<S>;
}

/**
 * Image fixe d'une vignette carte de liste (lot 282) : session de la
 * bibliothèque (`SessionPreviewMap`) ou itinéraire planifié (`RoutePreviewMap`).
 * Au cadrage de `frame` sur l'emprise de `source`, l'image est prise du cache
 * de la liste, sinon de l'appareil (`kept`, hors économe), sinon dessinée
 * (`drawTrackPreview`) : la trace seule d'abord, en image d'attente, puis sur
 * son fond. Redessinée seulement si la vignette change de taille, le thème
 * d'économe, ou ce que la trace dessine (`source`, `imageKey`, `paint`) ; un
 * dessin dépassé est abandonné. Une image affichée n'est jamais libérée.
 * `failed` : la trace manquait (`paint` a rendu `null`).
 */
export const useTrackPreviewImage = <S extends { bounds: TrackBounds }>(
  frame: RefObject<HTMLDivElement | null>,
  { source, cache, imageKey, paint, kept }: TrackPreviewImageOptions<S>
): { image: string | null; failed: boolean; withMap: boolean } => {
  const { eco } = useAppliedTheme();
  const size = useElementSize(frame);
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;

  useEffect(() => {
    if (!source || width < 1 || height < 1) return undefined;
    const view = trackPreviewView(source.bounds, width, height);
    if (!view) return undefined;
    const pixelRatio = window.devicePixelRatio || 1;
    const key = imageKey({ width, height, pixelRatio, eco }, source);
    const controller = new AbortController();
    let held = false;
    let draft: string | null = null;
    const dropDraft = () => {
      if (draft) URL.revokeObjectURL(draft);
      draft = null;
    };
    // Repères de temps (lot 272a) : image donnée à l'affichage, vignette dans l'écran ou non (évalué dans la fenêtre de mesure seulement).
    const element = frame.current;
    const inScreen = () => {
      const rect = element?.getBoundingClientRect();
      return !!rect && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const markShown = (kind: 'trace' | 'image') => {
      launchMark(`vignette-${kind}`);
      launchMark(`vignette-${kind}-visible`, inScreen);
    };
    void (async () => {
      const cached = cache.acquire(key);
      if (cached) {
        held = true;
        setImage(cached);
        markShown('image');
        return;
      }
      // Image finie gardée sur l'appareil : montrée d'un coup, sans image d'attente ni tuile à relire.
      if (!eco && kept) {
        const stored = await kept.read(key);
        if (controller.signal.aborted) return;
        if (stored) {
          held = true;
          setImage(cache.put(key, URL.createObjectURL(stored)));
          markShown('image');
          kept.onRead?.(view, source);
          return;
        }
      }
      const painted = await paint(view, source, controller.signal);
      if (controller.signal.aborted) return;
      if (!painted) {
        setFailed(true);
        return;
      }
      const drawn = await drawTrackPreview(
        { view, segments: painted.segments, pixelRatio, withMap: !eco, dots: painted.dots },
        {
          signal: controller.signal,
          onTrace: (trace) => {
            dropDraft();
            draft = URL.createObjectURL(trace);
            setImage(draft);
            markShown('trace');
          },
        }
      );
      if (controller.signal.aborted || !drawn) return;
      held = true;
      setImage(cache.put(key, URL.createObjectURL(drawn.png)));
      markShown('image');
      // Gardée pour le lancement suivant si son fond est entier (une tuile manquante hors réseau : non).
      if (!eco && kept && drawn.complete) kept.write(key, drawn.png);
      // L'image d'attente, remplacée, part après le rendu.
      setTimeout(dropDraft, 0);
    })();
    return () => {
      controller.abort();
      dropDraft();
      if (held) cache.release(key);
    };
  }, [frame, source, width, height, eco, cache, imageKey, paint, kept]);

  return { image, failed, withMap: !eco };
};
