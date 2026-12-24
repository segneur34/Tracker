import { haversineDistance } from './geo';
import { firstIndexAtOrAfter } from './search';

/**
 * Vitesse écrite trop basse en plein vol (lot 339, 24/12). En voile, la
 * vitesse du téléphone chute parfois d'un coup, à la moitié ou moins, alors que
 * ses positions avancent toujours à la même allure : 1,4 à 2 % de la distance
 * d'une sortie de wing, un vol coupé, une manœuvre dite ratée. La vitesse
 * perdue (`lostSpeed.ts`) ne reprend qu'un 0 pile ; ici, elle est faible.
 *
 * Un point est relevé quand, sur `windowS` centrées sur lui, le déplacement net
 * des positions dépasse nettement ce que les vitesses annoncent : un chemin
 * réel n'est jamais plus court que son déplacement net, la vitesse est donc
 * trop basse. Il prend la plus basse de deux vitesses des positions, la corde
 * courte autour de lui (`chordS`, qui garde les creux) et le déplacement net de
 * la fenêtre : au moment où la vitesse décroche, les positions se recalent
 * parfois d'un coup, et la corde seule en faisait une vitesse max inventée.
 * Jamais plus bas que sa vitesse écrite.
 *
 * En cas de doute, rien n'est relevé : une pause, un point dont la position a
 * sauté, un pas trop long pour dire ce qui s'y passe ou bien trop rapide pour
 * l'allure du passage. Un 0 laissé à 0 par `lostSpeed.ts` (plus de 30 s) y
 * reste, et n'accuse pas ses voisins : il compte pour la corde de son pas.
 *
 * Tout se lit autour du point, sans somme glissante, la fenêtre bornée à la
 * date près : le même résultat à toute cadence (règle 2), et le calcul repris
 * du direct (`resumeKinematics`) égal au calcul entier au bit près.
 */
export interface LowSpeedOptions {
  /** Durée de la fenêtre centrée où les positions démentent la vitesse écrite, en secondes. */
  windowS: number;
  /** Démentie : un déplacement net de plus de `minExcessRatio` fois la distance que les vitesses annoncent, sans dimension… */
  minExcessRatio: number;
  /** … et de plus de `minNetMs` en moyenne, en m/s : à l'arrêt, une position dérive. */
  minNetMs: number;
  /** Un saut de position dans la fenêtre : un pas plus rapide que `jumpRatio` fois le déplacement net moyen… */
  jumpRatio: number;
  /** … et `jumpMarginMs` de plus, en m/s. */
  jumpMarginMs: number;
  /** Durée de la corde centrée qui donne la vitesse, et pas le plus long d'une fenêtre lisible, en secondes. */
  chordS: number;
}

/** La trace où se lisent vitesses et positions. */
export interface LowSpeedTrack {
  points: ReadonlyArray<{ lat: number; lon: number; speedMs?: number; segmentStart?: boolean }>;
  timesMs: readonly number[];
  /** Corde de chaque pas, en mètres. */
  chordsM: readonly number[];
  /** Vitesses brutes, en m/s, faux départ et vitesse perdue repris. */
  speedsMs: readonly number[];
  /** Points dont la position a sauté puis est revenue (`detourSpikes`), croissants. */
  spikes: readonly number[];
}

/** Jusqu'à combien de secondes après un point sa vitesse relevée peut dépendre de la trace (majorant). */
export const lowSpeedReachS = (options: LowSpeedOptions): number => options.windowS / 2 + options.chordS;

/**
 * Vitesses brutes de `track`, celles que les positions démentent relevées, à
 * partir de `from` : les valeurs d'avant sont celles de `prefix`, tronqué puis
 * prolongé sur place (`from` à 0 et `prefix` nul : toute la trace).
 *
 * `first` : premier point qui peut l'être (fin du faux départ). `limit` :
 * premier point pas encore connu pour de bon, le dernier de la trace au plus
 * tard ; aucune fenêtre ne l'atteint. Une
 * fenêtre doit aussi être suivie d'un point du même segment : le dernier peut
 * encore se révéler un saut de position, et le direct, qui calcule segment par
 * segment, décide alors comme l'analyse au bord d'une pause.
 */
export const raisedSpeedsFrom = (
  track: LowSpeedTrack, options: LowSpeedOptions,
  { from, first, limit }: { from: number; first: number; limit: number }, prefix: number[] | null
): number[] => {
  const { points, timesMs, chordsM, speedsMs, spikes } = track;
  const n = points.length;
  const maxStepMs = options.chordS * 1000;

  // Ce que `walk` a lu : bout atteint, distance annoncée et pas le plus rapide, posés là plutôt que dans un objet par point.
  let endIndex = 0;
  let endLat = 0;
  let endLon = 0;
  let claimedM = 0;
  let fastestMs = 0;
  /**
   * Suit la trace depuis le point `i`, dans le sens `step`, sur `halfMs` exactement (bout interpolé dans son pas) ;
   * faux si quelque chose l'en empêche.
   */
  const walk = (i: number, step: -1 | 1, halfMs: number): boolean => {
    for (let j = i; ; j += step) {
      const next = j + step;
      const arrival = step === 1 ? next : j;
      if (arrival < 1 || arrival >= limit || points[arrival].segmentStart) return false;
      const dtMs = timesMs[arrival] - timesMs[arrival - 1];
      if (dtMs < 0 || dtMs > maxStepMs) return false;
      const ends = Math.abs(timesMs[next] - timesMs[i]) >= halfMs;
      // Part du pas qui tient dans la fenêtre.
      const share = !ends ? 1 : dtMs > 0 ? Math.abs(timesMs[i] + step * halfMs - timesMs[j]) / dtMs : 0;
      if (dtMs > 0) {
        claimedM += share * (speedsMs[arrival] === 0 ? chordsM[arrival] : (speedsMs[arrival] * dtMs) / 1000);
        fastestMs = Math.max(fastestMs, chordsM[arrival] / (dtMs / 1000));
      }
      if (!ends) continue;
      if (step === 1 && points[next + 1].segmentStart) return false;
      endIndex = next;
      endLat = points[j].lat + share * (points[next].lat - points[j].lat);
      endLon = points[j].lon + share * (points[next].lon - points[j].lon);
      return true;
    }
  };
  /** Déplacement net de `durationS` centrées sur le point `i`, en mètres ; `NaN` si la trace ne le dit pas. */
  const netM = (i: number, durationS: number): number => {
    const halfMs = durationS * 500;
    if (!walk(i, -1, halfMs)) return NaN;
    const startIndex = endIndex;
    const startLat = endLat;
    const startLon = endLon;
    if (!walk(i, 1, halfMs) || spikes[firstIndexAtOrAfter(spikes, startIndex)] <= endIndex) return NaN;
    return haversineDistance(startLat, startLon, endLat, endLon);
  };

  const raised = prefix ?? [];
  raised.length = from;
  for (let i = from; i < n; i++) {
    const ownMs = speedsMs[i];
    raised.push(ownMs);
    if (i < first || !(ownMs > 0) || points[i].speedMs === undefined) continue;
    claimedM = 0;
    fastestMs = 0;
    const windowM = netM(i, options.windowS);
    const windowMs = windowM / options.windowS;
    // Écrit pour qu'un `NaN` ne relève rien.
    const denied = windowMs > options.minNetMs && windowM > options.minExcessRatio * claimedM
      && fastestMs <= options.jumpRatio * windowMs + options.jumpMarginMs;
    if (denied) raised[i] = Math.max(ownMs, Math.min(netM(i, options.chordS) / options.chordS, windowMs));
  }
  return raised;
};
