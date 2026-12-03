import type { ReactNode } from 'react';
import type { Activity } from '../core/activities';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import RouteRow from './RouteRow';
import './RouteList.css';

/**
 * Liste d'itinéraires rangés, une ligne `RouteRow` chacun (lot 282, comme
 * les sessions ; la ligne est décrite là). Commune aux bibliothèques (vue
 * « Planifiées »), à la page Itinéraires et à l'onglet « mes itinéraires » de
 * la planification.
 *
 * Avec `previews` (page Itinéraires, vues « Planifiées », lot 270), chaque
 * ligne porte à droite la vignette de son tracé.
 */

interface RouteListProps {
  routes: SavedRoute[];
  activities: Activity[];
  onOpen?: (saved: SavedRoute) => void;
  /** Itinéraire ouvert, souligné. */
  currentBase?: string | null;
  /** Actions au bout de chaque ligne (menu « … », dans la page Itinéraires). */
  actions?: (saved: SavedRoute) => ReactNode;
  /** Bouton « Partir » sur chaque ligne ; oui par défaut. */
  go?: boolean;
  /** Vignette du tracé à droite de chaque ligne ; non par défaut. */
  previews?: boolean;
}

function RouteList({ routes, activities, onOpen, currentBase = null, actions, go = true, previews = false }: RouteListProps) {
  return (
    <ul className="lib-list">
      {routes.map((saved) => (
        <RouteRow key={saved.base} saved={saved} activities={activities} onOpen={onOpen} current={currentBase === saved.base}
          actions={actions} go={go} preview={previews} />
      ))}
    </ul>
  );
}

export default RouteList;
