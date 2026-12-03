import type { ReactNode } from 'react';
import { HelpToggle } from '../Help';
import { IconChevronRight } from '../icons';

interface FoldCardProps {
  /** Titre de la carte, lu au toucher : il la replie. */
  title: string;
  open: boolean;
  onToggle: () => void;
  /** Aide « ? » de la carte, montrée à droite du titre quand la carte est ouverte. */
  helpKey?: string;
  children: ReactNode;
}

/**
 * Carte qui se replie d'un toucher sur son titre (chevron comme `PanelTitle`) ; la
 * page garde l'état (`useOpenSections`). Le « ? » est à droite du titre, carte
 * ouverte ; son clic ne replie pas la carte (`HelpButton`).
 */
function FoldCard({ title, open, onToggle, helpKey, children }: FoldCardProps) {
  return (
    <section className="ui-card ui-card--fold">
      <h2 className={open ? 'ui-card__title' : 'ui-card__title ui-card__title--closed'}>
        <button type="button" className="ui-card__fold" aria-expanded={open} onClick={onToggle}>
          <IconChevronRight size={14} className={open ? 'ui-card__chevron ui-card__chevron--open' : 'ui-card__chevron'} />
          {title}
        </button>
        {helpKey && open && <HelpToggle helpKey={helpKey} label={title} size="s" />}
      </h2>
      {open && children}
    </section>
  );
}

export default FoldCard;
