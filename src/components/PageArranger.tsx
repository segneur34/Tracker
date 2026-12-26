import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import Button from './ui/Button';
import { IconArrowDown, IconArrowUp, IconHandle } from './icons';
import { useCloseOnEscapeOrBack } from '../hooks/useDismiss';
import { dropRank, type RowBox } from '../recording/pageOrder';
import './PageArranger.css';

/** Bloc à ranger : son nom et ce qu'il contient, en petit. */
export interface ArrangedRow<K extends string> {
  id: K;
  name: string;
  detail: string;
}

/** Ligne tenue par sa poignée : son rang au départ, celui où elle tomberait, et son déplacement en pixels. */
interface Drag {
  /** Lignes au moment de la saisie : si elles changent en route, le geste ne vaut plus. */
  ids: string;
  from: number;
  to: number;
  dy: number;
  boxes: RowBox[];
}

/** Bandes du haut et du bas de l'écran où la page défile sous la ligne tenue (la barre d'onglets comprise). */
const SCROLL_TOP_PX = 70;
const SCROLL_BOTTOM_PX = 130;
const SCROLL_STEP_PX = 10;

/**
 * Mode « ranger » de la page Enregistrer (lot 360) : les blocs en petites lignes, tous sur un écran. Une ligne se déplace
 * par sa poignée, au doigt ou à la souris, ou par « Monter » et « Descendre » (visibles à la souris et au clavier, lus par
 * un lecteur d'écran). « Terminé », Échap ou le retour d'Android rendent la page. Ne touche à aucun bloc : la page les
 * garde montés, et reçoit seulement le nouveau rang (`onMove`).
 */
function PageArranger<K extends string>({ rows, note, onMove, onDone, children }: {
  rows: ArrangedRow<K>[];
  note: string;
  onMove: (id: K, to: number) => void;
  onDone: () => void;
  /** Alertes de la page, gardées à leur place, sous le titre. */
  children?: ReactNode;
}) {
  const ids = rows.map((r) => r.id).join(' ');
  const list = useRef<HTMLOListElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Dernier déplacement, dit par un lecteur d'écran. */
  const [said, setSaid] = useState('');
  /** Doigt de la poignée tenue : ordonnée de la page à la saisie, ordonnée de l'écran du moment. */
  const pointer = useRef<{ id: number; startY: number; y: number } | null>(null);
  const held = drag !== null && drag.ids === ids ? drag : null;
  const gap = held && held.boxes.length > 1 ? held.boxes[1].top - held.boxes[0].top - held.boxes[0].height : 0;

  useCloseOnEscapeOrBack(onDone);
  // Les lignes tiennent en haut de page : elle y remonte.
  useEffect(() => {
    window.scrollTo(0, 0);
    done.current?.focus({ preventScroll: true });
  }, []);

  /** La ligne tenue suit le doigt, page défilée comprise. */
  const follow = () => {
    if (!pointer.current) return;
    const dy = pointer.current.y + window.scrollY - pointer.current.startY;
    setDrag((d) => (!d || dy === d.dy ? d : { ...d, dy, to: dropRank(d.boxes, d.from, dy) }));
  };

  // Près du haut ou du bas de l'écran, la page défile sous la ligne tenue, même doigt immobile.
  const dragging = held !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    let frame = 0;
    const step = () => {
      const y = pointer.current?.y;
      if (y !== undefined) {
        const by = y < SCROLL_TOP_PX ? -SCROLL_STEP_PX : y > window.innerHeight - SCROLL_BOTTOM_PX ? SCROLL_STEP_PX : 0;
        const before = window.scrollY;
        if (by !== 0) window.scrollBy(0, by);
        if (window.scrollY !== before) follow();
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  const move = (id: K, to: number) => {
    onMove(id, to);
    setSaid(`${rows.find((r) => r.id === id)?.name} : ${to + 1} sur ${rows.length}`);
  };

  const onDown = (e: PointerEvent<HTMLElement>, from: number) => {
    if (pointer.current || e.button !== 0 || !list.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = { id: e.pointerId, startY: e.clientY + window.scrollY, y: e.clientY };
    const boxes = [...list.current.children].map((row) => {
      const { top, height } = row.getBoundingClientRect();
      return { top, height };
    });
    setDrag({ ids, from, to: from, dy: 0, boxes });
  };
  const onDrag = (e: PointerEvent) => {
    if (pointer.current?.id !== e.pointerId) return;
    pointer.current.y = e.clientY;
    follow();
  };
  const onEnd = (e: PointerEvent, apply: boolean) => {
    if (pointer.current?.id !== e.pointerId) return;
    const dy = e.clientY + window.scrollY - pointer.current.startY;
    pointer.current = null;
    setDrag(null);
    if (!apply || !held) return;
    // Recalculé au relâcher : le dernier mouvement peut ne pas être dessiné.
    const to = dropRank(held.boxes, held.from, dy);
    if (to !== held.from) move(rows[held.from].id, to);
  };

  /** Décalage d'une ligne pendant le geste : celle tenue suit le doigt, celles qu'elle passe lui font place. */
  const shift = (index: number): number => {
    if (!held) return 0;
    if (index === held.from) return held.dy;
    const size = held.boxes[held.from].height + gap;
    if (index > held.from && index <= held.to) return -size;
    return index < held.from && index >= held.to ? size : 0;
  };

  return (
    <>
      <header className="arrange__head">
        <h1>Ranger la page</h1>
        <Button ref={done} variant="primary" onClick={onDone}>Terminé</Button>
      </header>
      {children}
      <div>
        <p className="arrange__note">{note}</p>
        <ol ref={list} className={held ? 'arrange arrange--dragging' : 'arrange'} aria-label="Blocs de la page">
          {rows.map((row, i) => {
            const by = shift(i);
            return (
              <li key={row.id} className={held?.from === i ? 'arrange__row is-held' : 'arrange__row'}
                style={by !== 0 ? { transform: `translateY(${by}px)` } : undefined}>
                <span className="arrange__text">
                  {row.name}
                  <small>{row.detail}</small>
                </span>
                <span className="arrange__steps">
                  <button type="button" className="arrange__step" aria-label={`Monter : ${row.name}`} disabled={i === 0} onClick={() => move(row.id, i - 1)}>
                    <IconArrowUp size={18} />
                  </button>
                  <button type="button" className="arrange__step" aria-label={`Descendre : ${row.name}`} disabled={i === rows.length - 1} onClick={() => move(row.id, i + 1)}>
                    <IconArrowDown size={18} />
                  </button>
                </span>
                <span className="arrange__handle" aria-hidden="true" onPointerDown={(e) => onDown(e, i)} onPointerMove={onDrag}
                  onPointerUp={(e) => onEnd(e, true)} onPointerCancel={(e) => onEnd(e, false)} onLostPointerCapture={(e) => onEnd(e, false)}>
                  <IconHandle size={24} />
                </span>
              </li>
            );
          })}
        </ol>
        <span className="ui-spoken" role="status">{said}</span>
      </div>
    </>
  );
}

export default PageArranger;
