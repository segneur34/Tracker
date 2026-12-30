import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitToGpx } from '../../library/fitToGpx';
import { sessionPath } from '../../library/folderLayout';
import { TRASH_INDEX_PATH, parseTrashIndex, serializeTrashIndex } from '../../library/trash';
import {
  WATCH_TRACE_LOG_PATH, parseWatchTraceLog, serializeWatchTraceLog, watchDistanceOf, watchIntervalsOf, watchTraceName, watchTracePath,
} from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { WaitingWatchFile, WatchAnnounce, WatchCablePort } from '../../platform/watchCable';
import type { SessionAnalysis, SessionRecord } from '../../library/record';
import { savedEdits } from '../../library/sessionEdits';
import { buildFitActivity, watchTimersField, type FitSessionDeveloperSpec } from '../../test/fit.fixture';
import { settle, tickTurns, tickUntil, trackTestTimers } from '../../test/library.fixture';
import { createSyncFolder, putSyncSession, readSyncRecord, syncGpx, trashSyncSession, type SyncFolder } from '../../test/syncFolder.fixture';

/**
 * Traces de la montre rangées à côté des sessions du téléphone (lot 296), sur un faux dossier du disque et un faux pont :
 * ce qui entre dans `montre/`, dans quel ordre, et ce qui reste en place quand une écriture échoue.
 */

const DAY = 86_400_000;
/** Il y a deux jours, à la seconde : la liste des sessions de la montre oublie celles de plus de 60 jours. */
const T0 = Math.floor((Date.now() - 2 * DAY) / 1000) * 1000;
const at = (s: number): number => T0 + s * 1000;
const KEPT_BESIDE = '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.';

let folder: SyncFolder;
/** Écritures et retraits du dossier, dans l'ordre. */
let log: string[] = [];
/** Lectures du dossier, dans l'ordre. */
let reads: string[] = [];
/** Écriture de `montre/` : normale, refusée, ou coupée en silence (le fichier relu n'est pas celui écrit) ; `noTrash` : celle de l'index de la corbeille refusée. */
let writes: 'ok' | 'refused' | 'cut' | 'noTrash' = 'ok';
/** Écriture dans `sessions/`. */
let sessionWrites: 'ok' | 'refused' = 'ok';
/** Le seul fichier de `sessions/` dont l'écriture est refusée ; `null` : aucun. */
let refusedPath: string | null = null;
/** Écriture d'une trace retenue tant que cette promesse court. */
let writeGate: Promise<void> = Promise.resolve();
let brokenReads = new Set<string>();
let opened: 'ready' | 'readOnly' | 'unavailable' = 'ready';

const memory = (): MemoryFolder => ({
  ...folder,
  readText: async (path) => {
    reads.push(path);
    if (brokenReads.has(path)) throw new Error('illisible');
    return folder.readText(path);
  },
  writeText: async (path, text) => {
    if ((path.startsWith('sessions/') && sessionWrites === 'refused') || path === refusedPath) throw new Error('disque plein');
    if (path.startsWith('montre/')) await writeGate;
    if (path.startsWith('montre/') && writes === 'refused') throw new Error('disque plein');
    if (path === TRASH_INDEX_PATH && writes === 'noTrash') throw new Error('disque plein');
    log.push(`write ${path}`);
    await folder.writeText(path, path.startsWith('montre/') && writes === 'cut' ? text.slice(0, 40) : text);
  },
  writeBytes: async (path, bytes) => {
    log.push(`write ${path}`);
    await folder.writeBytes(path, bytes);
  },
  remove: async (path) => {
    log.push(`remove ${path}`);
    await folder.remove(path);
  },
});

let announce: WatchAnnounce | null = null;
let listeners: (() => void)[] = [];
const copies = new Map<string, Uint8Array>();
/** Les FIT en attente chez la coquille, et ceux qu'elle a soldés. */
const waiting = new Map<string, Uint8Array>();
let settled: string[] = [];
let waitingReads = 0;
let marks: string[] = [];

const port: WatchCablePort = {
  pending: async () => announce,
  subscribe: (listener) => void listeners.push(listener),
  read: async (name) => copies.get(name)!,
  mark: async (names, mark) => {
    for (const name of names) {
      marks.push(`${name} ${mark}`);
      if (mark === 'waiting') waiting.set(name, copies.get(name)!);
    }
    announce = null;
    return names.length;
  },
  reread: async () => ({ kind: 'absent' }),
  waiting: async () => [...waiting].map(([name, bytes]): WaitingWatchFile => ({ watch: 'Montre', name, size: bytes.length })),
  readWaiting: async ({ name }) => {
    waitingReads += 1;
    return waiting.get(name)!;
  },
  settleWaiting: async ({ name }) => {
    settled.push(name);
    log.push(`settle ${name}`);
    waiting.delete(name);
  },
};

/** Un FIT de course de `from` à `to` secondes après T0, un point toutes les 10 s. */
const fit = (from: number, to: number, sessionDeveloper?: FitSessionDeveloperSpec[]): Uint8Array => buildFitActivity({
  points: Array.from({ length: (to - from) / 10 + 1 }, (_, i) => ({ timeMs: at(from + i * 10), lat: 43.6 + i * 0.0003, lon: 3.8, speedMs: 3, hr: 140 })),
  sessionSports: [1],
  ...(sessionDeveloper ? { sessionDeveloper } : {}),
});
const gpxOf = (bytes: Uint8Array): string => {
  const fitted = fitToGpx(bytes);
  if (fitted.kind !== 'session') throw new Error('pas une session');
  return fitted.gpx;
};
const tracePath = (from: number, to: number): string => watchTracePath(watchTraceName({ startMs: at(from), endMs: at(to) }));
const traces = (): string[] => folder.paths().filter((p) => p.startsWith('montre/') && p !== WATCH_TRACE_LOG_PATH);
const traceLog = () => parseWatchTraceLog(folder.text(WATCH_TRACE_LOG_PATH));
const gpxs = (): string[] => folder.paths().filter((p) => p.startsWith('sessions/') && p.endsWith('.gpx'));

/** Un enregistrement du téléphone de `from` à `to` secondes après T0. */
const phoneSession = (from: number, to: number): string =>
  putSyncSession(folder, at(from), { seconds: to - from, record: { sport: 'running', source: 'enregistrement' } });
/** Une session importée, mise à la corbeille `days` jours plus tôt. */
const trashedImport = async (from: number, to: number, source: 'import' | 'enregistrement' = 'import', daysAgo = 1): Promise<string> => {
  const file = putSyncSession(folder, at(from), { seconds: to - from, file: `montre-${from}.gpx`, record: { sport: 'running', source } });
  await trashSyncSession(folder, at(from), file, Date.now() - daysAgo * DAY);
  return file;
};
const trashEntries = () => parseTrashIndex(folder.text(TRASH_INDEX_PATH)).entries;

const launch = async ({ before }: { before?: (store: typeof import('./store')) => void } = {}) => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../platform/memoryFolder')>();
    return {
      ...original,
      openMemoryFolder: async () => (opened === 'unavailable' ? { state: 'unavailable', reason: 'aucun dossier' }
        : { state: 'ready', folder: opened === 'readOnly' ? original.readOnlyFolder(memory()) : memory() }),
      pendingFolder: () => null,
    };
  });
  listeners = [];
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  const store = await import('./store');
  before?.(store);
  log = [];
  const started = library.startWatchPlug(port);
  const { settleWatchTraces, watchTracesSettled } = await import('./watchTraces');
  const { withdrawWatchDuplicates } = await import('./watchDuplicates');
  return { library, store, started, settleWatchTraces, watchTracesSettled, withdrawWatchDuplicates, state: () => library.readLibraryState() };
};

const stored = new Map<string, string>();
let stopTimers = () => {};
beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  folder = createSyncFolder();
  writes = 'ok';
  sessionWrites = 'ok';
  refusedPath = null;
  writeGate = Promise.resolve();
  reads = [];
  brokenReads = new Set();
  opened = 'ready';
  announce = null;
  copies.clear();
  waiting.clear();
  settled = [];
  waitingReads = 0;
  marks = [];
  stopTimers = trackTestTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  stopTimers();
  vi.doUnmock('../../platform/memoryFolder');
});

/** Un branchement qui apporte ces fichiers. */
const plug = (fits: Record<string, Uint8Array>): void => {
  copies.clear();
  for (const [name, bytes] of Object.entries(fits)) copies.set(name, bytes);
  announce = { id: Math.random(), watch: 'Montre', files: Object.entries(fits).map(([name, b]) => ({ name, size: b.length })), error: null };
  for (const listener of listeners) listener();
};

describe('FIT en attente', () => {
  it('au lancement : la trace est rangée et relue, puis l\'attente soldée ; aucune session, aucun bandeau, la fiche écrite pour sa FC seule', async () => {
    const file = phoneSession(0, 100);
    waiting.set('A.FIT', fit(10, 100));
    const { started, state } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(folder.text(tracePath(10, 100))).toBe(gpxOf(fit(10, 100)));
    expect(log.filter((l) => l.includes('montre/') || l.startsWith('settle')).slice(0, 2)).toEqual([`write ${tracePath(10, 100)}`, 'settle A.FIT']);
    expect(gpxs()).toEqual([sessionPath(file)]);
    // La ceinture n'a rien donné : la FC de la montre (`watchHeart.ts`, étape 2), une fois la trace rangée.
    expect(log.filter((l) => l.includes('sessions/'))).toEqual([`write ${sessionPath(file.replace(/\.gpx$/, '.json'))}`]);
    expect(state().incomingNotices).toEqual([]);
    expect(state().importing).toBe(false);
  });

  it('sans session du téléphone qui la touche, ou couverte par une session importée : elle attend, comme aujourd\'hui', async () => {
    putSyncSession(folder, at(200), { seconds: 100, record: { sport: 'running', source: 'import' } });
    phoneSession(5000, 5100);
    // La session du téléphone a été supprimée : son double de la montre ne revient pas à sa place.
    waiting.set('A.FIT', fit(10, 100));
    waiting.set('B.FIT', fit(210, 300));
    const { started, settleWatchTraces } = await launch();
    await started;
    await settleWatchTraces();
    expect(traces()).toEqual([]);
    expect([...waiting.keys()]).toEqual(['A.FIT', 'B.FIT']);
    expect(gpxs()).toHaveLength(2);
    // Déjà lus : le second passage n'a pas reconverti ces FIT.
    expect(waitingReads).toBe(2);
  });

  it('mis en attente par l\'ancienne règle, couvert à moins de la moitié : importé une fois, dit, et soldé ; la synchronisation ne le retire pas', async () => {
    phoneSession(0, 40);
    waiting.set('A.FIT', fit(10, 110));
    const { started, state, settleWatchTraces, withdrawWatchDuplicates } = await launch();
    await started;
    expect(gpxs()).toHaveLength(2);
    expect(settled).toEqual(['A.FIT']);
    expect(traces()).toEqual([]);
    expect(state().importing).toBe(false);
    expect(state().incomingNotices.map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    await settleWatchTraces();
    expect(await withdrawWatchDuplicates()).toBe(0);
    expect(gpxs()).toHaveLength(2);
    expect(state().incomingNotices).toHaveLength(1);
  });

  it('même cas, une session du téléphone pas lue ou l\'écriture refusée : rien d\'importé, le FIT attend encore', async () => {
    phoneSession(0, 40);
    const other = phoneSession(60, 120);
    const record = sessionPath(other.replace(/\.gpx$/, '.json'));
    waiting.set('A.FIT', fit(10, 110));
    brokenReads.add(record);
    await (await launch()).started;
    expect(gpxs()).toHaveLength(2);
    expect(waiting.has('A.FIT')).toBe(true);
    // Relue, elle couvre avec l'autre plus de la moitié : c'est la même sortie.
    brokenReads.clear();
    await (await launch()).started;
    expect(gpxs()).toHaveLength(2);
    expect(traces()).toEqual([tracePath(10, 110)]);
    waiting.set('B.FIT', fit(1010, 1110));
    phoneSession(1000, 1020);
    sessionWrites = 'refused';
    const refused = await launch();
    await refused.started;
    expect(waiting.has('B.FIT')).toBe(true);
    expect(refused.state().incomingNotices).toEqual([]);
    expect(refused.state().importing).toBe(false);
  });

  it('une montre pour deux sessions du téléphone : une seule trace', async () => {
    phoneSession(0, 40);
    phoneSession(60, 100);
    waiting.set('A.FIT', fit(0, 100));
    const { started } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(0, 100)]);
    expect(settled).toEqual(['A.FIT']);
  });

  it.each(['refused', 'cut'] as const)('écriture %s : le FIT reste en attente, et repart au passage suivant', async (failure) => {
    phoneSession(0, 100);
    waiting.set('A.FIT', fit(10, 100));
    writes = failure;
    const { started, settleWatchTraces, state } = await launch();
    await started;
    expect(settled).toEqual([]);
    expect(waiting.has('A.FIT')).toBe(true);
    expect(state().importing).toBe(false);
    expect(state().error).toBeNull();
    writes = 'ok';
    await settleWatchTraces();
    expect(settled).toEqual(['A.FIT']);
    expect(folder.text(tracePath(10, 100))).toBe(gpxOf(fit(10, 100)));
  });

  describe('vent saisi au poignet, le téléphone synchronisé avant la montre (lot 341)', () => {
    const ANALYSIS: SessionAnalysis = {
      windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, pumping: null,
      waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 5,
    };
    const windFit = (from: number, to: number): Uint8Array => fit(from, to, [{ name: 'activite', num: 0, value: 9 }, { name: 'vent', num: 1, value: 240 }]);
    /** Un enregistrement de voile du téléphone. */
    const sail = (from: number, to: number, record: Partial<SessionRecord> = {}): string =>
      putSyncSession(folder, at(from), { seconds: to - from, record: { sport: 'wingfoil', source: 'enregistrement', ...record } });
    const recordOf = (file: string): SessionRecord => readSyncRecord(folder, file)!;
    const recordWrites = (file: string): number => log.filter((l) => l === `write ${sessionPath(file.replace(/\.gpx$/, '.json'))}`).length;

    it('donné à la session qui en couvre le plus, dit de la montre, résumé refait ; fiche écrite avant que l\'attente soit soldée', async () => {
      const short = sail(0, 20);
      const long = sail(21, 100, { analysis: { ...ANALYSIS, referenceSpeedMs: 6 } });
      waiting.set('A.FIT', windFit(10, 100));
      const { started, settleWatchTraces, state } = await launch();
      await started;
      expect(recordOf(long)).toMatchObject({ analysis: { windDeg: 240, windWatchDeg: 240, referenceSpeedMs: 6 }, summary: { windDirDeg: 240 } });
      // Daté du départ de la montre : un vent saisi depuis sur le téléphone l'emportera à la synchronisation.
      expect(recordOf(long).editedAt).toMatchObject({ 'analysis.windDeg': at(10) });
      expect(recordOf(short).analysis).toBeNull();
      const written = log.indexOf(`write ${sessionPath(long.replace(/\.gpx$/, '.json'))}`);
      expect(written).toBeGreaterThanOrEqual(0);
      expect(written).toBeLessThan(log.indexOf('settle A.FIT'));
      expect(state().incomingNotices).toEqual([]);
      const writtenOnce = recordWrites(long);
      await settleWatchTraces();
      expect(recordWrites(long)).toBe(writtenOnce);
    });

    it.each<[string, Partial<SessionRecord>, number | null]>([
      ['vent déjà saisi au téléphone : il reste', { analysis: { ...ANALYSIS, windDeg: 200 } }, 200],
      ['session à terre : rien n\'y est posé', { sport: 'running' }, null],
    ])('%s ; l\'attente est soldée', async (_what, record, windDeg) => {
      const file = sail(0, 100, record);
      waiting.set('A.FIT', windFit(10, 100));
      const { started } = await launch();
      await started;
      expect(settled).toEqual(['A.FIT']);
      expect(recordOf(file).analysis?.windDeg ?? null).toBe(windDeg);
      expect(recordOf(file).analysis ?? {}).not.toHaveProperty('windWatchDeg');
    });

    it('écriture refusée : la trace est rangée, l\'attente reste, et le passage suivant finit', async () => {
      const file = sail(0, 100);
      const { started, settleWatchTraces, state } = await launch();
      await started;
      waiting.set('A.FIT', windFit(10, 100));
      sessionWrites = 'refused';
      await settleWatchTraces();
      expect(traces()).toEqual([tracePath(10, 100)]);
      // Donné en mémoire, pas sur le disque : un second essai ne s'y trompe pas.
      expect(state().sessions[0].record.analysis?.windDeg).toBe(240);
      await settleWatchTraces();
      expect(settled).toEqual([]);
      expect(recordOf(file).analysis).toBeNull();
      sessionWrites = 'ok';
      await settleWatchTraces();
      expect(settled).toEqual(['A.FIT']);
      expect(recordOf(file).analysis?.windDeg).toBe(240);
    });

    it('brouillon ouvert : l\'attente reste, la fiche n\'est pas touchée ; refermé, le vent est donné', async () => {
      const file = sail(0, 100);
      const { started, settleWatchTraces, state } = await launch();
      await started;
      const { sessionDraftStore } = await import('../sessionDraftStore');
      const base = savedEdits(state().sessions[0].record);
      sessionDraftStore.set(file, { base, edits: { ...base, windDeg: 90 } });
      waiting.set('A.FIT', windFit(10, 100));
      await settleWatchTraces();
      expect(settled).toEqual([]);
      expect(recordOf(file).analysis).toBeNull();
      sessionDraftStore.set(file, null);
      await settleWatchTraces();
      expect(settled).toEqual(['A.FIT']);
      expect(recordOf(file).analysis?.windDeg).toBe(240);
    });

    it('pendant une synchronisation ou un import : rien ne s\'écrit ; à sa fin, le vent est donné sans rien demander', async () => {
      const file = sail(0, 100);
      const { started, settleWatchTraces, store } = await launch();
      await started;
      store.setState({ importing: true });
      waiting.set('A.FIT', windFit(10, 100));
      log = [];
      await settleWatchTraces();
      expect(recordWrites(file)).toBe(0);
      expect(settled).toEqual([]);
      store.setState({ importing: false });
      expect(await tickUntil(() => settled.length > 0)).toBe(true);
      expect(recordOf(file).analysis?.windDeg).toBe(240);
    });

    it('retiré ensuite par l\'utilisateur : il ne revient pas, même si l\'attente n\'avait pas pu être soldée', async () => {
      const file = sail(0, 100);
      waiting.set('A.FIT', windFit(10, 100));
      const { started, settleWatchTraces, library, state } = await launch();
      await started;
      library.updateSessionRecord(file, { analysis: { ...state().sessions[0].record.analysis!, windDeg: null } });
      const { ensureRecordWritten } = await import('./recordWrites');
      expect(await ensureRecordWritten(file)).toBe(true);
      // Le même FIT encore en attente : la coquille n'avait pas pu le solder.
      waiting.set('A.FIT', windFit(10, 100));
      await settleWatchTraces();
      expect(settled).toEqual(['A.FIT', 'A.FIT']);
      expect(recordOf(file).analysis?.windDeg).toBeNull();
    });

    describe('sens des vagues', () => {
      const waveFit = (): Uint8Array => fit(10, 100, [{ name: 'activite', num: 0, value: 60 }, { name: 'vagues', num: 2, value: 240 }]);

      it('donné à la session de surf, dit de la montre, fiche écrite avant le solde ; retiré ensuite, il ne revient pas', async () => {
        const file = sail(0, 100, { sport: 'surf' });
        const before = recordOf(file).summary.optionsKey;
        waiting.set('A.FIT', waveFit());
        const { started, settleWatchTraces, library, state } = await launch();
        await started;
        expect(recordOf(file).analysis).toMatchObject({ waveDirectionDeg: 60, waveWatchDeg: 60, windDeg: null });
        expect(recordOf(file).editedAt).toMatchObject({ 'analysis.waveDirectionDeg': at(10) });
        expect(recordOf(file).summary.optionsKey).not.toBe(before);
        expect(log.indexOf(`write ${sessionPath(file.replace(/\.gpx$/, '.json'))}`)).toBeLessThan(log.indexOf('settle A.FIT'));
        library.updateSessionRecord(file, { analysis: { ...state().sessions[0].record.analysis!, waveDirectionDeg: null } });
        const { ensureRecordWritten } = await import('./recordWrites');
        expect(await ensureRecordWritten(file)).toBe(true);
        waiting.set('A.FIT', waveFit());
        await settleWatchTraces();
        expect(settled).toEqual(['A.FIT', 'A.FIT']);
        expect(recordOf(file).analysis?.waveDirectionDeg).toBeNull();
      });

      it.each<[string, Partial<SessionRecord>, number | null]>([
        ['déjà saisi au téléphone : il reste', { sport: 'surf', analysis: { ...ANALYSIS, waveDirectionDeg: 10 } }, 10],
        ['session à voile : rien n\'y est posé', {}, null],
      ])('%s ; l\'attente est soldée', async (_what, record, deg) => {
        const file = sail(0, 100, record);
        waiting.set('A.FIT', waveFit());
        const { started } = await launch();
        await started;
        expect(settled).toEqual(['A.FIT']);
        expect(recordOf(file).analysis?.waveDirectionDeg ?? null).toBe(deg);
        expect(recordOf(file).analysis ?? {}).not.toHaveProperty('waveWatchDeg');
      });

      it('écriture refusée ou brouillon ouvert : l\'attente reste, et le passage suivant finit', async () => {
        const file = sail(0, 100, { sport: 'surf' });
        const { started, settleWatchTraces, state } = await launch();
        await started;
        const { sessionDraftStore } = await import('../sessionDraftStore');
        const base = savedEdits(state().sessions[0].record);
        sessionDraftStore.set(file, { base, edits: { ...base, waveDirectionDeg: 90 } });
        waiting.set('A.FIT', waveFit());
        await settleWatchTraces();
        sessionDraftStore.set(file, null);
        sessionWrites = 'refused';
        await settleWatchTraces();
        expect(settled).toEqual([]);
        expect(recordOf(file).analysis).toBeNull();
        sessionWrites = 'ok';
        await settleWatchTraces();
        expect(settled).toEqual(['A.FIT']);
        expect(recordOf(file).analysis).toMatchObject({ waveDirectionDeg: 60, waveWatchDeg: 60 });
      });
    });
  });

  describe('répétitions du timer de la montre (élément 355), le téléphone synchronisé avant elle', () => {
    /** Une course de la montre de 10 à 100 s, son timer parti à 0 s : travail de 3 à 33 s, repos, travail de 53 à 83 s. */
    const timerFit = (): Uint8Array => fit(10, 100, [{ name: 'activite', num: 0, value: 20 }, watchTimersField(at(0), [2, 30, 20])]);
    const lap = (kind: 'travail' | 'repos', rep: number, from: number, to: number) => ({ kind, rep, startMs: at(from), endMs: at(to), block: 0 });
    const workout = { reps: 2, workS: 30, restS: 20 };
    /** Bornées à la trace du téléphone, qui commence à 0 s : le premier travail entier, pas depuis le premier point de la montre. */
    const SERIES = [{ workout, laps: [lap('travail', 1, 3, 33), lap('repos', 1, 33, 53), lap('travail', 2, 53, 83)] }];
    const run = (record: Partial<SessionRecord> = {}): string =>
      putSyncSession(folder, at(0), { seconds: 100, record: { sport: 'running', source: 'enregistrement', ...record } });
    const recordOf = (file: string): SessionRecord => readSyncRecord(folder, file)!;
    const recordWrites = (file: string): number => log.filter((l) => l === `write ${sessionPath(file.replace(/\.gpx$/, '.json'))}`).length;

    it('données à la session qui n\'en a pas, fiche écrite avant le solde ; un passage de plus n\'écrit rien', async () => {
      const file = run();
      waiting.set('A.FIT', timerFit());
      const { started, settleWatchTraces, state } = await launch();
      await started;
      expect(recordOf(file).intervals).toEqual(SERIES);
      expect(recordOf(file).analysis).toBeNull();
      expect(watchIntervalsOf(folder.text(tracePath(10, 100))!)).toEqual(SERIES);
      expect(log.indexOf(`write ${sessionPath(file.replace(/\.gpx$/, '.json'))}`)).toBeLessThan(log.indexOf('settle A.FIT'));
      expect(state().incomingNotices).toEqual([]);
      const once = log.length;
      await settleWatchTraces();
      // Le même FIT encore en attente : la coquille n'avait pas pu le solder.
      waiting.set('A.FIT', timerFit());
      await settleWatchTraces();
      expect(settled).toEqual(['A.FIT', 'A.FIT']);
      expect(log.slice(once)).toEqual(['settle A.FIT']);
    });

    it('sortie coupée en deux au téléphone : chacune reçoit celles de sa trace ; un passage de plus n\'écrit rien', async () => {
      const part = (from: number, to: number): string =>
        putSyncSession(folder, at(from), { seconds: to - from, record: { sport: 'running', source: 'enregistrement' } });
      const first = part(0, 40);
      const second = part(60, 100);
      const { started, settleWatchTraces } = await launch();
      await started;
      waiting.set('A.FIT', timerFit());
      await settleWatchTraces();
      expect(recordOf(first).intervals).toEqual([{ workout, laps: [lap('travail', 1, 3, 33), lap('repos', 1, 33, 40)] }]);
      expect(recordOf(second).intervals).toEqual([{ workout, laps: [lap('travail', 2, 60, 83)] }]);
      expect(settled).toEqual(['A.FIT']);
      log = [];
      waiting.set('A.FIT', timerFit());
      await settleWatchTraces();
      expect(log).toEqual(['settle A.FIT']);
    });

    it('la session qui a déjà les siennes les garde : rien d\'autre que la FC n\'y est écrit', async () => {
      const own = [{ workout: { reps: 1, workS: 40, restS: 0 }, laps: [lap('travail', 1, 20, 60)] }];
      const file = run({ intervals: own });
      const other = createSyncFolder();
      const twin = putSyncSession(other, at(0), { seconds: 100, record: { sport: 'running', source: 'enregistrement', intervals: own } });
      waiting.set('A.FIT', timerFit());
      const { started } = await launch();
      await started;
      expect(settled).toEqual(['A.FIT']);
      expect(recordOf(file).intervals).toEqual(own);
      expect(recordWrites(file)).toBe(1);
      expect(recordOf(file)).toMatchObject({ name: null, notes: null, analysis: readSyncRecord(other, twin)!.analysis });
    });

    it('écriture refusée, brouillon ouvert ou import en route : l\'attente reste, et la suite finit', async () => {
      const file = run();
      const { started, settleWatchTraces, state, store } = await launch();
      await started;
      const { sessionDraftStore } = await import('../sessionDraftStore');
      const base = savedEdits(state().sessions[0].record);
      sessionDraftStore.set(file, { base, edits: { ...base, activeThreshold: 9 } });
      waiting.set('A.FIT', timerFit());
      await settleWatchTraces();
      expect(settled).toEqual([]);
      sessionDraftStore.set(file, null);
      sessionWrites = 'refused';
      await settleWatchTraces();
      expect(settled).toEqual([]);
      expect(recordOf(file).intervals).toBeUndefined();
      sessionWrites = 'ok';
      store.setState({ importing: true });
      log = [];
      await settleWatchTraces();
      store.setState({ importing: false });
      expect(await tickUntil(() => settled.length > 0)).toBe(true);
      expect(settled).toEqual(['A.FIT']);
      expect(recordOf(file).intervals).toEqual(SERIES);
    });
  });

  it('un FIT illisible ne retient pas les autres', async () => {
    phoneSession(0, 100);
    waiting.set('A.FIT', new Uint8Array([1, 2, 3]));
    waiting.set('B.FIT', fit(10, 100));
    const { started } = await launch();
    await started;
    expect(settled).toEqual(['B.FIT']);
    expect([...waiting.keys()]).toEqual(['A.FIT']);
  });

  it('trace déjà rangée : soldée sans rien réécrire ; un second passage ne change rien', async () => {
    phoneSession(0, 100);
    folder.put(tracePath(10, 100), gpxOf(fit(10, 100)));
    waiting.set('A.FIT', fit(10, 100));
    const { started, settleWatchTraces } = await launch();
    await started;
    expect(settled).toEqual(['A.FIT']);
    // Le suivi seul, écrit une fois : la corbeille est parcourue.
    expect(log.filter((l) => l.includes('montre/'))).toEqual([`write ${WATCH_TRACE_LOG_PATH}`]);
    log = [];
    await settleWatchTraces();
    expect(log).toEqual([]);
  });

  it('branchement d\'une sortie déjà couverte : gardée en attente, puis rangée aussitôt ; dite gardée pour comparer', async () => {
    phoneSession(0, 100);
    const { started, state } = await launch();
    await started;
    plug({ 'A.FIT': fit(10, 100) });
    const { drainWatchPlug } = await import('./watchPlug');
    await drainWatchPlug();
    expect(await tickUntil(() => settled.length > 0)).toBe(true);
    expect(marks).toEqual(['A.FIT waiting']);
    expect(settled).toEqual(['A.FIT']);
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(gpxs()).toHaveLength(1);
    expect(state().incomingNotices.map((n) => n.text)).toEqual([KEPT_BESIDE]);
  });

  it.each([['toute la sortie', 100], ['arrêté tôt', 30]] as const)('partie à la même seconde que le téléphone (%s) : sa trace, sa FC et son vent sont pris ; rebranchée, rien de plus', async (_what, seconds) => {
    const analysis: SessionAnalysis = {
      windDeg: null, activeThreshold: null, referenceSpeedMs: 6, speedRange: null, effortThresholdMs: null, foil: null, pumping: null,
      waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 5,
    };
    const file = putSyncSession(folder, at(0), { seconds, record: { sport: 'wingfoil', source: 'enregistrement', name: 'Ma wing', analysis } });
    const phoneGpx = folder.text(sessionPath(file));
    const watchFit = fit(0, 100, [{ name: 'activite', num: 0, value: 9 }, { name: 'vent', num: 1, value: 240 }]);
    const { started, state, settleWatchTraces, withdrawWatchDuplicates } = await launch();
    await started;
    const { drainWatchPlug } = await import('./watchPlug');
    plug({ 'A.FIT': watchFit });
    await drainWatchPlug();
    await settleWatchTraces();
    expect(marks).toEqual(['A.FIT waiting']);
    expect(settled).toEqual(['A.FIT']);
    expect(traces()).toEqual([tracePath(0, 100)]);
    expect(readSyncRecord(folder, file)).toMatchObject({
      source: 'enregistrement', name: 'Ma wing', hrSource: { kind: 'montre' }, analysis: { windDeg: 240, windWatchDeg: 240, referenceSpeedMs: 6 },
    });
    expect(state().incomingNotices.map((n) => n.text)).toEqual([KEPT_BESIDE]);

    // La coquille ne réannonce pas un fichier traité ; son registre perdu, elle les réannonce tous.
    log = [];
    plug({ 'A.FIT': watchFit });
    await drainWatchPlug();
    await settleWatchTraces();
    expect(await withdrawWatchDuplicates()).toBe(0);
    await settleWatchTraces();
    expect(log.filter((l) => l !== 'settle A.FIT')).toEqual([]);
    expect(waiting.size).toBe(0);
    expect(traces()).toEqual([tracePath(0, 100)]);
    expect(gpxs()).toEqual([sessionPath(file)]);
    expect(folder.text(sessionPath(file))).toBe(phoneGpx);
  });

  it('rangement qui dure : il ne prend pas l\'import, une synchronisation part et la question d\'un branchement se pose', async () => {
    phoneSession(0, 100);
    waiting.set('A.FIT', fit(10, 100));
    let free = (): void => undefined;
    writeGate = new Promise<void>((resolve) => { free = resolve; });
    const { started, state } = await launch();
    await tickTurns(50);
    expect(waitingReads).toBe(1);
    expect(state().importing).toBe(false);
    plug({ 'B.FIT': fit(2000, 2100), 'C.FIT': fit(3000, 3100) });
    expect(await tickUntil(() => state().watchQuestion !== null, 300)).toBe(true);
    const { answerWatchQuestion, drainWatchPlug } = await import('./watchPlug');
    const handled = drainWatchPlug();
    answerWatchQuestion('ignore');
    await handled;
    expect(marks).toEqual(['B.FIT seen', 'C.FIT seen']);
    expect(settled).toEqual([]);
    free();
    await started;
    expect(settled).toEqual(['A.FIT']);
  });

  it('synchronisation en route : rangée sans l\'attendre, sans lui rendre la mémoire', async () => {
    phoneSession(0, 100);
    waiting.set('A.FIT', fit(10, 100));
    const { started, state } = await launch({ before: (s) => s.setState({ importing: true }) });
    await started;
    expect(settled).toEqual(['A.FIT']);
    expect(state().importing).toBe(true);
  });

  it.each(['readOnly', 'unavailable'] as const)('mémoire %s : rien d\'écrit, rien de soldé', async (kind) => {
    phoneSession(0, 100);
    await trashedImport(10, 100);
    waiting.set('A.FIT', fit(10, 100));
    opened = kind;
    const before = folder.paths();
    const { started } = await launch();
    await started;
    expect(settled).toEqual([]);
    expect(folder.paths()).toEqual(before);
  });
});

describe('montre arrivée avant le téléphone', () => {
  /** La montre importée d'abord, puis l'enregistrement du téléphone apporté par la synchronisation. */
  const watchFirst = async (watchFit = fit(10, 100), phones: [number, number][] = [[0, 100]]) => {
    // Une autre session du téléphone, sans rapport : la mémoire n'est pas vide.
    phoneSession(5000, 5100);
    const app = await launch();
    await app.started;
    plug({ 'A.FIT': watchFit });
    const { drainWatchPlug } = await import('./watchPlug');
    await drainWatchPlug();
    for (const [from, to] of phones) phoneSession(from, to);
    await app.library.refreshLibrary();
    await settle(app.library);
    log = [];
    return app;
  };

  it('la trace est rangée avant le retrait de la session, qui passe à la corbeille', async () => {
    const app = await watchFirst();
    const imported = app.library.readLibraryState().sessions.find((s) => s.record.source === 'import')!;
    const gpx = folder.text(sessionPath(imported.file));
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(folder.text(tracePath(10, 100))).toBe(gpx);
    expect(log.indexOf(`write ${tracePath(10, 100)}`)).toBeGreaterThanOrEqual(0);
    expect(log.indexOf(`write ${tracePath(10, 100)}`)).toBeLessThan(log.indexOf(`remove ${sessionPath(imported.file)}`));
    expect(gpxs()).not.toContain(sessionPath(imported.file));
    expect(trashEntries().map((e) => e.startMs)).toEqual([at(10)]);
  });

  it('les répétitions du timer (élément 355) : importées avec la session, puis reportées sur celle du téléphone avant le retrait', async () => {
    const app = await watchFirst(fit(10, 100, [{ name: 'activite', num: 0, value: 20 }, watchTimersField(at(20), [1, 30, 0])]));
    const intervals = [{ workout: { reps: 1, workS: 30, restS: 0 }, laps: [{ kind: 'travail', rep: 1, startMs: at(23), endMs: at(53), block: 0 }] }];
    const imported = app.library.readLibraryState().sessions.find((s) => s.record.source === 'import')!;
    expect(imported.record.intervals).toEqual(intervals);
    expect(readSyncRecord(folder, imported.file)!.intervals).toEqual(intervals);
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    const phone = gpxs().map((path) => path.replace('sessions/', '')).find((file) => readSyncRecord(folder, file)!.summary.startMs === at(0))!;
    expect(readSyncRecord(folder, phone)!.intervals).toEqual(intervals);
    const written = log.indexOf(`write ${sessionPath(phone.replace(/\.gpx$/, '.json'))}`);
    expect(written).toBeGreaterThanOrEqual(0);
    expect(written).toBeLessThan(log.indexOf(`remove ${sessionPath(imported.file)}`));
  });

  it.each<[string, [number, number][], [number, number, number][]]>([
    ['une session partie avant la montre : le premier travail entier', [[0, 100]], [[0, 3, 33]]],
    ['une sortie coupée en deux : chacune les siennes', [[0, 25], [30, 100]], [[0, 3, 25], [30, 30, 33]]],
  ])('répétitions bornées à la trace du téléphone, pas à celle de la montre : %s', async (_what, phones, expected) => {
    // Timer parti à 0 s, premier point de la montre à 10 s : la fiche de la montre commence à 10 s.
    const app = await watchFirst(fit(10, 100, [{ name: 'activite', num: 0, value: 20 }, watchTimersField(at(0), [1, 30, 0])]), phones);
    const spanOf = (file: string) => readSyncRecord(folder, file)!.intervals?.map(({ laps }) => laps.map((l) => [l.startMs, l.endMs]));
    const fileAt = (from: number) => app.state().sessions.find((s) => s.record.summary.startMs === at(from))!.file;
    expect(spanOf(fileAt(10))).toEqual([[[at(10), at(33)]]]);
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    for (const [start, from, to] of expected) expect(spanOf(fileAt(start))).toEqual([[[at(from), at(to)]]]);
    await app.watchTracesSettled();
    log = [];
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    await app.watchTracesSettled();
    expect(log).toEqual([]);
  });

  it('sortie coupée en deux, la seconde session du téléphone refuse l\'écriture, puis a un brouillon : celle de la montre reste, et la suite finit sans réécrire la première', async () => {
    const app = await watchFirst(fit(10, 100, [{ name: 'activite', num: 0, value: 20 }, watchTimersField(at(0), [2, 30, 20])]), [[0, 40], [45, 100]]);
    const fileAt = (from: number) => app.state().sessions.find((s) => s.record.summary.startMs === at(from))!.file;
    const recordPath = (file: string) => sessionPath(file.replace(/\.gpx$/, '.json'));
    // Celle que la montre recouvre le plus passe la première ; l'autre échoue.
    const [watch, first, second] = [fileAt(10), fileAt(45), fileAt(0)];
    const spans = (file: string) => readSyncRecord(folder, file)!.intervals?.map(({ laps }) => laps.map((l) => [l.startMs, l.endMs]));
    const firstSpans = [[[at(45), at(53)], [at(53), at(83)]]];
    const watchGpx = folder.text(sessionPath(watch));
    const watchKept = () => {
      expect(folder.text(sessionPath(watch))).toBe(watchGpx);
      expect(spans(watch)).toHaveLength(1);
      expect(trashEntries()).toEqual([]);
      expect(spans(first)).toEqual(firstSpans);
      expect(spans(second)).toBeUndefined();
    };

    refusedPath = recordPath(second);
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    watchKept();
    await app.watchTracesSettled();
    // Avant de compter, ce que la première reçoit d'ordinaire ensuite : son résumé refait en fond (`resummarize`), puis la FC.
    const { ensureRecordWritten, isWritePending } = await import('./recordWrites');
    expect(await tickUntil(() => isWritePending(first))).toBe(true);
    expect(await ensureRecordWritten(first)).toBe(true);
    await app.settleWatchTraces();
    expect(readSyncRecord(folder, first)!.hrSource).toBeDefined();
    const firstWrites = () => log.filter((l) => l === `write ${recordPath(first)}`).length;
    const firstText = folder.text(recordPath(first));
    log = [];

    refusedPath = null;
    const { sessionDraftStore } = await import('../sessionDraftStore');
    const base = savedEdits(app.state().sessions.find((s) => s.file === second)!.record);
    sessionDraftStore.set(second, { base, edits: { ...base, activeThreshold: 9 } });
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    expect(folder.text(sessionPath(watch))).toBe(watchGpx);
    expect(trashEntries()).toEqual([]);

    sessionDraftStore.set(second, null);
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(spans(second)).toEqual([[[at(3), at(33)], [at(33), at(40)]]]);
    expect(trashEntries().map((e) => e.startMs)).toEqual([at(10)]);
    expect(firstWrites()).toBe(0);
    expect(folder.text(recordPath(first))).toBe(firstText);
  });

  it('trace non écrite : la session reste, rien à la corbeille, et la synchronisation suivante recommence', async () => {
    const app = await watchFirst();
    writes = 'refused';
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    expect(gpxs()).toHaveLength(3);
    expect(trashEntries()).toEqual([]);
    expect(app.state().incomingNotices.map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    writes = 'ok';
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(gpxs()).toHaveLength(2);
  });
});

describe('les deux ordres d\'arrivée donnent le même résultat', () => {
  /** La montre court de 10 à 110 s. */
  const CASES: [string, [number, number][], boolean][] = [
    ['juste sous la moitié', [[0, 59]], true],
    ['juste à la moitié', [[0, 60]], false],
    ['deux enregistrements du téléphone à 30 % chacun', [[0, 40], [80, 130]], false],
    ['un seul à 30 %', [[0, 40]], true],
  ];
  const syncThen = async (app: Awaited<ReturnType<typeof launch>>): Promise<void> => {
    await app.library.refreshLibrary();
    await settle(app.library);
    await app.withdrawWatchDuplicates();
    await app.settleWatchTraces();
  };
  it.each(CASES.flatMap(([name, phones, kept]) => [[name, 'téléphone d\'abord', phones, kept], [name, 'montre d\'abord', phones, kept]] as const))('%s, %s', async (_name, order, phones, kept) => {
    phoneSession(5000, 5100);
    if (order === 'téléphone d\'abord') for (const [from, to] of phones) phoneSession(from, to);
    const app = await launch();
    await app.started;
    plug({ 'A.FIT': fit(10, 110) });
    const { drainWatchPlug } = await import('./watchPlug');
    await drainWatchPlug();
    await app.settleWatchTraces();
    if (order === 'montre d\'abord') for (const [from, to] of phones) phoneSession(from, to);
    else {
      expect(gpxs()).toHaveLength(1 + phones.length + (kept ? 1 : 0));
      expect(app.state().incomingNotices.map((n) => n.text)).toEqual([
        kept ? '1 session de la montre importée.' : KEPT_BESIDE,
      ]);
    }
    await syncThen(app);
    // Une seconde synchronisation n'y change rien.
    await syncThen(app);
    expect(gpxs()).toHaveLength(1 + phones.length + (kept ? 1 : 0));
    expect(app.state().sessions.filter((s) => s.record.source === 'import')).toHaveLength(kept ? 1 : 0);
    expect(traces()).toEqual(kept ? [] : [tracePath(10, 110)]);
    expect([...waiting.keys()]).toEqual([]);
  });
});

describe('reprise de la corbeille', () => {
  it('une fois : le GPX des sessions importées que le téléphone couvre ; les entrées restent', async () => {
    phoneSession(0, 100);
    const watch = await trashedImport(10, 100);
    await trashedImport(1000, 1100);
    await trashedImport(20, 90, 'enregistrement');
    const entries = trashEntries();
    const { started, settleWatchTraces } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(folder.text(tracePath(10, 100))).toBe(syncGpx(at(10), { seconds: 90 }));
    expect(trashEntries()).toEqual(entries);
    expect(folder.paths().some((p) => p.startsWith('corbeille/') && p.endsWith(watch))).toBe(true);
    expect(traceLog()).toEqual({ trashLeft: [], alone: {} });
    // Une session importée supprimée ensuite par l'utilisateur n'est pas prise pour une trace de la montre.
    await trashedImport(5, 95);
    log = [];
    await settleWatchTraces();
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(log).toEqual([]);
  });

  it('la même sortie en attente et à la corbeille : la distance de la montre, que seul le FIT dit, reste', async () => {
    phoneSession(0, 100);
    const file = await trashedImport(10, 100);
    const watch = buildFitActivity({
      points: Array.from({ length: 10 }, (_, i) => ({ timeMs: at(10 + i * 10), lat: 43.6 + i * 0.0003, lon: 3.8, speedMs: 3, hr: 140 })),
      sessions: [{ sport: 1, startMs: at(10), distanceM: 270.5 }],
    });
    // La session à la corbeille vient du même FIT, converti avant qu'on garde la distance.
    const trashed = folder.paths().find((p) => p.startsWith('corbeille/') && p.endsWith(file))!;
    const before = gpxOf(watch).split('\n').filter((line) => !line.includes('watchDistanceM')).join('\n');
    folder.put(trashed, before);
    waiting.set('A.FIT', watch);
    const { started } = await launch();
    await started;
    expect(folder.text(tracePath(10, 100))).toBe(gpxOf(watch));
    expect(watchDistanceOf(folder.text(tracePath(10, 100))!)).toBe(270.5);
    expect(traceLog()?.trashLeft).toEqual([]);
    expect(folder.text(trashed)).toBe(before);

    // L'inverse : la corbeille rangée d'abord, le FIT rebranché ensuite la complète.
    folder.put(tracePath(10, 100), before);
    waiting.set('A.FIT', watch);
    const again = await launch();
    await again.started;
    expect(folder.text(tracePath(10, 100))).toBe(gpxOf(watch));
  });

  it('une lecture ou une écriture en échec : le reste est rangé, et le parcours se refait', async () => {
    phoneSession(0, 100);
    phoneSession(1000, 1100);
    await trashedImport(10, 100);
    await trashedImport(1010, 1100);
    const gpx = folder.paths().find((p) => p.startsWith('corbeille/') && p.endsWith('montre-10.gpx'))!;
    brokenReads.add(gpx);
    const { started, settleWatchTraces } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(1010, 1100)]);
    expect(traceLog()?.trashLeft).toEqual([gpx.split('/')[1]]);
    brokenReads.clear();
    log = [];
    await settleWatchTraces();
    expect(traces()).toEqual([tracePath(10, 100), tracePath(1010, 1100)]);
    // Ce qui l'était déjà n'est pas recopié.
    expect(log).toEqual([`write ${tracePath(10, 100)}`, `write ${WATCH_TRACE_LOG_PATH}`]);
    expect(traceLog()?.trashLeft).toEqual([]);
  });

  /** Fiche d'une session de la corbeille. */
  const trashedRecord = (from: number): string => folder.paths().find((p) => p.startsWith('corbeille/') && p.endsWith(`montre-${from}.json`))!;

  it('une fiche de la corbeille pas lue : retentée au lancement suivant', async () => {
    phoneSession(0, 100);
    await trashedImport(10, 100);
    brokenReads.add(trashedRecord(10));
    await (await launch()).started;
    expect(traces()).toEqual([]);
    brokenReads.clear();
    await (await launch()).started;
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(traceLog()?.trashLeft).toEqual([]);
  });

  it('une fiche définitivement illisible : elle seule est relue à chaque passage, sans rien écrire, jusqu\'à ce qu\'elle quitte la corbeille', async () => {
    phoneSession(0, 100);
    await trashedImport(10, 100);
    await trashedImport(20, 95);
    const damaged = trashedRecord(20);
    folder.put(damaged, '{abîmé');
    await (await launch()).started;
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(traceLog()?.trashLeft).toEqual([damaged.split('/')[1]]);
    const again = await launch();
    await again.started;
    reads = [];
    await again.settleWatchTraces();
    expect(reads.filter((p) => p.startsWith('corbeille/') && p !== TRASH_INDEX_PATH)).toEqual([damaged]);
    expect(log).toEqual([]);
    folder.put(TRASH_INDEX_PATH, serializeTrashIndex(trashEntries().filter((e) => e.dir !== damaged.split('/')[1])));
    await again.settleWatchTraces();
    expect(traceLog()?.trashLeft).toEqual([]);
  });

  it.each(['fiche illisible', 'fiche pas lue', 'trace illisible'])('session du téléphone à la %s : la sortie de la montre n\'est pas tenue pour seule, elle est reprise plus tard', async (trouble) => {
    phoneSession(5000, 5100);
    const file = phoneSession(0, 100);
    await trashedImport(10, 100);
    const record = sessionPath(file.replace(/\.gpx$/, '.json'));
    const kept = { [record]: folder.text(record)!, [sessionPath(file)]: folder.text(sessionPath(file))! };
    if (trouble === 'fiche illisible') folder.put(record, '{abîmé');
    if (trouble === 'fiche pas lue') brokenReads.add(record);
    if (trouble === 'trace illisible') {
      folder.drop(record);
      folder.put(sessionPath(file), '<gpx>abîmé');
    }
    await (await launch()).started;
    expect(traces()).toEqual([]);
    expect(traceLog()?.trashLeft).toHaveLength(1);
    brokenReads.clear();
    for (const [path, text] of Object.entries(kept)) folder.put(path, text);
    await (await launch()).started;
    expect(traces()).toEqual([tracePath(10, 100)]);
    expect(traceLog()?.trashLeft).toEqual([]);
  });

  it.each([true, false])('corbeille vide (mémoire garnie : %s) : reprise faite quand même, un GPX supprimé plus tard n\'est pas pris pour la montre', async (filled) => {
    if (filled) phoneSession(0, 100);
    await (await launch()).started;
    expect(traceLog()).toEqual({ trashLeft: [], alone: {} });
    expect(traces()).toEqual([]);
    if (!filled) phoneSession(0, 100);
    await trashedImport(10, 100, 'import', 0);
    await (await launch()).started;
    expect(traces()).toEqual([]);
  });

  it('un GPX supprimé alors que la reprise n\'est pas finie n\'en fait pas partie', async () => {
    phoneSession(0, 100);
    phoneSession(1000, 1100);
    await trashedImport(10, 100);
    brokenReads.add(trashedRecord(10));
    await (await launch()).started;
    await trashedImport(1010, 1100, 'import', 0);
    brokenReads.clear();
    await (await launch()).started;
    expect(traces()).toEqual([tracePath(10, 100)]);
  });

  it.each(['illisible', 'à l\'index disparu'])('corbeille %s : rien n\'est tenu pour fait, la reprise se fait quand elle se lit', async (trouble) => {
    phoneSession(0, 100);
    await trashedImport(10, 100);
    const index = folder.text(TRASH_INDEX_PATH)!;
    // Index disparu : la purge de l'ouverture le refait depuis ses sous-dossiers ; ici elle n'y arrive pas.
    if (trouble === 'illisible') folder.put(TRASH_INDEX_PATH, '{abîmé');
    else {
      folder.drop(TRASH_INDEX_PATH);
      writes = 'noTrash';
    }
    await (await launch()).started;
    expect(folder.paths().some((p) => p.startsWith('montre/'))).toBe(false);
    writes = 'ok';
    folder.put(TRASH_INDEX_PATH, index);
    await (await launch()).started;
    expect(traces()).toEqual([tracePath(10, 100)]);
  });
});

describe('jamais une session', () => {
  it('ni à la relecture de la mémoire, ni en important une copie du dossier entier', async () => {
    phoneSession(0, 100);
    folder.put(tracePath(1010, 1100), syncGpx(at(1010), { seconds: 90 }));
    const { started, library } = await launch();
    await started;
    await library.refreshLibrary();
    await settle(library);
    expect(library.readLibraryState().sessions).toHaveLength(1);
    // « Ajouter les sessions d'un dossier » : tri par extension, sans rien savoir de `montre/`, comme un ancien programme.
    const copy = new File([syncGpx(at(1010), { seconds: 90 })], watchTraceName({ startMs: at(1010), endMs: at(1100) }));
    Object.defineProperty(copy, 'webkitRelativePath', { value: `Tracker/${tracePath(1010, 1100)}` });
    expect(await library.importFiles([copy])).toMatchObject({ added: [], failed: [] });
    expect(gpxs()).toHaveLength(1);
  });
});

describe('purge', () => {
  const OLD = Date.now() - 31 * DAY;
  const putLog = (alone: Record<string, number>): void => folder.put(WATCH_TRACE_LOG_PATH, serializeWatchTraceLog({ trashLeft: [], alone }));
  const name = (from: number, to: number) => watchTraceName({ startMs: at(from), endMs: at(to) });

  it('sans session depuis plus de 30 jours : effacée ; seule depuis peu : notée ; recouverte : gardée', async () => {
    phoneSession(0, 100);
    for (const [from, to] of [[10, 100], [1000, 1100], [2000, 2100]]) folder.put(tracePath(from, to), syncGpx(at(from), { seconds: to - from }));
    putLog({ [name(1000, 1100)]: OLD, [name(10, 100)]: OLD });
    const { started } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(10, 100), tracePath(2000, 2100)]);
    expect(Object.keys(traceLog()!.alone)).toEqual([name(2000, 2100)]);
    expect(gpxs()).toHaveLength(1);
  });

  it('une session à la corbeille la garde encore', async () => {
    phoneSession(0, 100);
    await trashedImport(1000, 1100, 'enregistrement');
    folder.put(tracePath(1010, 1100), syncGpx(at(1010), { seconds: 90 }));
    putLog({ [name(1010, 1100)]: OLD });
    const { started } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(1010, 1100)]);
    expect(traceLog()!.alone).toEqual({});
  });

  it.each(['corbeille illisible', 'fiche de la corbeille illisible', 'mémoire sans session', 'suivi d\'une version plus récente'])('%s : dans le doute, rien n\'est effacé', async (doubt) => {
    if (doubt !== 'mémoire sans session') phoneSession(0, 100);
    folder.put(tracePath(1010, 1100), syncGpx(at(1010), { seconds: 90 }));
    putLog({ [name(1010, 1100)]: OLD });
    if (doubt === 'corbeille illisible') folder.put(TRASH_INDEX_PATH, '{abîmé');
    if (doubt === 'fiche de la corbeille illisible') {
      await trashedImport(3000, 3100);
      brokenReads.add(folder.paths().find((p) => p.startsWith('corbeille/') && p.endsWith('montre-3000.json'))!);
    }
    if (doubt === 'suivi d\'une version plus récente') folder.put(WATCH_TRACE_LOG_PATH, folder.text(WATCH_TRACE_LOG_PATH)!.replace('"version": 1', '"version": 9'));
    const suivi = folder.text(WATCH_TRACE_LOG_PATH);
    const { started } = await launch();
    await started;
    expect(traces()).toEqual([tracePath(1010, 1100)]);
    expect(folder.text(WATCH_TRACE_LOG_PATH)).toBe(suivi);
  });
});
