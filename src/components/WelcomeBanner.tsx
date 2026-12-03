import type { ReactNode } from 'react';
import './WelcomeBanner.css';

/**
 * Bande d'en-tête du Profil (lot 277) : l'image d'en-tête, le logo « Tracker » et sa version, puis, en bas,
 * « Bienvenue <pseudo> » (« Bienvenue » seul sans pseudo), qui est le titre de la page. `before` : ce qui se
 * pose à gauche du salut (la photo ronde touchable) ; `after` : ce qui se pose à droite (le niveau de la racine,
 * dont la pousse sort de l'eau du coin peint). Coin peint (lot 279) : le coin bas droit de la photo repeint façon
 * Monet, avec des nénuphars, images faites une fois par `outils/coin-peint/peindre.mjs`, fondues dans la photo.
 */
function WelcomeBanner({ name, before, after }: { name: string | null; before?: ReactNode; after?: ReactNode }) {
  return (
    <header className="ui-photo-banner welcome-banner">
      <div className="welcome-pond" aria-hidden="true" />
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
