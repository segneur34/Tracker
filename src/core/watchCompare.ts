import { planeProjection, type PlanePoint } from './geo';
import { pointSegmentDistanceM } from './geoPlane';
import { heartRateStats, smoothHeartRate, type HeartRateStats } from './heartRate';
import { positionSpeedsFrom } from './positionSpeed';
import { firstIndexAtOrAfterTime, lastIndexAtOrBeforeTime } from './search';
import {
  buildCumulativeTrack, computeActiveDistanceM, computeActiveTimeMs, computeTotalTimeMs, inMotionMask, segmentDistanceM, thresholdActivityMask,
} from './sessionStats';
import { meanFilterByTime } from './speedFilter';
import { hasActiveThreshold, type SportProfile } from './sportProfiles';
import { bestWindowSpeedMs, computeAllTopSegments } from './topSegments';
import type { CumulativeTrack, TrackPoint } from './types';
import { formatDecimal, formatDuration } from './units';
import { watchOriginOf, type HeartDevice } from './watchHeartRate';

/**
 * Trace de la montre comparée à celle du téléphone (lot 296, étape 3) : la
 * même sortie enregistrée des deux côtés, chacune déjà passée par la
 * cinématique du même calcul. Pur, en SI et en secondes ; l'écran met en forme.
 *
 * Tout est ramené aux points du téléphone : une valeur de la montre par point
 * du téléphone, `null` là où elle n'en a pas. Les horloges sont d'accord à une
 * seconde près (dix paires de sorties) : aucun calage n'est appliqué.
 */

/** Seuils de la comparaison, par calcul (`SportProfile.watchCompare`). */
export interface WatchCompareProfile {
  /** Temps commun au-dessous duquel il n'y a rien à comparer, en secondes. */
  minOverlapS: number;
  /** Manque de la montre (partie après, arrêtée avant, trou) dit à partir de cette durée, en secondes. */
  minMissingS: number;
  /** Part de la trace de la montre hors de la session au-delà de laquelle elle est coupée à la session. */
  maxOutsideShare: number;
  /** Décalage dans le temps toléré entre les deux traces, en secondes. */
  alignToleranceS: number;
  /** Lissage de la vitesse avant de chercher un écart, en secondes. */
  speedSmoothS: number;
  /** Deux passages séparés de moins que cette durée n'en font qu'un, en secondes. */
  mergeS: number;
  /** Écart de cœur : au moins `minBpm` battements d'écart, pendant `minS` secondes. */
  heart: { minBpm: number; minS: number };
  /** Écart de trace : au moins `minM` mètres entre le point et la ligne de l'autre, pendant `minS` secondes. */
  track: { minM: number; minS: number };
  /** Écart de vitesse : au moins `minMs` m/s, pendant `minS` secondes. */
  speed: { minMs: number; minS: number };
  /**
   * Positions qui s'emballent : leur corde de `chordS` secondes vaut plus de `ratio` fois celle de l'autre appareil
   * au même moment, et `minExcessMs` m/s de plus ; de même contre la vitesse retenue de l'appareil lui-même.
   * Cherché jusqu'à `marginS` secondes de chaque côté de l'écart : un saut se fait à son bord.
   */
  runaway: { chordS: number; ratio: number; minExcessMs: number; marginS: number };
  /** Écart de distance sous lequel les deux appareils sont dits d'accord, en part de celle du téléphone. */
  distanceAgreement: number;
}

export type WatchDevice = 'telephone' | 'montre';

// ---------- Trace de la montre ----------

/**
 * Plusieurs traces de la montre pour une session, mises bout à bout dans
 * l'ordre du temps ; le raccord est une reprise après une pause. Un point qui
 * recule sur la trace d'avant est ôté.
 */
export const joinWatchTracks = (tracks: readonly (readonly TrackPoint[])[]): TrackPoint[] => {
  const out: TrackPoint[] = [];
  const filled = tracks.filter((track) => track.length > 0).sort((a, b) => a[0].timeMs - b[0].timeMs);
  for (const track of filled) {
    const lastMs = out.at(-1)?.timeMs ?? -Infinity;
    const start = partStart(track, lastMs);
    for (let i = start; i < track.length; i++) out.push(i === start && out.length > 0 ? { ...track[i], segmentStart: true } : track[i]);
  }
  return out;
};

/** Premier point daté strictement après `ms`. */
const partStart = (track: readonly TrackPoint[], ms: number): number => lastIndexAtOrBeforeTime(track, ms) + 1;

/**
 * Trace de la montre à montrer : entière si elle ne déborde qu'un peu de la
 * session (montre partie quelques secondes avant), coupée à la session si plus
 * de `maxOutsideShare` de sa durée est dehors (une montre pour deux sessions) ;
 * `clipped` dit alors de quel côté.
 */
export const clipWatchTrack = (
  watch: TrackPoint[],
  session: { startMs: number; endMs: number },
  maxOutsideShare: number
): { track: TrackPoint[]; clipped: WatchClip | null } => {
  if (watch.length < 2) return { track: watch, clipped: null };
  const startMs = watch[0].timeMs;
  const endMs = watch[watch.length - 1].timeMs;
  const insideMs = Math.max(0, Math.min(endMs, session.endMs) - Math.max(startMs, session.startMs));
  if (insideMs >= (endMs - startMs) * (1 - maxOutsideShare)) return { track: watch, clipped: null };
  return {
    track: watch.slice(firstIndexAtOrAfterTime(watch, session.startMs), partStart(watch, session.endMs)),
    clipped: endMs <= session.endMs ? 'avant' : startMs >= session.startMs ? 'apres' : 'avant-apres',
  };
};

/** De quel côté de la session la montre débordait, là où sa trace a été coupée. */
export type WatchClip = 'avant' | 'apres' | 'avant-apres';

// ---------- Alignement ----------

/** Où se lit la montre à l'heure de chaque point du téléphone : entre ses points `from` et `from + 1`. */
export interface WatchAlignment {
  /** Point de la montre juste avant (ou à) cette heure ; -1 : la montre n'a rien à cette heure. */
  from: Int32Array;
  /** Part du chemin vers le point suivant, de 0 à 1 (exclu). */
  share: Float64Array;
}

/** Le pas qui mène au point `i` est suivi : ni pause, ni trou de plus de `maxGapS`. */
const joinedStep = (track: readonly TrackPoint[], i: number, maxGapS: number): boolean =>
  !track[i].segmentStart && track[i].timeMs - track[i - 1].timeMs <= maxGapS * 1000;

/** Aligne la montre sur les points du téléphone ; rien hors de sa trace, ni à travers une pause ou un trou. */
export const alignWatch = (phone: readonly TrackPoint[], watch: readonly TrackPoint[], maxGapS: number): WatchAlignment => {
  const from = new Int32Array(phone.length).fill(-1);
  const share = new Float64Array(phone.length);
  let j = -1;
  for (let i = 0; i < phone.length; i++) {
    const ms = phone[i].timeMs;
    while (j + 1 < watch.length && watch[j + 1].timeMs <= ms) j++;
    if (j < 0) continue;
    const sinceMs = ms - watch[j].timeMs;
    if (sinceMs === 0) {
      from[i] = j;
    } else if (j + 1 < watch.length && joinedStep(watch, j + 1, maxGapS)) {
      from[i] = j;
      share[i] = sinceMs / (watch[j + 1].timeMs - watch[j].timeMs);
    }
  }
  return { from, share };
};

/** Une série de la montre (une valeur par point de sa trace) lue à l'heure de chaque point du téléphone. */
export const watchValuesOnPhone = ({ from, share }: WatchAlignment, values: ArrayLike<number | null>): (number | null)[] =>
  Array.from(from, (j, i) => {
    if (j < 0) return null;
    const a = values[j];
    if (share[i] === 0 || a === null) return a;
    const b = values[j + 1];
    return b === null ? null : a + (b - a) * share[i];
  });

/** Position de la montre à l'heure d'un point du téléphone, pour le repère de la carte ; `null` si elle n'en a pas. */
export const watchPositionAt = ({ from, share }: WatchAlignment, watch: readonly TrackPoint[], index: number): [number, number] | null => {
  const j = from[index] ?? -1;
  if (j < 0) return null;
  const a = watch[j];
  const b = watch[Math.min(j + 1, watch.length - 1)];
  return [a.lat + (b.lat - a.lat) * share[index], a.lon + (b.lon - a.lon) * share[index]];
};

/**
 * Distance, en mètres, de chaque point du téléphone à la LIGNE de la montre
 * parcourue à `toleranceS` secondes près ; `null` sans montre à cette heure.
 * Pas un écart à la même seconde : à 40 km/h, une seconde de décalage entre
 * deux traces identiques donnerait déjà 11 m.
 */
export const trackOffsetsM = (
  phone: readonly TrackPoint[],
  watch: readonly TrackPoint[],
  alignment: WatchAlignment,
  toleranceS: number,
  maxGapS: number
): (number | null)[] => {
  if (watch.length === 0) return phone.map(() => null);
  const plane = planeProjection(watch[0].lat, watch[0]);
  const line = watch.map((p) => plane.to(p));
  /** Position sur le pas `[j - 1, j]` de la montre, à l'heure `ms`. */
  const onStep = (j: number, ms: number): PlanePoint => {
    const a = watch[j - 1].timeMs;
    const f = Math.min(1, Math.max(0, (ms - a) / (watch[j].timeMs - a || 1)));
    return { x: line[j - 1].x + (line[j].x - line[j - 1].x) * f, y: line[j - 1].y + (line[j].y - line[j - 1].y) * f };
  };
  let first = 1;
  return phone.map((point, i) => {
    const at = alignment.from[i];
    if (at < 0) return null;
    const p = plane.to(point);
    const fromMs = point.timeMs - toleranceS * 1000;
    const toMs = point.timeMs + toleranceS * 1000;
    while (first < watch.length && watch[first].timeMs < fromMs) first++;
    let best = alignment.share[i] === 0 ? Math.hypot(p.x - line[at].x, p.y - line[at].y) : Infinity;
    for (let j = first; j < watch.length && watch[j - 1].timeMs <= toMs; j++) {
      if (!joinedStep(watch, j, maxGapS)) continue;
      // Seuls les deux pas du bord se coupent à la fenêtre.
      const a = watch[j - 1].timeMs >= fromMs ? line[j - 1] : onStep(j, fromMs);
      const b = watch[j].timeMs <= toMs ? line[j] : onStep(j, toMs);
      best = Math.min(best, pointSegmentDistanceM(p, a, b));
    }
    return best;
  });
};

// ---------- Écarts ----------

export type WatchGapKind = 'coeur' | 'trace' | 'vitesse';

/** Un passage où les deux appareils ne sont pas d'accord. */
export interface WatchGap {
  kind: WatchGapKind;
  /** Premier et dernier point du téléphone concernés. */
  startIndex: number;
  endIndex: number;
  startMs: number;
  endMs: number;
  /** Durée du passage, en secondes. */
  durationS: number;
  /** Moyennes sur le passage, dans l'unité de l'écart : bpm (`coeur`), m/s (`trace`, `vitesse`). */
  phoneMean: number;
  watchMean: number;
  /** Plus grande distance entre les deux traces sur le passage, en mètres ; `null` pour le cœur. */
  maxOffsetM: number | null;
  /** Lequel croire ; `null` : impossible à dire. */
  trust: 'ceinture' | WatchDevice | null;
  /**
   * Vitesse à laquelle montent les positions qui sautent, en m/s : celles de l'appareil à ne pas croire, ou la plus
   * haute des deux si les deux sautent (`trust` nul) ; `null` si aucune ne saute.
   */
  runawayMs: number | null;
  /** Vitesse des deux traces quand c'est elle qui a départagé un écart de vitesse, en m/s ; `null` sinon. */
  positionMs: number | null;
}

/** Séries comparées d'un appareil, une valeur par point de sa trace. */
export interface WatchSeries {
  /** Vitesse lissée, en m/s. */
  speedMs: number[];
  /** FC lissée, en bpm. */
  bpm: (number | null)[];
  /** Vitesse tirée des seules positions, en m/s : le même calcul pour les deux appareils (`whichToTrust`). */
  positionMs: number[];
}

/**
 * Corde centrée de `positionSpeedsFrom`, sans ses trois gardes : un saut ou une dérive de la position doivent se voir
 * ici, et une marge infinie, une dérive infinie, un plancher d'arrêt négatif ne reconnaissent ni saut, ni dérive, ni arrêt.
 */
const RAW_CHORD = {
  jumpSpanS: 1, jumpRatio: 1, jumpMarginMs: Infinity, jumpBeforeS: 0, jumpAfterS: 0, driftSpanS: 0, driftMinMs: Infinity, driftRatio: 1,
  stopHalfS: 1, stillMs: -1, resumeMs: 0,
};

/** Séries d'une trace, lissées comme il faut pour la comparaison. */
export const watchSeriesOf = (track: readonly TrackPoint[], profile: SportProfile): WatchSeries => {
  const timesMs = track.map((p) => p.timeMs);
  const { heartRate, watchCompare, maxGapS } = profile;
  return {
    speedMs: meanFilterByTime(track.map((p) => p.smoothedSpeedMs), timesMs, watchCompare.speedSmoothS),
    bpm: smoothHeartRate(track, heartRate.smoothS, heartRate.gapS),
    positionMs: positionSpeedsFrom(
      { points: track, timesMs, writtenMs: track.map((p) => p.speedMs), spikes: [], maxGapS },
      { ...RAW_CHORD, chordS: watchCompare.runaway.chordS },
      0,
      null
    ),
  };
};

interface Passage {
  startIndex: number;
  endIndex: number;
  startMs: number;
  endMs: number;
  /** Temps passé au-delà du seuil, en secondes. */
  aboveS: number;
}

/**
 * Passages où une grandeur tient au-dessus de `min` pendant au moins `minS`
 * secondes, ceux que moins de `mergeS` sépare réunis. L'instant du seuil est
 * interpolé entre deux points : même résultat à toute cadence (règle 2), un
 * seul point d'une trace compressée compte pour sa durée (règle 10). Un point
 * sans valeur est sauté ; pause et trou coupent.
 */
const passagesAbove = (track: readonly TrackPoint[], values: readonly (number | null)[], min: number, minS: number, mergeS: number, maxGapS: number): Passage[] => {
  const out: Passage[] = [];
  const add = (startIndex: number, endIndex: number, startMs: number, endMs: number) => {
    const last = out.at(-1);
    const aboveS = (endMs - startMs) / 1000;
    if (last && startMs - last.endMs <= mergeS * 1000) {
      last.endIndex = endIndex;
      last.endMs = endMs;
      last.aboveS += aboveS;
    } else {
      out.push({ startIndex, endIndex, startMs, endMs, aboveS });
    }
  };
  let previous = -1;
  let cut = false;
  for (let i = 0; i < track.length; i++) {
    if (track[i].segmentStart) cut = true;
    const b = values[i];
    if (b === null) continue;
    const from = previous;
    previous = i;
    const wasCut = cut;
    cut = false;
    if (from < 0 || wasCut || track[i].timeMs - track[from].timeMs > maxGapS * 1000) continue;
    const a = values[from]!;
    const t0 = track[from].timeMs;
    const t1 = track[i].timeMs;
    if (a >= min && b >= min) add(from, i, t0, t1);
    else if (a >= min) add(from, from, t0, t0 + ((t1 - t0) * (a - min)) / (a - b));
    else if (b >= min) add(i, i, t1 - ((t1 - t0) * (b - min)) / (b - a), t1);
  }
  return out.filter((p) => p.aboveS >= minS);
};

/** Moyenne pondérée par le temps d'une série entre deux points compris ; les points sans valeur sont sautés. */
const meanBetween = (track: readonly TrackPoint[], values: readonly (number | null)[], start: number, end: number): number => {
  let sum = 0;
  let weight = 0;
  let previous = -1;
  let only = NaN;
  for (let i = start; i <= end; i++) {
    const v = values[i];
    if (v === null) continue;
    only = v;
    if (previous >= 0) {
      const dt = track[i].timeMs - track[previous].timeMs;
      sum += ((values[previous]! + v) / 2) * dt;
      weight += dt;
    }
    previous = i;
  }
  return weight > 0 ? sum / weight : only;
};

interface DeviceTrack {
  track: readonly TrackPoint[];
  series: WatchSeries;
}

/** Plus haute valeur d'une trace à `toleranceS` secondes près d'un instant ; -1 sans point. À lire à des instants croissants. */
const highestAround = (track: readonly TrackPoint[], value: (index: number) => number, startMs: number, toleranceS: number): ((ms: number) => number) => {
  let first = firstIndexAtOrAfterTime(track, startMs - toleranceS * 1000);
  return (ms) => {
    while (first < track.length && track[first].timeMs < ms - toleranceS * 1000) first++;
    let highest = -1;
    for (let j = first; j < track.length && track[j].timeMs <= ms + toleranceS * 1000; j++) highest = Math.max(highest, value(j));
    return highest;
  };
};

/**
 * Plus haute vitesse des positions d'un appareil là où elle s'emballe, entre
 * deux instants : bien plus haute, à `toleranceS` secondes près, que celle des
 * positions de l'autre ET que sa propre vitesse retenue. Sans cette seconde
 * condition, l'allure normale d'un appareil juste passerait pour un saut
 * pendant que l'autre est figé. `null` si elle ne s'emballe jamais, ou si
 * l'autre n'a rien.
 */
const runawaySpeedMs = (
  { track, series: { positionMs } }: DeviceTrack,
  other: DeviceTrack,
  startMs: number,
  endMs: number,
  toleranceS: number,
  { ratio, minExcessMs }: WatchCompareProfile['runaway']
): number | null => {
  const otherAround = highestAround(other.track, (j) => other.series.positionMs[j], startMs, toleranceS);
  const ownAround = highestAround(track, (j) => track[j].speedMs, startMs, toleranceS);
  let worst: number | null = null;
  for (let i = firstIndexAtOrAfterTime(track, startMs); i < track.length && track[i].timeMs <= endMs; i++) {
    const speed = positionMs[i];
    const above = (around: number) => speed > around * ratio && speed > around + minExcessMs;
    const others = otherAround(track[i].timeMs);
    if (others >= 0 && above(others) && above(ownAround(track[i].timeMs)) && speed > (worst ?? 0)) worst = speed;
  }
  return worst;
};

/** Vitesses moyennes d'un appareil sur un écart, en m/s : la sienne, et celle de ses positions. */
export interface GapSpeeds {
  speedMs: number;
  positionMs: number;
}

/**
 * Lequel croire sur un écart de trace ou de vitesse (sur le cœur, c'est la
 * ceinture, si l'on sait que c'en est une) : l'appareil dont les positions ne s'emballent pas quand
 * celles de l'autre le font. La vitesse retenue ne le dirait pas : en voile et
 * en surf, le Doppler ignore un saut de position. À défaut, sur un écart de
 * vitesse, les positions départagent si les deux appareils y sont d'accord :
 * celui qui les suit a raison, l'autre a perdu sa vitesse. Sinon, impossible
 * à dire.
 */
export const whichToTrust = (
  kind: 'trace' | 'vitesse',
  span: { startMs: number; endMs: number },
  phone: DeviceTrack,
  watch: DeviceTrack,
  means: { phone: GapSpeeds; watch: GapSpeeds },
  options: WatchCompareProfile
): Pick<WatchGap, 'trust' | 'runawayMs' | 'positionMs'> => {
  const { runaway, alignToleranceS, speed } = options;
  const startMs = span.startMs - runaway.marginS * 1000;
  const endMs = span.endMs + runaway.marginS * 1000;
  const phoneMs = runawaySpeedMs(phone, watch, startMs, endMs, alignToleranceS, runaway);
  const watchMs = runawaySpeedMs(watch, phone, startMs, endMs, alignToleranceS, runaway);
  if (phoneMs !== null && watchMs === null) return { trust: 'montre', runawayMs: phoneMs, positionMs: null };
  if (watchMs !== null && phoneMs === null) return { trust: 'telephone', runawayMs: watchMs, positionMs: null };
  if (phoneMs !== null && watchMs !== null) return { trust: null, runawayMs: Math.max(phoneMs, watchMs), positionMs: null };
  const nothing = { trust: null, runawayMs: null, positionMs: null };
  if (kind === 'trace') return nothing;
  const near = speed.minMs / 2;
  if (!(Math.abs(means.phone.positionMs - means.watch.positionMs) <= near)) return nothing;
  const positionMs = (means.phone.positionMs + means.watch.positionMs) / 2;
  const phoneFollows = Math.abs(means.phone.speedMs - positionMs) <= near;
  const watchFollows = Math.abs(means.watch.speedMs - positionMs) <= near;
  if (phoneFollows === watchFollows) return nothing;
  return { trust: phoneFollows ? 'telephone' : 'montre', runawayMs: null, positionMs };
};

/** Ce qu'il faut pour chercher les écarts, sur les points du téléphone. */
export interface FindGapsInput {
  phone: DeviceTrack;
  watch: DeviceTrack;
  alignment: WatchAlignment;
  offsetsM: readonly (number | null)[];
  /** Appareil d'où vient la FC de la session : de la montre, aucun écart de cœur ; `null`, on ne sait pas lequel croire. */
  heartOrigin: HeartDevice | null;
}

/** Les écarts de la sortie, dans l'ordre du temps. Un écart de vitesse pris pour moitié dans un écart de trace s'y fond. */
export const findGaps = ({ phone, watch, alignment, offsetsM, heartOrigin }: FindGapsInput, options: WatchCompareProfile, maxGapS: number): WatchGap[] => {
  const { track, series } = phone;
  const watchSpeed = watchValuesOnPhone(alignment, watch.series.speedMs);
  const watchBpm = watchValuesOnPhone(alignment, watch.series.bpm);
  const between = (a: readonly (number | null)[], b: readonly (number | null)[]) =>
    a.map((v, i) => (v === null || b[i] === null ? null : Math.abs(v - b[i])));
  const passages = (values: readonly (number | null)[], min: number, minS: number) => passagesAbove(track, values, min, minS, options.mergeS, maxGapS);
  const watchPosition = watchValuesOnPhone(alignment, watch.series.positionMs);
  const gapOf = (kind: WatchGapKind, p: Passage): WatchGap => {
    const { startIndex, endIndex, startMs, endMs } = p;
    const mean = (values: readonly (number | null)[]) => meanBetween(track, values, startIndex, endIndex);
    const span = { kind, startIndex, endIndex, startMs, endMs, durationS: (endMs - startMs) / 1000 };
    if (kind === 'coeur') {
      const trust = heartOrigin === 'ceinture' ? heartOrigin : null;
      return { ...span, phoneMean: mean(series.bpm), watchMean: mean(watchBpm), maxOffsetM: null, trust, runawayMs: null, positionMs: null };
    }
    const means = {
      phone: { speedMs: mean(series.speedMs), positionMs: mean(series.positionMs) },
      watch: { speedMs: mean(watchSpeed), positionMs: mean(watchPosition) },
    };
    let maxOffsetM = 0;
    for (let i = startIndex; i <= endIndex; i++) maxOffsetM = Math.max(maxOffsetM, offsetsM[i] ?? 0);
    return { ...span, phoneMean: means.phone.speedMs, watchMean: means.watch.speedMs, maxOffsetM, ...whichToTrust(kind, p, phone, watch, means, options) };
  };
  const heart = heartOrigin !== 'montre' ? passages(between(series.bpm, watchBpm), options.heart.minBpm, options.heart.minS) : [];
  const traces = passages(offsetsM, options.track.minM, options.track.minS);
  const inTraces = (p: Passage): number =>
    traces.reduce((sum, t) => sum + Math.max(0, Math.min(p.endMs, t.endMs) - Math.max(p.startMs, t.startMs)), 0);
  const speeds = passages(between(series.speedMs, watchSpeed), options.speed.minMs, options.speed.minS)
    .filter((p) => inTraces(p) < (p.endMs - p.startMs) / 2);
  return [...heart.map((p) => gapOf('coeur', p)), ...traces.map((p) => gapOf('trace', p)), ...speeds.map((p) => gapOf('vitesse', p))]
    .sort((a, b) => a.startMs - b.startMs);
};

// ---------- Chiffres d'ensemble ----------

/** Chiffres d'un appareil sur toute sa trace, calculés comme ceux de la session. */
export interface DeviceOverview {
  distanceM: number;
  durationMs: number;
  /** Distance au-dessus du seuil d'activité de la session. */
  activeDistanceM: number;
  /** Temps au-dessus du seuil d'activité de la session ; sans seuil (bateau), le temps en mouvement, comme sa tuile. */
  activeTimeMs: number;
  avgSpeedMs: number | null;
  activeAvgSpeedMs: number | null;
  /** Meilleure moyenne sur `maxSpeedWindowS`. */
  maxSpeedMs: number | null;
  /** Meilleure vitesse par cible (`TopTarget.key`), en m/s ; `null` si non atteinte. */
  topsMs: Record<string, number | null>;
  /** `null` sans FC. */
  heart: HeartRateStats | null;
}

/** Chiffres d'une trace, avec le seuil d'activité de la session (dans `thresholdUnit`) et la FC lissée donnée. */
export const watchOverview = (
  track: TrackPoint[],
  bpm: readonly (number | null)[],
  profile: SportProfile,
  threshold: number,
  cumulative: CumulativeTrack = buildCumulativeTrack(track)
): DeviceOverview => {
  const mask = thresholdActivityMask(track, profile, threshold);
  const distanceM = cumulative.cumDist.at(-1) ?? 0;
  const durationMs = computeTotalTimeMs(track);
  const activeDistanceM = computeActiveDistanceM(track, mask);
  const maskTimeMs = computeActiveTimeMs(track, mask);
  const tops = computeAllTopSegments(track, cumulative, profile.topTargets, (speedMs) => speedMs, { count: 1, maxGapShare: profile.topMaxGapShare });
  return {
    distanceM,
    durationMs,
    activeDistanceM,
    activeTimeMs: hasActiveThreshold(profile) ? maskTimeMs : computeActiveTimeMs(track, inMotionMask(track, profile)),
    avgSpeedMs: durationMs > 0 ? distanceM / (durationMs / 1000) : null,
    activeAvgSpeedMs: maskTimeMs > 0 ? activeDistanceM / (maskTimeMs / 1000) : null,
    maxSpeedMs: bestWindowSpeedMs(track, cumulative, profile.maxSpeedWindowS),
    topsMs: Object.fromEntries(Object.entries(tops).map(([key, [top]]) => [key, top?.speed ?? null])),
    heart: heartRateStats(track, bpm, profile.heartRate.gapS),
  };
};

/** Temps enregistré par les deux appareils à la fois, et la distance de chacun pendant ce temps. */
export interface CommonPart {
  durationS: number;
  phoneDistanceM: number;
  watchDistanceM: number;
}

/** Distances des deux appareils sur le seul temps commun : hors de l'un, ou en pause, rien ne compte. */
export const commonPart = (phone: readonly TrackPoint[], watchCumulative: CumulativeTrack, alignment: WatchAlignment, maxGapS: number): CommonPart => {
  const watchDist = watchValuesOnPhone(alignment, watchCumulative.cumDist);
  const common: CommonPart = { durationS: 0, phoneDistanceM: 0, watchDistanceM: 0 };
  for (let i = 1; i < phone.length; i++) {
    const a = watchDist[i - 1];
    const b = watchDist[i];
    if (a === null || b === null || !joinedStep(phone, i, maxGapS)) continue;
    common.durationS += (phone[i].timeMs - phone[i - 1].timeMs) / 1000;
    common.phoneDistanceM += segmentDistanceM(phone, i);
    common.watchDistanceM += b - a;
  }
  return common;
};

/** Ce que la montre n'a pas suivi de la sortie du téléphone, en secondes ; 0 : rien, ou moins de `minMissingS`. */
export interface WatchCoverage {
  /** Partie après le téléphone. */
  lateS: number;
  /** Arrêtée avant lui. */
  endEarlyS: number;
  /** Rien de la montre entre les deux, alors que le téléphone enregistrait (ses pauses et ses trous n'en sont pas). */
  missingS: number;
  /** Elle a tourné après lui. */
  afterS: number;
}

/** Ce que la montre a suivi de la sortie : `watch` est sa trace entière, avant toute coupe (`clipWatchTrack`). */
export const coverageOf = (
  phone: readonly TrackPoint[], watch: readonly TrackPoint[], common: CommonPart, minMissingS: number, maxGapS: number,
): WatchCoverage => {
  const [phoneStart, phoneEnd] = [phone[0].timeMs, phone[phone.length - 1].timeMs];
  const [watchStart, watchEnd] = [watch[0].timeMs, watch[watch.length - 1].timeMs];
  const [startMs, endMs] = [Math.max(phoneStart, watchStart), Math.min(phoneEnd, watchEnd)];
  let followedS = 0;
  for (let i = 1; i < phone.length; i++) {
    if (joinedStep(phone, i, maxGapS)) followedS += Math.max(0, Math.min(phone[i].timeMs, endMs) - Math.max(phone[i - 1].timeMs, startMs)) / 1000;
  }
  const told = (s: number): number => (s >= minMissingS ? s : 0);
  return {
    lateS: told((watchStart - phoneStart) / 1000),
    endEarlyS: told((phoneEnd - watchEnd) / 1000),
    missingS: told(followedS - common.durationS),
    afterS: told((watchEnd - phoneEnd) / 1000),
  };
};

// ---------- Tout ensemble ----------

export interface WatchComparison {
  /** Trace de la montre retenue : celle des indices de `alignment`. */
  watchTrack: TrackPoint[];
  /** La montre débordait trop de la session : sa trace y est coupée, de ce côté ; `null` : entière. */
  clipped: WatchClip | null;
  alignment: WatchAlignment;
  /** Distance entre les deux traces à chaque point du téléphone, en mètres. */
  offsetsM: (number | null)[];
  gaps: WatchGap[];
  /** Chiffres de la montre ; ceux du téléphone sont ceux que l'analyse montre déjà. */
  watch: DeviceOverview;
  common: CommonPart;
  /** Ce que la montre n'a pas suivi. */
  coverage: WatchCoverage;
  /** Cœur : comparé, celui de la montre seul (la FC de la session en vient), ou absent d'un des deux côtés. */
  heart: 'compare' | 'montre' | 'absent';
  /** Nom à donner à la FC de la session : la ceinture si l'on sait que c'en est une, sinon le téléphone. */
  heartDevice: 'ceinture' | 'telephone';
}

export interface CompareWatchOptions {
  /** Seuil d'activité de la session, dans `thresholdUnit`. */
  threshold: number;
  /** Appareil d'où vient la FC de la session, d'après sa fiche ; absent ou `null` : cherché en comparant les deux FC (`watchOriginOf`). */
  heartOrigin?: HeartDevice | null;
}

/**
 * Compare les deux traces d'une sortie, chacune sortie de la cinématique du
 * même calcul ; `null` si elles ont trop peu de temps en commun (`minOverlapS`).
 */
export const compareWatch = (
  phone: TrackPoint[],
  watchTracks: readonly TrackPoint[][],
  profile: SportProfile,
  { threshold, heartOrigin: knownOrigin = null }: CompareWatchOptions
): WatchComparison | null => {
  if (phone.length < 2) return null;
  const { watchCompare: options, maxGapS } = profile;
  const session = { startMs: phone[0].timeMs, endMs: phone[phone.length - 1].timeMs };
  const wholeWatch = joinWatchTracks(watchTracks);
  const { track: watch, clipped } = clipWatchTrack(wholeWatch, session, options.maxOutsideShare);
  const alignment = alignWatch(phone, watch, maxGapS);
  const watchCumulative = buildCumulativeTrack(watch);
  const common = commonPart(phone, watchCumulative, alignment, maxGapS);
  if (common.durationS < options.minOverlapS) return null;
  const offsetsM = trackOffsetsM(phone, watch, alignment, options.alignToleranceS, maxGapS);
  const phoneSeries = watchSeriesOf(phone, profile);
  const watchSeries = watchSeriesOf(watch, profile);
  const heartOrigin = knownOrigin ?? watchOriginOf(phone, watch);
  const input = { phone: { track: phone, series: phoneSeries }, watch: { track: watch, series: watchSeries }, alignment, offsetsM, heartOrigin };
  const hasBpm = ({ bpm }: WatchSeries) => bpm.some((v) => v !== null);
  return {
    watchTrack: watch,
    clipped,
    alignment,
    offsetsM,
    gaps: findGaps(input, options, maxGapS),
    watch: watchOverview(watch, watchSeries.bpm, profile, threshold, watchCumulative),
    common,
    coverage: coverageOf(phone, wholeWatch, common, options.minMissingS, maxGapS),
    heart: heartOrigin === 'montre' ? 'montre' : hasBpm(phoneSeries) && hasBpm(watchSeries) ? 'compare' : 'absent',
    heartDevice: heartOrigin === 'ceinture' ? 'ceinture' : 'telephone',
  };
};

// ---------- Phrases ----------

/** Durée dite en gros : « 40 s », « 8 min », « 1 h 05 ». */
export const roughDuration = (s: number): string => (s < 95 ? `${Math.max(10, Math.round(s / 10) * 10)} s` : formatDuration(Math.round(s / 60) * 60_000));

export interface WatchGapText {
  /** « Le cœur, pendant 8 min ». */
  title: string;
  /** Ce que chacun mesure. */
  detail: string;
  /** Lequel croire, et pourquoi. */
  trust: string;
}

/** Les phrases d'un écart ; `formatSpeed` écrit une vitesse en m/s dans l'unité de l'activité. */
export const describeGap = (gap: WatchGap, formatSpeed: (speedMs: number) => string): WatchGapText => {
  const during = `pendant ${roughDuration(gap.durationS)}`;
  if (gap.kind === 'coeur') {
    const belt = gap.trust === 'ceinture';
    return {
      title: `Le cœur, ${during}`,
      detail: `La montre lit ${Math.round(gap.watchMean)} bpm en moyenne, ${belt ? 'la ceinture' : 'le téléphone'} ${Math.round(gap.phoneMean)}.`,
      trust: belt ? 'Croire la ceinture : elle mesure le cœur mieux que le poignet.' : 'Impossible à dire d\'office.',
    };
  }
  const [right, wrong] = gap.trust === 'montre' ? ['la montre', 'du téléphone'] : ['le téléphone', 'de la montre'];
  const runaway = gap.runawayMs === null ? null : gap.trust === null ? 'Les deux positions sautent.' : `Les positions ${wrong} filent d'un coup à ${formatSpeed(gap.runawayMs)}.`;
  const jumped = `Croire ${right} : la position ${wrong} a sauté.`;
  if (gap.kind === 'trace') {
    return {
      title: `La trace, ${during}`,
      detail: `Jusqu'à ${Math.round(gap.maxOffsetM ?? 0)} m entre les deux. ${runaway ?? 'Aucune des deux ne saute.'}`,
      trust: gap.trust === null ? 'Impossible à dire d\'office : regardez laquelle suit le chemin.' : jumped,
    };
  }
  const followed = gap.positionMs === null ? null : `Croire ${right} : les deux traces avancent à ${formatSpeed(gap.positionMs)}.`;
  return {
    title: `La vitesse, ${during}`,
    detail: `Téléphone ${formatSpeed(gap.phoneMean)} en moyenne, montre ${formatSpeed(gap.watchMean)}.${runaway === null ? '' : ` ${runaway}`}`,
    trust: gap.trust === null ? 'Impossible à dire d\'office.' : (followed ?? jumped),
  };
};

/** La phrase de ce que la montre n'a pas suivi. */
export interface CoverageText {
  text: string;
  /** Elle dit déjà que la montre a continué après la session. */
  continued: boolean;
}

/**
 * « La montre est partie 9 min après le téléphone : la comparaison porte sur 40 min. » ; `null` si elle a tout suivi. Une
 * seule phrase : le départ et la fin d'abord, un trou au milieu seulement sans eux.
 */
export const coverageText = ({ lateS, endEarlyS, missingS, afterS }: WatchCoverage, common: Pick<CommonPart, 'durationS'>): CoverageText | null => {
  const continued = lateS > 0 && afterS > 0;
  const late = `est partie ${roughDuration(lateS)} après le téléphone`;
  const what = continued ? `${late} et a continué ${roughDuration(afterS)} de plus`
    : lateS > 0 && endEarlyS > 0 ? `${late} et s'est arrêtée ${roughDuration(endEarlyS)} avant`
      : lateS > 0 ? late
        : endEarlyS > 0 ? `s'est arrêtée ${roughDuration(endEarlyS)} avant le téléphone`
          : missingS > 0 ? 'n\'a pas tout suivi'
            : null;
  return what === null ? null : { text: `La montre ${what} : la comparaison porte sur ${roughDuration(common.durationS)}.`, continued };
};

/** Vrai si les deux distances du temps commun sont à moins de `distanceAgreement` l'une de l'autre. */
export const distancesAgree = ({ phoneDistanceM, watchDistanceM }: CommonPart, distanceAgreement: number): boolean =>
  Math.abs(watchDistanceM - phoneDistanceM) <= phoneDistanceM * distanceAgreement;

/**
 * La phrase de synthèse, par exemple « D'accord sur la distance, pas sur le
 * cœur : la montre lit trop bas pendant 8 min. »
 */
export const compareSummary = (
  { common, gaps, heart }: Pick<WatchComparison, 'common' | 'gaps' | 'heart'>,
  options: Pick<WatchCompareProfile, 'distanceAgreement'>
): string => {
  const agree = distancesAgree(common, options.distanceAgreement);
  const delta = common.phoneDistanceM > 0 ? common.watchDistanceM / common.phoneDistanceM - 1 : 0;
  const distanceDetail = `la montre compte ${formatDecimal(Math.abs(delta) * 100)} % de ${delta < 0 ? 'moins' : 'plus'}`;
  const hearts = gaps.filter((g) => g.kind === 'coeur');
  if (hearts.length > 0) {
    const totalS = hearts.reduce((s, g) => s + g.durationS, 0);
    // Trop bas ou trop haut : seulement contre une ceinture ; d'un autre appareil, on ne sait pas lequel se trompe.
    const low = hearts.every((g) => g.trust === 'ceinture' && g.watchMean < g.phoneMean);
    const high = hearts.every((g) => g.trust === 'ceinture' && g.watchMean > g.phoneMean);
    const heartDetail = `la montre ${low ? 'lit trop bas' : high ? 'lit trop haut' : 's\'en écarte'} pendant ${roughDuration(totalS)}`;
    return agree
      ? `D'accord sur la distance, pas sur le cœur : ${heartDetail}.`
      : `Pas d'accord sur la distance (${distanceDetail}) ni sur le cœur : ${heartDetail}.`;
  }
  if (heart !== 'compare') {
    const distance = agree ? 'D\'accord sur la distance.' : `Pas d'accord sur la distance : ${distanceDetail}.`;
    return heart === 'montre' ? `${distance} Le cœur vient de la montre.` : distance;
  }
  return agree ?'D\'accord sur la distance et sur le cœur.' : `D'accord sur le cœur, pas sur la distance : ${distanceDetail}.`;
};
