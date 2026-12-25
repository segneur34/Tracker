import { toFixedNumber } from '../core/basics';
import type { XRange } from '../core/chartZoom';
import type { PumpCurve, PumpMetric } from '../core/pumpingCurves';
import { formatDecimal, formatMeters, formatShortDuration, formatSpeedValue, SPEED_UNIT_LABEL, toDisplaySpeed, type SpeedUnit } from '../core/units';
import { OVERLAY_COLORS } from './highlightColors';

/** Textes, sélection et lignes de graphe du classement des pumpings (`PumpingRanking.tsx`). Pur. */

/** Nom d'un classement, sur son bouton. */
export const PUMP_METRIC_LABEL: Record<PumpMetric, string> = {
  distance: 'Distance', duration: 'Durée', speed: 'Vitesse', speedGain: 'Vitesse gagnée', cadence: 'Cadence',
};

/** Unité d'un classement, à côté du nom du graphe. */
export const pumpMetricUnit = (metric: PumpMetric, speedUnit: SpeedUnit): string => {
  switch (metric) {
    case 'distance': return 'm';
    case 'duration': return 's';
    case 'speed':
    case 'speedGain': return SPEED_UNIT_LABEL[speedUnit];
    case 'cadence': return 'coups/min';
  }
};

/** Valeur d'un classement dans l'unité affichée, pour l'échelle des barres. */
export const pumpMetricShown = (value: number, metric: PumpMetric, speedUnit: SpeedUnit): number =>
  metric === 'speed' || metric === 'speedGain' ? toDisplaySpeed(value, speedUnit) : value;

/** Nombre seul, comme au-dessus d'une barre. */
export const pumpMetricNumber = (value: number, metric: PumpMetric, speedUnit: SpeedUnit): string => {
  const shown = pumpMetricShown(value, metric, speedUnit);
  if (metric === 'speed') return formatSpeedValue(shown, speedUnit);
  if (metric === 'speedGain') {
    const text = formatDecimal(Math.abs(shown), 1);
    return text === '0,0' ? text : `${shown > 0 ? '+' : '−'}${text}`;
  }
  return formatDecimal(shown, 0);
};

/** Valeur et son unité, pour un tableau ou un lecteur d'écran. */
export const pumpMetricText = (value: number, metric: PumpMetric, speedUnit: SpeedUnit): string => {
  switch (metric) {
    case 'distance': return formatMeters(value);
    case 'duration': return formatShortDuration(value);
    case 'speed':
    case 'speedGain': return `${pumpMetricNumber(value, metric, speedUnit)} ${SPEED_UNIT_LABEL[speedUnit]}`;
    case 'cadence': return `${Math.round(value)} /min`;
  }
};

/** Pumpings superposés, un par place (la place donne la couleur) ; `null` : place libre. */
export type OverlaySlots = readonly (number | null)[];

/** Nombre de pumpings qui se superposent (décision du 25/12 : au-delà, les couleurs se confondent). */
export const OVERLAY_MAX = OVERLAY_COLORS.length;

/** Ajoute ou retire un pumping : les autres gardent leur place, donc leur couleur ; toutes prises, rien ne change. */
export const toggleSlot = (slots: OverlaySlots, n: number): OverlaySlots => {
  if (slots.includes(n)) return slots.map((s) => (s === n ? null : s));
  const free = slots.indexOf(null);
  if (free >= 0) return slots.map((s, k) => (k === free ? n : s));
  return slots.length < OVERLAY_MAX ? [...slots, n] : slots;
};

/** Ligne des trois graphes : `t` en secondes depuis le début, puis `v<clé>`, `c<clé>` et `h<clé>` (vitesse affichée, cadence, FC). */
export type PumpChartRow = Record<string, number | null> & { t: number };

/** Une courbe à dessiner et sa clé. */
export interface KeyedPumpCurve {
  key: string;
  curve: PumpCurve;
}

/** Lignes communes des graphes, sur `length` pas ; la vitesse dans l'unité affichée. */
export const pumpChartRows = (curves: readonly KeyedPumpCurve[], length: number, beforeS: number, stepS: number, speedUnit: SpeedUnit): PumpChartRow[] =>
  Array.from({ length }, (_, k) => {
    const row: PumpChartRow = { t: toFixedNumber(k * stepS - beforeS, 2) };
    for (const { key, curve } of curves) {
      const speed = curve.speedMs[k] ?? null;
      row[`v${key}`] = speed === null ? null : toDisplaySpeed(speed, speedUnit);
      row[`c${key}`] = curve.perMin[k] ?? null;
      row[`h${key}`] = curve.bpm[k] ?? null;
    }
    return row;
  });

/** Échelle des valeurs des champs `keys` : au moins `minSpan` de haut, avec une marge ; `null` sans valeur. */
export const pumpChartRange = (rows: readonly PumpChartRow[], keys: readonly string[], minSpan: number): XRange | null => {
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    for (const key of keys) {
      const v = row[key] ?? null;
      if (v === null) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (min > max) return null;
  const pad = Math.max((max - min) * 0.08, (minSpan - (max - min)) / 2);
  return { min: min - pad, max: max + pad };
};
