import { useEffect, useRef, type RefObject } from 'react';
import { closeTopLayer, pushBackLayer } from '../platform/backButton';

/** Dernier `onClose` rendu, à lire au moment de la fermeture : la page dessous peut se redessiner sans rien reposer. */
const useLatestClose = (onClose: () => void): RefObject<() => void> => {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  return closeRef;
};

/**
 * Pose une vue que ferment Échap et le retour d'Android ; la fonction rendue la retire. Échap, comme le retour, ne
 * ferme que la vue du dessus : un appui, une vue, même quand plusieurs l'écoutent (un menu sur la carte agrandie).
 */
const onEscapeOrBack = (close: () => void): (() => void) => {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented && closeTopLayer()) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  const removeLayer = pushBackLayer(close);
  return () => {
    document.removeEventListener('keydown', onKey);
    removeLayer();
  };
};

/**
 * Ferme une vue posée par-dessus la page (fenêtre, liste, carte agrandie) : Échap ou le retour d'Android. `open` : pour
 * un composant qui reste monté quand sa vue est fermée ; la dernière ouverte se ferme d'abord.
 */
export function useCloseOnEscapeOrBack(onClose: () => void, open = true): void {
  const closeRef = useLatestClose(onClose);
  useEffect(() => (open ? onEscapeOrBack(() => closeRef.current()) : undefined), [closeRef, open]);
}

/** Ferme un menu ouvert en touchant hors de `root`, par Échap ou par le retour d'Android. */
export function useCloseOnOutsideOrEscape(
  open: boolean,
  root: () => { contains(node: Node): boolean } | null,
  onClose: () => void,
): void {
  const closeRef = useLatestClose(onClose);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root()?.contains(e.target as Node)) closeRef.current();
    };
    document.addEventListener('pointerdown', onPointer);
    const remove = onEscapeOrBack(() => closeRef.current());
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `root` est recréé à chaque rendu ; seule l'ouverture compte
  }, [open]);
}
