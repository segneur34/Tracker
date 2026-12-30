import { useMemo } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import photo from '../assets/accueil/entete-accueil.webp';
import ActivityFilterTabs from '../components/ActivityFilterTabs';
import LibraryBanner from '../components/LibraryBanner';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import SessionSortPicker from '../components/SessionSortPicker';
import SortedSessions from '../components/SortedSessions';
import { IconMap, IconRoute, IconZone } from '../components/icons';
import { activityCounts } from '../core/activities';
import { plural } from '../core/basics';
import { MAP_PATH, MAP_RESUME_PATH, SELECTION_PATH, selectionOriginOf } from '../core/parentPage';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { useSelectedOutings } from '../hooks/useSelectedOutings';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useSessionSort } from '../hooks/useSessionSort';
import { useVisibility } from '../hooks/useSportSettings';
import { compareSelectionPath } from '../library/compareSelection';
import { NO_SIMILAR_TEXT, mapFiltersText, sameRouteText, selectionOf, selectionParams, selectionTitle, type OutingSelection } from '../library/outingSelection';
import { OUTING_FILTERS_DEFAULT, outingEntries, outingsReadingText } from '../library/outingsView';
import './SessionLibrary.css';
import './OutingSelectionPage.css';

/**
 * Sorties d'une sélection de la carte des sorties (lot 378), en page de liste comme une bibliothèque : bandeau photo
 * (celui des activités récentes, aucune famille n'y étant seule), onglets d'activité, tris et paliers, lignes
 * habituelles. L'adresse porte la sélection (`library/outingSelection.ts`) : les sorties d'une zone, avec les filtres
 * de la carte, ou celles semblables à une autre, depuis le début. « Voir sur la carte » : la carte avec elles seules.
 * La carte telle qu'on l'a quittée est sa page au-dessus ; une analyse ouverte d'ici y revient, même onglet et même
 * défilement.
 */
function OutingSelectionPage() {
  const { search } = useLocation();
  const parsed = selectionOf(search);
  // L'onglet d'activité, aussi dans l'adresse, ne change pas la sélection.
  const params = parsed && selectionParams(parsed).toString();
  const selection = useMemo(() => (params === null ? null : selectionOf(params)), [params]);
  if (params === null || selection === null) return <Navigate to={MAP_PATH} replace />;
  return <SelectionList key={params} selection={selection} params={params} />;
}

/** `params` : la sélection, telle que l'adresse de la carte la porte aussi. */
function SelectionList({ selection, params }: { selection: OutingSelection; params: string }) {
  const { status, scanning } = useLibraryFields('status', 'scanning');
  const { activities } = useVisibility();
  const backdrop = useFavoriteBackdrop();
  const zone = selection.kind === 'zone' ? selection.zone : null;
  const sourceFile = selection.kind === 'similar' ? selection.file : null;
  const filters = selection.kind === 'zone' ? selection.filters : OUTING_FILTERS_DEFAULT;
  const { traced, found, reading, settled } = useSelectedOutings(selection);
  const entries = useMemo(() => outingEntries(found?.shown ?? []), [found]);
  const source = sourceFile === null ? null : traced.find(({ file }) => file === sourceFile) ?? null;

  const { search } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = searchParams.get('activite');
  const setFilter = (next: string | null) => setSearchParams((current) => {
    const updated = new URLSearchParams(current);
    if (next === null) updated.delete('activite');
    else updated.set('activite', next);
    return updated;
  }, { replace: true });
  const counts = useMemo(() => activityCounts(entries.map((entry) => entry.activity), activities), [entries, activities]);
  // Une activité sans sortie ici (ou seule, donc sans onglets) : « tous », jamais une liste vide sans issue.
  const activeFilter = counts.length > 1 && counts.some((c) => c.activity.id === filter) ? filter : null;
  const shown = useMemo(
    () => (activeFilter === null ? entries : entries.filter((entry) => entry.activity.id === activeFilter)),
    [entries, activeFilter]
  );
  const [order, setOrder] = useSessionSort();
  const from = useMemo(() => selectionOriginOf(search), [search]);
  const compare = compareSelectionPath(selection, found?.shown ?? [], { from: `${SELECTION_PATH}?${from.search}`, activity: activeFilter });
  // Au retour d'une analyse, les traces déjà lues sont là dès le premier rendu. Attendre la fin d'une première lecture
  // remonterait la page sous les yeux de qui la parcourt déjà.
  useRetainedScroll(`selection:${params}`, status !== 'opening' && (settled || entries.length > 0));

  const count = entries.length;
  /** Sortie de départ supprimée, ou d'une activité cachée depuis. */
  const lost = sourceFile !== null && settled && scanning === null && source === null;
  const note = source ? sameRouteText(source) : zone ? mapFiltersText(filters) : null;
  const message = reading ? outingsReadingText(reading)
    : lost ? "La sortie de départ n'est plus sur la carte."
    : !settled ? null
    : zone && count === 0 ? 'Aucune sortie dans la zone.'
    : source && count === 1 ? NO_SIMILAR_TEXT : null;

  return (
    <div className="ui-page ui-page--backdrop lib-page">
      <PageBackdrop variant={backdrop} />
      <LibraryBanner photo={photo} icon={zone ? <IconZone size={44} /> : <IconRoute size={44} />} title={selectionTitle(selection.kind)}>
        {(count > 0 || settled) && <p className="lib-banner__count">{plural(count, 'sortie')}</p>}
      </LibraryBanner>
      <MemoryStatus compact />
      <div className="selection-head">
        <div className="selection-head__text">
          {note && <p className="ui-hint ui-hint--m">{note}</p>}
          {message && <p className="ui-hint ui-hint--m num" role="status">{message}</p>}
        </div>
        <div className="selection-head__actions">
          {compare && <Link to={compare} className="ui-btn ui-btn--secondary">Comparer</Link>}
          {/* Rien à montrer seul : la carte entière, telle qu'on l'a quittée. */}
          <Link to={count > 0 ? `${MAP_PATH}?${params}` : MAP_RESUME_PATH} className="ui-btn ui-btn--secondary">
            <IconMap size={20} />{count > 0 ? 'Voir sur la carte' : 'Retour à la carte'}
          </Link>
        </div>
      </div>
      {count > 1 && (
        <div className="lib-bar selection-bar">
          {counts.length > 1 && (
            <ActivityFilterTabs total={count} counts={counts} selected={activeFilter} onSelect={setFilter} accent="var(--neutral-accent)" />
          )}
          <SessionSortPicker order={order} onChange={setOrder} inline className="lib-toolbar__choice" />
        </div>
      )}
      <SortedSessions entries={shown} activities={activities} from={from} order={order} />
    </div>
  );
}

export default OutingSelectionPage;
