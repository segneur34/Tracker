import { toRad } from '../core/angles';
import type { TrackBounds } from '../core/displayConfig';
import { EARTH_RADIUS_M, haversineDistance, planeProjection } from '../core/geo';
import type { LatLon } from '../core/types';
import type { OutingTrack } from './outingTrack';

/**
 * Endroits de la carte des sorties (lot 345) : les sorties regroupées par leur
 * départ, tiré de la fiche (`summary.start`), sans lire un seul GPX. Le départ
 * le plus entouré à `radiusM` devient un centre et prend ses voisins, puis on
 * recommence avec ceux qui restent : un endroit ne s'étend jamais de proche en
 * proche. Une longue sortie est à son départ, où qu'elle aille. Pur ; le
 * résultat ne dépend pas de l'ordre des sorties reçues.
 */

export interface OutingPlaceOptions {
  /** Distance au plus, en mètres, entre un départ et le centre de son endroit. */
  radiusM: number;
  /** Deux endroits de même nom dont les centres sont plus près que cela n'en font qu'un. */
  mergeSameNameM: number;
}

export const OUTING_PLACE_DEFAULTS: OutingPlaceOptions = { radiusM: 5000, mergeSameNameM: 10_000 };

/** Nom d'un endroit dont aucune sortie ne porte de lieu. */
export const UNKNOWN_PLACE = 'Lieu inconnu';

/** Départ d'une sortie. */
export interface OutingStart {
  file: string;
  startMs: number;
  start: LatLon;
  /** Nom de son lieu, `null` s'il n'en a pas. */
  placeName: string | null;
}

export interface OutingPlace {
  /** Fichier de la sortie dont le départ est le centre : une clé, qui peut changer quand une sortie s'ajoute. */
  id: string;
  name: string;
  center: LatLon;
  /** Fichiers des sorties de l'endroit, de la plus récente à la plus ancienne. */
  files: string[];
}

/** Départs du plus ancien au plus récent, puis par nom de fichier : l'ordre qui départage les égalités. */
const byAge = (a: OutingStart, b: OutingStart): number => a.startMs - b.startMs || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);

/** Nom le plus fréquent des sorties ; à égalité, celui dont une sortie est la plus proche du centre. */
const placeNameOf = (members: readonly OutingStart[], center: LatLon): string => {
  const names = new Map<string, { count: number; nearestM: number }>();
  for (const { placeName, start } of members) {
    if (placeName === null) continue;
    const distanceM = haversineDistance(center.lat, center.lon, start.lat, start.lon);
    const known = names.get(placeName);
    names.set(placeName, { count: (known?.count ?? 0) + 1, nearestM: Math.min(known?.nearestM ?? Infinity, distanceM) });
  }
  const [best] = [...names].sort(([nameA, a], [nameB, b]) =>
    b.count - a.count || a.nearestM - b.nearestM || nameA.localeCompare(nameB));
  return best ? best[0] : UNKNOWN_PLACE;
};

/**
 * Endroits des départs reçus, du plus fréquenté au moins fréquenté ; à égalité, le plus récemment fréquenté d'abord.
 * Le voisinage se mesure à la corde entre deux directions depuis le centre de la Terre : exact partout, sans
 * trigonométrie par paire.
 */
export const outingPlaces = (starts: readonly OutingStart[], { radiusM, mergeSameNameM }: OutingPlaceOptions = OUTING_PLACE_DEFAULTS): OutingPlace[] => {
  const list = [...starts].sort(byAge);
  const n = list.length;
  const unit = new Float64Array(3 * n);
  list.forEach(({ start }, i) => {
    const cosLat = Math.cos(toRad(start.lat));
    unit[3 * i] = cosLat * Math.cos(toRad(start.lon));
    unit[3 * i + 1] = cosLat * Math.sin(toRad(start.lon));
    unit[3 * i + 2] = Math.sin(toRad(start.lat));
  });
  const limit = (2 * Math.sin(Math.min(Math.PI, radiusM / EARTH_RADIUS_M) / 2)) ** 2;
  const near = (i: number, j: number): boolean => {
    const dx = unit[3 * i] - unit[3 * j];
    const dy = unit[3 * i + 1] - unit[3 * j + 1];
    const dz = unit[3 * i + 2] - unit[3 * j + 2];
    return dx * dx + dy * dy + dz * dz <= limit;
  };

  /** Voisins encore libres de chaque départ, lui compris. */
  const around = new Int32Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!near(i, j)) continue;
      around[i]++;
      around[j]++;
    }
  }
  const taken = new Uint8Array(n);
  const groups: { center: OutingStart; members: OutingStart[] }[] = [];
  for (let left = n; left > 0;) {
    let center = -1;
    for (let i = 0; i < n; i++) if (!taken[i] && (center < 0 || around[i] > around[center])) center = i;
    const members: number[] = [];
    for (let i = 0; i < n; i++) if (!taken[i] && near(center, i)) members.push(i);
    for (const m of members) taken[m] = 1;
    for (const m of members) for (let i = 0; i < n; i++) if (!taken[i] && near(m, i)) around[i]--;
    left -= members.length;
    groups.push({ center: list[center], members: members.map((i) => list[i]) });
  }

  const places: { center: OutingStart; members: OutingStart[]; name: string }[] = [];
  for (const { center, members } of groups) {
    const name = placeNameOf(members, center.start);
    const same = name === UNKNOWN_PLACE ? undefined : places.find((p) => p.name === name
      && haversineDistance(p.center.start.lat, p.center.start.lon, center.start.lat, center.start.lon) <= mergeSameNameM);
    if (same) same.members.push(...members);
    else places.push({ center, members, name });
  }
  return places
    .map(({ center, members, name }) => ({ center, name, members: [...members].sort((a, b) => byAge(b, a)) }))
    .sort((a, b) => b.members.length - a.members.length || byAge(b.members[0], a.members[0]))
    .map(({ center, name, members }) => ({ id: center.file, name, center: center.start, files: members.map((m) => m.file) }));
};

/**
 * Emprise à cadrer pour un endroit : les points de ses traces à `radiusM` au plus de son centre, sans quoi une seule
 * longue sortie rendrait les autres illisibles ; `null` sans aucun point (rien de lu encore).
 */
export const placeBounds = (center: LatLon, tracks: Iterable<OutingTrack>, { radiusM }: Pick<OutingPlaceOptions, 'radiusM'> = OUTING_PLACE_DEFAULTS): TrackBounds | null => {
  const { to } = planeProjection(center.lat, center);
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const track of tracks) {
    for (let i = 0; i + 1 < track.length; i += 2) {
      const lat = track[i];
      const lon = track[i + 1];
      const { x, y } = to({ lat, lon });
      if (x * x + y * y > radiusM * radiusM) continue;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
    }
  }
  return south === Infinity ? null : [[south, west], [north, east]];
};

/** Emprise d'un carré de `halfM` de part et d'autre d'un centre : cadrage d'un endroit dont rien n'est lu encore. */
export const boundsAround = (center: LatLon, halfM: number): TrackBounds => {
  const { from } = planeProjection(center.lat, center);
  const low = from({ x: -halfM, y: -halfM });
  const high = from({ x: halfM, y: halfM });
  return [[low.lat, low.lon], [high.lat, high.lon]];
};
