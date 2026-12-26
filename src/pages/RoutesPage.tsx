import { plural } from '../core/basics';
import { STORAGE_KEYS } from '../core/storageKeys';
import { useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import MemoryStatus from '../components/MemoryStatus';
import ActivityFilterTabs from '../components/ActivityFilterTabs';
import RouteList from '../components/RouteList';
import { IconFile, IconRoute } from '../components/icons';
import { RouteRowActions } from '../components/RouteMenu';
import Card from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import { activityCounts } from '../core/activities';
import { HOME_PATH } from '../core/parentPage';
import { usePreviewCleanup } from '../hooks/usePreviewCleanup';
import { useRouteLibrary, type SavedRoute } from '../hooks/useRouteLibrary';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { ROUTE_SORTS, isRouteSort, routeActivity, routeDistanceM, shownRoutes, sortRoutes, type RouteSort } from '../planning/routeList';
import { plainError } from '../platform/errorText';
import { readPickedFile } from '../platform/files';
import { isNativeApp } from '../platform/runtime';
import { routeDisplayName } from '../library/routeName';
import { useDeletesToTrash } from '../hooks/useTrash';
import { jsonStore } from '../platform/storage';
import './RoutesPage.css';

/**
 * Tous les itinéraires planifiés (point 68), ouverts depuis la carte de
 * l'accueil, qui n'en montre que les derniers : tri au choix, retenu sur
 * l'appareil (`tracker.routeList`), et onglets par activité. Chaque ligne
 * ouvre l'itinéraire, ou part dessus (« Partir »). Ceux d'une activité
 * cachée dans Réglages n'y sont pas (§10, point 100).
 *
 * Lot 194 : « Partager » envoie le GPX d'un itinéraire, sa fiche en extension,
 * vers une autre application ; « Importer un itinéraire » range celui d'un GPX
 * choisi dans les fichiers, souligné dans la liste. Lot 236 : le « … » de chaque
 * ligne (`RouteRowActions`) porte « Partager l'image », « Partager le GPX » et
 * « Supprimer », confirmé dans le menu.
 */

const PREFS_KEY = STORAGE_KEYS.routeList;
/** Onglet des itinéraires rangés sans activité connue. */
const WITHOUT_ACTIVITY = '';

const readSort = (): RouteSort => {
  const stored = jsonStore.read<{ sort?: unknown }>(PREFS_KEY)?.sort;
  return isRouteSort(stored) ? stored : 'recent';
};

function RoutesPage() {
  const { routes: allRoutes, loaded, error, canSave, importGpx, remove } = useRouteLibrary();
  // La liste complète, activités cachées comprises : les vignettes gardées des itinéraires supprimés sont oubliées.
  const { folderLabel } = useLibraryFields('folderLabel');
  usePreviewCleanup('itineraires', folderLabel,
    useMemo(() => (loaded && error === null ? allRoutes.map((r) => r.base) : null), [loaded, error, allRoutes]));
  /** Programme Windows : l'itinéraire supprimé part à la corbeille, et le bouton le dit. */
  const toTrash = useDeletesToTrash();
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const { activities, isShown } = useVisibility();
  const routes = useMemo(() => shownRoutes(allRoutes, activities, isShown), [allRoutes, activities, isShown]);
  const [sort, setSortState] = useState<RouteSort>(readSort);
  const setSort = (next: RouteSort) => {
    setSortState(next);
    jsonStore.write(PREFS_KEY, { sort: next });
  };
  const [filter, setFilter] = useState<string | null>(null);

  const counts = useMemo(() => activityCounts(routes.map((r) => routeActivity(r, activities)), activities), [routes, activities]);
  const withoutActivity = routes.filter((r) => routeActivity(r, activities) === null).length;
  const distances = useMemo(() => new Map(routes.map((r) => [r.base, routeDistanceM(r.record)])), [routes]);
  const shown = useMemo(() => {
    const filtered = filter === null
      ? routes
      : routes.filter((r) => (routeActivity(r, activities)?.id ?? WITHOUT_ACTIVITY) === filter);
    return sortRoutes(filtered, sort, (r) => distances.get(r.base) ?? 0, (r) => routeDisplayName(r.record));
  }, [routes, activities, filter, sort, distances]);
  /** Range l'itinéraire du GPX choisi ; le champ est vidé pour accepter de reprendre le même fichier. */
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setNote(null);
    try {
      const saved = await importGpx(await readPickedFile(file), file.name);
      setFilter(null);
      setImported(saved.base);
      setNote({ text: `« ${routeDisplayName(saved.record)} » est rangé dans vos itinéraires.`, error: false });
    } catch (err) {
      setNote({ text: plainError(err, 'Import impossible.'), error: true });
    }
  };

  /** Supprime l'itinéraire confirmé dans son menu ; un échec est dit. */
  const deleteRoute = async (saved: SavedRoute) => {
    setNote(null);
    try {
      await remove(saved);
      if (imported === saved.base) setImported(null);
    } catch (err) {
      setNote({ text: plainError(err, 'Suppression impossible.'), error: true });
    }
  };

  const tabCount = counts.length + (withoutActivity > 0 ? 1 : 0);

  return (
    <div className="ui-page routes-page" style={{ '--tab-accent': 'var(--neutral-accent)' } as React.CSSProperties}>
      <PageHeader
        title="Itinéraires planifiés"
        back={{ to: HOME_PATH, label: 'Sport' }}
        subtitle={loaded ? plural(routes.length, 'itinéraire') : undefined} />

      <MemoryStatus compact />
      {error && <div className="ui-alert ui-alert--danger">{error}</div>}

      {/* Une seule rangée sur ordinateur (lot 357) ; ailleurs, `routes-bar` n'a pas de boîte. */}
      <div className="routes-bar">
      <div className="ui-flex-between ui-wrap">
        {routes.length > 0 && (
          <label className="ui-row-s2 ui-center ui-text-m">
            <span className="ui-eyebrow">Trier</span>
            <select className="ui-field ui-field--s" value={sort} onChange={(e) => isRouteSort(e.target.value) && setSort(e.target.value)}>
              {ROUTE_SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
        )}
        <span className="ui-row-s2 ui-wrap ui-ml-auto">
          {canSave && (
            <label className="ui-btn ui-btn--secondary ui-btn--s">
              <IconFile size={16} />
              Importer un itinéraire
              {/* Sur le téléphone, pas de filtre : Android grise parfois les GPX. Le contenu est vérifié à la lecture. */}
              <input type="file" accept={isNativeApp() ? undefined : '.gpx'} hidden onChange={(e) => void importFile(e)} />
            </label>
          )}
          <Link to="/itineraires" className="ui-btn ui-btn--primary ui-btn--s">
            <IconRoute size={18} /> Planifier
          </Link>
        </span>
      </div>

      {note && <div className={`ui-alert ${note.error ? 'ui-alert--danger' : 'ui-alert--success'}`}>{note.text}</div>}

      {tabCount > 1 && (
        <ActivityFilterTabs total={routes.length} counts={counts} selected={filter} onSelect={setFilter}
          withoutCount={withoutActivity} withoutId={WITHOUT_ACTIVITY} />
      )}
      </div>

      {/* Itinéraires en lignes de session (lot 282), sans carte autour ; la carte ne porte que la liste vide. */}
      {shown.length > 0 ? (
        <RouteList routes={shown} activities={activities} currentBase={imported} previews
          actions={(saved) => (
            <RouteRowActions saved={saved} activities={activities} toTrash={toTrash}
              onDelete={(s) => void deleteRoute(s)} onNote={setNote} />
          )} />
      ) : (
        <Card>
          <p className="ui-hint ui-hint--m">
            Aucun itinéraire pour l'instant. <Link to="/itineraires">Planifiez-en un</Link> : il apparaîtra ici, prêt à suivre.
          </p>
        </Card>
      )}
    </div>
  );
}

export default RoutesPage;
