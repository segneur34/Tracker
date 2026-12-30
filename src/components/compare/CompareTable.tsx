import type { CSSProperties } from 'react';
import { MISSING, formatShortDuration, type DistanceUnit } from '../../core/units';
import type { CompareTable as Table } from '../../library/compareTable';
import { columnDates, sectionName, sectionPlace, tableDistance, tableNote, timeGap, type CompareOuting } from '../../library/compareView';
import CompareTag from './CompareTag';

/**
 * Tableau d'une sortie face à d'autres (élément 388) : une colonne par sortie, celle de départ d'abord, une ligne par
 * section. Le temps compte les arrêts, écrits dessous dès `display.stopS`. Toucher une ligne l'allume, ici et sur la
 * carte. Au téléphone, l'en-tête reste sous la carte et chaque ligne passe sur deux rangées (`compare.css`).
 */
function CompareTable({ table, outings, unit, nowMs, lit, onLit, title }: {
  table: Table;
  outings: readonly CompareOuting[];
  unit: DistanceUnit;
  nowMs: number;
  /** Rang de la section allumée. */
  lit: number | null;
  onLit: (section: number) => void;
  title: string | null;
}) {
  const [base] = outings;
  const dates = columnDates(outings.map((o) => o.startMs), nowMs);
  return (
    <section className="compare-panel compare-table" aria-label="Temps par section">
      {title && <h2 className="ui-subtitle compare-title">{title}</h2>}
      <table className="num" style={{ '--compare-columns': outings.length } as CSSProperties}>
        <thead>
          <tr>
            <th scope="col">Section</th>
            {outings.map((o, k) => (
              <th key={o.file} scope="col">
                <b>{dates[k].day}</b>
                {dates[k].detail && <small>{dates[k].detail}</small>}
                {o.tag ? <CompareTag tag={o.tag} /> : <small>{o.activityName}</small>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="compare-total">
            <th scope="row">Toute la sortie</th>
            {outings.map((o) => (
              <td key={o.file}>
                <strong>{tableDistance(o.distanceM, unit)}</strong>
                <strong>{formatShortDuration(o.durationS)}</strong>
                <span>{o.gainM === null ? 'pas d’altitude' : `+${Math.round(o.gainM)} m`}</span>
                <span>{o.avgBpm === null ? 'pas de cœur' : `${Math.round(o.avgBpm)} bpm`}</span>
              </td>
            ))}
          </tr>
          {table.sections.map((section, rank) => (
            // Toute la ligne se touche ; au clavier, son bouton.
            <tr key={section.fromM} className={rank === lit ? 'compare-section compare-section--lit' : 'compare-section'} onClick={() => onLit(rank)}>
              <th scope="row">
                <button type="button" className="compare-label" aria-pressed={rank === lit}>
                  <i>{rank + 1}</i>
                  <b>{sectionName(section, unit)}</b>
                  <small>{sectionPlace(section, unit)}</small>
                </button>
              </th>
              {section.cells.map((cell, k) => {
                if (!cell) return <td key={outings[k].file}><span aria-label="pas passé là">{MISSING}</span></td>;
                const reference = section.cells[0];
                const gap = k > 0 && reference ? timeGap(cell.clockS, reference.clockS, base.rules) : null;
                return (
                  <td key={outings[k].file}>
                    <strong>{formatShortDuration(cell.clockS)}</strong>
                    {gap && <span className={`compare-gap compare-gap--${gap.kind}`}>{gap.text}</span>}
                    {cell.stopS >= base.rules.display.stopS && <span>arrêt {formatShortDuration(cell.stopS)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {table.sections.length === 0 && <p>Aucun temps assez sûr à comparer sur les chemins communs de ces sorties.</p>}
      <p className="compare-note num">{tableNote(base.startMs, table.aloneM, unit)}</p>
    </section>
  );
}

export default CompareTable;
