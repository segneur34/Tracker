import type { PumpCurveParams, PumpingSeries } from './pumping';
import { bracketAtTime, bracketIndex, valueAtTime } from './search';
import type { TrackPoint } from './types';

/**
 * Séries de coups comparées dans l'onglet « pumping » (`components/PumpingRanking.tsx`) :
 * leur classement, et les courbes de vitesse, de cadence et de cœur de chacune,
 * à pas constant depuis son premier coup, pour se poser l'une sur l'autre.
 * En SI ; rien n'est rangé, tout se relit de la trace et des coups. Pur.
 */

/** Grandeurs qui classent les séries, dans l'ordre des boutons. */
export const PUMP_METRICS = ['distance', 'duration', 'speed', 'speedGain', 'cadence'] as const;
export type PumpMetric = (typeof PUMP_METRICS)[number];

/** Vitesse moyenne d'une série : sa distance sur sa durée, en m/s. */
export const pumpMeanSpeedMs = (s: Pick<PumpingSeries, 'distanceM' | 'durationS'>): number => (s.durationS > 0 ? s.distanceM / s.durationS : 0);

/** Valeur d'une série pour un classement, en SI (coups par minute pour la cadence). */
export const pumpMetricValue = (s: PumpingSeries, metric: PumpMetric): number => {
  switch (metric) {
    case 'distance': return s.distanceM;
    case 'duration': return s.durationS;
    case 'speed': return pumpMeanSpeedMs(s);
    case 'speedGain': return s.speedAfterMs - s.speedBeforeMs;
    case 'cadence': return s.strokesPerMin;
  }
};

/** Séries de la plus grande valeur à la plus petite ; à égalité, la première de la session. */
export const rankPumpSeries = (series: readonly PumpingSeries[], metric: PumpMetric): PumpingSeries[] =>
  [...series].sort((a, b) => pumpMetricValue(b, metric) - pumpMetricValue(a, metric) || a.n - b.n);

/** Courbes d'une série ; le rang `k` est à `k × stepS − beforeS` secondes de son début, le même instant pour toutes. */
export interface PumpCurve {
  /** Vitesse lissée de la trace, en m/s ; `null` hors de la trace ou dans un trou. */
  speedMs: (number | null)[];
  /** Coups par minute, pendant la série seulement. */
  perMin: (number | null)[];
  /** FC lissée ; `null` sans mesure. */
  bpm: (number | null)[];
}

/** Coups comptés à l'instant `ms`, au prorata entre deux coups (0 au premier, `strokes.length − 1` au dernier). */
const strokeCountAt = (strokesMs: readonly number[], ms: number): number => {
  const lo = bracketIndex(strokesMs.length, (i) => strokesMs[i] <= ms);
  return lo + (ms - strokesMs[lo]) / (strokesMs[lo + 1] - strokesMs[lo]);
};

/**
 * Cadence à l'instant `ms` : les coups d'une fenêtre centrée de `windowS`,
 * ramenée à ce que la série en couvre, sur sa durée. `null` sous deux coups.
 */
const cadenceAt = (strokesMs: readonly number[], ms: number, windowS: number): number | null => {
  if (strokesMs.length < 2) return null;
  const first = strokesMs[0];
  const last = strokesMs[strokesMs.length - 1];
  const half = Math.min(windowS * 1000, last - first) / 2;
  // Aux bouts, la fenêtre glisse à l'intérieur de la série plutôt que de se réduire à un seul intervalle.
  const center = Math.min(Math.max(ms, first + half), last - half);
  const from = Math.max(first, center - half);
  const to = Math.min(last, center + half);
  return to > from ? ((strokeCountAt(strokesMs, to) - strokeCountAt(strokesMs, from)) / (to - from)) * 60_000 : null;
};

/**
 * Courbes d'une série, de `beforeS` avant son début à `afterS` après sa fin.
 * `bpm` : FC lissée de chaque point de la trace (`null` : aucune). `gapS` :
 * plus loin que cela entre deux points, la trace a un trou, rien n'est relié.
 */
export const pumpCurve = (
  track: readonly TrackPoint[], bpm: readonly (number | null)[], s: Pick<PumpingSeries, 'startMs' | 'endMs' | 'strokesMs'>, p: PumpCurveParams, gapS: number
): PumpCurve => {
  const curve: PumpCurve = { speedMs: [], perMin: [], bpm: [] };
  const steps = Math.floor(((s.endMs - s.startMs) / 1000 + p.beforeS + p.afterS) / p.stepS);
  for (let k = 0; k <= steps; k++) {
    const ms = s.startMs + (k * p.stepS - p.beforeS) * 1000;
    const pumped = ms >= s.startMs && ms <= s.endMs;
    curve.perMin.push(pumped ? cadenceAt(s.strokesMs, ms, p.cadenceWindowS) : null);
    const speed = valueAtTime(track, (i) => track[i].smoothedSpeedMs, ms, 'null');
    const lo = track.length > 0 ? bracketAtTime(track, ms) : 0;
    const hi = Math.min(lo + 1, track.length - 1);
    if (speed === null || track[hi].timeMs - track[lo].timeMs > gapS * 1000) {
      curve.speedMs.push(null);
      curve.bpm.push(null);
      continue;
    }
    curve.speedMs.push(speed);
    const known = (bpm[lo] ?? null) !== null && (bpm[hi] ?? null) !== null;
    curve.bpm.push(known ? valueAtTime(track, (i) => bpm[i] ?? 0, ms, 'null') : null);
  }
  return curve;
};

/** Part des séries qu'il faut connaître à un instant pour que leur moyenne s'y dise. */
const MEAN_MIN_SHARE = 0.5;

/** Moyenne de plusieurs courbes, rang par rang, là où au moins la moitié d'entre elles ont une valeur. */
export const meanPumpCurve = (curves: readonly PumpCurve[]): PumpCurve => {
  const length = curves.reduce((m, c) => Math.max(m, c.speedMs.length), 0);
  const meanOfKey = (key: keyof PumpCurve): (number | null)[] => {
    // La FC peut manquer à toute une série : la moitié se compte sur celles qui en ont.
    const some = curves.filter((c) => c[key].some((v) => v !== null));
    return Array.from({ length }, (_, k) => {
      let sum = 0;
      let count = 0;
      for (const c of some) {
        const v = c[key][k] ?? null;
        if (v === null) continue;
        sum += v;
        count++;
      }
      return count > 0 && count >= some.length * MEAN_MIN_SHARE ? sum / count : null;
    });
  };
  return { speedMs: meanOfKey('speedMs'), perMin: meanOfKey('perMin'), bpm: meanOfKey('bpm') };
};

/** Cœur d'une série : le plus haut de son début à la fin de sa courbe, et sa hausse depuis le début ; `null` sans FC. */
export const pumpHeartRate = (curve: PumpCurve, p: Pick<PumpCurveParams, 'beforeS' | 'stepS'>): { maxBpm: number; riseBpm: number | null } | null => {
  const from = Math.round(p.beforeS / p.stepS);
  const after = curve.bpm.slice(from).filter((v): v is number => v !== null);
  if (after.length === 0) return null;
  const maxBpm = Math.max(...after);
  const start = curve.bpm[from] ?? null;
  return { maxBpm, riseBpm: start === null ? null : maxBpm - start };
};
