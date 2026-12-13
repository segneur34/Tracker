import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createJsonStore, createMirroredBackend, createWriteTracker, loadNativeEntries, type PreferencesReader, type StorageBackend } from './storage';

/** Preferences simulées du téléphone, pour `initStorage`. */
const preferences = {
  values: {} as Record<string, string>,
  failures: {} as Record<string, number>,
  keysFail: false,
  written: [] as string[],
};

vi.mock('./runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./runtime')>()),
  isNativeApp: () => true,
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    keys: async () => {
      if (preferences.keysFail) throw new Error('liste illisible');
      return { keys: Object.keys(preferences.values) };
    },
    get: async ({ key }: { key: string }) => {
      if ((preferences.failures[key] ?? 0) > 0) {
        preferences.failures[key] -= 1;
        throw new Error('lecture refusée');
      }
      return { value: preferences.values[key] ?? null };
    },
    set: async ({ key }: { key: string }) => {
      preferences.written.push(key);
    },
    remove: async ({ key }: { key: string }) => {
      delete preferences.values[key];
    },
  },
}));

beforeEach(() => {
  preferences.values = {};
  preferences.failures = {};
  preferences.keysFail = false;
  preferences.written = [];
});

/** Module du stockage neuf, sans le chargement d'un test précédent. */
const freshStorage = async () => {
  vi.resetModules();
  return import('./storage');
};

/** Stockage en mémoire, qui se comporte comme `localStorage`. */
const memoryBackend = (initial: Record<string, string> = {}): StorageBackend & { data: Map<string, string> } => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};

/** Stockage qui refuse tout, comme un navigateur aux données de site bloquées ou au quota plein. */
const failingBackend: StorageBackend = {
  getItem: () => {
    throw new Error('stockage bloqué');
  },
  setItem: () => {
    throw new Error('quota dépassé');
  },
};

describe('createJsonStore', () => {
  it('rend null pour une clé jamais écrite', () => {
    const store = createJsonStore(() => memoryBackend());
    expect(store.read('tracker.sportSettings')).toBeNull();
  });

  it('relit ce qu\'il a écrit', () => {
    const backend = memoryBackend();
    const store = createJsonStore(() => backend);
    const settings = { sport: 'windsurf', thresholds: { windsurf: 6.5 } };

    store.write('tracker.sportSettings', settings);

    expect(store.read('tracker.sportSettings')).toEqual(settings);
  });

  it('écrit le même JSON que l\'ancien accès direct, pour relire les données déjà enregistrées', () => {
    // Les réglages, notes et tailles de panneaux de l'utilisateur ont été
    // écrits par `localStorage.setItem(clé, JSON.stringify(valeur))` : le
    // format ne doit pas changer d'un octet.
    const value = { 'sailing.carte': { width: 640, height: 600 } };
    const backend = memoryBackend();
    createJsonStore(() => backend).write('tracker.panelSizes', value);

    expect(backend.data.get('tracker.panelSizes')).toBe(JSON.stringify(value));

    const legacy = memoryBackend({ 'tracker.panelSizes': JSON.stringify(value) });
    expect(createJsonStore(() => legacy).read('tracker.panelSizes')).toEqual(value);
  });

  it('rend null sur un JSON illisible au lieu de lever une erreur', () => {
    const store = createJsonStore(() => memoryBackend({ 'tracker.sections': '{"sailing": ' }));
    expect(store.read('tracker.sections')).toBeNull();
  });

  it('ne lève aucune erreur quand le stockage refuse de lire ou d\'écrire', () => {
    const store = createJsonStore(() => failingBackend);
    expect(store.read('tracker.sailingNotes')).toBeNull();
    expect(() => store.write('tracker.sailingNotes', { a: 1 })).not.toThrow();
  });

  it('absorbe aussi l\'erreur levée dès l\'accès au stockage', () => {
    const store = createJsonStore(() => {
      throw new Error('localStorage inaccessible');
    });
    expect(store.read('tracker.runnerProfile')).toBeNull();
    expect(() => store.write('tracker.runnerProfile', { me: {} })).not.toThrow();
  });

  it('garde pour la session une valeur que le stockage refuse, au lieu de relire l\'ancienne', () => {
    // Quota plein : l'ancienne valeur reste lisible, la nouvelle ne s'écrit pas.
    const backend = memoryBackend({ 'tracker.sportSettings': '{"sport":"wingfoil"}' });
    const full: StorageBackend = { getItem: backend.getItem, setItem: () => { throw new Error('quota dépassé'); } };
    let refuse = true;
    const store = createJsonStore(() => (refuse ? full : backend));

    store.write('tracker.sportSettings', { sport: 'kite' });
    expect(store.read('tracker.sportSettings')).toEqual({ sport: 'kite' });
    expect(backend.data.get('tracker.sportSettings')).toBe('{"sport":"wingfoil"}');

    // Le stockage accepte de nouveau : la valeur écrite fait foi.
    refuse = false;
    store.write('tracker.sportSettings', { sport: 'windsurf' });
    expect(backend.data.get('tracker.sportSettings')).toBe('{"sport":"windsurf"}');
    refuse = true;
    expect(store.read('tracker.sportSettings')).toEqual({ sport: 'windsurf' });
  });

  it("ne prévient l'abonné d'une clé que des écritures de cette clé, refusées comprises", () => {
    let refuse = false;
    const backend = memoryBackend();
    const store = createJsonStore(() => (refuse ? { getItem: backend.getItem, setItem: () => { throw new Error('quota'); } } : backend));
    let calls = 0;
    const unsubscribe = store.subscribeKey('tracker.sportSettings', () => calls++);
    store.write('tracker.panelSizes', {});
    expect(calls).toBe(0);
    store.write('tracker.sportSettings', {});
    refuse = true;
    store.write('tracker.sportSettings', { a: 1 });
    expect(calls).toBe(2);
    unsubscribe();
    store.write('tracker.sportSettings', {});
    expect(calls).toBe(2);
  });

  it('signale chaque refus, et seulement les refus, y compris ceux constatés plus tard', () => {
    let refuse = false;
    const backend = memoryBackend();
    const store = createJsonStore(() => (refuse ? failingBackend : backend));
    const failures: string[] = [];
    const unsubscribe = store.subscribeFailure((key) => failures.push(key));
    store.write('tracker.panelSizes', {});
    refuse = true;
    store.write('tracker.libraryCache', {});
    store.reportFailure('tracker.followedTrace');
    unsubscribe();
    store.write('tracker.sections', {});
    expect(failures).toEqual(['tracker.libraryCache', 'tracker.followedTrace']);
  });

  it("signale chaque écriture aux abonnés, même refusée, jusqu'au désabonnement", () => {
    const store = createJsonStore(() => failingBackend);
    const keys: string[] = [];
    const unsubscribe = store.subscribe((key) => keys.push(key));
    store.write('tracker.sportSettings', { sport: 'kite' });
    unsubscribe();
    store.write('tracker.runnerProfile', {});
    expect(keys).toEqual(['tracker.sportSettings']);
  });
});

describe('createJsonStore, lecture mise en cache (E-O3)', () => {
  it('rend le même objet tant que la valeur brute ne change pas, un neuf après une écriture', () => {
    const backend = memoryBackend({ 'tracker.x': '{"a":{"b":1}}' });
    const store = createJsonStore(() => backend);
    const first = store.read<{ a: { b: number } }>('tracker.x');
    expect(store.read('tracker.x')).toBe(first);
    store.write('tracker.x', { a: { b: 2 } });
    const second = store.read<{ a: { b: number } }>('tracker.x');
    expect(second).not.toBe(first);
    expect(second?.a.b).toBe(2);
    // Valeur changée par un autre écrivain (autre onglet) : relue.
    backend.data.set('tracker.x', '{"a":{"b":3}}');
    expect(store.read<{ a: { b: number } }>('tracker.x')?.a.b).toBe(3);
  });

  it("gèle en profondeur l'objet rendu en développement : un appelant ne peut pas le modifier en douce", () => {
    const store = createJsonStore(() => memoryBackend({ 'tracker.x': '{"a":{"b":1}}' }));
    const value = store.read<{ a: { b: number } }>('tracker.x')!;
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.a)).toBe(true);
  });
});

describe('createJsonStore, écriture à texte identique', () => {
  /** Stockage en mémoire qui relève chaque `setItem`. */
  const countingBackend = (initial: Record<string, string> = {}) => {
    const backend = memoryBackend(initial);
    const writes: string[] = [];
    return { backend, writes, store: createJsonStore(() => ({ ...backend, setItem: (key, value) => { writes.push(key); backend.setItem(key, value); } })) };
  };

  it("n'écrit pas un texte déjà rangé, mais prévient les abonnés", () => {
    const { writes, store } = countingBackend({ 'tracker.libraryCache': '{"a":1}' });
    const heard: string[] = [];
    store.subscribe((key) => heard.push(key));
    store.write('tracker.libraryCache', { a: 1 });
    expect(writes).toEqual([]);
    expect(heard).toEqual(['tracker.libraryCache']);
  });

  it('écrit dès que le texte change, et une clé absente', () => {
    const { backend, writes, store } = countingBackend({ 'tracker.libraryCache': '{"a":1}' });
    store.write('tracker.libraryCache', { a: 2 });
    store.write('tracker.autre', { a: 1 });
    store.write('tracker.libraryCache', { a: 2 });
    expect(writes).toEqual(['tracker.libraryCache', 'tracker.autre']);
    expect(backend.data.get('tracker.libraryCache')).toBe('{"a":2}');
  });

  it('relit la valeur rangée à chaque écriture : changée par un autre écrivain, elle est réécrite', () => {
    const { backend, writes, store } = countingBackend({ 'tracker.libraryCache': '{"a":1}' });
    backend.data.set('tracker.libraryCache', '{"a":9}');
    store.write('tracker.libraryCache', { a: 1 });
    expect(writes).toEqual(['tracker.libraryCache']);
    expect(backend.data.get('tracker.libraryCache')).toBe('{"a":1}');
  });

  it('retente une valeur refusée, même identique à celle rangée entre-temps', () => {
    const backend = memoryBackend();
    const writes: string[] = [];
    let refuse = true;
    const store = createJsonStore(() => ({
      getItem: backend.getItem,
      setItem: (key, value) => {
        if (refuse) throw new Error('quota dépassé');
        writes.push(key);
        backend.setItem(key, value);
      },
    }));
    store.write('tracker.panelSizes', { a: 1 });
    // Un autre écrivain range le même texte : la valeur gardée en mémoire est quand même réécrite, puis oubliée.
    backend.data.set('tracker.panelSizes', '{"a":1}');
    refuse = false;
    store.write('tracker.panelSizes', { a: 1 });
    store.write('tracker.panelSizes', { a: 1 });
    expect(writes).toEqual(['tracker.panelSizes']);
  });

  it('retente une valeur dont le refus est signalé plus tard (Preferences natives), une fois', () => {
    const { writes, store } = countingBackend();
    store.write('tracker.x', { b: 1 });
    store.reportFailure('tracker.x');
    store.write('tracker.x', { b: 1 });
    store.write('tracker.x', { b: 1 });
    expect(writes).toEqual(['tracker.x', 'tracker.x']);
  });

  it('écritures suspendues : rien, même à texte changé, comme avant (lot 252)', () => {
    const { writes, store } = countingBackend({ 'tracker.libraryCache': '{"a":1}' });
    store.suspendWrites();
    store.write('tracker.libraryCache', { a: 2 });
    expect(writes).toEqual([]);
  });
});

describe('createMirroredBackend', () => {
  it('lit depuis la mémoire amorcée et recopie chaque écriture', () => {
    const persisted: [string, string][] = [];
    const backend = createMirroredBackend({ 'tracker.sections': '{"sailing":{"global":true}}' }, (key, value) => {
      persisted.push([key, value]);
    });
    const store = createJsonStore(() => backend);

    expect(store.read('tracker.sections')).toEqual({ sailing: { global: true } });
    store.write('tracker.panelSizes', { 'sailing.carte': { width: 600 } });

    expect(store.read('tracker.panelSizes')).toEqual({ 'sailing.carte': { width: 600 } });
    expect(persisted).toEqual([['tracker.panelSizes', '{"sailing.carte":{"width":600}}']]);
  });
});

describe('chargement du stockage du téléphone (A3)', () => {
  const reader = (values: Record<string, string>, failures: Record<string, number>): PreferencesReader => ({
    keys: async () => ({ keys: Object.keys(values) }),
    get: async ({ key }) => {
      if ((failures[key] ?? 0) > 0) {
        failures[key] -= 1;
        throw new Error('lecture refusée');
      }
      return { value: values[key] };
    },
  });

  it('lit les autres clés quand une lecture échoue, et la relève', async () => {
    const load = await loadNativeEntries(reader({ a: '1', b: '2', c: '3' }, { b: 2 }));
    expect(load.initial).toEqual({ a: '1', c: '3' });
    expect(load.failedKeys).toEqual(['b']);
  });

  it('refait une fois une lecture en échec', async () => {
    const load = await loadNativeEntries(reader({ a: '1', b: '2' }, { b: 1 }));
    expect(load.initial).toEqual({ a: '1', b: '2' });
    expect(load.failedKeys).toEqual([]);
  });

  it('lève si la liste des clés est illisible', async () => {
    await expect(loadNativeEntries({ keys: async () => { throw new Error('non'); }, get: async () => ({ value: null }) })).rejects.toThrow();
  });

  it("au démarrage, garde une clé illisible en mémoire seulement et relève l'échec", async () => {
    preferences.values = { 'tracker.a': '"un"', 'tracker.b': '"deux"' };
    preferences.failures = { 'tracker.b': 2 };
    const storage = await freshStorage();
    await storage.initStorage();
    expect(storage.storageStartupFailure()).toEqual({ all: false, keys: ['tracker.b'] });
    expect(storage.jsonStore.read('tracker.a')).toBe('un');
    expect(storage.jsonStore.read('tracker.b')).toBeNull();
    storage.jsonStore.write('tracker.b', 'défaut');
    storage.jsonStore.write('tracker.a', 'autre');
    expect(storage.jsonStore.read('tracker.b')).toBe('défaut');
    // La vraie valeur, peut-être encore sur le téléphone, n'est jamais écrasée.
    expect(preferences.written).toEqual(['tracker.a']);
  });

  it('reste en mémoire, sans localStorage, si rien ne peut être lu', async () => {
    preferences.values = { 'tracker.a': '"un"' };
    preferences.keysFail = true;
    const storage = await freshStorage();
    await storage.initStorage();
    expect(storage.storageStartupFailure()).toEqual({ all: true, keys: [] });
    storage.jsonStore.write('tracker.a', 'autre');
    expect(storage.jsonStore.read('tracker.a')).toBe('autre');
    expect(preferences.written).toEqual([]);
  });

  it('sans échec, ne relève rien', async () => {
    preferences.values = { 'tracker.a': '"un"' };
    const storage = await freshStorage();
    await storage.initStorage();
    expect(storage.storageStartupFailure()).toBeNull();
    expect(storage.jsonStore.read('tracker.a')).toBe('un');
  });
});

describe('écritures suivies avant la fermeture (lot 232)', () => {
  it('attend celles en cours, celles lancées pendant l’attente comprises, échecs compris, sans lever', async () => {
    const tracker = createWriteTracker();
    await tracker.settle();
    const done: string[] = [];
    let first: () => void = () => undefined;
    tracker.track(new Promise<void>((resolve) => { first = resolve; }).then(() => {
      done.push('première');
      // Une écriture lancée pendant l'attente : attendue aussi.
      tracker.track(Promise.resolve().then(() => done.push('suivante')));
    }));
    tracker.track(Promise.reject(new Error('refusée')));
    let settled = false;
    const waiting = tracker.settle().then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    first();
    await waiting;
    expect(done).toEqual(['première', 'suivante']);
  });
});

describe('remise à zéro du stockage (lot 252)', () => {
  /** Stockage en mémoire qui sait retirer et énumérer, comme `localStorage`. */
  const fullBackend = (initial: Record<string, string> = {}): StorageBackend & { data: Map<string, string> } => {
    const data = new Map(Object.entries(initial));
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i] ?? null,
    };
  };

  it('retire une clé sans prévenir les abonnés, et la relit absente', () => {
    const backend = fullBackend({ 'tracker.a': '"un"', 'tracker.b': '"deux"' });
    const store = createJsonStore(() => backend);
    expect(store.read('tracker.a')).toBe('un');
    const heard: string[] = [];
    store.subscribe((key) => heard.push(key));
    store.remove('tracker.a');
    expect(store.read('tracker.a')).toBeNull();
    expect(backend.data.has('tracker.a')).toBe(false);
    expect(heard).toEqual([]);
    expect(store.keys()).toEqual(['tracker.b']);
  });

  it("écritures suspendues : rien n'est écrit ni annoncé, jusqu'à la reprise ; un retrait reste permis", () => {
    const backend = fullBackend({ 'tracker.a': '"un"' });
    const store = createJsonStore(() => backend);
    const heard: string[] = [];
    store.subscribe((key) => heard.push(key));
    store.suspendWrites();
    expect(store.writesSuspended()).toBe(true);
    store.write('tracker.b', 'deux');
    store.remove('tracker.a');
    expect([...backend.data.keys()]).toEqual([]);
    expect(heard).toEqual([]);
    store.resumeWrites();
    store.write('tracker.b', 'deux');
    expect(backend.data.get('tracker.b')).toBe('"deux"');
  });

  it('une valeur refusée, gardée en mémoire, est retirée aussi et comptée parmi les clés', () => {
    const store = createJsonStore(() => failingBackend);
    store.write('tracker.a', 'un');
    expect(store.keys()).toEqual(['tracker.a']);
    store.remove('tracker.a');
    expect(store.read('tracker.a')).toBeNull();
    expect(store.keys()).toEqual([]);
  });

  it('un stockage sans retrait ni liste ne lève pas', () => {
    const store = createJsonStore(() => memoryBackend({ 'tracker.a': '"un"' }));
    store.remove('tracker.a');
    expect(store.keys()).toEqual([]);
  });

  it("la version miroir retire de la mémoire, et l'attente retire des Preferences, en retentant une fois", async () => {
    const persisted: Record<string, string> = { 'tracker.a': '"un"', 'tracker.b': '"deux"' };
    const removed: string[] = [];
    const backend = createMirroredBackend({ ...persisted }, () => undefined);
    const store = createJsonStore(() => backend);
    const { removeStoredKeys, storedKeys } = await freshStorage();
    let refusals = 1;
    const prefs = {
      keys: async () => ({ keys: Object.keys(persisted) }),
      remove: async ({ key }: { key: string }) => {
        if (key === 'tracker.b' && refusals-- > 0) throw new Error('refusé une fois');
        removed.push(key);
        delete persisted[key];
      },
    };
    expect((await storedKeys(store, prefs)).sort()).toEqual(['tracker.a', 'tracker.b']);
    await removeStoredKeys(['tracker.a', 'tracker.b'], store, prefs);
    expect(store.read('tracker.a')).toBeNull();
    expect(store.keys()).toEqual([]);
    expect(removed.sort()).toEqual(['tracker.a', 'tracker.b']);
    expect(persisted).toEqual({});
  });

  it('au téléphone, les retraits vont aux Preferences chargées au démarrage', async () => {
    preferences.values = { 'tracker.a': '"un"', 'tracker.memoryFolder': '"d"' };
    const storage = await freshStorage();
    await storage.initStorage();
    expect((await storage.storedKeys()).sort()).toEqual(['tracker.a', 'tracker.memoryFolder']);
    await storage.removeStoredKeys(['tracker.a']);
    expect(preferences.values).toEqual({ 'tracker.memoryFolder': '"d"' });
    expect(storage.jsonStore.read('tracker.a')).toBeNull();
    storage.suspendWrites();
    storage.jsonStore.write('tracker.c', 'trois');
    expect(preferences.written).toEqual([]);
    expect(storage.writesSuspended()).toBe(true);
  });
});
