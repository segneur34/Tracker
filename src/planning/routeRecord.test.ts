import { describe, expect, it } from 'vitest';
import { EMPTY_ROUTE, addWaypoint, legKey, routeFromTrack, setLegMode, withLegResult, type PlannedRoute } from './route';
import { buildRouteGpx, waypointLabel } from './routeGpx';
import { MARK_GUIDE_DEFAULTS } from '../recording/markGuide';
import {
  ROUTE_VERSION, isWritableRouteRecord, parseRouteRecord, recordToRoute, routeFileBase, routeImportedElevation, routeMarkGuide, routeToRecord, serializeRouteRecord,
} from './routeRecord';

const A = { lat: 43.6, lon: 3.8 };
const B = { lat: 43.61, lon: 3.8 };
const C = { lat: 43.62, lon: 3.81 };

/** A → B calculé (avec altitude), B → C en attente. */
const sample = (): PlannedRoute => {
  let route = [A, B, C].reduce((r, p) => addWaypoint(r, p, 'sentier'), EMPTY_ROUTE);
  route = withLegResult(route, legKey(route, 0)!, [
    { ...A, eleM: 100 }, { lat: 43.605, lon: 3.8012345678, eleM: 120.26 }, { ...B, eleM: 110 },
  ]);
  return route;
};

const META = { name: 'Tour du Pic', activityId: 'course', createdAt: '2026-09-25T10:00:00.000Z', updatedAt: '2026-09-25T11:00:00.000Z' };

describe('fiche d\'itinéraire', () => {
  it('fait l\'aller-retour : tronçons calculés gardés, tronçons en attente recalculés', () => {
    const route = sample();
    const record = parseRouteRecord(serializeRouteRecord(routeToRecord(route, META)))!;
    expect(record).toMatchObject({ name: 'Tour du Pic', activityId: 'course', version: ROUTE_VERSION });
    const back = recordToRoute(record);
    expect(back.waypoints).toEqual([A, B, C]);
    expect(back.legs[0].status).toBe('ready');
    expect(back.legs[0].points[1]).toEqual({ lat: 43.605, lon: 3.8012346, eleM: 120.3 });
    expect(back.legs[1]).toMatchObject({ mode: 'sentier', status: 'pending' });
  });

  it('garde les champs inconnus et ne réécrit pas une fiche d\'une version future', () => {
    const text = JSON.stringify({ ...routeToRecord(sample(), META), version: ROUTE_VERSION + 1, couleur: 'rouge' });
    const record = parseRouteRecord(text)!;
    expect(record.couleur).toBe('rouge');
    expect(isWritableRouteRecord(record)).toBe(false);
    expect(routeToRecord(sample(), META, record).couleur).toBe('rouge');
  });

  it('garde le lieu trouvé à la réécriture (lot 236)', () => {
    const place = { name: 'Montpellier', kind: 'commune', start: { lat: 43.6, lon: 3.88 } };
    const record = parseRouteRecord(serializeRouteRecord({ ...routeToRecord(sample(), META), place }))!;
    expect(record.place).toEqual(place);
    expect(routeToRecord(sample(), { ...META, name: 'Renommé' }, record).place).toEqual(place);
  });

  it('range les bips propres au parcours, les garde au renommage, les retire sur demande', () => {
    const guide = { curve: [{ distanceM: 30, intervalMs: 200 }, { distanceM: 120, intervalMs: 1500 }], vibrate: false };
    const record = parseRouteRecord(serializeRouteRecord(routeToRecord(sample(), { ...META, markGuide: guide })))!;
    expect(routeMarkGuide(record)).toEqual(guide);
    // Sans `markGuide` (renommage), ceux de la fiche relue restent.
    expect(routeMarkGuide(routeToRecord(sample(), META, record))).toEqual(guide);
    const cleared = routeToRecord(sample(), { ...META, markGuide: null }, record);
    expect(cleared).not.toHaveProperty('markGuide');
    expect(routeMarkGuide(cleared)).toBeNull();
    // Illisibles : ceux de l'activité.
    expect(routeMarkGuide({ ...record, markGuide: { curve: 'non' } })).toBeNull();
    expect(routeMarkGuide({ ...record, markGuide: MARK_GUIDE_DEFAULTS })).toEqual(MARK_GUIDE_DEFAULTS);
  });

  it('source de l\'altitude d\'une trace importée : absente d\'une fiche d\'avant, rangée, gardée au renommage, retirée sur demande', () => {
    const bare = parseRouteRecord(serializeRouteRecord(routeToRecord(sample(), META)))!;
    expect(bare).not.toHaveProperty('importedElevation');
    expect(routeImportedElevation(bare)).toBeNull();
    for (const source of ['ign', 'outside'] as const) {
      const record = parseRouteRecord(serializeRouteRecord(routeToRecord(sample(), { ...META, importedElevation: source })))!;
      expect(routeImportedElevation(record)).toBe(source);
      // Une fiche au champ de plus reste lue et réécrite par les versions d'avant : même version.
      expect(record.version).toBe(ROUTE_VERSION);
      expect(routeImportedElevation(routeToRecord(sample(), META, record))).toBe(source);
      expect(routeToRecord(sample(), { ...META, importedElevation: null }, record)).not.toHaveProperty('importedElevation');
    }
    expect(routeImportedElevation({ ...bare, importedElevation: 'searching' })).toBeNull();
  });

  it('range les voies d\'un tronçon calculé, et écarte celles qui ne collent pas à son tracé', () => {
    let route = [A, B].reduce((r, p) => addWaypoint(r, p, 'route'), EMPTY_ROUTE);
    const surfaces = { tags: ['highway=residential surface=asphalt', 'highway=track'], runs: [[0, 0], [1, 1]] as [number, number][] };
    route = withLegResult(route, legKey(route, 0)!, [A, { lat: 43.605, lon: 3.8 }, B], surfaces);
    const record = parseRouteRecord(serializeRouteRecord(routeToRecord(route, META)))!;
    expect(recordToRoute(record).legs[0].surfaces).toEqual(surfaces);
    // Morceaux mal formés, ou tracé dont un point est illisible : revêtement inconnu, tracé gardé.
    const broken = { ...record, legs: [{ ...record.legs[0], surfaces: { tags: ['x'], runs: [[0, 5]] } }] };
    expect(recordToRoute(broken).legs[0]).toMatchObject({ status: 'ready' });
    expect(recordToRoute(broken).legs[0]).not.toHaveProperty('surfaces');
    const holed = { ...record, legs: [{ ...record.legs[0], points: [...record.legs[0].points, [Number.NaN, 3.8]] }] };
    expect(recordToRoute(holed).legs[0]).not.toHaveProperty('surfaces');
  });

  it('refuse ce qui n\'est pas une fiche d\'itinéraire', () => {
    expect(parseRouteRecord('pas du json')).toBeNull();
    expect(parseRouteRecord(JSON.stringify({ format: 'tracker-session', version: 1 }))).toBeNull();
    expect(parseRouteRecord(JSON.stringify({ format: 'tracker-itineraire', version: 1, waypoints: [{ lat: 'x' }] }))).toBeNull();
  });

  it('garde une trace importée telle quelle, sans la recalculer', () => {
    const route = routeFromTrack([{ ...A, eleM: 10 }, { lat: 43.605, lon: 3.801, eleM: 15 }, { ...B, eleM: 20 }])!;
    const record = parseRouteRecord(serializeRouteRecord(routeToRecord(route, META)))!;
    expect(record.version).toBeGreaterThanOrEqual(2);
    expect(recordToRoute(record)).toEqual(route);
    // Illisible, elle devient une ligne droite plutôt qu'un calcul par les chemins.
    const broken = recordToRoute({ ...record, legs: [{ mode: 'imported', points: [] }] });
    expect(broken.legs[0]).toMatchObject({ mode: 'straight', status: 'ready' });
  });

  it('relit les modes d\'avant les types de voie sans recalculer les tronçons', () => {
    const record = routeToRecord(sample(), META);
    const old = JSON.parse(serializeRouteRecord(record)) as { legs: { mode: string }[] };
    old.legs[0].mode = 'foot';
    old.legs[1].mode = 'mtb';
    const back = recordToRoute(parseRouteRecord(JSON.stringify(old))!);
    expect(back.legs[0]).toMatchObject({ mode: 'sentier', status: 'ready' });
    expect(back.legs[1]).toMatchObject({ mode: 'piste', status: 'pending' });
  });

  it('relit « Chemin » en « Sentier » sans recalculer le tronçon', () => {
    const old = JSON.parse(serializeRouteRecord(routeToRecord(sample(), META))) as { legs: { mode: string }[] };
    old.legs[0].mode = 'chemin';
    old.legs[1].mode = 'chemin+route';
    const back = recordToRoute(parseRouteRecord(JSON.stringify(old))!);
    expect(back.legs[0]).toMatchObject({ mode: 'sentier', status: 'ready' });
    expect(back.legs[1]).toMatchObject({ mode: 'sentier+route' });
  });

  it('garde plusieurs types cochés, remis dans l\'ordre à la lecture', () => {
    const route = setLegMode(sample(), 0, 'route+grandeRoute');
    const record = parseRouteRecord(serializeRouteRecord(routeToRecord(route, META)))!;
    expect(record.version).toBe(3);
    expect(record.legs[0].mode).toBe('route+grandeRoute');
    const shuffled = JSON.parse(serializeRouteRecord(record)) as { legs: { mode: string }[] };
    shuffled.legs[0].mode = 'grandeRoute+route';
    expect(recordToRoute(parseRouteRecord(JSON.stringify(shuffled))!).legs[0].mode).toBe('route+grandeRoute');
  });

  it('recalcule des tronçons qui ne correspondent plus aux points', () => {
    const record = routeToRecord(sample(), META);
    const route = recordToRoute({ ...record, legs: record.legs.slice(1) });
    expect(route.legs.map((l) => l.status)).toEqual(['pending', 'pending']);
  });

  it('nomme le fichier d\'après l\'itinéraire, sans caractère interdit ni doublon', () => {
    expect(routeFileBase('Tour du Pic', [])).toBe('Tour du Pic');
    expect(routeFileBase('A/B : aller?', [])).toBe('A B aller');
    expect(routeFileBase('Tour du Pic', ['tour du pic.json', 'Tour du Pic.gpx', 'Tour du Pic-2.json'])).toBe('Tour du Pic-3');
    expect(routeFileBase(' ... ', [])).toBe('itineraire');
  });
});

describe('GPX d\'itinéraire', () => {
  const gpx = buildRouteGpx(sample(), 'Tour & retour');

  it('porte les points de passage et la trace d\'un seul segment, sans heure', () => {
    expect(gpx).toContain('<wpt lat="43.6" lon="3.8"><name>A</name></wpt>');
    expect(gpx.match(/<wpt /g)).toHaveLength(3);
    expect(gpx.match(/<trkseg>/g)).toHaveLength(1);
    // A, point intermédiaire, B (jonction une seule fois), C.
    expect(gpx.match(/<trkpt /g)).toHaveLength(4);
    expect(gpx).toContain('<trkpt lat="43.605" lon="3.8012346"><ele>120.3</ele></trkpt>');
    expect(gpx).not.toContain('<time>');
    expect(gpx).toContain('<name>Tour &amp; retour</name>');
  });

  it('nomme les points A, B… puis A2 après Z', () => {
    expect(waypointLabel(0)).toBe('A');
    expect(waypointLabel(25)).toBe('Z');
    expect(waypointLabel(26)).toBe('A2');
  });
});
