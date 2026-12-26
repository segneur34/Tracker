import { inRange, isObject } from '../core/basics';
import { IMPORTED_ELEVATION_STATUSES, type ImportedElevationStatus } from './importedElevation';
import { LOOP_RETURN_VARIANTS } from './loopReturn';
import type { Snapshot } from './plannedRouteReducer';
import { DEFAULT_ROUTE_MODE, acceptLoopReturn, readRouteMode, type LoopReturn, type PlannedRoute } from './route';
import { isWritableRouteRecord, readRouteRecord, recordToRoute, routeMarkGuide, routeToRecord, type RouteRecord } from './routeRecord';

/**
 * Itinéraire en cours de la planification, gardé sur l'appareil jusqu'à « Enregistrer » ou « Tout effacer »
 * (`hooks/routeDraftStore.ts`) : ici, son document et sa lecture. L'itinéraire y est rangé sous la forme de sa fiche
 * (`routeRecord.ts`), relue avec les mêmes vérifications ; le reste est ce que la page a en plus. Un document
 * illisible, vide, d'une autre forme ou d'une version plus récente ne rend rien.
 */

/** Forme du document ; à augmenter si un champ change de sens. */
const ROUTE_DRAFT_VERSION = 1;

/** Itinéraire en cours, tel que la page le reprend. */
export interface RouteDraft extends Snapshot {
  name: string;
  activityId: string | null;
  /** Bips d'approche propres au parcours ; `null` : ceux de l'activité. */
  markGuide: ReturnType<typeof routeMarkGuide>;
  /** Itinéraire rangé que celui-ci modifie, dans l'état où il a été ouvert ; `null` : itinéraire neuf. */
  saved: { base: string; updatedAt: string } | null;
  /** Carte verrouillée (crayon barré). */
  locked: boolean;
  /** Altitude d'une trace chargée ; `searching` : la demande est à refaire. */
  importedElevation: ImportedElevationStatus | null;
}

/** Document à ranger sur l'appareil. */
export const routeDraftDocument = (draft: RouteDraft): Record<string, unknown> => {
  const { basis: _basis, ...loopReturn } = draft.route.legs[draft.route.legs.length - 1]?.loopReturn ?? { basis: '' };
  return {
    version: ROUTE_DRAFT_VERSION,
    record: routeToRecord(draft.route, { name: draft.name, activityId: draft.activityId, createdAt: '', updatedAt: '', markGuide: draft.markGuide }),
    mode: draft.mode,
    loop: draft.loop,
    loopReturn,
    saved: draft.saved,
    locked: draft.locked,
    importedElevation: draft.importedElevation,
  };
};

/**
 * Boucle relue : son retour est pris tel quel (`acceptLoopReturn`), avec ce que la page en disait. L'aller dont il
 * dépend se recalcule, les positions rangées étant arrondies.
 */
const withStoredReturn = (route: PlannedRoute, raw: unknown): PlannedRoute => {
  const accepted = acceptLoopReturn(route);
  const last = accepted.legs.length - 1;
  const mark = accepted.legs[last]?.loopReturn;
  if (!mark || !isObject(raw)) return accepted;
  const stored: Omit<LoopReturn, 'basis'> = {
    variant: inRange(raw.variant, 0, LOOP_RETURN_VARIANTS - 1) ? Math.floor(raw.variant) : 0,
    ...(raw.outcome === 'avoided' || raw.outcome === 'shortest' ? { outcome: raw.outcome } : {}),
    ...(inRange(raw.sharedM, 0, Infinity) ? { sharedM: raw.sharedM } : {}),
    ...(raw.tooLong === true ? { tooLong: true } : {}),
  };
  return { ...accepted, legs: accepted.legs.map((leg, i) => (i === last ? { ...leg, loopReturn: { ...stored, basis: mark.basis } } : leg)) };
};

/** Itinéraire en cours relu du document de l'appareil ; `null` s'il n'y en a pas de lisible. */
export const parseRouteDraft = (raw: unknown): RouteDraft | null => {
  if (!isObject(raw) || raw.version !== ROUTE_DRAFT_VERSION) return null;
  const record = readRouteRecord(raw.record);
  if (!record || !isWritableRouteRecord(record) || record.waypoints.length === 0) return null;
  const loop = raw.loop === true;
  const route = recordToRoute(record);
  const { saved } = raw;
  return {
    route: loop ? withStoredReturn(route, raw.loopReturn) : route,
    mode: readRouteMode(raw.mode) ?? DEFAULT_ROUTE_MODE,
    loop,
    name: record.name,
    activityId: record.activityId,
    markGuide: routeMarkGuide(record),
    saved: isObject(saved) && typeof saved.base === 'string' && typeof saved.updatedAt === 'string'
      ? { base: saved.base, updatedAt: saved.updatedAt }
      : null,
    locked: raw.locked === true,
    importedElevation: IMPORTED_ELEVATION_STATUSES.find((status) => status === raw.importedElevation) ?? null,
  };
};

/** Un itinéraire rangé et ouvert, tel que la page le montre, à comparer à sa fiche. */
export interface OpenedRoute {
  record: Pick<RouteRecord, 'name' | 'activityId' | 'markGuide'>;
  /** Tracé tel qu'il a été ouvert, puis enregistré ; se compare par son objet. */
  savedRoute: PlannedRoute;
  /**
   * Activité que l'ouverture a posée dans la page, qui en montre toujours une même quand la fiche n'en désigne aucune
   * de connue ; absente : celle de la fiche.
   */
  openedActivityId?: string | null;
}

/** Vrai si la page porte autre chose que l'itinéraire rangé `opened` : il y a de quoi l'enregistrer. */
export const isOpenedRouteChanged = (
  opened: OpenedRoute, shown: Pick<RouteDraft, 'route' | 'name' | 'activityId' | 'markGuide'>
): boolean => {
  const { record, savedRoute, openedActivityId = record.activityId } = opened;
  return shown.route !== savedRoute || shown.name.trim() !== record.name || shown.activityId !== openedActivityId
    || JSON.stringify(shown.markGuide) !== JSON.stringify(routeMarkGuide(record));
};

/** Vrai si les deux portent le même itinéraire en cours : rien à écrire. L'itinéraire se compare par son objet, neuf à chaque modification. */
export const sameRouteDraft = (a: RouteDraft | null, b: RouteDraft | null): boolean => {
  if (a === null || b === null) return a === b;
  return a.route === b.route && a.mode === b.mode && a.loop === b.loop && a.name === b.name && a.activityId === b.activityId
    && a.markGuide === b.markGuide && a.locked === b.locked && a.importedElevation === b.importedElevation
    && a.saved?.base === b.saved?.base && a.saved?.updatedAt === b.saved?.updatedAt;
};
