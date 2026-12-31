import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewImageBackend } from '../platform/previewImages';
import { createPreviewImageStore } from './previewImageStore';
import { PREVIEW_IMAGE_INDEX_VERSION, previewImageName, profileMapPreviewKey, routePreviewImageKey, routePreviewKey } from './previewImages';

/** Magasin factice : fichiers en mémoire, index en texte, écritures comptées. */
const fakeBackend = (initialIndex: string | null = null, initialFiles: Record<string, Blob> = {}) => {
  const backend = {
    index: initialIndex,
    files: new Map<string, Blob>(Object.entries(initialFiles)),
    indexReads: 0,
    indexWrites: 0,
    refuseWrite: false,
    readIndex: async () => {
      backend.indexReads++;
      return backend.index;
    },
    writeIndex: async (text: string) => {
      backend.indexWrites++;
      backend.index = text;
    },
    read: async (name: string) => backend.files.get(name) ?? null,
    write: async (name: string, blob: Blob) => {
      if (backend.refuseWrite) throw new Error('plein');
      backend.files.set(name, blob);
    },
    remove: async (names: readonly string[]) => {
      for (const name of names) backend.files.delete(name);
    },
    names: async () => [...backend.files.keys()],
  };
  return backend satisfies PreviewImageBackend;
};

/** PNG factice de `bytes` octets, au contenu reconnaissable. */
const png = (bytes: number, fill = 1): Blob => new Blob([new Uint8Array(bytes).fill(fill)], { type: 'image/png' });

const firstByte = async (blob: Blob | null): Promise<number | null> =>
  blob ? new Uint8Array(await blob.arrayBuffer())[0] : null;

const OPTIONS = { maxBytes: 10_000, writeDelayMs: 2000, tidyDelayMs: 10_000 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('images de vignettes gardées sur l’appareil', () => {
  it('garde une image et la relit au lancement suivant, à l’identique', async () => {
    const backend = fakeBackend();
    const first = createPreviewImageStore(backend, OPTIONS);
    await first.keep('T|a.gpx', 'k1', png(1000, 7), null);
    expect(backend.files.size).toBe(1);
    expect(backend.indexWrites).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(backend.indexWrites).toBe(1);

    const next = createPreviewImageStore(backend, OPTIONS);
    const kept = await next.stored('T|a.gpx', 'k1');
    expect(kept?.size).toBe(1000);
    expect(await firstByte(kept)).toBe(7);
  });

  it('lit l’index une seule fois ; relire n’écrit rien', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    await Promise.all([store.stored('a', 'k'), store.stored('b', 'k'), store.keep('c', 'k', png(100), null)]);
    await store.flush();
    expect(await store.stored('c', 'k')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(backend.indexReads).toBe(1);
    expect(backend.indexWrites).toBe(1);
  });

  it('une autre clé (taille, bornes, trace) : rien de montré, puis remplacée, l’ancienne image effacée', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    await store.keep('a', 'ancienne', png(100, 1), null);
    expect(await store.stored('a', 'nouvelle')).toBeNull();
    await store.keep('a', 'nouvelle', png(200, 2), null);
    expect(await firstByte(await store.stored('a', 'nouvelle'))).toBe(2);
    expect(await store.stored('a', 'ancienne')).toBeNull();
    expect([...backend.files.keys()]).toEqual([previewImageName('a', 'nouvelle')]);
  });

  it('même image regardée : rien de réécrit', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    await store.keep('a', 'k', png(100), null);
    await store.flush();
    const write = vi.spyOn(backend, 'write');
    await store.keep('a', 'k', png(100), null);
    await vi.advanceTimersByTimeAsync(5000);
    expect(write).not.toHaveBeenCalled();
    expect(backend.indexWrites).toBe(1);
  });

  it('borne : oublie les moins récemment vues ; une image plus grosse que la borne n’est pas gardée', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, { ...OPTIONS, maxBytes: 2500 });
    await store.keep('a', 'k', png(1000), null);
    vi.setSystemTime(2_000_000);
    await store.keep('b', 'k', png(1000), null);
    vi.setSystemTime(3_000_000);
    // « a » vue : c'est « b » la moins récente.
    expect(await store.stored('a', 'k')).not.toBeNull();
    vi.setSystemTime(4_000_000);
    await store.keep('c', 'k', png(1000), null);
    expect(await store.stored('b', 'k')).toBeNull();
    expect(await store.stored('a', 'k')).not.toBeNull();
    expect(await store.stored('c', 'k')).not.toBeNull();
    expect(backend.files.size).toBe(2);

    await store.keep('c', 'k2', png(3000), null);
    expect(await store.stored('c', 'k2')).toBeNull();
    // L'ancienne image de la même session, périmée, part aussi.
    expect(await store.stored('c', 'k')).toBeNull();
    expect([...backend.files.keys()]).toEqual([previewImageName('a', 'k')]);
  });

  it('oublie au nettoyage les sessions que la bibliothèque ne porte plus, fichiers compris', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    await store.keep('T|a.gpx', 'k', png(100), null);
    await store.keep('T|b.gpx', 'k', png(100), null);
    await store.flush();
    await store.prune('T', ['a.gpx', 'b.gpx']);
    await vi.advanceTimersByTimeAsync(2000);
    // Rien d'oublié, rien de réécrit.
    expect(backend.indexWrites).toBe(1);
    await store.prune('T', ['a.gpx']);
    expect(await store.stored('T|b.gpx', 'k')).toBeNull();
    expect(await store.stored('T|a.gpx', 'k')).not.toBeNull();
    expect([...backend.files.keys()]).toEqual([previewImageName('T|a.gpx', 'k')]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(backend.indexWrites).toBe(2);
  });

  it('au chargement : images orphelines effacées, entrées sans image retirées', async () => {
    const kept = previewImageName('a', 'k');
    const lost = previewImageName('b', 'k');
    const index = JSON.stringify({
      version: PREVIEW_IMAGE_INDEX_VERSION,
      entries: { a: { image: 'k', name: kept, bytes: 100, usedAt: 1, meta: null }, b: { image: 'k', name: lost, bytes: 100, usedAt: 1, meta: null } },
    });
    const backend = fakeBackend(index, { [kept]: png(100), orphelin1: png(100), orphelin2: png(100) });
    const store = createPreviewImageStore(backend, OPTIONS);
    expect(await store.stored('a', 'k')).not.toBeNull();
    // Après les premières images montrées, pas avant.
    await vi.advanceTimersByTimeAsync(9000);
    expect(backend.files.size).toBe(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect([...backend.files.keys()]).toEqual([kept]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(Object.keys(JSON.parse(backend.index!).entries)).toEqual(['a']);
  });

  it('image illisible : entrée retirée, la vignette sera redessinée', async () => {
    const name = previewImageName('a', 'k');
    const index = JSON.stringify({ version: PREVIEW_IMAGE_INDEX_VERSION, entries: { a: { image: 'k', name, bytes: 100, usedAt: 1, meta: null } } });
    const backend = fakeBackend(index, { [name]: png(100) });
    const store = createPreviewImageStore({ ...backend, read: async () => null }, OPTIONS);
    expect(await store.stored('a', 'k')).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(JSON.parse(backend.index!).entries).toEqual({});
  });

  it('index illisible ou d’une autre version : vide, ses images effacées comme orphelines', async () => {
    const backend = fakeBackend('{pas du json', { vieille: png(100) });
    const store = createPreviewImageStore(backend, OPTIONS);
    expect(await store.stored('a', 'k')).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(backend.files.size).toBe(0);
    await store.keep('a', 'k', png(100), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(JSON.parse(backend.index!).version).toBe(PREVIEW_IMAGE_INDEX_VERSION);
  });

  it('emprise et bornes gardées avec l’image, relues au lancement suivant sous la même empreinte seulement', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    const meta = { bounds: [[43.1, 3.1], [43.2, 3.2]] as [[number, number], [number, number]], suggested: { minMs: 2, maxMs: 5 } };
    await store.keep('T|a.gpx', 'k', png(100), { fp: 'fp1', ...meta });
    await store.flush();
    const next = createPreviewImageStore(backend, OPTIONS);
    await next.open();
    expect(await next.meta('T|a.gpx', 'fp1')).toEqual(meta);
    expect(await next.meta('T|a.gpx', 'fp2')).toBeNull();
    expect(await next.meta('T|b.gpx', 'fp1')).toBeNull();
    expect(backend.indexReads).toBe(2);
  });

  it('index d’avant le lot 272b : oublié sans erreur ; une image redessinée pendant le ménage reste', async () => {
    const same = previewImageName('a', 'k');
    const index = JSON.stringify({ version: 1, entries: { a: { image: 'k', name: same, bytes: 100, usedAt: 1 } } });
    const backend = fakeBackend(index, { aaa: png(10), [same]: png(100, 1) });
    const slowRemove = backend.remove;
    let store: ReturnType<typeof createPreviewImageStore>;
    // La vignette est redessinée et rangée sous son ancien nom pendant que le ménage efface la première orpheline.
    backend.remove = async (names) => {
      if (names.includes('aaa')) await store.keep('a', 'k', png(100, 2), null);
      await slowRemove(names);
    };
    store = createPreviewImageStore(backend, OPTIONS);
    expect(await store.stored('a', 'k')).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...backend.files.keys()]).toEqual([same]);
    expect(await firstByte(await store.stored('a', 'k'))).toBe(2);
  });

  it('image coupée (poids autre que celui de l’index) : entrée retirée, la vignette sera redessinée', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    await store.keep('a', 'k', png(100), null);
    backend.files.set(previewImageName('a', 'k'), png(60));
    expect(await store.stored('a', 'k')).toBeNull();
    await store.keep('a', 'k', png(100), null);
    expect(await store.stored('a', 'k')).not.toBeNull();
  });

  it('arrêt brutal entre l’image et l’index : redessinée au lancement suivant, le fichier resté seul effacé', async () => {
    const backend = fakeBackend();
    await createPreviewImageStore(backend, OPTIONS).keep('a', 'k', png(100), null);
    // L'index n'a pas été écrit ; relancé avec une autre taille d'écran.
    expect(backend.index).toBeNull();
    vi.clearAllTimers();
    const next = createPreviewImageStore(backend, OPTIONS);
    expect(await next.stored('a', 'k')).toBeNull();
    await next.keep('a', 'k2', png(100), null);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...backend.files.keys()]).toEqual([previewImageName('a', 'k2')]);
    expect(Object.keys(JSON.parse(backend.index!).entries)).toEqual(['a']);
  });

  it('itinéraires et sessions : chaque ménage laisse les images de l’autre', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    const tour = routePreviewKey('T', 'tour');
    const lac = routePreviewKey('T', 'lac');
    await store.keep('T|a.gpx', 'k', png(100), null);
    await store.keep(tour, 'k', png(100), null);
    await store.keep(lac, 'k', png(100), null);
    await store.prune('T', ['b.gpx']);
    expect(await store.stored('T|a.gpx', 'k')).toBeNull();
    expect(await store.stored(tour, 'k')).not.toBeNull();
    await store.keep('T|b.gpx', 'k', png(100), null);
    await store.pruneRoutes('T', ['tour']);
    expect(await store.stored(tour, 'k')).not.toBeNull();
    expect(await store.stored(lac, 'k')).toBeNull();
    expect(await store.stored('T|b.gpx', 'k')).not.toBeNull();
    expect(backend.files.size).toBe(2);
  });

  it('carte du Profil : aucun ménage ne l’efface, ni la borne, ni un relancement ; elle ne chasse aucune vignette', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    const standing = profileMapPreviewKey('debout');
    await store.keep(standing, 'k', png(6000), null);
    vi.setSystemTime(2_000_000);
    await store.keep('T|a.gpx', 'k', png(6000), null);
    expect(await store.stored('T|a.gpx', 'k')).not.toBeNull();
    vi.setSystemTime(3_000_000);
    await store.keep('T|b.gpx', 'k', png(6000), null);
    // La borne ne compte et n'oublie que les vignettes.
    expect(await store.stored('T|a.gpx', 'k')).toBeNull();
    expect(await store.stored(standing, 'k')).not.toBeNull();
    await store.prune('T', ['c.gpx']);
    await store.pruneRoutes('T', ['tour']);
    expect(await store.stored('T|b.gpx', 'k')).toBeNull();
    expect(await store.stored(standing, 'k')).not.toBeNull();
    await store.flush();

    const next = createPreviewImageStore(backend, OPTIONS);
    await next.open();
    await vi.advanceTimersByTimeAsync(OPTIONS.tidyDelayMs);
    expect(await next.stored(standing, 'k')).not.toBeNull();
    // Redessinée (autre zone, autre taille) : une seule image par cadre.
    await next.keep(standing, 'k2', png(100), null);
    expect(backend.files.size).toBe(1);
  });

  it('itinéraire réécrit :l’ancienne image n’est plus montrée, puis remplacée', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    const key = routePreviewKey('T', 'tour');
    const image = (updatedAt: string) =>
      routePreviewImageKey({ shapeKey: `tour|${updatedAt}|trace`, width: 120, height: 90, pixelRatio: 3, eco: false });
    await store.keep(key, image('2026-12-01'), png(100), null);
    expect(await store.stored(key, image('2026-12-26'))).toBeNull();
    await store.keep(key, image('2026-12-26'), png(100), null);
    expect([...backend.files.keys()]).toEqual([previewImageName(key, image('2026-12-26'))]);
  });

  it('écriture d’image refusée : rien de gardé ; écriture d’index refusée : retentée à la suivante', async () => {
    const backend = fakeBackend();
    const store = createPreviewImageStore(backend, OPTIONS);
    backend.refuseWrite = true;
    await store.keep('a', 'k', png(100), null);
    expect(await store.stored('a', 'k')).toBeNull();
    backend.refuseWrite = false;

    let refuse = true;
    const indexed = createPreviewImageStore({
      ...backend,
      writeIndex: async (text) => {
        if (refuse) throw new Error('plein');
        await backend.writeIndex(text);
      },
    }, OPTIONS);
    await indexed.keep('b', 'k', png(100), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(backend.indexWrites).toBe(0);
    refuse = false;
    await indexed.flush();
    expect(backend.indexWrites).toBe(1);
  });
});
