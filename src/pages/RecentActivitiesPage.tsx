import { useLocation } from 'react-router-dom';
import photo from '../assets/accueil/entete-accueil.webp';
import LibraryBanner from '../components/LibraryBanner';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import RecentActivities from '../components/RecentActivities';
import { IconHistory, IconPin } from '../components/icons';
import { plural } from '../core/basics';
import { FROM_RECENT, spotFilterOf, type RecentOrigin } from '../core/parentPage';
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
 * Avec `?lieu=` (lot 300, médaillon « Spot préféré » du Profil, qui est alors sa page au-dessus) : toutes les sessions
 * de ce lieu dans la période du Profil, sans itinéraire ; le bandeau porte le nom du lieu et leur nombre.
 */
function RecentActivitiesPage() {
  const { status } = useLibraryFields('status');
  const { loaded } = useRouteLibrary();
  const backdrop = useFavoriteBackdrop();
  const { search } = useLocation();
  const spot = spotFilterOf(search);
  const { recent, activities } = useRecentActivities(spot);
  useRetainedScroll(spot ? `recentes:${spot.name}` : 'recentes', status !== 'opening');
  const count = spot ? plural(recent.length, 'session') : recentActivitiesCount(recent);
  const from: RecentOrigin = spot ? { ...FROM_RECENT, lieu: spot.name, periode: spot.period ?? undefined } : FROM_RECENT;

  return (
    <div className="ui-page ui-page--backdrop lib-page">
      <PageBackdrop variant={backdrop} />
      <LibraryBanner photo={photo} icon={spot ? <IconPin size={44} /> : <IconHistory size={44} />} title={spot ? spot.name : RECENT_ACTIVITIES_TITLE}>
        {count && <p className="lib-banner__count">{count}</p>}
      </LibraryBanner>
      <MemoryStatus compact />
      {status === 'ready' && loaded && recent.length === 0 && (
        <p className="ui-hint ui-hint--m">{spot ? 'Aucune session à ce lieu.' : "Aucune sortie ni itinéraire pour l'instant."}</p>
      )}
      <RecentActivities entries={recent} activities={activities} from={from} />
    </div>
  );
}

export default RecentActivitiesPage;
