import { cumulativeElevation } from '../core/elevation';
import { forEachCounted } from '../core/heartRate';
import { segmentDistanceM } from '../core/sessionStats';
import type { TrackPoint } from '../core/types';

/** Une tranche de distance de la trace (un kilomètre, ou un mille). */
export interface KilometerSplit {
  /** Rang, à partir de 1. */
  rank: number;
  /** Distance retenue de la tranche, en m : la longueur des tranches, moins pour la dernière. */
  distanceM: number;
  /** Durée de la tranche, pauses comprises (temps total), en s. */
  durationS: number;
  /** Temps en mouvement dans la tranche, en s ; `null` sans masque d'activité. */
  movingS: number | null;
  /** Vitesse moyenne sur le temps total de la tranche, en m/s. */
  speedMs: number;
  /** Dénivelés positif et négatif de la tranche, en m ; `null` sans altitude. */
  gainM: number | null;
  lossM: number | null;
  /** FC moyenne de la tranche, comptée comme celle de la session (`heartRateStats`), en bpm ; `null` sans FC. */
  heartRateBpm: number | null;
  /** Dernière tranche, plus courte que les autres. */
  partial: boolean;
}

export interface KilometerSplitsOptions {
  /** Longueur d'une tranche, en m (1 000 m, ou 1 852 m en milles). */
  splitM: number;
  /** Altitude lissée du dénivelé, une par point (`ElevationStats.gainEleM`), pour que les tranches fassent le total ; absente : pas de dénivelé. */
  elevation?: ReadonlyArray<number> | null;
  /** Hystérésis du dénivelé, en m (`ElevationProfile.minGainM`). */
  minGainM?: number;
  /** Masque d'activité, un par point (`thresholdActivityMask`) ; absent : pas de temps en mouvement. */
  active?: ReadonlyArray<boolean> | null;
  /** FC lissée, une par point (`smoothHeartRate`), et le trou au-delà duquel elle ne compte pas, en s ; absente : pas de FC. */
  heartRate?: { smoothed: ReadonlyArray<number | null>; gapS: number } | null;
  /** Dernière tranche plus courte que ce reste, en m, oubliée (bruit d'arrêt) ; défaut 10 m. */
  minLastM?: number;
}

/** FC moyenne de chaque tranche, bornée par ses instants ; un intervalle à cheval sur une borne s'y partage au prorata du temps. */
const splitHeartRates = (
  track: readonly TrackPoint[],
  { smoothed, gapS }: NonNullable<KilometerSplitsOptions['heartRate']>,
  endsMs: readonly number[]
): (number | null)[] => {
  const sums = endsMs.map(() => ({ bpmS: 0, s: 0 }));
  let first = 0;
  forEachCounted(track, smoothed, gapS, (i, bpm, _dtS, from) => {
    const toMs = track[i].timeMs;
    let ms = track[from].timeMs;
    while (first < endsMs.length && endsMs[first] <= ms) first++;
    for (let k = first; k < endsMs.length && ms < toMs; k++) {
      const s = (Math.min(toMs, endsMs[k]) - ms) / 1000;
      sums[k].bpmS += bpm * s;
      sums[k].s += s;
      ms = endsMs[k];
    }
  });
  return sums.map(({ bpmS, s }) => (s > 0 ? bpmS / s : null));
};

/**
 * Découpe la trace en tranches de `splitM` de distance retenue (règle 6 :
 * `segmentDistanceM`), la dernière partielle. Le pas qui franchit une borne
 * est coupé au prorata de sa distance : la durée, le temps en mouvement, les
 * dénivelés et la FC s'y partagent, une trace à 1 Hz et la même à 5 Hz donnent
 * les mêmes tranches. Les pauses restent dans la tranche où elles tombent
 * (temps total), mais leur FC ne compte pas, ni celle d'un trou : la règle de
 * l'onglet « cardio » (`forEachCounted`). Les dénivelés viennent du cumul de
 * toute la trace (`cumulativeElevation`) lu aux bornes : leur somme est le
 * total de la session.
 */
export const kilometerSplits = (track: TrackPoint[], options: KilometerSplitsOptions): KilometerSplit[] => {
  const { splitM, elevation = null, minGainM = 0, active = null, heartRate = null, minLastM = 10 } = options;
  if (track.length < 2 || !(splitM > 0)) return [];
  const hasEle = elevation !== null && elevation.length === track.length && elevation.some((a) => isFinite(a));
  const climb = hasEle ? cumulativeElevation(elevation, minGainM) : null;
  const splits: KilometerSplit[] = [];
  /** Instant de fin de chaque tranche fermée. */
  const endsMs: number[] = [];
  let distM = 0;
  // Tranche en cours : son départ, et ce qui s'y ajoute pas à pas.
  let start = { distM: 0, gainM: 0, lossM: 0 };
  let durationS = 0;
  let movingS = 0;

  /** Dénivelés cumulés à la part `at` du pas qui mène au point `i`. */
  const climbAt = (i: number, at: number) => {
    const read = (cum: readonly number[]) => cum[i - 1] + (cum[i] - cum[i - 1]) * at;
    return { gainM: climb ? read(climb.cumGainM) : 0, lossM: climb ? read(climb.cumLossM) : 0 };
  };

  /** Ferme la tranche en cours à la part `at` du pas qui mène au point `i`, et en ouvre une autre. */
  const close = (i: number, at: number, endDistM: number, partial: boolean) => {
    const distanceM = endDistM - start.distM;
    const end = { distM: endDistM, ...climbAt(i, at) };
    splits.push({
      rank: splits.length + 1,
      distanceM,
      durationS,
      movingS: active ? movingS : null,
      speedMs: durationS > 0 ? distanceM / durationS : 0,
      gainM: climb ? end.gainM - start.gainM : null,
      lossM: climb ? end.lossM - start.lossM : null,
      heartRateBpm: null,
      partial,
    });
    endsMs.push(track[i - 1].timeMs + (track[i].timeMs - track[i - 1].timeMs) * at);
    start = end;
    durationS = 0;
    movingS = 0;
  };

  for (let i = 1; i < track.length; i++) {
    const dtS = Math.max(0, (track[i].timeMs - track[i - 1].timeMs) / 1000);
    const stepM = segmentDistanceM(track, i);
    /** Ajoute la part `share` (0 à 1) du pas à la tranche en cours. */
    const add = (share: number) => {
      durationS += dtS * share;
      if (active?.[i]) movingS += dtS * share;
    };
    let done = 0;
    // Bornes franchies par ce pas : la tranche se ferme à l'instant de chacune, au prorata de la distance.
    while (stepM > 0 && distM + stepM >= start.distM + splitM) {
      const boundM = start.distM + splitM;
      const at = (boundM - distM) / stepM;
      add(at - done);
      close(i, at, boundM, false);
      done = at;
    }
    add(1 - done);
    distM += stepM;
  }

  const last = track.length - 1;
  if (distM - start.distM >= minLastM && durationS > 0) {
    close(last, 1, distM, true);
  } else if (climb && splits.length > 0) {
    // Reste oublié : ses dénivelés vont à la dernière tranche, pour que le total soit celui de la session.
    const end = climbAt(last, 1);
    const closed = splits[splits.length - 1];
    closed.gainM = closed.gainM! + end.gainM - start.gainM;
    closed.lossM = closed.lossM! + end.lossM - start.lossM;
  }
  if (heartRate) splitHeartRates(track, heartRate, endsMs).forEach((bpm, k) => (splits[k].heartRateBpm = bpm));
  return splits;
};
