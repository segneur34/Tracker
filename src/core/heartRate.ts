import { bandIndex } from './basics';
import { firstIndexAtOrAfterTime, lastIndexAtOrBeforeTime } from './search';
import { meanFilterByTime, meanFilterByTimeFrom, meanFilterStart, type MeanFilterState } from './speedFilter';
import { pathsWhere, type TrackStep } from './trackPaths';

/**
 * Fréquence cardiaque d'une session : série lissée, zones d'effort, temps
 * passé dans chaque zone, charge, dérive. Tout se mesure en temps (règle 2) :
 * un intervalle entre deux points à FC compte pour sa durée, et un intervalle
 * plus long que `gapS` est un trou (ceinture retirée, pause), ni compté ni
 * tracé. Les paramètres viennent de `HeartRateProfile` (`sportProfiles.ts`).
 */

/** Point lu : `TrackPoint` en est un. */
export interface HeartRatePoint {
  timeMs: number;
  hr?: number;
}

/** FC plausible d'une mesure ; au-delà, un défaut de la ceinture ou du fichier. */
export const MIN_PLAUSIBLE_BPM = 25;
export const MAX_PLAUSIBLE_BPM = 250;

/** FC plausible, partout hors des tests de FC de repos et de nuit, qui ont les bornes de leur protocole. */
export const validBpm = (hr: unknown): hr is number =>
  typeof hr === 'number' && hr >= MIN_PLAUSIBLE_BPM && hr <= MAX_PLAUSIBLE_BPM;

/**
 * FC lissée sur `windowS` secondes, centrée, point par point ; `null` là où le
 * point n'a pas de FC. Le lissage porte sur la suite des seuls points à FC : un
 * point sans FC entre deux ne la coupe pas (GPS à 5 Hz, FC à 1 Hz, 27/10) ;
 * elle est coupée par un trou de plus de `gapS` entre deux FC successives.
 */
export const smoothHeartRate = (points: readonly HeartRatePoint[], windowS: number, gapS: number): (number | null)[] => {
  const out: (number | null)[] = points.map(() => null);
  let run: number[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const smoothed = meanFilterByTime(run.map((i) => points[i].hr!), run.map((i) => points[i].timeMs), windowS);
    run.forEach((i, k) => (out[i] = smoothed[k]));
    run = [];
  };
  for (let i = 0; i < points.length; i++) {
    if (!validBpm(points[i].hr)) continue;
    const prev = run[run.length - 1];
    if (prev !== undefined && points[i].timeMs - points[prev].timeMs > gapS * 1000) flush();
    run.push(i);
  }
  flush();
  return out;
};

/**
 * Chaque intervalle compté : de `from`, le point à FC précédent (`i - 1` quand
 * tous les points ont la leur), à `i`, sans trou de plus de `gapS` entre les
 * deux ; la durée va à la FC lissée de `i`, arrondie au battement. Seulement
 * les points de `start` à `end` compris, s'ils sont donnés.
 */
export const forEachCounted = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  gapS: number,
  visit: (i: number, bpm: number, dtS: number, from: number) => void,
  start = 0,
  end = points.length - 1
) => {
  let from = -1;
  for (let i = Math.max(start, 0); i <= end && i < points.length; i++) {
    const bpm = smoothed[i];
    if (bpm === null) continue;
    const previous = from;
    from = i;
    if (previous < 0) continue;
    const dtS = (points[i].timeMs - points[previous].timeMs) / 1000;
    if (dtS <= 0 || dtS > gapS) continue;
    visit(i, Math.round(bpm), dtS, previous);
  }
};

export interface HeartRateStats {
  /** Moyenne pondérée par le temps, en bpm. */
  avgBpm: number;
  /** Maximum de la série lissée : les pics d'une ceinture encore sèche n'y passent pas. */
  maxBpm: number;
  /** Temps couvert par la FC, en secondes. */
  coveredS: number;
}

/** FC moyenne, max et temps couvert ; `null` sans aucun intervalle compté. */
export const heartRateStats = (points: readonly HeartRatePoint[], smoothed: readonly (number | null)[], gapS: number): HeartRateStats | null => {
  let sum = 0;
  let coveredS = 0;
  forEachCounted(points, smoothed, gapS, (_, bpm, dtS) => {
    sum += bpm * dtS;
    coveredS += dtS;
  });
  if (coveredS === 0) return null;
  let maxBpm = 0;
  for (const v of smoothed) if (v !== null && v > maxBpm) maxBpm = v;
  return { avgBpm: sum / coveredS, maxBpm: Math.round(maxBpm), coveredS };
};

/** Plus longue suite, en ms, où la FC ne descend pas sous `bpm` ; tracée en ligne entre deux mesures, le passage du seuil interpolé. */
const longestHoldMs = (samples: readonly { timeMs: number; hr: number }[], bpm: number, gapMs: number): number => {
  let longest = 0;
  let fromMs: number | null = null;
  samples.forEach((b, i) => {
    const a = i > 0 ? samples[i - 1] : null;
    if (a === null || b.timeMs - a.timeMs > gapMs) {
      fromMs = b.hr >= bpm ? b.timeMs : null;
      return;
    }
    const crossingMs = () => a.timeMs + ((b.timeMs - a.timeMs) * (bpm - a.hr)) / (b.hr - a.hr);
    if (b.hr >= bpm) {
      fromMs ??= a.hr >= bpm ? a.timeMs : crossingMs();
      longest = Math.max(longest, b.timeMs - fromMs);
    } else {
      if (fromMs !== null) longest = Math.max(longest, crossingMs() - fromMs);
      fromMs = null;
    }
  });
  return longest;
};

/**
 * Plus haute FC tenue : le plus grand battement sous lequel elle ne descend pas pendant `holdS` secondes de suite, un trou
 * de plus de `gapS` coupant la suite ; `null` si rien ne tient. Un pic plus court n'y entre pas : au poignet, il peut
 * être faux. Lue sur les mesures telles quelles, pas sur la FC lissée, qui étale un pic.
 */
export const heldMaxBpm = (points: readonly HeartRatePoint[], holdS: number, gapS: number): number | null => {
  const samples = points.flatMap(({ timeMs, hr }) => (validBpm(hr) ? [{ timeMs, hr }] : []));
  const holds = (bpm: number): boolean => longestHoldMs(samples, bpm, gapS * 1000) >= holdS * 1000;
  // Plus le seuil monte, plus la suite raccourcit : dichotomie au battement près.
  let held = MIN_PLAUSIBLE_BPM - 1;
  let above = MAX_PLAUSIBLE_BPM + 1;
  while (above - held > 1) {
    const middle = Math.floor((held + above) / 2);
    if (holds(middle)) held = middle;
    else above = middle;
  }
  return held < MIN_PLAUSIBLE_BPM ? null : held;
};

/** Somme pondérée par le temps et temps couvert de `heartRateStats` : `avgBpm` vaut `sum / coveredS`. */
export interface HeartRateSums {
  sum: number;
  coveredS: number;
}

/**
 * Où en sont les sommes de `resumeHeartRateSums` : prochain point à lire,
 * suite en cours des FC valides (valeurs et dates, `runLength` premières),
 * son lissage après la dernière valeur close (`null` : pas encore commencé),
 * date du dernier point compté et sommes jusqu'à lui.
 */
export interface HeartRateSumsState extends HeartRateSums {
  next: number;
  values: number[];
  times: number[];
  runLength: number;
  filter: MeanFilterState | null;
  lastMs: number | null;
}

/**
 * Les sommes de `heartRateStats(points, smoothHeartRate(points, windowS, gapS), gapS)`,
 * reprises sur des points qui ne font que s'allonger (direct de
 * l'enregistrement) : `previous` est l'état rendu sur les premiers points
 * (mêmes valeurs), et seule la fin est relue, depuis la dernière FC lissée
 * dont la fenêtre est fermée par le temps. Mêmes additions dans le même
 * ordre : sommes identiques au calcul entier. `previous` est consommé (ses
 * tableaux sont prolongés) : ne reprendre que le dernier état rendu.
 */
export const resumeHeartRateSums = (
  points: readonly HeartRatePoint[],
  windowS: number,
  gapS: number,
  previous: HeartRateSumsState | null
): { sums: HeartRateSums; state: HeartRateSumsState } => {
  const state: HeartRateSumsState = previous
    ? { ...previous }
    : { next: 0, values: [], times: [], runLength: 0, filter: null, lastMs: null, sum: 0, coveredS: 0 };
  state.values.length = state.runLength;
  state.times.length = state.runLength;

  /** Un intervalle compté, comme `forEachCounted`. */
  const count = (into: HeartRateSums & { lastMs: number | null }, timeMs: number, bpm: number) => {
    const previousMs = into.lastMs;
    into.lastMs = timeMs;
    if (previousMs === null) return;
    const dtS = (timeMs - previousMs) / 1000;
    if (dtS <= 0 || dtS > gapS) return;
    into.sum += Math.round(bpm) * dtS;
    into.coveredS += dtS;
  };

  /** Lisse la suite en cours ; les valeurs closes (toutes, si la suite est finie) vont à l'état, les autres à une copie. */
  const smoothRun = (finished: boolean): (HeartRateSums & { lastMs: number | null }) | null => {
    if (state.values.length === 0) return null;
    let tail: (HeartRateSums & { lastMs: number | null }) | null = null;
    state.filter = meanFilterByTimeFrom(state.values, state.times, windowS, state.filter ?? meanFilterStart(state.values), (k, value, settled) => {
      if (settled || finished) count(state, state.times[k], value);
      else count((tail ??= { lastMs: state.lastMs, sum: state.sum, coveredS: state.coveredS }), state.times[k], value);
    });
    return tail;
  };

  for (let i = state.next; i < points.length; i++) {
    const hr = points[i].hr;
    if (!validBpm(hr)) continue;
    const last = state.times.length - 1;
    if (last >= 0 && points[i].timeMs - state.times[last] > gapS * 1000) {
      smoothRun(true);
      state.values = [];
      state.times = [];
      state.filter = null;
    }
    state.values.push(hr);
    state.times.push(points[i].timeMs);
  }
  state.next = points.length;
  state.runLength = state.values.length;
  const tail = smoothRun(false);
  const sums = tail ?? state;
  return { sums: { sum: sums.sum, coveredS: sums.coveredS }, state };
};

/** Données du pratiquant qui fixent les seuils et les zones (`RunnerProfile`). */
export interface HeartRateAthlete {
  hrMax: number | null;
  hrRest: number | null;
  /** S1 et S2 saisis à la main (test en laboratoire), à pied, en bpm. */
  hrThresholds?: readonly number[] | null;
  /** Bornes basses des zones 1 à 5 saisies avant les seuils (avant le 25/10), relues pour en tirer S1 et S2. */
  hrZones?: readonly number[] | null;
}

/**
 * Modèle des seuils et des zones (`HeartRateProfile.zoneModel`). S1 et S2 en
 * part de la réserve cardiaque, ou de la FC max sans FC de repos ; les zones
 * calées dessus : Z1 et Z2 sous S1, Z3 à S1, Z4 entre S1 et S2, Z5 au-dessus.
 */
export interface HeartRateZoneModel {
  /** S1 et S2 : repos + part × (FC max − repos). */
  reserveThresholds: readonly [number, number];
  /** S1 et S2 sans FC de repos : part × FC max. */
  maxThresholds: readonly [number, number];
  /** Débuts de Z1 et de Z2 : repos + part × (S1 − repos). */
  belowS1Reserve: readonly [number, number];
  /** Débuts de Z1 et de Z2 sans FC de repos : part × S1. */
  belowS1Max: readonly [number, number];
  /** Début de Z4 : S1 + part × (S2 − S1). */
  z4: number;
  /** Début de Z5 : S2 + part × (FC max − S2). */
  z5: number;
}

/** D'où viennent S1 et S2 : saisis, réserve cardiaque, FC max seule. */
export type ZoneMethod = 'saisis' | 'reserve' | 'max';

export interface HeartRateThresholds {
  /** Seuils à pied, en bpm. */
  s1: number;
  s2: number;
  method: ZoneMethod;
  /** FC max retenue ; `null` quand seuls des seuils saisis sont connus. */
  hrMax: number | null;
  /** FC max estimée par l'âge, faute d'être saisie. */
  estimated: boolean;
}

export interface HeartRateZones extends HeartRateThresholds {
  /** Bornes basses des zones 1 à 5, en bpm, croissantes. */
  bounds: number[];
  /** Décalage du sport, déjà ajouté à `s1` et `s2`. */
  offsetBpm: number;
}

/** Nombre de zones. */
export const ZONE_COUNT = 5;

/** FC max estimée par l'âge (Tanaka, 2001). */
export const estimateHrMax = (age: number): number => Math.round(208 - 0.7 * age);

/** Bornes personnalisées valides : 5 valeurs croissantes. */
export const isValidZoneBounds = (bounds: readonly number[] | null | undefined): bounds is readonly number[] =>
  Array.isArray(bounds) && bounds.length === ZONE_COUNT && bounds.every((b, k) => validBpm(b) && (k === 0 || b > bounds[k - 1]));

/** Seuils saisis valides : S1 puis S2, plus haut. */
export const isValidThresholds = (thresholds: readonly number[] | null | undefined): thresholds is readonly [number, number] =>
  Array.isArray(thresholds) && thresholds.length === 2 && validBpm(thresholds[0]) && validBpm(thresholds[1]) && thresholds[1] > thresholds[0];

/**
 * Seuils saisis : ceux de `hrThresholds`, sinon tirés des zones saisies avant
 * eux (S1 au début de Z3, S2 là où Z4 le placerait).
 */
const enteredThresholds = (athlete: HeartRateAthlete, model: HeartRateZoneModel): [number, number] | null => {
  if (isValidThresholds(athlete.hrThresholds)) return [Math.round(athlete.hrThresholds[0]), Math.round(athlete.hrThresholds[1])];
  if (!isValidZoneBounds(athlete.hrZones)) return null;
  const [, , z3, z4] = athlete.hrZones;
  return [Math.round(z3), Math.round(z3 + (z4 - z3) / model.z4)];
};

/**
 * S1 et S2 à pied : saisis d'abord ; sinon en part de la réserve cardiaque
 * (Karvonen) si la FC de repos est connue, de la FC max sinon ; FC max estimée
 * par l'âge si elle manque. `null` sans seuils saisis, FC max ni âge.
 */
export const heartRateThresholds = (athlete: HeartRateAthlete, age: number | null, model: HeartRateZoneModel): HeartRateThresholds | null => {
  const given = athlete.hrMax;
  const hrMax = given ?? (age !== null && age > 0 ? estimateHrMax(age) : null);
  const estimated = given === null && hrMax !== null;
  const entered = enteredThresholds(athlete, model);
  if (entered) return { s1: entered[0], s2: entered[1], method: 'saisis', hrMax, estimated };
  if (hrMax === null) return null;
  const rest = athlete.hrRest;
  if (rest !== null && rest < hrMax) {
    const [f1, f2] = model.reserveThresholds;
    return { s1: Math.round(rest + f1 * (hrMax - rest)), s2: Math.round(rest + f2 * (hrMax - rest)), method: 'reserve', hrMax, estimated };
  }
  const [f1, f2] = model.maxThresholds;
  return { s1: Math.round(f1 * hrMax), s2: Math.round(f2 * hrMax), method: 'max', hrMax, estimated };
};

/**
 * Zones du pratiquant pour un sport : S1 et S2 (`heartRateThresholds`)
 * décalés de `offsetBpm`, puis les 5 bornes calées dessus (`model`). Sans FC
 * max, Z5 commence juste au-dessus de S2. `null` sans seuils.
 */
export const heartRateZones = (
  athlete: HeartRateAthlete, age: number | null, model: HeartRateZoneModel, offsetBpm = 0
): HeartRateZones | null => {
  const thresholds = heartRateThresholds(athlete, age, model);
  if (thresholds === null) return null;
  const s1 = thresholds.s1 + offsetBpm;
  const s2 = thresholds.s2 + offsetBpm;
  const { hrMax } = thresholds;
  const rest = athlete.hrRest !== null && athlete.hrRest < s1 ? athlete.hrRest : null;
  const below = rest !== null
    ? model.belowS1Reserve.map((f) => rest + f * (s1 - rest))
    : model.belowS1Max.map((f) => f * s1);
  const z5 = hrMax !== null && hrMax > s2 ? s2 + model.z5 * (hrMax - s2) : s2 + 1;
  const bounds = [...below, s1, s1 + model.z4 * (s2 - s1), z5].map(Math.round);
  // Toujours croissantes, même resserrées par l'arrondi.
  for (let k = 1; k < bounds.length; k++) bounds[k] = Math.max(bounds[k], bounds[k - 1] + 1);
  return { ...thresholds, s1, s2, bounds, offsetBpm };
};

/** Secondes passées dans chaque zone, de « sous Z1 » (0) à Z5. */
export const timeInZones = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  bounds: readonly number[],
  gapS: number
): number[] => {
  const times = new Array<number>(bounds.length + 1).fill(0);
  forEachCounted(points, smoothed, gapS, (_, bpm, dtS) => (times[bandIndex(bpm, bounds)] += dtS));
  return times;
};

/** Coefficients du TRIMP de Banister : poids d'une minute = réserve × `a` × e^(`b` × réserve). */
export interface TrimpCoefficients {
  a: number;
  b: number;
}

/** Réglage du TRIMP (`HeartRateProfile.trimp`). */
export interface TrimpProfile {
  male: TrimpCoefficients;
  female: TrimpCoefficients;
  /** FC de repos supposée quand le pratiquant n'en a pas saisi, en bpm. */
  defaultRestBpm: number;
}

/** Ce sur quoi se calcule le TRIMP d'un pratiquant, pour un sport. */
export interface TrimpBasis {
  restBpm: number;
  /** FC max du pratiquant, décalée du sport (`HeartRateZones.offsetBpm`), en bpm. */
  maxBpm: number;
  coefficients: TrimpCoefficients;
  /** FC de repos supposée (`TrimpProfile.defaultRestBpm`), faute d'être saisie. */
  restAssumed: boolean;
  /** FC max estimée par l'âge, faute d'être saisie. */
  maxEstimated: boolean;
  /** Sexe non renseigné : coefficients des hommes. */
  sexAssumed: boolean;
}

/**
 * Base du TRIMP : FC de repos du pratiquant (sinon celle du réglage), FC max de
 * ses zones décalée du sport, coefficients de son sexe (des hommes sans sexe
 * renseigné, ceux de Banister). `null` sans FC max (ni saisie ni âge), ou si
 * la FC max ne dépasse pas la FC de repos.
 */
export const trimpBasis = (
  athlete: { hrRest: number | null; sex: 'f' | 'm' | null },
  zones: Pick<HeartRateZones, 'hrMax' | 'offsetBpm' | 'estimated'> | null,
  profile: TrimpProfile
): TrimpBasis | null => {
  if (!zones || zones.hrMax === null) return null;
  const maxBpm = zones.hrMax + zones.offsetBpm;
  const restBpm = athlete.hrRest ?? profile.defaultRestBpm;
  if (maxBpm <= restBpm) return null;
  return {
    restBpm, maxBpm,
    coefficients: athlete.sex === 'f' ? profile.female : profile.male,
    restAssumed: athlete.hrRest === null,
    maxEstimated: zones.estimated,
    sexAssumed: athlete.sex === null,
  };
};

/** Poids d'une minute à `bpm` : réserve × a × e^(b × réserve), réserve bornée à [0, 1]. */
export const trimpPerMinute = (bpm: number, basis: TrimpBasis): number => {
  const reserve = Math.min(1, Math.max(0, (bpm - basis.restBpm) / (basis.maxBpm - basis.restBpm)));
  return reserve * basis.coefficients.a * Math.exp(basis.coefficients.b * reserve);
};

/**
 * TRIMP de Banister (charge d'entraînement) : la somme, minute par minute, de
 * la réserve cardiaque pondérée par son exponentielle (`trimpPerMinute`), lue
 * sur l'histogramme de la FC (`heartRateHistogram`, rangé dans le résumé) :
 * la même valeur dans l'analyse, les statistiques et le profil.
 */
export const banisterTrimp = (histogram: HeartRateHistogram, basis: TrimpBasis): number =>
  histogram.seconds.reduce((sum, s, k) => sum + (s / 60) * trimpPerMinute(histogram.fromBpm + k, basis), 0);

/** Secondes par battement, de `fromBpm` à `fromBpm + seconds.length - 1` ; rangé dans le résumé. */
export interface HeartRateHistogram {
  fromBpm: number;
  seconds: number[];
}

/** Histogramme au battement près, réduit aux battements rencontrés ; `null` sans FC. */
export const heartRateHistogram = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  gapS: number
): HeartRateHistogram | null => {
  const byBpm = new Map<number, number>();
  forEachCounted(points, smoothed, gapS, (_, bpm, dtS) => byBpm.set(bpm, (byBpm.get(bpm) ?? 0) + dtS));
  if (byBpm.size === 0) return null;
  // Boucle plutôt que Math.min(...clés), comme pour toute série.
  let fromBpm = Infinity;
  let toBpm = -Infinity;
  for (const bpm of byBpm.keys()) {
    if (bpm < fromBpm) fromBpm = bpm;
    if (bpm > toBpm) toBpm = bpm;
  }
  const seconds = new Array<number>(toBpm - fromBpm + 1).fill(0);
  for (const [bpm, s] of byBpm) seconds[bpm - fromBpm] = Math.round(s);
  return { fromBpm, seconds };
};

/** TRIMP d'une trace (analyse) : celui de son histogramme, compté comme dans le résumé ; `null` sans FC comptée. */
export const trackTrimp = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  gapS: number,
  basis: TrimpBasis
): number | null => {
  const histogram = heartRateHistogram(points, smoothed, gapS);
  return histogram ? banisterTrimp(histogram, basis) : null;
};

/** Temps par zone tiré d'un histogramme, avec les zones du moment (statistiques). */
export const histogramZoneTimes = (histogram: HeartRateHistogram, bounds: readonly number[]): number[] => {
  const times = new Array<number>(bounds.length + 1).fill(0);
  histogram.seconds.forEach((s, k) => (times[bandIndex(histogram.fromBpm + k, bounds)] += s));
  return times;
};

export interface HeartRateDrift {
  /** Vitesse moyenne par battement de chaque moitié, en m/s par bpm. */
  firstRatio: number;
  secondRatio: number;
  /** Perte d'efficacité de la seconde moitié, en % : positive quand le cœur monte à vitesse égale. */
  driftPct: number;
}

/**
 * Dérive cardiaque : rapport vitesse / FC de la première moitié du temps actif
 * à FC, comparé à celui de la seconde. `null` sous `minS` secondes.
 */
export const heartRateDrift = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  speedsMs: readonly number[],
  active: readonly boolean[],
  gapS: number,
  minS: number
): HeartRateDrift | null => {
  const counted: { bpm: number; speed: number; dtS: number }[] = [];
  forEachCounted(points, smoothed, gapS, (i, bpm, dtS) => {
    if (active[i] && isFinite(speedsMs[i])) counted.push({ bpm, speed: speedsMs[i], dtS });
  });
  const totalS = counted.reduce((s, c) => s + c.dtS, 0);
  if (totalS < minS) return null;
  const halves = [{ speed: 0, bpm: 0 }, { speed: 0, bpm: 0 }];
  let elapsedS = 0;
  for (const c of counted) {
    const half = halves[elapsedS + c.dtS / 2 < totalS / 2 ? 0 : 1];
    half.speed += c.speed * c.dtS;
    half.bpm += c.bpm * c.dtS;
    elapsedS += c.dtS;
  }
  if (halves.some((h) => h.bpm <= 0 || h.speed <= 0)) return null;
  const [firstRatio, secondRatio] = halves.map((h) => h.speed / h.bpm);
  return { firstRatio, secondRatio, driftPct: ((firstRatio - secondRatio) / firstRatio) * 100 };
};

export interface EfficiencyBlock {
  /** Premier point du bloc. */
  index: number;
  speedMs: number;
  bpm: number;
  /** Moitié du temps actif à FC où tombe le bloc : 0 ou 1. */
  half: 0 | 1;
}

/**
 * Nuage FC / vitesse : moyennes par blocs de `blockS` secondes de temps actif
 * à FC, un bloc interrompu par une pause ou un trou étant abandonné.
 */
export const efficiencyBlocks = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  speedsMs: readonly number[],
  active: readonly boolean[],
  gapS: number,
  blockS: number
): EfficiencyBlock[] => {
  const raw: { index: number; speedMs: number; bpm: number; atS: number }[] = [];
  let block: { index: number; speed: number; bpm: number; s: number } | null = null;
  let last = -1;
  let elapsedS = 0;
  forEachCounted(points, smoothed, gapS, (i, bpm, dtS, from) => {
    if (!active[i] || !isFinite(speedsMs[i])) return;
    if (block !== null && last !== from) block = null;
    block ??= { index: from, speed: 0, bpm: 0, s: 0 };
    block.speed += speedsMs[i] * dtS;
    block.bpm += bpm * dtS;
    block.s += dtS;
    elapsedS += dtS;
    last = i;
    if (block.s >= blockS) {
      raw.push({ index: block.index, speedMs: block.speed / block.s, bpm: block.bpm / block.s, atS: elapsedS - block.s / 2 });
      block = null;
    }
  });
  return raw.map(({ atS, ...b }) => ({ ...b, half: atS < elapsedS / 2 ? 0 : 1 }));
};

export interface SpanHeartRate {
  avgBpm: number;
  maxBpm: number;
  /** Baisse de la FC `recoveryS` après la fin, en bpm ; `null` sans FC à ce moment. */
  recoveryBpm: number | null;
}

/** FC d'un passage (une répétition), de `start` à `end` inclus ; `null` sans FC. */
export const spanHeartRate = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  start: number,
  end: number,
  gapS: number,
  recoveryS: number
): SpanHeartRate | null => {
  let sum = 0;
  let coveredS = 0;
  let maxBpm = 0;
  // La FC lissée telle quelle, pas arrondie : arrondies à la fin.
  forEachCounted(points, smoothed, gapS, (i, _, dtS) => {
    const bpm = smoothed[i] as number;
    sum += bpm * dtS;
    coveredS += dtS;
    maxBpm = Math.max(maxBpm, bpm);
  }, start, end);
  if (coveredS === 0) return null;
  const endBpm = smoothed[end];
  let recoveryBpm: number | null = null;
  if (endBpm !== null && endBpm !== undefined) {
    const targetMs = points[end].timeMs + recoveryS * 1000;
    let j = end;
    while (j + 1 < points.length && points[j + 1].timeMs <= targetMs) j++;
    const near = j + 1 < points.length && points[j + 1].timeMs - targetMs < targetMs - points[j].timeMs ? j + 1 : j;
    const later = smoothed[near];
    if (j > end && later !== null && Math.abs(points[near].timeMs - targetMs) <= gapS * 1000) recoveryBpm = Math.round(endBpm - later);
  }
  return { avgBpm: Math.round(sum / coveredS), maxBpm: Math.round(maxBpm), recoveryBpm };
};

/**
 * Passages d'une zone, à montrer sur la carte : les suites d'intervalles
 * comptés dont la FC tombe dans la zone, coupées à chaque changement de zone
 * et à chaque trou. Chaque passage est une suite de positions `[lat, lon]`.
 */
export const heartRateZonePaths = (
  points: readonly (HeartRatePoint & { lat: number; lon: number })[],
  smoothed: readonly (number | null)[],
  bounds: readonly number[],
  zone: number,
  gapS: number
): [number, number][][] => {
  const steps: (TrackStep & { bpm: number })[] = [];
  forEachCounted(points, smoothed, gapS, (i, bpm, _, from) => steps.push({ from, to: i, bpm }));
  return pathsWhere(points, steps, (s) => bandIndex(s.bpm, bounds) === zone);
};

/** FC d'une plage de temps (une répétition du fractionné), de `startMs` à `endMs` ; `null` sans FC. */
export const timeSpanHeartRate = (
  points: readonly HeartRatePoint[],
  smoothed: readonly (number | null)[],
  startMs: number,
  endMs: number,
  gapS: number,
  recoveryS: number
): SpanHeartRate | null => {
  const start = firstIndexAtOrAfterTime(points, startMs);
  const end = lastIndexAtOrBeforeTime(points, endMs);
  return end > start ? spanHeartRate(points, smoothed, start, end, gapS, recoveryS) : null;
};
