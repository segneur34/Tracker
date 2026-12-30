import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonStore } from '../platform/storage';
import { forgetFormerAnalysisTabs } from './useOpenSections';

describe('replis qui ne sont plus retenus, effacés au démarrage', () => {
  const memory = new Map<string, string>();
  beforeEach(() => {
    memory.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('la ligne « Niveau » du Profil (lot 263) : son repli part, celui de « Autres » reste ; une seule fois', () => {
    jsonStore.write('tracker.sections', { profil: { detail: true, niveau: true }, running: { general: true }, 'running.graphes': { vitesse: false } });
    forgetFormerAnalysisTabs();
    expect(jsonStore.read('tracker.sections')).toEqual({ profil: { detail: true }, 'running.graphes': { vitesse: false } });
    const written = memory.get('tracker.sections');
    forgetFormerAnalysisTabs();
    expect(memory.get('tracker.sections')).toBe(written);
  });

  it('Statistiques : l’onglet « comparer » retenu ouvert part, les autres restent (élément 393)', () => {
    jsonStore.write('tracker.sections', { statistiques: { general: true, comparer: true } });
    forgetFormerAnalysisTabs();
    expect(jsonStore.read('tracker.sections')).toEqual({ statistiques: { general: true } });
  });

  it('rien à effacer : rien n’est écrit', () => {
    jsonStore.write('tracker.sections', { profil: { detail: false } });
    const write = vi.spyOn(jsonStore, 'write');
    forgetFormerAnalysisTabs();
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });
});
