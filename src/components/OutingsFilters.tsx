import type { CSSProperties } from 'react';
import { FAMILY_ACCENT, FAMILY_LABEL } from '../core/activities';
import { plural } from '../core/basics';
import type { SportFamily } from '../core/sportProfiles';
import type { ChartRange } from '../library/activityChart';
import { outingPeriods, type OutingFilters } from '../library/outingsView';
import { FAMILY_ICON } from './familyIcons';
import SegmentedControl from './ui/SegmentedControl';

const PERIODS = { short: outingPeriods(true), long: outingPeriods(false) };

/**
 * Filtres de la carte des sorties (lot 345) : une pastille à bascule par
 * famille, pleine à sa couleur quand elle est montrée, et la période, par le
 * bouton glissant du Profil. `compact` (téléphone) : les icônes seules, sur une
 * rangée ; `panel` : dans un panneau étroit, « 30 j » pour « 30 jours ».
 * `results` (liste de résultats, lot 373) : les sports seuls, à leur largeur, sans la période, celle de la carte.
 */
function OutingsFilters({ families, counts, filters, compact = false, panel = false, results = false, onChange }: {
  families: readonly SportFamily[];
  /** Sorties de chaque famille dans la période. */
  counts: Record<SportFamily, number>;
  filters: OutingFilters;
  compact?: boolean;
  panel?: boolean;
  results?: boolean;
  onChange: (filters: OutingFilters) => void;
}) {
  const { off, period } = filters;
  const toggle = (family: SportFamily): void =>
    onChange({ ...filters, off: off.includes(family) ? off.filter((f) => f !== family) : [...off, family] });
  return (
    <>
      {families.length > 0 && (
        <div className={`outings-families${compact ? ' outings-families--compact' : results ? ' outings-families--results' : ''}`} role="group" aria-label="Sports montrés">
          {families.map((family) => {
            const Icon = FAMILY_ICON[family];
            return (
              <button key={family} type="button" className="outings-family" aria-pressed={!off.includes(family)}
                aria-label={`${FAMILY_LABEL[family]}, ${plural(counts[family], 'sortie')}`} title={compact ? FAMILY_LABEL[family] : undefined}
                style={{ '--family': FAMILY_ACCENT[family] } as CSSProperties} onClick={() => toggle(family)}>
                <Icon size={results ? 16 : 20} />
                {!compact && <span className="outings-family__name">{FAMILY_LABEL[family]}</span>}
                {!compact && <span className="num">{counts[family]}</span>}
              </button>
            );
          })}
        </div>
      )}
      {!results && (
        <SegmentedControl<ChartRange> fit className="outings-periods" label="Période" items={panel ? PERIODS.short : PERIODS.long}
          value={period} onChange={(key) => onChange({ ...filters, period: key })} />
      )}
    </>
  );
}

export default OutingsFilters;
