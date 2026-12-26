import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../core/storageKeys';
import type { FolderEntry, MemoryFolder } from '../platform/memoryFolder';
import { createFakeFolder as createFlatFolder } from '../test/memoryFolder.fixture';
import {
  KEY_CLASSES, RECORDING_REFUSAL, SYNC_REFUSAL, eraseAppFiles, eraseKeyPlan, factoryKeyPlan, forgetSyncId, isAppMemoryFile,
  memoryResetTargets, ownSettingsFiles, readMemoryListings, resetConfirmText, resetInterruptedText, resetRefusal, type MemoryListings, type ResetContext,
} from './resetPlan';
import { markerText } from './folderLayout';
import { markerTextWithId, readMarkerId } from './syncBase';

const file = (name: string) => ({ name, kind: 'file' as const });
const dir = (name: string) => ({ name, kind: 'directory' as const });

/** Contenu direct de `path` dans `files`, sous-dossiers compris, comme un vrai dossier ; absent : `missing()`. */
const treeList = (files: Map<string, string>, missing: (path: string) => FolderEntry[] = () => []) =>
  async (path: string): Promise<FolderEntry[]> => {
    const prefix = path === '' ? '' : `${path}/`;
    const entries = new Map<string, FolderEntry>();
    for (const key of files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      const slash = rest.indexOf('/');
      const name = slash < 0 ? rest : rest.slice(0, slash);
      entries.set(name, { name, kind: slash < 0 ? 'file' : 'directory', size: 1, mtimeMs: 1 });
    }
    return entries.size === 0 && path !== '' ? missing(path) : [...entries.values()];
  };

/** Faux dossier dont les listes rendent aussi les sous-dossiers (`treeList`). */
const createFakeFolder = (files: Map<string, string>, log: string[], overrides: Partial<MemoryFolder> = {}): MemoryFolder =>
  createFlatFolder(files, log, { list: treeList(files), ...overrides });

describe("clés de l'appareil", () => {
  it('chaque clé est classée, et seulement elles', () => {
    expect(Object.keys(KEY_CLASSES).sort()).toEqual(Object.keys(STORAGE_KEYS).sort());
  });

  it("le dossier désigné ne s'efface jamais", () => {
    const { remove, write } = factoryKeyPlan(1);
    expect(remove).not.toContain(STORAGE_KEYS.memoryFolder);
    expect(Object.keys(write)).not.toContain(STORAGE_KEYS.memoryFolder);
    expect(eraseKeyPlan([STORAGE_KEYS.memoryFolder, 'tracker.autre'])).not.toContain(STORAGE_KEYS.memoryFolder);
  });

  it("réglages d'usine : l'instant des réglages posé à maintenant, jamais retiré (l'appareil ne se croit pas neuf)", () => {
    const { remove, write } = factoryKeyPlan(1234);
    expect(remove).not.toContain(STORAGE_KEYS.settingsSavedAt);
    expect(write[STORAGE_KEYS.settingsSavedAt]).toBe(1234);
  });

  it("réglages d'usine : les réglages des activités remis à vide, le reste des réglages retiré, ceintures comprises", () => {
    const { remove, write } = factoryKeyPlan(1);
    expect(write[STORAGE_KEYS.sportSettings]).toEqual({});
    expect(remove).not.toContain(STORAGE_KEYS.sportSettings);
    for (const key of [
      STORAGE_KEYS.theme, STORAGE_KEYS.panelSizes, STORAGE_KEYS.rechercheLieu, STORAGE_KEYS.heartRateBelt, STORAGE_KEYS.heartRateBelts,
      STORAGE_KEYS.seenSettingsFiles, STORAGE_KEYS.answeredSettings, STORAGE_KEYS.fondCarte, STORAGE_KEYS.tileCache,
    ]) {
      expect(remove).toContain(key);
    }
  });

  it("réglages d'usine : profil, tests de FC repos, appareil, brouillons, itinéraire et séance en cours gardés", () => {
    const { remove, write } = factoryKeyPlan(1);
    const touched = [...remove, ...Object.keys(write)];
    for (const key of [
      // Récrites à part, jamais retirées : sans elles, la fusion ramènerait matériel et séances (lot 361).
      STORAGE_KEYS.settingsEdits,
      STORAGE_KEYS.runnerProfile, STORAGE_KEYS.restingHr, STORAGE_KEYS.deviceId, STORAGE_KEYS.deviceName, STORAGE_KEYS.summaryGestures,
      STORAGE_KEYS.followedTrace, STORAGE_KEYS.libraryCache, STORAGE_KEYS.permissionsSeenVersion, STORAGE_KEYS.autostartOpened,
      STORAGE_KEYS.brouillons, STORAGE_KEYS.itineraireEnCours, STORAGE_KEYS.intervalRun, STORAGE_KEYS.stopwatch, STORAGE_KEYS.memoryFolder,
    ]) {
      expect(touched).not.toContain(key);
    }
  });

  it("tout supprimer : toutes les clés sauf le dossier, et toute autre clé de l'application rangée", () => {
    const keys = eraseKeyPlan(['tracker.ancienne', 'autre.application', STORAGE_KEYS.theme]);
    const expected = Object.values(STORAGE_KEYS).filter((k) => k !== STORAGE_KEYS.memoryFolder);
    expect(keys.filter((k) => k !== 'tracker.ancienne').sort()).toEqual([...expected].sort());
    expect(keys).toContain('tracker.ancienne');
    expect(keys).not.toContain('autre.application');
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("fichiers de l'application dans le dossier mémoire", () => {
  it('les siens', () => {
    for (const [d, n] of [
      ['', 'tracker.json'], ['', 'LISEZMOI.txt'], ['', 'fc-repos.json'], ['', 'reglages.json'], ['', 'Tracker.JSON'],
      ['sessions', 'a.gpx'], ['sessions', 'a.GPX'], ['sessions', 'a.json'], ['sessions', 'a.imu'],
      ['sessions', 'a.json.tracker-tmp'], ['sessions', 'a.gpx.tracker-new'], ['sessions', 'a.gpx.tmp'],
      ['itineraires', 'r.json'], ['itineraires', 'r.gpx'], ['reglages', 'pc.json'], ['', 'tracker.json.tracker-tmp'],
      ['journaux', 'recording-journal-2026-11-03T14-25-01-123Z.jsonl'], ['journaux', 'recording-journal.jsonl'],
      ['journaux', 'recording-journal-2026-11-03T14-25-01-123Z.jsonl.tracker-tmp'],
    ]) {
      expect(isAppMemoryFile(d, n), `${d}/${n}`).toBe(true);
    }
  });

  it('jamais un fichier étranger', () => {
    for (const [d, n] of [
      ['', 'a-moi.txt'], ['', 'x.gpx'], ['', 'photo.jpg'], ['', 'autre.json'], ['', 'notes.txt.tmp'],
      ['sessions', 'notes.txt'], ['sessions', 'montre.fit'], ['sessions', 'sous/x.gpx'], ['sessions', '.tracker-tmp'],
      ['photos', 'x.jpg'], ['photos', 'x.gpx'], ['reglages', 'lisez.txt'], ['reglages', 'pc.gpx'], ['itineraires', 'r.txt'],
      ['sessions/sous', 'x.gpx'],
      // Posés à la main dans `journaux/` : seuls les journaux mis de côté par l'application en sont.
      ['journaux', 'notes.ods'], ['journaux', 'journal.jsonl'], ['journaux', 'recording-journal.txt'], ['journaux', 'copie recording-journal.jsonl'],
    ]) {
      expect(isAppMemoryFile(d, n), `${d}/${n}`).toBe(false);
    }
  });

  const listings = (): MemoryListings => ({
    root: [file('tracker.json'), file('LISEZMOI.txt'), file('fc-repos.json'), file('a-moi.txt'), file('x.gpx'), dir('sessions'), dir('photos')],
    sessions: [file('a.json'), file('a.gpx'), file('a.imu'), file('b.gpx'), file('notes.txt'), dir('sous'), dir('c.gpx')],
    routes: [file('r.json'), file('r.gpx'), file('lisez.txt')],
    settings: [file('pc.json'), file('autre.json'), file('lisez.txt')],
    journals: [file('recording-journal-1.jsonl'), file('notes.ods'), dir('sous')],
  });

  it('dans l’ordre : journaux, GPX, fiches et capteurs, itinéraires, réglages, racine, marqueur en dernier ; jamais un dossier', () => {
    const { paths, sessions, routes } = memoryResetTargets(listings());
    expect(paths).toEqual([
      'journaux/recording-journal-1.jsonl',
      'sessions/a.gpx', 'sessions/b.gpx', 'sessions/a.json', 'sessions/a.imu',
      'itineraires/r.json', 'itineraires/r.gpx', 'reglages/pc.json', 'reglages/autre.json',
      'LISEZMOI.txt', 'fc-repos.json', 'tracker.json',
    ]);
    expect(sessions).toBe(2);
    expect(routes).toBe(1);
  });

  it("corbeille : son index d'abord, puis les fichiers de ses entrées, dépôt du téléphone compris ; rien d'étranger", () => {
    const { paths, trash } = memoryResetTargets({
      ...listings(),
      trash: {
        root: [file('corbeille.json'), file('a-moi.txt'), dir('1763600000000-1763500000000'), dir('photos')],
        dirs: {
          '1763600000000-1763500000000': [file('a.gpx'), file('a.json'), file('a.imu'), file('depose.json'), file('notes.txt'), dir('sous')],
          '1763600000001-vide': [],
          photos: [file('x.gpx')],
        },
      },
    });
    expect(paths.slice(0, 6)).toEqual([
      'corbeille/corbeille.json',
      'corbeille/1763600000000-1763500000000/a.gpx', 'corbeille/1763600000000-1763500000000/a.json',
      'corbeille/1763600000000-1763500000000/a.imu', 'corbeille/1763600000000-1763500000000/depose.json',
      'journaux/recording-journal-1.jsonl',
    ]);
    expect(paths.some((p) => p.includes('photos') || p.includes('notes.txt') || p.includes('a-moi'))).toBe(false);
    expect(trash).toBe(1);
    expect(memoryResetTargets(listings()).trash).toBe(0);
  });

  it("synchronisation : les bases avant tout, puis le témoin et les fiches gardées ; rien d'étranger", () => {
    const { paths } = memoryResetTargets({
      ...listings(),
      trash: { root: [file('corbeille.json')], dirs: {} },
      sync: {
        root: [file('en-cours.json'), file('telephone-0001.json'), file('a-moi.txt'), file('court.json'), dir('telephone-0001'), dir('photos')],
        fiches: {
          'telephone-0001': [file('1763500000000-ordinateur.json'), file('1763500000000-telephone.json'), file('notes.json'), dir('sous')],
          photos: [file('1-ordinateur.json')],
        },
      },
    });
    expect(paths.slice(0, 5)).toEqual([
      'synchro/telephone-0001.json', 'synchro/en-cours.json',
      'synchro/telephone-0001/fiches/1763500000000-ordinateur.json', 'synchro/telephone-0001/fiches/1763500000000-telephone.json',
      'corbeille/corbeille.json',
    ]);
    expect(paths.some((p) => p.includes('a-moi') || p.includes('court') || p.includes('notes') || p.includes('photos'))).toBe(false);
  });

  it("traces de la montre (lot 296) : effacées après les journaux, avec leur suivi ; un dossier qui ne se lit pas arrête tout", async () => {
    const trace = '1797152400000-1797156000000.gpx-montre';
    const { paths, sessions } = memoryResetTargets({ ...listings(), watch: [file(trace), file('suivi.json'), file('a-moi.gpx'), dir('sous')] });
    expect(paths.slice(0, 4)).toEqual(['journaux/recording-journal-1.jsonl', `montre/${trace}`, 'montre/suivi.json', 'sessions/a.gpx']);
    expect(sessions).toBe(2);
    const files = new Map([['tracker.json', '{}'], [`montre/${trace}`, '<gpx/>'], ['montre/suivi.json', '{}'], ['montre/a-moi.gpx', '']]);
    const refused = createFakeFolder(files, [], {
      list: async (path) => {
        if (path === 'montre') throw new Error('accès refusé');
        return treeList(files)(path);
      },
    });
    expect(String((await eraseAppFiles(refused)).error)).toContain('accès refusé');
    expect(files.size).toBe(4);
    expect((await eraseAppFiles(createFakeFolder(files, []))).error).toBeNull();
    expect([...files.keys()]).toEqual(['montre/a-moi.gpx']);
  });

  it("efface les fichiers de l'application d'un dossier, synchronisation et corbeille comprises, et laisse les autres", async () => {
    const files = new Map([
      ['tracker.json', '{}'], ['LISEZMOI.txt', ''], ['a-moi.txt', 'à moi'], ['x.gpx', '<gpx/>'],
      ['sessions/a.gpx', ''], ['sessions/a.json', ''], ['sessions/notes.txt', ''], ['reglages/pc.json', ''],
      ['reglages/lisez.txt', ''], ['photos/x.jpg', ''], ['itineraires/r.json', ''], ['journaux/recording-journal-2026-11-03T14-25-01-123Z.jsonl', ''],
      ['journaux/notes.ods', ''],
      ['synchro/telephone-0001.json', '{}'], ['corbeille/corbeille.json', '{}'],
    ]);
    const log: string[] = [];
    const progress: number[] = [];
    const result = await eraseAppFiles(createFakeFolder(files, log), (done) => progress.push(done));
    expect(result).toEqual({ sessionsDone: 1, sessionsTotal: 1, error: null });
    expect([...files.keys()].sort()).toEqual(['a-moi.txt', 'journaux/notes.ods', 'photos/x.jpg', 'reglages/lisez.txt', 'sessions/notes.txt', 'x.gpx']);
    expect(log[0]).toBe('remove synchro/telephone-0001.json');
    expect(log[log.length - 1]).toBe('remove tracker.json');
    expect(progress[progress.length - 1]).toBe(log.length);
  });

  it('un échec à mi-chemin arrête tout et dit où on en est', async () => {
    const files = new Map([['tracker.json', '{}'], ['sessions/a.gpx', ''], ['sessions/b.gpx', ''], ['sessions/a.json', ''], ['reglages/pc.json', '']]);
    const log: string[] = [];
    const folder = createFakeFolder(files, log, {
      remove: async (path) => {
        if (path === 'sessions/b.gpx') throw new Error('accès retiré');
        log.push(`remove ${path}`);
        files.delete(path);
      },
    });
    const result = await eraseAppFiles(folder);
    expect(result.sessionsDone).toBe(1);
    expect(result.sessionsTotal).toBe(2);
    expect(String(result.error)).toContain('accès retiré');
    expect(log).toEqual(['remove sessions/a.gpx']);
    expect(files.has('reglages/pc.json') && files.has('tracker.json') && files.has('sessions/a.json')).toBe(true);
  });

  it("le marqueur perd son identifiant de synchronisation, le reste de son contenu gardé ; rien d'autre ne change", async () => {
    const files = new Map([['tracker.json', markerTextWithId(markerText(), 'dossier-0001') as string], ['sessions/a.gpx', ''], ['sessions/a.json', '']]);
    const log: string[] = [];
    await forgetSyncId(createFakeFolder(files, log));
    expect(log).toEqual(['write tracker.json']);
    expect(readMarkerId(files.get('tracker.json') ?? null)).toBeNull();
    expect(JSON.parse(files.get('tracker.json') as string)).toEqual(JSON.parse(markerText()));
    expect(files.has('sessions/a.gpx')).toBe(true);
  });

  it("un marqueur qui ne se réécrit pas lève ; un marqueur sans identifiant n'est pas réécrit ; l'effacement n'écrit rien", async () => {
    const files = new Map([['tracker.json', markerTextWithId(markerText(), 'dossier-0001') as string], ['sessions/a.gpx', '']]);
    const log: string[] = [];
    const refused = createFakeFolder(files, log, { writeText: async () => { throw new Error('lecture seule'); } });
    await expect(forgetSyncId(refused)).rejects.toThrow('lecture seule');
    expect(readMarkerId(files.get('tracker.json') ?? null)).toBe('dossier-0001');
    const plain = new Map([['tracker.json', markerText()], ['sessions/a.gpx', '']]);
    const plainLog: string[] = [];
    await forgetSyncId(createFakeFolder(plain, plainLog));
    expect(plainLog).toEqual([]);
    expect((await eraseAppFiles(refused)).error).toBeNull();
    expect(log).toEqual(['remove sessions/a.gpx', 'remove tracker.json']);
  });

  it("un dossier illisible n'efface rien", async () => {
    const log: string[] = [];
    const folder = createFakeFolder(new Map([['sessions/a.gpx', '']]), log, { list: async () => { throw new Error('illisible'); } });
    const result = await eraseAppFiles(folder);
    expect(result.error).not.toBeNull();
    expect(log).toEqual([]);
  });

  it("réglages d'usine ne vise que le fichier de cet appareil", () => {
    expect(ownSettingsFiles([
      { fileName: 'pc.json', deviceId: 'moi' }, { fileName: 'lea.json', deviceId: 'lea' }, { fileName: 'vieux.json', deviceId: null },
    ], 'moi')).toEqual(['pc.json']);
  });

  it("un sous-dossier absent vaut une liste vide, même quand le lister lève ; un dossier présent illisible arrête tout", async () => {
    const files = new Map([['tracker.json', '{}'], ['sessions/a.gpx', ''], ['sessions/a.json', '']]);
    // Dossier qui lève sur un sous-dossier absent (`synchro/`, `itineraires/`, `reglages/`, `journaux/`, `corbeille/`).
    const strict = createFakeFolder(files, [], { list: treeList(files, (path) => { throw new Error(`absent : ${path}`); }) });
    const listings = await readMemoryListings(strict);
    expect(listings.sync).toEqual({ root: [], fiches: {} });
    expect(listings.routes).toEqual([]);
    expect(listings.settings).toEqual([]);
    expect(listings.sessions.map((e) => e.name).sort()).toEqual(['a.gpx', 'a.json']);
    const log: string[] = [];
    expect((await eraseAppFiles(createFakeFolder(files, log, { list: strict.list }))).error).toBeNull();
    expect(log).toEqual(['remove sessions/a.gpx', 'remove sessions/a.json', 'remove tracker.json']);

    // Une base de synchronisation sans `fiches/` : rien à lister dessous.
    files.set('synchro/telephone-0001.json', '{}');
    files.set('synchro/telephone-0001/notes.txt', '');
    expect((await readMemoryListings(strict)).sync?.fiches).toEqual({ 'telephone-0001': [] });

    // `synchro/` présent mais illisible : une base laissée ferait reporter les sessions effacées sur l'autre appareil.
    const unreadable = createFakeFolder(files, [], {
      list: async (path) => {
        if (path === 'synchro') throw new Error('accès refusé');
        return treeList(files)(path);
      },
    });
    await expect(readMemoryListings(unreadable)).rejects.toThrow('accès refusé');
  });
});

describe('textes', () => {
  it('confirmation de tout supprimer : le nombre de sessions, au singulier, au pluriel et à zéro', () => {
    expect(resetConfirmText('tout', { sessions: 42, pending: 0, routes: 3 }))
      .toMatch(/^Tout supprimer \? Seront effacés définitivement de cet appareil : 42 sessions et leurs fiches, 3 itinéraires, le profil/);
    expect(resetConfirmText('tout', { sessions: 1, pending: 0, routes: 1 })).toContain(': 1 session et sa fiche, 1 itinéraire, le profil');
    expect(resetConfirmText('tout', { sessions: 40, pending: 2, routes: 0, trash: 3 }))
      .toContain(": 42 sessions et leurs fiches (dont 2 en attente d'un dossier), 3 éléments de la corbeille, le profil");
    const none = resetConfirmText('tout', { sessions: 0, pending: 0, routes: 0 });
    expect(none).toContain(': le profil, les tests de FC repos, les réglages et les cartes gardées.');
    expect(none).toContain('le lui rendra à la prochaine synchronisation');
    expect(none).not.toMatch(/session |itinéraire/);
  });

  it("confirmation des réglages d'usine : ce qui part, et ce qui reste", () => {
    const usine = resetConfirmText('usine', { sessions: 5, pending: 0, routes: 0 });
    expect(usine).toContain('Les activités que vous avez créées, vos listes de matériel et vos séances du compteur sont effacées');
    expect(usine).toContain("leurs sessions restent, rangées sous l'activité de départ de leur calcul");
    expect(usine).toContain('Les sessions, les itinéraires, le profil et les tests de FC repos restent.');
  });

  it("compte rendu d'une interruption", () => {
    expect(resetInterruptedText({ sessionsDone: 12, sessionsTotal: 40 }, 'accès retiré')).toBe(
      "Remise à zéro interrompue (accès retiré) : 12 sessions effacées sur 40 ; réglages, profil et cartes intacts. Vérifiez l'accès au dossier mémoire, puis recommencez.",
    );
    expect(resetInterruptedText({ sessionsDone: 1, sessionsTotal: 2 }, 'x')).toContain('1 session effacée sur 2');
  });
});

describe('refus', () => {
  const free: ResetContext = {
    recording: false, pendingSession: false, memoryStatus: 'ready', readOnly: false, importing: false, syncing: false, designated: true,
  };

  it('permis au repos', () => {
    expect(resetRefusal('usine', free)).toBeNull();
    expect(resetRefusal('tout', free)).toBeNull();
  });

  it('refusés pendant un enregistrement ou une session arrêtée en attente', () => {
    expect(resetRefusal('usine', { ...free, recording: true })).toBe(RECORDING_REFUSAL);
    expect(resetRefusal('tout', { ...free, recording: true })).toBe(RECORDING_REFUSAL);
    expect(resetRefusal('tout', { ...free, pendingSession: true })).not.toBeNull();
    expect(resetRefusal('usine', { ...free, pendingSession: true })).not.toBeNull();
  });

  it("refusés pendant un import, une synchronisation ou l'ouverture de la mémoire", () => {
    expect(resetRefusal('tout', { ...free, importing: true })).not.toBeNull();
    expect(resetRefusal('usine', { ...free, importing: true })).not.toBeNull();
    expect(resetRefusal('tout', { ...free, syncing: true })).toBe(SYNC_REFUSAL);
    expect(resetRefusal('usine', { ...free, syncing: true })).toBe(SYNC_REFUSAL);
    expect(resetRefusal('usine', { ...free, memoryStatus: 'opening' })).not.toBeNull();
  });

  it('tout supprimer refusé sans accès au dossier ou en lecture seule ; permis sans dossier', () => {
    expect(resetRefusal('tout', { ...free, memoryStatus: 'needs-permission' })).toMatch(/accès au dossier/);
    expect(resetRefusal('tout', { ...free, readOnly: true })).toMatch(/version plus récente/);
    expect(resetRefusal('tout', { ...free, memoryStatus: 'unavailable', designated: false })).toBeNull();
    expect(resetRefusal('usine', { ...free, memoryStatus: 'needs-permission' })).toBeNull();
  });

  it("tout supprimer refusé quand un dossier désigné n'a pas pu s'ouvrir ; réglages d'usine permis", () => {
    expect(resetRefusal('tout', { ...free, memoryStatus: 'unavailable', designated: true })).toMatch(/accès au dossier/);
    expect(resetRefusal('usine', { ...free, memoryStatus: 'unavailable', designated: true })).toBeNull();
    expect(resetRefusal('usine', { ...free, readOnly: true })).toBeNull();
  });
});
