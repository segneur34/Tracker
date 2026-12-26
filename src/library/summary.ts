import { normalizeDeg } from '../core/angles';
import { roundTo } from '../core/basics';
import { computeElevationStats } from '../core/elevation';
import { heartRateHistogram, heartRateStats, heldMaxBpm, smoothHeartRate, type HeartRatePoint } from '../core/heartRate';
import { activeDurationS, heartRatePointsFrom } from '../core/heartRateSession';
import { computeKinematics } from '../core/kinematics';
import { kinematicsOptionsOf, referenceSpeedMs, samplingIntervalS, scalesFiltersToSession } from '../core/sessionSpeed';
import {
  MIN_ELEVATION_COVERAGE,
  buildCumulativeTrack,
  computeActiveDistanceM,
  computeActiveTimeMs,
  inMotionMask,
  thresholdActivityMask,
} from '../core/sessionStats';
import { computeGrades } from '../land/grade';
import { bestWindowSpeedMs, computeAllTopSegments, computeTopSegments } from '../core/topSegments';
import {
  SAILING_SPORTS,
  UNCLASSIFIED_PROFILE,
  defaultActiveThresholdOf,
  getSportProfile,
  sportTreatment,
  type ElevationProfile,
  type HeartRateProfile,
} from '../core/sportProfiles';
import type { CumulativeTrack, RawTrackPoint, SportType, TimedTrackPoint, TrackPoint } from '../core/types';
import type { SessionHrSource } from '../core/watchHeartRate';
import type { BikeType, IntervalSeries } from '../core/domainTypes';
import { computeCyclingEnergy, cyclingEnergyParams } from '../cycling/energy';
import { applyTerrainElevation, type TerrainSamples } from '../land/terrainElevation';
import { msToKnots } from '../core/units';
import { resolveSailingThresholds } from '../sailing/sailingConfig';
import { sailingWindAndManeuvers, type SailingWindManeuvers } from '../sailing/sailingSession';
import { runSurfSession, surfProfileOf } from '../surfing/surfSession';
import { FITNESS_TESTS, type SessionTest } from '../recording/fitnessTest';
import { NIGHT_HR_TEST } from '../recording/nightHrTest';
import { nightHrResults } from '../core/nightHeartRate';
import { effortTestResults, fitnessTestResults, summaryOfEffort, summaryOfTest, type SummaryTest } from '../running/fitnessTestResults';
import {
  SUMMARY_CALC_VERSION, type SessionSummary, type SummaryAerobic, type SummaryBests, type SummaryCadence, type SummaryHeartRate,
  type SummaryNight,
} from './record';
import { analyzeCadence, sessionCadence, type CadenceDetection } from '../running/cadence';
import { summaryPoint } from './sessionPlace';
import { sailingSealOf } from './summarySeals';
import { VO2_RULES, aerobicBins, flatBests, flatEquivalentCum, repSpansS, vo2ReadingOf } from './vo2Summary';

/**
 * Résumé d'une session pour la bibliothèque : ce que la liste affiche sans
 * relire la trace.
 *
 * Le calcul reprend celui du module qui analysera la session, pour que la
 * liste et l'analyse donnent les mêmes chiffres :
 * - en voile, filtres et seuil d'activité accordés à l'allure de la session
 *   (`useSailingSession`, règle 4), sauf surcharge de l'utilisateur ; vent
 *   retenu et manœuvres par les fonctions de l'analyse (`sailingWindAndManeuvers`) ;
 * - en course, filtres et seuil du profil, sauf surcharge ;
 * - en surf, les vagues de la page d'analyse (`runSurfSession`) : le temps et
 *   la distance en action sont ceux de la glisse, le résumé compte les vagues,
 *   et sa vitesse max est celle d'une vague (Q34), 0 sans vague.
 *
 * Sans support connu, ni filtre de support ni seuil d'activité : distance et
 * durée restent justes, le temps en action attend que la session soit classée.
 */

export interface SummaryOptions {
  /** Seuil d'activité imposé, dans l'unité du profil. Absent : celui du module. */
  activeThreshold?: number;
  /** Allure de session imposée, en m/s (voile). */
  referenceSpeedOverrideMs?: number;
  /** Vent saisi pour la session, en degrés (voile). Absent : estimé sur la trace. */
  windDeg?: number;
  /** Réglage du dénivelé. Absent : celui du profil. */
  elevation?: ElevationProfile;
  /**
   * Altitude du terrain de la fiche, substituée à celle du GPS avant le
   * dénivelé (course, vélo, source IGN : l'appelant en décide).
   */
  terrainElevation?: TerrainSamples;
  /** Support sur foil de la session (surf : il change le seuil par défaut et l'analyse). */
  foil?: boolean;
  /** Seuil de vague en foil de la session, sinon pré-réglé pour son activité, dans l'unité du profil (surf). Absent : celui du profil. */
  waveThreshold?: number;
  /** Sens des vagues saisi pour la session, cap vers lequel elles vont, en degrés (surf). Absent : estimé sur la trace. */
  waveDirectionDeg?: number;
  /** Test guidé de la fiche, dont le résumé garde la FC max et le dernier palier tenu ; d'un test de VO2max, la distance et la VO2max. */
  test?: SessionTest;
  /**
   * Vélo (lot 146) : vélo et poids du pratiquant pour la meilleure puissance estimée sur 20 min ; sans poids du
   * pratiquant (`riderKg` `null`), ou absent, elle n'est pas cherchée.
   */
  cyclingPower?: { bikeType: BikeType; bikeKg: number; riderKg: number | null };
  /**
   * Séances du compteur de la fiche (lot 263, Q79) : au fractionné à pied, la VO2max d'après la FC ne lit que leurs
   * répétitions ; absentes, elle n'y lit rien.
   */
  intervals?: readonly IntervalSeries[];
  /**
   * FC de la montre (lot 296), posée sur les points à la place de celle du GPX : elle alimente les mêmes calculs que la
   * ceinture depuis le lot 341, et n'est ici que pour l'empreinte (`summaryOptionsKey`). Absent : la FC du GPX.
   */
  hrSource?: SessionHrSource;
}

/**
 * Trace enrichie telle que le module d'analyse la calcule : filtres du
 * profil, accordés en voile à l'allure de la session (imposée, sinon mesurée
 * sur les points bruts, `referenceMs`). Sans support connu, aucun filtre.
 * Le résumé et la vignette de la bibliothèque en partent.
 */
export const analysisTrack = (
  rawPoints: RawTrackPoint[],
  sport: SportType | null,
  referenceMs: number = referenceSpeedMs(rawPoints)
): TrackPoint[] => {
  if (sport === null) return computeKinematics(rawPoints);
  const profile = getSportProfile(sport);
  return computeKinematics(rawPoints, kinematicsOptionsOf(profile, { scaleToSession: scalesFiltersToSession(profile), referenceMs }));
};

/**
 * Glisses d'une session de surf telles que le module d'analyse les découpe :
 * les vagues, et sur foil les vols (dans l'ordre du temps, une vague et son vol
 * se chevauchent). L'élagage de ses capteurs les entoure
 * (`surfing/imuPrune.ts`). `null` hors surf.
 */
export const surfRides = (
  rawPoints: RawTrackPoint[],
  sport: SportType | null,
  options: SummaryOptions
): { startMs: number; endMs: number }[] | null => {
  if (sport === null) return null;
  const profile = getSportProfile(sport);
  const surfProfile = surfProfileOf(profile);
  if (!surfProfile) return null;
  const track = analysisTrack(rawPoints, sport);
  const foil = options.foil ?? false;
  const { analysis } = runSurfSession(track, buildCumulativeTrack(track), surfProfile, {
    threshold: options.activeThreshold ?? defaultActiveThresholdOf(profile, foil), foil, waveThreshold: options.waveThreshold ?? null,
    waveDirectionDeg: options.waveDirectionDeg ?? null,
  });
  return [...analysis.flights, ...analysis.waves].map((r) => ({ startMs: r.startMs, endMs: r.endMs })).sort((a, b) => a.startMs - b.startMs);
};

/** Trace enrichie, temps et distance en action, selon le support. */
const analyze = (
  rawPoints: RawTrackPoint[],
  sport: SportType | null,
  options: SummaryOptions
): {
  track: TrackPoint[];
  movingTimeS: number | null;
  movingDistanceM: number | null;
  /** Masque d'activité (hors surf), pour la cadence en mouvement. */
  mask?: boolean[];
  /** Voile : temps en mouvement, dénominateur du ratio à seuil (`SessionSummary.inMotionS`). */
  inMotionS?: number;
  /** Voile : vent retenu et manœuvres, ceux de l'analyse. */
  wind?: SummaryWind;
  surf?: Pick<SessionSummary, 'waveCount' | 'longestWaveM' | 'longestFlightS' | 'flightS' | 'maxSpeedMs' | 'waterTimeS'>;
} => {
  if (sport === null) return { track: computeKinematics(rawPoints), movingTimeS: null, movingDistanceM: null };

  const profile = getSportProfile(sport);
  const isSailing = SAILING_SPORTS.includes(sport);
  const referenceMs = options.referenceSpeedOverrideMs ?? referenceSpeedMs(rawPoints);
  const track = analysisTrack(rawPoints, sport, referenceMs);

  // En voile, le seuil de l'analyse : `options.activeThreshold` porte déjà celui de la session, sinon de son activité ;
  // le bateau garde son seuil fixe de réussite, qui ne change rien à son masque d'activité.
  const threshold = isSailing
    ? resolveSailingThresholds(profile, options.activeThreshold ?? null, null, msToKnots(referenceMs)).activeKn
    : options.activeThreshold ?? defaultActiveThresholdOf(profile, options.foil ?? false);
  const surfProfile = surfProfileOf(profile);
  if (surfProfile) {
    const foil = options.foil ?? false;
    const { summary } = runSurfSession(track, buildCumulativeTrack(track), surfProfile, {
      threshold, foil, waveThreshold: options.waveThreshold ?? null, waveDirectionDeg: options.waveDirectionDeg ?? null,
    });
    return {
      track,
      movingTimeS: summary.glisseS,
      movingDistanceM: summary.glisseDistanceM,
      surf: {
        waveCount: summary.waveCount, longestWaveM: summary.longestWaveM,
        longestFlightS: foil ? summary.longestFlightS : null, flightS: foil ? summary.flightS : null,
        maxSpeedMs: summary.maxWaveSpeedMs ?? 0,
        // Tout le temps à l'eau : la phase « trou » (pauses, trous de trace) est ôtée.
        waterTimeS: summary.glisseS + summary.rameS + summary.attenteS,
      },
    };
  }
  // Seuil à 0 : arrêts complets ôtés d'office (`stillThreshold`) ; bateau : toute la session en navigation,
  // pauses de l'enregistrement et trous immobiles ôtés.
  const mask = thresholdActivityMask(track, profile, threshold);
  // Voile : temps en mouvement, arrêts complets ôtés, comme dans l'analyse (`buildSailingSessionStats`) ;
  // dénominateur du ratio à seuil, ligne « Temps en mouvement » du bateau (lot 208).
  const inMotionS = isSailing ? computeActiveTimeMs(track, inMotionMask(track, profile)) / 1000 : undefined;
  const wind = isSailing
    ? summaryWind(sailingWindAndManeuvers(track, { sport, profile, referenceSpeedMs: referenceMs }, threshold, options.windDeg ?? null))
    : undefined;
  return {
    track,
    movingTimeS: computeActiveTimeMs(track, mask) / 1000,
    movingDistanceM: computeActiveDistanceM(track, mask),
    mask,
    ...(inMotionS !== undefined ? { inMotionS } : {}),
    ...(wind ? { wind } : {}),
  };
};

/** Vent et manœuvres d'une session de voile dans son résumé, sous leur sceau. */
type SummaryWind = Pick<SessionSummary, 'windDirDeg' | 'maneuverCount' | 'maneuverResults' | 'sailingSeal'>;

/**
 * Vent retenu, arrondi dans [0 ; 360[, nombre et réussite des manœuvres ; rien des trois sans vent retenu, les manœuvres
 * ne se classant pas. Celles de sens incertain comptent dans le total, pas dans la réussite.
 */
const summaryWind = ({ currentWindValue, maneuverStats }: SailingWindManeuvers): SummaryWind => {
  if (currentWindValue === null || !maneuverStats) return { sailingSeal: sailingSealOf({}) };
  const { tackSuccess, tackFail, jibeSuccess, jibeFail, undecided } = maneuverStats;
  const values = {
    windDirDeg: normalizeDeg(Math.round(currentWindValue)),
    maneuverCount: tackSuccess + tackFail + jibeSuccess + jibeFail + undecided,
    maneuverResults: { tackSuccess, tackFail, jibeSuccess, jibeFail },
  };
  return { ...values, sailingSeal: sailingSealOf(values) };
};

/** Plus haute vitesse lissée d'une trace, 0 si elle est vide : la vitesse max quand aucune fenêtre ne tient. */
const maxSmoothedSpeedMs = (track: readonly TrackPoint[]): number => {
  let max = 0;
  for (const p of track) if (p.smoothedSpeedMs > max) max = p.smoothedSpeedMs;
  return max;
};

/** Résumé d'une trace, ou `null` si elle a moins de deux points horodatés. */
export const summarizeSession = (
  rawPoints: RawTrackPoint[],
  sport: SportType | null,
  options: SummaryOptions = {}
): SessionSummary | null => {
  const analyzed = analyze(rawPoints, sport, options);
  const { movingTimeS, movingDistanceM } = analyzed;
  if (analyzed.track.length < 2) return null;

  const cum = buildCumulativeTrack(analyzed.track);
  const { cumDist } = cum;
  const terrain = options.terrainElevation ? applyTerrainElevation(analyzed.track, cumDist, options.terrainElevation) : null;
  const track = terrain ? terrain.track : analyzed.track;
  // Sans calcul connu : le profil neutre (valeurs communes, cardio de référence), le même résumé qu'avec la course.
  const profile = sport === null ? UNCLASSIFIED_PROFILE : getSportProfile(sport);
  const elevationProfile = options.elevation ?? profile.elevation;
  const elevation = computeElevationStats(track, elevationProfile, terrain?.covered ? 'terrain' : 'gps');
  // Vitesse max : la meilleure moyenne sur 2 s, comme partout (Q34) ; en surf, celle d'une vague, la même que sa
  // page. Aucune fenêtre ne tient (trace clairsemée, chaque pas plus long que `maxGapS` est un trou, règle 10) :
  // la plus haute vitesse lissée.
  const maxSpeedMs = analyzed.surf?.maxSpeedMs
    ?? bestWindowSpeedMs(analyzed.track, cum, profile.maxSpeedWindowS)
    ?? maxSmoothedSpeedMs(track);
  const heartRate = summaryHeartRate(track, profile.heartRate);
  const cadenceParams = sport ? getSportProfile(sport).cadence : null;
  const cadence = cadenceParams ? summaryCadence(track, analyzed.mask ?? track.map(() => true), cadenceParams) : undefined;
  // Pente de l'altitude retenue, comme l'analyse, calculée une fois au besoin (meilleurs efforts, test de VO2max) ;
  // sans assez d'altitude, vide : tout compte au plat.
  let grades: number[] | null = null;
  const gradeHalfWindowM = sport !== null ? getSportProfile(sport).grade.halfWindowM : null;
  const gradesOf = (): number[] => (grades ??= gradeHalfWindowM !== null && elevation.coverage >= MIN_ELEVATION_COVERAGE
    ? computeGrades(elevation.gradeEleM, cum, gradeHalfWindowM, track)
    : []);
  const test = options.test ? summaryOfSessionTest(track, options.test, gradesOf) : null;
  const tops = summaryTops(analyzed.track, cum, sport);
  const efforts = sport !== null
    ? summaryBests(sport, analyzed.track, cum, track, gradesOf, analyzed.mask, options.cyclingPower, options.intervals ?? [])
    : undefined;
  const bests = efforts?.bests;
  const aerobic = efforts?.aerobic;

  return {
    calcVersion: SUMMARY_CALC_VERSION,
    startMs: track[0].timeMs,
    endMs: track[track.length - 1].timeMs,
    distanceM: cumDist[cumDist.length - 1],
    movingTimeS,
    movingDistanceM,
    ...(analyzed.inMotionS !== undefined ? { inMotionS: analyzed.inMotionS } : {}),
    elevationGainM: elevation.coverage >= MIN_ELEVATION_COVERAGE ? elevation.gainM : null,
    maxSpeedMs,
    pointCount: track.length,
    samplingS: samplingIntervalS(rawPoints),
    ...analyzed.surf,
    ...analyzed.wind,
    ...(heartRate ? { heartRate } : {}),
    ...(cadence ? { cadence } : {}),
    ...(test ? { test } : {}),
    ...tops,
    ...(bests ? { bests } : {}),
    ...(aerobic ? { aerobic } : {}),
    // Départ et arrivée (lot 215) : le lieu de la session.
    start: summaryPoint(track[0].lat, track[0].lon),
    end: summaryPoint(track[track.length - 1].lat, track[track.length - 1].lon),
  };
};

/**
 * Résumé du test guidé de la fiche : FC max et paliers de la rampe ; distance de l'effort et VO2max, ramenée au plat
 * sur la pente de la trace, pour la VO2max (263b).
 */
const summaryOfSessionTest = (track: TrackPoint[], test: SessionTest, gradesOf: () => number[]): SummaryTest | null => {
  const protocol = FITNESS_TESTS[test.protocol];
  return protocol.kind === 'effort'
    ? summaryOfEffort(test.protocol, effortTestResults(track, test, protocol, gradesOf()))
    : summaryOfTest(fitnessTestResults(track, test, protocol));
};

/** Cibles des meilleurs efforts, par la clé de leur top (`SportProfile.topTargets`). */
const BEST_DISTANCE_KEYS = { d5kmS: 'd5km', d10kmS: 'd10km' } as const;
const BEST_POWER_KEY = 't20min';

/** Meilleure moyenne d'une cible de tops, dans l'unité de `cum` (m/s sur la distance, W sur le travail) ; `null` si aucune fenêtre ne tient. */
const bestOfTarget = (sport: SportType, key: string, track: TrackPoint[], cum: CumulativeTrack): { value: number; rate: number } | null => {
  const { topTargets, topMaxGapShare } = getSportProfile(sport);
  const target = topTargets.find((t) => t.key === key);
  if (!target) return null;
  const [top] = computeTopSegments(track, cum, target, (v) => v, { count: 1, decimals: 6, maxGapShare: topMaxGapShare });
  return top?.speed ? { value: target.value, rate: top.speed } : null;
};

/**
 * Meilleurs efforts d'une session à pied ou à vélo (lot 146) : 5 km et 10 km par les tops sur la distance retenue
 * (règle 6, trous de trace écartés) ; à vélo, la meilleure puissance mécanique moyenne sur 20 min, par les mêmes
 * tops sur le travail cumulé du modèle du vélo (`computeCyclingEnergy`, roulement moyen, sans revêtement, pente de
 * l'altitude retenue comme l'analyse, roue libre et arrêts à 0 W). `undefined` hors de ces traitements ou sans rien.
 * À pied (lot 263), sur le cumul « équivalent plat » de la même pente (`library/vo2Summary.ts`) : les meilleurs
 * efforts ramenés au plat (voie A) et les cases FC × coût de la VO2max (voie B, `aerobic`) ; au fractionné à pied
 * (Q79), les 6, 12 et 20 min seules et les répétitions du compteur (`intervals`) ; rien pour un test guidé.
 */
const summaryBests = (
  sport: SportType,
  analysisTrack: TrackPoint[],
  cum: CumulativeTrack,
  track: TrackPoint[],
  gradesOf: () => number[],
  mask: boolean[] | undefined,
  power: SummaryOptions['cyclingPower'],
  intervals: readonly IntervalSeries[]
): { bests?: SummaryBests; aerobic?: SummaryAerobic } | undefined => {
  const treatment = sportTreatment(sport);
  if (treatment !== 'course' && treatment !== 'velo') return undefined;
  const bests: SummaryBests = {};
  for (const [field, key] of Object.entries(BEST_DISTANCE_KEYS) as [keyof typeof BEST_DISTANCE_KEYS, string][]) {
    const best = bestOfTarget(sport, key, analysisTrack, cum);
    if (best) bests[field] = roundTo(best.value / best.rate, 1);
  }
  const profile = getSportProfile(sport);
  let aerobic: SummaryAerobic | undefined;
  const reading = vo2ReadingOf(sport);
  if (reading !== null) {
    // Pente de l'altitude retenue, comme l'analyse ; sans assez d'altitude, tout compte au plat.
    const flatCum = flatEquivalentCum(cum, gradesOf());
    const whole = reading === 'sortie';
    Object.assign(bests, flatBests(analysisTrack, cum, flatCum, profile.topMaxGapShare, VO2_RULES, whole));
    aerobic = aerobicBins(track, cum, flatCum, VO2_RULES, whole ? undefined : repSpansS(intervals, track[0].timeMs));
  }
  if (treatment === 'velo' && power && power.riderKg !== null) {
    bests.powerRiderKg = power.riderKg;
    const grades = gradesOf();
    const params = { ...cyclingEnergyParams(power.bikeType, power.bikeKg, power.riderKg), gradeZones: profile.grade };
    const { mechanicalPowerW } = computeCyclingEnergy(track, grades, mask ?? track.map(() => true), params, 0);
    // Travail cumulé : ses meilleures 20 min, sur le temps, sont la meilleure puissance moyenne.
    const cumWork = [0];
    for (let i = 1; i < track.length; i++) {
      const dt = (track[i].timeMs - track[i - 1].timeMs) / 1000;
      const w = mechanicalPowerW[i];
      cumWork.push(cumWork[i - 1] + (Number.isFinite(w) && dt > 0 ? w * dt : 0));
    }
    const best = bestOfTarget(sport, BEST_POWER_KEY, track, { cumDist: cumWork, cumTime: cum.cumTime });
    if (best) bests.p20minW = Math.round(best.rate);
  }
  return {
    ...(Object.keys(bests).length > 0 ? { bests } : {}),
    ...(aerobic ? { aerobic } : {}),
  };
};

/**
 * Meilleur kilomètre en temps (à pied) et meilleures 5 min en vitesse (à vélo)
 * du résumé, les tops de « général » de l'analyse (`computeAllTopSegments`, sur
 * la distance retenue, règle 6), pour l'image de partage (version 17) ; rien
 * ailleurs, ni s'ils ne sont pas atteints.
 */
const summaryTops = (
  track: TrackPoint[],
  cum: ReturnType<typeof buildCumulativeTrack>,
  sport: SportType | null
): Pick<SessionSummary, 'best1kmS' | 'best5minMs'> => {
  const treatment = sport ? sportTreatment(sport) : null;
  const key = treatment === 'course' ? 'd1km' : treatment === 'velo' ? 't5min' : null;
  const profile = sport ? getSportProfile(sport) : null;
  const target = key && profile ? profile.topTargets.find((t) => t.key === key) : undefined;
  if (!key || !profile || !target) return {};
  const speed = computeAllTopSegments(track, cum, [target], (ms) => ms, { count: 1, decimals: 3, maxGapShare: profile.topMaxGapShare })[key]?.[0]?.speed ?? null;
  if (speed === null || !(speed > 0)) return {};
  return key === 'd1km' ? { best1kmS: target.value / speed } : { best5minMs: speed };
};

/**
 * Résumé d'une session sans trace (muscu, lot I du 25/10), ou `null` à moins
 * de deux points horodatés : ni distance, ni vitesse, ni dénivelé ; la durée
 * hors pauses en temps en action, et la FC comme l'onglet « cardio » la mesure ;
 * pour une nuit du test « FC de nuit » (lot 213), ses chiffres (`night`).
 */
export const summarizeHeartRateSession = (timedPoints: readonly TimedTrackPoint[], sport: SportType): SessionSummary | null => {
  const points = heartRatePointsFrom(timedPoints);
  if (points.length < 2) return null;
  const heartRate = summaryHeartRate(points, getSportProfile(sport).heartRate);
  const night = sport === 'night-hr' ? summaryNight(points) : undefined;
  return {
    calcVersion: SUMMARY_CALC_VERSION,
    startMs: points[0].timeMs,
    endMs: points[points.length - 1].timeMs,
    distanceM: 0,
    movingTimeS: activeDurationS(points),
    movingDistanceM: null,
    elevationGainM: null,
    maxSpeedMs: 0,
    pointCount: points.length,
    samplingS: samplingIntervalS(timedPoints),
    ...(heartRate ? { heartRate } : {}),
    ...(night ? { night } : {}),
  };
};

/**
 * Chiffres d'une nuit pour sa fiche, comme l'onglet « test » les calcule (protocole du test, sans la FC repos du
 * pratiquant, qui change) ; rien sans mesure lisible.
 */
const summaryNight = (points: Parameters<typeof nightHrResults>[0]): SummaryNight | undefined => {
  const night = nightHrResults(points, NIGHT_HR_TEST);
  if (!night) return undefined;
  // `surges` reste le total, toutes classes ; `wakes` les range.
  return {
    protocol: NIGHT_HR_TEST.version,
    lowBpm: night.low ? roundTo(night.low.bpm, 1) : null,
    lowAtMs: night.low ? Math.round(night.low.atMs) : null,
    avgBpm: roundTo(night.avgBpm, 1),
    surges: night.surges.length,
    coverage: roundTo(night.coverage, 3),
    wakes: night.wakes,
    calmShare: night.calmShare === null ? null : roundTo(night.calmShare, 3),
    regularityBpm: night.regularityBpm === null ? null : roundTo(night.regularityBpm, 2),
  };
};

/** Cadence du résumé, comme l'onglet « cadence » la mesure ; rien sous `minCoverageS`. */
const summaryCadence = (track: TrackPoint[], mask: boolean[], params: CadenceDetection): SummaryCadence | undefined => {
  const cadence = sessionCadence(track, params);
  if (!cadence.present) return undefined;
  const analysis = analyzeCadence(track, cadence.spm, mask, null, params);
  return analysis ? { avgSpm: roundTo(analysis.averageSpm, 1), steps: Math.round(analysis.steps) } : undefined;
};

/** FC du résumé, comme l'onglet « cardio » la mesure ; rien sous `minCoverageS`. */
const summaryHeartRate = (track: readonly HeartRatePoint[], params: HeartRateProfile): SummaryHeartRate | undefined => {
  const smoothed = smoothHeartRate(track, params.smoothS, params.gapS);
  const stats = heartRateStats(track, smoothed, params.gapS);
  const histogram = heartRateHistogram(track, smoothed, params.gapS);
  if (!stats || !histogram || stats.coveredS < params.minCoverageS) return undefined;
  // Toujours calculée, quel que soit l'appareil : l'origine de la FC peut n'être connue qu'après (`hrDevice`).
  const held = heldMaxBpm(track, params.wristHoldS, params.gapS);
  return {
    avgBpm: Math.round(stats.avgBpm), maxBpm: stats.maxBpm, ...(held === null ? {} : { heldMaxBpm: held }),
    coveredS: Math.round(stats.coveredS), histogram,
  };
};
