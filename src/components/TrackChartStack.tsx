import { Fragment, type ReactNode } from 'react';
import type { XRange } from '../core/chartZoom';
import type { GradientStop } from '../core/speedGradient';
import type { ChartZoom, ChartZoomSource } from '../hooks/useChartZoom';
import type { ChartXSpec } from './chartAxes';
import ChartFold from './ChartFold';
import { HoverReadout, type ReadoutValue } from './ChartReadout';
import {
  CHART_HEIGHT_PX, OVERLAY_CHART_HEIGHT_PX, chartBox, foldTitle, overlayAxes, overlaySeriesOrder, shownCharts, stackReadout,
  type ChartMode, type OverlayAxisSpec,
} from './chartStack';
import TrackChart, { type TrackSeries, type TrackYAxis } from './TrackChart';
import SegmentedControl from './ui/SegmentedControl';
import ZoomView from './ZoomView';
import './TrackChartStack.css';

/** Une plage de la pile (`ZoomView`) : son zoom, ses lignes, le dégradé de pente d'une aire d'altitude. */
export interface StackView<R> {
  z: ChartZoom;
  rows: R[];
  stops: GradientStop[];
}

/** Un graphe de la pile : son nom (son repli), sa couleur, sa valeur lue, et comment il se dessine seul ou superposé. */
export interface StackChart<R, K extends string> {
  key: K;
  label: string;
  color: string;
  /** Fin de l'infobulle du repli, « de FC » ; sinon « de » et le nom en minuscules (`foldTitle`). */
  foldOf?: string;
  /** Valeur au point de trace `index`, pour la lecture au survol. */
  value: (index: number) => ReadoutValue;
  /**
   * Graphe seul (Séparés) : un axe et sa courbe, dans un `TrackChart` de la
   * pile (repères, « Tout voir », « Afficher » ou « +carte » compris), ou un
   * graphe dessiné par l'appelant (FC et ses zones). `gradientId` nomme le
   * dégradé d'une aire, unique dans la page.
   */
  separate:
    | {
      axis: TrackYAxis;
      series: (v: StackView<R>, gradientId: string) => TrackSeries<R>;
      /** Courbe de plus, dessous, sur le même axe (la montre). */
      under?: TrackSeries<R>;
    }
    | { render: (v: StackView<R>, showReset: boolean) => ReactNode };
  /** Dans le graphe superposé : son axe (`overlayAxes`) et sa courbe. */
  overlay: OverlayAxisSpec & { series: (v: StackView<R>, gradientId: string) => TrackSeries<R> };
  /** Séparés : lecture à la place de celle de la pile (deux courbes, `WatchReadout`) ; `label` si rien ne nomme le graphe. */
  readout?: (view: XRange | null, label: string | undefined) => ReactNode;
  /** Posé sous le graphe tant qu'il est montré, dans les deux dispositions (légende de la pente). */
  below?: ReactNode;
}

/**
 * Pile de graphes sur un même axe, reliés à la carte, Séparés ou Superposés,
 * replis compris : nom repliable et lecture au survol au-dessus de chaque
 * graphe, « Tout voir » sur le premier montré, axes discrets cachés à plus
 * d'une courbe. Elle suit le zoom elle-même (`ZoomView`) : zoomer ne
 * redessine qu'elle, pas la page (lot 127). Un seul graphe : ni repli ni nom
 * cliquable. Partagée par l'onglet « graphiques » des analyses à pied et à
 * vélo et celui de la planification (altitude et vitesse prévue), et leur vue
 * sous la carte en plein écran (`idSuffix` y distingue les dégradés).
 */
export default function TrackChartStack<R extends { index: number }, K extends string>({
  charts, folds, mode, zoom, rowsAt, stopsAt, x, axis, atLabel, syncId, onShowOnMap, marks, gradientId, idSuffix = '',
}: {
  /** Graphes que la trace peut montrer, dans l'ordre de la pile. */
  charts: readonly StackChart<R, K>[];
  /** Graphes dépliés (`useOpenSections`). */
  folds: { open: Readonly<Record<K, boolean>>; toggle: (key: K) => void };
  mode: ChartMode;
  zoom: ChartZoomSource;
  /** Lignes d'une plage, chacune avec l'`index` de son point de trace. */
  rowsAt: (view: XRange | null) => R[];
  /** Arrêts du dégradé de pente d'une plage ; aucun s'il manque. */
  stopsAt?: (view: XRange | null) => GradientStop[];
  x: ChartXSpec;
  /** Abscisse de chaque point de trace, dans l'unité de l'axe : la lecture s'arrête hors de la plage zoomée. */
  axis: readonly number[];
  /** Abscisse dite dans la lecture, au point de trace `index`. */
  atLabel: (index: number) => string;
  syncId?: string;
  onShowOnMap?: () => void;
  /** Traits des repères, posés dans un graphe sur l'axe vertical nommé. */
  marks?: (yAxisId: string | undefined) => ReactNode;
  /** Base des identifiants des dégradés, unique dans la page. */
  gradientId: string;
  idSuffix?: string;
}) {
  const foldable = charts.length > 1;
  const isOpen = (key: K) => !foldable || folds.open[key];
  const shown = shownCharts(charts, folds.open);
  const readout = (view: XRange | null, keyed: readonly StackChart<R, K>[]) =>
    stackReadout(axis, view, atLabel, (i) => keyed.map((c) => c.value(i)));

  /** Bouton de repli d'un graphe ; rien s'il est seul. */
  const fold = (c: StackChart<R, K>) => foldable && (
    <ChartFold key={`pli-${c.key}`} label={c.label} color={c.color} open={folds.open[c.key]} onToggle={() => folds.toggle(c.key)}
      title={foldTitle(folds.open[c.key], c.label, c.foldOf)} />
  );

  /** Un graphe de la pile, Séparés ; « Tout voir » sur le premier montré, « Afficher » ou « +carte » sur chacun. */
  const separateChart = (c: StackChart<R, K>, v: StackView<R>, showReset: boolean): ReactNode => {
    if ('render' in c.separate) return c.separate.render(v, showReset);
    const { axis: yAxis, series, under } = c.separate;
    return (
      <TrackChart rows={v.rows} zoom={v.z} x={x} yAxes={[yAxis]} series={[...(under ? [under] : []), series(v, `${gradientId}-separe${idSuffix}`)]}
        syncId={syncId} showReset={showReset} onShowOnMap={onShowOnMap} style={chartBox(CHART_HEIGHT_PX)}>
        {marks?.(yAxis.id)}
      </TrackChart>
    );
  };

  return (
    <ZoomView zoom={zoom}>
      {(z) => {
        const v: StackView<R> = { z, rows: rowsAt(z.view), stops: stopsAt?.(z.view) ?? [] };
        return mode === 'overlay' ? (
          <>
            {/* Les mêmes replis : une série repliée n'est pas tracée. */}
            <div className="an-chip-row">
              {charts.map((c) => fold(c))}
            </div>
            <HoverReadout line read={readout(z.view, shown)} />
            {shown.length > 0 && (
              <TrackChart rows={v.rows} zoom={z} x={x} yAxes={overlayAxes(shown.map((c) => c.overlay))}
                series={overlaySeriesOrder(shown.map((c) => c.overlay.series(v, `${gradientId}-superpose${idSuffix}`)))}
                syncId={syncId} onShowOnMap={onShowOnMap} style={chartBox(OVERLAY_CHART_HEIGHT_PX)}>
                {/* Repères sur l'axe de la première courbe montrée. */}
                {marks?.(shown[0].overlay.axis.id)}
              </TrackChart>
            )}
            {shown.map((c) => c.below !== undefined && <Fragment key={c.key}>{c.below}</Fragment>)}
          </>
        ) : charts.map((c, k) => (
          <Fragment key={c.key}>
            {/* Nom du graphe (son repli) et sa lecture à droite. */}
            <div className="chart-head" style={{ marginTop: k > 0 ? '8px' : 0 }}>
              {fold(c)}
              {isOpen(c.key) && (c.readout ? c.readout(z.view, foldable ? undefined : c.label)
                : <HoverReadout read={readout(z.view, [c])} label={foldable ? undefined : c.label} color={c.color} />)}
            </div>
            {isOpen(c.key) && (
              <>
                {separateChart(c, v, shown[0]?.key === c.key)}
                {c.below}
              </>
            )}
          </Fragment>
        ));
      }}
    </ZoomView>
  );
}

const MODE_ITEMS: { key: ChartMode; label: string }[] = [{ key: 'separate', label: 'Séparés' }, { key: 'overlay', label: 'Superposés' }];

/** Choix de la disposition d'une pile de graphes, Séparés ou Superposés, posé dans la tête de son panneau. */
export function ChartModeSwitch({ value, onChange, accent }: { value: ChartMode; onChange: (mode: ChartMode) => void; accent?: string }) {
  return <SegmentedControl<ChartMode> label="Disposition des graphes" accent={accent} value={value} onChange={onChange} items={MODE_ITEMS} />;
}
