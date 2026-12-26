import { sanitizeMarkGuide, type MarkGuideSettings } from '../recording/markGuide';
import { isSettledElevation, type SettledElevation } from './importedElevation';
import { DEFAULT_ROUTE_MODE, newLeg, readRouteMode, type PlannedRoute, type RouteLeg, type RouteMode, type RoutePoint, type Waypoint } from './route';
import { readSurfaceRuns, type SurfaceRuns } from './surface';
import { isFiniteNumber, isObject, parseJson } from '../core/basics';

/**
 * Fiche d'un itinéraire : le fichier JSON rangé dans `itineraires/` du
 * dossier mémoire, à côté de son GPX (`routeGpx.ts`).
 *
 * La fiche fait foi : elle seule porte les points de passage, le mode de
 * chaque tronçon et leur tracé, qui ne se recalcule pas sans réseau. Le GPX
 * n'en est que l'export, réécrit à chaque rangement.
 *
 * Mêmes règles de compatibilité que les fiches de session
 * (`library/record.ts`) : champs inconnus conservés à la réécriture, fiche
 * d'une version future lue mais jamais réécrite.
 */

export const ROUTE_FORMAT = 'tracker-itineraire';
/**
 * 2 : tronçons `imported` (trace d'un GPX chargé). Une version d'avant les
 * lit sans les réécrire : elle les recalculerait par les chemins, et la trace
 * serait perdue.
 *
 * Les voies d'un tronçon calculé (`surfaces`) sont venues après, sans changer
 * de version : une version d'avant les perd en réécrivant la fiche, et le
 * tronçon redevient « à recalculer » pour son revêtement, sans rien d'autre.
 *
 * 3 : plusieurs types de voie cochés par tronçon (`route+grandeRoute`), et
 * « Chemin » devenu « Sentier » (`sentier`). Une version d'avant les
 * lirait en « Chemin » : elle lit la fiche sans la réécrire.
 */
export const ROUTE_VERSION = 3;

/** Point de tracé compact : `[lat, lon]` ou `[lat, lon, altitude]`. */
type StoredPoint = number[];

interface StoredLeg {
  mode: RouteMode;
  /** Vrai si le tronçon n'était pas calculé au rangement : il le sera à l'ouverture. */
  pending?: boolean;
  points: StoredPoint[];
  /** Voies suivies, en indices de `points` (`SurfaceRuns`) ; à relire par `readSurfaceRuns`. */
  surfaces?: unknown;
}

export interface RouteRecord {
  format: typeof ROUTE_FORMAT;
  version: number;
  /**
   * Nom saisi par l'utilisateur ; vide : aucun, le nom montré est donné d'office à la lecture
   * (`routeDisplayName`, `library/routeName.ts`) et jamais écrit ici.
   */
  name: string;
  /** Activité choisie pour l'itinéraire (unités d'affichage, terrain) ; `null` : aucune. */
  activityId: string | null;
  /** Dates ISO de création et de dernier rangement. */
  createdAt: string;
  updatedAt: string;
  waypoints: Waypoint[];
  legs: StoredLeg[];
  /**
   * Bips d'approche propres à ce parcours (voile, surf), tels que rangés ; absents :
   * ceux de l'activité. À relire par `routeMarkGuide`.
   */
  markGuide?: unknown;
  /**
   * Lieu du départ (et de l'arrivée d'un aller lointain), cherché comme celui d'une session tant que le nom est
   * vide, avec les positions où il a été cherché ; gardé à la réécriture. À relire par `readRoutePlace`
   * (`library/routeName.ts`), qui écarte un lieu mal formé.
   */
  place?: unknown;
  /**
   * D'où vient l'altitude de la trace d'un GPX (tronçons `imported`) : `ign`, celle du terrain, posée et lissée ;
   * `outside`, celle du GPS, la trace étant hors de la couverture de l'IGN. Absent : jamais demandée ou sans réponse
   * (GPX entré par la page Itinéraires, fiche d'une version d'avant), elle l'est à l'ouverture dans Planifier. À relire
   * par `routeImportedElevation`.
   */
  importedElevation?: unknown;
  [unknown: string]: unknown;
}

/**
 * Noms donnés d'office avant le lot 236 et rangés comme des noms saisis : « Itinéraire du 20/11/2026 » (date du
 * premier rangement), et « Itinéraire », que la relecture mettait à la place d'un nom vide. Relus vides : le nom
 * donné d'office d'aujourd'hui les remplace.
 */
const LEGACY_DEFAULT_NAME = /^Itinéraire(?: du \d{1,2}\/\d{1,2}\/\d{4})?$/;

/** Nom saisi d'une fiche relue : rogné, vide sans nom ou pour un ancien nom donné d'office (`LEGACY_DEFAULT_NAME`). */
const typedName = (raw: unknown): string => {
  const name = typeof raw === 'string' ? raw.trim() : '';
  return LEGACY_DEFAULT_NAME.test(name) ? '' : name;
};


const round = (value: number, digits: number): number => Number(value.toFixed(digits));

const storePoint = (p: RoutePoint): StoredPoint =>
  p.eleM !== undefined ? [round(p.lat, 7), round(p.lon, 7), round(p.eleM, 1)] : [round(p.lat, 7), round(p.lon, 7)];

const readPoint = (raw: unknown): RoutePoint | null => {
  if (!Array.isArray(raw) || !isFiniteNumber(raw[0]) || !isFiniteNumber(raw[1])) return null;
  return isFiniteNumber(raw[2]) ? { lat: raw[0], lon: raw[1], eleM: raw[2] } : { lat: raw[0], lon: raw[1] };
};

const readWaypoint = (raw: unknown): Waypoint | null =>
  isObject(raw) && isFiniteNumber(raw.lat) && isFiniteNumber(raw.lon) ? { lat: raw.lat, lon: raw.lon } : null;

/** Ce que la fiche d'un itinéraire porte en plus de son tracé, donné par la page qui le range. */
export interface RouteMeta {
  name: string;
  activityId: string | null;
  markGuide?: MarkGuideSettings | null;
  importedElevation?: SettledElevation | null;
}

/**
 * Fiche d'un itinéraire. `previous` : la fiche relue, dont les champs
 * inconnus sont gardés. `meta.markGuide` : bips propres au parcours ;
 * `null` les retire, absent garde ceux de `previous` ; de même
 * `meta.importedElevation`, la source de l'altitude d'une trace importée.
 */
export const routeToRecord = (
  route: PlannedRoute,
  meta: RouteMeta & { createdAt: string; updatedAt: string },
  previous?: RouteRecord
): RouteRecord => {
  const record: RouteRecord = {
    ...previous,
    format: ROUTE_FORMAT,
    version: ROUTE_VERSION,
    name: meta.name,
    activityId: meta.activityId,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    waypoints: route.waypoints.map((w) => ({ lat: round(w.lat, 7), lon: round(w.lon, 7) })),
    legs: route.legs.map((leg) => ({
      mode: leg.mode,
      ...(leg.status !== 'ready' ? { pending: true } : {}),
      points: leg.points.map(storePoint),
      ...(leg.status === 'ready' && leg.surfaces ? { surfaces: leg.surfaces } : {}),
    })),
  };
  if (meta.markGuide === null) delete record.markGuide;
  else if (meta.markGuide !== undefined) record.markGuide = meta.markGuide;
  if (meta.importedElevation === null) delete record.importedElevation;
  else if (meta.importedElevation !== undefined) record.importedElevation = meta.importedElevation;
  return record;
};

/** Source de l'altitude de la trace importée d'une fiche ; `null` : inconnue, à demander. */
export const routeImportedElevation = (record: RouteRecord): SettledElevation | null =>
  isSettledElevation(record.importedElevation) ? record.importedElevation : null;

/** Bips d'approche propres au parcours, s'ils sont lisibles ; `null` : ceux de l'activité. */
export const routeMarkGuide = (record: Pick<RouteRecord, 'markGuide'>): MarkGuideSettings | null => sanitizeMarkGuide(record.markGuide);

/**
 * Itinéraire d'une fiche. Un tronçon illisible, ou des tronçons qui ne
 * correspondent pas aux points, sont recalculés plutôt que perdus (une trace
 * importée illisible devient une ligne droite, `newLeg`).
 */
export const recordToRoute = (record: RouteRecord): PlannedRoute => {
  const { waypoints } = record;
  const legs: RouteLeg[] = [];
  for (let i = 0; i + 1 < waypoints.length; i++) {
    const stored = record.legs.length === waypoints.length - 1 ? record.legs[i] : undefined;
    const mode: RouteMode = readRouteMode(stored?.mode) ?? DEFAULT_ROUTE_MODE;
    const points = (stored?.points ?? []).map(readPoint).filter((p): p is RoutePoint => p !== null);
    if (!stored || stored.pending || points.length < 2) {
      legs.push(newLeg(waypoints[i], waypoints[i + 1], mode));
      continue;
    }
    // Des voies ne valent que pour le tracé où elles ont été rangées : sans point écarté à la lecture.
    const surfaces: SurfaceRuns | null = mode !== 'straight' && mode !== 'imported' && points.length === stored.points.length
      ? readSurfaceRuns(stored.surfaces, points.length)
      : null;
    legs.push(surfaces ? { mode, status: 'ready', points, surfaces } : { mode, status: 'ready', points });
  }
  return { waypoints, legs };
};

/**
 * Lit une fiche ; `null` si le texte n'en est pas une lisible. Les champs inconnus sont gardés. Un nom absent,
 * vide ou donné d'office par une version d'avant le lot 236 est relu vide.
 */
export const parseRouteRecord = (text: string): RouteRecord | null => readRouteRecord(parseJson(text));

/** La même lecture, sur une fiche déjà sortie de son texte (itinéraire en cours, `routeDraft.ts`). */
export const readRouteRecord = (raw: unknown): RouteRecord | null => {
  if (!isObject(raw) || raw.format !== ROUTE_FORMAT || !isFiniteNumber(raw.version)) return null;
  if (!Array.isArray(raw.waypoints)) return null;
  const waypoints = raw.waypoints.map(readWaypoint);
  if (waypoints.some((w) => w === null)) return null;
  const legs = Array.isArray(raw.legs) ? raw.legs.filter(isObject) : [];
  const now = new Date(0).toISOString();
  return {
    ...raw,
    format: ROUTE_FORMAT,
    version: raw.version,
    name: typedName(raw.name),
    activityId: typeof raw.activityId === 'string' && raw.activityId !== '' ? raw.activityId : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
    waypoints: waypoints as Waypoint[],
    legs: legs.map((leg) => ({
      ...leg,
      mode: readRouteMode(leg.mode) ?? DEFAULT_ROUTE_MODE,
      ...(leg.pending === true ? { pending: true } : {}),
      points: Array.isArray(leg.points) ? (leg.points as StoredPoint[]) : [],
    })),
  };
};

/** Texte de la fiche. Sans indentation : le tracé compte des milliers de points. */
export const serializeRouteRecord = (record: RouteRecord): string => `${JSON.stringify(record)}\n`;

/** Faux pour une fiche écrite par une version plus récente : on la lit sans jamais la réécrire. */
export const isWritableRouteRecord = (record: RouteRecord): boolean => record.version <= ROUTE_VERSION;

/** Caractères refusés dans un nom de fichier par Windows ou Android (ceux de contrôle ne se saisissent pas). */
const FORBIDDEN = /[\\/:*?"<>|]/g;

/**
 * Nom de fichier (sans extension) d'un nouvel itinéraire, tiré de son nom :
 * `nom`, sinon `nom-2`, `nom-3`… `taken` : les noms déjà présents dans le
 * dossier, extension comprise. La comparaison ignore la casse, comme Windows.
 * Le nom de fichier ne change plus ensuite, même si l'itinéraire est renommé.
 */
export const routeFileBase = (name: string, taken: Iterable<string>): string => {
  const used = new Set([...taken].map((n) => n.toLowerCase().replace(/\.(json|gpx)$/, '')));
  const base = name.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80) || 'itineraire';
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
};
