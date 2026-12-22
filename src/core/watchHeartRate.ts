import { isFiniteNumber, isObject } from './basics';
import { validBpm } from './heartRate';
import { rawPointTimeMs } from './kinematics';
import { firstIndexAtOrAfterTime } from './search';
import type { RawTrackPoint } from './types';

/**
 * FC de la montre posée sur la trace du téléphone (lot 296, étape 2) : quand la ceinture n'a presque rien donné, les
 * mesures du poignet, rangées dans la fiche de la session, remplacent en entier la FC de son GPX, qui n'est jamais
 * réécrit. Tout se mesure en temps (règle 2) : la trace du téléphone et celle de la montre ont chacune leur cadence.
 * Pur. Les deux horloges sont d'accord à la seconde (mesuré sur 10 paires) : aucun calage.
 */

/** Une mesure de FC datée. */
export interface HeartSample {
  timeMs: number;
  hr: number;
}

/** D'où vient la FC de la session, quand ce n'est pas de son GPX : la montre, et le début et la fin de sa trace. */
export interface SessionHrSource {
  kind: 'montre';
  startMs: number;
  endMs: number;
}

/**
 * Mesures de la montre pendant la session, à la seconde et au battement près, par écarts : `t` en suites de pas égaux
 * (`[nombre, secondes, nombre, secondes…]`, depuis `startMs`), `bpm` la première FC puis chaque écart à la précédente.
 */
export interface WatchHeartRate {
  startMs: number;
  t: number[];
  bpm: number[];
}

/** Mesures à poser sur une trace, et l'écart au-delà duquel on ne relie pas deux d'entre elles (`HeartRateProfile.gapS`). */
export interface WatchHeart {
  hr: WatchHeartRate;
  gapS: number;
}

/** Mesures rangées pour la fiche, dans l'ordre, une par seconde au plus, les FC invraisemblables écartées ; `null` sans aucune. */
export const encodeWatchHeartRate = (samples: readonly HeartSample[]): WatchHeartRate | null => {
  const kept = samples.filter((s) => Number.isFinite(s.timeMs) && validBpm(s.hr)).sort((a, b) => a.timeMs - b.timeMs);
  if (kept.length === 0) return null;
  const startMs = kept[0].timeMs;
  const t: number[] = [];
  const bpm = [Math.round(kept[0].hr)];
  let atS = 0;
  let last = bpm[0];
  for (const { timeMs, hr } of kept.slice(1)) {
    const step = Math.round((timeMs - startMs) / 1000) - atS;
    if (step <= 0) continue;
    if (t.length > 0 && t[t.length - 1] === step) t[t.length - 2] += 1;
    else t.push(1, step);
    atS += step;
    const value = Math.round(hr);
    bpm.push(value - last);
    last = value;
  }
  return { startMs, t, bpm };
};

/** Mesures relues de la fiche. */
export const decodeWatchHeartRate = ({ startMs, t, bpm }: WatchHeartRate): HeartSample[] => {
  const out: HeartSample[] = [{ timeMs: startMs, hr: bpm[0] }];
  let timeMs = startMs;
  let hr = bpm[0];
  let next = 1;
  for (let k = 0; k < t.length; k += 2) {
    for (let n = 0; n < t[k]; n++) {
      timeMs += t[k + 1] * 1000;
      hr += bpm[next];
      next += 1;
      out.push({ timeMs, hr });
    }
  }
  return out;
};

/** Mesures d'une fiche, `null` si elles sont mal formées ; les champs d'une version plus récente sont gardés. */
export const readWatchHeartRate = (raw: unknown): WatchHeartRate | null => {
  if (!isObject(raw) || !isFiniteNumber(raw.startMs)) return null;
  const { t, bpm } = raw;
  if (!Array.isArray(t) || !Array.isArray(bpm) || t.length % 2 !== 0 || !t.every((v) => Number.isInteger(v) && v > 0) || !bpm.every(Number.isInteger)) return null;
  let count = 1;
  for (let k = 0; k < t.length; k += 2) count += t[k] as number;
  if (bpm.length !== count) return null;
  let hr = 0;
  for (const step of bpm as number[]) {
    hr += step;
    if (!validBpm(hr)) return null;
  }
  return { ...raw, startMs: raw.startMs, t: t as number[], bpm: bpm as number[] };
};

/** Origine de la FC d'une fiche ; `null` si elle est mal formée ou d'une autre sorte, inconnue de cette version. */
export const readHrSource = (raw: unknown): SessionHrSource | null =>
  isObject(raw) && raw.kind === 'montre' && isFiniteNumber(raw.startMs) && isFiniteNumber(raw.endMs)
    ? { ...raw, kind: 'montre', startMs: raw.startMs, endMs: raw.endMs }
    : null;

/**
 * Les mêmes points, leur FC remplacée par celle de la montre : entre deux mesures écartées de `gapS` au plus, la valeur
 * à cet instant, arrondie au battement ; ailleurs (trou de la montre, avant sa première mesure, après la dernière),
 * aucune. La FC de la ceinture n'est jamais gardée : les deux ne se mêlent pas. Rien d'autre ne change d'un point.
 */
export const withWatchHeartRate = (points: readonly RawTrackPoint[], { hr, gapS }: WatchHeart): RawTrackPoint[] => {
  const samples = decodeWatchHeartRate(hr);
  const bpmAt = (timeMs: number): number | undefined => {
    if (!Number.isFinite(timeMs)) return undefined;
    const i = firstIndexAtOrAfterTime(samples, timeMs);
    if (i < samples.length && samples[i].timeMs === timeMs) return samples[i].hr;
    if (i === 0 || i >= samples.length) return undefined;
    const [a, b] = [samples[i - 1], samples[i]];
    const spanMs = b.timeMs - a.timeMs;
    return spanMs > gapS * 1000 ? undefined : Math.round(a.hr + ((timeMs - a.timeMs) / spanMs) * (b.hr - a.hr));
  };
  return points.map((point) => {
    const bpm = bpmAt(rawPointTimeMs(point));
    if (bpm !== undefined) return { ...point, hr: bpm };
    if (point.hr === undefined) return point;
    return { ...point, hr: undefined };
  });
};

/** La même trace sans FC : ce que lisent les calculs où la FC du poignet n'entre pas (FC max d'un test, VO2max). */
export const withoutHeartRate = <T extends { hr?: number }>(track: readonly T[]): T[] => track.map((p) => (p.hr === undefined ? p : { ...p, hr: undefined }));

/**
 * Part du temps de marche où la FC est là, de 0 à 1 : entre deux points à FC écartés de `gapS` au plus, comme
 * `heartRateStats` compte. Les pauses et les trous de la trace (pas de plus de `gapS`, aucun point où poser une FC) ne
 * comptent pas. Une trace trop clairsemée pour qu'un pas tienne sous `gapS` (règle 10) : la part de ses points à FC.
 */
export const heartRateCoverage = (points: readonly RawTrackPoint[], gapS: number): number => {
  const gapMs = gapS * 1000;
  let activeMs = 0;
  let coveredMs = 0;
  let withHr = 0;
  let previousMs: number | null = null;
  /** Dernier point à FC, et temps de marche écoulé à cet instant. */
  let last: { timeMs: number; activeMs: number } | null = null;
  for (const point of points) {
    const timeMs = rawPointTimeMs(point);
    if (!Number.isFinite(timeMs)) continue;
    const stepMs = previousMs === null ? 0 : timeMs - previousMs;
    if (!point.segmentStart && stepMs > 0 && stepMs <= gapMs) activeMs += stepMs;
    previousMs = timeMs;
    if (!validBpm(point.hr)) continue;
    withHr += 1;
    if (last && timeMs - last.timeMs <= gapMs) coveredMs += activeMs - last.activeMs;
    last = { timeMs, activeMs };
  }
  if (activeMs > 0) return coveredMs / activeMs;
  return points.length > 0 ? withHr / points.length : 0;
};

/** Repères du choix entre la ceinture et la montre (décision du 22/12). */
export interface WatchHeartRules {
  /** Part de la sortie en dessous de laquelle la ceinture est tenue pour n'avoir pas marché : la montre la remplace. */
  minBeltShare: number;
}

export const WATCH_HEART_RULES: WatchHeartRules = Object.freeze({ minBeltShare: 0.5 });

/** Une trace de la montre : son début, sa fin, ses mesures de FC. */
export interface WatchHeartTrace {
  startMs: number;
  endMs: number;
  samples: readonly HeartSample[];
}

/** Ce que la montre donne à une session, ou pourquoi elle ne lui donne rien. */
export interface WatchHeartChoice {
  /** Part de la sortie couverte par la FC du GPX (la ceinture), et par celle de la montre. */
  beltShare: number;
  watchShare: number;
  /** FC de la montre à ranger dans la fiche ; `null` : la session garde la sienne. */
  heart: { hrSource: SessionHrSource; watchHr: WatchHeartRate } | null;
}

/**
 * Choix de la FC d'une session du téléphone (`points`, avec la FC de la ceinture) que des traces de la montre
 * recouvrent : la ceinture si elle couvre au moins `minBeltShare` de la sortie ; sinon la montre, si elle en couvre
 * davantage que la ceinture. Une montre pour deux sessions : chacune ne reçoit que les mesures de son heure.
 */
export const chooseWatchHeart = (
  points: readonly RawTrackPoint[], traces: readonly WatchHeartTrace[], gapS: number, rules: WatchHeartRules = WATCH_HEART_RULES,
): WatchHeartChoice => {
  const beltShare = heartRateCoverage(points, gapS);
  const kept: WatchHeartChoice = { beltShare, watchShare: 0, heart: null };
  const times = points.map(rawPointTimeMs).filter(Number.isFinite);
  const used = traces.filter((trace) => trace.samples.length > 0);
  if (times.length === 0 || used.length === 0) return kept;
  const [fromMs, toMs] = [times[0] - gapS * 1000, times[times.length - 1] + gapS * 1000];
  const watchHr = encodeWatchHeartRate(used.flatMap((trace) => trace.samples.filter((s) => s.timeMs >= fromMs && s.timeMs <= toMs)));
  if (!watchHr) return kept;
  const watchShare = heartRateCoverage(withWatchHeartRate(points, { hr: watchHr, gapS }), gapS);
  if (beltShare >= rules.minBeltShare || watchShare <= beltShare) return { ...kept, watchShare };
  return {
    beltShare,
    watchShare,
    heart: {
      hrSource: { kind: 'montre', startMs: Math.min(...used.map((trace) => trace.startMs)), endMs: Math.max(...used.map((trace) => trace.endMs)) },
      watchHr,
    },
  };
};
