import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Choix du dossier mémoire au téléphone et dans le navigateur (lot 365) : `Tracker` créé dans le dossier désigné,
 * écriture essayée avant que le choix soit retenu, et réouverture d'un choix gardé, d'avant ce lot compris : une
 * mémoire ne bouge jamais, et ne renaît jamais vide à côté de la vraie. Le programme Windows : `memoryFolder.disk.test.ts`.
 */

const native = vi.hoisted(() => ({ on: false }));
vi.mock('./runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./runtime')>()),
  isNativeApp: () => native.on,
}));

/** Le stockage du téléphone : contenu de l'arbre désigné (chemin → `dir` ou texte), et ce que le sélecteur rend. */
const phone = vi.hoisted(() => ({
  tree: new Map<string, string>(),
  picked: { uri: 'content://arbre', name: 'Documents' } as { uri: string | null; name?: string },
  granted: true,
  /** Erreur de l'écriture ou du listage, s'il y en a une. */
  writeError: null as Error | null,
  listError: null as Error | null,
  /** Écritures et suppressions demandées, dans l'ordre. */
  log: [] as string[],
}));
const store = vi.hoisted(() => ({ choice: null as unknown }));

vi.mock('@capacitor/core', async (importOriginal) => {
  const childrenOf = (path: string) => [...phone.tree.entries()]
    .filter(([p]) => (path === '' ? !p.includes('/') : p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/')))
    .map(([p, v]) => ({ name: p.split('/').pop()!, kind: v === 'dir' ? 'directory' : 'file', size: v.length, mtimeMs: 1 }));
  return {
    ...(await importOriginal<typeof import('@capacitor/core')>()),
    registerPlugin: () => ({
      pickFolder: async () => phone.picked,
      hasAccess: async () => ({ granted: phone.granted }),
      list: async ({ path }: { path: string }) => {
        if (phone.listError) throw phone.listError;
        return { entries: childrenOf(path) };
      },
      stat: async ({ path }: { path: string }) => ({ exists: phone.tree.has(path) && phone.tree.get(path) !== 'dir' }),
      // Comme le greffon : les dossiers qui manquent naissent avant que l'écriture n'échoue.
      writeText: async ({ path, text }: { path: string; text: string }) => {
        phone.log.push(`écrit ${path}`);
        const parts = path.split('/');
        for (let i = 1; i < parts.length; i++) phone.tree.set(parts.slice(0, i).join('/'), 'dir');
        if (phone.writeError) throw phone.writeError;
        phone.tree.set(path, text);
      },
      // Comme le greffon : un dossier part avec tout ce qu'il tient.
      remove: async ({ path }: { path: string }) => {
        phone.log.push(`efface ${path}`);
        for (const p of [...phone.tree.keys()]) if (p === path || p.startsWith(`${path}/`)) phone.tree.delete(p);
      },
    }),
  };
});
vi.mock('./storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./storage')>()),
  jsonStore: { read: () => store.choice, write: (_key: string, value: unknown) => { store.choice = value; } },
}));

const loaded = () => import('./memoryFolder');
const coded = (code: string) => Object.assign(new Error('Écriture impossible : EACCES'), { code });

beforeEach(() => {
  vi.resetModules();
  native.on = false;
  phone.tree.clear();
  phone.picked = { uri: 'content://arbre', name: 'Documents' };
  phone.granted = true;
  phone.writeError = null;
  phone.listError = null;
  phone.log = [];
  store.choice = null;
});
afterEach(() => vi.unstubAllGlobals());

describe('téléphone : dossier désigné', () => {
  beforeEach(() => { native.on = true; });

  it('Documents sans Tracker : créé dedans, essai effacé, adresse désignée gardée avec le sous-dossier', async () => {
    phone.tree.set('photo.jpg', 'x');
    const { chooseMemoryFolder, deviceFolderLocation } = await loaded();
    expect(await chooseMemoryFolder()).toMatchObject({ folder: { kind: 'device', label: 'dossier « Documents/Tracker »' }, placed: 'created' });
    expect([...phone.tree.keys()]).toEqual(['photo.jpg', 'Tracker']);
    expect(phone.log).toEqual(['écrit Tracker/essai-ecriture.tracker-new', 'efface Tracker/essai-ecriture.tracker-new']);
    expect(store.choice).toEqual({ uri: 'content://arbre', base: 'Tracker', label: 'dossier « Documents/Tracker »' });
    expect(deviceFolderLocation()).toEqual({ uri: 'content://arbre', base: 'Tracker' });
  });

  it('Tracker déjà là, ou désigné lui-même : contenu intact, mêmes libellés qu’avant le lot', async () => {
    phone.tree.set('Tracker', 'dir');
    phone.tree.set('Tracker/tracker.json', '{}');
    const { chooseMemoryFolder } = await loaded();
    expect(await chooseMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Documents/Tracker »' }, placed: 'inside' });
    phone.tree.clear();
    phone.picked = { uri: 'content://tracker', name: 'Documents/Tracker' };
    expect(await chooseMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Documents/Tracker »' }, placed: 'asIs' });
    expect(store.choice).toMatchObject({ uri: 'content://tracker', base: '' });
    expect(phone.tree.size).toBe(0);
  });

  it('écriture refusée : dit, choix d’avant gardé, le Tracker né de l’essai retiré', async () => {
    const before = { uri: 'content://avant', base: '', label: 'dossier « Documents/Tracker »' };
    store.choice = before;
    phone.picked = { uri: 'content://arbre', name: 'Download' };
    phone.writeError = coded('PERMISSION');
    const { chooseMemoryFolder, FolderRefusedError } = await loaded();
    const refusal = await chooseMemoryFolder().catch((err: unknown) => err);
    expect(refusal).toBeInstanceOf(FolderRefusedError);
    expect((refusal as Error).message).toBe("Tracker ne peut rien enregistrer dans le dossier « Download/Tracker » : Android en refuse l'accès. "
      + "Rien n'a changé : vos sessions restent dans le dossier « Documents/Tracker ».");
    expect(store.choice).toBe(before);
    expect(phone.tree.size).toBe(0);
  });

  it('refus quand le Tracker retenu a disparu : il n’est pas dit que les sessions y restent', async () => {
    const before = { uri: 'content://arbre', base: 'Tracker', label: 'dossier « Documents/Tracker »' };
    store.choice = before;
    phone.writeError = coded('PERMISSION');
    const { chooseMemoryFolder } = await loaded();
    const message = async () => ((await chooseMemoryFolder().catch((err: unknown) => err)) as Error).message;
    expect(await message()).toMatch(/Android en refuse l'accès\. Choisissez un autre dossier\.$/);
    expect(store.choice).toBe(before);
    // Encore là, il est nommé.
    phone.tree.set('Tracker', 'dir');
    expect(await message()).toMatch(/vos sessions restent dans le dossier « Documents\/Tracker »\.$/);
  });

  it('écriture refusée dans un Tracker qui existait : il reste, avec tout son contenu', async () => {
    phone.tree.set('Tracker', 'dir');
    phone.tree.set('Tracker/sessions', 'dir');
    phone.writeError = coded('NO_SPACE');
    const { chooseMemoryFolder } = await loaded();
    const refusal = await chooseMemoryFolder().catch((err: unknown) => err);
    expect((refusal as Error).message).toMatch(/ce disque est plein\. Choisissez un autre dossier\.$/);
    expect([...phone.tree.keys()]).toEqual(['Tracker', 'Tracker/sessions']);
    expect(store.choice).toBeNull();
  });

  it('un fichier nommé Tracker : refusé sans rien écrire ; un sous-dossier de mémoire aussi', async () => {
    phone.tree.set('Tracker', 'un fichier');
    const { chooseMemoryFolder } = await loaded();
    await expect(chooseMemoryFolder()).rejects.toThrow('Un fichier porte déjà le nom Tracker dans « Documents ».');
    phone.picked = { uri: 'content://x', name: 'Documents/Tracker/sessions' };
    await expect(chooseMemoryFolder()).rejects.toThrow('est un dossier de la mémoire Tracker');
    expect(phone.log).toEqual([]);
    expect(store.choice).toBeNull();
  });
});

describe('téléphone : réouverture', () => {
  beforeEach(() => { native.on = true; });
  const old = { uri: 'content://arbre', base: 'Tracker', label: 'dossier « Documents/Tracker »' };

  it('un choix d’avant ce lot se rouvre tel quel, sans rien écrire', async () => {
    const { openMemoryFolder } = await loaded();
    // Un dossier quelconque pris pour mémoire, même avec un Tracker dedans.
    store.choice = { uri: 'content://traces', base: '', label: 'dossier « Traces »' };
    phone.tree.set('Tracker', 'dir');
    const access = await openMemoryFolder();
    if (access.state !== 'ready') throw new Error(access.state);
    expect(access.folder.label).toBe('dossier « Traces »');
    expect((await access.folder.list('')).map((e) => e.name)).toEqual(['Tracker']);
    // Le sous-dossier Tracker d'un parent désigné, marqueur pas encore écrit ou écrit.
    store.choice = old;
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready', folder: { label: old.label } });
    phone.tree.set('Tracker/tracker.json', '{}');
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready', folder: { label: old.label } });
    expect(phone.log).toEqual([]);
  });

  it('Tracker disparu du dossier désigné : introuvable, jamais recréé vide', async () => {
    store.choice = old;
    phone.tree.set('photo.jpg', 'x');
    const { openMemoryFolder, MISSING_MEMORY_REASON } = await loaded();
    expect(await openMemoryFolder()).toEqual({ state: 'needs-permission', label: old.label, reason: MISSING_MEMORY_REASON });
    expect([...phone.tree.keys()]).toEqual(['photo.jpg']);
    expect(store.choice).toBe(old);
  });

  it('une lecture en échec ne prouve pas la disparition : ouverte comme avant', async () => {
    store.choice = old;
    phone.listError = coded('UNKNOWN');
    const { openMemoryFolder } = await loaded();
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready' });
  });

  it('accès retiré par Android : autorisation à redonner, sans autre raison', async () => {
    store.choice = old;
    phone.granted = false;
    const { openMemoryFolder } = await loaded();
    expect(await openMemoryFolder()).toEqual({ state: 'needs-permission', label: old.label });
  });
});

// --- Navigateur ---

/** Poignée de dossier du navigateur, sur un arbre en mémoire. */
class FakeDirectory {
  readonly kind = 'directory';
  name: string;
  children = new Map<string, FakeDirectory | 'fichier'>();
  permission = 'granted';
  createError: DOMException | null = null;
  constructor(name: string, children: Record<string, FakeDirectory | 'fichier'> = {}) {
    this.name = name;
    for (const [key, child] of Object.entries(children)) this.children.set(key, child);
  }
  async *keys() { yield* this.children.keys(); }
  async *entries() { yield* this.children.entries(); }
  async getDirectoryHandle(name: string, { create = false } = {}): Promise<FakeDirectory> {
    const child = this.children.get(name);
    if (child instanceof FakeDirectory) return child;
    if (child) throw new DOMException('x', 'TypeMismatchError');
    if (!create) throw new DOMException('x', 'NotFoundError');
    if (this.createError) throw this.createError;
    const made = new FakeDirectory(name);
    this.children.set(name, made);
    return made;
  }
  async removeEntry(name: string) {
    const child = this.children.get(name);
    if (child instanceof FakeDirectory && child.children.size > 0) throw new DOMException('x', 'InvalidModificationError');
    this.children.delete(name);
  }
  async queryPermission() { return this.permission; }
  async requestPermission() { return this.permission; }
}

describe('navigateur : dossier désigné et rouvert', () => {
  /** Ce que garde IndexedDB d'un lancement à l'autre. */
  let kept: Map<string, unknown>;
  let picked: FakeDirectory;
  let dbError: Error | null;

  beforeEach(() => {
    kept = new Map();
    dbError = null;
    picked = new FakeDirectory('Voile');
    const request = <T,>(result: T, error: Error | null = null) => {
      const r = { result, error, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
      queueMicrotask(() => (error ? r.onerror?.() : r.onsuccess?.()));
      return r;
    };
    const objectStore = {
      get: (key: string) => request(kept.get(key)),
      put: (value: unknown, key: string) => {
        if (!dbError) kept.set(key, value);
        return request(key, dbError);
      },
      delete: (key: string) => request(void kept.delete(key)),
    };
    vi.stubGlobal('FileSystemDirectoryHandle', FakeDirectory);
    vi.stubGlobal('indexedDB', { open: () => request({ transaction: () => ({ objectStore: () => objectStore }), close: () => undefined }) });
    vi.stubGlobal('window', { showDirectoryPicker: async () => picked });
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => new FakeDirectory(''), persist: async () => true } });
  });

  it('dossier sans Tracker : créé dedans, retenu, et rouvert au même endroit sous le même libellé', async () => {
    const { chooseMemoryFolder, openMemoryFolder } = await loaded();
    const chosen = await chooseMemoryFolder();
    expect(chosen).toMatchObject({ folder: { kind: 'picked', label: 'dossier « Voile/Tracker »' }, placed: 'created' });
    expect([...picked.children.keys()]).toEqual(['Tracker']);
    expect(kept.get('dossier')).toBe(picked);
    expect(kept.get('sous-dossier')).toBe('Tracker');
    // Le parent reçoit ensuite un dossier « sessions » : la mémoire n'y remonte pas.
    picked.children.set('sessions', new FakeDirectory('sessions'));
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready', folder: { label: 'dossier « Voile/Tracker »' } });
  });

  it('Tracker trouvé, sous son vrai nom ; mémoire désignée elle-même : telle quelle', async () => {
    const { chooseMemoryFolder, openMemoryFolder } = await loaded();
    picked = new FakeDirectory('Voile', { TRACKER: new FakeDirectory('TRACKER') });
    expect(await chooseMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Voile/TRACKER »' }, placed: 'inside' });
    picked = new FakeDirectory('Sauvegarde', { 'tracker.json': 'fichier', Tracker: new FakeDirectory('Tracker') });
    expect(await chooseMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Sauvegarde »' }, placed: 'asIs' });
    // Le marqueur disparaît : ce choix-là reste le dossier désigné, sans descendre.
    picked.children.delete('tracker.json');
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready', folder: { label: 'dossier « Sauvegarde »' } });
  });

  it('Tracker disparu : introuvable, jamais une mémoire neuve à sa place ni dans le parent', async () => {
    const { chooseMemoryFolder, openMemoryFolder, reconnectMemoryFolder, MISSING_MEMORY_REASON } = await loaded();
    await chooseMemoryFolder();
    picked.children.clear();
    expect(await openMemoryFolder()).toEqual({ state: 'needs-permission', label: 'dossier « Voile »', reason: MISSING_MEMORY_REASON });
    await expect(reconnectMemoryFolder()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(picked.children.size).toBe(0);
    expect(kept.get('dossier')).toBe(picked);
    // Remis en place, il se rouvre.
    picked.children.set('Tracker', new FakeDirectory('Tracker'));
    expect(await reconnectMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Voile/Tracker »' }, placed: 'asIs' });
  });

  it('un choix d’avant ce lot (sans sous-dossier rangé) se rouvre exactement comme alors, sans rien créer', async () => {
    const { openMemoryFolder, reconnectMemoryFolder } = await loaded();
    const label = async () => {
      const access = await openMemoryFolder();
      return access.state === 'ready' ? access.folder.label : access.state;
    };
    // Dossier quelconque pris pour mémoire : il le reste, vide compris.
    kept.set('dossier', picked);
    expect(await label()).toBe('dossier « Voile »');
    expect(picked.children.size).toBe(0);
    picked.children.set('sessions', new FakeDirectory('sessions'));
    expect(await label()).toBe('dossier « Voile »');
    expect((await reconnectMemoryFolder())?.folder.label).toBe('dossier « Voile »');
    // Parent de Tracker : le même sous-dossier.
    kept.set('dossier', new FakeDirectory('Documents', { Tracker: new FakeDirectory('Tracker') }));
    expect(await label()).toBe('dossier « Documents/Tracker »');
    // Le dossier Tracker lui-même.
    kept.set('dossier', new FakeDirectory('Tracker'));
    expect(await label()).toBe('dossier « Tracker »');
    expect([...kept.keys()]).toEqual(['dossier']);
  });

  it('un nouveau choix remplace le sous-dossier d’avant ; « oublier » efface les deux', async () => {
    const { chooseMemoryFolder, forgetChosenFolder, openMemoryFolder } = await loaded();
    await chooseMemoryFolder();
    picked = new FakeDirectory('Tracker');
    await chooseMemoryFolder();
    expect(kept.get('sous-dossier')).toBe('');
    expect(await openMemoryFolder()).toMatchObject({ folder: { label: 'dossier « Tracker »' } });
    await forgetChosenFolder();
    expect(kept.size).toBe(0);
    expect(await openMemoryFolder()).toMatchObject({ state: 'ready', folder: { kind: 'browser' } });
  });

  it('refus : fichier du même nom, création interdite, choix qui ne se range pas ; le choix d’avant reste', async () => {
    const { chooseMemoryFolder } = await loaded();
    const before = new FakeDirectory('Avant');
    kept.set('dossier', before);
    picked = new FakeDirectory('Voile', { Tracker: 'fichier' });
    await expect(chooseMemoryFolder()).rejects.toThrow('Un fichier porte déjà le nom Tracker dans « Voile ».');
    picked = new FakeDirectory('Voile');
    picked.createError = new DOMException('x', 'NotAllowedError');
    await expect(chooseMemoryFolder()).rejects.toThrow("le navigateur en refuse l'accès");
    picked = new FakeDirectory('Voile');
    dbError = new Error('base pleine');
    await expect(chooseMemoryFolder()).rejects.toThrow('base pleine');
    expect(picked.children.size).toBe(0);
    expect([...kept.entries()]).toEqual([['dossier', before]]);
  });
});
