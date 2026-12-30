import { isFiniteNumber, isObject, roundTo } from '../core/basics';
import { smoothElevation } from '../core/elevation';
import { parseGpx } from '../core/gpxParser';
import { validBpm } from '../core/heartRate';
import { isCompareFamily, type CompareFamily } from '../core/parentPage';
import { gridColumns, type ComparePath } from '../core/pathGrid';
import type { CompareProfile } from '../core/pathMatch';
import { lastIndexAtOrBeforeTime } from '../core/search';
import { buildCumulativeTrack, thresholdActivityMask } from '../core/sessionStats';
import { getSportProfile, hasPositions, isSportType, sportTreatment } from '../core/sportProfiles';
import type { SportType, TrackPoint } from '../core/types';
import { withWatchHeartRate, type WatchHeart } from '../core/watchHeartRate';
import { applyTerrainElevation, type TerrainSamples } from '../land/terrainElevation';
import { parseTrackDocument, type StoredTrack } from './outingTrack';
import type { SessionRecord, SessionSummary } from './record';
import { analysisTrack } from './summary';
import { heartRateGapS, watchHeartOf } from './watchHeart';

/**
 * Trace d'une sortie pour la comparaison (élément 388) : tirée de son GPX et de sa fiche, ramenée au pas de
 * `SportProfile.compare`, codée pour le document que range `library/comparePathStore.ts`. Mêmes filtres, même distance
 * retenue, même altitude et même FC que son analyse ; un arrêt y est un arrêt complet, quel que soit le seuil d'activité
 * réglé. Rien dans la fiche ni dans le dossier mémoire : recalculable. Sections et tableaux ne se rangent jamais.
 */

/** Version propre des traces de la comparaison, à augmenter si leur calcul ou leur codage change : toutes sont alors relues. */
export const COMPARE_PATH_VERSION = 1;

/** Ce que prend le calcul de la trace : des objets simples, qui traversent un message. */
export interface ComparePathOptions {
  sport: SportType;
  /** Altitude du terrain de la fiche ; `null` : celle du GPX. */
  terrain: TerrainSamples | null;
  /** FC de la montre, qui remplace en entier celle du GPX ; `null` : celle du GPX. */
  watchHeart: WatchHeart | null;
}

/** Règles de la comparaison pour ce calcul ; `null` : il ne se compare pas, ou n'est pas connu. */
export const compareRules = (sport: SportType | null): CompareProfile | null => (isSportType(sport) ? getSportProfile(sport).compare : null);

/** Famille où ce calcul se compare, fractionné et tests compris ; `null` : il ne se compare pas. */
export const compareFamilyOf = (sport: SportType | null): CompareFamily | null => {
  if (sport === null || compareRules(sport) === null || !hasPositions(sport)) return null;
  const family = sportTreatment(sport);
  return isCompareFamily(family) ? family : null;
};

/** Options du calcul d'une sortie, tirées de sa fiche entière ; `null` si elle ne se compare pas. */
export const comparePathOptions = (
  record: Pick<SessionRecord, 'sport' | 'terrainElevation' | 'elevationSource' | 'hrSource' | 'watchHr'>
): ComparePathOptions | null => {
  const { sport, terrainElevation, elevationSource } = record;
  if (sport === null || compareRules(sport) === null) return null;
  return { sport, terrain: elevationSource === 'gps' ? null : terrainElevation ?? null, watchHeart: watchHeartOf(record, sport) };
};

/** FC à chaque instant, interpolée entre deux mesures écartées de `gapS` au plus ; `NaN` ailleurs. */
const heartAt = (track: readonly TrackPoint[], timesMs: ArrayLike<number>, gapS: number): Float64Array => {
  // La FC peut arriver une fois par seconde sur une trace à 5 Hz : elle se lit entre ses mesures, pas entre deux points.
  const held = track.filter((p) => validBpm(p.hr)).map((p) => ({ timeMs: p.timeMs, hr: p.hr! }));
  return Float64Array.from(timesMs, (ms) => {
    const k = lastIndexAtOrBeforeTime(held, ms);
    if (k < 0) return NaN;
    const [a, b] = [held[k], held[k + 1]];
    if (a.timeMs === ms) return a.hr;
    if (!b || b.timeMs - a.timeMs > gapS * 1000) return NaN;
    return a.hr + ((ms - a.timeMs) / (b.timeMs - a.timeMs)) * (b.hr - a.hr);
  });
};

/**
 * Trace de la comparaison tirée du GPX ; `null` si elle n'a pas deux cases, ou si son calcul ne se compare pas. Lève si
 * le GPX est illisible.
 */
export const comparePathFromGpx = (gpx: string, { sport, terrain, watchHeart }: ComparePathOptions): ComparePath | null => {
  const rules = compareRules(sport);
  const { rawPoints } = parseGpx(gpx);
  if (!rules || rawPoints.length < 2) return null;
  const profile = getSportProfile(sport);
  const track = analysisTrack(watchHeart ? withWatchHeartRate(rawPoints, watchHeart) : rawPoints, sport);
  const { cumDist, cumTime } = buildCumulativeTrack(track);
  const ground = terrain ? applyTerrainElevation(track, cumDist, terrain) : null;

  const moving = thresholdActivityMask(track, profile, 0);
  const stopS = [0];
  for (let i = 1; i < track.length; i++) stopS.push(stopS[i - 1] + (moving[i] ? 0 : cumTime[i] - cumTime[i - 1]));

  const grid = gridColumns(cumDist, {
    lat: track.map((p) => p.lat),
    lon: track.map((p) => p.lon),
    tS: cumTime,
    stopS,
    ele: smoothElevation(ground?.track ?? track, profile.elevation.gainSmoothingS[ground?.covered ? 'terrain' : 'gps']),
  }, rules.stepM);
  if (grid.lat.length < 2) return null;
  const startMs = track[0].timeMs;
  return {
    startMs,
    endMs: track[track.length - 1].timeMs,
    stepM: rules.stepM,
    ...grid,
    hr: heartAt(track, grid.tS.map((s) => startMs + s * 1000), heartRateGapS(sport)),
  };
};

// ---------- Codage ----------

/** Facteurs des entiers rangés : degrés au millionième (une dizaine de cm), temps au dixième de seconde, altitude au dixième de mètre, FC au battement. */
const SCALES = { lat: 1e6, lon: 1e6, tS: 10, stopS: 10, ele: 10, hr: 1 } as const;
type ColumnName = keyof typeof SCALES;
const COLUMNS = Object.keys(SCALES) as ColumnName[];
/** Colonnes dont une valeur peut manquer. */
const OPTIONAL_COLUMNS: ReadonlySet<ColumnName> = new Set(['ele', 'hr']);

/** Colonne en entiers, chacun en écart à la dernière valeur connue ; `null` : sans valeur. Vide : elle n'en a aucune. */
type EncodedColumn = (number | null)[];

/** Trace codée. Sans aucune case : GPX lu, rien à comparer. */
export type EncodedPath = Pick<ComparePath, 'startMs' | 'endMs' | 'stepM'> & Record<ColumnName, EncodedColumn>;

/** Trace gardée d'un GPX illisible ou trop court : il n'est pas relu à chaque fois. */
export const EMPTY_PATH: EncodedPath = { startMs: 0, endMs: 0, stepM: 0, lat: [], lon: [], tS: [], stopS: [], ele: [], hr: [] };

const encodeColumn = (values: Float64Array, scale: number): EncodedColumn => {
  if (values.every(Number.isNaN)) return [];
  let last = 0;
  return Array.from(values, (v) => {
    if (Number.isNaN(v)) return null;
    const value = Math.round(v * scale);
    const step = value - last;
    last = value;
    return step;
  });
};

const decodeColumn = (encoded: EncodedColumn, cells: number, scale: number): Float64Array => {
  const values = new Float64Array(cells).fill(NaN);
  let last = 0;
  encoded.forEach((step, i) => {
    if (step === null) return;
    last += step;
    values[i] = last / scale;
  });
  return values;
};

const columnsOf = <T>(of: (name: ColumnName) => T): Record<ColumnName, T> =>
  Object.fromEntries(COLUMNS.map((name) => [name, of(name)])) as Record<ColumnName, T>;

export const encodeComparePath = (path: ComparePath | null): EncodedPath =>
  (path ? { startMs: path.startMs, endMs: path.endMs, stepM: path.stepM, ...columnsOf((name) => encodeColumn(path[name], SCALES[name])) } : EMPTY_PATH);

/** Trace d'une trace codée ; `null` si elle est vide. */
export const decodeComparePath = (encoded: EncodedPath): ComparePath | null => {
  const { startMs, endMs, stepM, lat } = encoded;
  return lat.length === 0 ? null : { startMs, endMs, stepM, ...columnsOf((name) => decodeColumn(encoded[name], lat.length, SCALES[name])) };
};

const isColumn = (value: unknown, cells: number, optional: boolean): value is EncodedColumn =>
  Array.isArray(value) && (value.length === cells || (optional && value.length === 0))
  && value.every((v) => Number.isInteger(v) || (optional && v === null));

const isEncodedPath = (value: unknown): value is EncodedPath =>
  isObject(value) && isFiniteNumber(value.startMs) && isFiniteNumber(value.endMs) && isFiniteNumber(value.stepM) && Array.isArray(value.lat)
  && COLUMNS.every((name) => isColumn(value[name], (value.lat as unknown[]).length, OPTIONAL_COLUMNS.has(name)));

/** Entrées du document de la comparaison : illisible ou d'une autre version, il est vide ; une entrée abîmée est oubliée seule. */
export const parseCompareDocument = (raw: unknown): Map<string, StoredTrack<EncodedPath>> =>
  parseTrackDocument(raw, COMPARE_PATH_VERSION, isEncodedPath);

// ---------- Empreinte ----------

/** Ce dont la trace dépend, dans la fiche allégée que tient la bibliothèque. */
type FingerprintRecord = Pick<SessionRecord, 'sport' | 'elevationSource' | 'hrSource'>
  & { summary: Pick<SessionSummary, 'startMs' | 'endMs' | 'pointCount' | 'elevationGainM'> };

/**
 * Empreinte de la trace gardée : bornes et nombre de points du GPX, calcul, altitude, origine de la FC, version et pas.
 * L'altitude du terrain n'est pas dans la fiche allégée : le dénivelé du résumé, refait dès qu'elle arrive ou change
 * (`applyRecordPatch`), la trahit. Un nom, une note, une activité ou un seuil corrigés n'y changent rien.
 */
export const compareFingerprint = ({ sport, elevationSource, hrSource, summary }: FingerprintRecord): string => [
  summary.startMs, summary.endMs, summary.pointCount, sport, elevationSource ?? 'ign',
  summary.elevationGainM === null ? '' : roundTo(summary.elevationGainM, 1),
  hrSource ? `${hrSource.kind}:${hrSource.startMs}-${hrSource.endMs}` : '',
  `${COMPARE_PATH_VERSION}.${compareRules(sport)?.stepM ?? ''}`,
].join('|');
