import { useEffect, useRef, useState } from 'react';
import { SESSION_SORTS, sessionOrder, type SessionOrder, type SessionSort } from '../library/sessionSort';
import { IconChevronRight } from './icons';
import { ChoiceOption, ChoiceSheet } from './ui/ChoiceSheet';
import './SessionSort.css';

/** Second tri absent : une seule liste, sans palier. */
const NO_SORT = 'rien';

/** Un des deux choix : son nom, un bouton au gabarit d'un champ, et la liste qu'il ouvre. */
function SortField<T extends SessionSort | null>({ label, options, value, onChoose }: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChoose: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.key === value)?.label ?? '';
  useEffect(() => {
    if (open) selectedRef.current?.focus();
  }, [open]);
  return (
    <div className="session-sort__field">
      <span aria-hidden="true">{label}</span>
      <button type="button" className="ui-field activity-select session-sort__button" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label} : ${current}`} onClick={() => setOpen(true)}>
        <span className="activity-select__name">{current}</span>
        <IconChevronRight size={14} className="activity-select__chevron" />
      </button>
      {open && (
        <ChoiceSheet label={label} className="session-sort__sheet" testId="sort-sheet" onClose={() => setOpen(false)}>
          <div className="activity-select__heading"><strong>{label}</strong></div>
          {options.map((o) => (
            <ChoiceOption key={o.key ?? NO_SORT} label={o.label} selected={o.key === value} buttonRef={o.key === value ? selectedRef : undefined}
              onClick={() => { setOpen(false); onChoose(o.key); }} />
          ))}
        </ChoiceSheet>
      )}
    </div>
  );
}

/**
 * Choix des tris d'une liste de sessions (lot 372) : « Trier par … puis par … », côte à côte même dans un panneau de
 * 280 px. Le second ne propose pas le choix du premier ; choisi en premier, il est ôté du second. Se branche sur
 * `useSessionSort`. `inline` : sur ordinateur, les noms à gauche des boutons, sur une seule ligne (rangée d'une page).
 */
export default function SessionSortPicker({ order, onChange, inline = false, className }: {
  order: SessionOrder;
  onChange: (next: SessionOrder) => void;
  inline?: boolean;
  className?: string;
}) {
  return (
    <div className={['session-sort', inline && 'session-sort--inline', className].filter(Boolean).join(' ')} role="group" aria-label="Trier les sorties">
      <SortField<SessionSort> label="Trier par" options={SESSION_SORTS} value={order.first}
        onChoose={(first) => onChange(sessionOrder(first, order.then))} />
      <SortField<SessionSort | null> label="puis par" options={[{ key: null, label: NO_SORT }, ...SESSION_SORTS.filter((s) => s.key !== order.first)]}
        value={order.then} onChoose={(then) => onChange(sessionOrder(order.first, then))} />
    </div>
  );
}
