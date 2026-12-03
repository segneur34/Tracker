import { plural } from '../core/basics';
import { settingsTrashPath } from '../core/parentPage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageBackdrop from '../components/PageBackdrop';
import { hasField } from '../components/fieldFamilies';
import { FAMILY_ICON } from '../components/familyIcons';
import { IconChevronDown, IconChevronUp, IconHelp, IconTrash } from '../components/icons';
import SegmentedControl from '../components/ui/SegmentedControl';
import { SESSION_SORTS, SESSION_SORT_DEFAULT, isSessionSort, sortSessions, type SessionSort } from '../library/sessionSort';
import { jsonStore } from '../platform/storage';
import ActivityFilterTabs from '../components/ActivityFilterTabs';
import ImportButtons from '../components/ImportButtons';
import { useHelp } from '../components/helpContext';
import MemoryStatus from '../components/MemoryStatus';
import RefreshLibraryButton from '../components/RefreshLibraryButton';
import RouteList from '../components/RouteList';
import SessionRow from '../components/SessionRow';
import TrainingHub from '../components/TrainingHub';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import MoreMenu from '../components/ui/MoreMenu';
import { FAMILY_ACCENT, FAMILY_LABEL, activitiesOfFamily, activityCounts, sessionActivity, type Activity } from '../core/activities';
import { sportFamily, type SportFamily } from '../core/sportProfiles';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { useRouteLibrary } from '../hooks/useRouteLibrary';
import { useHasTrash } from '../hooks/useTrash';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { PLANNING_FAMILIES } from '../settings/activitySettings';
import { useVisibility } from '../hooks/useSportSettings';
import type { LibrarySession } from '../library/record';
import { routeActivity, routesOfFamily } from '../planning/routeList';
import { isNativeApp } from '../platform/runtime';
import { previewStore } from '../library/previewStore';
import { previewImageStore } from '../library/previewImageStore';
import bannerCourse from '../assets/bandeaux/course.webp';
import bannerFractionne from '../assets/bandeaux/fractionne.webp';
import bannerSurf from '../assets/bandeaux/surf.webp';
import bannerVelo from '../assets/bandeaux/velo.webp';
import bannerVoile from '../assets/bandeaux/voile.webp';
import './SessionLibrary.css';

/**
 * Bibliothèque d'une famille : Voile, À pied, Vélo, Surf, Entraînement (l'ancien Fractionné, 24/10). La liste des
 * sessions de la mémoire, filtrable par activité (`?activite=<id>` pour
 * arriver filtré, depuis l'accueil), les sessions à classer, l'import de GPX
 * ou d'un dossier entier, la suppression. La vue « Planifiées »
 * (`?vue=planifiees`) montre à la place les itinéraires de la famille, filtrés
 * par les mêmes onglets d'activité ; le fractionné et le surf, qui ne planifient pas, n'en ont pas.
 *
 * Les sessions et itinéraires d'une activité cachée dans Réglages n'y sont
 * pas, une ligne dit combien ; la page d'une famille cachée, ouverte par son
 * adresse, montre tout et le rappelle (§10, point 100).
 */

/** Tournure de chaque famille dans « Aucune session … » et photo de son bandeau (refonte du 22/10) ; nom et couleur : `FAMILY_LABEL`, `FAMILY_ACCENT`. */
const FAMILY: Record<SportFamily, { title: string; accent: string; of: string; banner: string }> = {
  voile: { title: FAMILY_LABEL.voile, accent: FAMILY_ACCENT.voile, of: 'de voile', banner: bannerVoile },
  course: { title: FAMILY_LABEL.course, accent: FAMILY_ACCENT.course, of: 'à pied', banner: bannerCourse },
  velo: { title: FAMILY_LABEL.velo, accent: FAMILY_ACCENT.velo, of: 'de vélo', banner: bannerVelo },
  fractionne: { title: FAMILY_LABEL.fractionne, accent: FAMILY_ACCENT.fractionne, of: "d'entraînement", banner: bannerFractionne },
  surf: { title: FAMILY_LABEL.surf, accent: FAMILY_ACCENT.surf, of: 'de surf', banner: bannerSurf },
};

/** Activité d'une session d'après sa fiche (`sessionActivity`), `null` pour une session à classer. */
const activityOf = (session: LibrarySession, activities: Activity[]): Activity | null =>
  sessionActivity(activities, session.record.activityId, session.record.sport);

/**
 * Résumés refaits en tâche de fond (version du calcul, réglage d'activité changé), lot 37 : une
 * ligne tant qu'il en reste, lue à part pour que le compteur ne redessine pas la liste.
 */
function OutdatedSummaries() {
  const { toUpdate } = useLibraryFields('toUpdate');
  if (toUpdate <= 0) return null;
  return <p className="ui-hint ui-hint--m">{plural(toUpdate, 'session')} à mettre à jour</p>;
}

/** Tri choisi, propre à l'appareil et le même pour toutes les familles. */
const SORT_KEY = 'tracker.triBibliotheque';
const readSort = (): SessionSort => {
  const stored = jsonStore.read<{ sort?: unknown }>(SORT_KEY)?.sort;
  return isSessionSort(stored) ? stored : SESSION_SORT_DEFAULT;
};

/** Vignettes gardées des sessions disparues déjà oubliées dans ce lancement. */
let previewsPruned = false;

function SessionLibrary({ family }: { family: SportFamily }) {
  // Les champs lus seulement : ni le compteur du balayage ni les messages ne redessinent la liste.
  const library = useLibraryFields('sessions', 'status', 'scanning', 'folderLabel');
  // Une fois par lancement, la bibliothèque complète : les vignettes gardées des sessions qu'elle ne porte plus sont oubliées.
  // Vide, elle n'oublie rien (dossier mémoire mal ouvert) : la borne du magasin finit par les écarter.
  const complete = library.status === 'ready' && library.scanning === null && library.sessions.length > 0;
  useEffect(() => {
    if (!complete || previewsPruned) return;
    previewsPruned = true;
    const files = library.sessions.map((s) => s.file);
    void previewStore.prune(library.folderLabel, files);
    void previewImageStore.prune(library.folderLabel, files);
  }, [complete, library.folderLabel, library.sessions]);
  const { title, accent, banner } = FAMILY[family];
  const { activities, families, isShown } = useVisibility();
  /** Famille cachée, ouverte par son adresse : tout y est montré. */
  const familyHidden = !families.includes(family);
  const [params, setParams] = useSearchParams();
  // Le filtre d'activité vit dans l'adresse (lot 158) : il survit à une analyse ouverte puis fermée.
  const filter = params.get('activite') ?? 'all';
  const setFilter = (next: string) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next === 'all') updated.delete('activite');
    else updated.set('activite', next);
    return updated;
  }, { replace: true });
  const plans = PLANNING_FAMILIES.includes(family);
  const planned = plans && params.get('vue') === 'planifiees';
  const setPlanned = (next: boolean) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next) updated.set('vue', 'planifiees');
    else updated.delete('vue');
    return updated;
  }, { replace: true });
  const { routes } = useRouteLibrary();
  /** Bouton « Corbeille » du bandeau, là seulement où la mémoire en a une (dossier du disque ou du téléphone). */
  const hasTrash = useHasTrash();
  const folderHelp = useHelp('biblio:dossier');
  const helpOpen = folderHelp?.open ?? false;
  const [confirmFile, setConfirmFile] = useState<string | null>(null);
  const cancelDelete = useCallback(() => setConfirmFile(null), []);

  /** Activité de chaque session, calculée une fois par liste. */
  const activityByFile = useMemo(
    () => new Map(library.sessions.map((s) => [s.file, activityOf(s, activities)])),
    [library.sessions, activities]
  );
  /** Élément montré : visible, ou de la page d'une famille cachée ; sans activité, toujours. */
  const listed = useCallback(
    (activity: Activity | null | undefined) => familyHidden || !activity || isShown(activity),
    [familyHidden, isShown]
  );
  const allFamilySessions = useMemo(
    () => library.sessions.filter((s) => s.record.sport !== null && sportFamily(s.record.sport) === family),
    [library.sessions, family]
  );
  const familySessions = useMemo(
    () => allFamilySessions.filter((s) => listed(activityByFile.get(s.file))),
    [allFamilySessions, listed, activityByFile]
  );
  const unclassified = useMemo(() => library.sessions.filter((s) => s.record.sport === null), [library.sessions]);
  const allFamilyRoutes = useMemo(() => routesOfFamily(routes, activities, family), [routes, activities, family]);
  const familyRoutes = useMemo(
    () => allFamilyRoutes.filter((r) => listed(routeActivity(r, activities))),
    [allFamilyRoutes, listed, activities]
  );
  /** Éléments d'activités cachées, retirés de la vue. */
  const hiddenCount = planned ? allFamilyRoutes.length - familyRoutes.length : allFamilySessions.length - familySessions.length;
  /** Activités présentes dans la vue, dans l'ordre de Réglages puis celles de base, avec leur nombre d'éléments. */
  const counts = useMemo(
    () => activityCounts(
      planned ? familyRoutes.map((r) => routeActivity(r, activities)) : familySessions.map((s) => activityByFile.get(s.file) ?? null),
      activitiesOfFamily(activities, family)
    ),
    [planned, activities, family, familySessions, familyRoutes, activityByFile]
  );
  // Une activité sans élément ici (ou seule, donc sans onglets) : « tous », jamais une liste vide sans issue.
  const activeFilter = counts.length > 1 && counts.some((c) => c.activity.id === filter) ? filter : 'all';
  const [sort, setSortState] = useState<SessionSort>(readSort);
  const setSort = (next: SessionSort) => {
    setSortState(next);
    jsonStore.write(SORT_KEY, { sort: next });
  };
  const [sortOpen, setSortOpen] = useState(false);
  const shown = useMemo(
    () => sortSessions(activeFilter === 'all' ? familySessions : familySessions.filter((s) => activityByFile.get(s.file)?.id === activeFilter), sort),
    [activeFilter, familySessions, activityByFile, sort]
  );
  const shownRoutes = activeFilter === 'all' ? familyRoutes : familyRoutes.filter((r) => routeActivity(r, activities)?.id === activeFilter);
  const native = isNativeApp();
  /** Activités nommées dans le bandeau : celles de la famille montrées ici, dans l'ordre de Réglages. */
  const bannerActivities = useMemo(
    () => activitiesOfFamily(activities, family).filter(listed).map((a) => a.name).join(', '),
    [activities, family, listed]
  );
  const FamilyIcon = FAMILY_ICON[family];
  // La liste se rouvre là où on l'a laissée en revenant d'une analyse (lot 158).
  useRetainedScroll(`bibliotheque:${family}`, library.status !== 'opening');

  const row = (session: LibrarySession) => (
    <SessionRow
      key={session.file}
      session={session}
      activity={activityByFile.get(session.file) ?? null}
      activities={activities}
      family={family}
      fromActivityId={activeFilter === 'all' ? null : activeFilter}
      folderLabel={library.folderLabel}
      confirming={confirmFile === session.file}
      onAskDelete={setConfirmFile}
      onCancelDelete={cancelDelete} />
  );

  return (
    // Cadres au trait de 2 px à la couleur de la famille (lot 243) ; la voile et la course à pied posent leur fond en
    // image à la place du motif tuilé (lots 243 et 261), les autres familles gardent le leur.
    <div className={hasField(family) ? 'ui-page ui-page--backdrop lib-page has-field' : 'ui-page ui-page--backdrop lib-page'}
      style={{ '--lib-accent': accent, '--help-accent': accent, '--frame-line': accent, '--frame-width': 'var(--frame-width-sport)', ...(family === 'fractionne' ? { '--btn-accent': accent } : {}) } as React.CSSProperties}>
      <PageBackdrop variant={family} />
      {/* Bandeau photo de la famille : son icône, son nom, ses activités et le nombre de sessions ; « Corbeille » et « … » en haut à droite. */}
      <header className="ui-photo-banner lib-banner" style={{ '--banner': `url(${banner})` } as React.CSSProperties}>
        <div className="lib-banner__more">
          {/* Corbeille (lot 268) : mène à sa section de Réglages, ouverte ; le retour ramène ici, filtre compris. */}
          {hasTrash && (
            <Link to={settingsTrashPath(family, filter === 'all' ? null : filter)} className="lib-banner__trash"
              aria-label="Corbeille" title="Corbeille">
              <IconTrash size={20} />
            </Link>
          )}
          {/* Imports et mise à jour, de moindre usage : derrière « … », pour que la liste vienne tout de suite. */}
          <MoreMenu label="Importer, mettre à jour">
            {library.status === 'ready' && (
              <span className="ui-more__note">
                Mémoire : {library.folderLabel ?? 'ce navigateur'}, {library.sessions.length} session{library.sessions.length > 1 ? 's' : ''} en tout
              </span>
            )}
            <ImportButtons />
            <RefreshLibraryButton />
            <Button aria-expanded={helpOpen} onClick={() => folderHelp?.toggle()}>
              <IconHelp size={18} />
              À quoi sert « Ajouter les sessions d'un dossier » ?
            </Button>
          </MoreMenu>
        </div>
        <div className="lib-banner__title">
          <FamilyIcon size={44} />
          <div>
            <h1>{title}</h1>
            {bannerActivities && <p className="lib-banner__activities">{bannerActivities}</p>}
            <p className="lib-banner__count">{plural(familySessions.length, 'session')}</p>
          </div>
        </div>
      </header>

      <MemoryStatus compact />
      <OutdatedSummaries />
      {/* Entraînement : les types d'entraînement en tuiles, avant les sessions (24/10). */}
      {family === 'fractionne' && <TrainingHub />}
      {helpOpen && (
        <p className="ui-hint ui-hint--m">
          {native
            ? "« Ajouter les sessions d'un dossier » reprend celles d'un dossier Tracker copié depuis le PC ou un autre téléphone, notes comprises. On peut aussi copier les fichiers directement dans Documents › Tracker › sessions : ils apparaissent avec « Mettre à jour », ou au lancement suivant. Un dossier qui contient plusieurs activités de montre (fichiers .fit) demande confirmation : si la montre est prêtée, copiez d'abord vos seuls fichiers dans un dossier, ou choisissez-les un par un avec « Importer des GPX ou FIT »."
            : "« Ajouter les sessions d'un dossier » reprend celles d'un dossier Tracker copié depuis le téléphone ou un autre PC, notes comprises. Chrome demande alors s'il faut importer les fichiers « sur ce site » : ils restent sur ce PC, Tracker n'envoie rien sur internet. Le dossier mémoire de ce PC, lui, se choisit dans Réglages › Mémoire ; des fichiers copiés dedans pendant que Tracker est ouvert apparaissent avec « Mettre à jour ». Un dossier qui contient plusieurs activités de montre (fichiers .fit) demande confirmation : si la montre est prêtée, copiez d'abord vos seuls fichiers dans un dossier du PC, ou choisissez-les un par un avec « Importer des GPX ou FIT »."}
        </p>
      )}

      {familyHidden && (
        <p className="ui-hint ui-hint--m">
          {title} est caché dans <Link to="/parametres">Réglages</Link> : ni proposé, ni dans la barre. Ses sessions restent toutes ici.
        </p>
      )}

      {(plans || !planned) && (
        <div className="lib-toolbar" style={{ '--tab-accent': accent } as React.CSSProperties}>
          <div className="lib-toolbar__row">
            {plans && (
              <div className="ui-tabs" aria-label="Vue">
                <button type="button" className="ui-tab" aria-pressed={!planned} onClick={() => setPlanned(false)}>
                  réalisées ({familySessions.length})
                </button>
                <button type="button" className="ui-tab" aria-pressed={planned} onClick={() => setPlanned(true)}>
                  planifiées ({familyRoutes.length})
                </button>
              </div>
            )}
            {/* Tri des sessions réalisées : le bouton n'existe pas en vue « planifiées ». */}
            {!planned && (
              <button type="button" className="ui-tab lib-toolbar__sort" aria-expanded={sortOpen}                onClick={() => setSortOpen((open) => !open)}>
                Tris {sortOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
              </button>
            )}
          </div>
          {!planned && sortOpen && (
            <SegmentedControl<SessionSort> label="Trier les sessions" className="lib-toolbar__choice" accent={accent}
              items={SESSION_SORTS} value={sort} onChange={setSort} />
          )}
        </div>
      )}

      {counts.length > 1 && (
        <ActivityFilterTabs total={planned ? familyRoutes.length : familySessions.length} counts={counts} accent={accent}
          selected={activeFilter === 'all' ? null : activeFilter} onSelect={(id) => setFilter(id ?? 'all')} />
      )}

      {hiddenCount > 0 && (
        <p className="ui-hint ui-hint--m">
          Activités cachées : {hiddenCount} {planned ? 'itinéraire' : 'session'}{hiddenCount > 1 ? 's' : ''} en moins dans la liste.
          Elles se ré-affichent dans <Link to="/parametres">Réglages</Link>.
        </p>
      )}

      {/* Itinéraires en lignes de session (lot 282), sans carte autour ; la carte ne porte que la liste vide. */}
      {planned && (shownRoutes.length > 0 ? (
        <RouteList routes={shownRoutes} activities={activities} previews />
      ) : hiddenCount === 0 && (
        <Card>
          <p className="ui-hint ui-hint--m">
            Aucun itinéraire {FAMILY[family].of} pour l'instant.{' '}
            <Link to="/itineraires">Planifiez-en un</Link> et rangez-le sous une de ces activités : il apparaîtra ici.
          </p>
        </Card>
      ))}

      {!planned && unclassified.length > 0 && (
        <Card heading="À classer">
          <p className="ui-hint ui-hint--m">
            Traces dont l'activité n'est pas connue : choisissez-la pour les ranger en voile, à pied, à vélo, en surf ou en entraînement. Ouvrir l'une d'elles la demande d'abord.
          </p>
          <ul className="lib-list">{unclassified.map(row)}</ul>
        </Card>
      )}

      {planned ? null : shown.length > 0 ? (
        <ul className="lib-list">{shown.map(row)}</ul>
      ) : (
        library.status === 'ready' && !library.scanning && hiddenCount === 0 && (
          <Card>
            <p className="ui-hint ui-hint--m">
              Aucune session {FAMILY[family].of} pour l'instant. Enregistrez-en une, ou
              importez des GPX : ils sont rangés dans la mémoire et analysés ici.
            </p>
          </Card>
        )
      )}
    </div>
  );
}

export default SessionLibrary;
