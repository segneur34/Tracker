import type { CoverageText, WatchClip, WatchComparison } from '../../core/watchCompare';
import {
  CHART_PACE_MIN_SPEED_MS, MISSING, SPEED_UNIT_SYMBOL, formatDecimal, formatDistance, formatDuration, formatKnots, formatMinSecHours, formatSpeedValue, isInverseUnit,
  minutesSeconds, msToKnots, shownGap, speedUnitLabel, toDisplayDistance, toDisplaySpeed, type DistanceUnit, type SpeedUnit,
} from '../../core/units';

/**
 * Chiffres de la montre mis en forme pour l'écran (lot 296, étape 3) : sous les tuiles de « général », et dans la lecture
 * au-dessus des graphes. Purs, dans les unités de l'activité, les mêmes pour toutes les analyses.
 */

export interface WatchUnits {
  speed: SpeedUnit;
  distance: DistanceUnit;
}

/** Une ligne sous le chiffre d'une tuile ; `watch` : elle vient de la montre (dans sa couleur), sinon en gris. */
export interface TileNote {
  text: string;
  watch: boolean;
}

/** Nom de la FC de la session à côté de celle de la montre : la ceinture, si l'on sait que c'en est une (`WatchComparison.heartDevice`). */
export const HEART_DEVICE_NAME: Record<WatchComparison['heartDevice'], string> = { ceinture: 'ceinture', telephone: 'téléphone' };

/** Vitesse sans son unité, que le chiffre du téléphone porte déjà. */
const bareSpeed = (ms: number | null, { speed, distance }: WatchUnits): string =>
  (ms === null || !(ms > 0) ? MISSING : formatSpeedValue(toDisplaySpeed(ms, speed, distance), speed));

/**
 * Lignes « montre … » des tuiles de « général », par clé de tuile (`ShareStat.key`) des analyses ; une tuile sans ligne
 * ici n'a pas de chiffre de la montre (dénivelé, manœuvres, vagues, énergie, cadence). Avec un cœur comparé, la tuile dit
 * d'où vient chaque valeur ; quand celui de la session est déjà celui de la montre, elle dit seulement « montre ».
 */
export const watchTileNotes = (
  { watch, heart, heartDevice }: Pick<WatchComparison, 'watch' | 'heart' | 'heartDevice'>, wristM: number | null, units: WatchUnits,
): Record<string, TileNote[]> => {
  const line = (value: string): TileNote[] => [{ text: `montre ${value}`, watch: true }];
  const distance = (m: number): TileNote[] => line(formatDecimal(toDisplayDistance(m, units.distance), 2));
  const average = line(bareSpeed(watch.avgSpeedMs, units));
  const activeAverage = line(bareSpeed(watch.activeAvgSpeedMs, units));
  const tops = Object.entries(watch.topsMs).map(([key, ms]) => [`top-${key}`, line(bareSpeed(ms, units))] as const);
  const top2s = watch.topsMs.t2s ?? null;
  return {
    activeDistance: distance(watch.activeDistanceM),
    // Du même format que la tuile de la voile, qui part d'un top en nœuds à deux décimales.
    top2s: line(top2s === null ? MISSING : formatKnots(msToKnots(top2s).toFixed(2), units.speed)),
    distance: [...distance(watch.distanceM), ...(wristM !== null ? [{ text: `au poignet ${formatDistance(wristM, units.distance)}`, watch: true }] : [])],
    totalTime: line(formatDuration(watch.durationMs)),
    activeTime: line(formatDuration(watch.activeTimeMs)),
    movingAverage: activeAverage,
    activeAverage,
    overallAverage: average,
    averageSpeed: average,
    maxSpeed: line(bareSpeed(watch.maxSpeedMs, units)),
    ...Object.fromEntries(tops),
    ...(heart === 'compare' && watch.heart ? { heartRate: [{ text: HEART_DEVICE_NAME[heartDevice], watch: false }, ...line(String(Math.round(watch.heart.avgBpm)))] } : {}),
    ...(heart === 'montre' ? { heartRate: [{ text: 'montre', watch: true }] } : {}),
  };
};

/** Ce qu'une lecture dit des deux appareils, sans l'instant ; `phone` `null` : la montre seule. */
export interface PairText {
  phone: string | null;
  watch: string;
  /** Écart de la montre au téléphone, signé ; `null` si l'un des deux manque. */
  gap: string | null;
  unit: string;
}

/** « +0,8 », « −1,2 », « 0,0 » : le signe, puis la valeur mise en forme. */
const signedText = (value: number, format: (v: number) => string): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${format(Math.abs(value))}`;

/** Lecture de la vitesse des deux appareils, en m/s ; l'écart est celui des deux valeurs telles qu'elles s'affichent. */
export const speedPairText = (phoneMs: number | null, watchMs: number | null, { speed, distance }: WatchUnits): PairText => {
  const inverse = isInverseUnit(speed);
  // Une allure à l'arrêt tend vers l'infini : pas de valeur, comme sur la courbe.
  const shown = (ms: number | null) => (ms === null || (inverse && ms < CHART_PACE_MIN_SPEED_MS) ? null : toDisplaySpeed(ms, speed, distance));
  const [a, b] = [shown(phoneMs), shown(watchMs)];
  const text = (v: number | null) => (v === null ? MISSING : formatSpeedValue(v, speed));
  const decimals = speed === 'ms' ? 2 : 1;
  const gap = a === null || b === null ? null
    : inverse ? signedText(Math.round(b * 60) - Math.round(a * 60), (s) => minutesSeconds(s / 60))
      : signedText(shownGap(b, a, decimals), (v) => formatDecimal(v, decimals));
  // « nds », comme les autres lectures de la voile ; une allure garde son nom entier (« min/km »).
  return { phone: text(a), watch: text(b), gap, unit: inverse ? speedUnitLabel(speed, distance) : SPEED_UNIT_SYMBOL[speed] };
};

/** Lecture du cœur ; `fromWatch` : la FC de la session est celle de la montre, seule. */
export const heartPairText = (phoneBpm: number | null, watchBpm: number | null, fromWatch: boolean): PairText => {
  const text = (v: number | null) => (v === null ? MISSING : String(Math.round(v)));
  return {
    phone: fromWatch ? null : text(phoneBpm),
    watch: text(watchBpm),
    gap: fromWatch || phoneBpm === null || watchBpm === null ? null : signedText(Math.round(watchBpm) - Math.round(phoneBpm), String),
    unit: 'bpm',
  };
};

/** Titre de la bande pour l'écart `index` sur `count` : « 2 sur 3 · 21:32 · La trace, pendant 100 s ». */
export const gapHeading = (index: number, count: number, sinceStartMs: number, title: string): string =>
  `${index + 1} sur ${count} · ${formatMinSecHours(Math.max(0, Math.round(sinceStartMs / 1000)))} · ${title}`;

/**
 * Ce que dit la bande au repos sous la phrase de synthèse ; `null` : rien de plus. `distances` : celles des deux appareils
 * sur toute la sortie, pour une analyse dont « général » n'a pas la tuile « Distance » (voile à seuil, surf) ; sinon la
 * tuile les porte déjà. `coverage` : ce que la montre n'a pas suivi, dit en tête (lot 341). `clipped` : de quel côté elle a
 * tourné hors de la session ; débordant avant seulement, elle a pu s'arrêter plus tôt que le téléphone, et seul son début
 * est dit coupé. La distance au poignet, sur toute sa sortie, est dite une fois.
 */
export const restHint = (
  count: number, clipped: WatchClip | null, wristM: number | null, { distance }: WatchUnits, distances: { phoneM: number; watchM: number } | null = null,
  coverage: CoverageText | null = null,
): string | null => {
  const parts = [
    ...(coverage ? [coverage.text] : []),
    ...(distances ? [`Distance : téléphone ${formatDistance(distances.phoneM, distance)}, montre ${formatDistance(distances.watchM, distance)}${
      wristM !== null && !clipped ? `, au poignet ${formatDistance(wristM, distance)}` : ''}.`] : []),
    ...(count > 0 ? [`${count} ${count > 1 ? 'endroits' : 'endroit'} à regarder : ${count > 1 ? 'les flèches y mènent' : 'la flèche y mène'}.`] : []),
    // « a continué … de plus » dit déjà la même chose, sauf la distance au poignet.
    ...(clipped && !coverage?.continued ? [`La montre a tourné ${clipped === 'avant' ? 'avant' : 'hors de'} la session : ses chiffres ${
      clipped === 'avant' ? 'commencent' : "s'arrêtent"} au même moment que ceux du téléphone${
      wristM !== null ? `, sauf la distance au poignet (${formatDistance(wristM, distance)}), sur toute sa sortie` : ''}.`] : []),
    ...(clipped && coverage?.continued && wristM !== null
      ? [`Au poignet, la montre affichait ${formatDistance(wristM, distance)}, sur toute sa sortie.`] : []),
  ];
  return parts.length > 0 ? parts.join(' ') : null;
};
