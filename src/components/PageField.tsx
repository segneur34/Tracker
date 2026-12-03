import './PageField.css';

import type { FieldFamily } from './fieldFamilies';

/**
 * Fond en image d'une famille, fixe plein écran derrière la page (`PageField.css`). Rendu en première ligne de la
 * bibliothèque et de l'analyse de la famille, dont la racine porte `has-field` (voile de lisibilité de l'en-tête, de la
 * ligne des totaux et de la barre d'onglets), et par `PageBackdrop` sur les autres pages.
 */
function PageField({ family }: { family: FieldFamily }) {
  return <div className={`page-field page-field--${family}`} aria-hidden="true" />;
}

export default PageField;
