import type { ReactNode } from 'react';
import './WelcomeBanner.css';

/**
 * Bande d'en-tête du Profil (lot 277) : l'image d'en-tête, le logo « Tracker » et sa version, puis, en bas,
 * « Bienvenue <pseudo> » (« Bienvenue » seul sans pseudo), qui est le titre de la page. `before` : ce qui se
 * pose à gauche du salut (la photo ronde touchable) ; `after` : ce qui se pose à droite (le carré de la racine).
 */
function WelcomeBanner({ name, before, after }: { name: string | null; before?: ReactNode; after?: ReactNode }) {
  return (
    <header className="ui-photo-banner welcome-banner">
      <p className="welcome-logo">Tracker<span className="welcome-version">v{__APP_VERSION__}</span></p>
      <div className="welcome-row">
        {before}
        <h1 className="welcome-title">{name ? `Bienvenue ${name}` : 'Bienvenue'}</h1>
        {after}
      </div>
    </header>
  );
}

export default WelcomeBanner;
