import { Suspense, lazy, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import vignetteAPied from '../assets/accueil/vignette-a-pied.webp';
import vignetteFractionne from '../assets/accueil/vignette-fractionne.webp';
import vignetteSurf from '../assets/accueil/vignette-surf.webp';
import vignetteVelo from '../assets/accueil/vignette-velo.webp';
import vignetteVoile from '../assets/accueil/vignette-voile.webp';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import { OpeningPrompts } from '../components/ProfilePrompt';
import TutorialOfDay from '../components/TutorialOfDay';
import { FAMILY_ICON } from '../components/familyIcons';
import { IconFlag, IconRoute } from '../components/icons';
import { FAMILY_ACCENT, FAMILY_LABEL } from '../core/activities';
import type { SportFamily } from '../core/sportProfiles';
import { libraryPath } from '../core/parentPage';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { shownRoutes } from '../planning/routeShown';
import { tutorialCardGate } from '../tutorials/tutorials';
import './Home.css';

/**
 * Dernières activités (lot 285), chargées à part : leurs lignes tirent la vignette des sessions et le calcul des
 * itinéraires, que les cartes des familles n'attendent pas.
 */
const RecentActivities = lazy(() => import('../components/RecentActivities'));

/**
 * Accueil, sur la maquette du 22/10 : sans bandeau (logo, version et salut sont
 * en tête du Profil, lot 277) ; une carte par famille visible, ses activités visibles
 * en sous-titre et sa photo fondue dans sa couleur (après les cartes de la
 * mémoire, des autorisations, le pop-up du profil, la rangée « Dernières
 * activités », lot 285, et la leçon du jour des tutoriels, chacune s'il y a
 * lieu) ; puis créer un parcours et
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

function Home() {
  const { status, error } = useLibraryFields('status', 'error');
  const backdrop = useFavoriteBackdrop();
  const { routes: allRoutes, loaded: routesLoaded } = useRouteLibrary();
  const { activities, families, isShown, shownActivities } = useVisibility();
  const routes = useMemo(() => shownRoutes(allRoutes, activities, isShown), [allRoutes, activities, isShown]);
  // Premier lancement sur le téléphone, ou dossier devenu inaccessible : la mémoire d'abord. Une erreur
  // (écriture refusée, réglages du dossier illisibles) se voit aussi dès l'accueil.
  const memoryNeedsAction = status === 'unavailable' || status === 'needs-permission' || error !== null;
  /** La carte des autorisations paraît-elle ? `null` tant qu'elle n'a pas lu les autorisations. */
  const [permissionsShown, setPermissionsShown] = useState<boolean | null>(null);
  /** Le pop-up du profil s'ouvre-t-il ? `null` tant qu'il n'a pas tranché. */
  const [profileShown, setProfileShown] = useState<boolean | null>(null);
  const tutorialGate = tutorialCardGate({ memoryNeedsAction, memoryReady: status === 'ready', permissionsShown, profileShown });

  return (
    <div className="ui-page ui-page--backdrop home">
      <PageBackdrop variant={backdrop} />
      {memoryNeedsAction && <MemoryStatus />}
      {/* Le dossier de la mémoire d'abord, puis les autorisations (téléphone seulement, s'il en manque), puis le profil,
          s'il manque un champ, une fois par lancement (Profil et accueil confondus) ; jamais par-dessus ces deux cartes. */}
      <OpeningPrompts memoryNeedsAction={memoryNeedsAction} memoryReady={status === 'ready'}
        onPermissionsDecided={setPermissionsShown} onProfileDecided={setProfileShown} />
      {/* Les dernières sessions et itinéraires, sous les seules cartes d'alerte (lot 285). */}
      <Suspense fallback={null}>
        <RecentActivities />
      </Suspense>
      {/* Puis la leçon du jour des tutoriels, jamais par-dessus l'une d'elles (elle attend alors le lancement suivant). */}
      <TutorialOfDay gate={tutorialGate} />

      <nav className="home-families" aria-label="Sports">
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
              <img className="home-family__photo" src={FAMILY_PHOTO[family]} alt="" />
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
  );
}

export default Home;
