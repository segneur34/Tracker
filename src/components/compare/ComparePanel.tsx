import { useMemo, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { FAMILY_ACCENT } from '../../core/activities';
import { comparePagePath, type CompareFamily } from '../../core/parentPage';
import { useCompareOutings, useComparison, type Comparison } from '../../hooks/useComparison';
import { useNow } from '../../hooks/useNow';
import { effectiveDistanceUnit } from '../../hooks/useSportSettings';
import { awaitedText, neighboursText, noNeighbourText, outingDate, tableDistance, type CompareOuting } from '../../library/compareView';
import type { StatSession } from '../../library/stats';
import { PanelHeading } from '../PanelTitle';
import Button from '../ui/Button';
import CompareProgress from './CompareProgress';
import type { CompareLinkState } from './compareLink';
import './compare.css';

/** Ce que dit l'onglet de la dernière sortie de la sélection, et par où continuer. */
function Proposal({ family, outing, comparison }: { family: CompareFamily; outing: CompareOuting; comparison: Comparison }) {
  const navigate = useNavigate();
  const nowMs = useNow();
  const found = comparison.step === 'ready' ? comparison.neighbours.length : null;
  const address = comparePagePath({ family, file: outing.file });
  return (
    <>
      <p className="ui-muted">Votre dernière sortie</p>
      <p className="compare-big num">{outingDate(outing.startMs, nowMs)}, {tableDistance(outing.distanceM, effectiveDistanceUnit(outing.activity))}</p>
      <p role="status">
        {found === null ? (comparison.step === 'unreadable' ? 'Sa trace ne se lit pas : elle ne peut pas être comparée.' : 'Recherche des sorties qui passent par les mêmes chemins…')
          : found === 0 ? noNeighbourText(outing.rules) : neighboursText(found)}
      </p>
      {comparison.step === 'ready' && comparison.awaited && <p className="ui-hint">{awaitedText(comparison.awaited)}</p>}
      <div className="compare-actions">
        {found !== null && found > 0 && <Button variant="primary" onClick={() => navigate(address)}>Comparer cette sortie</Button>}
        {(found === 0 || comparison.step === 'unreadable') && (
          <Button onClick={() => navigate(address, { state: { choosing: true } satisfies CompareLinkState })}>Choisir une autre sortie</Button>
        )}
      </div>
    </>
  );
}

/**
 * Onglet « comparer » de Statistiques (élément 388) : la dernière sortie de la sélection (`sessions`), et combien
 * d'autres, de toutes les périodes, passent par les mêmes chemins ; la comparaison elle-même est une page (`ComparePage`).
 * Monté seulement quand l'onglet est ouvert : c'est lui qui lance la lecture des traces.
 */
function ComparePanel({ family, sessions, open, onToggle }: {
  family: CompareFamily;
  sessions: readonly StatSession[];
  open: boolean;
  onToggle: () => void;
}) {
  const outings = useCompareOutings(family);
  const outing = useMemo(() => {
    const selected = new Set(sessions.map((s) => s.file));
    return outings.find((o) => selected.has(o.file)) ?? null;
  }, [outings, sessions]);
  const comparison = useComparison(outings, outing?.file ?? null);
  return (
    <div className="compare-tab" style={{ '--btn-accent': FAMILY_ACCENT[family] } as CSSProperties}>
      <PanelHeading label="Comparer" open={open} onToggle={onToggle} />
      {!outing ? <p className="ui-hint">{comparison.step === 'searching' ? 'Lecture des sorties…' : 'Aucune sortie à comparer sur la période.'}</p>
        : comparison.step === 'preparing' ? <CompareProgress {...comparison} note="Les autres onglets restent utilisables pendant ce temps." />
        : <Proposal family={family} outing={outing} comparison={comparison} />}
    </div>
  );
}

export default ComparePanel;
