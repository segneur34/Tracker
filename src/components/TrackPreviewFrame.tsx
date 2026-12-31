import type { ReactNode, Ref } from 'react';
import { MAP_BASES } from '../core/mapBase';
import './TrackPreviewFrame.css';

/** Mention des vignettes (toujours sur le plan, `drawTrackPreview`), « © » puis le nom, en couleur de lien comme sur la carte. */
const [PREVIEW_CREDIT_MARK, ...previewCreditName] = MAP_BASES.plan.credit.split(' ');
const PREVIEW_CREDIT_NAME = previewCreditName.join(' ');

/**
 * Cadre d'une vignette, à droite des chiffres d'une ligne de liste : session
 * de la bibliothèque (carte ou courbe de FC, `SessionLibrary`) ou itinéraire
 * planifié (`RoutePreviewMap`, lot 270), même taille partout. Un toucher
 * ouvre ce que la ligne montre (`label`) ; sans `onOpen` (ligne à choisir), il est celui de la ligne.
 */
export function TrackPreviewFrame({ ref, label, onOpen, children }: {
  ref: Ref<HTMLDivElement>;
  label: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  if (!onOpen) return <div ref={ref} className="lib-row__preview" aria-hidden="true">{children}</div>;
  return (
    <div ref={ref} className="lib-row__preview" role="link" aria-label={label} onClick={onOpen}>
      {children}
    </div>
  );
}

/** Mention qu'exigent les conditions d'usage du plan, celle de l'image de partage, posée sur l'image, sans lien. */
export function TrackPreviewCredit() {
  return <span className="lib-row__preview-credit">{PREVIEW_CREDIT_MARK} <span className="lib-row__preview-credit-name">{PREVIEW_CREDIT_NAME}</span></span>;
}

/**
 * Image fixe d'une vignette carte (`drawTrackPreview`), avec la mention du
 * plan (un toucher ouvre la ligne) ; sans fond (économe), pas de mention.
 */
export function TrackPreviewImage({ src, withMap }: { src: string; withMap: boolean }) {
  return (
    <>
      <img className="lib-row__preview-image" src={src} alt="" draggable={false} />
      {withMap && <TrackPreviewCredit />}
    </>
  );
}

/** Mot d'attente ou d'échec au milieu d'une vignette. */
export function TrackPreviewStatus({ children }: { children: ReactNode }) {
  return <span className="lib-row__preview-status">{children}</span>;
}
