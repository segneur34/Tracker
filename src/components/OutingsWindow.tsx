import type { CSSProperties, KeyboardEvent } from 'react';
import { dayMonthYear } from '../core/calendar';
import { useNow } from '../hooks/useNow';
import { agePosition, moveWindow, positionAge, windowAges, windowSpan, windowText, windowTicks, type OutingWindow } from '../library/outingWindow';

/** Jours d'un appui sur une touche : les pixels d'un curseur ne valent pas un jour partout. */
const KEY_DAYS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -30, PageUp: 30 };

const at = (position: number): CSSProperties => ({ '--at': position }) as CSSProperties;

/**
 * Période de la carte des sorties (lot 379) : une barre à deux curseurs, aujourd'hui à gauche, la première sortie à
 * droite ; les dates choisies se lisent au-dessus pendant le glisser.
 */
function OutingsWindow({ value, firstMs, onChange }: {
  value: OutingWindow;
  /** Départ de la première sortie. */
  firstMs: number;
  onChange: (value: OutingWindow) => void;
}) {
  const nowMs = useNow();
  const span = windowSpan(firstMs, nowMs);
  const ages = windowAges(value, span, nowMs);
  const places = { from: agePosition(ages.from, span), to: agePosition(ages.to, span) };
  const move = (end: keyof OutingWindow, age: number): void => {
    const next = moveWindow(value, end, age, span, nowMs);
    if (next[end] !== value[end]) onChange(next);
  };
  const onKey = (end: keyof OutingWindow, event: KeyboardEvent): void => {
    const days = KEY_DAYS[event.key];
    if (days === undefined) return;
    event.preventDefault();
    move(end, ages[end] + days);
  };
  const cursor = (end: keyof OutingWindow, label: string, onTop: boolean) => (
    <input type="range" min={0} max={1} step="any" value={places[end]} aria-label={label}
      aria-valuetext={value[end] === null ? (end === 'from' ? 'la première sortie' : "aujourd'hui") : dayMonthYear(value[end])}
      data-top={onTop || undefined} onChange={(e) => move(end, positionAge(Number(e.target.value), span))} onKeyDown={(e) => onKey(end, e)} />
  );
  // Curseurs l'un sur l'autre : devant, celui qui a encore de la place.
  const fromOnTop = places.from < 0.5;
  return (
    <div className="outings-window" role="group" aria-label="Période">
      <p className="outings-window__text num">{windowText(value, nowMs)}</p>
      <div className="outings-window__bar" style={{ '--left': places.to, '--right': places.from } as CSSProperties}>
        {cursor('to', 'Dernier jour montré', !fromOnTop)}
        {cursor('from', 'Premier jour montré', fromOnTop)}
      </div>
      <div className="outings-window__ticks" aria-hidden="true">
        <span>Auj.</span>
        {windowTicks(span).map(({ position, label }) => <span key={label} style={at(position)}>{label}</span>)}
        <span>Début</span>
      </div>
    </div>
  );
}

export default OutingsWindow;
