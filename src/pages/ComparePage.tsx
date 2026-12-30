import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import MemoryStatus from '../components/MemoryStatus';
import PageBackdrop from '../components/PageBackdrop';
import { CompareBase, CompareNeighbours } from '../components/compare/CompareChoice';
import CompareMap from '../components/compare/CompareMap';
import CompareProgress from '../components/compare/CompareProgress';
import CompareTable from '../components/compare/CompareTable';
import { compareLinkState, type CompareLinkState } from '../components/compare/compareLink';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import { FAMILY_ACCENT } from '../core/activities';
import { STATISTICS_PATH, compareAddressOf, comparePagePath, parentPage, type CompareAddress } from '../core/parentPage';
import { useCompareOutings, useComparison } from '../hooks/useComparison';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useNow } from '../hooks/useNow';
import { useRetainedScroll } from '../hooks/useRetainedScroll';
import { effectiveDistanceUnit } from '../hooks/useSportSettings';
import { compareTable, type CompareSection, type CompareTable as Table } from '../library/compareTable';
import { awaitedText, comparedFiles, noNeighbourText, outingDate, tableDistance } from '../library/compareView';
import '../components/compare/compare.css';

/**
 * Comparer ses sorties (élément 388, maquette acceptée le 30/12) : une sortie de départ, celles qui passent par les mêmes
 * chemins, et leurs temps côte à côte, section par section. Tout le choix est dans l'adresse (`core/parentPage.ts`), sous
 * l'onglet « comparer » de Statistiques. Sur ordinateur, la liste, la carte et le tableau tiennent sur un écran ; sur
 * téléphone, la liste, puis le tableau (`vue=tableau`), dont le retour rend la liste, coches gardées.
 */
function ComparePage() {
  const { search } = useLocation();
  const address = useMemo(() => compareAddressOf(search), [search]);
  return address ? <Comparing key={address.family} address={address} /> : <Navigate to={STATISTICS_PATH} replace />;
}

const NO_SECTIONS: CompareSection[] = [];

function Comparing({ address }: { address: CompareAddress }) {
  const { family } = address;
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const narrow = useNarrowScreen();
  const nowMs = useNow();
  const outings = useCompareOutings(family);
  const base = address.file === null ? outings[0] ?? null : outings.find((o) => o.file === address.file) ?? null;
  const comparison = useComparison(outings, base?.file ?? null);
  const unit = base ? effectiveDistanceUnit(base.activity) : 'km';
  const [choosing, setChoosing] = useState(compareLinkState(state).choosing === true);

  const ready = comparison.step === 'ready' ? comparison : null;
  const neighbours = ready?.neighbours;
  const compared = useMemo(() => {
    const files = comparedFiles((neighbours ?? []).map((n) => n.outing.file), address.others);
    return (neighbours ?? []).filter((n) => files.includes(n.outing.file));
  }, [neighbours, address]);
  const checked = compared.map((n) => n.outing.file);

  /** Tableau à l'écran : seul au téléphone, avec le reste sur ordinateur. */
  const tableShown = compared.length > 0 && (!narrow || address.table);
  const path = ready?.path;
  const rules = base?.rules;
  const table = useMemo<Table | null>(
    () => (tableShown && path && rules ? compareTable(path, compared.map((n) => n.path), rules) : null),
    [tableShown, path, compared, rules]
  );
  // La section allumée ne vaut que pour son tableau : d'autres sorties cochées en changent les lignes.
  const [picked, setPicked] = useState<{ table: Table; section: number } | null>(null);
  const lit = table && picked?.table === table ? picked.section : null;
  const onLit = useCallback((section: number) => {
    if (table) setPicked((now) => (now?.table === table && now.section === section ? null : { table, section }));
  }, [table]);

  const pathTo = (next: Partial<CompareAddress>) => comparePagePath({ ...address, file: base?.file ?? null, table: false, ...next });
  const toggle = (file: string) =>
    navigate(pathTo({ others: checked.includes(file) ? checked.filter((f) => f !== file) : [...checked, file] }), { replace: true });
  const startFrom = (file: string) => {
    setChoosing(false);
    if (file !== base?.file) navigate(comparePagePath({ family, file }));
  };
  const showTable = () => navigate(pathTo({ others: checked, table: true }), { state: { fromList: true } satisfies CompareLinkState });
  const backToList = () => {
    if (compareLinkState(state).fromList) navigate(-1);
    else navigate(pathTo({}), { replace: true });
  };

  // Le tableau s'ouvre en haut ; la liste se rouvre là où on l'a laissée.
  const view = narrow && table ? `tableau|${checked.join('|')}` : 'liste';
  useRetainedScroll(`comparer:${family}|${base?.file ?? ''}|${view}`, ready !== null);

  const lost = comparison.step === 'lost';
  const walked = family === 'course' ? 'à pied' : 'à vélo';
  const message = comparison.step === 'searching' ? <p className="ui-hint" role="status">Recherche des sorties qui passent par les mêmes chemins…</p>
    : comparison.step === 'preparing' ? <CompareProgress {...comparison} />
    : comparison.step === 'unreadable' ? <p>La trace de cette sortie ne se lit pas : elle ne peut pas être comparée.</p>
    : null;

  const nothing = base && ready && ready.neighbours.length === 0;
  const choice = (
    <section className="compare-panel">
      {lost && (
        <div className="compare-block">
          <p className="compare-big">{outings.length > 0 ? 'Cette sortie n’est plus dans Tracker' : `Aucune sortie ${walked}`}</p>
          <p>{outings.length > 0 ? 'Elle a été supprimée, ou changée d’activité.' : 'Il faut au moins deux sorties qui passent par les mêmes chemins.'}</p>
        </div>
      )}
      {nothing && !choosing ? (
        <div className="compare-block">
          <h2 className="ui-subtitle compare-title">{outingDate(base.startMs, nowMs)} · {tableDistance(base.distanceM, unit)}</h2>
          <p className="compare-big">Aucune sortie à comparer</p>
          <p>{noNeighbourText(base.rules)}</p>
          <div className="compare-actions"><Button onClick={() => setChoosing(true)}>Choisir une autre sortie</Button></div>
        </div>
      ) : (!lost || outings.length > 0) && (
        <CompareBase outings={outings} base={base} unit={unit} nowMs={nowMs} choosing={choosing || lost} onChoosing={() => setChoosing(true)} onBase={startFrom} />
      )}
      {message && <div className="compare-block">{message}</div>}
      {ready && ready.neighbours.length > 0 && (
        <CompareNeighbours key={base?.file} neighbours={ready.neighbours} checked={checked} unit={unit} nowMs={nowMs} onToggle={toggle} />
      )}
      {ready?.awaited && <p className="ui-hint compare-block">{awaitedText(ready.awaited)}</p>}
    </section>
  );
  // Sur ordinateur, la sortie de départ seule quand les autres attendent la fin d'un enregistrement.
  const mapPath = ready?.path ?? (comparison.step === 'preparing' ? comparison.path : null);
  const map = !nothing && mapPath && <CompareMap path={mapPath}sections={table?.sections ?? NO_SECTIONS} lit={lit} onLit={onLit} family={family} />;
  const times = base && table && (
    <CompareTable table={table} outings={[base, ...compared.map((n) => n.outing)]} unit={unit} nowMs={nowMs} lit={lit} onLit={onLit}
      title={ready && !ready.awaited && ready.neighbours.length === 1 ? `1 sortie voisine, ${tableDistance(ready.neighbours[0].sharedM, unit)} en commun` : null} />
  );

  const back = narrow ? parentPage(pathname, search) ?? STATISTICS_PATH : STATISTICS_PATH;
  return (
    <div className="ui-page ui-page--wide ui-page--backdrop compare-page"
      style={{ '--btn-accent': FAMILY_ACCENT[family], '--frame-line': FAMILY_ACCENT[family], '--frame-width': 'var(--frame-width-sport)' } as CSSProperties}>
      <PageBackdrop variant={family} />
      <PageHeader title="Comparer des sorties" back={{ to: back, label: back === STATISTICS_PATH ? 'Statistiques' : 'Choix des sorties' }} />
      <MemoryStatus compact />
      {comparison.step === 'closed' ? null : narrow ? (
        table ? (
          <>
            {map}
            {times}
            <Button block onClick={backToList}>Changer les sorties</Button>
          </>
        ) : (
          <>
            {choice}
            {ready && ready.neighbours.length > 0 && (
              <Button variant="primary" block disabled={checked.length === 0} onClick={showTable}>
                {checked.length === 0 ? 'Cochez une sortie' : `Comparer ces ${checked.length + 1} sorties`}
              </Button>
            )}
          </>
        )
      ) : (
        <>
          <div className={map ? 'compare-split' : undefined}>
            {choice}
            {map}
          </div>
          {times ?? (ready && !nothing && <section className="compare-panel"><p>Cochez une sortie pour voir le tableau.</p></section>)}
        </>
      )}
    </div>
  );
}

export default ComparePage;
