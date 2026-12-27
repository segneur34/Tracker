import type { ReactNode } from 'react';
import { sessionGroupCount, sessionGroupLabel, type SessionGroup, type SessionOrder, type SessionSortUnits } from '../library/sessionSort';
import './SessionSort.css';

/**
 * Un palier d'une liste triée deux fois (lot 372) : son titre (« 8,4 à 8,9 km »), le nombre de ses sorties, et ses
 * lignes dessous (`children`). La liste entière d'un seul tri n'a ni titre ni cadre : ses lignes seules.
 */
export default function SessionGroupTitle({ group, order, units, children }: {
  group: SessionGroup<unknown>;
  order: SessionOrder;
  /** Unités des activités du palier (`sessionSortUnits`), celles de ses lignes ; mêlées : km/h et kilomètres. */
  units: SessionSortUnits;
  children: ReactNode;
}) {
  const label = sessionGroupLabel(group, order.first, units);
  if (label === null) return children;
  return (
    <section className="session-group">
      <h2 className="session-group__title num">
        {label}
        <span className="session-group__count">{sessionGroupCount(group)}</span>
      </h2>
      {children}
    </section>
  );
}
