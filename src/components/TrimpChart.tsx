import { useMemo, useState } from 'react';
import type { Activity } from '../core/activities';
import type { TrimpBasis } from '../core/heartRate';
import { sportFamily } from '../core/sportProfiles';
import CardioLoadHelp from './CardioLoadHelp';
import { HelpToggle } from './Help';
import { useHelp } from './helpContext';
import { useOpenSession } from '../hooks/useLibraryNavigation';
import { useThemedShade } from '../hooks/useTheme';
import type { ChartRange } from '../library/activityChart';
import type { StatSession, TrimpOf } from '../library/stats';
import { buildTrimpChart, trimpGridLines } from '../library/trimpChart';
import './ActivityChart.css';
import './TrimpChart.css';

/** Hauteur de la zone des barres, en pixels (4 de marge en haut) ; une pile reste visible, si tassée soit-elle. */
const PLOT_H = 100;
/** Écart minimal entre deux lignes horizontales, en pixels (`trimpGridLines`). */
const GRID_MIN_GAP_PX = 9;
const STACK_MIN_H = 1;

const BAR_UNIT_TEXT = { jour: 'jour', semaine: 'semaine', mois: 'mois' } as const;

const formatTime = (ms: number): string =>
  new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

interface Props {
  sessions: readonly StatSession[];
  trimpOf: TrimpOf;
  /** Base du pratiquant sans activité, pour l'aide (`trimpFor`). */
  basis: TrimpBasis;
  period: ChartRange;
  nowMs: number;
  activityById: ReadonlyMap<string, Activity>;
  activityOrder: string[];
  /** Clé de l'aide « ? » de la charge, propre à la page. */
  helpKey: string;
  /** Profil : une carte à part ; Statistiques : posé dans son panneau. */
  card?: boolean;
}

/**
 * Graphe du TRIMP (charge d'entraînement, lot 301) : une barre par jour jusqu'à
 * 30 jours, par semaine ou par mois au-delà, comme le graphe d'activités
 * (`buildTrimpChart`) ; chaque barre empile la charge de ses sessions par
 * activité. Toucher une barre donne ses sessions et leur charge, chacune
 * ouvrant son analyse. Rien sans session à TRIMP dans la période.
 */
function TrimpChart({ sessions, trimpOf, basis, period, nowMs, activityById, activityOrder, helpKey, card = false }: Props) {
  const openSession = useOpenSession();
  const shown = useThemedShade();
  const help = useHelp(helpKey);
  const [picked, setPicked] = useState<number | null>(null);
  const chart = useMemo(
    () => buildTrimpChart(sessions, trimpOf, period, nowMs, activityOrder),
    [sessions, trimpOf, period, nowMs, activityOrder]
  );
  if (chart.total <= 0) return null;

  const highest = Math.max(...chart.bars.map((b) => b.total));
  // Les piles d'une barre sont séparées de 2 px (ActivityChart.css) : la hauteur les laisse de côté.
  const gaps = 2 * Math.max(0, ...chart.bars.map((b) => b.stacks.length - 1));
  const scale = (PLOT_H - 4 - gaps) / highest;
  const grid = trimpGridLines(highest, scale, GRID_MIN_GAP_PX);
  const bar = picked === null ? null : chart.bars[picked] ?? null;
  const gap = chart.bars.length > 30 ? '2px' : '3px';
  const daily = chart.unit === 'jour';

  return (
    <section className={card ? 'actchart ui-card-col' : 'actchart ui-mt-12'} aria-label="Charge d'entraînement">
      <div className="actchart__head">
        {card
          ? <h2>Charge (TRIMP)<HelpToggle helpKey={helpKey} label="Qu'est-ce que la charge ?" /></h2>
          : <div className="stats-records__title">Charge (TRIMP) par {BAR_UNIT_TEXT[chart.unit]}<HelpToggle helpKey={helpKey} label="Qu'est-ce que la charge ?" /></div>}
        <span className="num">{Math.round(chart.total).toLocaleString('fr-FR')}</span>
      </div>
      {help?.open && <CardioLoadHelp basis={basis} period />}

      <div className="trimpchart">
      <div className="actchart__plot" style={{ height: `${PLOT_H}px`, gap }}>
        {/* Lignes de 25 en 25, chiffre une ligne sur deux (demande du 08/12), devant les barres pour s'y lire. */}
        {grid.map((g) => (
          <span key={g.value} className="trimpchart__line" style={{ bottom: `${g.value * scale}px` }} aria-hidden="true">
            {g.labelled && <span className="trimpchart__value num">{g.value}</span>}
          </span>
        ))}
        {chart.bars.map((b, i) => (
          <button
            key={b.startMs}
            type="button"
            className={`actchart__bar${picked === i ? ' actchart__bar--picked' : ''}${b.future ? ' actchart__bar--future' : ''}${b.weekStart ? ' actchart__bar--week' : ''}`}
            aria-label={`${b.title} : charge ${Math.round(b.total)}`}
            aria-pressed={picked === i}
            onClick={() => setPicked(picked === i ? null : i)}>
            {b.stacks.map((s) => {
              const activity = activityById.get(s.activityId);
              return (
                <span
                  key={s.activityId}
                  className="actchart__stack"
                  style={{ height: `${Math.max(STACK_MIN_H, s.trimp * scale)}px`, background: activity ? shown(activity.color) : 'var(--muted)' }} />
              );
            })}
          </button>
        ))}
      </div>
      <div className="actchart__axis" aria-hidden="true" style={{ gap }}>
        {chart.bars.map((b) => (
          <span key={b.startMs} className={chart.bars.length === 7 ? 'actchart__tick actchart__tick--center' : 'actchart__tick'}>
            {b.label}
          </span>
        ))}
      </div>
      </div>

      {bar !== null && (
        <div className="actchart__detail">
          <strong>{bar.title} · charge {Math.round(bar.total)}</strong>
          {bar.sessions.length === 0 ? (
            <span className="actchart__hint">Aucune session avec FC.</span>
          ) : (
            <ul className="actchart__sessions">
              {bar.sessions.map((s) => {
                const activity = activityById.get(s.activityId);
                if (!activity) return null;
                return (
                  <li key={s.file}>
                    <button type="button" onClick={() => openSession(s.file, sportFamily(activity.base))}>
                      <span className="ui-swatch" style={{ background: shown(activity.color) }} />
                      <span className="actchart__name">{activity.name}</span>
                      <span className="actchart__meta num">
                        {!daily && `${new Date(s.startMs).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })} · `}
                        {formatTime(s.startMs)} · charge {Math.round(s.trimp)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {bar === null && <span className="actchart__hint ui-text-xs">Toucher une barre pour la charge de ses sessions.</span>}
    </section>
  );
}

export default TrimpChart;
