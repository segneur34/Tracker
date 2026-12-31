import { isObject } from '../core/basics';
import { planeProjection } from '../core/geo';
import { parseGpx } from '../core/gpxParser';
import { simplifyPlane } from '../core/simplify';
import type { LatLon, SportType } from '../core/types';
import type { SessionSummary } from './record';
import { analysisTrack } from './summary';

/**
 * Trace réduite d'une sortie pour la carte de toutes les sorties (lot 345) :
 * calculs purs du document que range `library/outingTrackStore.ts`. La trace y
 * est d'une seule couleur : Douglas-Peucker convient, contrairement aux
 * vignettes, dont il effacerait le dégradé. Les points sont des entiers (cent
 * millièmes de degré, un mètre environ) codés en écarts. Rien de tout cela
 * dans la fiche ni dans le dossier mémoire : recalculable depuis le GPX.
 */

export interface OutingTrackOptions {
  /** Écart au plus entre la trace et son dessin, en mètres. */
  toleranceM: number;
  /** Points gardés au plus ; au-delà, la tolérance double jusqu'à y tenir. */
  maxPoints: number;
}

export const OUTING_TRACK_DEFAULTS: OutingTrackOptions = { toleranceM: 3, maxPoints: 2000 };

/**
 * Version propre des traces gardées, à augmenter si leur réduction change : toutes sont alors relues. Celle du résumé
 * (`SUMMARY_CALC_VERSION`) n'y est pas : elle monte souvent, et chaque fois tous les GPX seraient relus pour rien.
 */
export const OUTING_TRACK_VERSION = 1;

/** Facteur des entiers rangés : degrés au cent millième. */
const DEGREE_SCALE = 1e5;

/** Points codés : latitude puis longitude de chaque point, en entiers, chacun en écart au point d'avant. Vide : sans position. */
export type EncodedTrack = number[];

/** Trace prête à dessiner : latitude puis longitude de chaque point, à plat. Vide : le GPX n'a pas de trace. */
export type OutingTrack = Float64Array;

/** Points gardés d'une trace, à `toleranceM` près et `maxPoints` au plus, bouts compris. */
export const reduceOutingTrack = (points: readonly LatLon[], { toleranceM, maxPoints }: OutingTrackOptions = OUTING_TRACK_DEFAULTS): LatLon[] => {
  if (points.length < 3) return [...points];
  const refLat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const { to } = planeProjection(refLat, points[0]);
  let kept = points.map((p) => ({ ...to(p), lat: p.lat, lon: p.lon }));
  let tolerance = toleranceM;
  kept = simplifyPlane(kept, tolerance);
  while (kept.length > Math.max(2, maxPoints)) {
    tolerance *= 2;
    kept = simplifyPlane(kept, tolerance);
  }
  return kept.map(({ lat, lon }) => ({ lat, lon }));
};

/** Points codés d'une trace ; deux points confondus à la précision rangée n'en font qu'un. */
export const encodeOutingTrack = (points: readonly LatLon[]): EncodedTrack => {
  const encoded: EncodedTrack = [];
  let lastLat = 0;
  let lastLon = 0;
  for (const p of points) {
    const lat = Math.round(p.lat * DEGREE_SCALE);
    const lon = Math.round(p.lon * DEGREE_SCALE);
    if (encoded.length > 0 && lat === lastLat && lon === lastLon) continue;
    encoded.push(lat - lastLat, lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  }
  return encoded;
};

/** Trace d'une suite de points codés. */
export const decodeOutingTrack = (encoded: EncodedTrack): OutingTrack => {
  const track = new Float64Array(encoded.length);
  let lat = 0;
  let lon = 0;
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    lat += encoded[i];
    lon += encoded[i + 1];
    track[i] = lat / DEGREE_SCALE;
    track[i + 1] = lon / DEGREE_SCALE;
  }
  return track;
};

/**
 * Trace réduite et codée tirée du GPX, avec les filtres du calcul de la session, comme son analyse ; vide si elle a
 * moins de deux points. Lève si le GPX est illisible.
 */
export const outingTrackFromGpx = (gpx: string, sport: SportType | null, options: OutingTrackOptions = OUTING_TRACK_DEFAULTS): EncodedTrack => {
  const points = analysisTrack(parseGpx(gpx).rawPoints, sport);
  return points.length < 2 ? [] : encodeOutingTrack(reduceOutingTrack(points, options));
};

/**
 * Empreinte de la trace gardée : bornes et nombre de points du GPX, et version des traces gardées. Un GPX remplacé ou
 * recadré la change ; un nom, un lieu ou une activité corrigés, non : ils se lisent dans la fiche.
 */
export const outingFingerprint = ({ startMs, endMs, pointCount }: Pick<SessionSummary, 'startMs' | 'endMs' | 'pointCount'>): string =>
  [startMs, endMs, pointCount, OUTING_TRACK_VERSION].join('|');

/** Entrée rangée : empreinte et trace codée (`E`, propre à chaque document : carte des sorties, comparaison). */
export interface StoredTrack<E> {
  fp: string;
  p: E;
}

/** Document rangé sur l'appareil. */
export interface TrackDocument<E> {
  version: number;
  entries: Record<string, StoredTrack<E>>;
}

/** Entrées d'un document lu sur l'appareil : illisible ou d'une autre version, il est vide ; une entrée abîmée est oubliée seule. */
export const parseTrackDocument = <E>(raw: unknown, version: number, isTrack: (value: unknown) => value is E): Map<string, StoredTrack<E>> => {
  const entries = new Map<string, StoredTrack<E>>();
  if (!isObject(raw) || raw.version !== version || !isObject(raw.entries)) return entries;
  for (const [key, entry] of Object.entries(raw.entries)) {
    if (isObject(entry) && typeof entry.fp === 'string' && isTrack(entry.p)) entries.set(key, { fp: entry.fp, p: entry.p });
  }
  return entries;
};

/** Points codés bien formés, lus sur l'appareil. */
export const isEncodedTrack = (value: unknown): value is EncodedTrack =>
  Array.isArray(value) && value.length % 2 === 0 && value.every((v) => Number.isInteger(v));

/** Entrées du document de la carte des sorties. */
export const parseOutingDocument = (raw: unknown): Map<string, StoredTrack<EncodedTrack>> =>
  parseTrackDocument(raw, OUTING_TRACK_VERSION, isEncodedTrack);
