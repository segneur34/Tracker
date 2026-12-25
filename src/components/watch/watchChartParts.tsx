import type { ReactNode } from 'react';
import { ReferenceArea } from 'recharts';
import type { XRange } from '../../core/chartZoom';
import type { TrackPoint } from '../../core/types';
import type { WatchGap, WatchGapKind } from '../../core/watchCompare';
import { gapAxisRange } from '../../core/watchView';
import type { WatchResult } from '../../hooks/useWatchCompare';
import type { TrackSeries } from '../TrackChart';
import WatchReadout from './WatchReadout';
import { HEART_DEVICE_NAME, heartPairText, speedPairText, type PairText, type WatchUnits } from './watchTexts';

/**
 * Pièces des graphes d'une analyse, « Montre » allumé : la courbe de la montre à côté de celle du téléphone, les écarts
 * en violet et la lecture à deux valeurs. `watchCharts` les réunit pour les graphes de vitesse et de cœur, les mêmes dans
 * toutes les analyses. Couleurs des deux appareils, par thème (`tokens.css`).
 */

export const PHONE_CURVE_COLOR = 'var(--compare-phone)';
const WATCH_CURVE_COLOR = 'var(--compare-watch)';
/** Axe d'un graphe à deux courbes : ni à la couleur de l'une, ni de l'autre. */
export const PAIR_AXIS_COLOR = 'var(--chart-tick)';

/**
 * Courbe de la montre, à dessiner sous celle du téléphone, de clé `key`, sur le même axe. Ses valeurs ne sont pas dans
 * les lignes du graphe : `valueAt` les lit au point de trace de chaque ligne. Plus large, comme sur la carte : elle
 * dépasse de l'autre là où les deux se confondent.
 */
const watchSeries = <R extends { index: number }>(
  key: keyof R & string, yAxisId: string | undefined, valueAt: (index: number) => number | null,
): TrackSeries<R> => ({
  kind: 'line', key, id: `${key}-montre`, name: 'Montre', ...(yAxisId !== undefined ? { yAxisId } : {}), color: WATCH_CURVE_COLOR, width: 4, activeDotR: 5, under: true,
  read: (row) => valueAt(row.index),
});

/** Sortes d'écarts montrées par un graphe de vitesse (une trace qui saute s'y voit) et par celui du cœur. */
const SPEED_CHART_GAPS: readonly WatchGapKind[] = ['trace', 'vitesse'];
const HEART_CHART_GAPS: readonly WatchGapKind[] = ['coeur'];

/**
 * Écarts en bandes violettes sur un graphe, à poser parmi ses enfants (`{…areas(…)}`) : Recharts ne voit pas une
 * `ReferenceArea` rangée dans un composant à elle. Celui qui est choisi est plus appuyé. `axis` : l'abscisse de chaque
 * point du téléphone ; `yAxisId` : un axe du graphe, s'il les nomme.
 */
const watchGapAreas = (gaps: readonly WatchGap[], kinds: readonly WatchGapKind[], chosen: WatchGap | null, axis: ArrayLike<number>, yAxisId?: string) =>
  gaps.filter((gap) => kinds.includes(gap.kind)).map((gap) => {
    const { min, max } = gapAxisRange(axis, gap);
    return (
      <ReferenceArea key={`ecart-${gap.kind}-${gap.startMs}`} x1={min} x2={max} {...(yAxisId ? { yAxisId } : {})} ifOverflow="hidden"
        stroke="none" fill="var(--chart-shown)" fillOpacity={gap === chosen ? 0.32 : 0.16} />
    );
  });

export interface WatchChartsInput {
  result: WatchResult;
  /** Écart choisi (`WatchCompareView.gap`). */
  gap: WatchGap | null;
  /** Trace du téléphone, et trou au-delà duquel une moyenne s'arrête (`SportProfile.maxGapS`). */
  track: readonly TrackPoint[];
  maxGapS: number;
  /** Abscisse de chaque point du téléphone sur ces graphes, et ce qu'en dit la lecture. */
  axis: readonly number[];
  atLabel: (index: number) => string;
  units: WatchUnits;
  /** Vitesse en m/s et FC que l'analyse trace, par point du téléphone, sans arrondi. */
  speedMs: readonly number[];
  bpm: readonly (number | null)[];
}

/** Lecture au-dessus d'un graphe, à la plage zoomée ; `label` : son nom, si rien ne le porte à sa gauche. */
type PairReadout = (view: XRange | null, label?: string) => ReactNode;

/** Ligne d'un graphe de FC (`HeartRateChart`). */
interface HeartRow {
  index: number;
  hr: number | null;
}

/** Ce que « Montre » allumé ajoute aux graphes de vitesse et de cœur d'une analyse ; ses autres graphes ne changent pas. */
export interface WatchCharts {
  speed: {
    /** Courbe de la montre sous la série `key` ; `shown` met ses m/s dans l'unité du graphe, comme ses lignes. */
    under: <R extends { index: number }>(key: keyof R & string, yAxisId: string | undefined, shown: (speedMs: number) => number | null) => TrackSeries<R>;
    areas: (yAxisId?: string) => ReactNode;
    readout: PairReadout;
  };
  /** `null` : pas de cœur à comparer, le graphe reste tel quel. */
  heart: {
    /** Pour `HeartRateChart` ; la courbe est seule, à la couleur de la montre, si la FC de la session en vient déjà. */
    compare: { color: string; axisColor: string; under?: TrackSeries<HeartRow> };
    areas: ReactNode;
    readout: PairReadout;
  } | null;
}

/** « Montre » allumé : ce qui s'ajoute aux graphes de vitesse et de cœur d'une analyse (courbe, écarts, lecture à deux valeurs). */
export const watchCharts = ({ result: { comparison, curves }, gap, track, maxGapS, axis, atLabel, units, speedMs, bpm }: WatchChartsInput): WatchCharts => {
  const areas = (kinds: readonly WatchGapKind[], yAxisId?: string) => watchGapAreas(comparison.gaps, kinds, gap, axis, yAxisId);
  const readout = (
    phoneName: string, phone: readonly (number | null)[], watch: readonly (number | null)[], text: (a: number | null, b: number | null) => PairText,
  ): PairReadout => (view, label) => (
    <WatchReadout label={label} phoneName={phoneName} phone={phone} watch={watch} text={text} track={track} maxGapS={maxGapS} axis={axis} view={view} atLabel={atLabel} />
  );
  /** Valeur de la montre à un point du téléphone, mise à l'unité du graphe. */
  const shownAt = (values: readonly (number | null)[], shown: (value: number) => number | null) => (index: number) => {
    const value = values[index];
    return value === null ? null : shown(value);
  };
  const alone = comparison.heart === 'montre';
  return {
    speed: {
      under: (key, yAxisId, shown) => watchSeries(key, yAxisId, shownAt(curves.speedMs, shown)),
      areas: (yAxisId) => areas(SPEED_CHART_GAPS, yAxisId),
      readout: readout('téléphone', speedMs, curves.speedMs, (a, b) => speedPairText(a, b, units)),
    },
    heart: comparison.heart === 'absent' ? null : {
      compare: {
        color: alone ? WATCH_CURVE_COLOR : PHONE_CURVE_COLOR, axisColor: PAIR_AXIS_COLOR,
        ...(alone ? {} : { under: watchSeries<HeartRow>('hr', 'hr', shownAt(curves.bpm, Math.round)) }),
      },
      areas: areas(HEART_CHART_GAPS, 'hr'),
      readout: readout(HEART_DEVICE_NAME[comparison.heartDevice], bpm, alone ? bpm : curves.bpm, (a, b) => heartPairText(a, b, alone)),
    },
  };
};
