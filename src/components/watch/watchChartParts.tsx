import { ReferenceArea } from 'recharts';
import type { WatchGap, WatchGapKind } from '../../core/watchCompare';
import { gapAxisRange } from '../../core/watchView';
import type { TrackSeries } from '../TrackChart';

/**
 * Pièces des graphes d'une analyse, « Montre » allumé : la courbe de la montre à côté de celle du téléphone, et les
 * écarts en violet. Couleurs des deux appareils, par thème (`tokens.css`).
 */

export const PHONE_CURVE_COLOR = 'var(--compare-phone)';
export const WATCH_CURVE_COLOR = 'var(--compare-watch)';
/** Axe d'un graphe à deux courbes : ni à la couleur de l'une, ni de l'autre. */
export const PAIR_AXIS_COLOR = 'var(--chart-tick)';

/**
 * Courbe de la montre, à dessiner sous celle du téléphone, de clé `key`, sur le même axe. Ses valeurs ne sont pas dans
 * les lignes du graphe : `valueAt` les lit au point de trace de chaque ligne. Plus large, comme sur la carte : elle
 * dépasse de l'autre là où les deux se confondent.
 */
export const watchSeries = <R extends { index: number }>(
  key: keyof R & string, yAxisId: string | undefined, valueAt: (index: number) => number | null,
): TrackSeries<R> => ({
  kind: 'line', key, id: `${key}-montre`, name: 'Montre', ...(yAxisId !== undefined ? { yAxisId } : {}), color: WATCH_CURVE_COLOR, width: 4, activeDotR: 5, under: true,
  read: (row) => valueAt(row.index),
});

/** Sortes d'écarts montrées par un graphe de vitesse (une trace qui saute s'y voit) et par celui du cœur. */
export const SPEED_CHART_GAPS: readonly WatchGapKind[] = ['trace', 'vitesse'];
export const HEART_CHART_GAPS: readonly WatchGapKind[] = ['coeur'];

/**
 * Écarts en bandes violettes sur un graphe, à poser parmi ses enfants (`{watchGapAreas(...)}`) : Recharts ne voit pas une
 * `ReferenceArea` rangée dans un composant à elle. Celui qui est choisi est plus appuyé. `axis` : l'abscisse de chaque
 * point du téléphone ; `yAxisId` : un axe du graphe, s'il les nomme.
 */
export const watchGapAreas = (gaps: readonly WatchGap[], kinds: readonly WatchGapKind[], chosen: WatchGap | null, axis: ArrayLike<number>, yAxisId?: string) =>
  gaps.filter((gap) => kinds.includes(gap.kind)).map((gap) => {
    const { min, max } = gapAxisRange(axis, gap);
    return (
      <ReferenceArea key={`ecart-${gap.kind}-${gap.startMs}`} x1={min} x2={max} {...(yAxisId ? { yAxisId } : {})} ifOverflow="hidden"
        stroke="none" fill="var(--chart-shown)" fillOpacity={gap === chosen ? 0.32 : 0.16} />
    );
  });
