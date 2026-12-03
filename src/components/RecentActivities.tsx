import { useCallback, useMemo, useState } from 'react';
import { FAMILY_ACCENT } from '../core/activities';
import { sportFamily } from '../core/sportProfiles';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { RECENT_ACTIVITIES_MAX, recentActivities } from '../library/recentActivities';
import RouteRow from './RouteRow';
import SessionRow from './SessionRow';
import './RecentActivities.css';

/**
 * Rangée « Dernières activités » de la page Sport (lot 285) : les dernières
 * sessions réalisées et itinéraires planifiés, mêlés, du plus récent au plus
 * ancien (`recentActivities`), chacun dans sa ligne habituelle, la même que
 * dans sa bibliothèque (`SessionRow`) ou la liste des itinéraires (`RouteRow`) :
 * chiffres, vignette, actions, toucher qui ouvre l'analyse ou l'itinéraire.
 * Liseré à la couleur de la famille de chaque ligne. Rien tant qu'il n'y a
 * aucune ligne à montrer.
 */
export default function RecentActivities() {
  const { sessions, folderLabel } = useLibraryFields('sessions', 'folderLabel');
  const { routes } = useRouteLibrary();
  const { activities, isShown } = useVisibility();
  const recent = useMemo(
    () => recentActivities(sessions, routes, activities, isShown, RECENT_ACTIVITIES_MAX),
    [sessions, routes, activities, isShown]
  );
  const [confirmFile, setConfirmFile] = useState<string | null>(null);
  const cancelDelete = useCallback(() => setConfirmFile(null), []);

  if (recent.length === 0) return null;
  return (
    <section className="recent-activities" aria-labelledby="recent-activities-title">
      <h2 id="recent-activities-title" className="recent-activities__title">Dernières activités</h2>
      <ul className="lib-list">
        {recent.map((entry) => {
          if (entry.kind === 'route') {
            return <RouteRow key={`itineraire:${entry.route.base}`} saved={entry.route} activities={activities} preview />;
          }
          const family = sportFamily(entry.activity.base);
          return (
            <SessionRow
              key={`session:${entry.session.file}`}
              session={entry.session}
              activity={entry.activity}
              activities={activities}
              family={family}
              fromActivityId={null}
              folderLabel={folderLabel}
              confirming={confirmFile === entry.session.file}
              onAskDelete={setConfirmFile}
              onCancelDelete={cancelDelete}
              accent={FAMILY_ACCENT[family]} />
          );
        })}
      </ul>
    </section>
  );
}
