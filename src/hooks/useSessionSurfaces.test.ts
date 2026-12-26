import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeKinematics } from '../core/kinematics';
import type { SessionSurfaces } from '../library/record';
import { at } from '../test/geo.fixture';
import { createSessionAssetCache, shouldStoreFound } from './sessionAsset';
import { currentSurfacesTest, searchSurfaces } from './useSessionSurfaces';

/** Course de `lengthM` mètres vers l'est, à 3 m/s, `hz` points par seconde. */
const trackOf = (lengthM: number, hz = 1) => computeKinematics(
  Array.from({ length: Math.floor((lengthM / 3) * hz) + 1 }, (_, i) => ({
    ...at((3 * i) / hz, 0), time: new Date(Date.UTC(2026, 11, 20, 9) + (i * 1000) / hz).toISOString(),
  }))
);

const answer = (json: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(json), { status: 200 })));
const EMPTY = { elements: [] };

afterEach(() => vi.unstubAllGlobals());

describe('voies d\'une trace sur OpenStreetMap, réponse vide (V2-2)', () => {
  it.each([1, 5])('au-delà de 500 m : une erreur, rien de gardé ni de rangé, et le réessai repart (%i Hz)', async (hz) => {
    answer(EMPTY);
    const track = trackOf(900, hz);
    const cache = createSessionAssetCache<SessionSurfaces>();
    const stored: SessionSurfaces[] = [];
    const run = () => cache.run('t', () => searchSurfaces(track), (value) => stored.push(value));
    await expect(run()).rejects.toThrow('Aucune voie trouvée');
    expect(cache.get('t')).toBeUndefined();
    expect(stored).toEqual([]);

    answer({ elements: [{ type: 'way', id: 1, tags: { highway: 'track' }, geometry: [at(-50, 0), at(1000, 0)] }] });
    await run();
    expect(stored).toHaveLength(1);
    expect(currentSurfacesTest(track)(stored[0])).toBe(true);
  });

  it('trace courte : vide est une réponse, rangée et tenue pour à jour', async () => {
    answer(EMPTY);
    const track = trackOf(300);
    const found = await searchSurfaces(track);
    expect(found.tags).toEqual([]);
    expect(currentSurfacesTest(track)(found)).toBe(true);
  });

  it('fiche rangée vide avant : cherchée de nouveau si la trace est longue, jamais réécrite en boucle', async () => {
    answer(EMPTY);
    const empty = await searchSurfaces(trackOf(300));
    const isCurrent = currentSurfacesTest(trackOf(900));
    expect(isCurrent(empty)).toBe(false);
    // Un résultat vide que la fiche refuserait n'y est pas rangé, sinon chaque écriture en appellerait une autre.
    expect(shouldStoreFound(empty, false, isCurrent)).toBe(false);
    expect(shouldStoreFound({ ...empty, tags: ['highway=track'] }, false, isCurrent)).toBe(true);
    expect(shouldStoreFound({ ...empty, tags: ['highway=track'] }, true, isCurrent)).toBe(false);
    expect(shouldStoreFound(undefined, false, isCurrent)).toBe(false);
  });
});
