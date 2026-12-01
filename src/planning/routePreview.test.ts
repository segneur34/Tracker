import { describe, expect, it } from 'vitest';
import { EMPTY_ROUTE, addWaypoint, legKey, withLegResult, type PlannedRoute } from './route';
import { routeToRecord } from './routeRecord';
import { routePreviewShape } from './routePreview';

const A = { lat: 43.6, lon: 3.8 };
const B = { lat: 43.61, lon: 3.8 };
const C = { lat: 43.62, lon: 3.81 };

const META = { name: '', activityId: null, createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T11:00:00.000Z' };

const recordOf = (route: PlannedRoute) => routeToRecord(route, META);

describe('vignette d\'un itinéraire', () => {
  it('reprend le tracé calculé de chaque tronçon, en ligne droite celui à recalculer', () => {
    let route = [A, B, C].reduce((r, p) => addWaypoint(r, p, 'sentier'), EMPTY_ROUTE);
    // Le tronçon A → B passe à l'ouest : l'emprise le couvre.
    route = withLegResult(route, legKey(route, 0)!, [A, { lat: 43.605, lon: 3.79 }, B]);
    const shape = routePreviewShape(recordOf(route), false)!;
    expect(shape.lines).toHaveLength(2);
    expect(shape.lines[0]).toHaveLength(3);
    expect(shape.lines[1]).toEqual([B, C]);
    expect(shape.marks).toEqual([]);
    expect(shape.bounds).toEqual([[43.6, 3.79], [43.62, 3.81]]);
  });

  it('marque les balises d\'un parcours, sans répéter le départ d\'une boucle', () => {
    const route = [A, B, C, A].reduce((r, p) => addWaypoint(r, p, 'straight'), EMPTY_ROUTE);
    const shape = routePreviewShape(recordOf(route), true)!;
    expect(shape.lines).toEqual([[A, B], [B, C], [C, A]]);
    expect(shape.marks).toEqual([A, B, C]);
  });

  it('ne donne rien sans tronçon', () => {
    expect(routePreviewShape(recordOf(EMPTY_ROUTE), false)).toBeNull();
    expect(routePreviewShape(recordOf(addWaypoint(EMPTY_ROUTE, A, 'straight')), true)).toBeNull();
  });
});
