import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { buzz } from '../platform/beeper';

/** Appui à tenir, en millisecondes : assez long pour ne pas partir d'un toucher, plus court que tout bouton tenu. */
const HOLD_MS = 500;
/** Au-delà, le doigt glisse (défilement) : l'appui est abandonné. */
const MOVE_PX = 8;
const BUZZ_MS = 40;
/** Après le relâcher, le clic que le navigateur peut encore envoyer est avalé pendant ce temps. */
const CLICK_GUARD_MS = 300;

/** Ce qui a déjà son geste : les commandes, la carte (Leaflet), les graphes et les fenêtres. */
const BUSY_AREAS = 'button, a, input, select, textarea, label, summary, [role="button"], [role="dialog"], .leaflet-container, .recharts-wrapper';

/**
 * Appui long sur une zone, hors de ses boutons et de la carte : `onHold` part après une demi-seconde sans bouger, et le
 * relâcher ne déclenche rien sous le doigt. Glisser (défiler), poser un second doigt ou relâcher abandonne. Un appui
 * commencé sur un bouton n'est jamais compté : « Arrêter » se tient sans que la zone réagisse. Rend le gestionnaire
 * `onPointerDown` de la zone ; pour un bouton tenu, voir `useLongPress`.
 */
export const useAreaHold = (onHold: () => void, enabled: boolean): ((e: PointerEvent<HTMLElement>) => void) => {
  const latest = useRef(onHold);
  useEffect(() => {
    latest.current = onHold;
  });
  /** Abandonne l'appui en cours et retire ses écoutes ; `null` au repos. */
  const drop = useRef<(() => void) | null>(null);
  useEffect(() => () => drop.current?.(), [enabled]);

  return useCallback((e: PointerEvent<HTMLElement>) => {
    drop.current?.();
    if (!enabled || !e.isPrimary || e.button !== 0) return;
    // Une fenêtre ouverte depuis la zone (portail) fait remonter ses appuis par React, pas par la page.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target) || e.target.closest(BUSY_AREAS)) return;
    const { clientX, clientY } = e;
    const listeners = new AbortController();
    const on = <K extends keyof WindowEventMap>(type: K, listener: (event: WindowEventMap[K]) => void) =>
      window.addEventListener(type, listener, { capture: true, signal: listeners.signal });
    const timer = window.setTimeout(() => {
      listeners.abort();
      drop.current = null;
      guardRelease();
      void buzz(BUZZ_MS).catch(() => undefined);
      latest.current();
    }, HOLD_MS);
    const cancel = () => {
      window.clearTimeout(timer);
      listeners.abort();
      drop.current = null;
    };
    drop.current = cancel;
    on('pointermove', (move) => {
      if (Math.abs(move.clientX - clientX) > MOVE_PX || Math.abs(move.clientY - clientY) > MOVE_PX) cancel();
    });
    on('pointerup', cancel);
    on('pointercancel', cancel);
    on('pointerdown', cancel);
    on('scroll', cancel);
    // Android ouvre sinon son menu sur un texte tenu.
    on('contextmenu', (menu) => menu.preventDefault());
  }, [enabled]);
};

/** Le doigt est encore posé quand l'appui aboutit : ni clic ni menu ne doit suivre son relâcher. */
const guardRelease = (): void => {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const release = () => window.setTimeout(() => listeners.abort(), CLICK_GUARD_MS);
  window.addEventListener('click', swallow, options);
  window.addEventListener('contextmenu', swallow, options);
  window.addEventListener('pointerup', release, options);
  window.addEventListener('pointercancel', release, options);
  // Relâcher jamais reçu (application quittée doigt posé) : l'appui suivant est le sien, son clic passe.
  window.addEventListener('pointerdown', () => listeners.abort(), options);
};
