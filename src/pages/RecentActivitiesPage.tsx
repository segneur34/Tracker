import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import photo from '../assets/accueil/entete-accueil.webp';
import LibraryBanner from '../components/LibraryBanner';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import RecentActivities from '../components/RecentActivities';
import SessionGroupTitle from '../components/SessionGroupTitle';
import SessionSortPicker from '../components/SessionSortPicker';
import { IconHistory, IconPin } from '../components/icons';
import { plural } from '../core/basics';
import { FROM_RECENT, isTraceless, spotFilterOf, type RecentOrigin } from '../core/parentPage';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { useRecentActivities, useTracelessActivities } from '../hooks/useRecentActivities';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { sessionSortUnits, useSessionSort } from '../hooks/useSessionSort';
import { TRACELESS_TITLE } from '../library/outingsView';
import { RECENT_ACTIVITIES_TITLE, recentActivitiesCount } from '../library/recentActivities';
import { ordersBy, sortBySession } from '../library/sessionSort';

/**
 * Activités récentes (lot 285b), ouvertes par leur carte en tête des familles de la page Sport, qui est leur page
 * au-dessus : les dernières sessions et itinéraires mêlés (`RECENT_ACTIVITIES_MAX`), chacun dans sa ligne habituelle.
 * Mise en page d'une bibliothèque : bandeau photo (celle du Profil, aucune famille n'y étant seule), fond du sport
 * préféré, défilement retenu au retour d'une analyse, qui revient ici (`FROM_RECENT`).
 * Avec `?lieu=` (lot 300, médaillon « Spot préféré » du Profil, qui est alors sa page au-dessus) : toutes les sessions
 * de ce lieu dans la période du Profil, sans itinéraire ; le bandeau porte le nom du lieu et leur nombre.
 * Avec `?sanstrace=1` (lot 345, « Les voir » de la carte des sorties, qui est alors sa page au-dessus) : toutes les
 * sorties sans trace, celles que la carte compte à part.
 * Ces deux listes, faites de sessions seulement, se trient comme une bibliothèque (lot 372) ; les dernières activités
 * restent par date.
 */
function RecentActivitiesPage() {
  const { status } = useLibraryFields('status');
  const { loaded } = useRouteLibrary();
  const backdrop = useFavoriteBackdrop();
  const { search } = useLocation();
  const spot = spotFilterOf(search);
  const traceless = spot === null && isTraceless(search);
  const { recent: latest, activities } = useRecentActivities(spot);
  const without = useTracelessActivities(traceless);
  const recent = traceless ? without : latest;
  useRetainedScroll(spot ? `recentes:${spot.name}` : traceless ? 'recentes:sanstrace' : 'recentes', status !== 'opening');
  const [order, setOrder] = useSessionSort();
  const sortable = spot !== null || traceless;
  /** Paliers d'une liste triable, `null` pour les dernières activités. */
  const groups = useMemo(
    () => (sortable ? sortBySession(recent.filter((entry) => entry.kind === 'session'), (entry) => entry.session, order) : null),
    [sortable, recent, order]
  );
  const count = spot ? plural(recent.length, 'session') : recentActivitiesCount(recent);
  const from: RecentOrigin = spot ? { ...FROM_RECENT, lieu: spot.name, periode: spot.period ?? undefined }
    : traceless ? { ...FROM_RECENT, sansTrace: true } : FROM_RECENT;
  const title = spot ? spot.name : traceless ? TRACELESS_TITLE : RECENT_ACTIVITIES_TITLE;
  const none = spot ? 'Aucune session à ce lieu.' : traceless ? 'Aucune sortie sans trace.' : "Aucune sortie ni itinéraire pour l'instant.";

  return (
    <div className="ui-page ui-page--backdrop lib-page">
      <PageBackdrop variant={backdrop} />
      <LibraryBanner photo={photo} icon={spot ? <IconPin size={44} /> : <IconHistory size={44} />} title={title}>
        {count && <p className="lib-banner__count">{count}</p>}
      </LibraryBanner>
      <MemoryStatus compact />
      {status === 'ready' && loaded && recent.length === 0 && <p className="ui-hint ui-hint--m">{none}</p>}
      {groups && recent.length > 1 && <SessionSortPicker order={order} onChange={setOrder} inline />}
      {groups ? groups.map((group, rank) => (
        <SessionGroupTitle key={rank} group={group} order={order}
          units={sessionSortUnits(group.items.map((entry) => entry.activity))}>
          <RecentActivities entries={group.items} activities={activities} from={from}
            withAverage={ordersBy(order, 'avgSpeed')} withMax={ordersBy(order, 'maxSpeed')} />
        </SessionGroupTitle>
      )) : <RecentActivities entries={recent} activities={activities} from={from} />}
    </div>
  );
}

export default RecentActivitiesPage;
