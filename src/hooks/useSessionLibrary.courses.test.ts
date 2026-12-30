import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRecordWithRaw, serializeRecord } from '../library/record';
import type { FolderEntry, MemoryFolder } from '../platform/memoryFolder';
import { gpxAtTime, settle, tick, trackTestTimers } from '../test/library.fixture';
import { sessionRecord } from '../test/record.fixture';

/**
 * Courses de la mémoire (lot 309) : une relecture du dossier (« Mettre à jour », fin d'une synchronisation) qui croise
 * un enregistrement qu'on range, une suppression, une saisie ou l'écriture d'un autre appareil. Aucune ne s'attend :
 * ce qui a bougé depuis le listage l'emporte sur lui. Chaque course est posée à coup sûr, une opération du faux
 * dossier étant retenue le temps de faire l'autre.
 */

const files = new Map<string, string>();
const mtimes = new Map<string, number>();
const pendingFiles = new Map<string, string>();
/** Chemins écrits, dans l'ordre. */
const written: string[] = [];
/** Chemins dont l'écriture ou l'effacement lève. */
const refused = new Set<string>();
/** Chemins dont l'écriture seule lève, d'emblée ou en route : coupée, le début du texte reste sous le nom. */
const failingWrites = new Map<string, 'refusée' | 'coupée'>();
/** Fichiers d'un autre dossier mémoire, qu'on désigne à la place du premier (`chooseFolder`). */
const otherFiles = new Map<string, string>();
let clock = 1000;

/** Écrit un fichier comme le ferait un autre appareil, ou l'application : la date avance toujours. */
const put = (path: string, text: string): void => {
  files.set(path, text);
  clock += 1;
  mtimes.set(path, clock);
};

/** Opération retenue : `reached` se résout quand l'application y arrive, `open` la laisse finir. */
interface Hold {
  reached: Promise<void>;
  open: () => void;
}
interface Gate {
  hit: () => void;
  opened: Promise<void>;
}
/** Portes posées, par opération (« list sessions », « write sessions/a.json ») ; chacune ne sert qu'une fois. */
const gates = new Map<string, Gate>();

const hold = (operation: string): Hold => {
  let open: () => void = () => undefined;
  let hit: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const reached = new Promise<void>((resolve) => { hit = resolve; });
  gates.set(operation, { hit, opened });
  return { reached, open };
};

const pass = async (operation: string): Promise<void> => {
  const gate = gates.get(operation);
  if (!gate) return;
  gates.delete(operation);
  gate.hit();
  await gate.opened;
};

const statOf = (path: string) => ({ size: files.get(path)!.length, mtimeMs: mtimes.get(path)! });

const entriesOf = (store: Map<string, string>, dir: string, stat: (path: string) => { size: number; mtimeMs: number }): FolderEntry[] =>
  [...store.keys()]
    .filter((path) => (dir === '' ? !path.includes('/') : path.startsWith(`${dir}/`)))
    .map((path) => ({ name: dir === '' ? path : path.slice(dir.length + 1), kind: 'file' as const, ...stat(path) }));

const fakeFolder: MemoryFolder = {
  kind: 'picked',
  label: 'Tracker',
  list: async (dir) => {
    // Le listage est pris tout de suite, et rendu plus tard : il peut alors être dépassé.
    const entries = entriesOf(files, dir, statOf);
    await pass(`list ${dir}`);
    return entries;
  },
  readText: async (path) => {
    const text = files.get(path) ?? null;
    await pass(`read ${path}`);
    return text;
  },
  writeText: async (path, text) => {
    await pass(`write ${path}`);
    if (refused.has(path)) throw new Error('écriture refusée');
    const failure = failingWrites.get(path);
    if (failure === 'coupée') put(path, text.slice(0, 20));
    if (failure) throw new Error(`écriture ${failure}`);
    written.push(path);
    put(path, text);
  },
  readBytes: async () => null,
  stat: async (path) => (files.has(path) ? statOf(path) : null),
  writeBytes: async (path) => put(path, 'imu'),
  remove: async (path) => {
    await pass(`remove ${path}`);
    if (refused.has(path)) throw new Error('effacement refusé');
    files.delete(path);
  },
};

const fakePending: MemoryFolder = {
  ...fakeFolder,
  list: async () => entriesOf(pendingFiles, '', () => ({ size: 1, mtimeMs: 1 })),
  readText: async (path) => pendingFiles.get(path) ?? null,
  writeText: async (path, text) => void pendingFiles.set(path, text),
  writeBytes: async () => undefined,
  remove: async (path) => void pendingFiles.delete(path),
};

const otherFolder: MemoryFolder = {
  ...fakeFolder,
  label: 'Autre dossier',
  list: async (dir) => entriesOf(otherFiles, dir, (path) => ({ size: otherFiles.get(path)!.length, mtimeMs: 1 })),
  readText: async (path) => otherFiles.get(path) ?? null,
  stat: async (path) => (otherFiles.has(path) ? { size: otherFiles.get(path)!.length, mtimeMs: 1 } : null),
  writeText: async (path, text) => void otherFiles.set(path, text),
  writeBytes: async (path) => void otherFiles.set(path, 'imu'),
  remove: async (path) => void otherFiles.delete(path),
};

/** Stockage de l'appareil, gardé d'une ouverture à l'autre : le cache des fiches y survit. */
const stored = new Map<string, string>();

const openFresh = async () => {
  vi.resetModules();
  // Pas de `DOMParser` dans l'environnement node : les points des GPX de ce test, lus par expression régulière.
  vi.doMock('../core/gpxParser', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../core/gpxParser')>()),
    parseGpx: (text: string) => ({
      rawPoints: [...text.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)"><time>([^<]+)<\/time>/g)]
        .map((m) => ({ lat: Number(m[1]), lon: Number(m[2]), time: m[3] })),
      trackType: 'running',
      hasDeviceSpeed: false,
    }),
  }));
  vi.doMock('../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: fakeFolder }),
    chooseMemoryFolder: async () => ({ folder: otherFolder, placed: 'asIs' }),
    pendingFolder: () => fakePending,
  }));
  const library = await import('./useSessionLibrary');
  const memory = await import('./sessionLibrary/memory');
  const { addGpx } = await import('./sessionLibrary/addSession');
  const { rereadLibrary } = await import('./sessionLibrary/lifecycle');
  const shown = (): string[] => library.readLibraryState().sessions.map((s) => s.file).sort();
  return { library, memory, addGpx, rereadLibrary, shown };
};

/** Mémoire ouverte sur ces GPX, fiches faites, plus rien en route. */
const openOn = async (gpxs: Record<string, string>) => {
  for (const [name, text] of Object.entries(gpxs)) put(`sessions/${name}`, text);
  const opened = await openFresh();
  await opened.library.openLibrary();
  await settle(opened.library);
  for (let i = 0; i < 5; i++) await tick();
  written.length = 0;
  return opened;
};

const diskRecord = (gpx: string) => parseRecordWithRaw(files.get(`sessions/${gpx.replace(/\.gpx$/, '.json')}`) ?? '')?.parts;

/** Récrit la fiche d'une session sous un autre nom, comme la synchronisation d'un autre appareil. */
const renameElsewhere = (gpx: string, name: string): void => {
  const path = `sessions/${gpx.replace(/\.gpx$/, '.json')}`;
  put(path, JSON.stringify({ ...JSON.parse(files.get(path)!), name }));
};

const MARKS = [{ timeMs: Date.parse('2026-10-27T10:30:10Z'), lat: 43.6003, lon: 3.8, label: 'Bouée' }];
const RECORDING = { sport: 'running' as const, activityId: 'a-marche', marks: MARKS };

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  for (const map of [files, mtimes, pendingFiles, otherFiles, stored]) map.clear();
  written.length = 0;
  refused.clear();
  failingWrites.clear();
  gates.clear();
  stopTestTimers = trackTestTimers();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
});
afterEach(() => {
  stopTestTimers();
  vi.unstubAllGlobals();
  vi.doUnmock('../core/gpxParser');
  vi.doUnmock('../platform/memoryFolder');
});

describe('fiche changée par un autre appareil pendant le balayage de fond (M-1)', () => {
  it('est relue ensuite, et une saisie sans rapport ne remet pas l’ancienne', async () => {
    await openOn({ 'a.gpx': gpxAtTime('10:00') });
    put('sessions/b.gpx', gpxAtTime('10:30'));
    const { library } = await openFresh();
    const creating = hold('read sessions/b.gpx');
    await library.openLibrary();
    await creating.reached;
    renameElsewhere('a.gpx', 'nouveau');
    creating.open();
    await settle(library);

    await library.refreshLibrary();
    expect(library.librarySession('a.gpx')?.record.name).toBe('nouveau');
    library.updateSessionRecord('a.gpx', { mapBase: 'satellite' });
    await library.flushBeforeExit();
    expect(diskRecord('a.gpx')).toMatchObject({ name: 'nouveau', mapBase: 'satellite' });
  });

  it('est relue aussi après une relance, le cache ne la tenant plus pour connue', async () => {
    const first = await openOn({ 'a.gpx': gpxAtTime('10:00'), 'b.gpx': gpxAtTime('10:30') });
    // Fiche récrite ailleurs, puis cache refait en entier par un balayage dont la lecture l'a précédée.
    const listing = hold('list ');
    const refreshing = first.library.refreshLibrary();
    await listing.reached;
    renameElsewhere('a.gpx', 'nouveau');
    listing.open();
    await refreshing;
    const { library } = await openFresh();
    await library.openLibrary();
    await settle(library);
    expect(library.librarySession('a.gpx')?.record.name).toBe('nouveau');
  });
});

describe('relecture qui croise un enregistrement qu’on range (M-2)', () => {
  it('(a) la session rangée après le listage reste dans la liste, et son nom est connu', async () => {
    const { library, memory, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    const added = await addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING);
    listing.open();
    await refreshing;
    expect(added.status).toBe('added');
    const both = ['a.gpx', added.file!].sort();
    expect(shown()).toEqual(both);
    expect(memory.lib.knownNames.has(added.file!)).toBe(true);
    // Reconnue comme la même session, au lieu d'être rangée une seconde fois par-dessus.
    expect((await addGpx(gpxAtTime('10:30'), 'import', {})).status).toBe('duplicate');
    // Une relecture de plus, sans rien en route : la même liste.
    await library.refreshLibrary();
    expect(shown()).toEqual(both);
  });

  it('(d) le listage pris entre le GPX et sa fiche n’en crée pas une neuve par-dessus', async () => {
    const { library, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { sessionFileName } = await import('../recording/session');
    const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
    const record = `sessions/${gpx.replace(/\.gpx$/, '.json')}`;
    const recordWrite = hold(`write ${record}`);
    const adding = addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING);
    await recordWrite.reached;
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    // Le listage a le GPX, pas encore la fiche, que l'enregistrement écrit maintenant.
    recordWrite.open();
    expect((await adding).file).toBe(gpx);
    listing.open();
    await refreshing;
    await settle(library);
    expect(written.filter((path) => path === record)).toHaveLength(1);
    expect(diskRecord(gpx)).toMatchObject({ source: 'enregistrement', activityId: 'a-marche', marks: MARKS });
    expect(library.librarySession(gpx)?.record).toMatchObject({ activityId: 'a-marche', marks: MARKS });
    expect(shown()).toEqual([gpx, 'a.gpx'].sort());
  });

  it('(d) de même quand la relecture finit avant la fiche', async () => {
    const { library, memory, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { sessionFileName } = await import('../recording/session');
    const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
    const record = `sessions/${gpx.replace(/\.gpx$/, '.json')}`;
    const recordWrite = hold(`write ${record}`);
    const adding = addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING);
    await recordWrite.reached;
    await library.refreshLibrary();
    expect(shown()).toEqual(['a.gpx']);
    expect(library.readLibraryState().unreadable).toEqual([]);
    expect(memory.lib.knownNames.has(gpx)).toBe(true);
    recordWrite.open();
    await adding;
    expect(written.filter((path) => path === record)).toHaveLength(1);
    expect(diskRecord(gpx)).toMatchObject({ activityId: 'a-marche', marks: MARKS });
    expect(shown()).toEqual([gpx, 'a.gpx'].sort());
  });

  it('(e) une fiche qui ne s’écrit pas rend son nom : rien dans la liste, et le nouvel essai prend le même', async () => {
    const { library, memory, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { sessionFileName } = await import('../recording/session');
    const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
    const record = `sessions/${gpx.replace(/\.gpx$/, '.json')}`;
    refused.add(record);
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    await expect(addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING)).rejects.toThrow('écriture refusée');
    listing.open();
    await refreshing;
    expect(shown()).toEqual(['a.gpx']);
    expect(memory.lib.knownNames.has(gpx)).toBe(false);
    expect(memory.isArriving(gpx)).toBe(false);
    refused.clear();
    expect(await addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING)).toEqual({ status: 'added', file: gpx });
  });

  it('(f) les sessions en attente se rangent pendant une relecture, qui finit, une fois chacune', async () => {
    const { library, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    pendingFiles.set('attente.gpx', gpxAtTime('10:30'));
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    const { flushPending } = await import('./sessionLibrary/pending');
    await flushPending();
    listing.open();
    await refreshing;
    expect(shown()).toHaveLength(2);
    expect([...pendingFiles.keys()]).toEqual([]);
    expect([...files.keys()].filter((path) => path.endsWith('.gpx'))).toHaveLength(2);
  });

  it('une session en attente que deux passages rangent ensemble n’entre qu’une fois, sous son nom', async () => {
    const { shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { flushPending } = await import('./sessionLibrary/pending');
    const { sessionFileName } = await import('../recording/session');
    const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
    pendingFiles.set('attente.gpx', gpxAtTime('10:30'));
    // Dossier rouvert pendant une relecture : le second passage arrive avant que le premier ait écrit.
    const writing = hold(`write sessions/${gpx}`);
    const first = flushPending();
    await writing.reached;
    const second = flushPending();
    for (let i = 0; i < 5; i++) await tick();
    writing.open();
    await Promise.all([first, second]);
    expect(shown()).toEqual([gpx, 'a.gpx'].sort());
    expect([...files.keys()].filter((path) => path.endsWith('.gpx')).sort()).toEqual([`sessions/${gpx}`, 'sessions/a.gpx'].sort());
    expect([...pendingFiles.keys()]).toEqual([]);
  });

  it('de même pour le reste d’une écriture interrompue (`.gpx.tmp`)', async () => {
    const { library, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { flushPending } = await import('./sessionLibrary/pending');
    const { sessionFileName } = await import('../recording/session');
    pendingFiles.set('attente.gpx.tmp', gpxAtTime('10:30'));
    const writing = hold(`write sessions/${sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running')}`);
    const first = flushPending();
    await writing.reached;
    const second = flushPending();
    for (let i = 0; i < 5; i++) await tick();
    writing.open();
    await Promise.all([first, second]);
    expect(shown()).toHaveLength(2);
    expect([...files.keys()].filter((path) => path.endsWith('.gpx'))).toHaveLength(2);
    expect([...pendingFiles.keys()]).toEqual([]);
    expect(library.readLibraryState().error).toBeNull();
  });

  it('dossier quitté pendant le rangement : la session reste en attente du suivant', async () => {
    const { memory } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { flushPending } = await import('./sessionLibrary/pending');
    for (const name of ['attente.gpx', 'reste.gpx.tmp']) pendingFiles.set(name, gpxAtTime(name === 'attente.gpx' ? '10:30' : '10:45'));
    const ranging = flushPending();
    memory.lib.folder = null;
    await ranging;
    expect([...pendingFiles.keys()].sort()).toEqual(['attente.gpx', 'reste.gpx.tmp']);
    expect([...files.keys()].filter((path) => path.endsWith('.gpx'))).toEqual(['sessions/a.gpx']);
  });
});

describe('dossier changé pendant l’écriture lente d’un enregistrement', () => {
  for (const withRecord of [true, false]) {
    it(`la session de même nom du nouveau dossier est dans la liste, ${withRecord ? 'avec sa fiche' : 'sa fiche encore à faire'}`, async () => {
      const { library, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
      const { sessionFileName } = await import('../recording/session');
      const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
      const record = `sessions/${gpx.replace(/\.gpx$/, '.json')}`;
      const recordWrite = hold(`write ${record}`);
      const adding = addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING);
      await recordWrite.reached;
      otherFiles.set(`sessions/${gpx}`, gpxAtTime('10:30'));
      if (withRecord) otherFiles.set(record, serializeRecord(sessionRecord({ gpx, name: 'de l’autre dossier' }, { startMs: Date.parse('2026-10-27T10:30:00Z') })));
      await library.chooseFolder();
      await settle(library);
      expect(library.readLibraryState().folderLabel).toBe('Autre dossier');
      expect(shown()).toEqual([gpx]);
      recordWrite.open();
      await adding;
      expect(shown()).toEqual([gpx]);
      if (withRecord) expect(library.librarySession(gpx)?.record.name).toBe('de l’autre dossier');
      // L'enregistrement est entier dans le dossier où il a commencé.
      expect(diskRecord(gpx)).toMatchObject({ activityId: 'a-marche', marks: MARKS });
    });
  }
});

describe('ajout qui échoue en route : seul ce qu’il a créé est retiré', () => {
  /** GPX, fiche et leur nom, tels que l'ajout de `gpxAtTime('10:30')` les écrirait. */
  const target = async () => {
    const { sessionFileName } = await import('../recording/session');
    const gpx = sessionFileName(Date.parse('2026-10-27T10:30:00Z'), 'running');
    return { gpx, gpxPath: `sessions/${gpx}`, recordPath: `sessions/${gpx.replace(/\.gpx$/, '.json')}` };
  };

  it('une session de même nom arrivée sans avoir été listée reste entière sur le disque, et revient à la relecture', async () => {
    const { library, addGpx } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { gpx, gpxPath, recordPath } = await target();
    const text = serializeRecord(sessionRecord({ gpx, name: 'venue d’ailleurs' }, { startMs: Date.parse('2026-10-27T10:30:00Z') }));
    put(gpxPath, gpxAtTime('10:30'));
    put(recordPath, text);
    // L'ajout prend un nom libre à côté (lot 391) : c'est sa propre fiche qui est refusée.
    const beside = recordPath.replace(/\.json$/, '-2.json');
    failingWrites.set(beside, 'refusée');
    await expect(addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING)).rejects.toThrow('écriture refusée');
    failingWrites.clear();
    expect(files.has(beside) || files.has(beside.replace(/\.json$/, '.gpx'))).toBe(false);
    expect(files.get(recordPath)).toBe(text);
    expect(files.get(gpxPath)).toBe(gpxAtTime('10:30'));
    await library.refreshLibrary();
    expect(library.librarySession(gpx)?.record.name).toBe('venue d’ailleurs');
  });

  it('un fichier arrivé sous son nom pendant l’écriture n’est pas retiré avec ce qu’elle a créé', async () => {
    const { addGpx } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { gpxPath, recordPath } = await target();
    const writing = hold(`write ${gpxPath}`);
    const adding = addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING);
    await writing.reached;
    put(recordPath, 'fiche arrivée');
    failingWrites.set(recordPath, 'refusée');
    writing.open();
    await expect(adding).rejects.toThrow('écriture refusée');
    failingWrites.clear();
    expect([files.get(recordPath), files.has(gpxPath)]).toEqual(['fiche arrivée', false]);
  });

  it('une écriture coupée ne laisse rien, et rend ses noms', async () => {
    const { memory, addGpx, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const { gpx, gpxPath, recordPath } = await target();
    for (const path of [gpxPath, recordPath]) {
      failingWrites.set(path, 'coupée');
      await expect(addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING)).rejects.toThrow('écriture coupée');
      failingWrites.clear();
      expect(files.has(gpxPath) || files.has(recordPath)).toBe(false);
      expect(memory.lib.knownNames.has(gpx)).toBe(false);
    }
    expect(shown()).toEqual(['a.gpx']);
    expect(await addGpx(gpxAtTime('10:30'), 'enregistrement', RECORDING)).toEqual({ status: 'added', file: gpx });
  });
});

describe('relecture qui croise un changement de fiche fait par l’application (M-2)', () => {
  it('garde ce qu’un enregistrement repris apporte à une session déjà là, à l’écran et sur le disque', async () => {
    const { library, addGpx } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    // Fiche changée ailleurs : la relecture la relit en entier, au lieu de la reprendre allégée du cache.
    renameElsewhere('a.gpx', 'Ailleurs');
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    const completed = await addGpx(gpxAtTime('10:00'), 'enregistrement', RECORDING);
    expect(completed).toMatchObject({ status: 'duplicate', recordCompleted: true });
    listing.open();
    await refreshing;
    expect(library.librarySession('a.gpx')?.record).toMatchObject({ activityId: 'a-marche', marks: MARKS });
    await library.flushBeforeExit();
    const both = { name: 'Ailleurs', activityId: 'a-marche', marks: MARKS };
    expect(diskRecord('a.gpx')).toMatchObject(both);
    expect(library.librarySession('a.gpx')?.record).toMatchObject(both);
  });

  it('de même s’il est déjà écrit quand la relecture, qui a lu la fiche avant, finit', async () => {
    const { library, addGpx } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    // Déjà récrite une fois : le cache ne la tient plus, la relecture la lit en entier.
    library.updateSessionRecord('a.gpx', { name: 'Au large' });
    await library.flushBeforeExit();
    const reading = hold('read sessions/a.json');
    const refreshing = library.refreshLibrary();
    await reading.reached;
    await addGpx(gpxAtTime('10:00'), 'enregistrement', RECORDING);
    // Son résumé se refait pour sa nouvelle activité, puis tout s'écrit : plus aucune écriture en attente.
    for (let i = 0; i < 10; i++) await tick();
    await library.flushBeforeExit();
    const { isWritePending } = await import('./sessionLibrary/recordWrites');
    expect(isWritePending('a.gpx')).toBe(false);
    reading.open();
    await refreshing;
    const both = { name: 'Au large',activityId: 'a-marche', marks: MARKS };
    expect(diskRecord('a.gpx')).toMatchObject(both);
    expect(library.librarySession('a.gpx')?.record).toMatchObject(both);
  });

  it('garde une saisie dont l’écriture, partie avant la relecture, finit après elle', async () => {
    const { library } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    // Déjà récrite une fois : le cache ne la tient plus, la relecture la lit en entier.
    library.updateSessionRecord('a.gpx', { name: 'Au large' });
    await library.flushBeforeExit();
    library.updateSessionRecord('a.gpx', { mapBase: 'satellite' });
    const recordWrite = hold('write sessions/a.json');
    const flushing = library.flushBeforeExit();
    await recordWrite.reached;
    await library.refreshLibrary();
    recordWrite.open();
    await flushing;
    expect(library.librarySession('a.gpx')?.record).toMatchObject({ name: 'Au large', mapBase: 'satellite' });
    library.updateSessionRecord('a.gpx', { name: 'Au port' });
    await library.flushBeforeExit();
    expect(diskRecord('a.gpx')).toMatchObject({ name: 'Au port', mapBase: 'satellite' });
  });

  it('ne rend pas modifiable une fiche d’une version plus récente, lue par une écriture pendant la relecture', async () => {
    const { library } = await openOn({ 'a.gpx': gpxAtTime('10:00'), 'b.gpx': gpxAtTime('10:30') });
    library.updateSessionRecord('a.gpx', { name: 'Au large' });
    put('sessions/a.json', JSON.stringify({ ...JSON.parse(files.get('sessions/a.json')!), version: 999 }));
    renameElsewhere('b.gpx', 'Ailleurs');
    const readingA = hold('read sessions/a.json');
    const flushing = library.flushBeforeExit();
    await readingA.reached;
    const readingB = hold('read sessions/b.json');
    const refreshing = library.refreshLibrary();
    await readingB.reached;
    readingA.open();
    await flushing;
    readingB.open();
    await refreshing;
    expect(library.librarySession('a.gpx')?.readOnly).toBe(true);
    library.updateSessionRecord('a.gpx', { mapBase: 'satellite' });
    await library.flushBeforeExit();
    expect(JSON.parse(files.get('sessions/a.json')!).version).toBe(999);
  });
});

describe('relecture qui croise une suppression (M-2)', () => {
  it('(b) la session supprimée après le listage ne revient pas', async () => {
    const { library, memory, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00'), 'b.gpx': gpxAtTime('10:30') });
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    await library.removeSession('b.gpx');
    listing.open();
    await refreshing;
    await settle(library);
    expect(shown()).toEqual(['a.gpx']);
    expect(library.readLibraryState().unreadable).toEqual([]);
    expect([...memory.lib.knownNames].filter((name) => name.startsWith('b.'))).toEqual([]);
    expect([...files.keys()].filter((path) => path.startsWith('sessions/b.'))).toEqual([]);
  });

  it('(c) ni celle dont la suppression dure encore à la fin de la relecture', async () => {
    const { library, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00'), 'b.gpx': gpxAtTime('10:30') });
    const erasing = hold('remove sessions/b.gpx');
    const removal = library.removeSession('b.gpx');
    await erasing.reached;
    await library.refreshLibrary();
    expect(shown()).toEqual(['a.gpx']);
    erasing.open();
    await removal;
    expect(shown()).toEqual(['a.gpx']);
    expect(files.has('sessions/b.gpx')).toBe(false);
  });

  it('un GPX qui n’a pas pu être effacé revient à la relecture suivante, avec sa fiche', async () => {
    const { library, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00'), 'b.gpx': gpxAtTime('10:30') });
    refused.add('sessions/b.gpx');
    await library.removeSession('b.gpx');
    expect(library.readLibraryState().error).toContain('Suppression incomplète');
    expect(shown()).toEqual(['a.gpx']);
    await library.refreshLibrary();
    expect(shown()).toEqual(['a.gpx', 'b.gpx']);
    expect(written).not.toContain('sessions/b.json');
  });
});

describe('ouverture sans cache, liste affichée au fil de la lecture', () => {
  it('garde une saisie faite entre deux lots, à l’écran et sur le disque', async () => {
    const name = (i: number): string => `s${String(i).padStart(2, '0')}.gpx`;
    const at = (i: number): string => `${String(10 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`;
    // Plus de deux publications (tous les 25) : la seconde ne doit pas remettre la session telle que lue d'abord.
    await openOn(Object.fromEntries(Array.from({ length: 64 }, (_, i) => [name(i), gpxAtTime(at(i))])));
    stored.clear();
    const { library, shown } = await openFresh();
    const reading = hold('read sessions/s40.json');
    const opening = library.openLibrary();
    await reading.reached;
    expect(shown().length).toBeGreaterThanOrEqual(25);
    library.updateSessionRecord('s00.gpx', { name: 'Au large' });
    reading.open();
    await opening;
    expect(shown()).toHaveLength(64);
    expect(library.librarySession('s00.gpx')?.record.name).toBe('Au large');
    await library.flushBeforeExit();
    expect(diskRecord('s00.gpx')?.name).toBe('Au large');
  });
});

describe('relecture demandée après une écriture dans le dossier (`rereadLibrary`)', () => {
  it('attend celle en cours, déjà dépassée, puis relit', async () => {
    const { library, rereadLibrary, shown } = await openOn({ 'a.gpx': gpxAtTime('10:00') });
    const listing = hold('list sessions');
    const refreshing = library.refreshLibrary();
    await listing.reached;
    // Restaurée par la corbeille, ou reçue du téléphone : écrite sans passer par la liste.
    put('sessions/b.gpx', gpxAtTime('10:30'));
    const reread = rereadLibrary();
    listing.open();
    await refreshing;
    expect(shown()).toEqual(['a.gpx']);
    await reread;
    expect(shown()).toEqual(['a.gpx', 'b.gpx']);
  });
});
