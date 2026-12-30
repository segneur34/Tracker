import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitToGpx } from '../../library/fitToGpx';
import { sessionPath } from '../../library/folderLayout';
import { EMPTY_NOTES } from '../../library/notes';
import { recordFileName, type SessionAnalysis, type SessionRecord } from '../../library/record';
import { savedEdits } from '../../library/sessionEdits';
import { TRASH_INDEX_PATH, parseTrashIndex, trashFilePath } from '../../library/trash';
import { watchTraceName, watchTracePath } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { WaitingWatchFile, WatchAnnounce, WatchCablePort } from '../../platform/watchCable';
import { buildFitActivity, watchTimersField, type FitSessionDeveloperSpec } from '../../test/fit.fixture';
import { settle, tickTurns, tickUntil, trackTestTimers } from '../../test/library.fixture';
import { deleteSyncSession, putSyncSession, readSyncRecord, syncMemoryFolder, syncSessionFiles, type SyncFolder } from '../../test/syncFolder.fixture';

/**
 * « Prendre celle de la montre » (lot 341), sur un faux dossier du disque et un faux pont : quand c'est proposé, ce qui
 * passe, l'ordre des écritures, et la session du téléphone qui reste à chaque échec.
 */

/** Il y a deux jours, à la seconde : la liste des sessions de la montre oublie celles de plus de 60 jours. */
const T0 = Math.floor((Date.now() - 2 * 86_400_000) / 1000) * 1000;
const at = (s: number): number => T0 + s * 1000;
const PHONE_S = 3600;
const KEPT_BESIDE = '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.';

let folder: SyncFolder;
/** Écritures et retraits du dossier, dans l'ordre. */
let log: string[] = [];
/** Appelé avant chaque écriture d'un texte : peut lever, ou rendre un autre texte à ranger. */
let onWrite: (path: string, text: string) => string | void = () => undefined;

const memory = (): MemoryFolder => ({
  ...folder,
  writeText: async (path, text) => {
    const cut = onWrite(path, text);
    log.push(`write ${path}`);
    await folder.writeText(path, cut ?? text);
  },
  remove: async (path) => {
    log.push(`remove ${path}`);
    await folder.remove(path);
  },
});

let announce: WatchAnnounce | null = null;
const copies = new Map<string, Uint8Array>();
const waiting = new Map<string, Uint8Array>();
const port: WatchCablePort = {
  pending: async () => announce,
  subscribe: () => undefined,
  read: async (name) => copies.get(name)!,
  mark: async (names, mark) => {
    if (mark === 'waiting') for (const name of names) waiting.set(name, copies.get(name)!);
    announce = null;
    return names.length;
  },
  reread: async () => ({ kind: 'absent' }),
  waiting: async () => [...waiting].map(([name, bytes]): WaitingWatchFile => ({ watch: 'Montre', name, size: bytes.length })),
  readWaiting: async ({ name }) => waiting.get(name)!,
  settleWaiting: async ({ name }) => void waiting.delete(name),
};

/** Un FIT de `from` à `to` secondes après T0, un point toutes les 10 s, du sport `sport` (1 course). */
const fit = (from: number, to: number, sessionDeveloper?: FitSessionDeveloperSpec[], sport = 1): Uint8Array => buildFitActivity({
  points: Array.from({ length: (to - from) / 10 + 1 }, (_, i) => ({ timeMs: at(from + i * 10), lat: 43.6 + i * 0.0003, lon: 3.8, speedMs: 3, hr: 140 })),
  sessionSports: [sport],
  ...(sessionDeveloper ? { sessionDeveloper } : {}),
});
const gpxOf = (bytes: Uint8Array): string => {
  const fitted = fitToGpx(bytes);
  if (fitted.kind !== 'session') throw new Error('pas une session');
  return fitted.gpx;
};
const spanAt = (from: number, to: number) => ({ startMs: at(from), endMs: at(to) });
const tracePath = (from: number, to: number): string => watchTracePath(watchTraceName(spanAt(from, to)));
const phoneSession = (from: number, to: number, record: Partial<SessionRecord> = {}, imuBytes?: number): string =>
  putSyncSession(folder, at(from), { seconds: to - from, record: { sport: 'running', source: 'enregistrement', ...record }, imuBytes });
const trashed = (): (number | null)[] => parseTrashIndex(folder.text(TRASH_INDEX_PATH)).entries.map((e) => e.startMs);

const plug = async (name: string, bytes: Uint8Array): Promise<void> => {
  copies.clear();
  copies.set(name, bytes);
  announce = { id: Math.random(), watch: 'Montre', files: [{ name, size: bytes.length }], error: null };
  const { drainWatchPlug } = await import('./watchPlug');
  await drainWatchPlug();
};

const launch = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: memory() }),
    pendingFolder: () => null,
  }));
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  await library.startWatchPlug(port);
  const store = await import('./store');
  const { settleWatchTraces } = await import('./watchTraces');
  const { withdrawWatchDuplicates } = await import('./watchDuplicates');
  const { sessionDraftStore } = await import('../sessionDraftStore');
  const state = () => library.readLibraryState();
  return {
    library, store, settleWatchTraces, withdrawWatchDuplicates, sessionDraftStore, state,
    notices: () => state().incomingNotices,
    refresh: async () => {
      await library.refreshLibrary();
      await settle(library);
    },
  };
};
type App = Awaited<ReturnType<typeof launch>>;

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
  folder = syncMemoryFolder();
  log = [];
  onWrite = () => undefined;
  announce = null;
  copies.clear();
  waiting.clear();
  stopTimers = trackTestTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  stopTimers();
  vi.doUnmock('../../platform/memoryFolder');
});

/** Le téléphone de 0 à 1 h, la montre de 10 s à `to`, sa trace rangée ; rien n'est encore pris. */
const phoneThenWatch = async (to: number, record: Partial<SessionRecord> = {}): Promise<App & { phone: string }> => {
  const phone = phoneSession(0, PHONE_S, record);
  const app = await launch();
  await plug('A.FIT', fit(10, to));
  await app.settleWatchTraces();
  log = [];
  return { ...app, phone };
};
const LONG = PHONE_S + 1200;
/** Ce qui doit être vrai après tout échec avant le retrait : la session du téléphone entière, rien à la corbeille. */
const phoneUntouched = (phone: string, before: string | null): void => {
  expect(folder.text(sessionPath(phone))).toBe(before);
  expect(folder.text(sessionPath(recordFileName(phone)))).not.toBeNull();
  expect(trashed()).toEqual([]);
};

describe('proposée', () => {
  it.each([[9, false], [11, true]])('au branchement, la montre a %i min de plus : %s', async (minutes, offered) => {
    const to = PHONE_S + minutes * 60;
    const { notices } = await phoneThenWatch(to);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].text).toBe(offered ? `${KEPT_BESIDE} La montre a 11 min de plus que le téléphone.` : KEPT_BESIDE);
    expect(notices()[0].takeWatch).toEqual(offered ? spanAt(10, to) : undefined);
  });

  it('au retrait, la montre lue avant le téléphone', async () => {
    const app = await launch();
    await plug('A.FIT', fit(10, LONG));
    phoneSession(0, PHONE_S);
    await app.refresh();
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(app.notices().at(-1)).toMatchObject({
      text: '1 session de la montre était déjà enregistrée par le téléphone : retirée, elle reste 30 jours dans la corbeille. La montre a 20 min de plus que le téléphone.',
      takeWatch: spanAt(10, LONG),
    });
  });
});

describe('échange', () => {
  const ANALYSIS: SessionAnalysis = {
    windDeg: 210, activeThreshold: 9, referenceSpeedMs: 6, speedRange: null, effortThresholdMs: null, foil: true, pumping: null,
    waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: at(100),
  };
  const SAID: Partial<SessionRecord> = {
    sport: 'wingfoil', name: 'Sortie du phare', notes: { ...EMPTY_NOTES, comment: 'Mer plate', gear: null, savedAt: at(100) }, analysis: ANALYSIS,
    marks: [{ timeMs: at(600), lat: 43.6, lon: 3.8, label: 'Bouée' }],
    intervals: [{ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail', rep: 1, startMs: at(60), endMs: at(120) }] }] as unknown as SessionRecord['intervals'],
  };

  it('la session de la montre, garnie de la saisie, est écrite et relue avant que celle du téléphone parte à la corbeille', async () => {
    const { library, phone, state, notices } = await phoneThenWatch(LONG, SAID);
    const span = spanAt(10, LONG);
    expect(await library.watchTakeRequest(span)).toContain('Le nom, les notes, le vent, les repères et les séances passent sur elle.');
    const file = await library.takeWatchSession(span);
    expect(file).not.toBeNull();
    expect(state().sessions.map((s) => s.file)).toEqual([file]);
    expect(folder.text(sessionPath(file!))).toBe(folder.text(tracePath(10, LONG)));
    const kept = readSyncRecord(folder, file!)!;
    expect(kept).toMatchObject({
      source: 'import', hrDevice: 'montre', sport: 'wingfoil', name: 'Sortie du phare', notes: { comment: 'Mer plate' }, marks: SAID.marks, intervals: SAID.intervals,
      analysis: { windDeg: 210, foil: true, activeThreshold: null, referenceSpeedMs: null },
    });
    expect(trashed()).toEqual([at(0)]);
    const gone = log.indexOf(`remove ${sessionPath(phone)}`);
    expect(gone).toBeGreaterThan(0);
    expect(log.lastIndexOf(`write ${sessionPath(recordFileName(file!))}`, gone)).toBeGreaterThan(log.indexOf(`write ${sessionPath(file!)}`));
    expect(state().importing).toBe(false);
    expect(notices()).toEqual([]);
    // La trace reste rangée, tenue par la nouvelle session.
    expect(folder.text(tracePath(10, LONG))).not.toBeNull();
  });

  it('les répétitions du fichier de la montre, entières, prennent la place du même timer au téléphone, dont l\'autre séance reste (élément 355)', async () => {
    const cut = { workout: { reps: 2, workS: 300, restS: 60 }, laps: [{ kind: 'travail', rep: 1, startMs: at(PHONE_S - 297), endMs: at(PHONE_S), block: 0 }] };
    phoneSession(0, PHONE_S, { ...SAID, intervals: [...SAID.intervals!, cut] as unknown as SessionRecord['intervals'] });
    const app = await launch();
    // Un timer parti 5 min avant que le téléphone s'éteigne : lui seul n'en aurait que le début.
    await plug('A.FIT', fit(10, LONG, [{ name: 'activite', num: 0, value: 9 }, watchTimersField(at(PHONE_S - 300), [2, 300, 60])]));
    await app.settleWatchTraces();
    const file = await app.library.takeWatchSession(spanAt(10, LONG));
    expect(readSyncRecord(folder, file!)!.intervals).toEqual([...SAID.intervals!, {
      workout: { reps: 2, workS: 300, restS: 60 },
      laps: [[3, 303], [303, 363], [363, 663]].map(([from, to], k) => (
        { kind: k === 1 ? 'repos' : 'travail', rep: k === 2 ? 2 : 1, startMs: at(PHONE_S - 300 + from), endMs: at(PHONE_S - 300 + to), block: 0 }
      )),
    }]);
    expect(trashed()).toEqual([at(0)]);
  });

  it('demandée avant que la trace soit rangée : l\'échange attend le rangement', async () => {
    phoneSession(0, PHONE_S);
    const app = await launch();
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const readWaiting = port.readWaiting;
    port.readWaiting = async (file) => {
      await gate;
      return readWaiting(file);
    };
    try {
      await plug('A.FIT', fit(10, LONG));
      const taking = app.library.takeWatchSession(spanAt(10, LONG));
      await tickTurns(20);
      expect(folder.text(tracePath(10, LONG))).toBeNull();
      open();
      expect(await taking).not.toBeNull();
      expect(trashed()).toEqual([at(0)]);
    } finally {
      port.readWaiting = readWaiting;
    }
  });

  it('sortie coupée en deux au téléphone : les deux partent, leurs repères se rejoignent', async () => {
    const mark = (s: number, label: string) => ({ timeMs: at(s), lat: 43.6, lon: 3.8, label });
    phoneSession(0, 1500, { name: 'Première moitié', marks: [mark(100, 'Un')] });
    phoneSession(1700, PHONE_S, { marks: [mark(2000, 'Deux')] });
    const app = await launch();
    await plug('A.FIT', fit(10, LONG));
    await app.settleWatchTraces();
    const file = await app.library.takeWatchSession(spanAt(10, LONG));
    expect(app.state().sessions.map((s) => s.file)).toEqual([file]);
    expect(readSyncRecord(folder, file!)).toMatchObject({ name: 'Première moitié', marks: [{ label: 'Un' }, { label: 'Deux' }] });
    expect(trashed().sort()).toEqual([at(0), at(1700)]);
  });

  it('fiche périmée à la corbeille : celle du téléphone l\'emporte, au moment de l\'échange et une fois la corbeille réglée', async () => {
    const app = await launch();
    await plug('A.FIT', fit(10, LONG));
    app.library.updateSessionRecord(app.state().sessions[0].file, { name: 'Vieux nom', activityId: 'a-marche' });
    phoneSession(0, PHONE_S, { name: 'Sortie du phare', activityId: 'a-trail' });
    await app.refresh();
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(trashed()).toEqual([at(10)]);
    const file = await app.library.takeWatchSession(spanAt(10, LONG));
    expect(readSyncRecord(folder, file!)).toMatchObject({ name: 'Sortie du phare', activityId: 'a-trail' });
    await app.refresh();
    expect(await tickUntil(() => trashed().length === 1)).toBe(true);
    expect(trashed()).toEqual([at(0)]);
    expect(readSyncRecord(folder, file!)).toMatchObject({ name: 'Sortie du phare', activityId: 'a-trail' });
  });

  it('nom de la montre reporté, puis effacé sur celle du téléphone : la corbeille ne le ramène pas, et le garde', async () => {
    const app = await launch();
    await plug('A.FIT', fit(10, LONG));
    app.library.updateSessionRecord(app.state().sessions[0].file, { name: 'Vieux nom' });
    const phone = phoneSession(0, PHONE_S);
    await app.refresh();
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    expect(readSyncRecord(folder, phone)).toMatchObject({ name: 'Vieux nom' });
    app.library.updateSessionRecord(phone, { name: null });
    const file = await app.library.takeWatchSession(spanAt(10, LONG));
    expect(readSyncRecord(folder, file!)!.name).toBeNull();
    await app.refresh();
    await app.refresh();
    expect(readSyncRecord(folder, file!)!.name).toBeNull();
    expect(trashed().sort()).toEqual([at(0), at(10)]);
  });
});

describe('échec : la session du téléphone reste, et c\'est dit', () => {
  const span = spanAt(10, LONG);
  const failed = async (app: App & { phone: string }, sessions: number, said: RegExp): Promise<void> => {
    const before = folder.text(sessionPath(app.phone));
    expect(await app.library.takeWatchSession(span)).toBeNull();
    phoneUntouched(app.phone, before);
    expect(app.state().sessions).toHaveLength(sessions);
    expect(app.state().sessions.some((s) => s.file === app.phone)).toBe(true);
    expect(app.notices().at(-1)).toMatchObject({ text: expect.stringMatching(said) as string, trouble: true });
    expect(app.state().importing).toBe(false);
  };

  it('brouillon ouvert : rien n\'est demandé ni fait ; refermé, l\'échange se fait', async () => {
    const app = await phoneThenWatch(LONG);
    const base = savedEdits(app.state().sessions[0].record);
    app.sessionDraftStore.set(app.phone, { base, edits: { ...base, windDeg: 90 } });
    expect(await app.library.watchTakeRequest(span)).toBeNull();
    await failed(app, 1, /changements non enregistrés/);
    expect(log).toEqual([]);
    app.sessionDraftStore.set(app.phone, null);
    expect(await app.library.takeWatchSession(span)).not.toBeNull();
    expect(app.notices()).toEqual([]);
  });

  it('trace disparue, coupée, ou d\'ailleurs : rien n\'est écrit', async () => {
    const app = await phoneThenWatch(LONG);
    const path = tracePath(10, LONG);
    const whole = folder.text(path)!;
    folder.put(path, whole.slice(0, whole.length / 2));
    await failed(app, 1, /la trace de la montre manque/);
    folder.put(path, whole.replace('creator="Tracker"', 'creator="Ailleurs"'));
    await failed(app, 1, /ne vient pas sûrement d'une montre/);
    folder.drop(path);
    await failed(app, 1, /la trace de la montre manque/);
    expect(log.filter((l) => l.includes('sessions/'))).toEqual([]);
  });

  it.each([['le GPX', /\.gpx$/], ['la fiche', /\.json$/]])('%s de la nouvelle session refusé : elle n\'entre pas, rien n\'en reste ; un nouvel essai réussit', async (_what, refused) => {
    const app = await phoneThenWatch(LONG);
    onWrite = (path) => {
      if (path.startsWith('sessions/') && refused.test(path)) throw new Error('disque plein');
    };
    await failed(app, 1, /n'a pas pu être rangée \(disque plein\) : celle du téléphone reste\./);
    expect(await syncSessionFiles(folder)).toEqual([app.phone]);
    expect(app.library.watchOfferNow(span)).not.toBeNull();
    onWrite = () => undefined;
    expect(await app.library.takeWatchSession(span)).not.toBeNull();
  });

  it('GPX relu différent de celui écrit : les deux restent', async () => {
    const app = await phoneThenWatch(LONG);
    onWrite = (path, text) => (path.startsWith('sessions/') && path.endsWith('.gpx') ? text.slice(0, 2000) : undefined);
    await failed(app, 2, /n'a pas pu être vérifiée : celle du téléphone reste aussi\./);
  });

  it('saisie impossible à écrire sur la nouvelle : les deux restent, et aucune synchronisation n\'en retire', async () => {
    const app = await phoneThenWatch(LONG, { name: 'Sortie du phare' });
    let records = 0;
    onWrite = (path) => {
      // La première écriture est celle de l'ajout, la suivante porte la saisie.
      if (path.startsWith('sessions/') && path.endsWith('.json') && ++records > 1) throw new Error('disque plein');
    };
    await failed(app, 2, /ce que vous avez saisi n'a pas pu y être reporté/);
    expect(app.notices().at(-1)?.file).toBe(app.state().sessions.find((s) => s.file !== app.phone)?.file);
    onWrite = () => undefined;
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    expect(app.state().sessions).toHaveLength(2);
  });

  it('corbeille qui refuse la copie : les deux restent', async () => {
    const app = await phoneThenWatch(LONG);
    onWrite = (path) => {
      if (path === TRASH_INDEX_PATH) throw new Error('disque plein');
    };
    await failed(app, 2, /n'a pas pu être retirée : elle reste aussi\./);
  });

  it('nom changé sur celle du téléphone pendant l\'échange : elle reste', async () => {
    const app = await phoneThenWatch(LONG, { name: 'Sortie du phare' });
    let records = 0;
    onWrite = (path) => {
      if (path.startsWith('sessions/') && path.endsWith('.json') && ++records === 2) app.library.updateSessionRecord(app.phone, { name: 'Changé entre-temps' });
    };
    await failed(app, 2, /n'a pas pu être retirée/);
    expect(app.library.librarySession(app.phone)?.record.name).toBe('Changé entre-temps');
  });

  it('session de la montre déjà revenue dans la mémoire : rien à échanger', async () => {
    const app = await phoneThenWatch(LONG);
    putSyncSession(folder, at(10), { seconds: 60, record: { sport: 'running', source: 'import' } });
    await app.refresh();
    await failed(app, 2, /^Rien n'a changé : la session de la montre est déjà dans la mémoire/);
  });
});

describe('ensuite', () => {
  /** L'échange fait, la montre d'abord ou le téléphone d'abord. */
  const taken = async () => {
    const app = await phoneThenWatch(LONG);
    const file = (await app.library.takeWatchSession(spanAt(10, LONG)))!;
    expect(file).not.toBeNull();
    return { ...app, file };
  };

  it('ni la synchronisation suivante ni le passage des traces ne la retirent, ne la proposent ni n\'y posent la FC', async () => {
    const app = await taken();
    const record = folder.text(sessionPath(recordFileName(app.file)));
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    await app.settleWatchTraces();
    expect(app.state().sessions.map((s) => s.file)).toEqual([app.file]);
    expect(folder.text(sessionPath(recordFileName(app.file)))).toBe(record);
    expect(app.library.watchOfferNow(spanAt(10, LONG))).toBeNull();
    expect(app.notices()).toEqual([]);
  });

  it('montre rebranchée : la même sortie est déjà là, sans bruit', async () => {
    const app = await taken();
    await plug('A.FIT', fit(10, LONG));
    await app.settleWatchTraces();
    expect(app.state().sessions.map((s) => s.file)).toEqual([app.file]);
    expect(app.notices()).toEqual([]);
    expect(waiting.size).toBe(0);
  });

  it('session du téléphone restaurée : les deux restent, rien ne se retire seul', async () => {
    const app = await taken();
    const entry = app.library.trashStore.get().entries.find((e) => e.startMs === at(0))!;
    await app.library.restoreFromTrash(entry);
    await settle(app.library);
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    await app.settleWatchTraces();
    expect(app.state().sessions.map((s) => s.file).sort()).toEqual([app.phone, app.file].sort());
    expect(app.notices()).toEqual([]);
  });

  it('synchronisée avec le téléphone : il reçoit celle de la montre et la sienne part ; une seconde fois, rien', async () => {
    const phoneFolder = syncMemoryFolder({ phone: true, clockMs: 1_800_000_417_000, cable: true });
    const { executeSync } = await import('./sync');
    // Cinq autres sorties : un retrait sur six ne demande pas de confirmation.
    for (let k = 1; k <= 5; k++) phoneSession(20_000 * k, 20_000 * k + 60);
    const app = await phoneThenWatch(LONG);
    let ids = 0;
    const sync = () => executeSync(folder, phoneFolder, { newFolderId: () => `dossier-prise-${++ids}` });
    expect((await sync()).complete).toBe(true);
    expect(await syncSessionFiles(phoneFolder)).toContain(app.phone);
    const file = (await app.library.takeWatchSession(spanAt(10, LONG)))!;
    expect((await sync()).complete).toBe(true);
    expect(await syncSessionFiles(phoneFolder)).toContain(file);
    expect(await syncSessionFiles(phoneFolder)).not.toContain(app.phone);
    await app.refresh();
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    expect((await sync()).plan?.items.flatMap((i) => i.ops)).toEqual([]);
    expect(await syncSessionFiles(folder)).toEqual(await syncSessionFiles(phoneFolder));
    expect(await syncSessionFiles(folder)).toHaveLength(6);
  });

  it('la même trace, prise après un retrait puis synchronisée : ce que la corbeille retenait ne la fait pas repartir', async () => {
    const phoneFolder = syncMemoryFolder({ phone: true, clockMs: 1_800_000_417_000, cable: true });
    const { executeSync } = await import('./sync');
    for (let k = 1; k <= 5; k++) phoneSession(20_000 * k, 20_000 * k + 60);
    const app = await launch();
    let ids = 0;
    const sync = () => executeSync(folder, phoneFolder, { newFolderId: () => `dossier-prise-${++ids}` });
    // La montre d'abord, envoyée au téléphone ; puis l'enregistrement du téléphone arrive, et la sienne est retirée des deux côtés.
    await plug('A.FIT', fit(10, LONG));
    expect((await sync()).complete).toBe(true);
    putSyncSession(phoneFolder, at(0), { seconds: PHONE_S, record: { sport: 'running', source: 'enregistrement' } });
    await sync();
    await app.refresh();
    expect(await app.withdrawWatchDuplicates()).toBe(1);
    // Le passage des traces pose la FC de la montre dans la fiche du téléphone : `executeSync`, sans verrou ici, le croiserait.
    await app.settleWatchTraces();
    expect((await sync()).complete).toBe(true);
    expect(await syncSessionFiles(phoneFolder)).toHaveLength(6);
    const file = (await app.library.takeWatchSession(spanAt(10, LONG)))!;
    expect(file).not.toBeNull();
    for (let pass = 0; pass < 2; pass++) {
      expect((await sync()).complete).toBe(true);
      await app.refresh();
      expect(await app.withdrawWatchDuplicates()).toBe(0);
      expect(await syncSessionFiles(folder)).toHaveLength(6);
      expect(await syncSessionFiles(folder)).toContain(file);
      expect(await syncSessionFiles(phoneFolder)).toEqual(await syncSessionFiles(folder));
    }
  });
});

/**
 * « Synchroniser » lit la montre avant le téléphone (lot 377) : sa session est importée, puis le téléphone apporte la
 * sienne, partie à la même seconde. Par la vraie synchronisation des deux dossiers.
 */
describe('montre lue avant le téléphone, parties à la même seconde', () => {
  const ANALYSIS_NONE: SessionAnalysis = {
    windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, pumping: null,
    waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 5,
  };
  const windFit = (from = 0): Uint8Array => fit(from, LONG, [{ name: 'activite', num: 0, value: 9 }, { name: 'vent', num: 1, value: 240 }]);
  /** Le téléphone part à 0 s ; la montre, à `from`. */
  const watchThenPhone = async (record: Partial<SessionRecord> = {}, seconds = PHONE_S, from = 0) => {
    const phoneFolder = syncMemoryFolder({ phone: true, clockMs: 1_800_000_417_000, cable: true });
    for (let k = 1; k <= 5; k++) phoneSession(20_000 * k, 20_000 * k + 60);
    const app = await launch();
    const { synchronizePhone } = await import('./sync');
    let ids = 0;
    const pass = async () => {
      const outcome = await synchronizePhone(phoneFolder, { newFolderId: () => `dossier-meme-${++ids}` });
      await settle(app.library);
      return outcome;
    };
    // Une première fois sans la sortie : la paire est connue, comme au quotidien.
    expect((await pass()).complete).toBe(true);
    await plug('A.FIT', windFit(from));
    const watch = app.state().sessions.find((s) => s.record.summary.startMs === at(from))!.file;
    const phone = putSyncSession(phoneFolder, at(0), { seconds, imuBytes: 40, record: { sport: 'wingfoil', source: 'enregistrement', ...record } });
    /** « Synchroniser » : une passe, les doublons de la montre retirés, une seconde passe s'il y a de quoi (`phoneSync.ts`). */
    const synchronize = async () => {
      const first = await pass();
      const withdrawn = first.complete ? await app.withdrawWatchDuplicates() : 0;
      await app.settleWatchTraces();
      return { first, withdrawn, second: await pass() };
    };
    const onPhone = async () => Promise.all((await syncSessionFiles(phoneFolder)).map((file) => readSyncRecord(phoneFolder, file)!));
    const here = () => app.state().sessions.filter((s) => s.record.summary.startMs === at(0));
    return { ...app, from, phoneFolder, watch, phone, phoneGpx: phoneFolder.text(sessionPath(phone))!, pass, synchronize, onPhone, here };
  };
  type Both = Awaited<ReturnType<typeof watchThenPhone>>;
  /** Une seule session de chaque côté, celle du téléphone, la trace de la montre à côté ; et plus rien à faire. */
  const settledOn = async (app: Both): Promise<SessionRecord> => {
    const starts = async (f: SyncFolder) => (await syncSessionFiles(f)).map((file) => readSyncRecord(f, file)!.summary.startMs).sort();
    expect(await starts(app.phoneFolder)).toHaveLength(6);
    expect(await starts(folder)).toEqual(await starts(app.phoneFolder));
    const [{ file }] = app.here();
    expect(folder.text(sessionPath(file))).toBe(app.phoneGpx);
    expect(app.phoneFolder.text(sessionPath(app.phone))).toBe(app.phoneGpx);
    expect(folder.text(sessionPath(file.replace(/\.gpx$/, '.imu')))).not.toBeNull();
    expect(folder.text(tracePath(app.from, LONG))).toBe(gpxOf(windFit(app.from)));
    expect(JSON.parse(stored.get('tracker.montreImports') ?? '[]')).toEqual([]);
    // La FC attend que le vent soit écrit et le résumé refait, en fond : ils peuvent ne partir qu'à la suivante, une fois.
    await tickTurns(200);
    const late = await app.synchronize();
    expect([late.first, late.second].flatMap((o) => o.plan!.items.flatMap((i) => i.ops.map((op) => op.kind))).filter((kind) => kind !== 'writeRecord')).toEqual([]);
    const [onPc, onPhone] = [readSyncRecord(folder, file)!, readSyncRecord(app.phoneFolder, app.phone)!];
    // Le résumé se refait et les blocs se datent sur chaque appareil ; tout ce qui est saisi ou donné est pareil.
    const carried = ({ source, name, notes, analysis, hrSource, watchHr, sport, activityId }: SessionRecord) => ({
      source, name, notes: { ...notes, savedAt: 0 }, analysis: { ...analysis, savedAt: 0 }, hrSource, watchHr, sport, activityId,
    });
    expect(carried(onPhone)).toEqual(carried(onPc));
    log = [];
    const written = app.phoneFolder.written().filter((path) => path.startsWith('sessions/')).length;
    for (let k = 0; k < 2; k++) {
      const { first, withdrawn, second } = await app.synchronize();
      const ops = [first, second].map((o) => o.plan!.items.map((i) => [i.case, i.ops.map((op) => op.kind), i.withoutAncestor]));
      expect(ops, `tour ${k + 1}`).toEqual([[], []]);
      expect(withdrawn).toBe(0);
    }
    expect(log.filter((l) => l.includes('sessions/') || l.includes('montre/'))).toEqual([]);
    expect(app.phoneFolder.written().filter((path) => path.startsWith('sessions/'))).toHaveLength(written);
    return onPc;
  };

  it.each([
    ['toute la sortie', PHONE_S, 0], ['téléphone arrêté juste à la moitié', LONG / 2, 0], ['témoin, montre partie 10 s plus tard', PHONE_S, 10],
  ])('%s : celle du téléphone reste seule sur les deux, avec la FC et le vent de la montre, dont la trace est à côté', async (_what, seconds, from) => {
    const app = await watchThenPhone({}, seconds, from);
    const { first, withdrawn, second } = await app.synchronize();
    expect([first.complete, withdrawn, second.complete]).toEqual([true, 1, true]);
    expect(await settledOn(app)).toMatchObject({
      source: 'enregistrement', hrSource: { kind: 'montre' }, analysis: { windDeg: 240, windWatchDeg: 240 },
    });
    expect(trashed()).toEqual([at(from)]);
    expect(app.notices().at(-1)!.text).toMatch(/^1 session de la montre était déjà enregistrée par le téléphone : retirée/);
  });

  it.each([['arrêté au bout de 5 min', 300], ['juste sous la moitié', LONG / 2 - 1]])('téléphone %s : la session complète de la montre reste sur l\'ordinateur, celle du téléphone sur le téléphone', async (_what, seconds) => {
    const app = await watchThenPhone({ notes: { ...EMPTY_NOTES, comment: 'Batterie vide', savedAt: 5 } }, seconds);
    app.library.updateSessionRecord(app.watch, { name: 'De la montre' });
    for (let k = 0; k < 3; k++) expect((await app.synchronize()).withdrawn).toBe(0);
    expect(app.here().map((s) => s.file)).toEqual([app.watch]);
    expect(await syncSessionFiles(folder)).toHaveLength(6);
    expect(folder.text(sessionPath(app.watch))).toBe(gpxOf(windFit()));
    expect(app.phoneFolder.text(sessionPath(app.phone))).toBe(app.phoneGpx);
    expect(trashed()).toEqual([]);
    for (const record of [readSyncRecord(folder, app.watch), readSyncRecord(app.phoneFolder, app.phone)]) {
      expect(record).toMatchObject({ name: 'De la montre', notes: { comment: 'Batterie vide' }, analysis: { windDeg: 240 } });
    }
    const { first, second } = await app.synchronize();
    expect([first, second].flatMap((o) => o.plan!.items)).toEqual([]);
  });

  it('téléphone coupé en deux (0 à 5 min, 6 à 60 min) : la montre est retirée, son matériel et sa saisie passent ; restaurée, rien ne se perd', async () => {
    const app = await watchThenPhone({}, 300);
    const long = putSyncSession(app.phoneFolder, at(360), { seconds: PHONE_S - 360, record: { sport: 'wingfoil', source: 'enregistrement' } });
    app.library.updateSessionRecord(app.watch, {
      name: 'De la montre', analysis: { ...app.here()[0].record.analysis!, foil: true, loadKg: 3, bikeWeightKg: 9 },
    });
    expect((await app.synchronize()).withdrawn).toBe(1);
    await tickTurns(200);
    await app.synchronize();
    for (const f of [folder, app.phoneFolder]) {
      const files = await syncSessionFiles(f);
      expect(files).toHaveLength(7);
      const main = files.map((file) => readSyncRecord(f, file)!).find((r) => r.summary.startMs === at(360));
      expect(main).toMatchObject({ name: 'De la montre', analysis: { foil: true, loadKg: 3, bikeWeightKg: 9, windDeg: 240 }, hrSource: { kind: 'montre' } });
    }
    expect(app.phoneFolder.text(sessionPath(long))).not.toBeNull();
    expect(app.here().map((s) => folder.text(sessionPath(s.file)))).toEqual([app.phoneGpx]);
    expect(folder.text(tracePath(0, LONG))).toBe(gpxOf(windFit()));

    const { trashStore } = app.library;
    await app.refresh();
    await app.library.restoreFromTrash(trashStore.get().entries.find((e) => e.startMs === at(0))!);
    await settle(app.library);
    const [entry] = parseTrashIndex(folder.text(TRASH_INDEX_PATH)).entries;
    expect(folder.text(trashFilePath(entry.dir, entry.main))).toBe(gpxOf(windFit()));
    expect(app.here().map((s) => folder.text(sessionPath(s.file)))).toEqual([app.phoneGpx]);
    expect(await syncSessionFiles(folder)).toHaveLength(7);
  });

  /** Le bout de 0 à 5 min déjà suivi avec la session de la montre (deux traces), puis la suite, de 6 à 60 min, arrive du téléphone. */
  const linkedThenRest = async () => {
    const app = await watchThenPhone({}, 300);
    expect((await app.synchronize()).withdrawn).toBe(0);
    const rest = putSyncSession(app.phoneFolder, at(360), { seconds: PHONE_S - 360, record: { sport: 'wingfoil', source: 'enregistrement' } });
    return { ...app, rest };
  };

  it('bout déjà synchronisé avec elle, puis la suite arrive : la montre reste, rien ne quitte le téléphone, rien à la corbeille, et l\'échange s\'arrête', async () => {
    const app = await linkedThenRest();
    for (let k = 0; k < 2; k++) {
      const { first, withdrawn, second } = await app.synchronize();
      expect([first.complete, withdrawn, second.complete]).toEqual([true, 0, true]);
    }
    expect(trashed()).toEqual([]);
    expect(app.phoneFolder.aside().size).toBe(0);
    expect(app.phoneFolder.text(sessionPath(app.phone))).toBe(app.phoneGpx);
    expect(app.phoneFolder.text(sessionPath(app.rest))).not.toBeNull();
    expect(app.here().map((s) => s.file)).toEqual([app.watch]);
    expect(folder.text(sessionPath(app.watch))).toBe(gpxOf(windFit()));
    expect([await syncSessionFiles(folder), await syncSessionFiles(app.phoneFolder)].map((files) => files.length)).toEqual([7, 7]);
    await tickTurns(200);
    await app.synchronize();
    log = [];
    const written = app.phoneFolder.written().filter((path) => path.startsWith('sessions/')).length;
    const { first, second } = await app.synchronize();
    expect([first, second].flatMap((o) => o.plan!.items)).toEqual([]);
    expect(log.filter((l) => l.includes('sessions/') || l.includes('montre/'))).toEqual([]);
    expect(app.phoneFolder.written().filter((path) => path.startsWith('sessions/'))).toHaveLength(written);
  });

  it.each(['computer', 'phone'] as const)('la même, supprimée ensuite par l\'utilisateur (%s) : elle part des deux côtés et ne revient pas ; la suite reste', async (side) => {
    const app = await linkedThenRest();
    await app.synchronize();
    if (side === 'computer') await app.library.removeSession(app.watch);
    else deleteSyncSession(app.phoneFolder, app.phone);
    for (let k = 0; k < 2; k++) {
      await app.synchronize();
      expect(app.here()).toEqual([]);
      expect(app.phoneFolder.text(sessionPath(app.phone))).toBeNull();
      expect([await syncSessionFiles(folder), await syncSessionFiles(app.phoneFolder)].map((files) => files.length)).toEqual([6, 6]);
    }
    expect(trashed()).toContain(at(0));
  });

  it('téléphone d\'abord, arrêté au bout de 5 min : la montre n\'est tenue pour traitée qu\'une fois sa trace entière rangée', async () => {
    const phone = phoneSession(0, 300, { sport: 'wingfoil' });
    const before = folder.text(sessionPath(phone));
    const app = await launch();
    onWrite = (path) => {
      if (path.startsWith('montre/')) throw new Error('disque plein');
    };
    await plug('A.FIT', windFit());
    await app.settleWatchTraces();
    expect([...waiting.keys()]).toEqual(['A.FIT']);
    expect(await app.withdrawWatchDuplicates()).toBe(0);
    expect(trashed()).toEqual([]);
    onWrite = () => undefined;
    await app.settleWatchTraces();
    expect([...waiting.keys()]).toEqual([]);
    expect(folder.text(tracePath(0, LONG))).toBe(gpxOf(windFit()));
    expect(folder.text(sessionPath(phone))).toBe(before);
    expect(trashed()).toEqual([]);
  });

  it('ce qui est saisi sur celle de la montre passe là où le téléphone n\'a rien ; ce qu\'il porte reste ; la corbeille garde l\'autre version', async () => {
    const app = await watchThenPhone({ name: 'Du téléphone', analysis: { ...ANALYSIS_NONE, activeThreshold: 4 } });
    app.library.updateSessionRecord(app.watch, {
      name: 'De la montre', notes: { ...EMPTY_NOTES, comment: 'Mer plate', wing: '5 m²', savedAt: 5 },
      analysis: { ...app.here()[0].record.analysis!, foil: true, loadKg: 3 },
    });
    await app.synchronize();
    expect(await settledOn(app)).toMatchObject({
      name: 'Du téléphone', notes: { comment: 'Mer plate', wing: '5 m²' }, analysis: { windDeg: 240, activeThreshold: 4, foil: true, loadKg: 3 },
    });
    const [entry] = parseTrashIndex(folder.text(TRASH_INDEX_PATH)).entries;
    expect(folder.text(trashFilePath(entry.dir, entry.main))).toBe(gpxOf(windFit()));
    expect(folder.text(trashFilePath(entry.dir, recordFileName(entry.main)))).toContain('De la montre');
  });

  it('brouillon sur celle de la montre : rien ne bouge d\'aucun côté ; enregistré, la synchronisation suivante finit', async () => {
    const app = await watchThenPhone();
    const base = savedEdits(app.here()[0].record);
    app.sessionDraftStore.set(app.watch, { base, edits: { ...base, windDeg: 90 } });
    const { first } = await app.synchronize();
    expect(first.drafted).toHaveLength(1);
    expect(app.here().map((s) => s.file)).toEqual([app.watch]);
    expect(await syncSessionFiles(app.phoneFolder)).toHaveLength(6);
    app.sessionDraftStore.set(app.watch, null);
    await app.synchronize();
    await settledOn(app);
  });

  it('trace de la montre impossible à ranger : les deux restent sur l\'ordinateur, sans échange sans fin ; puis tout finit', async () => {
    const app = await watchThenPhone();
    onWrite = (path) => {
      if (path.startsWith('montre/')) throw new Error('disque plein');
    };
    expect((await app.synchronize()).withdrawn).toBe(0);
    expect(await syncSessionFiles(folder)).toHaveLength(7);
    expect(folder.text(sessionPath(app.watch))).toBe(gpxOf(windFit()));
    const again = await app.synchronize();
    expect([again.first, again.second].flatMap((o) => o.plan!.items)).toEqual([]);
    onWrite = () => undefined;
    expect((await app.synchronize()).withdrawn).toBe(1);
    await settledOn(app);
  });

  it.each(['computer', 'phone'] as const)('supprimée ensuite (%s) : elle part des deux côtés, et ni elle ni celle de la montre ne revient', async (side) => {
    const app = await watchThenPhone();
    await app.synchronize();
    if (side === 'computer') await app.library.removeSession(app.here()[0].file);
    else deleteSyncSession(app.phoneFolder, app.phone);
    for (let k = 0; k < 2; k++) {
      await app.synchronize();
      expect(await syncSessionFiles(folder)).toHaveLength(5);
      expect(await syncSessionFiles(app.phoneFolder)).toHaveLength(5);
    }
  });
});

it('le FIT d\'essai donne bien une trace de montre', () => expect(gpxOf(fit(10, 100))).toContain('creator="Tracker"'));
