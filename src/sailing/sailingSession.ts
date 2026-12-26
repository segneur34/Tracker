import { normalizeDeg } from '../core/angles';
import type { FlightSpan } from '../core/pumping';
import { buildCumulativeTrack } from '../core/sessionStats';
import type { SpeedRangeMs } from '../core/speedGradient';
import { getSportProfile, hasActiveThreshold, type SportProfile } from '../core/sportProfiles';
import type { CumulativeTrack, SportType, TrackPoint } from '../core/types';
import { msToKnots } from '../core/units';
import {
  WIND_LOCAL_MAX_GAP_MIN,
  classifyManeuvers,
  estimateWind,
  prepareManeuverDetection,
  windSamplesFrom,
  type ManeuverDetection,
  type ManeuverStats,
} from './maneuvers';
import { trackToPointData, type PointData } from './pointData';
import {
  calculateVmgStats,
  calculateWindStats,
  summarizeManeuvers,
  vmgManeuverSpans,
  vmgSeries,
  withWindAt,
  withoutWindAt,
  type ManeuverSummary,
  type VmgStats,
  type WindStats,
  type WindStatsData,
} from './sailingAnalytics';
import { sessionManeuverThresholds, suggestSpeedRangeMs } from './sailingConfig';
import { buildSailingSessionStats, computeSailingTops, sailingActivityMask, sailingFlights, sailingRatioMask } from './sailingStats';
import type { SessionStats } from './types';
import { buildWindTimeline, polarExcludedPoints, prepareWindPolar, speedPolar, type PolarBin, type PolarManeuver, type WindEstimate, type WindPolarStage } from './wind';

/**
 * Analyse d'une session à voile, hors React : la chaîne de `useSailingSession`
 * (seuils, statistiques, vols, vent, manœuvres, VMG, polaire), en fonction
 * pure. Le hook l'appelle par ses trois étapes, chacune sous son `useMemo`,
 * pour que bouger le seuil ne refasse pas ce qui n'en dépend pas, et changer
 * le vent saisi ne refasse ni les statistiques ni l'estimation :
 *
 * 1. `prepareSailingTrack` : ce qui ne dépend que de la trace et de son allure
 *    (vue en nœuds, tops, masque du ratio, bornes de couleur suggérées, seuils
 *    de manœuvre accordés à l'allure, détection des virages, étage polaire du
 *    vent) ;
 * 2. `analyzeSailingAtThreshold` : ce qui dépend du seuil d'activité (masque
 *    d'activité, statistiques, vols, estimation du vent) ;
 * 3. `analyzeSailingWind` : ce qui dépend du vent retenu et du seuil
 *    (manœuvres en deux passes, résumé, variations du vent, VMG) ; et à part,
 *    `sailingPolarGraph`, la polaire, qui ne dépend que du vent retenu : le
 *    seuil qui bouge ne la refait pas.
 *
 * Depuis le lot 235, le calcul en arrière-plan les enchaîne par
 * `runSailingAnalysis` (`library/analysisStore.ts`), chaque étape gardée à
 * part, au seuil déjà résolu (`resolveSailingThresholds`) ; la lecture de la
 * fiche (seuil de l'activité qu'elle porte, `library/`) reste au hook. Il rend
 * à la page `sailingAnalysisResult`, qu'elle relit par `sailingAnalysisShown`.
 * Le résumé de la fiche n'en prend que le vent et les manœuvres
 * (`sailingWindAndManeuvers`), par les mêmes fonctions.
 * Les tests enchaînent les mêmes étapes, seuils résolus compris, par
 * `analyzeSailingSession` (`test/sailing.fixture.ts`, lot 253).
 */

/** Ce dont dépend la préparation d'une trace : son calcul et son allure. */
export interface SailingTrackInput {
  sport: SportType;
  /** Profil du calcul ; celui de `sport` par défaut. */
  profile?: SportProfile;
  /** Allure de la session, en m/s (`core/sessionSpeed.ts`), déduite ou imposée. */
  referenceSpeedMs: number;
  /** Distance et temps cumulés de la trace ; `buildCumulativeTrack` par défaut. */
  cumulative?: CumulativeTrack;
}

/** Ce que le vent et les manœuvres lisent d'une trace : seul préparé pour le résumé de la fiche (`sailingWindAndManeuvers`). */
interface PreparedSailingWind {
  profile: SportProfile;
  /** Allure de la session, en nœuds. */
  referenceSpeedKn: number;
  /** Vue en nœuds de la trace, attendue par les analyses voile (règle 5). */
  trackData: PointData[];
  /** Seuils de manœuvre accordés à l'allure de la session (règle 4). */
  maneuverThresholds: { minEntrySpeedKn: number; polarMinSpeedKn: number };
  /** Détection des virages, une fois par trace ; `null` sur une trace vide. */
  detection: ManeuverDetection | null;
  /** Étage polaire du vent, une fois par trace ; `null` sur une trace vide. */
  polarStage: WindPolarStage | null;
}

export interface PreparedSailingTrack extends PreparedSailingWind {
  /** Trace en unités SI, après `computeKinematics`. */
  track: TrackPoint[];
  cumulative: CumulativeTrack;
  sport: SportType;
  tops: SessionStats['tops'];
  /** Masque du dénominateur du ratio de vol ; aucun en bateau. */
  ratioMask: boolean[] | undefined;
  /** Bornes de couleur suggérées à partir de l'allure de la session et du pic de vitesse. */
  suggestedSpeedRangeMs: SpeedRangeMs;
}

/**
 * Préparation du vent et des manœuvres. Une vitesse d'entrée de 4 nœuds est une
 * valeur de wingfoil : sur une session de planche qui navigue à 4,4 nœuds, elle
 * écarterait tous les demi-tours, d'où les seuils de manœuvre accordés à
 * l'allure. Les virages qui orientent l'axe du vent sont lus à la vitesse
 * d'entrée de la détection (HISTORIQUE, point 267).
 */
const prepareSailingWind = (track: TrackPoint[], input: SailingTrackInput): PreparedSailingWind => {
  const { sport } = input;
  const profile = input.profile ?? getSportProfile(sport);
  const referenceSpeedKn = msToKnots(input.referenceSpeedMs);
  const trackData = trackToPointData(track);
  const maneuverThresholds = sessionManeuverThresholds(sport, referenceSpeedKn);
  const { minEntrySpeedKn, polarMinSpeedKn } = maneuverThresholds;
  /** Plancher d'arrêt du support : un cap lu plus lentement n'est que du bruit. */
  const stillSpeedKn = profile.stillThreshold;
  const detection = trackData.length > 0 ? prepareManeuverDetection(trackData, { minEntrySpeedKn, stillSpeedKn }) : null;
  return {
    profile,
    referenceSpeedKn,
    trackData,
    maneuverThresholds,
    detection,
    // Les virages qui orientent le vent, aux réglages de la détection (lot 253) : vus des deux côtés ou d'aucun.
    polarStage: detection ? prepareWindPolar(trackData, polarMinSpeedKn, detection.settings) : null,
  };
};

/** Étape 1 : ce qui ne dépend pas du seuil d'activité. */
export const prepareSailingTrack = (track: TrackPoint[], input: SailingTrackInput): PreparedSailingTrack => {
  const { sport } = input;
  const cumulative = input.cumulative ?? buildCumulativeTrack(track);
  const wind = prepareSailingWind(track, input);
  return {
    ...wind,
    track,
    cumulative,
    sport,
    tops: computeSailingTops(track, cumulative, wind.profile),
    ratioMask: sailingRatioMask(track, wind.profile),
    suggestedSpeedRangeMs: suggestSpeedRangeMs(sport, wind.referenceSpeedKn, track, cumulative),
  };
};

/** Estimation du vent au seuil d'activité, et les seuils qui classent les manœuvres. */
interface SailingWindEstimation {
  /** Seuil d'activité des calculs, en nœuds. */
  computeThresholdKn: number;
  /** Seuil de vol des manœuvres : le même, `undefined` sans seuil (bateau). */
  flightThresholdKn: number | undefined;
  /** `null` sur une trace vide. */
  windEstimate: WindEstimate | null;
}

const estimateSailingWind = (prepared: PreparedSailingWind, computeThresholdKn: number): SailingWindEstimation => {
  const { profile, trackData, detection, polarStage, maneuverThresholds } = prepared;
  const flightThresholdKn = hasActiveThreshold(profile) ? computeThresholdKn : undefined;
  const windEstimate =
    detection && polarStage
      ? estimateWind(trackData, {
          minSpeedKn: maneuverThresholds.polarMinSpeedKn,
          successThresholdKn: computeThresholdKn,
          minEntrySpeedKn: maneuverThresholds.minEntrySpeedKn,
          flightThresholdKn,
          stillSpeedKn: profile.stillThreshold,
          detection,
          polarStage,
        })
      : null;
  return { computeThresholdKn, flightThresholdKn, windEstimate };
};

export interface SailingThresholdAnalysis extends SailingWindEstimation {
  activityMask: boolean[];
  /** `null` sur une trace vide. */
  stats: SessionStats | null;
  /** Vols au seuil d'activité (pumping sur foil) ; vide si le calcul ne mesure pas le pumping. */
  flights: FlightSpan[];
}

/**
 * Étape 2 : ce qui dépend du seuil d'activité. Le seuil reclasse les
 * manœuvres candidates du vent : c'est le prix d'une seule notion de
 * « réussite » dans toute l'application, la même pour l'estimation que pour
 * les manœuvres affichées.
 */
export const analyzeSailingAtThreshold = (prepared: PreparedSailingTrack, computeThresholdKn: number): SailingThresholdAnalysis => {
  const { track, cumulative, sport, profile, tops, ratioMask } = prepared;
  const activityMask = sailingActivityMask(track, profile, computeThresholdKn);
  const stats = buildSailingSessionStats(track, { sport, activeThresholdKn: computeThresholdKn, cumulative, tops, activityMask, ratioMask });
  const minFlightS = profile.pump?.minFlightS ?? null;
  const flights = minFlightS === null ? [] : sailingFlights(track, cumulative, profile, computeThresholdKn, minFlightS, activityMask);
  return { ...estimateSailingWind(prepared, computeThresholdKn), activityMask, stats, flights };
};

export interface SailingWindAnalysis {
  /** Direction estimée, fiable ou non ; `null` sur une trace vide. */
  autoWind: number | null;
  /** Vent global retenu : saisi, sinon l'estimation fiable, sinon `null`. */
  currentWindValue: number | null;
  /** Vrai quand l'utilisateur doit saisir le vent pour débloquer les analyses. */
  windInputRequired: boolean;
  maneuverStats: ManeuverStats | null;
  maneuverSummary: ManeuverSummary;
  windStats: WindStats | null;
  vmgStats: VmgStats | null;
  /** Courbe de la VMG, en nœuds par point de la trace (`vmgSeries` de `sailingAnalytics`) ; vide sans vent. */
  vmgSeries: (number | null)[];
}

/**
 * Vent global retenu : le vent saisi s'il y en a un (ramené dans [0 ; 360[),
 * sinon l'estimation si elle est fiable, sinon `null`. La page le lit aussi
 * pour montrer le vent tout de suite (`useSailingSession`, `shownWind`), sans
 * attendre le calcul en arrière-plan : un vent saisi ne dépend pas de
 * l'analyse, et l'estimation ne dépend que du seuil.
 */
export const retainedWind = (
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null,
  windEstimate: WindEstimate | null
): number | null => (windDeg === null ? null : normalizeDeg(windDeg)) ?? (windEstimate && windEstimate.reliable ? windEstimate.direction : null);

/** Vent retenu d'une session et ses manœuvres classées, `null` sans vent retenu. */
export interface SailingWindManeuvers {
  currentWindValue: number | null;
  maneuverStats: ManeuverStats | null;
}

/** Vent retenu et manœuvres classées dessus, en deux passes : les mêmes pour l'analyse et pour le résumé de la fiche. */
const classifyAtRetainedWind = (
  { detection }: PreparedSailingWind,
  { windEstimate, computeThresholdKn, flightThresholdKn }: SailingWindEstimation,
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null
): SailingWindManeuvers => {
  const currentWindValue = retainedWind(windDeg, windEstimate);
  if (!detection || currentWindValue === null) return { currentWindValue, maneuverStats: null };
  const options = { successThresholdKn: computeThresholdKn, flightThresholdKn };
  // Deux passes : la première classe avec le vent global, la seconde avec
  // le vent local interpolé entre les manœuvres de la première, pour rester
  // juste quand le vent a tourné au cours de la session.
  const firstPass = classifyManeuvers(detection, currentWindValue, options);
  const timeline = buildWindTimeline(
    windSamplesFrom(firstPass).map((m) => ({ timeMs: m.timeMs, direction: m.localWind })),
    currentWindValue,
    WIND_LOCAL_MAX_GAP_MIN * 60 * 1000
  );
  // Les chutes en plein virage ne se comptent qu'ici, une fois le vent connu : elles ne le lisent pas.
  return { currentWindValue, maneuverStats: classifyManeuvers(detection, timeline, { ...options, countFalls: true }) };
};

/**
 * Vent retenu et manœuvres d'une session, seuls : ce que le résumé de la fiche
 * en garde (`library/summary.ts`). Les étapes de l'analyse, sans ses
 * statistiques, ses tops, sa VMG, sa polaire ni ses couleurs.
 */
export const sailingWindAndManeuvers = (
  track: TrackPoint[],
  input: SailingTrackInput,
  /** Seuil des calculs, en nœuds, déjà résolu (`resolveSailingThresholds`). */
  computeThresholdKn: number,
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null
): SailingWindManeuvers => {
  const prepared = prepareSailingWind(track, input);
  return classifyAtRetainedWind(prepared, estimateSailingWind(prepared, computeThresholdKn), windDeg);
};

/**
 * Étape 3 : ce qui dépend du vent retenu. Sans vent saisi ni estimation
 * fiable, les analyses qui en dépendent sont suspendues plutôt que calculées
 * sur une direction fausse.
 */
export const analyzeSailingWind = (
  prepared: PreparedSailingTrack,
  atThreshold: SailingThresholdAnalysis,
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null
): SailingWindAnalysis => {
  const { trackData } = prepared;
  const { windEstimate, computeThresholdKn } = atThreshold;
  const { currentWindValue, maneuverStats } = classifyAtRetainedWind(prepared, atThreshold, windDeg);

  // Variations du vent, mesurées aux manœuvres : la source retenue, la plus juste pour les angles.
  const windStats = calculateWindStats(maneuverStats, currentWindValue);
  // Vent de référence de la VMG : celui de la courbe quand il existe, le vent global sinon.
  const windAt = windStats?.windAt ?? currentWindValue;
  // Les manœuvres, tous types confondus, sont écartées des chiffres et de la courbe de la VMG.
  const maneuvers = vmgManeuverSpans(maneuverStats?.locations ?? []);
  const vmgOptions = { minSpeedKn: computeThresholdKn, maneuvers };

  return {
    autoWind: windEstimate?.direction ?? null,
    currentWindValue,
    windInputRequired: trackData.length > 0 && currentWindValue === null,
    maneuverStats,
    maneuverSummary: summarizeManeuvers(maneuverStats),
    windStats,
    vmgStats: calculateVmgStats(trackData, windAt, vmgOptions),
    vmgSeries: vmgSeries(trackData, windAt, vmgOptions),
  };
};

/**
 * Polaire des vitesses par angle au vent retenu, vide sans vent. Au seuil
 * accordé à l'allure de la session (règle 4), le même que celui de
 * l'estimation du vent : sur une trace lente, le seuil fixe du profil laissait
 * le radar presque vide. Le seuil d'activité ne la touche que par les manœuvres
 * classées, dont les virements éclairs sont écartés (`polarExcludedPoints`).
 */
export const sailingPolarGraph = (
  prepared: PreparedSailingTrack,
  currentWindValue: number | null,
  maneuvers: readonly PolarManeuver[] = []
): PolarBin[] =>
  prepared.trackData.length > 0 && currentWindValue !== null
    ? speedPolar(prepared.trackData, currentWindValue, prepared.maneuverThresholds.polarMinSpeedKn, polarExcludedPoints(prepared.trackData, maneuvers, currentWindValue))
    : [];

/** Les étapes d'une analyse de session à voile, dans l'ordre où elles s'enchaînent. */
export interface SailingAnalysisStages {
  prepared: PreparedSailingTrack;
  atThreshold: SailingThresholdAnalysis;
  wind: SailingWindAnalysis;
  /** Polaire au vent retenu (`sailingPolarGraph`), refaite avec le vent. */
  polarGraphData: PolarBin[];
}

/**
 * Analyse d'une session à voile, étapes enchaînées comme le hook avant le
 * lot 235 : mêmes fonctions, mêmes arguments, au seuil des
 * calculs déjà résolu (règle 4 : la mise à l'échelle du seuil reste à
 * l'appelant). Une étape donnée dans `reuse` est reprise telle quelle : c'est à
 * l'appelant de ne la donner que si ses entrées n'ont pas changé, avec les
 * étapes dont elle découle (l'étape au seuil avec sa préparation, le vent et la
 * polaire avec les deux).
 */
export const runSailingAnalysis = (
  track: TrackPoint[],
  input: SailingTrackInput,
  computeThresholdKn: number,
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null,
  reuse: Partial<SailingAnalysisStages> = {}
): SailingAnalysisStages => {
  const prepared = reuse.prepared ?? prepareSailingTrack(track, input);
  const atThreshold = reuse.atThreshold ?? analyzeSailingAtThreshold(prepared, computeThresholdKn);
  const wind = reuse.wind ?? analyzeSailingWind(prepared, atThreshold, windDeg);
  const polarGraphData = reuse.polarGraphData ?? sailingPolarGraph(prepared, wind.currentWindValue, wind.maneuverStats?.locations);
  return { prepared, atThreshold, wind, polarGraphData };
};

/**
 * Ce qu'une analyse de session à voile rend à la page (lot 235) : sans
 * fonction, et sans grand tableau par point qu'elle a déjà ou ne lit pas.
 * Restent dans le calcul : la trace (la page l'a reçue de `prepare`), sa vue
 * en nœuds (`trackToPointData`, refaite par la page), les tops à part (ils
 * sont dans les statistiques), les masques d'activité et du ratio, la
 * détection des virages et l'étage polaire du vent, qui portent des
 * fonctions. Les variations du vent viennent sans leur `windAt`, et le résumé
 * des manœuvres n'en vient pas : la page les rebâtit (`sailingAnalysisShown`).
 */
export interface SailingAnalysisResult {
  /** Bornes de couleur suggérées à partir de l'allure de la session et du pic de vitesse. */
  suggestedSpeedRangeMs: SpeedRangeMs;
  /** Seuils de manœuvre accordés à l'allure de la session (règle 4). */
  maneuverThresholds: { minEntrySpeedKn: number; polarMinSpeedKn: number };
  computeThresholdKn: number;
  flightThresholdKn: number | undefined;
  stats: SessionStats | null;
  flights: FlightSpan[];
  windEstimate: WindEstimate | null;
  autoWind: number | null;
  currentWindValue: number | null;
  windInputRequired: boolean;
  maneuverStats: ManeuverStats | null;
  windStats: WindStatsData | null;
  vmgStats: VmgStats | null;
  vmgSeries: (number | null)[];
  polarGraphData: PolarBin[];
}

/** Ce qui, des étapes d'une analyse, revient à la page (`SailingAnalysisResult`) : les mêmes objets, rien de recalculé. */
export const sailingAnalysisResult = ({ prepared, atThreshold, wind, polarGraphData }: SailingAnalysisStages): SailingAnalysisResult => ({
  suggestedSpeedRangeMs: prepared.suggestedSpeedRangeMs,
  maneuverThresholds: prepared.maneuverThresholds,
  computeThresholdKn: atThreshold.computeThresholdKn,
  flightThresholdKn: atThreshold.flightThresholdKn,
  stats: atThreshold.stats,
  flights: atThreshold.flights,
  windEstimate: atThreshold.windEstimate,
  autoWind: wind.autoWind,
  currentWindValue: wind.currentWindValue,
  windInputRequired: wind.windInputRequired,
  maneuverStats: wind.maneuverStats,
  windStats: wind.windStats ? withoutWindAt(wind.windStats) : null,
  vmgStats: wind.vmgStats,
  vmgSeries: wind.vmgSeries,
  polarGraphData,
});

/** L'analyse telle que la page la lit : le résultat du calcul, avec ce qui en a été ôté rebâti. */
export type SailingAnalysisShown = Omit<SailingAnalysisResult, 'windStats'> & {
  windStats: WindStats | null;
  maneuverSummary: ManeuverSummary;
};

/**
 * Rebâtit, côté page, ce que le calcul en arrière-plan n'a pas rendu : la
 * fonction du vent (`withWindAt`) et le résumé des manœuvres
 * (`summarizeManeuvers` sur les manœuvres rendues). Mêmes fonctions et mêmes
 * entrées que la chaîne en ligne : mêmes valeurs.
 */
export const sailingAnalysisShown = (result: SailingAnalysisResult): SailingAnalysisShown => ({
  ...result,
  windStats: result.windStats ? withWindAt(result.windStats, result.currentWindValue) : null,
  maneuverSummary: summarizeManeuvers(result.maneuverStats),
});
