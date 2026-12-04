import { isFiniteNumber, isObject, roundTo } from '../core/basics';
import { haversineDistance } from '../core/geo';
import { hasPositions, sportFamily } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { WATER_KINDS, type FoundWater, type PlaceSearchResult } from '../planning/placeQuery';

/**
 * Lieu d'une session (lot 215) : le plan d'eau de la mise à l'eau en voile et
 * en surf (plage, port, baie, plan d'eau nommés), sinon la commune ; à pied et
 * à vélo, la commune du départ, et celle de l'arrivée si elle est loin. Cherché
 * une fois, gardé dans la fiche (`SessionRecord.place`), il donne le nom
 * calculé de la session (`library/sessionName.ts`).
 *
 * Un lieu corrigé par l'utilisateur (`user`) vaut pour les sessions parties
 * du même endroit (`appris`) ; un lieu déjà trouvé tout près est repris sans
 * requête. Pur : la recherche sur le réseau est dans `planning/placeQuery.ts`,
 * la file qui l'appelle dans la bibliothèque.
 */

/** Une position du résumé, arrondie au mètre. */
export interface SummaryPoint {
  lat: number;
  lon: number;
}

/** Position du résumé, en degrés décimaux arrondis à 5 décimales (environ un mètre). */
export const summaryPoint = (lat: number, lon: number): SummaryPoint => ({ lat: roundTo(lat, 5), lon: roundTo(lon, 5) });

/** Position relue, `null` si elle est mal formée ou hors des bornes. */
export const readSummaryPoint = (raw: unknown): SummaryPoint | null =>
  isObject(raw) && isFiniteNumber(raw.lat) && isFiniteNumber(raw.lon) && Math.abs(raw.lat) <= 90 && Math.abs(raw.lon) <= 180
    ? { lat: raw.lat, lon: raw.lon }
    : null;

/** Recherche d'un lieu : le plan d'eau (voile, surf), ou la commune. */
export type PlaceSearch = 'eau' | 'commune';

/** Ce qu'est le lieu trouvé : un plan d'eau, ou une commune. */
export type PlaceKind = 'eau' | 'commune';

/** D'où vient le lieu : OpenStreetMap, l'utilisateur, ou un lieu corrigé tout près (`appris`). */
export type PlaceSource = 'osm' | 'user' | 'appris';

/** Version du choix du lieu : un lieu d'OpenStreetMap d'une version antérieure est cherché de nouveau. */
export const PLACE_VERSION = 1;

/** Lieu d'une session, rangé dans sa fiche. */
export interface SessionPlace {
  /** Nom du lieu ; `null` : cherché, rien trouvé. */
  name: string | null;
  /**
   * Lieu de l'arrivée, si elle est loin du départ et n'a pas le même nom : sa commune à pied et à vélo, son plan
   * d'eau (sinon sa commune) en voile et en surf.
   */
  to?: string;
  /**
   * Plan d'eau : vrai si l'arrivée a été cherchée (lot 246), même sans `to` trouvé. Un lieu d'avant, sans elle,
   * est cherché de nouveau quand l'arrivée est loin (`needsPlaceSearch`), sans changer `PLACE_VERSION`.
   */
  endSearched?: boolean;
  kind: PlaceKind;
  /** Recherche qui l'a donné (celle de la famille de la session à ce moment) : une autre famille le fait chercher de nouveau. */
  search: PlaceSearch;
  source: PlaceSource;
  version: number;
  /** Instant de la recherche (ou de la correction), au format ISO. */
  fetchedAt: string;
}

const isPlaceSearch = (value: unknown): value is PlaceSearch => value === 'eau' || value === 'commune';

const placeText = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** Lieu relu, `null` s'il est mal formé. */
export const readSessionPlace = (raw: unknown): SessionPlace | null => {
  if (!isObject(raw) || !isPlaceSearch(raw.kind) || !isPlaceSearch(raw.search)) return null;
  if (raw.source !== 'osm' && raw.source !== 'user' && raw.source !== 'appris') return null;
  if (!isFiniteNumber(raw.version) || typeof raw.fetchedAt !== 'string') return null;
  if (raw.name !== null && placeText(raw.name) === null) return null;
  const name = raw.name === null ? null : placeText(raw.name);
  const to = name === null ? null : placeText(raw.to);
  return {
    ...raw,
    name,
    ...(to ? { to } : {}),
    kind: raw.kind,
    search: raw.search,
    source: raw.source,
    version: raw.version,
    fetchedAt: raw.fetchedAt,
  } as SessionPlace;
};

/**
 * Seuils du lieu, en mètres (règle 3) : rayon où chercher un plan d'eau autour
 * de la mise à l'eau ; distance départ-arrivée au-delà de laquelle la commune de
 * l'arrivée est cherchée (« Montpellier → Sète »), et celle, plus courte, au-delà
 * de laquelle le plan d'eau de l'arrivée l'est en voile et en surf (une descente
 * au vent, « Carnon-Plage → Palavas ») ; rayon où un lieu corrigé vaut pour une
 * autre session ; rayon où un lieu déjà trouvé est repris sans requête ; rayon où
 * un nom de lieu corrigé renomme les lieux du même nom (lot 246).
 */
export const PLACE_DEFAULTS = {
  waterRadiusM: 1500,
  arrivalMinM: 5000,
  waterArrivalMinM: 2000,
  learnRadiusM: 500,
  reuseRadiusM: 200,
  renameRadiusM: 3000,
} as const;

export type PlaceParams = { readonly [K in keyof typeof PLACE_DEFAULTS]: number };

/** Recherche d'un calcul : le plan d'eau en voile et en surf, la commune ailleurs ; `null` sans calcul ni positions (muscu, nuit). */
export const placeSearchOf = (sport: SportType | null): PlaceSearch | null => {
  if (sport === null || !hasPositions(sport)) return null;
  const family = sportFamily(sport);
  return family === 'voile' || family === 'surf' ? 'eau' : 'commune';
};

const distanceM = (a: SummaryPoint, b: SummaryPoint): number => haversineDistance(a.lat, a.lon, b.lat, b.lon);

/** Ce qu'une session donne au choix de son lieu : son calcul, son départ et son arrivée, son lieu. */
export interface PlaceHolder {
  sport: SportType | null;
  summary: { start?: SummaryPoint; end?: SummaryPoint };
  place?: SessionPlace;
}

/**
 * Vrai si l'arrivée est à chercher : plus loin du départ que `arrivalMinM` à pied et à vélo, que
 * `waterArrivalMinM` en voile et en surf.
 */
export const needsArrival = (session: PlaceHolder, params: PlaceParams): boolean => {
  const { start, end } = session.summary;
  const search = placeSearchOf(session.sport);
  if (search === null || start === undefined || end === undefined) return false;
  return distanceM(start, end) > (search === 'eau' ? params.waterArrivalMinM : params.arrivalMinM);
};

/**
 * Vrai si le lieu de la session est à chercher : elle a un départ et une
 * recherche, et pas de lieu, ou un lieu d'OpenStreetMap d'une version
 * antérieure ou d'une autre recherche (famille changée), ou un plan d'eau
 * trouvé avant que l'arrivée ne soit cherchée sur l'eau (lot 246), si elle
 * est loin. Un lieu corrigé ou appris n'est jamais cherché de nouveau.
 */
export const needsPlaceSearch = (session: PlaceHolder, params: PlaceParams): boolean => {
  const search = placeSearchOf(session.sport);
  const start = session.summary.start;
  // 0, 0 : la position vide de certaines applications (salle, tapis), pas un lieu.
  if (search === null || start === undefined || (start.lat === 0 && start.lon === 0)) return false;
  const { place } = session;
  if (!place) return true;
  if (place.source !== 'osm') return false;
  if (place.version < PLACE_VERSION || place.search !== search) return true;
  return search === 'eau' && place.to === undefined && place.endSearched !== true && needsArrival(session, params);
};

/** La plus proche des sessions de `others` qui répondent à `keep`, à moins de `radiusM` de `start`. */
const nearest = <T extends PlaceHolder>(
  start: SummaryPoint, others: readonly T[], radiusM: number, keep: (other: T) => boolean
): T | null => {
  let best: T | null = null;
  let bestM = Infinity;
  for (const other of others) {
    const at = other.summary.start;
    if (!at || !keep(other)) continue;
    const d = distanceM(start, at);
    if (d <= radiusM && d < bestM) {
      best = other;
      bestM = d;
    }
  }
  return best;
};

/** Lieu appris d'un lieu corrigé : son nom seul (pas d'arrivée), pour une session dont la recherche est `search`. */
export const learnedPlace = (from: SessionPlace, search: PlaceSearch, fetchedAt: string): SessionPlace => ({
  name: from.name, kind: from.kind, search, source: 'appris', version: PLACE_VERSION, fetchedAt,
});

/**
 * Lieu d'une session tiré des autres, sans requête, ou `null` s'il faut
 * demander : d'abord le lieu corrigé le plus proche à moins de `learnRadiusM`
 * (`appris`) ; sinon un lieu d'OpenStreetMap à moins de `reuseRadiusM`, de la
 * même recherche et de la version courante, recopié, pourvu qu'aucune des deux
 * n'ait d'arrivée à chercher.
 */
export const localPlace = (
  session: PlaceHolder, others: readonly PlaceHolder[], params: PlaceParams, fetchedAt: string
): SessionPlace | null => {
  const search = placeSearchOf(session.sport);
  const start = session.summary.start;
  if (search === null || !start) return null;
  const learned = nearest(start, others, params.learnRadiusM, (o) => o.place?.source === 'user' && o.place.name !== null);
  if (learned?.place) return learnedPlace(learned.place, search, fetchedAt);
  if (needsArrival(session, params)) return null;
  const reused = nearest(start, others, params.reuseRadiusM, (o) =>
    o !== session && o.place?.source === 'osm' && o.place.version === PLACE_VERSION && o.place.search === search
    && o.place.to === undefined && !needsArrival(o, params));
  return reused?.place ? { ...reused.place, fetchedAt } : null;
};

/**
 * Plan d'eau nommé autour de `at` : la première sorte présente dans l'ordre de `WATER_KINDS`, et dans cette sorte
 * le plus proche ; `null` s'il n'y en a pas.
 */
const waterAt = (water: readonly FoundWater[], at: SummaryPoint): string | null => {
  for (const kind of WATER_KINDS) {
    const candidates = water
      .filter((w) => w.kind === kind)
      .map((w) => ({ name: w.name, d: w.lat === null || w.lon === null ? Infinity : distanceM(at, { lat: w.lat, lon: w.lon }) }))
      .sort((a, b) => a.d - b.d);
    if (candidates.length > 0) return candidates[0].name;
  }
  return null;
};

/**
 * Lieu choisi dans la réponse du serveur. Recherche du plan d'eau : la
 * première sorte présente dans l'ordre plage, port, baie, plan d'eau, et dans
 * cette sorte le plus proche du départ ; à défaut la commune du départ.
 * Plan d'eau avec une arrivée cherchée (`end`, lot 246) : celui de l'arrivée
 * choisi de même autour d'elle (`waterEnd`), à défaut sa commune, devient `to`
 * s'il n'a pas le nom du départ ; `endSearched` le retient.
 * Recherche de la commune : celle du départ, et celle de l'arrivée si elle en
 * diffère (`to`). Rien : `name` à `null`.
 */
export const choosePlace = (
  found: PlaceSearchResult, search: PlaceSearch, start: SummaryPoint, fetchedAt: string, end: SummaryPoint | null = null
): SessionPlace => {
  const base = { search, source: 'osm' as const, version: PLACE_VERSION, fetchedAt };
  if (search === 'eau') {
    const departure = waterAt(found.water, start);
    const name = departure ?? found.startCommune;
    const kind: PlaceKind = departure !== null ? 'eau' : 'commune';
    if (end === null) return { name, kind, ...base };
    const arrivalWater = waterAt(found.waterEnd ?? [], end);
    const arrival = arrivalWater ?? found.endCommune;
    // Rien au départ (en mer, hors de toute commune) : l'arrivée seule nomme la session.
    if (name === null) return { name: arrival, kind: arrivalWater !== null ? 'eau' : 'commune', ...base, endSearched: true };
    const to = arrival !== null && arrival.toLocaleLowerCase('fr') !== name.toLocaleLowerCase('fr') ? arrival : null;
    return { name, ...(to ? { to } : {}), kind, ...base, endSearched: true };
  }
  const name = found.startCommune ?? found.endCommune;
  const to = found.startCommune !== null && found.endCommune !== null && found.endCommune !== found.startCommune ? found.endCommune : null;
  return { name, ...(to ? { to } : {}), kind: 'commune', ...base };
};

/**
 * Sessions qui prennent un lieu corrigé à `start` : celles parties à moins de
 * `learnRadiusM`, qui ont une recherche, sauf celles corrigées à la main.
 */
export const learnedPlaceTargets = <T extends PlaceHolder>(start: SummaryPoint, sessions: readonly T[], params: PlaceParams): T[] =>
  sessions.filter((s) => {
    const at = s.summary.start;
    return at !== undefined && placeSearchOf(s.sport) !== null && s.place?.source !== 'user' && distanceM(start, at) <= params.learnRadiusM;
  });

/** Un nom de lieu changé par une correction (lot 246) : `from` devient `to`, au départ ou à l'arrivée (`at`) de la session corrigée. */
export interface PlaceRename {
  from: string;
  to: string;
  at: SummaryPoint;
}

/**
 * Noms changés par une correction : le départ (au point de départ) et l'arrivée (au point d'arrivée) dont un nom
 * devient un autre. Un lieu sans nom avant, ou une arrivée retirée, ne renomme rien.
 */
export const placeRenames = (
  before: SessionPlace | undefined, after: SessionPlace, summary: PlaceHolder['summary']
): PlaceRename[] => {
  const renames: PlaceRename[] = [];
  const add = (from: string | null | undefined, to: string | null | undefined, at: SummaryPoint | undefined): void => {
    if (from && to && from !== to && at) renames.push({ from, to, at });
  };
  add(before?.name, after.name, summary.start);
  add(before?.to, after.to, summary.end);
  return renames;
};

/**
 * Nouveau nom d'un lieu nommé `name` en `at` : celui du changement dont l'ancien nom s'écrit exactement pareil
 * (accents et casse comptent) et dont le point est à moins de `renameRadiusM`, le plus proche ; départs et
 * arrivées se répondent dans les deux sens. `null` sinon.
 */
const renameFor = (
  name: string | null | undefined, at: SummaryPoint | undefined, renames: readonly PlaceRename[], params: PlaceParams
): string | null => {
  if (!name || !at) return null;
  let best: string | null = null;
  let bestM = Infinity;
  for (const r of renames) {
    if (r.from !== name) continue;
    const d = distanceM(at, r.at);
    if (d <= params.renameRadiusM && d < bestM) {
      best = r.to;
      bestM = d;
    }
  }
  return best;
};

/**
 * Lieu d'une autre session après une correction (lot 246) : son nom (lu à son départ) et son arrivée (lue à son
 * arrivée) prennent le nouveau nom s'ils portaient exactement l'ancien, à moins de `renameRadiusM` du point
 * corrigé ; un autre nom, même tout près, ne bouge pas. Un lieu corrigé à la main le reste, les autres deviennent
 * appris. Rend `place` lui-même si rien ne change.
 */
export const renamedPlace = (
  place: SessionPlace, renames: readonly PlaceRename[], summary: PlaceHolder['summary'], params: PlaceParams
): SessionPlace => {
  const name = renameFor(place.name, summary.start, renames, params);
  const to = renameFor(place.to, summary.end, renames, params);
  if (name === null && to === null) return place;
  return {
    ...place,
    ...(name !== null ? { name } : {}),
    ...(to !== null ? { to } : {}),
    source: place.source === 'user' ? 'user' : 'appris',
  };
};
