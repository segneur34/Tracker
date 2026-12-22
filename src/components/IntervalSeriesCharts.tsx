import { useRef, useState, type ReactNode } from 'react';
import { ReferenceLine } from 'recharts';
import { niceTicks } from '../core/chartZoom';
import { formatLandSpeed, formatSpeedValue, isInverseUnit, speedUnitLabel } from '../core/units';
import { createHoverStore } from '../hooks/useChartHover';
import { useChartZoom } from '../hooks/useChartZoom';
import { useElementSize } from '../hooks/useElementSize';
import { formatIntervalClock } from '../recording/intervalTimer';
import type { IntervalProfileRow, IntervalSeriesCharts as SeriesCurves } from '../running/intervalCharts';
import { barStep } from '../running/intervalSeries';
import { hoveredRow, inChartView, type ChartHoverEvent } from './chartHover';
import { RowReadout, type Readout } from './ChartReadout';
import { CHART_MARK_COLOR, SPEED_COLOR } from './chartStyle';
import { hasHeartRates, repColor, seriesReference, showsRepNumber, speedValue, type IntervalSeriesView, type IntervalUnits } from './intervalSeriesView';
import TrackChart, { type TrackSeries, type TrackYAxis } from './TrackChart';

/**
 * Graphes d'une série de l'onglet « fractionné » (lot 330) : barres d'écart à
 * la moyenne ou à la visée, cœur à la fin de l'effort et du repos, courbes
 * superposées des répétitions. Les deux premiers sont dessinés ici, une
 * colonne par répétition qui se touche ; le troisième est un graphe zoomable
 * comme les autres (`TrackChart`).
 */

const GRAPH_HEIGHT_PX = 190;
const MINI_HEIGHT_PX = 62;
const CURVES_HEIGHT_PX = 220;
/** Place des graduations à gauche du tracé, en pixels, la même dans `.an-ivl-graph__cols` (`IntervalAnalysis.css`). */
const GUTTER_PX = 42;
/** Colonne sous laquelle deux valeurs voisines se recouvriraient : seule celle de la répétition choisie s'écrit. */
const LABEL_MIN_PITCH_PX = 32;
const BAR_MAX_PX = 24;
const BAR_RADIUS_PX = 4;
/** Trait des courbes : une répétition parmi les autres, et les deux qu'on compare. */
const THIN_WIDTH = 1.3;
const STRONG_WIDTH = 2.5;
/** Transparence des autres courbes (hexadécimal, à la suite de la couleur), avec et sans répétition choisie. */
const FADED_ALPHA = '66';
const LIGHT_ALPHA = 'cc';
export const SHOWN_CURVE_COLOR = 'var(--chart-shown)';
export const BASE_CURVE_COLOR = 'var(--ink)';

/** Cadre d'un graphe à une colonne par répétition : le dessin, mesuré, et les colonnes à toucher derrière lui. */
function RepGraph({ view, height, selected, onPick, describe, label, children }: {
  view: IntervalSeriesView;
  height: number;
  selected: number | null;
  onPick: (rep: number) => void;
  /** Valeur d'une répétition, lue par un lecteur d'écran. */
  describe: (index: number) => string;
  label: string;
  children: (geometry: { width: number; pitch: number; x: (index: number) => number }) => ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementSize(frame)?.width ?? 0;
  const count = view.reps.length;
  const pitch = (width - GUTTER_PX) / Math.max(1, count);
  return (
    <div ref={frame} className="an-ivl-graph" role="group" aria-label={label}>
      <div className="an-ivl-graph__cols">
        {view.reps.map(({ rep }, i) => (
          <button key={rep} type="button" aria-pressed={selected === rep} aria-label={`Répétition ${rep}, ${describe(i)}`} onClick={() => onPick(rep)} />
        ))}
      </div>
      <svg height={height} width="100%" aria-hidden="true">
        {width > GUTTER_PX && children({ width, pitch, x: (i) => GUTTER_PX + pitch * (i + 0.5) })}
      </svg>
    </div>
  );
}

/** Numéros des répétitions sous un graphe. */
function RepNumbers({ view, x, y, selected }: { view: IntervalSeriesView; x: (index: number) => number; y: number; selected: number | null }) {
  const count = view.reps.length;
  return view.reps.map(({ rep }, i) => (showsRepNumber(rep, i, count) || rep === selected) && (
    <text key={rep} x={x(i)} y={y} textAnchor="middle" className={rep === selected ? 'is-strong' : undefined}>{rep}</text>
  ));
}

/** Trait horizontal et sa valeur, à gauche. */
function GridLine({ y, width, text }: { y: number; width: number; text: string }) {
  return (
    <>
      <line x1={GUTTER_PX} x2={width} y1={y} y2={y} stroke="var(--chart-grid)" />
      <text x={GUTTER_PX - 6} y={y + 4} textAnchor="end">{text}</text>
    </>
  );
}

/** Barre de `y0` à `y`, arrondie au bout libre. */
const barPath = (x: number, width: number, y0: number, y: number): string => {
  const up = y <= y0;
  const h = Math.max(2, Math.abs(y - y0));
  const r = Math.min(BAR_RADIUS_PX, h, width / 2);
  const end = up ? y0 - h : y0 + h;
  const back = up ? end + r : end - r;
  const x1 = x + width;
  return `M${x},${y0}V${back}Q${x},${end} ${x + r},${end}H${x1 - r}Q${x1},${end} ${x1},${back}V${y0}Z`;
};

/** Barres d'écart d'une série : couleurs, hauteurs et tendance, dans la géométrie donnée. */
function Bars({ view, x, pitch, y }: { view: IntervalSeriesView; x: (index: number) => number; pitch: number; y: (speedMs: number) => number }) {
  const refMs = seriesReference(view);
  if (refMs === null) return null;
  const width = Math.max(2, Math.min(BAR_MAX_PX, pitch - Math.min(6, pitch / 3)));
  return view.reps.map(({ rep, work }, i) => work.speedMs !== null && (
    <path key={rep} d={barPath(x(i) - width / 2, width, y(refMs), y(work.speedMs))} fill={repColor(i, view.reps.length)} />
  ));
}

/** Vue « Vitesse » : une barre par répétition, vers le haut plus vite que la référence, vers le bas plus lent. */
export function SpeedBars({ view, spread, units, selected, onPick }: {
  view: IntervalSeriesView;
  /** Demi-échelle, en part de la référence, la même pour toutes les séries (`barSpread`). */
  spread: number;
  units: IntervalUnits;
  selected: number | null;
  onPick: (rep: number) => void;
}) {
  const refMs = seriesReference(view);
  if (refMs === null) return <div className="ui-muted">Répétitions hors de la trace : pas de vitesse à montrer.</div>;
  const { summary, reps } = view;
  const top = 16;
  const bottom = 34;
  const y = (speedMs: number) => top + ((GRAPH_HEIGHT_PX - top - bottom) * (1 - (speedMs / refMs - 1) / spread)) / 2;
  const step = barStep(spread);
  const valueOf = (speedMs: number) => speedValue(speedMs, units);
  const first = reps.findIndex((r) => r.work.speedMs !== null);
  const last = reps.reduce((k, r, i) => (r.work.speedMs !== null ? i : k), first);
  return (
    <RepGraph view={view} height={GRAPH_HEIGHT_PX} selected={selected} onPick={onPick} label={`Écart de chaque répétition à la ${view.targetMs === null ? 'moyenne' : 'visée'}`}
      describe={(i) => formatLandSpeed(reps[i].work.speedMs, units.speed, units.distance)}>
      {({ width, pitch, x }) => (
        <>
          {[step, -step].map((p) => <GridLine key={p} y={y(refMs * (1 + p))} width={width} text={valueOf(refMs * (1 + p))} />)}
          <GridLine y={y(refMs)} width={width} text={valueOf(refMs)} />
          <Bars view={view} x={x} pitch={pitch} y={y} />
          <line x1={GUTTER_PX} x2={width} y1={y(refMs)} y2={y(refMs)} stroke={CHART_MARK_COLOR} strokeWidth={1.5} />
          {summary.trend && (
            <line x1={x(first)} x2={x(last)} y1={y(summary.trend.firstMs)} y2={y(summary.trend.lastMs)} stroke={CHART_MARK_COLOR} strokeWidth={1.5} strokeDasharray="6 4" />
          )}
          {/* Après les barres et la tendance : le fond d'un chiffre plus large que sa colonne les couvre. */}
          {reps.map(({ rep, work }, i) => {
            const extreme = rep === summary.best?.rep || rep === summary.worst?.rep;
            if (work.speedMs === null || !(rep === selected || (extreme && (selected === null || pitch >= LABEL_MIN_PITCH_PX)))) return null;
            const above = work.speedMs >= refMs;
            return <text key={rep} className="is-strong is-value" x={x(i)} y={y(work.speedMs) + (above ? -5 : 13)} textAnchor="middle">{valueOf(work.speedMs)}</text>;
          })}
          <RepNumbers view={view} x={x} y={GRAPH_HEIGHT_PX - 4} selected={selected} />
        </>
      )}
    </RepGraph>
  );
}

/** Mêmes barres en petit, sur la carte fermée : sans graduation ni toucher, la carte entière s'ouvre. */
export function MiniBars({ view, spread }: { view: IntervalSeriesView; spread: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementSize(frame)?.width ?? 0;
  const refMs = seriesReference(view);
  if (refMs === null) return null;
  const pitch = width / Math.max(1, view.reps.length);
  const x = (i: number) => pitch * (i + 0.5);
  const y = (speedMs: number) => 2 + ((MINI_HEIGHT_PX - 18) * (1 - (speedMs / refMs - 1) / spread)) / 2;
  return (
    <div ref={frame} className="an-ivl-graph an-ivl-graph--mini">
      <svg height={MINI_HEIGHT_PX} width="100%" aria-hidden="true">
        {width > 0 && (
          <>
            <Bars view={view} x={x} pitch={pitch} y={y} />
            <line x1={0} x2={width} y1={y(refMs)} y2={y(refMs)} stroke={CHART_MARK_COLOR} strokeWidth={1.5} />
            <RepNumbers view={view} x={x} y={MINI_HEIGHT_PX - 3} selected={null} />
          </>
        )}
      </svg>
    </div>
  );
}

/** Vue « Cœur » : point plein à la fin de l'effort, point creux à la fin du repos qui le suit. */
export function HeartRateSteps({ view, selected, onPick }: { view: IntervalSeriesView; selected: number | null; onPick: (rep: number) => void }) {
  const rests = view.rests ?? [];
  const values = rests.flatMap((r) => [r.endBpm, r.restBpm]).filter((v): v is number => v !== null);
  if (!hasHeartRates(view) || values.length === 0) return <div className="ui-muted">Pas de fréquence cardiaque à la fin des efforts de cette série.</div>;
  const low = Math.min(...values) - 3;
  const high = Math.max(...values) + 3;
  const step = high - low > 60 ? 20 : 10;
  const lo = Math.floor(low / step) * step;
  const hi = Math.ceil(high / step) * step;
  const y = (bpm: number) => 16 + ((GRAPH_HEIGHT_PX - 40) * (hi - bpm)) / (hi - lo);
  const ticks = Array.from({ length: (hi - lo) / step + 1 }, (_, k) => lo + k * step);
  return (
    <RepGraph view={view} height={GRAPH_HEIGHT_PX} selected={selected} onPick={onPick} label="Cœur à la fin de chaque effort et de chaque repos"
      describe={(i) => {
        const { endBpm, restBpm } = rests[i];
        return `${endBpm ?? '—'} bpm à la fin de l'effort${restBpm === null ? '' : `, ${restBpm} à la fin du repos`}`;
      }}>
      {({ width, x }) => (
        <>
          {ticks.map((v) => <GridLine key={v} y={y(v)} width={width} text={`${v}`} />)}
          {rests.map(({ endBpm, restBpm }, i) => {
            const color = repColor(i, rests.length);
            const { rep } = view.reps[i];
            return (
              <g key={rep}>
                {endBpm !== null && restBpm !== null && (
                  <line x1={x(i)} x2={x(i)} y1={y(endBpm)} y2={y(restBpm)} stroke={CHART_MARK_COLOR} strokeWidth={2} />
                )}
                {restBpm !== null && <circle cx={x(i)} cy={y(restBpm)} r={4.5} fill="var(--surface)" stroke={color} strokeWidth={2} />}
                {endBpm !== null && <circle cx={x(i)} cy={y(endBpm)} r={5.5} fill={color} stroke="var(--surface)" strokeWidth={1.5} />}
                {endBpm !== null && rep === selected && <text className="is-strong" x={x(i)} y={y(endBpm) - 9} textAnchor="middle">{endBpm}</text>}
              </g>
            );
          })}
          <RepNumbers view={view} x={x} y={GRAPH_HEIGHT_PX - 4} selected={selected} />
        </>
      )}
    </RepGraph>
  );
}

/** Abscisse des courbes : le temps depuis le départ de la répétition. */
const CURVES_X = { key: 't', format: (v: number) => formatIntervalClock(v) };

/**
 * Vue « Courbes » : la vitesse de chaque répétition depuis son départ, l'une
 * sur l'autre. La répétition choisie en violet, celle à qui on la compare (ou
 * la moyenne) à l'encre, les autres en fin. Zoom (double-clic, zone tirée,
 * deux doigts) et lecture au-dessus comme les graphes de la trace, mais sans
 * « Afficher » : aucune courbe n'est un tronçon de la trace.
 */
export function RepCurves({ view, curves, stepS, units, selected, compared, resetKey }: {
  view: IntervalSeriesView;
  curves: SeriesCurves;
  /** Pas du profil de vitesse, en secondes. */
  stepS: number;
  units: IntervalUnits;
  selected: number | null;
  /** Répétition à qui comparer, ou `null` pour la moyenne. */
  compared: number | null;
  /** Change avec la série : le zoom revient à tout voir. */
  resetKey: string;
}) {
  const { rows, domain, length } = curves;
  const zoom = useChartZoom({ min: 0, max: length * stepS }, resetKey);
  /** Ligne survolée, hors de l'état du graphe : le doigt qui glisse ne redessine que la lecture. */
  const [hover] = useState(() => createHoverStore<IntervalProfileRow>());
  const { launchS } = view.summary;
  const count = view.reps.length;
  const baseKey = compared === null ? 'mean' : `r${compared}`;
  const baseName = compared === null ? 'Moyenne' : `Rép. ${compared}`;
  const series: TrackSeries<IntervalProfileRow>[] = [
    ...view.reps.flatMap(({ rep }, i): TrackSeries<IntervalProfileRow>[] => (rep === selected || rep === compared ? [] : [
      { kind: 'line', key: `r${rep}`, name: `Rép. ${rep}`, color: `${repColor(i, count)}${selected === null ? LIGHT_ALPHA : FADED_ALPHA}`, width: THIN_WIDTH, activeDotR: false },
    ])),
    { kind: 'line', key: baseKey, name: baseName, color: BASE_CURVE_COLOR, width: STRONG_WIDTH, activeDotR: 4 },
    ...(selected === null ? [] : [
      { kind: 'line' as const, key: `r${selected}`, name: `Rép. ${selected}`, color: SHOWN_CURVE_COLOR, width: STRONG_WIDTH, activeDotR: 4 as const },
    ]),
  ];
  const axis: TrackYAxis = {
    color: SPEED_COLOR, unit: speedUnitLabel(units.speed, units.distance), domain: domain ?? ['auto', 'auto'], allowDataOverflow: domain !== undefined,
    reversed: isInverseUnit(units.speed), width: 46, ...(domain ? { ticks: niceTicks({ min: domain[0], max: domain[1] }) } : {}),
    tickFormatter: (v: number) => formatSpeedValue(v, units.speed),
  };
  const read = (row: IntervalProfileRow): Readout | null => {
    const { t } = row;
    if (t === null || !inChartView(zoom.view, t)) return null;
    const value = (key: string, name: string, color: string) => ({ text: `${name} ${formatLandSpeed(row[`${key}Ms`] ?? null, units.speed, units.distance)}`, color });
    return {
      values: [
        ...(selected === null ? [] : [value(`r${selected}`, `Rép. ${selected}`, SHOWN_CURVE_COLOR)]),
        value(baseKey, baseName, BASE_CURVE_COLOR),
      ],
      at: `${formatIntervalClock(t)} après le départ`,
    };
  };
  return (
    <div className="an-ivl-curves">
      <RowReadout line store={hover} read={read} />
      <TrackChart rows={rows} zoom={zoom} x={CURVES_X} yAxes={[axis]} series={series} onHover={(e: ChartHoverEvent) => hover.set(hoveredRow(e, rows))}
        onLeave={() => hover.set(null)} style={CURVES_STYLE}
        front={launchS !== null && launchS > 0 && (
          <ReferenceLine x={launchS} stroke={CHART_MARK_COLOR} strokeDasharray="4 3"
            label={{ value: 'lancé', position: 'insideTopLeft', fill: CHART_MARK_COLOR, fontSize: 11 }} />
        )} />
    </div>
  );
}

const CURVES_STYLE = { width: '100%', height: `${CURVES_HEIGHT_PX}px` } as const;
