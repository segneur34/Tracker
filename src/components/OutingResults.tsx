import { Fragment, memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { FAMILY_ACCENT } from '../core/activities';
import { timeOfDayShort, weekdayDayMonthYear } from '../core/calendar';
import type { SportFamily } from '../core/sportProfiles';
import { sessionSortUnits, useSessionSort } from '../hooks/useSessionSort';
import { outingName, type OutingFilters, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import { ordersBy, sortBySession } from '../library/sessionSort';
import OutingsFilters from './OutingsFilters';
import SessionGroupTitle from './SessionGroupTitle';
import SessionSortPicker from './SessionSortPicker';
import { IconBack } from './icons';
import { rowStats } from './sessionRowStats';
import Button from './ui/Button';
import './OutingResults.css';

type ResultOuting = TracedOuting<LibrarySession>;

/** Une sortie de la liste : sa couleur, son nom, sa date, ses chiffres ; choisie, le bouton qui l'ouvre. */
const ResultRow = memo(function ResultRow({ outing, selected, isSource, withAverage, withMax, onSelect, onOpen }: {
  outing: ResultOuting;
  selected: boolean;
  isSource: boolean;
  withAverage: boolean;
  withMax: boolean;
  onSelect: (file: string | null) => void;
  onOpen: (outing: ResultOuting) => void;
}) {
  const { session, activity, family, file, startMs } = outing;
  const ref = useRef<HTMLLIElement>(null);
  // Trace touchée sur la carte, ou retour d'une analyse : la liste vient à sa ligne, avec son bouton.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <li ref={ref} className="outing-result" style={{ '--btn-accent': FAMILY_ACCENT[family] } as CSSProperties}>
      <button type="button" className="outing-result__main" aria-pressed={selected} onClick={() => onSelect(selected ? null : file)}>
        <span className="outing-result__head">
          <span className="outing-result__dot" aria-hidden="true" />
          <span className="outing-result__name">{outingName(outing)}</span>
          {isSource && <span className="outing-result__source">celle-ci</span>}
        </span>
        <span className="outing-result__date">{weekdayDayMonthYear(startMs)} · {timeOfDayShort(startMs)}</span>
        {/* Un chiffre et son unité restent sur la même ligne. */}
        <span className="outing-result__stats num">
          {rowStats(session, activity, withAverage, withMax).map((stat, i) => <Fragment key={i}>{i > 0 && ' · '}<span>{stat}</span></Fragment>)}
        </span>
      </button>
      {selected && <Button variant="primary" block onClick={() => onOpen(outing)}>Ouvrir la sortie</Button>}
    </li>
  );
});

/**
 * Résultats d'une recherche sur la carte des sorties (lots 373 et 374), à la place du panneau de l'ordinateur ou sous
 * la carte d'un téléphone : la liste, à trier et à filtrer par sport. Elle ne sait pas d'où viennent les sorties : la
 * page donne son titre, sa note et ce que les filtres laissent.
 */
function OutingResults({ title, note, message, outings, families, counts, filters, sourceFile, selected, onFilters, onSelect, onOpen, onCompare, onClose }: {
  title: string;
  /** Ce que les sorties ont en commun, sous le titre. */
  note?: ReactNode;
  /** Lecture des sorties en cours, ou liste vidée par les filtres. */
  message: string | null;
  /** Sorties montrées, filtres passés. */
  outings: readonly ResultOuting[];
  /** Familles des sorties trouvées, éteintes comprises. */
  families: readonly SportFamily[];
  counts: Record<SportFamily, number>;
  filters: OutingFilters;
  /** Sortie de départ de la recherche, marquée « celle-ci » ; `null` sans elle. */
  sourceFile: string | null;
  selected: string | null;
  onFilters: (filters: OutingFilters) => void;
  onSelect: (file: string | null) => void;
  onOpen: (outing: ResultOuting) => void;
  /** Absent : rien ne s'y compare. */
  onCompare?: () => void;
  onClose: () => void;
}) {
  const [order, setOrder] = useSessionSort();
  const groups = useMemo(() => sortBySession(outings, (outing) => outing.session, order), [outings, order]);
  const withAverage = ordersBy(order, 'avgSpeed');
  const withMax = ordersBy(order, 'maxSpeed');
  return (
    <section className="outing-results" aria-label={title}>
      <button type="button" className="outing-results__back" onClick={onClose}><IconBack size={18} />Toutes les sorties</button>
      <div>
        <h1 className="outings-title" aria-live="polite">{title}</h1>
        {note && <p className="outing-results__note">{note}</p>}
        {message && <p className="outing-results__note num" role="status">{message}</p>}
      </div>
      {onCompare && <Button block onClick={onCompare}>Comparer</Button>}
      <OutingsFilters families={families} counts={counts} filters={filters} results onChange={onFilters} />
      <SessionSortPicker order={order} onChange={setOrder} />
      {groups.map((group, rank) => (
        <SessionGroupTitle key={rank} group={group} order={order} units={sessionSortUnits(group.items.map((outing) => outing.activity))}>
          <ul className="outing-results__list">
            {group.items.map((outing) => (
              <ResultRow key={outing.file} outing={outing} selected={outing.file === selected} isSource={outing.file === sourceFile}
                withAverage={withAverage} withMax={withMax} onSelect={onSelect} onOpen={onOpen} />
            ))}
          </ul>
        </SessionGroupTitle>
      ))}
    </section>
  );
}

export default OutingResults;
