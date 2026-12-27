import { Suspense, lazy, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import mapDrawing from '../assets/accueil/carte-sorties.svg';
import recentPhoto from '../assets/accueil/entete-accueil.webp';
import vignetteAPied from '../assets/accueil/vignette-a-pied.webp';
import vignetteFractionne from '../assets/accueil/vignette-fractionne.webp';
import vignetteSurf from '../assets/accueil/vignette-surf.webp';
import vignetteVelo from '../assets/accueil/vignette-velo.webp';
import vignetteVoile from '../assets/accueil/vignette-voile.webp';
import bannerCourse from '../assets/bandeaux/course.webp';
import bannerFractionne from '../assets/bandeaux/fractionne.webp';
import bannerSurf from '../assets/bandeaux/surf.webp';
import bannerVelo from '../assets/bandeaux/velo.webp';
import bannerVoile from '../assets/bandeaux/voile.webp';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import { OpeningPrompts } from '../components/ProfilePrompt';
import TutorialOfDay from '../components/TutorialOfDay';
import { FAMILY_ICON } from '../components/familyIcons';
import { IconFlag, IconHistory, IconMap, IconRoute } from '../components/icons';
import { FAMILY_ACCENT, FAMILY_LABEL } from '../core/activities';
import type { SportFamily } from '../core/sportProfiles';
import { MAP_PATH, RECENT_PATH, libraryPath } from '../core/parentPage';
import { useRecentActivities } from '../hooks/useRecentActivities';
import { OUTINGS_MAP_TITLE, outingsTotals, outingsTotalsText } from '../library/outingsView';
import { RECENT_ACTIVITIES_TITLE, recentActivitiesCount } from '../library/recentActivities';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { useFirstRun } from '../hooks/useFirstRun';
import { SCREEN_BREAKPOINTS } from '../hooks/useNarrowScreen';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { shownRoutes } from '../planning/routeShown';
import { tutorialCardGate } from '../tutorials/tutorials';
import './Home.css';

/**
 * Ligne de la dernière activité (lots 285 et 285b), chargée à part : elle tire la vignette des sessions et le calcul
 * des itinéraires, que les cartes des familles n'attendent pas.
 */
const RecentActivities = lazy(() => import('../components/RecentActivities'));

/**
 * Accueil, sur la maquette du 22/10 : sans bandeau (logo, version et salut sont
 * en tête du Profil, lot 277) ; une carte par famille visible, ses activités visibles
 * en sous-titre et sa photo fondue dans sa couleur (après les cartes de la
 * mémoire, des autorisations, le pop-up du profil, la ligne de la dernière
 * activité, lots 285 et 285b, et la leçon du jour des tutoriels, chacune s'il y a
 * lieu), précédées de celle des activités récentes (lot 285b) et de celle de la carte
 * des sorties (lot 345) ; puis créer un parcours et
 * la liste des itinéraires planifiés (leur nombre dès que la mémoire est prête),
 * sur un fond de courbes de niveau. Enregistrer est le bouton rond de la barre
 * du bas. Une famille cachée dans Réglages n'y a pas sa carte, une activité
 * cachée ni son nom ni ses itinéraires (§10, point 100).
 */

const FAMILY_PHOTO: Record<SportFamily, string> = {
  voile: vignetteVoile,
  course: vignetteAPied,
  velo: vignetteVelo,
  surf: vignetteSurf,
  fractionne: vignetteFractionne,
};

/** Photos des tuiles de l'ordinateur, plus grandes : celles des bandeaux des bibliothèques. */
const FAMILY_WIDE_PHOTO: Record<SportFamily, string> = {
  voile: bannerVoile,
  course: bannerCourse,
  velo: bannerVelo,
  surf: bannerSurf,
  fractionne: bannerFractionne,
};

function Home() {
  const { status, error, sessions } = useLibraryFields('status', 'error', 'sessions');
  const backdrop = useFavoriteBackdrop();
  const { routes: allRoutes, loaded: routesLoaded } = useRouteLibrary();
  const { activities, families, isShown, shownActivities } = useVisibility();
  const routes = useMemo(() => shownRoutes(allRoutes, activities, isShown), [allRoutes, activities, isShown]);
  const { recent } = useRecentActivities();
  const latest = useMemo(() => recent.slice(0, 1), [recent]);
  const recentCount = recentActivitiesCount(recent);
  // D'après les fiches seules : aucun GPX lu ici, ni aucune trace gardée.
  const mapCount = useMemo(() => outingsTotalsText(outingsTotals(sessions, activities, isShown)), [sessions, activities, isShown]);
  // Premier lancement sur le téléphone, ou dossier devenu inaccessible : la mémoire d'abord. Une erreur
  // (écriture refusée, réglages du dossier illisibles) se voit aussi dès l'accueil.
  const memoryNeedsAction = status === 'unavailable' || status === 'needs-permission' || error !== null;
  /** La carte des autorisations paraît-elle ? `null` tant qu'elle n'a pas lu les autorisations. */
  const [permissionsShown, setPermissionsShown] = useState<boolean | null>(null);
  /** Le pop-up du profil s'ouvre-t-il ? `null` tant qu'il n'a pas tranché. */
  const [profileShown, setProfileShown] = useState<boolean | null>(null);
  /** Fenêtre du premier lancement du programme Windows : la leçon du jour attend qu'elle soit fermée (lot 367). */
  const firstRunOpen = useFirstRun().step !== null;
  const tutorialGate = firstRunOpen ? 'wait' : tutorialCardGate({ memoryNeedsAction, memoryReady: status === 'ready', permissionsShown, profileShown });

  return (
    <div className="ui-page ui-page--backdrop home">
      <PageBackdrop variant={backdrop} />
      {memoryNeedsAction && <MemoryStatus />}
      {/* Le dossier de la mémoire d'abord, puis les autorisations (téléphone seulement, s'il en manque), puis le profil,
          s'il manque un champ, une fois par lancement (Profil et accueil confondus) ; jamais par-dessus ces deux cartes. */}
      <OpeningPrompts memoryNeedsAction={memoryNeedsAction} memoryReady={status === 'ready'}
        onPermissionsDecided={setPermissionsShown} onProfileDecided={setProfileShown} />
      {/* La dernière session ou le dernier itinéraire, en entier, sous les seules cartes d'alerte (lots 285 et 285b). */}
      <Suspense fallback={null}>
        <RecentActivities entries={latest} activities={activities} title="Dernière activité" from={null} />
      </Suspense>
      {/* Puis la leçon du jour des tutoriels, jamais par-dessus l'une d'elles (elle attend alors le lancement suivant). */}
      <TutorialOfDay gate={tutorialGate} />

      {/* Une grille de tuiles sur ordinateur (lot 357) ; ailleurs, `home-tiles` n'a pas de boîte. */}
      <div className="home-tiles">
      <nav className="home-families" aria-label="Sports">
        {/* Les activités récentes en tête, sur une couleur hors famille (lot 285b) : leur nombre en sous-titre, la
            dernière étant déjà au-dessus. */}
        <Link to={RECENT_PATH} className="home-family home-family--recent">
          <IconHistory size={29} className="home-family__icon" />
          <span className="home-family__text">
            <span className="home-family__name">{RECENT_ACTIVITIES_TITLE}</span>
            {recentCount && <span className="home-family__activities">{recentCount}</span>}
          </span>
          <img className="home-family__photo" src={recentPhoto} alt="" />
        </Link>
        <Link to={MAP_PATH} className="home-family home-family--map">
          <IconMap size={29} className="home-family__icon" />
          <span className="home-family__text">
            <span className="home-family__name">{OUTINGS_MAP_TITLE}</span>
            {mapCount && <span className="home-family__activities">{mapCount}</span>}
          </span>
          <img className="home-family__photo" src={mapDrawing} alt="" />
        </Link>
        {families.map((family) => {
          const Icon = FAMILY_ICON[family];
          const names = shownActivities(family).map((a) => a.name).join(', ');
          return (
            <Link key={family} to={libraryPath(family)} className="home-family"
              style={{ '--family-color': FAMILY_ACCENT[family] } as CSSProperties}>
              <Icon size={29} className="home-family__icon" />
              <span className="home-family__text">
                <span className="home-family__name">{FAMILY_LABEL[family]}</span>
                {names && <span className="home-family__activities">{names}</span>}
              </span>
              {/* La vignette fait 225 px de large ; les grandes tuiles de l'ordinateur prennent la photo de la bibliothèque. */}
              <picture className="home-family__picture">
                <source media={SCREEN_BREAKPOINTS.desktop} srcSet={FAMILY_WIDE_PHOTO[family]} />
                <img className="home-family__photo" src={FAMILY_PHOTO[family]} alt="" />
              </picture>
            </Link>
          );
        })}
      </nav>

      <div className="home-actions">
        <Link to="/itineraires" className="home-action home-action--edge">
          <IconRoute size={18} /> <span>Créer un parcours</span>
        </Link>
        <Link to="/itineraires/liste" className="home-action">
          <IconFlag size={18} /> <span>Itinéraires planifiés{routesLoaded ? ` (${routes.length})` : ''}</span>
        </Link>
      </div>
      </div>
    </div>
  );
}

export default Home;
