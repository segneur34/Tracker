import { IconChevronRight, IconPulse } from '../components/icons';
import { Link, Navigate } from 'react-router-dom';
import { WORKOUT_LISTS } from '../recording/workoutLists';
import './TrainingPages.css';

/**
 * Tuiles des tests (24/10), chacune vers son protocole : la FC max (guidée
 * par bips), la VO2max (263b, un effort à fond de 6 ou 12 min), la FC repos
 * (à la ceinture seule, sans GPS), la FC de nuit (lot 213, une session de la
 * ceinture seule toute la nuit). Rangées sous la liste des séances de « Fractionné et tests »
 * (lot I du 25/10).
 */
export function TestTiles() {
  return (
    <nav className="train-hub" aria-label="Tests">
      <Link to="/fractionne/tests/fc-max" className="train-tile">
        <span className="train-tile__icon" aria-hidden="true"><IconPulse size={16} /></span>
        <span className="train-tile__text">
          <span className="ui-subtitle">FC max</span>
          <span className="train-tile__sub">Rampe de vitesse jusqu'à ne plus tenir</span>
        </span>
        <IconChevronRight size={14} className="train-tile__go" />
      </Link>
      <Link to="/fractionne/tests/vo2max" className="train-tile">
        <span className="train-tile__icon" aria-hidden="true"><IconPulse size={16} /></span>
        <span className="train-tile__text">
          <span className="ui-subtitle">VO2 max</span>
          <span className="train-tile__sub">6 ou 12 minutes à fond sur le plat</span>
        </span>
        <IconChevronRight size={14} className="train-tile__go" />
      </Link>
      <Link to="/fractionne/tests/fc-repos" className="train-tile">
        <span className="train-tile__icon" aria-hidden="true"><IconPulse size={16} /></span>
        <span className="train-tile__text">
          <span className="ui-subtitle">FC repos</span>
          <span className="train-tile__sub">3 minutes immobile, ceinture seule</span>
        </span>
        <IconChevronRight size={14} className="train-tile__go" />
      </Link>
      <Link to="/fractionne/tests/fc-nuit" className="train-tile">
        <span className="train-tile__icon" aria-hidden="true"><IconPulse size={16} /></span>
        <span className="train-tile__text">
          <span className="ui-subtitle">FC de nuit</span>
          <span className="train-tile__sub">Ceinture portée toute la nuit</span>
        </span>
        <IconChevronRight size={14} className="train-tile__go" />
      </Link>
    </nav>
  );
}

/**
 * Ancienne page des tests (`/fractionne/tests`) : ses tuiles sont passées
 * sous les séances de « Fractionné et tests » ; l'adresse y mène, pour
 * qu'un lien gardé marche encore.
 */
function TestsPage() {
  return <Navigate to={WORKOUT_LISTS.fractionne.listPath} replace />;
}

export default TestsPage;
