import { useCallback, useLayoutEffect, useState } from 'react';
import type { HighlightKeys } from './useMapHighlight';
import { useZoomOnMap, type ZoomOnMap, type ZoomOnMapOptions } from './useZoomOnMap';

export interface ExpandedAnalysisMap<P extends string> {
  /** Carte ouverte en plein écran (téléphone), seule ou avec les graphes d'un onglet. */
  mapExpanded: boolean;
  /** Ouvre ou ferme le plein écran (toucher sur la carte, ×, fond, retour d'Android, rotation). */
  setMapExpanded: (expanded: boolean) => void;
  /** Réglage posé sur la carte (vent, sens des vagues) ouvert. */
  adjusting: boolean;
  /** Ouvre le réglage : en plein écran sur téléphone, la carte ramenée à l'écran sinon. */
  startAdjust: () => void;
  /** Termine le réglage, et ferme le plein écran avec lui. */
  endAdjust: () => void;
  /** « +carte » et « Afficher » des graphes (`useZoomOnMap`). */
  zoomOnMap: ZoomOnMap<P>;
}

/**
 * Carte agrandie en plein écran d'une page (`AnalysisMap`, `MapExpandedOverlay`), le même état dans les trois analyses à carte et
 * en planification : ouverte ou non, le réglage commencé dedans, et les graphes qui l'accompagnent. La fermer termine
 * le réglage et retire le tronçon violet montré avec les graphes. Elle n'existe qu'en disposition téléphone : quand
 * l'écran en sort (fenêtre élargie, tablette tournée), elle se ferme, sinon elle resterait ouverte sans être vue.
 * `onOpen` : ce que la page ferme avant l'ouverture.
 */
export const useExpandedAnalysisMap = <P extends string, T extends HighlightKeys<P> = Record<never, never>>({
  onOpen, ...options
}: Omit<ZoomOnMapOptions<P, T>, 'mapExpanded' | 'openMap'> & { onOpen?: () => void }): ExpandedAnalysisMap<P> => {
  const { narrow } = options;
  const [mapExpanded, setExpanded] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const open = () => {
    onOpen?.();
    setExpanded(true);
  };
  const zoomOnMap = useZoomOnMap({ ...options, mapExpanded, openMap: open });
  const { closeCompanion, scrollToMap } = zoomOnMap;
  const close = useCallback(() => {
    setExpanded(false);
    setAdjusting(false);
    closeCompanion();
  }, [closeCompanion]);
  // Pendant le rendu : la carte de la page, sans ses couches sous la vue agrandie, ne se montre jamais vide.
  if (mapExpanded && !narrow) {
    setExpanded(false);
    setAdjusting(false);
  }
  useLayoutEffect(() => {
    if (!narrow) closeCompanion();
  }, [narrow, closeCompanion]);
  const startAdjust = () => {
    setAdjusting(true);
    if (narrow) open();
    else scrollToMap();
  };
  return { mapExpanded, setMapExpanded: (next) => (next ? open() : close()), adjusting, startAdjust, endAdjust: close, zoomOnMap };
};
