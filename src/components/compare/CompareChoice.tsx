import { useState } from 'react';
import { plural } from '../../core/basics';
import type { DistanceUnit } from '../../core/units';
import type { ComparedOuting } from '../../hooks/useComparison';
import { COMPARED_MAX, outingDate, tableDistance, type CompareOuting } from '../../library/compareView';
import { IconCheck, IconChevronRight } from '../icons';
import Button from '../ui/Button';
import CompareTag from './CompareTag';

/** Lignes montrées d'abord, et ajoutées à chaque « Voir plus » : les plus proches, ou les plus récentes. */
const ROWS = { neighbours: 6, outings: 20 } as const;

const capitalized = (name: string): string => name.charAt(0).toLocaleUpperCase('fr') + name.slice(1);

/** Ce qu'est une sortie : son étiquette, sinon son activité. */
const OutingKind = ({ outing }: { outing: CompareOuting }) => (outing.tag ? <CompareTag tag={outing.tag} /> : <>{capitalized(outing.activityName)}</>);

/** Sortie de départ, et la liste de toutes pour en prendre une autre (`choosing`). */
export function CompareBase({ outings, base, unit, nowMs, choosing, onChoosing, onBase }: {
  outings: readonly CompareOuting[];
  /** `null` : elle n'est plus dans la mémoire. */
  base: CompareOuting | null;
  unit: DistanceUnit;
  nowMs: number;
  choosing: boolean;
  onChoosing: () => void;
  onBase: (file: string) => void;
}) {
  const [rows, setRows] = useState<number>(ROWS.outings);
  if (choosing) {
    return (
      <div className="compare-block">
        <h2 className="ui-subtitle compare-title">Partir d'une autre sortie</h2>
        {outings.slice(0, rows).map((o) => (
          <button key={o.file} type="button" className="compare-line" aria-current={o === base || undefined} onClick={() => onBase(o.file)}>
            <span>
              <b>{outingDate(o.startMs, nowMs)}</b>
              <small className="num"><OutingKind outing={o} /> · {tableDistance(o.distanceM, unit)}</small>
            </span>
            <IconChevronRight size={16} />
          </button>
        ))}
        {outings.length > rows && <Button className="compare-more" onClick={() => setRows(rows + ROWS.outings)}>Voir plus</Button>}
      </div>
    );
  }
  if (!base) return null;
  return (
    <div className="compare-block">
      <h2 className="ui-subtitle compare-title">Sortie de départ</h2>
      <p className="compare-big">{outingDate(base.startMs, nowMs)}</p>
      <p className="ui-muted num">
        {base === outings[0] && 'Votre dernière sortie · '}{base.tag ? <CompareTag tag={base.tag} /> : base.activityName} · {tableDistance(base.distanceM, unit)}
      </p>
      <div className="compare-actions">
        <Button onClick={onChoosing}>Partir d'une autre sortie</Button>
      </div>
    </div>
  );
}

/** Voisines à cocher, la plus proche d'abord. */
export function CompareNeighbours({ neighbours, checked, unit, nowMs, onToggle }: {
  neighbours: readonly ComparedOuting[];
  /** Fichiers cochés. */
  checked: readonly string[];
  unit: DistanceUnit;
  nowMs: number;
  onToggle: (file: string) => void;
}) {
  const [all, setAll] = useState(false);
  const full = checked.length >= COMPARED_MAX;
  // Une sortie cochée reste en vue, même loin dans la liste.
  const shown = all ? neighbours : neighbours.filter(({ outing }, rank) => rank < ROWS.neighbours || checked.includes(outing.file));
  const more = neighbours.length - shown.length;
  return (
    <div className="compare-block" role="group" aria-labelledby="compare-voisines">
      <h2 id="compare-voisines" className="ui-subtitle compare-title">Passent par les mêmes chemins</h2>
      <p className="ui-muted">Cochez-en {COMPARED_MAX} au plus ({checked.length} sur {COMPARED_MAX}).</p>
      {shown.map(({ outing, sharedM }) => {
        const on = checked.includes(outing.file);
        const off = !on && full;
        return (
          <button key={outing.file} type="button" role="checkbox" className="compare-tick" aria-checked={on} aria-disabled={off || undefined}
            onClick={() => { if (!off) onToggle(outing.file); }}>
            <i aria-hidden="true">{on && <IconCheck size={18} strokeWidth={4} />}</i>
            <b>{outingDate(outing.startMs, nowMs)}</b>
            <strong className="num">{tableDistance(sharedM, unit)}</strong>
            <small className="num"><OutingKind outing={outing} /> · {tableDistance(outing.distanceM, unit)}</small>
            <small>en commun</small>
          </button>
        );
      })}
      {more > 0 && <Button className="compare-more" onClick={() => setAll(true)}>Voir {more > 1 ? `les ${plural(more, 'autre')}` : "l'autre"}</Button>}
    </div>
  );
}
