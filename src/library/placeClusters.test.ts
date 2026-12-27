import { describe, expect, it } from 'vitest';
import { metersPerPixel } from '../core/displayConfig';
import { worldPx } from '../core/shareImage';
import { ORIGIN, at } from '../test/geo.fixture';
import { seededRandom } from '../test/sailing.fixture';
import { clusterPlaces, ringClusterOptions, ringSize, type PlaceCluster, type PlaceClusterOptions, type PlaceRing } from './placeClusters';

/** Anneau à (est, nord) mètres de l'origine. */
const ring = (id: string, eastM: number, northM: number, count: number, byFamily: PlaceRing['byFamily'] = { voile: count }, lastMs = 0): PlaceRing =>
  ({ place: { id, name: id, center: at(eastM, northM), files: [] }, count, byFamily, lastMs });

/** Anneaux de 50 px sans nom : la distance seule décide. */
const PLAIN: PlaceClusterOptions = { diameterPx: () => 50, nameWidthPx: () => 0, nameHeightPx: 0, gapPx: 4 };
const ZOOM = 9;
/** Mètres de `px` pixels à ce zoom, près de l'origine. */
const m = (px: number): number => px * metersPerPixel(ZOOM, ORIGIN.lat);
const idsOf = (clusters: PlaceCluster[]): string[] => clusters.map(({ places }) => places.map((p) => p.id).join('+'));

const random = seededRandom(371);
const FAMILIES = ['voile', 'course', 'velo'] as const;
/** Semis serré : 60 endroits sur 200 km, de 1 à 90 sorties. */
const SCATTER = Array.from({ length: 60 }, (_, i) => {
  const count = 1 + Math.floor(90 * random() ** 3);
  const first = Math.floor(random() * (count + 1));
  return ring(`endroit-${i}`, 200_000 * random(), 200_000 * random(), count, { [FAMILIES[i % 3]]: first, surf: count - first }, i % 5);
});

describe('anneaux fondus de la carte des sorties', () => {
  it('deux voisins fondus de loin, séparés de près', () => {
    const rings = [ring('petit', m(40), 0, 2), ring('grand', 0, 0, 5)];
    expect(idsOf(clusterPlaces(rings, ZOOM, PLAIN))).toEqual(['grand+petit']);
    expect(idsOf(clusterPlaces(rings, ZOOM + 1, PLAIN))).toEqual(['grand', 'petit']);
  });

  it('le vide entre deux anneaux compte', () => {
    expect(clusterPlaces([ring('a', 0, 0, 2), ring('b', m(53), 0, 1)], ZOOM, PLAIN)).toHaveLength(1);
    expect(clusterPlaces([ring('a', 0, 0, 2), ring('b', m(55), 0, 1)], ZOOM, PLAIN)).toHaveLength(2);
  });

  it('un anneau grossi par une fusion prend celui qu’il touche alors, même déjà vu', () => {
    const options = { ...PLAIN, diameterPx: (count: number) => count * 10 };
    // 5 et 3 sont à 50 px, plus que 25 + 15 + 4 ; avec le 2, le 5 passe à 7.
    const rings = [ring('a', 0, 0, 5), ring('b', m(50), 0, 3), ring('c', 0, m(-30), 2)];
    expect(idsOf(clusterPlaces(rings.slice(0, 2), ZOOM, options))).toEqual(['a', 'b']);
    expect(idsOf(clusterPlaces(rings, ZOOM, options))).toEqual(['a+b+c']);
  });

  it('le groupe reste à son endroit le plus fréquenté, même absorbé par un groupe plus grand', () => {
    const options = { ...PLAIN, diameterPx: (count: number) => count * 4 };
    // « chef » (12) ne touche personne au premier tour ; b, c et d (28) se fondent, grossissent et l'atteignent.
    const rings = [ring('chef', 0, 0, 12), ring('b', m(65), 0, 10), ring('c', m(95), 0, 9), ring('d', m(65), m(-35), 9)];
    expect(idsOf(clusterPlaces(rings.slice(0, 2), ZOOM, options))).toEqual(['chef', 'b']);
    expect(idsOf(clusterPlaces(rings, ZOOM, options))).toEqual(['chef+b+c+d']);
  });

  it('un anneau ne couvre pas le nom d’un autre', () => {
    const named = { ...PLAIN, nameWidthPx: () => 100, nameHeightPx: 25 };
    const above = ring('dessus', 0, 0, 3);
    // Juste dessous, sur le nom ; plus bas, libre ; de biais, sur le bout du nom ; à côté à la même hauteur, libre.
    expect(clusterPlaces([above, ring('b', 0, m(-70), 1)], ZOOM, PLAIN)).toHaveLength(2);
    expect(clusterPlaces([above, ring('b', 0, m(-70), 1)], ZOOM, named)).toHaveLength(1);
    expect(clusterPlaces([above, ring('b', 0, m(-82), 1)], ZOOM, named)).toHaveLength(2);
    expect(clusterPlaces([above, ring('b', m(60), m(-40), 1)], ZOOM, named)).toHaveLength(1);
    expect(clusterPlaces([above, ring('b', m(80), 0, 1)], ZOOM, named)).toHaveLength(2);
    // Le nom du moins fréquenté compte autant.
    expect(clusterPlaces([above, ring('b', 0, m(70), 1)], ZOOM, named)).toHaveLength(1);
  });

  it('un anneau seul reste tel quel', () => {
    const alone = ring('seul', 0, 0, 4, { voile: 1, velo: 3 });
    const [cluster] = clusterPlaces([alone], 3, ringClusterOptions(true));
    expect(cluster).toEqual({ places: [alone.place], count: 4, byFamily: alone.byFamily });
    expect(cluster.byFamily).toBe(alone.byFamily);
    expect(clusterPlaces([], 3, ringClusterOptions(true))).toEqual([]);
  });

  it('ne dépend pas de l’ordre reçu ; à égalité, le plus récemment fréquenté', () => {
    const expected = clusterPlaces(SCATTER, 8, ringClusterOptions(false));
    expect(clusterPlaces([...SCATTER].reverse(), 8, ringClusterOptions(false))).toEqual(expected);
    expect(clusterPlaces([...SCATTER].sort((a, b) => a.place.center.lat - b.place.center.lat), 8, ringClusterOptions(false))).toEqual(expected);
    expect(idsOf(clusterPlaces([ring('a', 0, 0, 2, {}, 1), ring('b', m(10), 0, 2, {}, 2)], ZOOM, PLAIN))).toEqual(['b+a']);
  });

  it.each([true, false])('à tous les zooms, rien ne se touche et rien ne se perd (téléphone : %s)', (narrow) => {
    const options = ringClusterOptions(narrow);
    const sumOf = (list: readonly { byFamily: PlaceRing['byFamily'] }[], family: keyof PlaceRing['byFamily']) => list.reduce((s, r) => s + (r.byFamily[family] ?? 0), 0);
    const total = SCATTER.reduce((s, r) => s + r.count, 0);
    const lengths: number[] = [];
    for (let zoom = 0; zoom <= 12; zoom++) {
      const clusters = clusterPlaces(SCATTER, zoom, options);
      lengths.push(clusters.length);
      expect(clusters.reduce((s, c) => s + c.count, 0)).toBe(total);
      for (const family of [...FAMILIES, 'surf'] as const) expect(sumOf(clusters, family)).toBe(sumOf(SCATTER, family));
      expect(new Set(clusters.flatMap((c) => c.places.map((p) => p.id))).size).toBe(SCATTER.length);
      const drawn = clusters.map(({ places: [lead], count }) => ({ ...worldPx(lead.center.lat, lead.center.lon, zoom), r: ringSize(count, narrow) / 2 }));
      drawn.forEach((a, i) => drawn.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r + options.gapPx)));
    }
    expect(lengths[0]).toBe(1);
    expect(lengths[12]).toBeGreaterThan(lengths[7]);
  });
});
