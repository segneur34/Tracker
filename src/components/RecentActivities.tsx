import { useCallback, useId, useState } from 'react';
import { FAMILY_ACCENT, type Activity } from '../core/activities';
import type { AnalysisFrom } from '../core/parentPage';
import { sportFamily } from '../core/sportProfiles';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import type { RecentActivity } from '../library/recentActivities';
import type { LibrarySession } from '../library/record';
import RouteRow from './RouteRow';
import SessionRow from './SessionRow';
import './RecentActivities.css';

/**
 * Lignes des activités récentes (lots 285 et 285b), données par `useRecentActivities` : sessions réalisées et
 * itinéraires planifiés mêlés, chacun dans sa ligne habituelle, la même que dans sa bibliothèque (`SessionRow`) ou la
 * liste des itinéraires (`RouteRow`) : chiffres, vignette, actions, toucher qui ouvre l'analyse ou l'itinéraire.
 * Liseré à la couleur de la famille de chaque ligne. La dernière seule sur la page Sport, sous son petit titre
 * (`title`) ; toutes sur la page des activités récentes, sans titre (le bandeau le porte). `from` : où ramène le
 * retour d'une analyse ouverte ici. Rien sans ligne à montrer.
 */
export default function RecentActivities({ entries, activities, title, from, withAverage, withMax, withTiles, onPick }: {
  entries: readonly RecentActivity<LibrarySession, SavedRoute>[];
  /** Toutes les activités, pour classer une session et nommer un itinéraire. */
  activities: Activity[];
  title?: string;
  from: AnalysisFrom;
  /** Liste triée par vitesse moyenne (`SessionRow`). */
  withAverage?: boolean;
  /** Liste triée par vitesse max (`SessionRow`). */
  withMax?: boolean;
  /** Deuxième rangée de chiffres sur ordinateur (`SessionRow`) ; ni la liste d'un lieu ni celle de la carte ne l'ont. */
  withTiles?: boolean;
  /** Toucher une sortie la choisit au lieu de l'ouvrir (`SessionRow`) ; stable. */
  onPick?: (file: string) => void;
}) {
  const { folderLabel } = useLibraryFields('folderLabel');
  const [confirmFile, setConfirmFile] = useState<string | null>(null);
  const cancelDelete = useCallback(() => setConfirmFile(null), []);
  const titleId = useId();

  if (entries.length === 0) return null;
  return (
    <section className="recent-activities" aria-labelledby={title ? titleId : undefined}>
      {title && <h2 id={titleId} className="recent-activities__title">{title}</h2>}
      <ul className="lib-list">
        {entries.map((entry) => {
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
              from={from}
              folderLabel={folderLabel}
              confirming={confirmFile === entry.session.file}
              onAskDelete={setConfirmFile}
              onCancelDelete={cancelDelete}
              accent={FAMILY_ACCENT[family]}
              withAverage={withAverage}
              withMax={withMax}
              withTiles={withTiles}
              choice={onPick && 'pick'}
              onChoose={onPick} />
          );
        })}
      </ul>
    </section>
  );
}
