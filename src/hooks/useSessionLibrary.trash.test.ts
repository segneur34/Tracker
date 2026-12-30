import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderEntry, MemoryFolder } from '../platform/memoryFolder';
import {
  TRASH_INDEX_PATH, TRASH_KEEP_MS, deletesToTrash, parseTrashIndex, serializeDeposit, serializeTrashIndex, sessionDiscardText, trashDeleteButton,
  type TrashEntry,
} from '../library/trash';
import { gpxAt, settle, tickTurns, trackTestTimers } from '../test/library.fixture';
import { ROUTE_FORMAT, ROUTE_VERSION, serializeRouteRecord } from '../planning/routeRecord';

/**
 * Corbeille du programme Windows, de la bibliothèque au dossier (élément 217, sous-lot 3a) : une session supprimée y
 * passe au lieu d'être effacée, avec sa fiche et ses capteurs, revient par « Restaurer » ou par un import, et la
 * corbeille est purgée à l'ouverture. Sur un autre dossier que celui du disque (téléphone, navigateur, dossier choisi
 * dans le navigateur), la suppression reste un effacement, aux mêmes textes.
 */

const files = new Map<string, string>();
const dirs = new Set<string>();
const log: string[] = [];
/** Chemins dont la lecture échoue. */
const broken = new Set<string>();
/** Chemins dont l'écriture échoue. */
const writeRefused = new Set<string>();
/** Sorte du dossier ouvert. */
const shell = vi.hoisted(() => ({ kind: 'disk' as MemoryFolder['kind'] }));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const addParents = (path: string) => {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
};
const put = (path: string, text: string) => {
  log.push(`write ${path}`);
  addParents(path);
  files.set(path, text);
};

const folder = (): MemoryFolder => ({
  kind: shell.kind,
  label: 'Tracker',
  list: async (dir) => {
    const entries: FolderEntry[] = [];
    const name = (p: string) => p.slice(dir === '' ? 0 : dir.length + 1);
    for (const [p, text] of files) if (parentOf(p) === dir) entries.push({ name: name(p), kind: 'file', size: text.length, mtimeMs: 1 });
    for (const d of dirs) if (parentOf(d) === dir) entries.push({ name: name(d), kind: 'directory', size: 0, mtimeMs: 1 });
    return entries;
  },
  readText: async (path) => {
    if (broken.has(path)) throw new Error('illisible');
    return files.get(path) ?? null;
  },
  writeText: async (path, text) => {
    if (writeRefused.has(path)) throw new Error('écriture refusée');
    put(path, text);
  },
  readBytes: async (path) => {
    if (broken.has(path)) throw new Error('illisible');
    return files.has(path) ? encoder.encode(files.get(path)) : null;
  },
  writeBytes: async (path, bytes) => put(path, decoder.decode(bytes)),
  stat: async (path) => (files.has(path) ? { size: files.get(path)!.length, mtimeMs: 1 } : null),
  remove: async (path) => {
    log.push(`remove ${path}`);
    files.delete(path);
  },
  ...(shell.kind === 'disk' || shell.kind === 'device' ? {
    removeDir: async (path: string) => {
      if ([...files.keys()].some((p) => p.startsWith(`${path}/`))) throw new Error('pas vide');
      dirs.delete(path);
    },
  } : {}),
});

const mockPlatform = (): void => {
  // Pas de `DOMParser` dans l'environnement node : les points des GPX de ce test, lus par expression régulière.
  vi.doMock('../core/gpxParser', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../core/gpxParser')>()),
    parseGpx: (text: string) => {
      if (!text.includes('<gpx')) throw new Error('GPX illisible');
      return {
        rawPoints: [...text.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)"><time>([^<]+)<\/time>/g)]
          .map((m) => ({ lat: Number(m[1]), lon: Number(m[2]), time: m[3] })),
        trackType: 'running',
        hasDeviceSpeed: false,
      };
    },
  }));
  vi.doMock('../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: folder() }),
    pendingFolder: () => null,
  }));
};

type Library = typeof import('./useSessionLibrary');

const openFresh = async (): Promise<Library> => {
  vi.resetModules();
  mockPlatform();
  const library = await import('./useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  return library;
};

/** Laisse finir ce qui part sans être attendu (purge, relecture de la corbeille). */
const drain = async (library: Library): Promise<void> => {
  await tickTurns(50);
  await settle(library);
};

const FIRST = '2026-10-27_10-00-00_course.gpx';
const SECOND = '2026-10-27_10-30-00_course.gpx';
const GPX = `sessions/${FIRST}`;
const IMU = 'sessions/2026-10-27_10-00-00_course.imu';
const trashFiles = () => [...files.keys()].filter((p) => p.startsWith('corbeille/') && p !== TRASH_INDEX_PATH).sort();
const index = () => parseTrashIndex(files.get(TRASH_INDEX_PATH) ?? null);

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  stopTestTimers = trackTestTimers();
  files.clear();
  dirs.clear();
  log.length = 0;
  broken.clear();
  writeRefused.clear();
  shell.kind = 'disk';
  files.set(GPX, gpxAt(0));
  files.set(IMU, 'capteurs');
  files.set(`sessions/${SECOND}`, gpxAt(30));
  addParents(GPX);
});

afterEach(() => {
  stopTestTimers();
});

describe('corbeille du programme Windows', () => {
  it('une session supprimée passe à la corbeille avec sa fiche et ses capteurs, GPX retiré en premier, et ne compte plus', async () => {
    const library = await openFresh();
    const first = library.readLibraryState().sessions.find((s) => s.file === FIRST)!;
    log.length = 0;
    await library.removeSession(first.file);
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([SECOND]);
    expect(files.has(GPX)).toBe(false);
    expect(files.has(IMU)).toBe(false);
    const writeIndex = log.indexOf(`write ${TRASH_INDEX_PATH}`);
    expect(writeIndex).toBeGreaterThan(-1);
    expect(log.filter((l) => l.startsWith('remove'))[0]).toBe(`remove ${GPX}`);
    expect(log.indexOf(`remove ${GPX}`)).toBeGreaterThan(writeIndex);
    const [entry] = index().entries;
    expect(entry).toMatchObject({ kind: 'session', startMs: first.record.summary.startMs, origin: 'ordinateur', reason: 'supprimee', main: FIRST });
    expect(trashFiles()).toEqual([
      `corbeille/${entry.dir}/2026-10-27_10-00-00_course.gpx`, `corbeille/${entry.dir}/2026-10-27_10-00-00_course.imu`,
      `corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`,
    ]);
    expect(files.get(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.imu`)).toBe('capteurs');
    expect(library.trashStore.get().entries).toEqual([entry]);
  });

  it('une saisie pas encore écrite part avec la session', async () => {
    const library = await openFresh();
    library.updateSessionRecord(FIRST, { name: 'Sortie du matin' });
    await library.removeSession(FIRST);
    await drain(library);
    const [entry] = index().entries;
    expect(entry.name).toBe('Sortie du matin');
    expect(JSON.parse(files.get(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`)!).name).toBe('Sortie du matin');
  });

  it('« Restaurer » la ramène avec sa fiche et ses capteurs ; « Supprimer définitivement » et « Vider » effacent', async () => {
    const library = await openFresh();
    library.updateSessionRecord(FIRST, { name: 'Sortie du matin' });
    await library.removeSession(FIRST);
    await drain(library);
    const [entry] = library.trashStore.get().entries;
    expect(await library.restoreFromTrash(entry)).toBe('« Sortie du matin » est revenue dans la mémoire.');
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file).sort()).toEqual([FIRST, SECOND]);
    expect(files.get(GPX)).toBe(gpxAt(0));
    expect(files.get(IMU)).toBe('capteurs');
    expect(library.readLibraryState().sessions.find((s) => s.file === FIRST)?.record.name).toBe('Sortie du matin');
    expect(index().entries).toEqual([]);
    expect(trashFiles()).toEqual([]);
    expect(library.trashStore.get().entries).toEqual([]);

    await library.removeSession(FIRST);
    await library.removeSession(SECOND);
    await drain(library);
    expect(library.trashStore.get().entries).toHaveLength(2);
    await library.deleteFromTrash(library.trashStore.get().entries[0]);
    expect(library.trashStore.get().entries).toHaveLength(1);
    await library.emptyWholeTrash();
    expect(library.trashStore.get().entries).toEqual([]);
    expect(trashFiles()).toEqual([]);
    expect(library.readLibraryState().sessions).toEqual([]);
  });

  it('une session revenue par un import quitte la corbeille', async () => {
    const library = await openFresh();
    await library.removeSession(FIRST);
    await drain(library);
    expect(library.trashStore.get().entries).toHaveLength(1);
    const text = gpxAt(0);
    await library.importEntries([{ name: 'reprise.gpx', key: 'reprise', readText: async () => text, readBytes: async () => encoder.encode(text) }]);
    await drain(library);
    expect(library.readLibraryState().sessions).toHaveLength(2);
    expect(library.trashStore.get().entries).toEqual([]);
    expect(index().entries).toEqual([]);
  });

  it('un itinéraire supprimé passe à la corbeille, fiche puis GPX', async () => {
    const library = await openFresh();
    files.set('itineraires/Lac.json', '{"fiche":1}');
    files.set('itineraires/Lac.gpx', '<gpx/>');
    const f = (await library.currentMemoryFolder())!;
    await library.stashRoute(f, { base: 'Lac', name: 'Tour du lac', createdAt: '2026-11-01T10:00:00.000Z' }, ['itineraires/Lac.json', 'itineraires/Lac.gpx'], 'itineraires/Lac.json');
    const [entry] = index().entries;
    expect(entry).toMatchObject({ kind: 'itineraire', routeBase: 'Lac', name: 'Tour du lac', main: 'Lac.json' });
    expect(trashFiles()).toEqual([`corbeille/${entry.dir}/Lac.gpx`, `corbeille/${entry.dir}/Lac.json`]);
    for (const p of ['itineraires/Lac.json', 'itineraires/Lac.gpx']) files.delete(p);
    expect(await library.restoreFromTrash(entry)).toBe('« Tour du lac » est revenu dans les itinéraires.');
    expect(files.get('itineraires/Lac.json')).toBe('{"fiche":1}');
    expect(files.get('itineraires/Lac.gpx')).toBe('<gpx/>');
    expect(index().entries).toEqual([]);
  });

  it("purge à l'ouverture : plus de 30 jours effacé, le reste et un dossier posé à la main gardés", async () => {
    const now = Date.now();
    const entry = (dir: string, deletedAtMs: number): TrashEntry => ({
      dir, kind: 'session', startMs: 1, routeBase: null, createdAt: null, name: 'Course', deletedAtMs, origin: 'ordinateur', reason: 'supprimee',
      main: 'x.gpx', files: [{ name: 'x.gpx', size: 3 }],
    });
    files.set(TRASH_INDEX_PATH, serializeTrashIndex([entry('1763000000000-vieille', now - TRASH_KEEP_MS - 60_000), entry('1763000000001-recente', now - 60_000)]));
    for (const p of ['corbeille/1763000000000-vieille/x.gpx', 'corbeille/1763000000001-recente/x.gpx', 'corbeille/photos/a.jpg']) {
      files.set(p, 'x');
      addParents(p);
    }
    const library = await openFresh();
    await drain(library);
    expect(index().entries.map((e) => e.dir)).toEqual(['1763000000001-recente']);
    expect(trashFiles()).toEqual(['corbeille/1763000000001-recente/x.gpx', 'corbeille/photos/a.jpg']);
    expect(dirs.has('corbeille/1763000000000-vieille')).toBe(false);
    expect(library.trashStore.get().entries.map((e) => e.dir)).toEqual(['1763000000001-recente']);
    // Les sessions de la corbeille ne sont jamais lues comme des sessions.
    expect(library.readLibraryState().sessions.map((s) => s.file).sort()).toEqual([FIRST, SECOND]);
  });

  it('corbeille illisible : la suppression est refusée, rien ne part, et c’est dit', async () => {
    files.set(TRASH_INDEX_PATH, '{abîmé');
    const library = await openFresh();
    await drain(library);
    expect(library.trashStore.get().error).toContain('ne se lit pas');
    await library.removeSession(FIRST);
    await drain(library);
    expect(files.get(GPX)).toBe(gpxAt(0));
    expect(library.readLibraryState().sessions).toHaveLength(2);
    expect(library.readLibraryState().error).toContain('Suppression impossible');
  });

  it.each(['browser', 'picked'] as const)('mémoire « %s » (navigateur) : la suppression efface comme avant, sans corbeille, aux mêmes textes', async (kind) => {
    shell.kind = kind;
    const library = await openFresh();
    const { folderKind, memoryReadOnly } = library.readLibraryState();
    expect(folderKind).toBe(kind);
    const toTrash = deletesToTrash(folderKind, memoryReadOnly);
    expect(toTrash).toBe(false);
    expect(trashDeleteButton(toTrash, 'Confirmer')).toBe('Confirmer');
    expect(trashDeleteButton(toTrash, 'Supprimer définitivement')).toBe('Supprimer définitivement');
    expect(sessionDiscardText(toTrash, 'phrase de toujours')).toBe('phrase de toujours');
    log.length = 0;
    await library.removeSession(FIRST);
    await drain(library);
    expect(log.filter((l) => l.startsWith('remove'))).toEqual([
      `remove ${GPX}`, 'remove sessions/2026-10-27_10-00-00_course.json', `remove ${IMU}`,
    ]);
    expect(log.some((l) => l.includes('corbeille'))).toBe(false);
    expect([...files.keys()].some((p) => p.startsWith('corbeille/'))).toBe(false);
    expect(library.trashStore.get().entries).toEqual([]);
    // Un itinéraire non plus n'y passe pas.
    const f = (await library.currentMemoryFolder())!;
    await library.stashRoute(f, { base: 'Lac', name: 'Lac', createdAt: 'x' }, ['itineraires/Lac.json'], 'itineraires/Lac.json');
    expect([...files.keys()].some((p) => p.startsWith('corbeille/'))).toBe(false);
  });

  it('téléphone : la suppression passe à sa corbeille, promise par la confirmation ; restaurée puis revenue d’elle-même, elle la quitte', async () => {
    shell.kind = 'device';
    const library = await openFresh();
    const { folderKind, memoryReadOnly } = library.readLibraryState();
    expect(trashDeleteButton(deletesToTrash(folderKind, memoryReadOnly), 'Confirmer')).toBe('Mettre à la corbeille (30 jours)');
    expect(sessionDiscardText(deletesToTrash(folderKind, memoryReadOnly), 'x')).toContain('corbeille de cet appareil');
    await library.removeSession(FIRST);
    await drain(library);
    const [entry] = index().entries;
    expect(entry).toMatchObject({ kind: 'session', main: FIRST, origin: 'ordinateur' });
    expect(files.has(GPX)).toBe(false);
    expect(library.trashStore.get().entries).toEqual([entry]);
    // Restaurée sur l'ordinateur puis recopiée ici par la synchronisation : à la relecture, le jumeau quitte la corbeille.
    for (const name of [FIRST, FIRST.replace('.gpx', '.json'), FIRST.replace('.gpx', '.imu')]) put(`sessions/${name}`, files.get(`corbeille/${entry.dir}/${name}`)!);
    await library.refreshLibrary();
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file).sort()).toEqual([FIRST, SECOND]);
    expect(index().entries).toEqual([]);
    expect(library.trashStore.get().entries).toEqual([]);
  });

  it('téléphone : un dépôt de l’ordinateur est adopté à la relecture, et montré dans sa corbeille', async () => {
    shell.kind = 'device';
    const library = await openFresh();
    const second = library.readLibraryState().sessions.find((s) => s.file === SECOND)!;
    const startMs = second.record.summary.startMs;
    const dir = `1795647914477-${startMs}`;
    const json = SECOND.replace('.gpx', '.json');
    // Comme le câble : la fiche du dépôt, puis le GPX et la fiche de la session déplacés.
    put(`corbeille/${dir}/depose.json`, serializeDeposit({
      origin: 'ordinateur', kind: 'session', startMs, routeBase: null, createdAt: null, name: 'Course du matin',
      files: [{ name: SECOND, size: files.get(`sessions/${SECOND}`)!.length }, { name: json, size: files.get(`sessions/${json}`)!.length }],
    }));
    for (const name of [SECOND, json]) {
      put(`corbeille/${dir}/${name}`, files.get(`sessions/${name}`)!);
      files.delete(`sessions/${name}`);
    }
    await library.refreshLibrary();
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([FIRST]);
    expect(index().entries).toMatchObject([{ dir, kind: 'session', startMs, main: SECOND, name: 'Course du matin', origin: 'ordinateur' }]);
    expect(files.has(`corbeille/${dir}/depose.json`)).toBe(false);
    expect(library.trashStore.get().entries.map((e) => e.dir)).toEqual([dir]);
  });

  it('dossier du disque : la confirmation promet la corbeille, que la suppression tient', async () => {
    const library = await openFresh();
    const { folderKind, memoryReadOnly } = library.readLibraryState();
    expect(trashDeleteButton(deletesToTrash(folderKind, memoryReadOnly), 'Confirmer')).toBe('Mettre à la corbeille (30 jours)');
  });
});

describe('session de la corbeille qui revient par un import (programme Windows)', () => {
  const gpxEntry = (text = gpxAt(0)) => ({ name: 'reprise.gpx', key: 'reprise', readText: async () => text, readBytes: async () => encoder.encode(text) });
  const recordEntry = (text: string) => ({ name: 'reprise.json', key: 'reprise', readText: async () => text, readBytes: async () => encoder.encode(text) });

  /** Session nommée et notée, supprimée vers la corbeille : la bibliothèque, et sa fiche telle qu'elle était. */
  const deletedWithNotes = async (): Promise<{ library: Library; record: string }> => {
    const library = await openFresh();
    library.updateSessionRecord(FIRST, { name: 'Sortie du matin', notes: { comment: 'Genou à surveiller' } as never });
    await library.removeSession(FIRST);
    await drain(library);
    const [entry] = index().entries;
    return { library, record: files.get(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`)! };
  };

  it('en simple GPX : elle reprend la fiche et les capteurs de la corbeille, puis seulement l’entrée part', async () => {
    const { library } = await deletedWithNotes();
    await library.importEntries([gpxEntry()]);
    await drain(library);
    const back = library.readLibraryState().sessions.find((s) => s.record.summary.startMs === Date.UTC(2026, 9, 27, 10, 0, 0))!;
    expect(back.record.name).toBe('Sortie du matin');
    expect(back.record.notes?.comment).toBe('Genou à surveiller');
    expect(JSON.parse(files.get(`sessions/${back.file}`.replace(/\.gpx$/, '.json'))!).notes.comment).toBe('Genou à surveiller');
    expect(files.get(`sessions/${back.file}`.replace(/\.gpx$/, '.imu'))).toBe('capteurs');
    expect(index().entries).toEqual([]);
    expect(trashFiles()).toEqual([]);
  });

  const OTHER = gpxAt(0).replaceAll('lon="3.8"', 'lon="3.8001"');
  const SHORTER = gpxAt(0).replace(/<trkpt[^>]*><time>[^<]*:20Z<\/time><\/trkpt>/, '');
  it.each([
    ['une autre trace du même départ', OTHER, false], ['la même, écourtée', SHORTER, false],
    ['une autre trace, avec sa propre fiche', OTHER, true], ['la même écourtée, avec sa propre fiche', SHORTER, true],
  ])('import qui ne tient pas la trace de la corbeille (lot 391), %s : fiche comme avant, mais l’entrée reste, entière', async (_what, text, withRecord) => {
    expect(text).not.toBe(gpxAt(0));
    const { library, record } = await deletedWithNotes();
    const before = [index().entries, trashFiles().map((path) => [path, files.get(path)])];
    const own = JSON.stringify({ ...JSON.parse(record), name: 'Nom du téléphone', notes: null });
    await library.importEntries([gpxEntry(text), ...(withRecord ? [recordEntry(own)] : [])]);
    await drain(library);
    for (let k = 0; k < 2; k++) await library.refreshLibrary();
    await drain(library);
    const back = library.readLibraryState().sessions.find((s) => s.file !== SECOND)!;
    expect(files.get(`sessions/${back.file}`)).toBe(text);
    expect([back.record.name, back.record.notes?.comment]).toEqual(withRecord ? ['Nom du téléphone', undefined] : ['Sortie du matin', 'Genou à surveiller']);
    expect(files.get(`sessions/${back.file}`.replace(/\.gpx$/, '.imu'))).toBe('capteurs');
    expect([index().entries, trashFiles().map((path) => [path, files.get(path)])]).toEqual(before);
  });

  it('par « Récupérer » (import sans bruit), même règle', async () => {
    const { library } = await deletedWithNotes();
    await library.importEntries([gpxEntry()], { quiet: true });
    await drain(library);
    const back = library.readLibraryState().sessions.find((s) => s.record.summary.startMs === Date.UTC(2026, 9, 27, 10, 0, 0))!;
    expect(back.record.notes?.comment).toBe('Genou à surveiller');
    expect(index().entries).toEqual([]);
  });

  it('avec sa propre fiche : elle prime, les capteurs viennent de la corbeille, et l’entrée part', async () => {
    const { library, record } = await deletedWithNotes();
    const own = JSON.stringify({ ...JSON.parse(record), name: 'Nom du téléphone', notes: null });
    await library.importEntries([gpxEntry(), recordEntry(own)]);
    await drain(library);
    const back = library.readLibraryState().sessions.find((s) => s.record.summary.startMs === Date.UTC(2026, 9, 27, 10, 0, 0))!;
    expect(back.record.name).toBe('Nom du téléphone');
    expect(files.get(`sessions/${back.file}`.replace(/\.gpx$/, '.imu'))).toBe('capteurs');
    expect(index().entries).toEqual([]);
  });

  it('fiche de la corbeille illisible : la session revient avec elle, gardée telle quelle', async () => {
    const { library } = await deletedWithNotes();
    const [entry] = index().entries;
    files.set(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`, '{abîmé');
    await library.importEntries([gpxEntry()]);
    await drain(library);
    const back = library.readLibraryState().sessions.find((x) => x.record.summary.startMs === Date.UTC(2026, 9, 27, 10, 0, 0));
    expect(files.get(`sessions/${back!.file}`.replace(/\.gpx$/, '.json'))).toBe('{abîmé');
    expect(index().entries).toEqual([]);
  });

  it('entrée qui ne se lit pas : la session entre, l’entrée reste dans la corbeille', async () => {
    const { library } = await deletedWithNotes();
    const [entry] = index().entries;
    broken.add(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`);
    await library.importEntries([gpxEntry()]);
    await drain(library);
    expect(library.readLibraryState().sessions).toHaveLength(2);
    expect(index().entries.map((e) => e.dir)).toEqual([entry.dir]);
    expect(files.get(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.json`)).toContain('Genou à surveiller');
  });

  /** Rangement de l'enregistreur (`lastCopy`), au même départ que l'entrée de la corbeille. */
  const recorded = async (library: Library, text: string) => {
    const { file } = await library.saveRecordedSession(text, 'running', 'a-marche', [], null, [], true);
    await drain(library);
    return library.librarySession(file!)!.record;
  };

  it('enregistrement repris, la montre du même départ à la corbeille (lot 389) : il garde sa propre fiche, et elle y reste entière', async () => {
    shell.kind = 'device';
    const { library } = await deletedWithNotes();
    const before = [index().entries, trashFiles().map((path) => [path, files.get(path)])];
    const phone = gpxAt(0).replaceAll('lon="3.8"', 'lon="3.8001"');
    expect(await recorded(library, phone)).toMatchObject({ source: 'enregistrement', activityId: 'a-marche', analysis: { foil: true }, name: null, notes: null });
    expect([index().entries, trashFiles().map((path) => [path, files.get(path)])]).toEqual(before);
  });

  it('enregistrement repris, la corbeille tient plus long que lui (lot 389) : elle garde la fin', async () => {
    const { library } = await deletedWithNotes();
    const shorter = gpxAt(0).replace(/<trkpt[^>]*><time>[^<]*:20Z<\/time><\/trkpt>/, '');
    expect(shorter).not.toBe(gpxAt(0));
    expect((await recorded(library, shorter)).source).toBe('enregistrement');
    expect(index().entries).toHaveLength(1);
  });

  it('enregistrement repris, la même trace à la corbeille : elle reprend sa fiche, et l’entrée part, comme avant', async () => {
    const { library } = await deletedWithNotes();
    expect(await recorded(library, gpxAt(0))).toMatchObject({ name: 'Sortie du matin', notes: { comment: 'Genou à surveiller' } });
    expect(index().entries).toEqual([]);
  });

  it('import du dossier mémoire lui-même : sa corbeille n’est pas réimportée', async () => {
    const library = await openFresh();
    await library.removeSession(FIRST);
    await drain(library);
    const [entry] = index().entries;
    const picked = (path: string, text: string): File => {
      const file = new File([text], path.split('/').pop()!);
      Object.defineProperty(file, 'webkitRelativePath', { value: path });
      return file;
    };
    await library.importFiles([
      picked(`Tracker/corbeille/${entry.dir}/2026-10-27_10-00-00_course.gpx`, files.get(`corbeille/${entry.dir}/2026-10-27_10-00-00_course.gpx`)!),
      picked(`Tracker/sessions/${SECOND}`, files.get(`sessions/${SECOND}`)!),
    ]);
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([SECOND]);
    expect(index().entries).toHaveLength(1);
  });
});

describe('sortie supprimée avec la trace cachée de la montre (lot 391) : cette trace n’est jamais effacée pour de bon', () => {
  const PHONE_GPX = gpxAt(0).replaceAll('lon="3.8"', 'lon="3.8001"');
  const JSON_NAME = FIRST.replace('.gpx', '.json');
  const IMU_NAME = FIRST.replace('.gpx', '.imu');

  /** L'enregistrement du téléphone rangé à côté de `beside` (la montre, sauf dit), puis supprimé : l'entrée tient les deux. */
  const deletedTogether = async (beside = gpxAt(0)) => {
    files.set(GPX, beside);
    const library = await openFresh();
    library.updateSessionRecord(FIRST, { name: 'Au poignet' });
    await drain(library);
    const phone = beside === PHONE_GPX ? FIRST.replace('.gpx', '-2.gpx') : (await library.saveRecordedSession(PHONE_GPX, 'running', null)).file!;
    if (beside === PHONE_GPX) {
      // Une vraie copie : les mêmes points sous un autre nom.
      put(`sessions/${phone}`, PHONE_GPX);
      await library.refreshLibrary();
    }
    await drain(library);
    const shown = library.readLibraryState().sessions.find((s) => s.file !== SECOND)!.file;
    await library.removeSession(shown);
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([SECOND]);
    const [entry] = index().entries;
    expect(entry.files.map((f) => f.name)).toEqual(expect.arrayContaining([FIRST, phone]));
    return { library, phone, entry };
  };

  /** La corbeille ne tient plus que la trace de la montre, entière, sous sa fiche et avec ses capteurs. */
  const watchAlone = (dir: string): void => {
    expect(index().entries).toMatchObject([{ dir, main: FIRST, name: 'Au poignet', files: [{ name: FIRST }, { name: JSON_NAME }, { name: IMU_NAME }] }]);
    expect(trashFiles()).toEqual([FIRST, IMU_NAME, JSON_NAME].map((name) => `corbeille/${dir}/${name}`));
    expect(files.get(`corbeille/${dir}/${FIRST}`)).toBe(gpxAt(0));
    expect(files.get(`corbeille/${dir}/${IMU_NAME}`)).toBe('capteurs');
  };

  it('« Restaurer » : la sortie revient, la trace de la montre reste dans la corbeille, et c’est dit ; relue, rien ne bouge', async () => {
    const { library, phone, entry } = await deletedTogether();
    expect(entry.main).toBe(phone);
    expect(await library.restoreFromTrash(entry)).toMatch(/est revenue dans la mémoire\. L'autre trace du même départ reste dans la corbeille\.$/);
    await drain(library);
    expect(files.get(`sessions/${phone}`)).toBe(PHONE_GPX);
    watchAlone(entry.dir);
    const before = [...files].filter(([path]) => path.startsWith('sessions/'));
    for (let k = 0; k < 2; k++) await library.refreshLibrary();
    await drain(library);
    watchAlone(entry.dir);
    expect([...files].filter(([path]) => path.startsWith('sessions/'))).toEqual(before);
    // Supprimée puis restaurée de nouveau : la trace de la montre est toujours là.
    await library.removeSession(phone);
    await drain(library);
    await library.restoreFromTrash(library.trashStore.get().entries.find((e) => e.main === phone)!);
    await drain(library);
    expect(files.get(`sessions/${phone}`)).toBe(PHONE_GPX);
    watchAlone(entry.dir);
  });

  it('revenue d’elle-même (synchronisation) : la montre reste dans la corbeille', async () => {
    const { library, phone, entry } = await deletedTogether();
    for (const name of [phone, phone.replace('.gpx', '.json')]) put(`sessions/${name}`, files.get(`corbeille/${entry.dir}/${name}`)!);
    await library.refreshLibrary();
    await drain(library);
    expect(library.readLibraryState().sessions.map((s) => s.file).sort()).toEqual([phone, SECOND].sort());
    watchAlone(entry.dir);
  });

  it('revenue par un import : la montre reste dans la corbeille', async () => {
    const { library, entry } = await deletedTogether();
    await library.importEntries([{ name: 'reprise.gpx', key: 'reprise', readText: async () => PHONE_GPX, readBytes: async () => encoder.encode(PHONE_GPX) }]);
    await drain(library);
    expect(library.readLibraryState().sessions).toHaveLength(2);
    watchAlone(entry.dir);
  });

  it('une vraie copie, aux mêmes points : comme avant, la sortie revient seule et la corbeille se vide', async () => {
    const { library, entry } = await deletedTogether(PHONE_GPX);
    expect(await library.restoreFromTrash(entry)).toMatch(/est revenue dans la mémoire\.$/);
    await drain(library);
    expect(library.readLibraryState().sessions).toHaveLength(2);
    expect(index().entries).toEqual([]);
    expect(trashFiles()).toEqual([]);
  });
});

describe('réglage automatique des sessions revenues (corbeilles jumelles)', () => {
  /** Une entrée de session posée dans la corbeille, programme ouvert, avec ces fichiers. */
  const putEntry = (startMs: number, main: string, content: Record<string, string>): TrashEntry => {
    const dir = `1763000000000-${startMs}`;
    for (const [name, text] of Object.entries(content)) put(`corbeille/${dir}/${name}`, text);
    const entry: TrashEntry = {
      dir, kind: 'session', startMs, routeBase: null, createdAt: null, name: 'revenue', deletedAtMs: 1763000000000, origin: 'ordinateur',
      reason: 'supprimee', main, files: Object.entries(content).map(([name, text]) => ({ name, size: text.length })),
    };
    put(TRASH_INDEX_PATH, serializeTrashIndex([...index().entries, entry]));
    return entry;
  };
  const tools = async () => ({ ...(await import('./sessionLibrary/trash')), ...(await import('./sessionLibrary/trashSettle')) });

  it('la passe tient la corbeille : une synchronisation lancée pendant elle attend sa fin', async () => {
    shell.kind = 'device';
    const library = await openFresh();
    await drain(library);
    const first = library.readLibraryState().sessions.find((x) => x.file === FIRST)!;
    const json = FIRST.replace('.gpx', '.json');
    putEntry(first.record.summary.startMs, FIRST, { [FIRST]: files.get(GPX)!, [json]: files.get(`sessions/${json}`)! });
    const { holdTrashDuring, settleReturnedTrash } = await tools();
    const pass = settleReturnedTrash();
    let seen = -1;
    await holdTrashDuring(async () => {
      seen = index().entries.length;
    });
    await pass;
    // La synchronisation n'a commencé qu'une fois la session revenue réglée.
    expect(seen).toBe(0);
  });

  it('fiche complétée mais pas écrite (lot 338) : l’entrée reste, au second passage aussi, et part une fois la fiche écrite', async () => {
    shell.kind = 'device';
    const library = await openFresh();
    await drain(library);
    const first = library.readLibraryState().sessions.find((x) => x.file === FIRST)!;
    const json = FIRST.replace('.gpx', '.json');
    const named = JSON.stringify({ ...JSON.parse(files.get(`sessions/${json}`)!), name: 'Sortie du matin' });
    putEntry(first.record.summary.startMs, FIRST, { [FIRST]: files.get(GPX)!, [json]: named });
    const { settleReturnedTrash } = await tools();
    writeRefused.add(`sessions/${json}`);
    for (let pass = 0; pass < 2; pass++) {
      await settleReturnedTrash();
      expect(library.librarySession(FIRST)?.record.name).toBe('Sortie du matin');
      expect(JSON.parse(files.get(`sessions/${json}`)!).name).toBeNull();
      expect(index().entries).toHaveLength(1);
    }
    writeRefused.clear();
    await settleReturnedTrash();
    await drain(library);
    expect(JSON.parse(files.get(`sessions/${json}`)!).name).toBe('Sortie du matin');
    expect(index().entries).toEqual([]);
  });

  it('une autre trace du même départ ne reçoit ni fiche ni capteurs, et l’entrée reste', async () => {
    shell.kind = 'device';
    const library = await openFresh();
    await drain(library);
    const second = library.readLibraryState().sessions.find((x) => x.file === SECOND)!;
    const other = gpxAt(30).replace(/lon="([\d.]+)"/, 'lon="9.99"');
    expect(other).not.toBe(gpxAt(30));
    putEntry(second.record.summary.startMs, 'autre.gpx', { 'autre.gpx': other, 'autre.imu': 'autres capteurs' });
    const { settleReturnedTrash } = await tools();
    await settleReturnedTrash();
    await drain(library);
    expect(files.has(`sessions/${SECOND.replace('.gpx', '.imu')}`)).toBe(false);
    expect(index().entries.map((e) => e.main)).toEqual(['autre.gpx']);
  });

  it('itinéraire revenu : il ne quitte la corbeille que si sa fiche et son GPX sont identiques', async () => {
    shell.kind = 'device';
    const createdAt = '2026-11-01T10:00:00.000Z';
    const record = serializeRouteRecord({
      format: ROUTE_FORMAT, version: ROUTE_VERSION, name: 'Lac', activityId: null, createdAt, updatedAt: createdAt,
      waypoints: [{ lat: 43.5, lon: 3.9 }, { lat: 43.51, lon: 3.91 }], legs: [],
    });
    put('itineraires/Lac.json', record);
    put('itineraires/Lac.gpx', '<gpx>ici</gpx>');
    const library = await openFresh();
    await drain(library);
    const routeEntry = (dir: string, gpx: string): TrashEntry => {
      put(`corbeille/${dir}/Lac.json`, record);
      put(`corbeille/${dir}/Lac.gpx`, gpx);
      return {
        dir, kind: 'itineraire', startMs: null, routeBase: 'Lac', createdAt, name: 'Lac', deletedAtMs: 1763000000000, origin: 'ordinateur', reason: 'supprimee',
        main: 'Lac.json', files: [{ name: 'Lac.json', size: record.length }, { name: 'Lac.gpx', size: gpx.length }],
      };
    };
    put(TRASH_INDEX_PATH, serializeTrashIndex([routeEntry('1763000000000-Lac', '<gpx>autre tracé</gpx>'), routeEntry('1763000000001-Lac', '<gpx>ici</gpx>')]));
    const { settleReturnedTrash } = await tools();
    await settleReturnedTrash();
    expect(index().entries.map((e) => e.dir)).toEqual(['1763000000000-Lac']);
  });
});
