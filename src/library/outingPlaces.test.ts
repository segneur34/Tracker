import { describe, expect, it } from 'vitest';
import { haversineDistance } from '../core/geo';
import { at } from '../test/geo.fixture';
import { UNKNOWN_PLACE, boundsAround, outingPlaces, placeBounds, type OutingStart } from './outingPlaces';

/** Départ à (est, nord) mètres de l'origine. */
const start = (file: string, eastM: number, northM: number, placeName: string | null = null, startMs = Number(file.replace(/\D/g, ''))): OutingStart =>
  ({ file, startMs, start: at(eastM, northM), placeName });
const filesOf = (places: ReturnType<typeof outingPlaces>): string[] => places.map((p) => [...p.files].sort().join(','));

/** Mélange stable, d'une graine à l'autre. */
const shuffled = <T>(list: readonly T[], seed: number): T[] =>
  list.map((item, i) => ({ item, rank: Math.sin(seed * 97 + i * 131) })).sort((a, b) => a.rank - b.rank).map(({ item }) => item);

describe('endroits de la carte des sorties', () => {
  it('regroupe à 5 km du départ le plus entouré, sans s’étendre de proche en proche', () => {
    // Une file de départs tous les 3 km : de proche en proche, ils n'en feraient qu'un de 18 km.
    const chain = Array.from({ length: 7 }, (_, i) => start(`s${i}`, i * 3000, 0));
    const places = outingPlaces(chain);
    expect(places.length).toBeGreaterThan(1);
    for (const place of places) {
      for (const file of place.files) {
        const { start: p } = chain.find((s) => s.file === file)!;
        expect(haversineDistance(place.center.lat, place.center.lon, p.lat, p.lon)).toBeLessThanOrEqual(5000);
      }
    }
    expect(places.flatMap((p) => p.files)).toHaveLength(7);
  });

  it('ne dépend pas de l’ordre des sorties reçues', () => {
    const list = Array.from({ length: 60 }, (_, i) => start(`s${i}`, 9000 * Math.sin(i * 12.9), 9000 * Math.sin(i * 78.2), i % 3 ? 'Nord' : 'Sud'));
    const expected = outingPlaces(list);
    for (const seed of [1, 2, 3]) expect(outingPlaces(shuffled(list, seed))).toEqual(expected);
  });

  it('du plus au moins fréquenté, les sorties de la plus récente à la plus ancienne', () => {
    const places = outingPlaces([start('s1', 0, 0), start('s2', 50_000, 0), start('s3', 50_100, 0), start('s4', 100, 100), start('s5', 50, 0)]);
    expect(places.map((p) => p.files)).toEqual([['s5', 's4', 's1'], ['s3', 's2']]);
  });

  it('nom : le plus fréquent ; à égalité, le plus proche du centre ; sinon « Lieu inconnu »', () => {
    const [frequent] = outingPlaces([start('s1', 0, 0, 'Port'), start('s2', 10, 0, 'Plage'), start('s3', 20, 0, 'Plage'), start('s4', 5, 0)]);
    expect(frequent.name).toBe('Plage');
    // Même voisinage pour tous : le centre est le plus ancien.
    const [nearest] = outingPlaces([start('s1', 0, 0), start('s2', 900, 0, 'Loin'), start('s3', 100, 0, 'Près')]);
    expect(nearest.name).toBe('Près');
    expect(outingPlaces([start('s1', 0, 0)])[0].name).toBe(UNKNOWN_PLACE);
  });

  it('deux endroits voisins de même nom n’en font qu’un ; deux lieux inconnus restent deux', () => {
    const named = [start('s1', 0, 0, 'Baie'), start('s2', 8000, 0, 'Baie'), start('s3', 30_000, 0, 'Baie')];
    expect(filesOf(outingPlaces(named))).toEqual(expect.arrayContaining(['s1,s2', 's3']));
    expect(outingPlaces(named)).toHaveLength(2);
    expect(outingPlaces([start('s1', 0, 0), start('s2', 8000, 0)])).toHaveLength(2);
  });

  it('de part et d’autre du 180e méridien, un seul endroit', () => {
    const [east, west] = [179.995, -179.995].map((lon, i): OutingStart => ({ file: `s${i}`, startMs: i, start: { lat: 0, lon }, placeName: null }));
    expect(outingPlaces([east, west])).toHaveLength(1);
  });

  it('mille sorties, sans attendre', () => {
    const list = Array.from({ length: 1000 }, (_, i) => start(`s${i}`, 20_000 * Math.sin(i * 12.9), 20_000 * Math.sin(i * 78.2)));
    const before = performance.now();
    expect(outingPlaces(list).flatMap((p) => p.files)).toHaveLength(1000);
    expect(performance.now() - before).toBeLessThan(1000);
  });

  it('cadrage : les points à 5 km du centre seulement ; rien de lu, un carré autour', () => {
    const center = at(0, 0);
    const track = Float64Array.from([at(0, 0), at(3000, 1000), at(40_000, 0)].flatMap((p) => [p.lat, p.lon]));
    const [[south, west], [north, east]] = placeBounds(center, [track])!;
    expect(haversineDistance(south, west, south, east)).toBeCloseTo(3000, -2);
    expect(haversineDistance(south, west, north, west)).toBeCloseTo(1000, -2);
    expect(placeBounds(center, [])).toBeNull();
    const [[low], [high]] = boundsAround(center, 1500);
    expect(haversineDistance(low, center.lon, high, center.lon)).toBeCloseTo(3000, -1);
  });
});
