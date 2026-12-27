import { useLayoutEffect, useRef } from 'react';
import { weekdayDayMonthYear } from '../core/calendar';
import { useCloseOnOutsideOrEscape } from '../hooks/useDismiss';
import { outingName, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import Button from './ui/Button';
import './OutingMenu.css';

/** Le menu ne touche pas le bord de la carte. */
const EDGE_PX = 8;

/**
 * Menu d'une trace de la carte des sorties (lot 374), par clic droit ou appui long : son nom, sa date, l'ouvrir ou
 * chercher les sorties semblables. Il s'ouvre au point touché, dans le bloc positionné qui porte la carte, et se
 * décale pour y tenir en entier. Échap, le retour d'Android ou un toucher ailleurs le ferment.
 */
function OutingMenu({ outing, at, onOpen, onSimilar, onClose }: {
  outing: TracedOuting<LibrarySession>;
  /** Point touché, en pixels depuis le coin de la carte. */
  at: { x: number; y: number };
  onOpen: () => void;
  /** Absent : pas d'entrée (voile, surf). */
  onSimilar?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useCloseOnOutsideOrEscape(true, () => ref.current, onClose);
  useLayoutEffect(() => {
    const menu = ref.current;
    const stage = menu?.offsetParent;
    if (!menu || !stage) return;
    const inside = (start: number, size: number, room: number): string => `${Math.max(EDGE_PX, Math.min(start, room - size - EDGE_PX))}px`;
    menu.style.left = inside(at.x, menu.offsetWidth, stage.clientWidth);
    menu.style.top = inside(at.y, menu.offsetHeight, stage.clientHeight);
  }, [at, outing]);
  return (
    <div ref={ref} className="ui-more__panel outing-menu" role="menu" onContextMenu={(e) => e.preventDefault()}>
      <p className="outing-menu__name">{outingName(outing)}, <span>{weekdayDayMonthYear(outing.startMs)}</span></p>
      <Button role="menuitem" onClick={onOpen}>Ouvrir la sortie</Button>
      {onSimilar && <Button role="menuitem" onClick={onSimilar}>Sorties semblables</Button>}
    </div>
  );
}

export default OutingMenu;
