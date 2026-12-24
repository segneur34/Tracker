import { useSyncExternalStore } from 'react';
import type { Activity } from '../core/activities';
import { errorMessage } from '../core/basics';
import { scalesFiltersToSession } from '../core/sessionSpeed';
import { defaultActiveThresholdOf, getSportProfile, hasPositions, isSilentSport, sportFamily, sportTreatment, usesMarkCourse } from '../core/sportProfiles';
import { METERS_PER_DISTANCE_UNIT, msToKnots } from '../core/units';
import { REFERENCE_RIDER_KG, cyclingEnergyParams } from '../cycling/energy';
import type { LocationFix } from '../platform/location';
import { createFollowCursor, type FollowCursor, type FollowProgress, type FollowedTrace } from '../recording/followedTrace';
import {
  EMPTY_LIVE_STATS, LIVE_STATS_DEFAULTS, computeLiveStats, createLiveStatsMemory, heartOnlyLiveStats, liveReferenceSpeedMs, steadyFilterReferenceMs, usesActiveAverage,
  type LiveEnergySetup, type LiveStats, type LiveStatsMemory, type LiveStatsOptions,
} from '../recording/liveStats';
import { runningEnergyParams, walkingEnergyParams } from '../running/energy';
import { resolveSailingThresholds } from '../sailing/sailingConfig';
import { getFollowedTrace, subscribeToFollowedTrace } from './useFollowedTrace';
import { getLiveHeartSegments, getLiveSegments, getRecorderState, subscribeToRecorder } from './useRecorder';
import { readRunnerProfile } from './useRunnerProfile';
import { effectiveBikeSetup, effectiveDistanceUnit, effectiveEnergyModel, effectiveFoil, effectiveThresholdOverride } from './useSportSettings';
import { createListeners } from './createStore';

/**
 * Trace et statistiques de l'enregistrement en cours, hors des composants
 * comme l'enregistreur : la page Enregistrer les affiche, la notification de
 * l'enregistrement les reprend écran éteint, sans calcul en double.
 *
 * Recalculées à l'arrivée des positions, par l'état de l'enregistreur qui les
 * garde (`subscribeToRecorder`, seule boucle sûre écran éteint), une fois la
 * position comptée, au plus toutes les `PAGE_REFRESH_MS` quand une page les lit,
 * toutes les `BACKGROUND_REFRESH_MS` sinon : une longue trace coûte, et
 * l'enregistreur n'en porte pas le coût. Une page qui regarde a en plus un
 * dernier calcul différé, pour ne pas rester sur un état vieux de quelques
 * secondes quand les positions s'arrêtent (pause manuelle, fin d'un rejeu).
 *
 * Le « dernier kilomètre » (ou mille) suit l'unité de distance de l'activité ;
 * la puissance et l'énergie (course, vélo), le modèle de l'analyse ; la moyenne
 * active (voile, surf), le seuil de l'analyse. En dehors d'un parcours de voile,
 * l'avancement sur la trace suivie est calculé ici.
 * Sans position (muscu), la FC moyenne seule, sur les mesures de la ceinture
 * (`heartOnlyLiveStats`) : aucun calcul GPS. Une session silencieuse (FC de
 * nuit, lot 213) n'est recalculée qu'au plus toutes les `SILENT_REFRESH_MS`.
 */

/** Intervalle minimal entre deux recalculs quand une page regarde, en temps réel. */
const PAGE_REFRESH_MS = 2000;
/** Intervalle minimal entre deux recalculs sans page, pour la notification. */
const BACKGROUND_REFRESH_MS = 5000;
/**
 * Intervalle minimal entre deux recalculs d'une session silencieuse (FC de nuit, lot 213, `isSilentSport`), page
 * ouverte ou non : sa FC moyenne relit toutes les mesures depuis le départ, 36 000 en 10 h à 1 Hz ; espacé ainsi, ce
 * coût reste petit toute la nuit. La FC du moment et la durée ne viennent pas d'ici : elles suivent chaque mesure.
 */
const SILENT_REFRESH_MS = 30_000;
/** Intervalle minimal entre deux mesures de l'allure de la session, qui sert en voile au seuil suggéré et aux filtres de la vitesse. */
const REFERENCE_REFRESH_MS = 60_000;

export interface LiveRecording {
  segments: LocationFix[][];
  stats: LiveStats;
  /** Instant du dernier calcul, en ms ; `null` avant le premier. */
  updatedMs: number | null;
  /**
   * Avancement sur la trace suivie, hors parcours de voile (compté par
   * balises, `useMarkGuide`) ; `null` sans trace ou avant de l'avoir rejointe.
   */
  progress: FollowProgress | null;
}

const EMPTY: LiveRecording = { segments: [], stats: EMPTY_LIVE_STATS, updatedMs: null, progress: null };

/** Modèle de la puissance et de l'énergie en direct, celui de l'analyse ; aucun en voile ni en surf. */
const liveEnergySetup = (activity: Activity): LiveEnergySetup | undefined => {
  const treatment = sportTreatment(activity.base);
  const runner = readRunnerProfile();
  if (treatment === 'course') {
    const params = effectiveEnergyModel(activity) === 'marche'
      ? walkingEnergyParams(runner.economyMlKgKm, runner.weightKg)
      : runningEnergyParams(runner.economyMlKgKm);
    return { family: treatment, params, massKg: runner.weightKg };
  }
  if (treatment === 'velo') {
    const { bikeType, bikeKg } = effectiveBikeSetup(activity);
    return { family: treatment, params: cyclingEnergyParams(bikeType, bikeKg, runner.weightKg ?? REFERENCE_RIDER_KG) };
  }
  return undefined;
};

/**
 * Options du calcul du direct pour une activité : celles par défaut, le
 * « dernier kilomètre » (ou mille) dans son unité de distance, et le modèle
 * d'énergie de l'analyse. Les libellés du direct les reprennent.
 */
export const liveStatsOptionsFor = (activity: Activity): LiveStatsOptions => ({
  ...LIVE_STATS_DEFAULTS,
  lastDistanceM: METERS_PER_DISTANCE_UNIT[effectiveDistanceUnit(activity)],
  energy: liveEnergySetup(activity),
  activeAverage: usesActiveAverage(getSportProfile(activity.base)),
});

/** Trace suivie dont l'avancement se compte le long d'elle : pas un parcours à balises (voile, surf). */
const tracedAlong = (trace: FollowedTrace | null, activity: Activity): FollowedTrace | null =>
  trace && !(trace.marks && usesMarkCourse(sportFamily(activity.base))) ? trace : null;

let live: LiveRecording = EMPTY;
/** Ce qui a servi au dernier calcul : rien de neuf, pas de recalcul. */
let computedFor: { pointCount: number; activity: Activity; trace: FollowedTrace | null } | null = null;
/**
 * Mémoire du direct de la session en cours (segments fermés calculés une fois, cinématique reprise) et curseur
 * sur la trace suivie, qui ne relit que les positions nouvelles (27/10) ; jetés au retour au repos.
 */
let memory: LiveStatsMemory = createLiveStatsMemory();
let follow: { trace: FollowedTrace; cursor: FollowCursor } | null = null;
/** Allure de la session en cours : la dernière mesurée (`ms`) et celle des filtres (`filterMs`, `steadyFilterReferenceMs`) ; jetée au retour au repos. */
let reference: { atMs: number; ms: number; filterMs: number } | null = null;
let lastRunMs = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Pages qui lisent le direct (`useLiveRecording`). */
const pageListeners = createListeners();
/** Abonnés hors React (notification), qui ne pressent pas le rythme. */
// Un abonné en échec n'arrête pas le direct.
const backgroundListeners = createListeners({ safe: true });

const publish = () => {
  pageListeners.notify();
  backgroundListeners.notify();
};

const clearTimer = () => {
  if (timer !== null) clearTimeout(timer);
  timer = null;
};

/** Revient au direct vide, et le dit s'il ne l'était pas. */
const reset = () => {
  clearTimer();
  computedFor = null;
  memory = createLiveStatsMemory();
  follow = null;
  reference = null;
  if (live === EMPTY) return;
  live = EMPTY;
  publish();
};

/**
 * Allure de la session en cours en voile, seule à y accorder ses réglages (règle 4), mesurée au plus toutes les
 * `REFERENCE_REFRESH_MS`, que l'activité ait son seuil ou non ; `null` ailleurs.
 */
const measuredReference = (activity: Activity, segments: LocationFix[][]): { ms: number; filterMs: number } | null => {
  const profile = getSportProfile(activity.base);
  if (!scalesFiltersToSession(profile)) return null;
  if (reference === null || lastRunMs - reference.atMs >= REFERENCE_REFRESH_MS) {
    const ms = liveReferenceSpeedMs(segments, profile.maxGapS);
    reference = { atMs: lastRunMs, ms, filterMs: steadyFilterReferenceMs(reference?.filterMs ?? null, ms, LIVE_STATS_DEFAULTS.filterReferenceTolerance) };
  }
  return reference;
};

/**
 * Seuil de la moyenne active du direct, comme l'analyse d'une session qui n'a
 * pas encore le sien : celui de l'activité, réglé ou pré-réglé ; à défaut, en
 * surf celui du calcul selon le foil, en voile la suggestion selon l'allure
 * (`referenceMs`, règle 4). `undefined` quand le direct n'a pas de moyenne active.
 */
const liveActiveThreshold = (activity: Activity, referenceMs: number): number | undefined => {
  const profile = getSportProfile(activity.base);
  if (!usesActiveAverage(profile)) return undefined;
  const own = effectiveThresholdOverride(activity);
  if (own !== undefined) return own;
  if (sportTreatment(activity.base) === 'surf') return defaultActiveThresholdOf(profile, effectiveFoil(activity) ?? false);
  return resolveSailingThresholds(profile, null, null, msToKnots(referenceMs)).activeKn;
};

const compute = () => {
  const { status, activity, stats } = getRecorderState();
  if (status === 'idle' || activity === null) return;
  // Avant la première position, rien à calculer.
  if (stats.pointCount === 0) {
    reset();
    return;
  }
  const trace = getFollowedTrace();
  if (computedFor && computedFor.pointCount === stats.pointCount && computedFor.activity === activity && computedFor.trace === trace) return;
  computedFor = { pointCount: stats.pointCount, activity, trace };
  lastRunMs = Date.now();
  let next: LiveRecording;
  try {
    if (!hasPositions(activity.base)) {
      next = { segments: [], stats: heartOnlyLiveStats(getLiveHeartSegments(), getSportProfile(activity.base).heartRate), updatedMs: lastRunMs, progress: null };
    } else {
      const segments = getLiveSegments();
      const pace = measuredReference(activity, segments);
      const options: LiveStatsOptions = {
        ...liveStatsOptionsFor(activity), activeThreshold: liveActiveThreshold(activity, pace?.ms ?? 0), filterReferenceMs: pace?.filterMs,
      };
      const computed = computeLiveStats(segments, getSportProfile(activity.base), options, memory);
      const along = tracedAlong(trace, activity);
      if (along && follow?.trace !== along) follow = { trace: along, cursor: createFollowCursor(along) };
      next = { segments, stats: computed, updatedMs: lastRunMs, progress: along ? follow!.cursor.progress(segments) : null };
    }
  } catch (err) {
    // Appelé pendant la publication d'un état de l'enregistreur : une erreur ne remonte pas jusqu'à lui (lot 232). Les
    // derniers chiffres restent affichés ; mémoire et curseur, peut-être à moitié mis à jour, repartent de zéro au
    // calcul suivant.
    console.warn(`[direct] calcul impossible, derniers chiffres gardés : ${errorMessage(err, 'erreur inconnue')}`);
    memory = createLiveStatsMemory();
    follow = null;
    return;
  }
  live = next;
  publish();
};

/** Recalcule dès que le rythme le permet ; sans page, une position plus tardive s'en chargera. */
const request = () => {
  const { status, activity } = getRecorderState();
  if (status === 'idle' || activity === null) {
    reset();
    return;
  }
  const refreshMs = isSilentSport(activity.base) ? SILENT_REFRESH_MS : pageListeners.size() > 0 ? PAGE_REFRESH_MS : BACKGROUND_REFRESH_MS;
  const waitMs = Math.max(0, refreshMs - (Date.now() - lastRunMs));
  if (waitMs === 0) {
    // Écran éteint, le différé ne part plus : l'attendre figerait le direct et la notification jusqu'au retour de la page.
    clearTimer();
    compute();
  } else if (timer === null && pageListeners.size() > 0) {
    timer = setTimeout(() => {
      timer = null;
      compute();
    }, waitMs);
  }
};

let started = false;

/** Branche le direct sur l'enregistreur ; à appeler une fois au démarrage de l'application. */
export const startLiveRecording = (): void => {
  if (started) return;
  started = true;
  subscribeToRecorder(request);
  subscribeToFollowedTrace(request);
  request();
};

/** Trace et statistiques du moment, hors React. */
export const getLiveRecording = (): LiveRecording => live;

/** Chaque recalcul, hors React ; sans effet sur le rythme. Rend le désabonnement. */
export const subscribeToLiveRecording = (listener: () => void): (() => void) => backgroundListeners.subscribe(listener);

const subscribe = (listener: () => void) => {
  const unsubscribe = pageListeners.subscribe(listener);
  // Une page qui arrive passe au rythme rapide.
  queueMicrotask(request);
  return unsubscribe;
};

/** Trace et statistiques de l'enregistrement en cours, pour une page ; vides au repos. */
export const useLiveRecording = (): LiveRecording => useSyncExternalStore(subscribe, () => live);
