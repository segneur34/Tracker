import { computeElevationStats, type ElevationStats } from './elevation';
import { ELEVATION_PRESETS, getActiveThresholds, hasActiveThreshold, type ElevationProfile, type SportProfile } from './sportProfiles';
import type { BaseSessionStats, CumulativeTrack, TrackPoint } from './types';
import { MISSING, formatDuration, fromDisplaySpeed } from './units';

/**
 * Distance parcourue sur le segment qui mène au point `i`, en mètres.
 *
 * La distance est l'intégrale de la vitesse retenue, et non une somme de
 * distances orthodromiques brutes. Les deux coïncident exactement tant que la
 * vitesse n'a pas été écrêtée, mais sur un point aberrant la version intégrée
 * utilise la vitesse corrigée au lieu de propager le saut de position. Quand
 * l'appareil fournit une vitesse Doppler, c'est elle qui est intégrée, ce qui
 * est la méthode la plus juste à vélo, à la voile et en surf. À pied, elle est
 * en retard et fausse (jusqu'à 18 % de moins au téléphone) : la vitesse retenue,
 * donc intégrée, y vient des positions, sur une corde de 4 s qui efface leur
 * bruit et sans leurs sauts (`positionSpeedsFrom`, lots 327 et 329).
 *
 * Conséquence voulue : une seule source de vérité pour la distance, cohérente
 * avec les vitesses affichées. La distance annoncée par le fichier GPX n'est
 * plus utilisée.
 *
 * Exception, le trou de la trace (pas plus long que `maxGapS`) : la vitesse
 * lue à la reprise ne dit rien du trou, sa distance est bornée par la corde du
 * pas (`gapDistanceM`, posé par `computeKinematics`).
 */
export const segmentDistanceM = (track: readonly TrackPoint[], i: number): number => {
  // Reprise après une pause : le pas couvre la pause, rien n'y est parcouru.
  if (i <= 0 || track[i].segmentStart) return 0;
  const gap = track[i].gapDistanceM;
  if (gap !== undefined) return gap;
  const dt = (track[i].timeMs - track[i - 1].timeMs) / 1000;
  return dt > 0 ? track[i].speedMs * dt : 0;
};

/** Distance et temps cumulés le long de la trace. */
export const buildCumulativeTrack = (track: TrackPoint[]): CumulativeTrack => {
  const cumDist = [0];
  const cumTime = [0];

  for (let i = 1; i < track.length; i++) {
    const deltaS = (track[i].timeMs - track[i - 1].timeMs) / 1000;
    cumTime.push(cumTime[i - 1] + deltaS);
    cumDist.push(cumDist[i - 1] + segmentDistanceM(track, i));
  }

  return { cumDist, cumTime };
};

/**
 * Prolonge sur place les cumuls de `track` (direct de l'enregistrement) :
 * ceux des `from` premiers points (au moins un) sont gardés, les suivants
 * calculés comme par `buildCumulativeTrack`, mêmes additions dans le même
 * ordre. Avec `offset`, les cumuls sont ceux du passage qui commence au point
 * `offset` (ils y valent 0). Rend `cum`.
 */
export const extendCumulativeTrack = (track: readonly TrackPoint[], cum: CumulativeTrack, from = cum.cumDist.length, offset = 0): CumulativeTrack => {
  const { cumDist, cumTime } = cum;
  cumDist.length = from;
  cumTime.length = from;
  for (let i = from; i < track.length - offset; i++) {
    const deltaS = (track[offset + i].timeMs - track[offset + i - 1].timeMs) / 1000;
    cumTime.push(cumTime[i - 1] + deltaS);
    cumDist.push(cumDist[i - 1] + segmentDistanceM(track, offset + i));
  }
  return cum;
};

/** Durée totale de la session, en millisecondes. */
export const computeTotalTimeMs = (track: TrackPoint[]): number => {
  if (track.length === 0) return 0;
  return track[track.length - 1].timeMs - track[0].timeMs;
};

export interface ActivityMaskOptions {
  /** Vitesse, en m/s, au-dessus de laquelle l'activité démarre. */
  enterThresholdMs: number;
  /** Vitesse, en m/s, en dessous de laquelle l'activité s'arrête. */
  exitThresholdMs: number;
  /** Durée minimale de confirmation avant tout changement d'état, en secondes. */
  minStateDurationS?: number;
  /**
   * Vitesse moyenne, en m/s, sous laquelle un trou de la trace (pas qui porte
   * `gapDistanceM`) est un arrêt sans point, hors action. Défaut : `exitThresholdMs`.
   */
  gapMinSpeedMs?: number;
}

/**
 * Détermine point par point si le pratiquant est en action.
 *
 * Deux seuils distincts, à la manière d'un trigger de Schmitt : il faut
 * dépasser le seuil haut pour démarrer et repasser sous le seuil bas pour
 * s'arrêter. Sans cette hystérésis, une vitesse qui stagne autour de la limite
 * fait osciller le compteur à chaque point et gonfle artificiellement le
 * nombre de transitions.
 *
 * Une durée minimale de confirmation évite en plus qu'un point isolé ne
 * déclenche un changement d'état.
 *
 * Le pas qui reprend après une pause de l'enregistrement (`segmentStart`)
 * n'est jamais en action : ni temps, ni distance, ni énergie n'y sont comptés.
 * Le pas d'un trou de la trace (`gapDistanceM`) ne l'est que si sa vitesse
 * moyenne, distance retenue sur durée, atteint `gapMinSpeedMs` : l'appareil qui
 * cesse d'écrire à l'arrêt laisse un trou immobile, qu'aucune vitesse lissée ne
 * voit (celle du point de reprise est déjà celle du mouvement). Dans les deux
 * cas, l'automate lit toujours la vitesse lissée du point.
 */
export const computeActivityMask = (
  track: TrackPoint[],
  options: ActivityMaskOptions
): boolean[] => {
  const minStateDurationS = options.minStateDurationS ?? 0;
  const gapMinSpeedMs = options.gapMinSpeedMs ?? options.exitThresholdMs;
  const mask = new Array<boolean>(track.length).fill(false);

  // L'état de départ est celui du premier point : une trace qui commence en
  // mouvement n'attend pas la confirmation pour compter ses premières secondes.
  let active = track.length > 0 && track[0].smoothedSpeedMs >= options.enterThresholdMs;
  let pendingSinceMs: number | null = null;

  for (let i = 0; i < track.length; i++) {
    const speed = track[i].smoothedSpeedMs;
    const candidate: boolean = active
      ? speed >= options.exitThresholdMs
      : speed >= options.enterThresholdMs;

    if (candidate !== active) {
      if (pendingSinceMs === null) {
        pendingSinceMs = track[i].timeMs;
      }
      if ((track[i].timeMs - pendingSinceMs) / 1000 >= minStateDurationS) {
        active = candidate;
        pendingSinceMs = null;
      }
    } else {
      pendingSinceMs = null;
    }

    const gap = track[i].gapDistanceM;
    const stillGap = gap !== undefined && i > 0 && gap / ((track[i].timeMs - track[i - 1].timeMs) / 1000) < gapMinSpeedMs;
    mask[i] = active && !track[i].segmentStart && !stillGap;
  }

  return mask;
};

/** Où en est l'automate de `computeActivityMask` : état retenu et début de la confirmation en cours. */
export interface ActivityMaskState {
  active: boolean;
  pendingSinceMs: number | null;
}

/** État de départ de l'automate de `computeActivityMask` : celui du premier point. */
export const activityMaskStart = (track: readonly TrackPoint[], options: ActivityMaskOptions): ActivityMaskState => ({
  active: track.length > 0 && track[0].smoothedSpeedMs >= options.enterThresholdMs,
  pendingSinceMs: null,
});

/**
 * Un pas de l'automate de `computeActivityMask`, au point `i`, les points
 * précédents déjà passés dans `state` (qui avance) : rend le masque du point,
 * par les mêmes comparaisons. Il ne lit que les points `i - 1` et `i` : repris
 * d'un état gardé, il donne le masque du calcul entier (direct de
 * l'enregistrement, `sessionStats.test.ts`).
 */
export const activityMaskStep = (
  track: readonly TrackPoint[],
  i: number,
  options: ActivityMaskOptions,
  state: ActivityMaskState
): boolean => {
  const minStateDurationS = options.minStateDurationS ?? 0;
  const gapMinSpeedMs = options.gapMinSpeedMs ?? options.exitThresholdMs;
  const speed = track[i].smoothedSpeedMs;
  const candidate: boolean = state.active
    ? speed >= options.exitThresholdMs
    : speed >= options.enterThresholdMs;

  if (candidate !== state.active) {
    if (state.pendingSinceMs === null) {
      state.pendingSinceMs = track[i].timeMs;
    }
    if ((track[i].timeMs - state.pendingSinceMs) / 1000 >= minStateDurationS) {
      state.active = candidate;
      state.pendingSinceMs = null;
    }
  } else {
    state.pendingSinceMs = null;
  }

  const gap = track[i].gapDistanceM;
  const stillGap = gap !== undefined && i > 0 && gap / ((track[i].timeMs - track[i - 1].timeMs) / 1000) < gapMinSpeedMs;
  return state.active && !track[i].segmentStart && !stillGap;
};

/**
 * Masque d'activité d'un calcul à ce seuil, dans l'unité de son profil.
 * Seuil réglé à 0 (aucun seuil) : un arrêt complet est tout de même ôté, au
 * plancher d'arrêt du profil (`stillThreshold`, décision du 27/10). Bateau,
 * sans seuil : toute la trace est en navigation, hors pauses de
 * l'enregistrement et trous immobiles (jugés au même plancher). Partout, un
 * trou de la trace n'est en action que si sa vitesse moyenne atteint la
 * détente basse.
 */
export const thresholdActivityMask = (track: TrackPoint[], profile: SportProfile, threshold: number): boolean[] =>
  computeActivityMask(track, thresholdMaskOptions(profile, threshold));

/** Réglages de l'automate de `thresholdActivityMask` à ce seuil, dans l'unité du profil. */
export const thresholdMaskOptions = (profile: SportProfile, threshold: number): ActivityMaskOptions => {
  if (!hasActiveThreshold(profile)) {
    return {
      enterThresholdMs: 0,
      exitThresholdMs: 0,
      gapMinSpeedMs: fromDisplaySpeed(getActiveThresholds(profile, profile.stillThreshold).exit, profile.thresholdUnit),
    };
  }
  return maskOptionsAt(profile, threshold > 0 ? threshold : profile.stillThreshold);
};

/**
 * Détente basse, en m/s, du masque de `thresholdActivityMask` à ce seuil : la
 * vitesse sous laquelle une suite d'activité finit ; 0 sans seuil (bateau).
 */
export const thresholdExitMs = (profile: SportProfile, threshold: number): number =>
  hasActiveThreshold(profile)
    ? fromDisplaySpeed(getActiveThresholds(profile, threshold > 0 ? threshold : profile.stillThreshold).exit, profile.thresholdUnit)
    : 0;

/** Réglages du masque d'activité au seuil `threshold` (unité du profil), avec l'hystérésis du profil. */
const maskOptionsAt = (profile: SportProfile, threshold: number): ActivityMaskOptions => {
  const { enter, exit } = getActiveThresholds(profile, threshold);
  const exitThresholdMs = fromDisplaySpeed(exit, profile.thresholdUnit);
  return {
    enterThresholdMs: fromDisplaySpeed(enter, profile.thresholdUnit),
    exitThresholdMs,
    minStateDurationS: profile.minStateDurationS,
    gapMinSpeedMs: exitThresholdMs,
  };
};

/** Masque d'activité au seuil `threshold` (unité du profil), avec l'hystérésis du profil. */
const maskAtThreshold = (track: TrackPoint[], profile: SportProfile, threshold: number): boolean[] =>
  computeActivityMask(track, maskOptionsAt(profile, threshold));

/**
 * Masque du temps en mouvement : arrêts complets ôtés au plancher d'arrêt du
 * profil (`stillThreshold`), quel que soit le seuil d'activité. Pour un calcul
 * à seuil, c'est le masque au seuil 0 ; le bateau, sans seuil, le reçoit aussi
 * (« Temps en mouvement » de son onglet « général », lot 208 du 11/11).
 */
export const inMotionMask = (track: TrackPoint[], profile: SportProfile): boolean[] =>
  maskAtThreshold(track, profile, profile.stillThreshold);

/**
 * Une suite continue du masque d'activité, en index de points : `start` est le
 * point d'où elle part (celui qui précède le premier point en action, le pas
 * qui y mène étant compté), `end` le dernier point en action. Sa durée est
 * `timeMs[end] − timeMs[start]`, sa distance `cumDist[end] − cumDist[start]`,
 * comme les cumuls de `computeActiveTimeMs` et `computeActiveDistanceM`.
 */
export interface ActiveRun {
  start: number;
  end: number;
}

/** Un tronçon de la trace, entre les points `start` et `end`, mesuré comme les cumuls. */
export interface TrackSpan extends ActiveRun {
  startMs: number;
  endMs: number;
  durationS: number;
  /** Intégrale de la vitesse (règle 6), `cumDist[end] − cumDist[start]`. */
  distanceM: number;
}

/** Mesure d'un tronçon `run` : heures, durée et distance. */
export const spanOfRun = (track: readonly TrackPoint[], cum: Pick<CumulativeTrack, 'cumDist'>, run: ActiveRun): TrackSpan => ({
  start: run.start,
  end: run.end,
  startMs: track[run.start].timeMs,
  endMs: track[run.end].timeMs,
  durationS: (track[run.end].timeMs - track[run.start].timeMs) / 1000,
  distanceM: cum.cumDist[run.end] - cum.cumDist[run.start],
});

/**
 * Suites du masque d'activité : seul le masque décide (Q56, 04/11, la règle
 * écrite une fois). Un trou de la trace parcouru en mouvement (sa vitesse
 * moyenne atteint la détente basse, `computeActivityMask`) reste dans la suite
 * en cours, comme il reste dans le temps actif : un enregistreur économique se
 * tait en plein vol, et le silence n'est pas un posé (règle 10). Un trou
 * immobile est déjà inactif dans le masque, et coupe. Jusqu'au lot 149, un pas
 * plus long que `maxGapS` coupait ici quelle que soit sa vitesse : « 15 min en
 * vol » et deux vols qui en faisaient 10 sur la même page (C2-3). Avec `from`
 * et `to`, seuls les pas qui mènent aux points `from` à `to` comptent (les
 * vagues d'un vol en surf) : le même résultat qu'un masque faux hors de ces
 * bornes, sans parcourir toute la trace.
 */
export const activeRuns = (
  track: TrackPoint[],
  mask: boolean[],
  from = 1,
  to = track.length - 1
): ActiveRun[] => {
  const runs: ActiveRun[] = [];
  let start: number | null = null;
  const last = Math.min(to, track.length - 1);
  for (let i = Math.max(1, from); i <= last; i++) {
    const active = mask[i];
    if (active && start === null) start = i - 1;
    if (!active && start !== null) {
      runs.push({ start, end: i - 1 });
      start = null;
    }
  }
  if (start !== null) runs.push({ start, end: last });
  return runs;
};

/** Temps passé en action, en millisecondes. */
export const computeActiveTimeMs = (track: TrackPoint[], mask: boolean[]): number => {
  let total = 0;
  for (let i = 1; i < track.length; i++) {
    if (mask[i]) total += track[i].timeMs - track[i - 1].timeMs;
  }
  return total;
};

/** Distance parcourue en action, en mètres. */
export const computeActiveDistanceM = (track: TrackPoint[], mask: boolean[]): number => {
  let total = 0;
  for (let i = 1; i < track.length; i++) {
    if (mask[i]) total += segmentDistanceM(track, i);
  }
  return total;
};

export interface BaseSessionStatsOptions extends ActivityMaskOptions {
  /** Cumuls déjà calculés, pour éviter un second parcours. */
  cumulative?: CumulativeTrack;
  /** Masque d'activité déjà calculé. */
  activityMask?: boolean[];
  /** Réglage du dénivelé. Preset route par défaut. */
  elevation?: ElevationProfile;
  /** Dénivelé déjà calculé, pour éviter un second parcours ; absent, l'altitude de la trace est celle du GPS. */
  elevationStats?: ElevationStats;
  /**
   * Masque du dénominateur du ratio : le ratio est alors le temps actif sur le
   * temps où ce masque est vrai (le temps en mouvement, en voile), et non sur
   * le temps total. Absent : temps total, comme partout ailleurs.
   */
  ratioMask?: boolean[];
}

/** Part minimale de points avec altitude pour publier un dénivelé. */
export const MIN_ELEVATION_COVERAGE = 0.5;

/** Statistiques valables pour tous les supports. */
export const buildBaseSessionStats = (
  track: TrackPoint[],
  options: BaseSessionStatsOptions
): BaseSessionStats => {
  const cum = options.cumulative ?? buildCumulativeTrack(track);
  const mask = options.activityMask ?? computeActivityMask(track, options);
  const elevation =
    options.elevationStats ?? computeElevationStats(track, options.elevation ?? ELEVATION_PRESETS.route, 'gps');

  const totalDistanceM = cum.cumDist[cum.cumDist.length - 1] ?? 0;
  const activeDistanceM = computeActiveDistanceM(track, mask);
  const totalTimeMs = computeTotalTimeMs(track);
  const activeTimeMs = computeActiveTimeMs(track, mask);
  const inMotionTimeMs = options.ratioMask ? computeActiveTimeMs(track, options.ratioMask) : 0;
  const ratioBaseMs = options.ratioMask ? inMotionTimeMs : totalTimeMs;
  const hasElevation = elevation.coverage >= MIN_ELEVATION_COVERAGE;

  return {
    distanceM: totalDistanceM,
    activeDistanceM,
    totalTime: formatDuration(totalTimeMs),
    activeTime: formatDuration(activeTimeMs),
    activeRatio: ratioBaseMs > 0 ? (Math.min(100, (activeTimeMs / ratioBaseMs) * 100)).toFixed(1) : '0.0',
    inMotionTimeS: inMotionTimeMs / 1000,
    avgSpeedMs: totalTimeMs > 0 ? totalDistanceM / (totalTimeMs / 1000) : null,
    activeAvgSpeedMs: activeTimeMs > 0 ? activeDistanceM / (activeTimeMs / 1000) : null,
    // Une trace à vitesse de l'appareil peut en avoir perdu des passages, repris des positions (`recoverLostSpeeds`).
    speedSource: track.some((p) => p.speedSource === 'doppler') ? 'doppler' : 'derived',
    elevationGain: hasElevation ? Math.round(elevation.gainM).toString() : MISSING,
    elevationLoss: hasElevation ? Math.round(elevation.lossM).toString() : MISSING,
    elevationMin: hasElevation ? Math.round(elevation.minEleM).toString() : MISSING,
    elevationMax: hasElevation ? Math.round(elevation.maxEleM).toString() : MISSING,
    hasElevation,
  };
};
