import { useRef } from 'react';
import type { WatchCompareView } from '../../hooks/useWatchCompare';
import './watch.css';

/**
 * Interrupteur « Montre » posé en haut à droite de la carte d'une analyse (`AnalysisShell`), et « Tout voir » en haut à
 * gauche, à côté du zoom, tant qu'un écart est choisi. Aux couleurs de la carte, qui reste claire en thème sombre.
 */
export default function WatchSwitch({ view }: { view: WatchCompareView }) {
  const switchRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {view.gap !== null && (
        <button type="button" className="an-map-tool watch-tool watch-tool--all"
          onClick={() => {
            // Le bouton s'en va avec l'écart : le clavier reste sur la carte.
            switchRef.current?.focus({ preventScroll: true });
            view.showAll();
          }}>
          Tout voir
        </button>
      )}
      <button ref={switchRef} type="button" role="switch" aria-checked={view.on} className="an-map-tool watch-tool watch-tool--switch" onClick={view.toggle}
        title={view.on ? 'Retirer la montre de la carte, des chiffres et des graphes' : 'Ajouter la montre à la carte, aux chiffres et aux graphes'}>
        Montre
        <span className="watch-tool__track" aria-hidden="true" />
      </button>
    </>
  );
}
