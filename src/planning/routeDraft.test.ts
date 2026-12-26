import { describe, expect, it } from 'vitest';
import { MARK_GUIDE_DEFAULTS } from '../recording/markGuide';
import { EMPTY_ROUTE, addWaypoint, legKey, routeFromTrack, withLegResult, withLoopReturn, withReturnResult, type PlannedRoute } from './route';
import { isOpenedRouteChanged, parseRouteDraft, routeDraftDocument, sameRouteDraft, type RouteDraft } from './routeDraft';
import { ROUTE_VERSION } from './routeRecord';

const A = { lat: 43.6, lon: 3.8 };
const B = { lat: 43.61, lon: 3.8 };
const C = { lat: 43.62, lon: 3.81 };

/** A → B calculé, B → C en attente. */
const open = (): PlannedRoute => {
  const route = [A, B, C].reduce((r, p) => addWaypoint(r, p, 'sentier'), EMPTY_ROUTE);
  return withLegResult(route, legKey(route, 0)!, [{ ...A, eleM: 100 }, { lat: 43.605, lon: 3.801, eleM: 120 }, { ...B, eleM: 110 }]);
};

/** Boucle A → B → A en mode « Boucle », son retour calculé à la variante donnée ; départ non arrondi. */
const loop = (variant: number): PlannedRoute => {
  const from = { lat: 43.600000012345, lon: 3.800000054321 };
  let route = [from, B].reduce((r, p) => addWaypoint(r, p, 'sentier'), EMPTY_ROUTE);
  route = withLoopReturn(withLegResult(route, legKey(route, 0)!, [from, B]), 'sentier');
  const mark = route.legs[1].loopReturn!;
  route = { ...route, legs: [route.legs[0], { ...route.legs[1], loopReturn: { ...mark, variant } }] };
  return withReturnResult(route, mark.basis, variant, { points: [B, { lat: 43.605, lon: 3.82 }, from], outcome: 'avoided', sharedM: 120 });
};

const draft = (patch: Partial<RouteDraft> = {}): RouteDraft => ({
  route: open(), mode: 'sentier', loop: false, name: 'Tour du Pic', activityId: 'running', markGuide: null,
  saved: null, locked: false, importedElevation: null, ...patch,
});
const viaJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const reread = (d: RouteDraft) => parseRouteDraft(viaJson(routeDraftDocument(d)));

describe('itinéraire rangé ouvert : modifié ou non (L5-2)', () => {
  const route = open();
  const record = { name: 'Tour du Pic', activityId: null };
  const shown = { route, name: 'Tour du Pic', activityId: 'cycling', markGuide: null };

  it('sans activité connue : celle que la page montre à sa place n’est pas une modification', () => {
    expect(isOpenedRouteChanged({ record, savedRoute: route, openedActivityId: 'cycling' }, shown)).toBe(false);
    // Une activité effacée depuis, dont la fiche garde l'identifiant.
    expect(isOpenedRouteChanged({ record: { ...record, activityId: 'a-effacee' }, savedRoute: route, openedActivityId: 'cycling' }, shown)).toBe(false);
  });

  it('autre activité choisie ensuite, nom, tracé ou bips changés : modifié', () => {
    const opened = { record, savedRoute: route, openedActivityId: 'cycling' };
    expect(isOpenedRouteChanged(opened, { ...shown, activityId: 'a-gravel' })).toBe(true);
    expect(isOpenedRouteChanged(opened, { ...shown, name: 'Autre' })).toBe(true);
    expect(isOpenedRouteChanged(opened, { ...shown, name: ' Tour du Pic ' })).toBe(false);
    expect(isOpenedRouteChanged(opened, { ...shown, route: open() })).toBe(true);
    expect(isOpenedRouteChanged(opened, { ...shown, markGuide: MARK_GUIDE_DEFAULTS })).toBe(true);
  });

  it('activité choisie à la main : comparée à la fiche, celle que la page montrait peut enfin s’enregistrer', () => {
    expect(isOpenedRouteChanged({ record, savedRoute: route }, shown)).toBe(true);
    expect(isOpenedRouteChanged({ record: { ...record, activityId: 'cycling' }, savedRoute: route }, shown)).toBe(false);
  });
});

describe('itinéraire en cours gardé sur l’appareil', () => {
  it('relu tel qu’écrit : points, tronçons calculés ou en attente, nom, activité, verrou, itinéraire rangé', () => {
    const d = draft({ locked: true, saved: { base: 'Tour du Pic', updatedAt: '2026-12-20T10:00:00.000Z' }, markGuide: MARK_GUIDE_DEFAULTS });
    expect(reread(d)).toEqual(d);
  });

  it('trace chargée : gardée telle quelle, avec l’état de son altitude', () => {
    const route = routeFromTrack([A, { lat: 43.605, lon: 3.803 }, C])!;
    const back = reread(draft({ route, importedElevation: 'searching' }))!;
    expect(back.route.legs.map((l) => [l.mode, l.status])).toEqual(route.legs.map((l) => [l.mode, l.status]));
    expect(back.importedElevation).toBe('searching');
  });

  it('boucle : le retour et sa variante sont gardés, rien n’est à recalculer', () => {
    const back = reread(draft({ route: loop(2), loop: true }))!;
    expect(back.route.legs[1]).toMatchObject({ status: 'ready', loopReturn: { variant: 2, outcome: 'avoided', sharedM: 120 } });
    // Déjà en ordre malgré l'arrondi des positions : la remise en ordre rend le même objet.
    expect(withLoopReturn(back.route, 'sentier')).toBe(back.route);
  });

  it('illisible, vide, d’une autre forme ou d’une version plus récente : rien', () => {
    const good = viaJson(routeDraftDocument(draft())) as Record<string, unknown> & { record: object };
    expect(parseRouteDraft(good)).not.toBeNull();
    for (const raw of [
      null, undefined, 'texte', [], {}, { version: 1, route: 'ancien' }, { ...good, version: 2 }, { ...good, record: null },
      { ...good, record: { ...good.record, waypoints: [{ lat: 'x' }] } }, { ...good, record: { ...good.record, waypoints: [], legs: [] } },
      { ...good, record: { ...good.record, version: ROUTE_VERSION + 1 } },
    ]) {
      expect(parseRouteDraft(raw)).toBeNull();
    }
  });

  it('un champ mal formé revient au défaut, l’itinéraire reste', () => {
    const good = viaJson(routeDraftDocument(draft())) as Record<string, unknown>;
    const back = parseRouteDraft({ ...good, mode: 12, saved: { base: 3 }, locked: 'oui', importedElevation: 'autre' })!;
    expect(back).toMatchObject({ saved: null, locked: false, importedElevation: null });
    expect(back.route.waypoints).toHaveLength(3);
  });

  it('même itinéraire en cours : mêmes valeurs et même objet d’itinéraire', () => {
    const d = draft({ saved: { base: 'a', updatedAt: 'b' } });
    expect(sameRouteDraft(d, { ...d, saved: { base: 'a', updatedAt: 'b' } })).toBe(true);
    expect(sameRouteDraft(d, { ...d, name: 'Autre' })).toBe(false);
    expect(sameRouteDraft(d, { ...d, saved: null })).toBe(false);
    expect(sameRouteDraft(d, null)).toBe(false);
    expect(sameRouteDraft(null, null)).toBe(true);
  });
});
