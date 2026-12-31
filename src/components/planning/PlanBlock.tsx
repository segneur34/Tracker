import type { ReactNode } from 'react';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import { CARD_STYLE } from '../styles';

/**
 * Bloc d'un onglet, montré tant que l'onglet est ouvert (état mémorisé) ; son
 * titre le ferme. Il se redimensionne en hauteur sur ordinateur
 * (`ResizablePanel`, taille mémorisée sous `id`, à ne pas renommer).
 */
export default function PlanBlock({ id, label, open, onToggle, aside, helpKey, children }: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  aside?: ReactNode;
  /** Le « ? » du bloc, à droite de son titre ; son texte (`HelpText`) vient en tête des enfants. */
  helpKey?: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <ResizablePanel id={id} direction="vertical" minHeight={80} style={CARD_STYLE}>
      <div className="plan-block__head">
        <PanelTitle label={label} open={open} onToggle={onToggle} helpKey={helpKey} />
        {aside}
      </div>
      {children}
    </ResizablePanel>
  );
}
