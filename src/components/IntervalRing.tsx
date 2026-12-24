import { formatIntervalClock, nextPhaseName, phaseName, phaseRepsText, type IntervalPhase } from '../recording/intervalTimer';
import './IntervalRing.css';

/** Rayon et épaisseur de l'anneau, dans son dessin de 240 de côté. */
const RADIUS = 106;
const STROKE = 18;
/** Au-delà, les points des répétitions sont plus petits : une longue série tient en quelques rangées. */
const MANY_REPS = 20;

/**
 * Séance en cours du compteur (lot 333, proposition 2 de la maquette) : l'anneau de la phase se vide avec son
 * décompte, un point par répétition (faite, en cours, à venir), puis ce qui vient ensuite. Une phase hors série
 * (départ, échauffement…) n'a pas de points. Seul le nom de la phase est lu par un lecteur d'écran à chaque changement,
 * pas le décompte.
 */
function IntervalRing({ phase, next, remainingMs, leftS, paused, summary }: {
  phase: IntervalPhase;
  /** Phase suivante ; `null` à la dernière. */
  next: IntervalPhase | null;
  remainingMs: number;
  /** Reste de la séance, en secondes. */
  leftS: number;
  paused: boolean;
  /** Séance en toutes lettres, montrée si elle a plusieurs blocs. */
  summary: string | null;
}) {
  const phaseMs = (phase.endS - phase.startS) * 1000;
  const left = phaseMs > 0 ? Math.min(100, (100 * remainingMs) / phaseMs) : 0;
  const clock = formatIntervalClock(remainingMs / 1000);
  const name = phase.kind === 'travail' ? 'Travail' : phase.kind === 'repos' ? 'Repos' : phaseName(phase);
  const reps = phaseRepsText(phase);
  const done = phase.kind === 'travail' ? phase.rep - 1 : phase.rep;
  return (
    <div className={`ivl-live ivl-ring${paused ? ' ivl-ring--paused' : ''}`}>
      <span className="ivl-live__phase ivl-ring__spoken" aria-live="polite">{phaseName(phase)}{paused ? ' · en pause' : ''}</span>
      <div className="ivl-ring__dial">
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle className="ivl-ring__track" cx="120" cy="120" r={RADIUS} strokeWidth={STROKE} />
          {left > 0 && (
            <circle className="ivl-ring__fill" cx="120" cy="120" r={RADIUS} strokeWidth={STROKE} pathLength="100"
              strokeDasharray={`${left.toFixed(2)} 100`} transform="rotate(-90 120 120)" />
          )}
        </svg>
        <div className="ivl-ring__middle">
          <span className="ivl-ring__name" aria-hidden="true">{name}</span>
          <span className={`ivl-live__clock ivl-ring__clock num${clock.length > 4 ? ' ivl-ring__clock--long' : ''}`}>{clock}</span>
          <span className="ivl-ring__left num">{paused ? 'en pause' : `fin dans ${formatIntervalClock(leftS)}`}</span>
        </div>
      </div>
      {reps && (
        <>
          <div className={`ivl-ring__dots${phase.of > MANY_REPS ? ' ivl-ring__dots--many' : ''}`} aria-hidden="true">
            {Array.from({ length: phase.of }, (_, i) => (
              <span key={i} className={i < done ? 'is-done' : i === done && phase.kind === 'travail' ? 'is-current' : undefined} />
            ))}
          </div>
          <span className="ivl-ring__reps num">{reps}</span>
        </>
      )}
      <div className="ivl-ring__next">
        <span>Ensuite</span>
        <strong className={next ? `ivl-ring__next--${next.kind} num` : undefined}>
          {next ? `${nextPhaseName(next, phase)} · ${formatIntervalClock(next.endS - next.startS)}` : 'Fin de la séance'}
        </strong>
      </div>
      {summary && <span className="ivl-live__left">{summary}</span>}
    </div>
  );
}

export default IntervalRing;
