import { useEffect, useState, type RefObject } from 'react';
import type { TrackBounds } from '../core/displayConfig';
import type { HeldCache } from '../core/heldCache';
import { launchMark } from '../core/launchTiming';
import type { ShareView } from '../core/shareImage';
import { useElementSize, type ElementSize } from '../hooks/useElementSize';
import { useAppliedTheme } from '../hooks/useTheme';
import { onNetworkBack } from '../platform/mapTiles';
import { drawTrackPreview, trackPreviewView, type TrackPreviewContent, type TrackPreviewStyle } from './drawTrackPreview';

/** Ce que l'image dessine : les traits de la trace et, s'il y en a, ses ronds (`drawTrackPreview`). */
export type TrackPreviewPaint = Pick<TrackPreviewContent, 'segments' | 'dots'>;

/** Ce dont dépend une image, hors de la trace : taille du cadre, densité de l'écran, thème économe. */
export interface TrackPreviewFrameParts {
  width: number;
  height: number;
  pixelRatio: number;
  eco: boolean;
}

/** Image finie gardée d'un lancement à l'autre (`previewImageStore`), jamais en économe. */
export interface KeptTrackPreview<S> {
  /** Image gardée sous `imageKey`, `null` si elle manque. */
  read: (imageKey: string) => Promise<Blob | null>;
  /** Garde une image dont le fond est entier. */
  write: (imageKey: string, png: Blob, source: S) => void;
}

/** Cadrage d'une image, propre à chaque sorte : constante de module. */
export interface PreviewFraming<S> {
  /** Taille de l'image pour un cadre de la page. */
  size: (frame: ElementSize) => ElementSize;
  view: (source: S, width: number, height: number) => ShareView | null;
  style?: TrackPreviewStyle;
  /** Vignette d'une liste : repères de temps de l'ouverture (lot 272a). */
  timed?: boolean;
  /** Fond incomplet (hors réseau) : redessinée au retour du réseau, si elle est encore à l'écran. */
  retry?: boolean;
}

export interface FramedImageOptions<S> {
  /** Ce que la vignette montre ; `null` tant qu'il n'y a rien à dessiner. */
  source: S | null;
  framing: PreviewFraming<S>;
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

/** Numéro de la prochaine image au fond incomplet : sa clé en mémoire n'est jamais celle d'une image finie. */
let nextIncomplete = 1;

/**
 * Image fixe d'une carte, au cadrage de `framing` : prise du cache, sinon de
 * l'appareil (`kept`, hors économe), sinon dessinée (`drawTrackPreview`) : sur
 * son fond, la trace seule en image d'attente s'il tarde. Redessinée seulement
 * si l'image change de taille, le thème d'économe, ou ce que la trace dessine
 * (`source`, `imageKey`, `paint`) ; un dessin dépassé est abandonné. Une image
 * affichée n'est jamais libérée. `failed` : la trace manquait (`paint` a rendu
 * `null`).
 */
export const useFramedImage = <S>(
  frame: RefObject<HTMLDivElement | null>,
  { source, framing, cache, imageKey, paint, kept }: FramedImageOptions<S>
): { image: string | null; failed: boolean; withMap: boolean } => {
  const { eco } = useAppliedTheme();
  const shown = useElementSize(frame);
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** Nouveaux dessins demandés par le retour du réseau. */
  const [retries, setRetries] = useState(0);
  const size = shown ? framing.size(shown) : null;
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;

  useEffect(() => {
    if (!source || width < 1 || height < 1) return undefined;
    const view = framing.view(source, width, height);
    if (!view) return undefined;
    const pixelRatio = window.devicePixelRatio || 1;
    const key = imageKey({ width, height, pixelRatio, eco }, source);
    const controller = new AbortController();
    /** Clé de l'image retenue dans le cache. */
    let held: string | null = null;
    let stopRetry: (() => void) | null = null;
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
      if (!framing.timed) return;
      launchMark(`vignette-${kind}`);
      launchMark(`vignette-${kind}-visible`, inScreen);
    };
    void (async () => {
      const cached = cache.acquire(key);
      if (cached) {
        held = key;
        setImage(cached);
        markShown('image');
        return;
      }
      // Image finie gardée sur l'appareil : montrée d'un coup, sans image d'attente ni tuile à relire.
      if (!eco && kept) {
        const stored = await kept.read(key);
        if (controller.signal.aborted) return;
        if (stored) {
          held = key;
          setImage(cache.put(key, URL.createObjectURL(stored)));
          markShown('image');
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
        { view, segments: painted.segments, pixelRatio, withMap: !eco, dots: painted.dots, style: framing.style },
        {
          signal: controller.signal,
          // Redessinée au retour du réseau : l'image incomplète reste jusqu'à la finie.
          onTrace: retries > 0 ? undefined : (trace) => {
            dropDraft();
            draft = URL.createObjectURL(trace);
            setImage(draft);
            markShown('trace');
          },
        }
      );
      if (controller.signal.aborted || !drawn) return;
      const retry = framing.retry === true && !drawn.complete;
      held = retry ? `${key}|incomplet|${nextIncomplete++}` : key;
      setImage(cache.put(held, URL.createObjectURL(drawn.png)));
      markShown('image');
      if (retry) stopRetry = onNetworkBack(() => setRetries((n) => n + 1));
      // Gardée pour le lancement suivant si son fond est entier (une tuile manquante hors réseau : non).
      if (!eco && kept && drawn.complete) kept.write(key, drawn.png, source);
      // L'image d'attente, remplacée, part après le rendu.
      setTimeout(dropDraft, 0);
    })();
    return () => {
      controller.abort();
      stopRetry?.();
      dropDraft();
      if (held !== null) cache.release(held);
    };
  }, [frame, source, framing, width, height, eco, cache, imageKey, paint, kept, retries]);

  return { image, failed, withMap: !eco };
};

/** Vignette d'une liste : l'image a la taille du cadre, calée sur l'emprise de sa trace. */
const LIST_FRAMING: PreviewFraming<{ bounds: TrackBounds }> = {
  size: (frame) => frame,
  view: ({ bounds }, width, height) => trackPreviewView(bounds, width, height),
  timed: true,
};

/**
 * Image fixe d'une vignette carte de liste (lot 282) : session de la
 * bibliothèque (`SessionPreviewMap`) ou itinéraire planifié (`RoutePreviewMap`).
 */
export const useTrackPreviewImage = <S extends { bounds: TrackBounds }>(
  frame: RefObject<HTMLDivElement | null>,
  options: Omit<FramedImageOptions<S>, 'framing'>
): { image: string | null; failed: boolean; withMap: boolean } => useFramedImage(frame, { ...options, framing: LIST_FRAMING });
