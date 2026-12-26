import { afterEach, describe, expect, it, vi } from 'vitest';

/** « Tout supprimer » : chaque document recalculable de l'appareil part avec le reste, celui de la carte des sorties compris (lot 345). */
describe('remise à zéro des fichiers de l’appareil', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('efface les traces de la carte des sorties et les vignettes, chacune dans son cache', async () => {
    const stores = new Map<string, Map<string, string>>();
    vi.stubGlobal('caches', {
      open: async (name: string) => {
        const entries = stores.get(name) ?? new Map<string, string>();
        stores.set(name, entries);
        return {
          match: async (url: string) => (entries.has(url) ? new Response(entries.get(url)) : undefined),
          put: async (url: string, response: Response) => { entries.set(url, await response.text()); },
          keys: async () => [],
          delete: async (url: string) => entries.delete(url),
        };
      },
      has: async (name: string) => stores.has(name),
      delete: async (name: string) => stores.delete(name),
    });
    vi.resetModules();
    const { outingTracksDocument, previewDocument } = await import('./previewStore');
    const { clearDeviceFiles } = await import('./appReset');
    await previewDocument.write('vignettes');
    await outingTracksDocument.write('traces');
    // Deux documents à part : ni l'un ni l'autre n'a écrit chez son voisin.
    expect(await previewDocument.read()).toBe('vignettes');
    expect(await outingTracksDocument.read()).toBe('traces');
    expect(stores.get('tracker-vignettes')?.get('/vignettes-gardees/vignettes.json')).toBe('vignettes');
    await clearDeviceFiles();
    expect(await previewDocument.read()).toBeNull();
    expect(await outingTracksDocument.read()).toBeNull();
  });
});
