import { useMemo } from 'react';
import { visibleIndexRange, type XRange } from '../../core/chartZoom';
import type { TrackPoint } from '../../core/types';
import { commonMeans } from '../../core/watchView';
import { useHoveredIndex } from '../../hooks/useChartHover';
import { inChartView } from '../chartHover';
import type { PairText } from './watchTexts';
import './watch.css';

const value = (device: 'phone' | 'watch', name: string, text: string) => (
  <span className={`watch-readout__value watch-readout__value--${device}`}>{name} <strong>{text}</strong></span>
);

/**
 * Lecture d'un graphe à deux courbes, à la place de `HoverReadout` tant que « Montre » est allumé : téléphone (ou
 * ceinture), montre et leur écart, au point survolé ; sans survol, en moyenne sur la plage affichée, là où les deux
 * enregistraient. Seule à se redessiner quand la souris glisse.
 */
export default function WatchReadout({ label, phoneName, phone, watch, text, track, maxGapS, axis, view, atLabel }: {
  /** Nom du graphe quand rien ne le porte à sa gauche (graphe seul). */
  label?: string;
  /** Nom de la courbe du téléphone : « téléphone », « ceinture ». */
  phoneName: string;
  /** Valeurs par point du téléphone, sans arrondi. */
  phone: readonly (number | null)[];
  watch: readonly (number | null)[];
  /** Met les deux valeurs en forme (`speedPairText`, `heartPairText`). */
  text: (phone: number | null, watch: number | null) => PairText;
  track: readonly TrackPoint[];
  maxGapS: number;
  /** Abscisse de chaque point, plage zoomée, et abscisse dite dans la lecture. */
  axis: readonly number[];
  view: XRange | null;
  atLabel: (index: number) => string;
}) {
  const hovered = useHoveredIndex();
  const means = useMemo(() => {
    const [first, last] = visibleIndexRange(axis, view);
    return commonMeans(track, [phone, watch], first, last, maxGapS);
  }, [axis, view, track, phone, watch, maxGapS]);
  const index = hovered !== null && axis[hovered] !== undefined && inChartView(view, axis[hovered]) ? hovered : null;
  const shown = index !== null ? text(phone[index], watch[index]) : text(means?.[0] ?? null, means?.[1] ?? null);
  return (
    <span className="chart-readout watch-readout" data-chart-readout="">
      {label && <span className="chart-readout__label">{label}</span>}
      <span className="chart-readout__at">{index !== null ? atLabel(index) : 'en moyenne'}</span>
      {shown.phone !== null && value('phone', phoneName, shown.phone)}
      {value('watch', 'montre', shown.watch)}
      {shown.gap !== null && <span className="chart-readout__at">écart {shown.gap}</span>}
      <span className="chart-readout__at">{shown.unit}</span>
    </span>
  );
}
