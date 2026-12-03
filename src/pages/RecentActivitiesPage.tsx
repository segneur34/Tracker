import photo from '../assets/accueil/entete-accueil.webp';
import LibraryBanner from '../components/LibraryBanner';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import RecentActivities from '../components/RecentActivities';
import { IconHistory } from '../components/icons';
import { FROM_RECENT } from '../core/parentPage';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { useRecentActivities } from '../hooks/useRecentActivities';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { RECENT_ACTIVITIES_TITLE, recentActivitiesCount } from '../library/recentActivities';

/**
 * Activités récentes (lot 285b), ouvertes par leur carte en tête des familles de la page Sport, qui est leur page
 * au-dessus : les dernières sessions et itinéraires mêlés (`RECENT_ACTIVITIES_MAX`), chacun dans sa ligne habituelle.
 * Mise en page d'une bibliothèque : bandeau photo (celle du Profil, aucune famille n'y étant seule), fond du sport
 * préféré, défilement retenu au retour d'une analyse, qui revient ici (`FROM_RECENT`).
 */
function RecentActivitiesPage() {
  const { status } = useLibraryFields('status');
  const { loaded } = useRouteLibrary();
  const backdrop = useFavoriteBackdrop();
  const { recent, activities } = useRecentActivities();
  useRetainedScroll('recentes', status !== 'opening');
  const count = recentActivitiesCount(recent);

  return (
    <div className="ui-page ui-page--backdrop lib-page">
      <PageBackdrop variant={backdrop} />
      <LibraryBanner photo={photo} icon={<IconHistory size={44} />} title={RECENT_ACTIVITIES_TITLE}>
        {count && <p className="lib-banner__count">{count}</p>}
      </LibraryBanner>
      <MemoryStatus compact />
      {status === 'ready' && loaded && recent.length === 0 && (
        <p className="ui-hint ui-hint--m">Aucune sortie ni itinéraire pour l'instant.</p>
      )}
      <RecentActivities entries={recent} activities={activities} from={FROM_RECENT} />
    </div>
  );
}

export default RecentActivitiesPage;
