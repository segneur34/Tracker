import { useEffect, useMemo, useState } from 'react';
import { ReferenceArea } from 'recharts';
import { plural } from '../core/basics';
import { niceTicks } from '../core/chartZoom';
import type { PumpCurveParams, PumpingSeries } from '../core/pumping';
import {
  meanPumpCurve, PUMP_METRICS, pumpCurve, pumpHeartRate, pumpMeanSpeedMs, pumpMetricValue, rankPumpSeries, type PumpCurve, type PumpMetric,
} from '../core/pumpingCurves';
import type { TrackPoint } from '../core/types';
import { formatDecimal, formatMeters, formatShortDuration, formatSpeed, formatSpeedValue, formatTimeOfDay, SPEED_UNIT_LABEL, toDisplaySpeed, type SpeedUnit } from '../core/units';
import { createHoverStore } from '../hooks/useChartHover';
import { useChartZoom } from '../hooks/useChartZoom';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { CADENCE_COLOR } from './cadenceColors';
import { hoveredRow, inChartView, type ChartHoverEvent } from './chartHover';
import { RowReadout, type Readout } from './ChartReadout';
import { CHART_MARK_COLOR, PHASE_FILL } from './chartStyle';
import ColumnGraph, { GridLine } from './ColumnGraph';
import { barPath, barWidth } from './columnGraphShape';
import { HEART_RATE_COLOR } from './heartRateColors';
import { HIGHLIGHT_SHOWN_COLOR, OVERLAY_COLORS } from './highlightColors';
import { IconBack, IconChart, IconChevronRight, IconMap } from './icons';
import { isSeriesGroup, isSingleSeries, seriesGroupKey, seriesKey, type PumpingHighlightKey } from './pumpingHighlight';
import {
  OVERLAY_MAX, PUMP_METRIC_LABEL, pumpChartRange, pumpChartRows, pumpMetricNumber, pumpMetricShown, pumpMetricText, pumpMetricUnit, toggleSlot,
  type KeyedPumpCurve, type OverlaySlots, type PumpChartRow,
} from './pumpingRankingView';
import TrackChart, { type TrackSeries } from './TrackChart';
import Button from './ui/Button';
import SegmentedControl from './ui/SegmentedControl';
import StatTile from './ui/StatTile';
import Swatch from './ui/Swatch';

/** Pumpings montrés au téléphone (décision du 25/12) ; tous sur ordinateur. */
const PHONE_COUNT = 10;
/** Pumpings superposés d'office. */
const OVERLAY_START = 3;
const BARS_HEIGHT_PX = 176;
const CURVE_HEIGHT_PX = 132;
/** Colonne sous laquelle deux numéros voisins se toucheraient : seuls ceux des pumpings choisis s'écrivent. */
const NUMBER_MIN_PITCH_PX = 20;
/** Hauteur minimale de l'échelle d'une courbe : une variation infime ne doit pas remplir le graphe. */
const MIN_SPEED_SPAN = 4;
const MIN_CADENCE_SPAN = 24;
const MIN_BPM_SPAN = 20;
const STRONG_WIDTH = 2.5;
const THIN_WIDTH = 1;
/** Transparence des autres pumpings, derrière ceux qu'on superpose (hexadécimal, à la suite de la couleur). */
const OTHERS_COLOR = '#90a4ae66';
const MEAN_COLOR = 'var(--ink)';
const MEAN_KEY = 'moy';
const CURVE_STYLE = { width: '100%', height: `${CURVE_HEIGHT_PX}px` } as const;
const CURVES_X = { key: 't', format: (v: number) => `${v} s`.replace('-', '−') };

export interface PumpingRankingProps {
  /** Séries de coups de la session, dans l'ordre ; au moins une. */
  series: PumpingSeries[];
  track: TrackPoint[];
  /** FC lissée de chaque point de la trace, `null` sans mesure. */
  bpm: readonly (number | null)[];
  curveParams: PumpCurveParams;
  /** Trou de la trace, en secondes : aucune courbe ne le traverse. */
  gapS: number;
  speedUnit: SpeedUnit;
  /** Couleur de la vitesse dans les graphes du module. */
  speedColor: string;
  accent: string;
  /** Surbrillance de l'onglet sur la carte. */
  shown: string | null;
  onShow: (key: PumpingHighlightKey | null) => void;
}

/** Une courbe des graphes : sa clé, sa couleur (celle de la grandeur si elle manque), son nom dans la lecture. */
interface DrawnCurve extends KeyedPumpCurve {
  color?: string;
  name?: string;
  thin?: boolean;
}

/**
 * Trois graphes sur le même temps, vitesse, cadence et cœur, au zoom et au
 * survol partagés : empilés sur un téléphone, côte à côte sur ordinateur.
 */
function PumpingCurves({ curves, length, params, bandS, speedUnit, speedColor, resetKey }: {
  curves: DrawnCurve[];
  /** Pas du plus long des pumpings montrés : la largeur des graphes. */
  length: number;
  params: PumpCurveParams;
  /** Durée du pumping seul en détail, en bande derrière les courbes. */
  bandS: number | null;
  speedUnit: SpeedUnit;
  speedColor: string;
  resetKey: string;
}) {
  const { beforeS, stepS } = params;
  const rows = useMemo(() => pumpChartRows(curves, length, beforeS, stepS, speedUnit), [curves, length, beforeS, stepS, speedUnit]);
  const zoom = useChartZoom({ min: -beforeS, max: (length - 1) * stepS - beforeS }, resetKey);
  const [hover] = useState(() => createHoverStore<PumpChartRow>());
  const named = curves.filter((c) => !c.thin);
  const charts = [
    { field: 'v', name: 'Vitesse', color: speedColor, unit: SPEED_UNIT_LABEL[speedUnit], minSpan: MIN_SPEED_SPAN, text: (v: number) => formatSpeedValue(v, speedUnit) },
    { field: 'c', name: 'Cadence', color: CADENCE_COLOR, unit: 'coups/min', minSpan: MIN_CADENCE_SPAN, text: (v: number) => formatDecimal(v, 0) },
    { field: 'h', name: 'Cœur', color: HEART_RATE_COLOR, unit: 'bpm', minSpan: MIN_BPM_SPAN, text: (v: number) => formatDecimal(v, 0) },
  ];
  return (
    <div className="an-pump-curves">
      {charts.map(({ field, name, color, unit, minSpan, text }) => {
        const range = pumpChartRange(rows, curves.map((c) => field + c.key), minSpan);
        if (!range) return null;
        const read = (row: PumpChartRow): Readout | null => {
          if (!inChartView(zoom.view, row.t)) return null;
          const values = named.flatMap((c) => {
            const v = row[field + c.key] ?? null;
            return v === null ? [] : [{ text: `${c.name ? `${c.name} ` : ''}${text(v)}`, color: c.color ?? color }];
          });
          return values.length === 0 ? null : { values, at: CURVES_X.format(row.t) };
        };
        const series = curves.map((c): TrackSeries<PumpChartRow> => ({
          kind: 'line', key: field + c.key, name: c.name ?? name, color: c.color ?? color, width: c.thin ? THIN_WIDTH : STRONG_WIDTH, activeDotR: c.thin ? false : 4,
        }));
        return (
          <div key={field}>
            <RowReadout line store={hover} read={read} label={`${name} (${unit})`} color={color} />
            <TrackChart rows={rows} zoom={zoom} x={CURVES_X} grid="horizontal" syncId="pumping" showReset={field === 'v'} style={CURVE_STYLE}
              yAxes={[{ color, domain: [range.min, range.max], ticks: niceTicks(range, 4), width: 36, allowDataOverflow: true }]} series={series}
              onHover={(e: ChartHoverEvent) => hover.set(hoveredRow(e, rows))} onLeave={() => hover.set(null)}>
              {bandS !== null && <ReferenceArea x1={0} x2={bandS} fill={PHASE_FILL} fillOpacity={0.25} strokeOpacity={0} />}
            </TrackChart>
          </div>
        );
      })}
    </div>
  );
}

/** Barres du classement : une par pumping, à toucher ; vers le bas, une vitesse perdue. */
function RankingBars({ list, metric, speedUnit, colorOf, onPick }: {
  list: PumpingSeries[];
  metric: PumpMetric;
  speedUnit: SpeedUnit;
  /** Couleur d'une barre, et si son pumping est choisi. */
  colorOf: (n: number) => { color: string; on: boolean };
  onPick: (n: number) => void;
}) {
  const values = list.map((s) => pumpMetricShown(pumpMetricValue(s, metric), metric, speedUnit));
  const high = Math.max(...values, 0);
  const low = Math.min(...values, 0);
  const top = 16;
  const bottom = low < 0 ? 32 : 20;
  const span = high - low || 1;
  const y = (v: number) => top + ((BARS_HEIGHT_PX - top - bottom) * (high - v)) / span;
  const columns = list.map((s) => ({ key: s.n, pressed: colorOf(s.n).on, label: `Pumping ${s.n}, ${pumpMetricText(pumpMetricValue(s, metric), metric, speedUnit)}` }));
  return (
    <ColumnGraph columns={columns} height={BARS_HEIGHT_PX} onPick={onPick} label={`${PUMP_METRIC_LABEL[metric]} de chaque pumping`}>
      {({ width, pitch, x }) => {
        const bar = barWidth(pitch);
        return (
          <>
            {niceTicks({ min: low, max: high }, 3).map((v) => <GridLine key={v} y={y(v)} width={width} text={formatDecimal(v, Number.isInteger(v) ? 0 : 1)} />)}
            {list.map((s, i) => <path key={s.n} d={barPath(x(i) - bar / 2, bar, y(0), y(values[i]))} fill={colorOf(s.n).color} />)}
            {low < 0 && <line x1={x(0) - pitch / 2} x2={width} y1={y(0)} y2={y(0)} stroke={CHART_MARK_COLOR} strokeWidth={1.5} />}
            {list.map((s, i) => {
              const { on } = colorOf(s.n);
              return (
                <g key={s.n}>
                  {on && (
                    <text className="is-strong is-value" x={x(i)} y={y(values[i]) + (values[i] < 0 ? 13 : -5)} textAnchor="middle">
                      {pumpMetricNumber(pumpMetricValue(s, metric), metric, speedUnit)}
                    </text>
                  )}
                  {(on || pitch >= NUMBER_MIN_PITCH_PX) && <text className={on ? 'is-strong' : undefined} x={x(i)} y={BARS_HEIGHT_PX - 4} textAnchor="middle">{s.n}</text>}
                </g>
              );
            })}
          </>
        );
      }}
    </ColumnGraph>
  );
}

/**
 * Classement et détail des pumpings (25/12, maquette validée) : une barre par
 * série de coups, classées au choix ; celle qu'on touche montre ses courbes de
 * vitesse, de cadence et de cœur. Au téléphone, les 10 premières ; sur
 * ordinateur, toutes, et jusqu'à cinq se superposent. À remonter (`key`) quand
 * la session change : ce qui est choisi ici se dit par numéro de série.
 */
export default function PumpingRanking({
  series, track, bpm, curveParams, gapS, speedUnit, speedColor, accent, shown, onShow,
}: PumpingRankingProps) {
  const narrow = useNarrowScreen();
  const [metric, setMetric] = useState<PumpMetric>('distance');
  const [order, setOrder] = useState<'rank' | 'time'>('rank');
  const [picked, setPicked] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [overlaying, setOverlaying] = useState(false);
  const [slots, setSlots] = useState<OverlaySlots>([]);
  const [withOthers, setWithOthers] = useState(false);
  const [withMean, setWithMean] = useState(false);
  /** Séries recalculées (seuil changé) : leurs numéros désignent d'autres pumpings, le choix s'oublie pendant ce rendu. */
  const [chosenOf, setChosenOf] = useState(series);
  if (chosenOf !== series) {
    setChosenOf(series);
    setPicked(null);
    setSlots([]);
  }

  /** Courbes de chaque pumping, par numéro : refaites seulement quand la trace ou les séries changent. */
  const curveOf = useMemo(
    () => new Map(series.map((s) => [s.n, pumpCurve(track, bpm, s, curveParams, gapS)])),
    [series, track, bpm, curveParams, gapS]
  );
  const mean = useMemo(() => meanPumpCurve([...curveOf.values()]), [curveOf]);

  const ranked = rankPumpSeries(series, metric);
  const listed = narrow ? ranked.slice(0, PHONE_COUNT) : ranked;
  const list = order === 'time' ? [...listed].sort((a, b) => a.n - b.n) : listed;
  const at = Math.max(0, list.findIndex((s) => s.n === (picked ?? listed[0].n)));
  const selected = list[at];
  const overlay = overlaying && !narrow;
  const overlaid = slots.flatMap((n, slot) => {
    const s = n === null ? undefined : series.find((x) => x.n === n);
    return s ? [{ s, slot }] : [];
  });

  /**
   * Ce que montre le bouton de la carte. Un pumping déjà sur la carte suit tout ce qui change le choix (barre, classement,
   * filtre, seuil, fenêtre devenue étroite) : son bouton pour l'effacer reste le sien.
   */
  const mapKey = !overlay ? seriesKey(selected.n) : overlaid.length > 0 ? seriesGroupKey(slots) : null;
  const follows = (isSingleSeries(shown) || isSeriesGroup(shown)) && shown !== mapKey;
  useEffect(() => {
    if (follows) onShow(mapKey);
  }, [follows, mapKey, onShow]);
  const firsts = (count: number) => ranked.slice(0, count).map((s) => s.n);
  /** Le mode quitté emporte ce qu'il montrait sur la carte : son bouton pour l'effacer n'est plus là. */
  const setMode = (next: boolean) => {
    if (next === overlaying) return;
    setOverlaying(next);
    if (next && overlaid.length === 0) setSlots(firsts(OVERLAY_START));
    if (isSingleSeries(shown) || isSeriesGroup(shown)) onShow(null);
  };

  const colorOf = (n: number): { color: string; on: boolean } => {
    if (!overlay) return n === selected.n ? { color: HIGHLIGHT_SHOWN_COLOR, on: true } : { color: accent, on: false };
    const slot = slots.indexOf(n);
    return slot < 0 ? { color: 'var(--line-strong)', on: false } : { color: OVERLAY_COLORS[slot], on: true };
  };

  const heartOf = (s: PumpingSeries) => pumpHeartRate(curveOf.get(s.n)!, curveParams);
  const speed = (ms: number) => formatSpeed(ms, speedUnit);
  const hasHeart = [...curveOf.values()].some((c) => c.bpm.some((v) => v !== null));

  const detail = () => {
    const curve = curveOf.get(selected.n)!;
    const heart = heartOf(selected);
    const rank = ranked.indexOf(selected) + 1;
    const onMap = shown === seriesKey(selected.n);
    return (
      <>
        <div className="an-ivl-choice an-ivl-rep">
          <button type="button" className="an-ivl-round" disabled={at === 0} aria-label="Pumping précédent" onClick={() => setPicked(list[at - 1].n)}><IconBack size={18} /></button>
          <div className="an-pump-name" aria-live="polite">
            <strong>Pumping {selected.n}</strong>
            <span className="ui-muted">
              {rank === 1 ? '1er' : `${rank}e`} sur {ranked.length} en {PUMP_METRIC_LABEL[metric].toLowerCase()} · vol {selected.flight} · {formatTimeOfDay(selected.startMs)}
            </span>
          </div>
          <button type="button" className="an-ivl-round" disabled={at === list.length - 1} aria-label="Pumping suivant" onClick={() => setPicked(list[at + 1].n)}><IconChevronRight size={18} /></button>
        </div>
        <SingleCurves curve={curve} mean={comparing ? mean : null} durationS={selected.durationS} params={curveParams} speedUnit={speedUnit} speedColor={speedColor}
          resetKey={`${selected.n}`} />
        <div className="an-ivl-legend"><span>Bande grise : le pumping.</span>{comparing && MEAN_LEGEND}{!hasHeart && <span className="ui-muted">Pas de cœur dans cette session.</span>}</div>
        <div className="an-ivl-figs">
          <StatTile label="Distance" value={formatMeters(selected.distanceM)} />
          <StatTile label="Durée" value={formatShortDuration(selected.durationS)} detail={plural(selected.strokes, 'coup')} />
          <StatTile label="Vitesse" value={speed(pumpMeanSpeedMs(selected))}
            detail={`de ${formatSpeedValue(toDisplaySpeed(selected.speedBeforeMs, speedUnit), speedUnit)} à ${formatSpeedValue(toDisplaySpeed(selected.speedAfterMs, speedUnit), speedUnit)}`} />
          <StatTile label="Cadence" value={`${Math.round(selected.strokesPerMin)} /min`} detail={`${formatDecimal(selected.perStrokeM, 1)} m par coup`} />
          {heart && <StatTile label="Cœur" value={`${Math.round(heart.maxBpm)} bpm`} detail={heart.riseBpm === null ? 'au plus haut' : `au plus haut, +${Math.round(heart.riseBpm)}`} />}
        </div>
        <div className="an-ivl-actions">
          <Button className={onMap ? 'an-ivl-action is-shown' : 'an-ivl-action'} aria-pressed={onMap} onClick={() => onShow(onMap ? null : seriesKey(selected.n))}>
            <IconMap size={16} />{onMap ? 'Masquer sur la carte' : 'Voir sur la carte'}
          </Button>
          {series.length > 1 && (
            <Button className={comparing ? 'an-ivl-action is-shown' : 'an-ivl-action'} aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
              <IconChart size={16} />Comparer à la moyenne
            </Button>
          )}
        </div>
      </>
    );
  };

  const superposed = () => {
    const onMap = isSeriesGroup(shown);
    return (
      <>
        <div className="an-ivl-choice an-ivl-chips">
          <span><strong>{overlaid.length} sur {OVERLAY_MAX}</strong> <span className="ui-muted">Touchez une barre pour l'ajouter ou l'enlever.</span></span>
          <button type="button" onClick={() => setSlots(firsts(OVERLAY_START))}>Les {OVERLAY_START} premiers</button>
          <button type="button" onClick={() => setSlots(firsts(OVERLAY_MAX))}>Les {OVERLAY_MAX} premiers</button>
          <button type="button" onClick={() => setSlots([])}>Tout enlever</button>
          <button type="button" aria-pressed={withOthers} onClick={() => setWithOthers(!withOthers)}>Les autres en fond</button>
          <button type="button" aria-pressed={withMean} onClick={() => setWithMean(!withMean)}>Moyenne</button>
        </div>
        {overlaid.length === 0 ? <p className="ui-muted">Aucun pumping choisi.</p> : (
          <>
            <OverlayCurves overlaid={overlaid} curveOf={curveOf} mean={withMean ? mean : null} withOthers={withOthers} params={curveParams} speedUnit={speedUnit} speedColor={speedColor} />
            <div className="an-ivl-legend">
              <span>0 s : le début de chaque pumping.{withOthers && ' En gris : les autres.'}</span>{withMean && MEAN_LEGEND}
              {!hasHeart && <span className="ui-muted">Pas de cœur dans cette session.</span>}
            </div>
            <div className="ui-overflow-x">
              <table className="ui-table an-pump-versus">
                <thead>
                  <tr>
                    <th>Pumping</th>
                    {PUMP_METRICS.map((m) => <th key={m}>{PUMP_METRIC_LABEL[m]}</th>)}
                    <th>Par coup</th>
                    {hasHeart && <th>Cœur max</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {overlaid.map(({ s, slot }) => (
                    <tr key={s.n} className="ui-table__row">
                      <td><Swatch color={OVERLAY_COLORS[slot]} round gap /><strong>{s.n}</strong> <span className="ui-muted">{formatTimeOfDay(s.startMs)}</span></td>
                      {PUMP_METRICS.map((m) => <td key={m}>{pumpMetricText(pumpMetricValue(s, m), m, speedUnit)}</td>)}
                      <td>{formatDecimal(s.perStrokeM, 1)} m</td>
                      {hasHeart && <td>{heartText(heartOf(s))}</td>}
                      <td><Button size="s" aria-label={`Enlever le pumping ${s.n}`} onClick={() => setSlots(toggleSlot(slots, s.n))}>Enlever</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="an-ivl-actions">
              <Button className={onMap ? 'an-ivl-action is-shown' : 'an-ivl-action'} aria-pressed={onMap} onClick={() => onShow(onMap ? null : seriesGroupKey(slots))}>
                <IconMap size={16} />{onMap ? 'Masquer sur la carte' : 'Voir sur la carte'}
              </Button>
            </div>
          </>
        )}
      </>
    );
  };

  return (
    <div className="an-ivl-list an-pump-rank">
      <div className="an-pump-rank__title">{listed.length < ranked.length ? `Les ${PHONE_COUNT} meilleurs, classés par` : 'Classés par'}</div>
      <div className="an-ivl-chips" role="group" aria-label="Classer par">
        {PUMP_METRICS.map((m) => (
          <button key={m} type="button" aria-pressed={metric === m} onClick={() => {
            setMetric(m);
            setPicked(rankPumpSeries(series, m)[0].n);
          }}>{PUMP_METRIC_LABEL[m]}</button>
        ))}
      </div>
      <div className="an-pump-rank__modes">
        <SegmentedControl<'rank' | 'time'> label="Ordre des barres" fit accent={accent} value={order} onChange={setOrder}
          items={[{ key: 'rank', label: 'Du plus grand au plus petit' }, { key: 'time', label: "Dans l'ordre" }]} />
        {!narrow && series.length > 1 && (
          <SegmentedControl<'one' | 'many'> label="Pumpings montrés" fit accent={accent} value={overlay ? 'many' : 'one'} onChange={(key) => setMode(key === 'many')}
            items={[{ key: 'one', label: 'Un seul en détail' }, { key: 'many', label: 'Superposer' }]} />
        )}
      </div>
      <div className="an-ivl-legend"><span>{PUMP_METRIC_LABEL[metric]} ({pumpMetricUnit(metric, speedUnit)})</span></div>
      <RankingBars list={list} metric={metric} speedUnit={speedUnit} colorOf={colorOf} onPick={(n) => (overlay ? setSlots(toggleSlot(slots, n)) : setPicked(n))} />
      {overlay ? superposed() : detail()}
    </div>
  );
}

/** Légende du trait de la moyenne, à l'encre du thème. */
const MEAN_LEGEND = (
  <span><svg width={16} height={3} aria-hidden="true"><rect width={16} height={3} rx={1.5} fill={MEAN_COLOR} /></svg>moyenne de la sortie</span>
);

const heartText = (heart: ReturnType<typeof pumpHeartRate>): string =>
  heart === null ? '—' : `${Math.round(heart.maxBpm)} bpm${heart.riseBpm === null ? '' : ` (+${Math.round(heart.riseBpm)})`}`;

/** Un pumping seul, chaque courbe à la couleur de sa grandeur, et la moyenne à l'encre si on compare. */
function SingleCurves({ curve, mean, durationS, ...rest }: {
  curve: PumpCurve;
  mean: PumpCurve | null;
  durationS: number;
  params: PumpCurveParams;
  speedUnit: SpeedUnit;
  speedColor: string;
  resetKey: string;
}) {
  const curves = useMemo((): DrawnCurve[] => [
    ...(mean ? [{ key: MEAN_KEY, curve: mean, color: MEAN_COLOR, name: 'moyenne' }] : []),
    { key: 'un', curve },
  ], [curve, mean]);
  return <PumpingCurves curves={curves} length={curve.speedMs.length} bandS={durationS} {...rest} />;
}

/** Pumpings superposés, chacun à sa couleur ; les autres et la moyenne derrière eux, au choix. */
function OverlayCurves({ overlaid, curveOf, mean, withOthers, ...rest }: {
  overlaid: { s: PumpingSeries; slot: number }[];
  curveOf: ReadonlyMap<number, PumpCurve>;
  mean: PumpCurve | null;
  withOthers: boolean;
  params: PumpCurveParams;
  speedUnit: SpeedUnit;
  speedColor: string;
}) {
  const ids = overlaid.map(({ s, slot }) => `${slot}:${s.n}`).join(',');
  const curves = useMemo((): DrawnCurve[] => {
    const chosen = ids.split(',').map((id) => id.split(':').map(Number));
    return [
      ...(withOthers ? [...curveOf].flatMap(([n, curve]) => (chosen.some(([, m]) => m === n) ? [] : [{ key: `${n}`, curve, color: OTHERS_COLOR, thin: true }])) : []),
      ...(mean ? [{ key: MEAN_KEY, curve: mean, color: MEAN_COLOR, name: 'moyenne' }] : []),
      ...chosen.map(([slot, n]) => ({ key: `${n}`, curve: curveOf.get(n)!, color: OVERLAY_COLORS[slot] })),
    ];
  }, [ids, curveOf, mean, withOthers]);
  const length = Math.max(...overlaid.map(({ s }) => curveOf.get(s.n)!.speedMs.length));
  return <PumpingCurves curves={curves} length={length} bandS={null} resetKey={ids} {...rest} />;
}
