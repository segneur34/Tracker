import type { FlightSpan, PumpingSeries } from '../core/pumping';
import { formatShortDuration, formatTimeOfDay } from '../core/units';
import type { FlightGap } from '../sailing/flightGaps';
import { HIGHLIGHT_PODIUM_COLORS, HIGHLIGHT_SHOWN_COLOR, OVERLAY_COLORS } from './highlightColors';
import type { OverlaySlots } from './pumpingRankingView';
import type { TrackSpanShown } from './TrackSpanLayer';

/**
 * Surbrillance des onglets « vols » et « pumping » (voile et surf sur foil),
 * une seule à la fois (`useMapHighlight`) : une série de coups, celles qu'on superpose
 * ou le podium des séries, un vol ou le podium des vols, le podium des trous entre les vols
 * (voile).
 */
export type PumpingHighlightKey = `serie:${number}` | `series:${string}` | 'serie:podium' | `vol:${number}` | 'vol:podium' | 'trou:podium';

export const SERIES_PODIUM_KEY: PumpingHighlightKey = 'serie:podium';
export const FLIGHT_PODIUM_KEY: PumpingHighlightKey = 'vol:podium';
export const GAP_PODIUM_KEY: PumpingHighlightKey = 'trou:podium';
export const seriesKey = (n: number): PumpingHighlightKey => `serie:${n}`;
const GROUP_PREFIX = 'series:';
/** Pumpings superposés, chacun à sa place (`OVERLAY_COLORS`) ; une place libre reste vide. */
export const seriesGroupKey = (slots: OverlaySlots): PumpingHighlightKey => `series:${slots.map((n) => n ?? '').join(',')}`;
/** Vrai si la clé montre des pumpings superposés. */
export const isSeriesGroup = (key: string | null): boolean => key?.startsWith(GROUP_PREFIX) ?? false;
/** Vrai si la clé montre un pumping seul (pas le podium). */
export const isSingleSeries = (key: string | null): boolean => key !== null && key.startsWith('serie:') && key !== SERIES_PODIUM_KEY;
export const flightKey = (n: number): PumpingHighlightKey => `vol:${n}`;

/** Bulle d'une série sur la carte : numéro, heure, durée, coups, cadence. */
export const seriesSpanLabel = (s: PumpingSeries): string =>
  `Pumping ${s.n} · ${formatTimeOfDay(s.startMs)} · ${formatShortDuration(s.durationS)} · ${s.strokes} coups · ${Math.round(s.strokesPerMin)} /min`;

/** Bulle d'un vol sur la carte : numéro, heure, durée, distance. */
export const flightSpanLabel = (f: FlightSpan): string =>
  `Vol ${f.n} · ${formatTimeOfDay(f.startMs)} · ${formatShortDuration(f.durationS)} · ${Math.round(f.distanceM)} m`;

/** Bulle d'un trou entre deux vols sur la carte : les vols qui l'entourent, heure, durée. */
export const gapSpanLabel = (g: FlightGap): string =>
  `Entre les vols ${g.n} et ${g.n + 1} · ${formatTimeOfDay(g.startMs)} · ${formatShortDuration(g.durationS)}`;

/**
 * Passages montrés sur la carte pour la clé `key` de l'onglet (`null` : aucun) :
 * le podium aux couleurs des tops, un passage seul en violet. `gapPodium` : les
 * plus longs trous entre les vols, en voile seulement.
 */
export const pumpingHighlightSpans = <F extends FlightSpan>(
  key: string | null,
  flights: readonly F[],
  flightPodium: readonly F[],
  series: readonly PumpingSeries[],
  seriesPodium: readonly PumpingSeries[],
  flightLabel: (f: F) => string = flightSpanLabel,
  gapPodium: readonly FlightGap[] = [],
): TrackSpanShown[] => {
  const ofSeries = (s: PumpingSeries, color: string): TrackSpanShown => ({ key: `serie-${s.n}`, start: s.start, end: s.end, color, label: seriesSpanLabel(s) });
  const ofFlight = (f: F, color: string): TrackSpanShown => ({ key: `vol-${f.n}`, start: f.start, end: f.end, color, label: flightLabel(f) });
  if (key === SERIES_PODIUM_KEY) return seriesPodium.map((s, k) => ofSeries(s, HIGHLIGHT_PODIUM_COLORS[k]));
  if (key === FLIGHT_PODIUM_KEY) return flightPodium.map((f, k) => ofFlight(f, HIGHLIGHT_PODIUM_COLORS[k]));
  if (key === GAP_PODIUM_KEY) {
    return gapPodium.map((g, k) => ({ key: `trou-${g.n}`, start: g.start, end: g.end, color: HIGHLIGHT_PODIUM_COLORS[k], label: gapSpanLabel(g) }));
  }
  if (key !== null && isSeriesGroup(key)) {
    return key.slice(GROUP_PREFIX.length).split(',').flatMap((n, k) => {
      const s = n === '' ? undefined : series.find((x) => x.n === Number(n));
      return s ? [ofSeries(s, OVERLAY_COLORS[k])] : [];
    });
  }
  const s = series.find((x) => seriesKey(x.n) === key);
  if (s) return [ofSeries(s, HIGHLIGHT_SHOWN_COLOR)];
  const f = flights.find((x) => flightKey(x.n) === key);
  return f ? [ofFlight(f, HIGHLIGHT_SHOWN_COLOR)] : [];
};
