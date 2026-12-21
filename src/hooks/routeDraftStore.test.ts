import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRAVELLING_KEYS } from '../library/settingsFile';
import { EMPTY_ROUTE, addWaypoint } from '../planning/route';
import type { RouteDraft } from '../planning/routeDraft';
import { createJsonStore } from '../platform/storage';
import { ROUTE_DRAFT_KEY, createRouteDraftStore } from './routeDraftStore';
import { DRAFT_WRITE_DELAY_MS } from './sessionDraftStore';

/** Faux stockage de l'appareil : un second magasin dessus tient lieu d'application relancée, ou d'un autre onglet. */
const fakeDevice = () => {
  const data = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => void data.set(key, value));
  const json = () => createJsonStore(() => ({ getItem: (key) => data.get(key) ?? null, setItem }));
  return { json, setItem, stored: (): unknown => JSON.parse(data.get(ROUTE_DRAFT_KEY) ?? 'null') };
};

const route = addWaypoint(addWaypoint(EMPTY_ROUTE, { lat: 43.6, lon: 3.8 }, 'straight'), { lat: 43.61, lon: 3.8 }, 'straight');
const draft = (name: string): RouteDraft => ({
  route, mode: 'straight', loop: false, name, activityId: null, markGuide: null, saved: null, locked: false, importedElevation: null,
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('magasin de l’itinéraire en cours', () => {
  it('écrit une fois, 1 s après le dernier changement, et rendu à l’application relancée', () => {
    const device = fakeDevice();
    const store = createRouteDraftStore(device.json());
    for (const name of ['T', 'To', 'Tour']) store.set(draft(name));
    expect(device.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DRAFT_WRITE_DELAY_MS);
    expect(device.setItem).toHaveBeenCalledTimes(1);
    expect(createRouteDraftStore(device.json()).get()).toEqual(draft('Tour'));
  });

  it('page cachée ou fermée : écrit sans attendre, une seule fois', () => {
    const device = fakeDevice();
    const store = createRouteDraftStore(device.json());
    store.set(draft('Tour'));
    store.flush();
    store.flush();
    vi.advanceTimersByTime(DRAFT_WRITE_DELAY_MS);
    expect(device.setItem).toHaveBeenCalledTimes(1);
    expect(device.stored()).not.toBeNull();
  });

  it('oublié : effacé tout de suite, même avant sa première écriture', () => {
    const device = fakeDevice();
    const store = createRouteDraftStore(device.json());
    store.set(draft('Tour'));
    store.set(null);
    expect(device.stored()).toBeNull();
    vi.advanceTimersByTime(DRAFT_WRITE_DELAY_MS);
    expect(device.stored()).toBeNull();
    expect(store.get()).toBeNull();
  });

  it('rien ne change ici : rien n’est écrit, l’itinéraire d’un autre onglet reste', () => {
    const device = fakeDevice();
    const other = createRouteDraftStore(device.json());
    const empty = createRouteDraftStore(device.json());
    empty.set(null);
    other.set(draft('Tour'));
    other.flush();
    empty.set(null);
    empty.flush();
    expect(device.setItem).toHaveBeenCalledTimes(1);
    expect(device.stored()).not.toBeNull();
  });

  it('ne part pas dans le fichier de réglages synchronisé', () => {
    expect(TRAVELLING_KEYS).not.toContain(ROUTE_DRAFT_KEY);
  });
});
