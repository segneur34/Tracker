import { useMemo } from 'react';
import type { Activity } from '../core/activities';
import type { AnalysisFrom } from '../core/parentPage';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import { sessionSortUnits } from '../hooks/useSessionSort';
import type { RecentActivity } from '../library/recentActivities';
import type { LibrarySession } from '../library/record';
import { ordersBy, sortBySession, type SessionOrder } from '../library/sessionSort';
import RecentActivities from './RecentActivities';
import SessionGroupTitle from './SessionGroupTitle';

/**
 * Sessions de plusieurs familles, triées et rangées par paliers comme une bibliothèque (lot 372), chacune dans sa ligne
 * habituelle : la liste d'un lieu ou des sorties sans trace (`RecentActivitiesPage`) et celle d'une sélection de la
 * carte (`OutingSelectionPage`, lot 378). `onPick` : la liste où l'on choisit une sortie (`ComparePage`). Le choix des tris reste à la page. Un itinéraire n'y est pas montré.
 */
export default function SortedSessions({ entries, activities, from, order, withTiles, onPick }: {
  entries: readonly RecentActivity<LibrarySession, SavedRoute>[];
  activities: Activity[];
  /** Où ramène le retour d'une analyse ouverte ici ; un objet stable, sinon toutes les lignes se redessinent. */
  from: AnalysisFrom;
  order: SessionOrder;
  /** Deuxième rangée de chiffres (`SessionRow`). */
  withTiles?: boolean;
  /** Toucher une sortie la choisit au lieu de l'ouvrir ; stable. */
  onPick?: (file: string) => void;
}) {
  const groups = useMemo(
    () => sortBySession(entries.filter((entry) => entry.kind === 'session'), (entry) => entry.session, order),
    [entries, order]
  );
  return groups.map((group, rank) => (
    <SessionGroupTitle key={rank} group={group} order={order} units={sessionSortUnits(group.items.map((entry) => entry.activity))}>
      <RecentActivities entries={group.items} activities={activities} from={from}
        withAverage={ordersBy(order, 'avgSpeed')} withMax={ordersBy(order, 'maxSpeed')}
        withTiles={withTiles} onPick={onPick} />
    </SessionGroupTitle>
  ));
}
