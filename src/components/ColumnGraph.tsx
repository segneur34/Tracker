import { useRef, type ReactNode } from 'react';
import { useElementSize } from '../hooks/useElementSize';
import { GUTTER_PX } from './columnGraphShape';
import './IntervalAnalysis.css';

/**
 * Graphe à une colonne qui se touche par élément (répétitions du fractionné,
 * séries de pumping) : le cadre mesuré, les colonnes et les traits horizontaux ;
 * la forme des barres est dans `columnGraphShape.ts`. Ce qu'il dessine reste à l'appelant.
 */

/** Une colonne : sa clé, si elle est choisie, et ce qu'en dit un lecteur d'écran. */
export interface GraphColumn {
  key: number;
  pressed: boolean;
  label: string;
}

/** Géométrie du dessin : largeur du cadre, pas des colonnes, centre d'une colonne. */
export interface ColumnGeometry {
  width: number;
  pitch: number;
  x: (index: number) => number;
}

/** Cadre d'un graphe à une colonne par élément : le dessin, mesuré, et les colonnes à toucher derrière lui. */
export default function ColumnGraph({ columns, height, onPick, label, children }: {
  columns: readonly GraphColumn[];
  height: number;
  onPick: (key: number) => void;
  label: string;
  children: (geometry: ColumnGeometry) => ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementSize(frame)?.width ?? 0;
  const pitch = (width - GUTTER_PX) / Math.max(1, columns.length);
  return (
    <div ref={frame} className="an-ivl-graph" role="group" aria-label={label}>
      <div className="an-ivl-graph__cols">
        {columns.map((c) => <button key={c.key} type="button" aria-pressed={c.pressed} aria-label={c.label} onClick={() => onPick(c.key)} />)}
      </div>
      <svg height={height} width="100%" aria-hidden="true">
        {width > GUTTER_PX && children({ width, pitch, x: (i) => GUTTER_PX + pitch * (i + 0.5) })}
      </svg>
    </div>
  );
}

/** Trait horizontal et sa valeur, à gauche. */
export function GridLine({ y, width, text }: { y: number; width: number; text: string }) {
  return (
    <>
      <line x1={GUTTER_PX} x2={width} y1={y} y2={y} stroke="var(--chart-grid)" />
      <text x={GUTTER_PX - 6} y={y + 4} textAnchor="end">{text}</text>
    </>
  );
}
