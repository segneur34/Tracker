/** Mesures et barres d'un graphe à colonnes (`ColumnGraph.tsx`). Pur. */

/** Place des graduations à gauche du tracé, en pixels, la même dans `.an-ivl-graph__cols` (`IntervalAnalysis.css`). */
export const GUTTER_PX = 42;
const BAR_MAX_PX = 24;
const BAR_RADIUS_PX = 4;

/** Largeur d'une barre pour un pas de colonne. */
export const barWidth = (pitch: number): number => Math.max(2, Math.min(BAR_MAX_PX, pitch - Math.min(6, pitch / 3)));

/** Barre de `y0` à `y`, arrondie au bout libre. */
export const barPath = (x: number, width: number, y0: number, y: number): string => {
  const up = y <= y0;
  const h = Math.max(2, Math.abs(y - y0));
  const r = Math.min(BAR_RADIUS_PX, h, width / 2);
  const end = up ? y0 - h : y0 + h;
  const back = up ? end + r : end - r;
  const x1 = x + width;
  return `M${x},${y0}V${back}Q${x},${end} ${x + r},${end}H${x1 - r}Q${x1},${end} ${x1},${back}V${y0}Z`;
};
