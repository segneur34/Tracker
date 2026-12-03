import type { CSSProperties, ReactNode } from 'react';
import './LibraryBanner.css';

/**
 * Bandeau photo en tête d'une liste (refonte du 22/10) : la bibliothèque d'une famille (`SessionLibrary`) et la page
 * des activités récentes (lot 285b). La photo déborde des marges de la page ; icône, nom, et les lignes données
 * (`children`) en bas à gauche ; boutons éventuels (`actions`) en haut à droite.
 */
function LibraryBanner({ photo, icon, title, actions, children }: {
  photo: string;
  icon: ReactNode;
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="ui-photo-banner lib-banner" style={{ '--banner': `url(${photo})` } as CSSProperties}>
      {actions && <div className="lib-banner__more">{actions}</div>}
      <div className="lib-banner__title">
        {icon}
        <div>
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </header>
  );
}

export default LibraryBanner;
