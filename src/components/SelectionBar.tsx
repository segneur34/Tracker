import type { ReactNode } from 'react';
import './SelectionBar.css';

/** Barre du bas d'une liste où l'on coche (`SessionPicker`) : son bouton reste en vue quel que soit le défilement. */
export default function SelectionBar({ children }: { children: ReactNode }) {
  return <div className="selection-dock">{children}</div>;
}
