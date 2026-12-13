import type { CSSProperties } from 'react';
import type { XRange } from '../core/chartZoom';
import type { Readout, ReadoutValue } from './ChartReadout';
import { inChartView } from './chartHover';
import type { TrackSeries, TrackYAxis } from './TrackChart';

/** Disposition d'une pile de graphes (`TrackChartStack`) : un graphe par courbe, ou toutes dans un seul. */
export type ChartMode = 'separate' | 'overlay';

/**
 * Hauteur de base d'un graphe de la pile (et de celui des zones de pente) :
 * le panneau suit le nombre de graphes dépliés. Une hauteur tirée à la
 * poignée se partage entre eux.
 */
export const CHART_HEIGHT_PX = 170;
/** Hauteur de base du graphe superposé. */
export const OVERLAY_CHART_HEIGHT_PX = 320;

/** Place d'un graphe de la pile : une hauteur de base, et sa part de la hauteur tirée à la poignée. */
export const chartBox = (heightPx: number): CSSProperties => ({ width: '100%', flex: `1 0 ${heightPx}px`, height: `${heightPx}px`, marginTop: '4px' });

/** Graphes montrés : tous s'il n'y en a qu'un (pas de repli), sinon ceux qui sont dépliés. */
export const shownCharts = <C extends { key: K }, K extends string>(charts: readonly C[], open: Readonly<Record<K, boolean>>): C[] =>
  charts.length > 1 ? charts.filter((c) => open[c.key]) : [...charts];

/** Axe d'une courbe dans le graphe superposé. */
export interface OverlayAxisSpec {
  axis: TrackYAxis;
  /**
   * Axe caché tant que la courbe n'est pas seule (FC, cadence : leur valeur
   * se lit au-dessus du graphe) ; sinon, axe montré, le premier à sa place,
   * les suivants à droite.
   */
  quiet?: boolean;
}

/**
 * Axes du graphe superposé, dans l'ordre des courbes montrées : le premier
 * axe montré garde son côté (gauche), les autres passent à droite ; un axe
 * discret (`quiet`) se cache dès qu'il y a plus d'une courbe.
 */
export const overlayAxes = (shown: readonly OverlayAxisSpec[]): TrackYAxis[] => {
  let sides = 0;
  return shown.map(({ axis, quiet }) => {
    if (quiet) return { ...axis, hide: shown.length > 1 };
    return sides++ === 0 ? axis : { ...axis, orientation: 'right' };
  });
};

/** Séries du graphe superposé : les aires d'abord, dessous, puis les courbes, chacune dans son ordre. */
export const overlaySeriesOrder = <R>(series: readonly TrackSeries<R>[]): TrackSeries<R>[] => [
  ...series.filter((s) => s.kind === 'area'),
  ...series.filter((s) => s.kind !== 'area'),
];

/**
 * Infobulle du repli d'un graphe : « Replier le graphe de vitesse »,
 * « Montrer le graphe de FC ». `of` remplace « de » suivi du nom en minuscules.
 */
export const foldTitle = (open: boolean, label: string, of?: string): string =>
  `${open ? 'Replier' : 'Montrer'} le graphe ${of ?? `de ${label.toLowerCase()}`}`;

/**
 * Lecture au point de trace survolé (`HoverReadout`) : les valeurs de
 * `valuesAt` et l'abscisse dite par `atLabel`, si le point a une abscisse
 * (`axis`) dans la plage zoomée `view` ; sinon rien.
 */
export const stackReadout = (
  axis: readonly number[],
  view: XRange | null,
  atLabel: (index: number) => string,
  valuesAt: (index: number) => ReadoutValue[]
) => (index: number): Readout | null =>
  axis[index] !== undefined && inChartView(view, axis[index])
    ? { values: valuesAt(index), at: atLabel(index) }
    : null;
