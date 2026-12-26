import { useId, useRef } from 'react';
import Dialog from './ui/Dialog';
import { IconArrowUp } from './icons';
import { dayMonthNumeric } from '../core/calendar';
import { formatDecimal } from '../core/units';
import { useElementSize } from '../hooks/useElementSize';
import type { SportLevelView } from '../hooks/useSportLevel';
import {
  barMarks, effortBars, effortRefLines, effortRefsText, formeProofText, fullWeeksText, intensityText, regularityRefText, standingPhrase, weightText,
} from '../library/levelDetail';
import {
  LEVEL_PART_LABEL, LEVEL_RULES, countedForme,
  type FormeSource, type LevelChunk, type LevelEffortInput, type LevelPartId, type LevelRegularityInput,
} from '../library/sportLevel';
import './SportLevelDetail.css';

/**
 * Détail d'une part de la note de niveau (lot 258c), dans la fenêtre de l'application (`ui/Dialog`) posée sur le
 * Profil : la note de la part et son poids, sa preuve, son graphe (minutes par semaine, jours actifs par semaine, ou
 * une barre « % de la population » par source de forme), la référence, puis les pistes pour la faire monter (gains
 * d'au moins un point, `levelPistes`) ou « Au maximum ». Graphes en SVG maison, couleurs des variables du thème
 * (`SportLevelDetail.css`).
 */

/** Une phrase en morceaux, les chiffres forts en gras. */
export function LevelTextView({ text }: { text: readonly LevelChunk[] }) {
  return <>{text.map((chunk, k) => (chunk.strong ? <strong key={k}>{chunk.text}</strong> : <span key={k}>{chunk.text}</span>))}</>;
}

/** Barre de la note d'une part, de 0 à 100. */
export function PartBar({ points, className }: { points: number | null; className: string }) {
  return (
    <svg className={className} aria-hidden="true">
      <rect className="level-bar__track" width="100%" height="100%" rx="4" />
      {points !== null && <rect className="level-bar__fill" width={`${Math.max(0, Math.min(100, points))}%`} height="100%" rx="4" />}
    </svg>
  );
}

/** Largeur d'un graphe avant d'être mesurée (téléphone droit, marges de la fenêtre déduites). */
const DEFAULT_WIDTH = 320;

/** Largeur du cadre d'un graphe, suivie. */
const useFrameWidth = () => {
  const frame = useRef<HTMLDivElement>(null);
  const size = useElementSize(frame);
  return { frame, width: Math.max(200, size?.width ?? DEFAULT_WIDTH) };
};

/** Nombre court des repères : « 36,8 », « 44 ». */
const short = (value: number): string => formatDecimal(value, 1).replace(/,0$/, '');

/** Hauteur de la barre « % de la population », de la bulle aux pourcentages. */
const POP_H = 84;
const POP_PAD = 12;
const POP_Y = 34;

/**
 * Barre « % de la population » (choix 1 du 03/12 : barre A) : pleine, en dégradé de vert, de « mieux que 0 % » à
 * gauche à « mieux que 100 % » à droite ; repères de la table avec leur valeur (médiane en gras), rond blanc pour la
 * mesure et sa bulle « toi · valeur ». Pour la FC de repos, les valeurs décroissent de gauche à droite.
 */
function PopulationBar({ source }: { source: FormeSource & { scale: NonNullable<FormeSource['scale']> } }) {
  const { frame, width } = useFrameWidth();
  const gradient = useId();
  const { scale } = source;
  const x = (betterThan: number) => POP_PAD + ((width - 2 * POP_PAD) * Math.max(0, Math.min(100, betterThan))) / 100;
  const marks = barMarks(scale);
  const you = x(scale.betterThan);
  const youLabel = `toi · ${formatDecimal(scale.value, 0)}`;
  // Largeur de la bulle estimée sur le nombre de lettres (pas de mesure du texte en SVG avant le rendu).
  const bubbleW = youLabel.length * 7 + 16;
  const bubbleX = Math.min(Math.max(you - bubbleW / 2, 0), width - bubbleW);
  return (
    <div ref={frame} className="level-chart">
      <svg width={width} height={POP_H} viewBox={`0 0 ${width} ${POP_H}`} role="img"
        aria-label={`Barre de la population : ${marks.map((m) => `${short(m.value)} à ${m.betterThan} %`).join(', ')} ; toi, ${formatDecimal(scale.value, 0)} ${scale.unit}`}>
        <defs>
          <linearGradient id={gradient} x1="0" x2="1">
            <stop offset="0" className="level-pop__stop-low" />
            <stop offset="0.5" className="level-pop__stop-mid" />
            <stop offset="1" className="level-pop__stop-high" />
          </linearGradient>
        </defs>
        <rect className="level-pop__bar" x={POP_PAD} y={POP_Y - 7} width={width - 2 * POP_PAD} height={14} rx={7} fill={`url(#${gradient})`} />
        {marks.map((m) => (
          <line key={m.betterThan} className={`level-pop__tick${m.betterThan === 50 ? ' is-median' : ''}`} x1={x(m.betterThan)} x2={x(m.betterThan)} y1={POP_Y - 7} y2={POP_Y + 7} />
        ))}
        {marks.map((m) => (
          <g key={`t${m.betterThan}`}>
            <text className={`level-pop__value${m.betterThan === 50 ? ' is-median' : ''}`} x={x(m.betterThan)} y={POP_Y + 24} textAnchor="middle">{short(m.value)}</text>
            <text className="level-pop__share" x={x(m.betterThan)} y={POP_Y + 38} textAnchor="middle">{m.betterThan} %</text>
          </g>
        ))}
        <rect className="level-pop__bubble" x={bubbleX} y={0} width={bubbleW} height={18} rx={9} />
        <text className="level-pop__bubble-text" x={bubbleX + bubbleW / 2} y={13} textAnchor="middle">{youLabel}</text>
        <circle className="level-pop__you" cx={you} cy={POP_Y} r={9} />
      </svg>
    </div>
  );
}

/** Une barre du graphe par semaine : sa hauteur, sa partie forte (vigoureuses), son libellé. */
interface WeekBar {
  key: number;
  label: string;
  value: number;
  /** Partie forte, dessinée par-dessus en bas de la barre (minutes vigoureuses). */
  strong?: number;
  /** Chiffre au-dessus de la barre (jours actifs). */
  valueLabel?: string;
  /** Barre en vert plein (semaine qui a son compte) ou en gris ; sans, en vert clair. */
  reached?: boolean;
}

interface WeekLine {
  value: number;
  /** À gauche : le repère ; à droite : ce qu'il vaut, une ligne par élément. */
  left: string;
  right: readonly string[];
}

const CHART_LEFT = 30;
const CHART_RIGHT = 62;
const CHART_TOP = 16;
const CHART_BOTTOM = 22;

/** Graphe en barres par semaine, lignes de repère pointillées (efforts : 150 et 300 min ; régularité : l'objectif). */
function WeekChart({ bars, lines, max, height, label }: { bars: readonly WeekBar[]; lines: readonly WeekLine[]; max: number; height: number; label: string }) {
  const { frame, width } = useFrameWidth();
  const plotW = width - CHART_LEFT - CHART_RIGHT;
  const plotH = height - CHART_TOP - CHART_BOTTOM;
  const slot = plotW / Math.max(1, bars.length);
  const barW = Math.min(30, slot * 0.62);
  const y = (v: number) => CHART_TOP + plotH - (plotH * Math.max(0, Math.min(v, max))) / max;
  return (
    <div ref={frame} className="level-chart">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <line className="level-week__axis" x1={CHART_LEFT} x2={width - CHART_RIGHT} y1={y(0)} y2={y(0)} />
        {bars.map((bar, k) => {
          const cx = CHART_LEFT + slot * (k + 0.5);
          const tone = bar.reached === undefined ? 'soft' : bar.reached ? 'on' : 'off';
          return (
            <g key={bar.key}>
              {bar.value > 0 && <rect className={`level-week__bar is-${tone}`} x={cx - barW / 2} y={y(bar.value)} width={barW} height={y(0) - y(bar.value)} rx={4} />}
              {bar.strong !== undefined && bar.strong > 0 && (
                <rect className="level-week__bar is-on" x={cx - barW / 2} y={y(bar.strong)} width={barW} height={y(0) - y(bar.strong)} rx={4} />
              )}
              {bar.valueLabel !== undefined && <text className="level-week__count" x={cx} y={y(bar.value) - 4} textAnchor="middle">{bar.valueLabel}</text>}
              <text className="level-week__label" x={cx} y={height - 6} textAnchor="middle">{bar.label}</text>
            </g>
          );
        })}
        {lines.map((line) => (
          <g key={line.value}>
            <line className="level-week__ref" x1={CHART_LEFT} x2={width - CHART_RIGHT} y1={y(line.value)} y2={y(line.value)} />
            <text className="level-week__ref-text" x={CHART_LEFT - 4} y={y(line.value) + 4} textAnchor="end">{line.left}</text>
            {line.right.map((text, k) => (
              <text key={k} className="level-week__ref-text" x={width - CHART_RIGHT + 6} y={y(line.value) + 4 + (k - (line.right.length - 1) / 2) * 12}>{text}</text>
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Graphe des efforts : minutes de chaque semaine, vigoureuses en vert plein, repères du barème. */
function EffortsChart({ efforts }: { efforts: LevelEffortInput }) {
  const weeks = effortBars(efforts);
  const lines = effortRefLines(efforts.youthFactor);
  const top = Math.max(...lines.map((l) => l.minutes), ...weeks.map((w) => w.equivalentMin), 1);
  const bars: WeekBar[] = weeks.map((w) => ({ key: w.fromMs, label: dayMonthNumeric(w.fromMs), value: w.equivalentMin, strong: w.vigorousMin }));
  return (
    <>
      <WeekChart bars={bars} max={top * 1.13} height={190}
        lines={lines.map((l) => ({ value: l.minutes, left: formatDecimal(l.minutes, 0), right: [`${l.points} points`] }))}
        label={`Minutes par semaine : ${weeks.map((w) => `${dayMonthNumeric(w.fromMs)}, ${formatDecimal(w.equivalentMin, 0)} min dont ${formatDecimal(w.vigorousMin, 0)} vigoureuses`).join(' ; ')}`} />
      <div className="level-detail__legend">
        <span><i className="level-detail__swatch is-on" />vigoureuses</span>
        <span><i className="level-detail__swatch is-soft" />autres</span>
      </div>
    </>
  );
}

/** Graphe de la régularité : jours actifs de chaque semaine, la plus ancienne à gauche, ligne de l'objectif. */
function RegularityChart({ regularite }: { regularite: LevelRegularityInput }) {
  const target = LEVEL_RULES.activeDaysTarget;
  const days = [...regularite.activeBySlice].reverse();
  const bars: WeekBar[] = days.map((active, k) => ({
    key: k, label: k === 0 ? 'S1' : String(k + 1), value: active, valueLabel: String(active), reached: active >= target,
  }));
  return (
    <WeekChart bars={bars} max={Math.max(target + 2, ...days.map((d) => d + 1))} height={150}
      lines={[{ value: target, left: String(target), right: ['objectif', `${target} jours`] }]}
      label={`Jours actifs par semaine, de la plus ancienne à la plus récente : ${days.join(', ')} ; objectif ${target}`} />
  );
}

const SOURCE_NAME: Record<FormeSource['kind'], string> = { course: 'VO2max à pied', velo: 'VO2max au vélo', coeur: 'FC de repos' };

/** Une source de la forme : sa mesure, sa place, sa barre, d'où elle vient et la table ; `counted` faux, elle le dit. */
function FormeSection({ source, counted }: { source: FormeSource; counted: boolean }) {
  const { scale } = source;
  return (
    <section className="level-detail__section">
      <div className="level-detail__source-head">
        <span className="ui-eyebrow">{SOURCE_NAME[source.kind]}</span>
        {scale && <span className="level-detail__source-value num">{formatDecimal(scale.value, 0)} <small>{scale.unit}</small></span>}
      </div>
      {scale ? (
        <>
          <p className="level-detail__phrase">
            <LevelTextView text={standingPhrase(scale)} />
            {scale.lowerIsBetter && <span className="level-detail__aside"> (plus basse vaut mieux)</span>}
            {!counted && <span className="level-detail__aside"> (pas comptée, la meilleure des deux compte)</span>}
          </p>
          <PopulationBar source={{ ...source, scale }} />
          <p className="level-detail__ref">{source.origin ? `${source.origin}. ` : ''}Référence : {scale.reference}.</p>
        </>
      ) : (
        <p className="level-detail__proof"><LevelTextView text={source.text} /></p>
      )}
    </section>
  );
}

export default function SportLevelDetail({ level, partId, onClose }: { level: SportLevelView; partId: LevelPartId; onClose: () => void }) {
  const part = level.parts.find((p) => p.id === partId);
  if (!part) return null;
  const present = part.points !== null;
  const { inputs } = level;
  const pistes = level.pistes.parts[partId];
  const sources = inputs.forme;
  const counted = countedForme(sources);

  let proof;
  if (!present || !part.proof) proof = part.missingHint;
  else if (partId === 'efforts') proof = <><LevelTextView text={part.proof} />. {intensityText()}</>;
  else if (partId === 'regularite' && inputs.regularite) proof = <><LevelTextView text={part.proof} /><LevelTextView text={fullWeeksText(inputs.regularite)} /></>;
  else if (partId === 'forme') {
    proof = formeProofText(sources);
  } else proof = <LevelTextView text={part.proof} />;

  return (
    <Dialog title={LEVEL_PART_LABEL[partId]} onClose={onClose} className="level-detail">
      <div className="level-detail__score">
        <span className="level-detail__score-num num">{present ? Math.round(part.points!) : '—'}</span>
        <div className="level-detail__score-side">
          <PartBar points={part.points} className="level-detail__bar" />
          <span className="level-detail__weight">{present ? `sur 100 · compte pour ${weightText(part.weight)} de la note` : 'pas comptée dans la note'}</span>
        </div>
      </div>
      <p className="level-detail__proof">{proof}</p>

      {partId === 'efforts' && inputs.efforts && (
        <section className="level-detail__section">
          <span className="ui-eyebrow">Minutes par semaine</span>
          <EffortsChart efforts={inputs.efforts} />
          <p className="level-detail__ref">{effortRefsText(inputs.efforts.youthFactor)}</p>
        </section>
      )}
      {partId === 'regularite' && inputs.regularite && (
        <section className="level-detail__section">
          <span className="ui-eyebrow">Jours actifs par semaine</span>
          <RegularityChart regularite={inputs.regularite} />
          <p className="level-detail__ref">{regularityRefText(inputs.regularite.activeBySlice.length)}</p>
        </section>
      )}
      {partId === 'forme' && sources.map((source) => <FormeSection key={`${source.kind}-${source.atMs}`} source={source} counted={counted.includes(source)} />)}

      {pistes.pistes.length > 0 ? (
        <section className="level-detail__section">
          <span className="ui-eyebrow">Pour la faire monter</span>
          <ul className="level-detail__pistes">
            {pistes.pistes.map((piste) => (
              <li key={`${piste.kind}-${piste.source ?? ''}`}>
                <IconArrowUp size={14} className="level-detail__arrow" />
                <span><LevelTextView text={piste.text} /></span>
              </li>
            ))}
          </ul>
        </section>
      ) : pistes.notice && (
        <section className="level-detail__section">
          {!pistes.atMax && <span className="ui-eyebrow">Pour la faire monter</span>}
          <p className={`level-detail__notice${pistes.atMax ? ' is-max' : ''}`}><LevelTextView text={pistes.notice} /></p>
        </section>
      )}
    </Dialog>
  );
}
