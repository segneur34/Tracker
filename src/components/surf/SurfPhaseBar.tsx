import type { SurfPhase, SurfSummary } from '../../surfing/surfAnalysis';
import Swatch from '../ui/Swatch';

/** Couleurs de la répartition du temps (données, en dur) : glisse, rame, attente, sans signal. */
const PHASE_COLORS: Record<SurfPhase, string> = { glisse: '#1e88e5', rame: '#8d6e63', attente: '#bdbdbd', trou: '#eceff1' };
const PHASE_LABELS: Record<SurfPhase, string> = { glisse: 'sur la vague', rame: 'rame', attente: 'attente', trou: 'sans signal' };

/** Répartition du temps de la session dans « général » : la barre et sa légende. */
export default function SurfPhaseBar({ summary, foil }: { summary: SurfSummary; foil: boolean }) {
  return (
    <div className="ui-mt-12">
      <div className="an-surf-bar"
        title="Répartition du temps de la session">
        {(Object.keys(PHASE_COLORS) as SurfPhase[]).map((phase) => {
          const s = phase === 'glisse' ? summary.glisseS : phase === 'rame' ? summary.rameS : phase === 'attente' ? summary.attenteS : summary.trouS;
          return s > 0 ? <span key={phase} style={{ width: `${(s / summary.totalS) * 100}%`, backgroundColor: PHASE_COLORS[phase] }} /> : null;
        })}
      </div>
      <div className="an-surf-legend">
        {(Object.keys(PHASE_COLORS) as SurfPhase[]).map((phase) => {
          const s = phase === 'glisse' ? summary.glisseS : phase === 'rame' ? summary.rameS : phase === 'attente' ? summary.attenteS : summary.trouS;
          if (s <= 0) return null;
          const label = phase === 'glisse' && foil ? 'en vol ou sur la vague' : PHASE_LABELS[phase];
          // Sans foil, la glisse est faite des vagues : son temps est déjà « Sur la vague » au-dessus,
          // la légende ne le redit pas (demande du 19/10). Sur foil, vols et vagues réunis sont une autre durée.
          const repeated = phase === 'glisse' && !foil;
          return (
            <span key={phase} className="ui-inline-row-4 ui-center">
              <Swatch color={PHASE_COLORS[phase]} bordered />
              {label}{repeated ? '' : ` ${Math.round((s / summary.totalS) * 100)} %`}
            </span>
          );
        })}
      </div>
    </div>
  );
}
