import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import ActivityFilterTabs from '../components/ActivityFilterTabs';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import SelectionBar from '../components/SelectionBar';
import SessionPicker, { type PickerEntry } from '../components/SessionPicker';
import SessionRow from '../components/SessionRow';
import SessionSortPicker from '../components/SessionSortPicker';
import SortedSessions from '../components/SortedSessions';
import CompareMap from '../components/compare/CompareMap';
import CompareProgress from '../components/compare/CompareProgress';
import CompareTable from '../components/compare/CompareTable';
import { compareLinkState, type CompareLinkState } from '../components/compare/compareLink';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import { FAMILY_ACCENT, activityCounts, type Activity } from '../core/activities';
import { MAP_PATH, SELECTION_PATH, STATISTICS_PATH, compareAddressOf, comparePagePath, compareStartPath, parentPage, selectionSearchOf, type CompareAddress, type CompareFamily } from '../core/parentPage';
import { sportFamily, type SportFamily } from '../core/sportProfiles';
import { useCompareOutings, useComparison } from '../hooks/useComparison';
import { useComparePaths } from '../hooks/useComparePaths';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { SCREEN_BREAKPOINTS, useMediaQuery, useNarrowScreen } from '../hooks/useNarrowScreen';
import { useNow } from '../hooks/useNow';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useSelectedOutings } from '../hooks/useSelectedOutings';
import { useSessionSort } from '../hooks/useSessionSort';
import { effectiveDistanceUnit, useVisibility } from '../hooks/useSportSettings';
import { compareFamilyOf } from '../library/comparePath';
import { checkNote, leftOutText, otherSportText, showsOutside, startNote } from '../library/compareSelection';
import { compareTable, type CompareTable as Table } from '../library/compareTable';
import { COMPARED_MAX, awaitedText, comparedFiles, keptChecks, noNeighbourText, sharedText, tableDistance, type CompareOuting } from '../library/compareView';
import { selectionOf, selectionTitle, type OutingSelection } from '../library/outingSelection';
import { OUTINGS_MAP_TITLE, outingsReadingText } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import '../components/compare/compare.css';
import './OutingSelectionPage.css';
import './SessionLibrary.css';

/**
 * Comparer ses sorties (éléments 388 et 393, maquettes acceptées le 30/12), en trois écrans, au téléphone comme sur
 * ordinateur : choisir la sortie de départ dans la liste de Sport ; cocher les autres, parmi celles qui passent par les
 * mêmes chemins ; leurs temps côte à côte, section par section. Ouverte d'une sélection de la carte des sorties
 * (élément 394), elle ne part que d'elle, et propose ses sorties d'abord. Tout le choix est dans l'adresse (`core/parentPage.ts`).
 */
function ComparePage() {
  const { search } = useLocation();
  const address = useMemo(() => compareAddressOf(search), [search]);
  const origin = selectionSearchOf(address.from);
  const selection = useMemo(() => (origin === null ? null : selectionOf(origin)), [origin]);
  return selection ? <FromSelection address={address} selection={selection} /> : <Steps address={address} scope={null} />;
}

/** Sélection de la carte des sorties d'où part la comparaison (élément 394). */
interface Scope {
  kind: OutingSelection['kind'];
  outings: readonly { file: string; activity: Activity; family: SportFamily }[];
  files: ReadonlySet<string>;
  /** Lecture des traces de la carte en cours. */
  reading: string | null;
  progress: 'reading' | 'paused' | 'settled';
}

/** Une comparaison qui part d'une sélection : ses sorties, relues comme sa page les lit. */
function FromSelection({ address, selection }: { address: CompareAddress; selection: OutingSelection }) {
  const { found, reading, settled } = useSelectedOutings(selection);
  const text = reading && outingsReadingText(reading);
  const progress = settled ? 'settled' : reading?.paused ? 'paused' : 'reading';
  const scope = useMemo<Scope>(() => {
    const outings = found?.shown ?? [];
    return { kind: selection.kind, outings, files: new Set(outings.map((o) => o.file)), reading: text, progress };
  }, [selection, found, text, progress]);
  return <Steps address={address} scope={scope} />;
}

function Steps({ address, scope }: { address: CompareAddress; scope: Scope | null }) {
  return address.family !== null && address.file !== null
    ? <Comparing key={address.file} address={address} family={address.family} file={address.file} scope={scope} />
    : <StartChoice address={address} scope={scope} />;
}

const TITLE = 'Comparer des sorties';
const BACK_LABEL = { start: 'Sortie de départ', list: 'Choix des sorties', analysis: 'Analyse', statistics: 'Statistiques' } as const;

/** Lien de retour : la page au-dessus, comme le retour d'Android. */
const useBackLink = () => {
  const { pathname, search } = useLocation();
  const to = parentPage(pathname, search) ?? STATISTICS_PATH;
  const [path, query = ''] = to.split('?');
  const label = path === STATISTICS_PATH ? BACK_LABEL.statistics
    : path === MAP_PATH ? OUTINGS_MAP_TITLE
    : path === SELECTION_PATH ? selectionTitle(selectionOf(query)?.kind)
    : path !== pathname ? BACK_LABEL.analysis
    : compareAddressOf(query).file === null ? BACK_LABEL.start : BACK_LABEL.list;
  return { to, label };
};

/** Sorties avec leur fiche, que les lignes de liste montrent. */
const withSessions = (outings: readonly CompareOuting[], sessions: readonly LibrarySession[]): (PickerEntry & { outing: CompareOuting })[] => {
  const byFile = new Map(sessions.map((s) => [s.file, s]));
  return outings.flatMap((outing) => {
    const session = byFile.get(outing.file);
    return session ? [{ outing, session, activity: outing.activity }] : [];
  });
};

/** Lit d'avance les traces, sans rien montrer : les voisines de la sortie choisie viennent alors aussitôt. */
function PathPreparation({ files }: { files: readonly string[] }) {
  useComparePaths(files);
  return null;
}

/** Premier écran : la sortie de départ, dans une liste comme celle de Sport. */
function StartChoice({ address, scope }: { address: CompareAddress; scope: Scope | null }) {
  const { family } = address;
  const { sessions, status, scanning } = useLibraryFields('sessions', 'status', 'scanning');
  const { activities } = useVisibility();
  const favorite = useFavoriteBackdrop();
  const desktop = useMediaQuery(SCREEN_BREAKPOINTS.desktop);
  const navigate = useNavigate();
  const back = useBackLink();
  const [, setParams] = useSearchParams();
  const [order, setOrder] = useSessionSort();

  const onFoot = useCompareOutings('course');
  const cycling = useCompareOutings('velo');
  const outings = useMemo(
    () => (family === 'course' ? onFoot : family === 'velo' ? cycling : [...onFoot, ...cycling].sort((a, b) => b.startMs - a.startMs)),
    [family, onFoot, cycling]
  );
  const files = useMemo(() => outings.map((o) => o.file), [outings]);
  const inScope = scope?.files;
  const entries = useMemo(
    () => withSessions(inScope ? outings.filter((o) => inScope.has(o.file)) : outings, sessions).map(({ outing, session, activity }) => ({ kind: 'session' as const, session, activity, atMs: outing.startMs })),
    [outings, inScope, sessions]
  );
  const excluded = scope ? scope.outings.filter((o) => compareFamilyOf(o.activity.base) === null).map((o) => o.family) : [];
  const counts = useMemo(() => activityCounts(entries.map((entry) => entry.activity), activities), [entries, activities]);
  // Une activité sans sortie ici, ou seule : « tous », jamais une liste vide sans issue.
  const filter = counts.length > 1 && counts.some((c) => c.activity.id === address.activity) ? address.activity : null;
  const shown = useMemo(() => (filter === null ? entries : entries.filter((entry) => entry.activity.id === filter)), [entries, filter]);
  const setFilter = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id === null) next.delete('activite');
    else next.set('activite', id);
    return next;
  }, { replace: true });

  const choose = useCallback((file: string) => {
    const sport: CompareFamily = cycling.some((o) => o.file === file) ? 'velo' : 'course';
    navigate(comparePagePath({ ...address, family: sport, file, mixed: address.family === null }));
  }, [navigate, cycling, address]);

  useRetainedScroll(`comparer:depart|${family ?? 'tout'}${scope ? `|${address.from}` : ''}`, entries.length > 0);
  const walked = family === 'course' ? ' à pied' : family === 'velo' ? ' à vélo' : '';
  return (
    <div className="ui-page ui-page--wide ui-page--backdrop select-page compare-page">
      <PageBackdrop variant={family ?? favorite} />
      <PageHeader title={TITLE} back={back} />
      <MemoryStatus compact />
      {status === 'ready' && <PathPreparation files={files} />}
      {entries.length > 0 ? (
        <>
          <div className="compare-step">
            <h2>Choisissez la sortie de départ</h2>
            {scope && <p>{scope.reading ?? startNote(scope.kind, excluded)}</p>}
          </div>
          <div className="lib-bar selection-bar">
            {counts.length > 1 && (
              <ActivityFilterTabs total={entries.length} counts={counts} selected={filter} onSelect={setFilter}
                accent={family ? FAMILY_ACCENT[family] : 'var(--neutral-accent)'} />
            )}
            <SessionSortPicker order={order} onChange={setOrder} inline className="lib-toolbar__choice" />
          </div>
          <SortedSessions entries={shown} activities={activities} from={null} order={order} withTiles={desktop} onPick={choose} />
        </>
      ) : status === 'opening' || scanning || (status === 'ready' && scope && scope.progress !== 'settled') ? <p className="ui-hint" role="status">{scope?.reading ?? 'Lecture des sorties…'}</p>
        : status === 'ready' && (
          <section className="compare-panel">
            <p className="compare-big">{scope ? 'Aucune sortie à comparer ici' : `Aucune sortie${walked}`}</p>
            <p>{scope ? 'Seules les sorties à pied et à vélo se comparent.' : 'Il faut au moins deux sorties qui passent par les mêmes chemins.'}</p>
          </section>
        )}
    </div>
  );
}

/** Sortie de départ, rappelée dans sa ligne habituelle, et « Changer ». */
function BaseRow({ session, activity, onChange, withTiles }: { session: LibrarySession; activity: Activity; onChange: () => void; withTiles: boolean }) {
  const { folderLabel } = useLibraryFields('folderLabel');
  const family = sportFamily(activity.base);
  return (
    <ul className="lib-list">
      <SessionRow session={session} activity={activity} activities={[]} family={family} from={null} folderLabel={folderLabel}
        confirming={false} onAskDelete={() => {}} onCancelDelete={() => {}} accent={FAMILY_ACCENT[family]} withTiles={withTiles}
        choice="fixed" actions={<Button size="s" onClick={onChange}>Changer</Button>} />
    </ul>
  );
}

/** Deuxième et troisième écrans : les autres sorties à cocher, puis le tableau et la carte. */
function Comparing({ address, family, file, scope }: { address: CompareAddress; family: CompareFamily; file: string; scope: Scope | null }) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const back = useBackLink();
  const narrow = useNarrowScreen();
  const desktop = useMediaQuery(SCREEN_BREAKPOINTS.desktop);
  const nowMs = useNow();
  const { sessions } = useLibraryFields('sessions');
  const outings = useCompareOutings(family);
  const base = useMemo(() => withSessions(outings.filter((o) => o.file === file), sessions)[0] ?? null, [outings, sessions, file]);
  const comparison = useComparison(outings, base ? file : null);
  const unit = base ? effectiveDistanceUnit(base.activity) : 'km';

  const ready = comparison.step === 'ready' ? comparison : null;
  const neighbours = ready?.neighbours;
  const pending = ready === null || ready.awaited !== null;
  const found = useMemo(() => (neighbours ?? []).map((n) => n.outing.file), [neighbours]);
  const checked = useMemo(() => keptChecks(found, address.others, pending), [found, address, pending]);
  const compared = useMemo(() => {
    const files = comparedFiles(found, checked);
    return (neighbours ?? []).filter((n) => files.includes(n.outing.file));
  }, [neighbours, found, checked]);

  /** Tableau demandé : il attend ses sorties ; aucune à comparer, la liste à sa place. */
  const onTable = address.table && checked.length > 0 && comparison.step !== 'lost' && comparison.step !== 'unreadable';
  const path = ready?.path;
  const rules = base?.outing.rules;
  const table = useMemo<Table | null>(
    () => (onTable && compared.length > 0 && path && rules ? compareTable(path, compared.map((n) => n.path), rules) : null),
    [onTable, path, compared, rules]
  );
  // La section allumée ne vaut que pour son tableau : d'autres sorties cochées en changent les lignes.
  const [picked, setPicked] = useState<{ table: Table; section: number } | null>(null);
  const lit = table && picked?.table === table ? picked.section : null;
  const onLit = useCallback((section: number) => {
    if (table) setPicked((now) => (now?.table === table && now.section === section ? null : { table, section }));
  }, [table]);

  const check = (others: readonly string[]) => navigate(comparePagePath({ ...address, others, table: false }), { replace: true });
  const changeBase = () => navigate(compareStartPath(address));
  const showTable = () => navigate(comparePagePath({ ...address, others: checked, table: true }), { state: { fromList: true } satisfies CompareLinkState });
  const backToList = () => {
    if (compareLinkState(state).fromList) navigate(-1);
    else navigate(comparePagePath({ ...address, table: false }), { replace: true });
  };

  /** Sorties d'ailleurs montrées aussi (« Voir toutes »). */
  const [all, setAll] = useState(false);
  const near = useMemo<PickerEntry[]>(() => {
    const byFile = new Map((neighbours ?? []).map((n) => [n.outing.file, n.sharedM]));
    return withSessions((neighbours ?? []).map((n) => n.outing), sessions)
      .map(({ outing, ...entry }) => ({ ...entry, note: sharedText(byFile.get(outing.file)!, outing, unit) }));
  }, [neighbours, sessions, unit]);
  const elsewhere = useMemo(
    () => withSessions(outings.filter((o) => o.file !== file && !found.includes(o.file)), sessions), [outings, found, file, sessions]
  );

  /** Depuis une sélection : ses voisines d'abord, celles d'ailleurs avec « Voir toutes », ou déjà cochées. */
  const inside = useMemo(() => (scope ? near.filter(({ session }) => scope.files.has(session.file)) : near), [near, scope]);
  const outside = useMemo(() => (scope ? near.filter(({ session }) => !scope.files.has(session.file)) : []), [near, scope]);
  const complete = !pending && (scope === null || scope.progress === 'settled');
  const showOutside = scope !== null && ready !== null && showsOutside({
    inside: inside.map(({ session }) => session.file), outside: outside.map(({ session }) => session.file),
    checked, all, awaited: ready.awaited, selection: scope.progress,
  });
  // Tant que des traces manquent, les autres ne sont pas encore « autres » : seules celles déjà trouvées se montrent.
  const hidden = (complete ? elsewhere.length : 0) + (showOutside ? 0 : outside.length);
  const others = scope && complete ? scope.outings.filter((o) => o.file !== file && !found.includes(o.file)).map((o) => compareFamilyOf(o.activity.base)) : [];
  const leftOut = others.filter((f) => f === family).length;
  const otherSport = scope?.kind === 'similar' ? others.filter((f) => f !== null && f !== family).length : 0;

  // Le tableau s'ouvre en haut ; la liste se rouvre là où on l'a laissée.
  useRetainedScroll(`comparer:${file}|${onTable ? `tableau|${checked.join('|')}` : 'liste'}`, comparison.step !== 'searching');

  const message = comparison.step === 'searching' || (onTable && !table && ready) ? <p className="ui-hint compare-step" role="status">Recherche des sorties qui passent par les mêmes chemins…</p>
    : comparison.step === 'preparing' ? <section className="compare-panel"><CompareProgress {...comparison} /></section>
    : null;
  const awaited = ready?.awaited && <p className="ui-hint compare-step">{awaitedText(ready.awaited)}</p>;
  const style = { '--btn-accent': FAMILY_ACCENT[family] } as CSSProperties;

  if (onTable) {
    const change = <Button block={narrow} onClick={backToList}>Changer les sorties</Button>;
    return (
      <div className="ui-page ui-page--wide ui-page--backdrop compare-page compare-page--table"
        style={{ ...style, '--frame-line': FAMILY_ACCENT[family], '--frame-width': 'var(--frame-width-sport)' } as CSSProperties}>
        <PageBackdrop variant={family} />
        <div className="compare-top">
          <PageHeader title={TITLE} back={back} />
          {!narrow && change}
        </div>
        <MemoryStatus compact />
        {message}
        {base && path && table && (
          <div className="compare-split">
            <CompareMap path={path} sections={table.sections} lit={lit} onLit={onLit} family={family} />
            <CompareTable table={table} outings={[base.outing, ...compared.map((n) => n.outing)]} unit={unit} nowMs={nowMs} lit={lit} onLit={onLit}
              title={ready && !ready.awaited && ready.neighbours.length === 1 ? `1 sortie voisine, ${tableDistance(ready.neighbours[0].sharedM, unit)} en commun` : null} />
          </div>
        )}
        {table && awaited}
        {narrow && change}
      </div>
    );
  }

  const nothing = ready !== null && near.length === 0;
  return (
    <div className="ui-page ui-page--wide ui-page--backdrop select-page compare-page" style={style}>
      <PageBackdrop variant={family} />
      <PageHeader title={TITLE} back={back} />
      <MemoryStatus compact />
      {comparison.step === 'lost' && (
        <section className="compare-panel">
          <p className="compare-big">Cette sortie n’est plus dans Tracker</p>
          <p>Elle a été supprimée, ou changée d’activité.</p>
          <div className="compare-actions"><Button onClick={changeBase}>Choisir une autre sortie</Button></div>
        </section>
      )}
      {base && (
        <>
          <h2 className="compare-step">Sortie de départ</h2>
          <BaseRow session={base.session} activity={base.activity} onChange={changeBase} withTiles={desktop} />
        </>
      )}
      {message}
      {comparison.step === 'unreadable' && (
        <section className="compare-panel"><p>La trace de cette sortie ne se lit pas : elle ne peut pas être comparée.</p></section>
      )}
      {nothing && rules && (
        <section className="compare-panel">
          <p className="compare-big">Aucune sortie à comparer</p>
          <p>{noNeighbourText(rules)}</p>
        </section>
      )}
      {inside.length > 0 && (
        <>
          <div className="compare-step">
            <h2>Avec quelles autres ?</h2>
            <p>{scope ? checkNote(scope.kind, COMPARED_MAX) : `Celles qui passent par les mêmes chemins. Cochez-en ${COMPARED_MAX} au plus.`}</p>
          </div>
          <SessionPicker entries={inside} selected={checked} max={COMPARED_MAX} onChange={check} withTiles={desktop} />
        </>
      )}
      {scope?.reading && <p className="ui-hint compare-step" role="status">{scope.reading}</p>}
      {awaited}
      {rules && (leftOut > 0 || otherSport > 0) && (
        <div className="compare-step">
          {leftOut > 0 && <p>{leftOutText(leftOut, scope!.kind, rules)}</p>}
          {otherSport > 0 && <p>{otherSportText(otherSport, family)}</p>}
        </div>
      )}
      {showOutside && (
        <>
          <div className="compare-step">
            <h2>Hors de votre sélection</h2>
            <p>Elles passent aussi par les mêmes chemins. {COMPARED_MAX} cochées au plus en tout.</p>
          </div>
          <SessionPicker entries={outside} selected={checked} max={COMPARED_MAX} onChange={check} withTiles={desktop} />
        </>
      )}
      {all && complete && elsewhere.length > 0 && (
        <>
          <div className="compare-step">
            <h2>Autres sorties</h2>
            <p>Pas les mêmes chemins : elles ne se comparent pas.</p>
          </div>
          <SessionPicker entries={elsewhere} selected={[]} withTiles={desktop} />
        </>
      )}
      {ready && (all ? (complete || outside.length > 0) && (
        <Button className="compare-all" onClick={() => setAll(false)}>{scope ? 'Ne voir que votre sélection' : 'Ne voir que les mêmes chemins'}</Button>
      ) : hidden > 0 && (
        <Button className="compare-all" onClick={() => setAll(true)}>Voir toutes ({hidden} {hidden > 1 ? 'autres' : 'autre'})</Button>
      ))}
      {(inside.length > 0 || showOutside) && (
        <SelectionBar>
          <Button variant="primary" disabled={compared.length === 0} onClick={showTable}>
            {compared.length === 0 ? 'Cochez au moins une sortie' : `Comparer ces ${compared.length + 1} sorties`}
          </Button>
        </SelectionBar>
      )}
    </div>
  );
}

export default ComparePage;
