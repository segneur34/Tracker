import { PHONE_TRACE_COLOR, WATCH_TRACE_COLOR } from '../highlightColors';
import './watch.css';

const key = (label: string, color: string) => (
  <span className="watch-legend__key">
    <svg width="16" height="3" aria-hidden="true"><rect width="16" height="3" rx="1.5" fill={color} /></svg>
    {label}
  </span>
);

/** Légende des deux traces, « Montre » allumé, à la place de celle de la vitesse (contrôle de la carte, à gauche de la mention OSM). */
export default function WatchLegend() {
  return (
    <div className="watch-legend">
      {key('téléphone', PHONE_TRACE_COLOR)}
      {key('montre', WATCH_TRACE_COLOR)}
    </div>
  );
}
