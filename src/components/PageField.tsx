import './PageField.css';

/**
 * Fond des pages de voile (lot 243) : le champ de traînées, image fixe plein écran derrière la page
 * (`PageField.css`). Rendu en première ligne de la bibliothèque et de l'analyse de voile, dont la racine porte
 * `has-field` (voile de lisibilité de l'en-tête, de la ligne des totaux et de la barre d'onglets).
 */
function PageField() {
  return <div className="page-field" aria-hidden="true" />;
}

export default PageField;
