import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeWatchHeartRate } from '../../core/watchHeartRate';
import { fitToGpx } from '../../library/fitToGpx';
import { sessionPath } from '../../library/folderLayout';
import { parseRecord, recordFileName, type SessionRecord } from '../../library/record';
import { watchTraceName, watchTracePath } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { WaitingWatchFile, WatchCablePort } from '../../platform/watchCable';
import { buildFitActivity } from '../../test/fit.fixture';
import { settle, tickTurns, tickUntil, trackTestTimers } from '../../test/library.fixture';
import { createSyncFolder, putSyncSession, syncMemoryFolder, type SyncFolder } from '../../test/syncFolder.fixture';

/**
 * FC de la montre donnée aux sessions du téléphone (lot 296, étape 2), sur un faux dossier du disque : à qui, quand, et ce
 * qui se passe quand la session est occupée ou que l'écriture échoue.
 */

const T0 = Math.floor((Date.now() - 2 * 86_400_000) / 1000) * 1000;
const at = (s: number): number => T0 + s * 1000;

let folder: SyncFolder;
let log: string[] = [];
let refuseRecords = false;
/** Appelé à chaque lecture du dossier ; et attendu avant chaque écriture d'une fiche. */
let onRead: (path: string) => void = () => undefined;
let beforeRecordWrite: () => Promise<void> | void = () => undefined;
const waiting = new Map<string, Uint8Array>();

const memory = (): MemoryFolder => ({
  ...folder,
  readText: async (path) => {
    log.push(`read ${path}`);
    onRead(path);
    return folder.readText(path);
  },
  writeText: async (path, text) => {
    if (refuseRecords && path.startsWith('sessions/')) throw new Error('disque plein');
    if (path.startsWith('sessions/')) await beforeRecordWrite();
    log.push(`write ${path}`);
    await folder.writeText(path, text);
  },
});

const port: WatchCablePort = {
  pending: async () => null,
  subscribe: () => undefined,
  read: async () => new Uint8Array(),
  mark: async () => 0,
  reread: async () => ({ kind: 'absent' }),
  waiting: async () => [...waiting].map(([name, bytes]): WaitingWatchFile => ({ watch: 'Montre', name, size: bytes.length })),
  readWaiting: async ({ name }) => waiting.get(name)!,
  settleWaiting: async ({ name }) => void waiting.delete(name),
};

const HR = 140;
/** Un FIT de course de `from` à `to` secondes après T0, un point par seconde. */
const fit = (from: number, to: number): Uint8Array => buildFitActivity({
  points: Array.from({ length: to - from + 1 }, (_, i) => ({ timeMs: at(from + i), lat: 43.6 + i * 0.00003, lon: 3.8, speedMs: 3, hr: HR + (i % 3) })), sessionSports: [1],
});
const putTrace = (from: number, to: number, gpx?: string): void => {
  const fitted = fitToGpx(fit(from, to));
  if (fitted.kind !== 'session') throw new Error('pas une session');
  folder.put(watchTracePath(watchTraceName({ startMs: at(from), endMs: at(to) })), gpx ?? fitted.gpx);
};
/** Le GPX d'essai, avec cette FC sur ses points ; `undefined` : aucune. */
const withHr = (gpx: string, hrAt: (index: number) => number | undefined): string => {
  let i = -1;
  return gpx.replace('creator="essai"', 'creator="essai" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2"')
    .replaceAll('</time></trkpt>', () => {
      i += 1;
      const hr = hrAt(i);
      return hr === undefined ? '</time></trkpt>'
        : `</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
    });
};
/** Une session du téléphone de `from` à `to`, sans FC, ou avec celle de la ceinture jusqu'à `beltTo`. */
const phoneSession = (from: number, to: number, { beltTo, ...record }: Partial<SessionRecord> & { beltTo?: number } = {}): string => {
  const file = putSyncSession(folder, at(from), { seconds: to - from, record: { sport: 'running', source: 'enregistrement', ...record } });
  if (beltTo !== undefined) folder.put(sessionPath(file), withHr(folder.text(sessionPath(file))!, (i) => (from + i <= beltTo ? 165 : undefined)));
  return file;
};
const recordPath = (file: string): string => sessionPath(recordFileName(file));
const recordOf = (file: string): SessionRecord => parseRecord(folder.text(recordPath(file))!)!;
const writesTo = (file: string): string[] => log.filter((l) => l === `write ${recordPath(file)}`);

const launch = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../platform/memoryFolder')>();
    return { ...original, openMemoryFolder: async () => ({ state: 'ready', folder: memory() }), pendingFolder: () => null };
  });
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  const { sessionDraftStore } = await import('../sessionDraftStore');
  const { settleWatchTraces } = await import('./watchTraces');
  log = [];
  return { library, sessionDraftStore, settleWatchTraces, start: () => library.startWatchPlug(port), state: () => library.readLibraryState() };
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
  refuseRecords = false;
  onRead = () => undefined;
  beforeRecordWrite = () => undefined;
  waiting.clear();
  stopTimers = trackTestTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  stopTimers();
  vi.doUnmock('../../platform/memoryFolder');
});

describe('FC de la montre posée dans les sessions du téléphone', () => {
  it('une session existante sans ceinture la reçoit au lancement, résumé refait ; le GPX n\'est pas touché ; ensuite, rien n\'est réécrit', async () => {
    const file = phoneSession(0, 200);
    const gpx = folder.text(sessionPath(file));
    putTrace(-20, 220);
    const { start, settleWatchTraces, state } = await launch();
    await start();
    const record = recordOf(file);
    expect(record.hrSource).toEqual({ kind: 'montre', startMs: at(-20), endMs: at(220) });
    const samples = decodeWatchHeartRate(record.watchHr!);
    expect([samples[0].timeMs, samples[samples.length - 1].timeMs]).toEqual([at(-10), at(210)]);
    expect(record.summary.heartRate).toMatchObject({ avgBpm: 141, coveredS: 200 });
    expect(folder.text(sessionPath(file))).toBe(gpx);
    expect(writesTo(file)).toHaveLength(1);
    expect(state().incomingNotices).toEqual([]);

    log = [];
    await settleWatchTraces();
    expect(log.filter((l) => l.includes(file.replace('.gpx', '')))).toEqual([]);
    // Au lancement suivant non plus : ni la fiche, ni la trace de la montre, ni le GPX ne sont relus pour cela.
    const again = await launch();
    await again.start();
    expect(log.filter((l) => l.startsWith('write'))).toEqual([]);
    expect(log.filter((l) => l.includes('.gpx-montre'))).toEqual([]);
  });

  it('un FIT en attente couvert par le téléphone : trace rangée, puis FC posée dans le même passage', async () => {
    const file = phoneSession(0, 200);
    waiting.set('A.FIT', fit(10, 200));
    const { start } = await launch();
    await start();
    expect(waiting.size).toBe(0);
    expect(recordOf(file).hrSource).toEqual({ kind: 'montre', startMs: at(10), endMs: at(200) });
  });

  it('session du téléphone apportée par la synchronisation : la FC est attendue, et dite à porter au téléphone ; ensuite, plus rien', async () => {
    const { library, start } = await launch();
    await start();
    const file = phoneSession(0, 200);
    waiting.set('A.FIT', fit(-20, 220));
    await library.refreshLibrary();
    await settle(library);
    const { watchGiftCount, watchGiftsSince, withdrawWatchDuplicates } = await import('./watchDuplicates');
    const before = watchGiftCount();
    await withdrawWatchDuplicates();
    expect(await watchGiftsSince(before)).toBe(true);
    expect(recordOf(file).hrSource?.kind).toBe('montre');
    const after = watchGiftCount();
    await withdrawWatchDuplicates();
    expect(await watchGiftsSince(after)).toBe(false);
  });

  it('un passage qui ne finit pas ne retient pas la synchronisation au-delà de la limite', async () => {
    const file = phoneSession(0, 200);
    putTrace(-20, 220);
    const { start } = await launch();
    let free: () => void = () => undefined;
    let held = false;
    beforeRecordWrite = () => new Promise<void>((resolve) => {
      held = true;
      free = resolve;
    });
    const started = start();
    await tickUntil(() => held);
    const { watchGiftCount, watchGiftsSince } = await import('./watchDuplicates');
    const before = watchGiftCount();
    expect(await watchGiftsSince(before, 20)).toBe(false);
    free();
    await started;
    expect(await watchGiftsSince(before)).toBe(true);
    expect(recordOf(file).hrSource?.kind).toBe('montre');
  });

  it('ceinture sur la moitié ou plus : rien n\'est écrit ; en dessous, la montre la remplace en entier', async () => {
    const kept = phoneSession(0, 200, { beltTo: 100 });
    const replaced = phoneSession(1000, 1200, { beltTo: 1090 });
    putTrace(0, 200);
    putTrace(1000, 1200);
    const { start } = await launch();
    await start();
    expect(writesTo(kept)).toEqual([]);
    expect(recordOf(kept)).not.toHaveProperty('hrSource');
    expect(recordOf(replaced).summary.heartRate).toMatchObject({ maxBpm: 141, coveredS: 200 });
  });

  it('FC du téléphone égale à celle de la montre, une seconde plus tard : origine « montre » ; différente : « ceinture » ; le reste de la fiche et le GPX intacts', async () => {
    const broadcast = phoneSession(0, 400);
    folder.put(sessionPath(broadcast), withHr(folder.text(sessionPath(broadcast))!, (i) => HR + (Math.max(0, i - 1) % 3)));
    const belted = phoneSession(1000, 1400, { beltTo: 1400 });
    const marked = phoneSession(2000, 2400, { beltTo: 2400, hrDevice: 'montre' });
    const files = [broadcast, belted, marked];
    for (const from of [0, 1000, 2000]) putTrace(from, from + 400);
    const gpx = files.map((file) => folder.text(sessionPath(file)));
    const { start, state } = await launch();
    const before = files.map(recordOf);
    await start();
    expect(files.map((file) => recordOf(file).hrDevice)).toEqual(['montre', 'ceinture', 'montre']);
    expect(files.map((file) => recordOf(file).summary)).toEqual(before.map((record) => record.summary));
    expect(files.some((file) => 'hrSource' in recordOf(file) || 'watchHr' in recordOf(file))).toBe(false);
    expect(files.map((file) => folder.text(sessionPath(file)))).toEqual(gpx);
    // Une seule écriture chacune ; ce que l'utilisateur a marqué n'est ni vérifié ni changé.
    expect(files.map((file) => writesTo(file).length)).toEqual([1, 1, 0]);
    expect(state().incomingNotices).toEqual([]);
  });

  it('origine notée : la session n\'est plus jamais relue pour cela, ni au passage suivant ni à un autre lancement', async () => {
    const file = phoneSession(0, 400, { beltTo: 400 });
    putTrace(0, 400);
    const first = await launch();
    await first.start();
    expect(recordOf(file).hrDevice).toBe('ceinture');
    expect(log).toContain(`read ${sessionPath(file)}`);
    const reads = (): string[] => log.filter((l) => l === `read ${sessionPath(file)}` || l === `read ${watchTracePath(watchTraceName({ startMs: at(0), endMs: at(400) }))}`);
    log = [];
    await first.settleWatchTraces();
    expect(reads()).toEqual([]);
    const again = await launch();
    await again.start();
    expect(reads()).toEqual([]);
    expect(writesTo(file)).toEqual([]);
  });

  it('origine indécise (moins de 5 min en commun) : rien n\'est noté, et la session n\'est relue qu\'une fois par lancement', async () => {
    const file = phoneSession(0, 200, { beltTo: 200 });
    putTrace(0, 200);
    const { start, settleWatchTraces } = await launch();
    await start();
    expect(recordOf(file)).not.toHaveProperty('hrDevice');
    expect(writesTo(file)).toEqual([]);
    log = [];
    await settleWatchTraces();
    expect(log.filter((l) => l === `read ${sessionPath(file)}`)).toEqual([]);
  });

  it('origine à noter pendant une saisie ou un import : la fiche attend', async () => {
    const file = phoneSession(0, 400, { beltTo: 400 });
    putTrace(0, 400);
    const { start, sessionDraftStore, settleWatchTraces } = await launch();
    const draft = vi.spyOn(sessionDraftStore, 'get').mockReturnValue({} as never);
    await start();
    expect(writesTo(file)).toEqual([]);
    draft.mockRestore();
    const { setState } = await import('./store');
    onRead = (path) => {
      if (path === sessionPath(file)) setState({ importing: true });
    };
    await settleWatchTraces();
    await tickTurns(100);
    expect(writesTo(file)).toEqual([]);
    onRead = () => undefined;
    setState({ importing: false });
    expect(await tickUntil(() => writesTo(file).length > 0)).toBe(true);
    expect(recordOf(file).hrDevice).toBe('ceinture');
  });

  it('une montre pour deux sessions du téléphone : chacune son morceau', async () => {
    const files = [phoneSession(0, 200), phoneSession(400, 600)];
    putTrace(0, 600);
    const { start } = await launch();
    await start();
    expect(files.map((file) => decodeWatchHeartRate(recordOf(file).watchHr!)[0].timeMs)).toEqual([at(0), at(390)]);
    expect(files.map((file) => recordOf(file).summary.heartRate!.coveredS)).toEqual([200, 200]);
  });

  it('session importée, séance sans positions, trace qui ne vient pas d\'une montre : rien', async () => {
    const imported = phoneSession(0, 200, { source: 'import' });
    const muscu = phoneSession(1000, 1200, { sport: 'muscu' });
    const foreign = phoneSession(2000, 2200);
    putTrace(0, 200);
    putTrace(1000, 1200);
    putTrace(2000, 2200, withHr(folder.text(sessionPath(foreign))!, () => 150));
    const { start } = await launch();
    await start();
    for (const file of [imported, muscu, foreign]) expect(writesTo(file)).toEqual([]);
  });

  it('saisie en cours : la fiche n\'est pas touchée, et reçoit sa FC au passage qui suit', async () => {
    const file = phoneSession(0, 200);
    putTrace(0, 200);
    const { start, sessionDraftStore, settleWatchTraces } = await launch();
    const draft = vi.spyOn(sessionDraftStore, 'get').mockReturnValue({} as never);
    await start();
    expect(writesTo(file)).toEqual([]);
    expect(recordOf(file)).not.toHaveProperty('hrSource');
    draft.mockRestore();
    await settleWatchTraces();
    expect(recordOf(file).hrSource).toBeDefined();
  });

  it('écriture refusée : la fiche du disque reste entière, et l\'est encore au lancement suivant, qui la complète', async () => {
    const file = phoneSession(0, 200, { name: 'Garrigue' });
    putTrace(0, 200);
    refuseRecords = true;
    await (await launch()).start();
    expect(recordOf(file)).toMatchObject({ name: 'Garrigue' });
    expect(recordOf(file)).not.toHaveProperty('hrSource');
    refuseRecords = false;
    await (await launch()).start();
    expect(recordOf(file)).toMatchObject({ name: 'Garrigue', hrSource: { kind: 'montre' }, summary: { heartRate: { coveredS: 200 } } });
  });

  it('import ou synchronisation en cours : rien dans `sessions/`, le passage finit sans les attendre, et la FC vient dès qu\'ils finissent', async () => {
    const file = phoneSession(0, 200);
    putTrace(0, 200);
    const { start, state } = await launch();
    const { setState } = await import('./store');
    setState({ importing: true });
    await start();
    await tickTurns(100);
    expect(writesTo(file)).toEqual([]);
    expect(state().sessions[0].record).not.toHaveProperty('hrSource');
    setState({ importing: false });
    expect(state().importing).toBe(false);
    expect(await tickUntil(() => writesTo(file).length > 0)).toBe(true);
    await tickTurns(100);
    expect(recordOf(file)).toMatchObject({ hrSource: { kind: 'montre' }, summary: { heartRate: { coveredS: 200 } } });
    expect(writesTo(file)).toHaveLength(1);
  });

  it('import qui commence pendant la lecture d\'une session : la fiche attend sa fin', async () => {
    const file = phoneSession(0, 200);
    putTrace(0, 200);
    const { start } = await launch();
    const { setState } = await import('./store');
    onRead = (path) => {
      if (path === sessionPath(file)) setState({ importing: true });
    };
    await start();
    await tickTurns(100);
    expect(writesTo(file)).toEqual([]);
    onRead = () => undefined;
    setState({ importing: false });
    expect(await tickUntil(() => writesTo(file).length > 0)).toBe(true);
    expect(recordOf(file).hrSource).toBeDefined();
  });

  it('synchronisation lancée pendant l\'écriture d\'une fiche : acceptée, entière, et la FC part avec elle', async () => {
    const file = phoneSession(0, 200);
    putTrace(0, 200);
    const { start } = await launch();
    let free = (): void => undefined;
    let writingNow = false;
    beforeRecordWrite = () => {
      writingNow = true;
      return new Promise<void>((resolve) => { free = resolve; });
    };
    const started = start();
    expect(await tickUntil(() => writingNow)).toBe(true);
    beforeRecordWrite = () => undefined;
    const phone = syncMemoryFolder({ phone: true, cable: true, clockMs: 1_800_000_500_000 });
    const { synchronizePhone } = await import('./sync');
    const running = synchronizePhone(phone);
    await tickTurns(200);
    free();
    const outcome = await running;
    await started;
    expect(outcome).toMatchObject({ refusal: null, complete: true, skipped: [], failed: [] });
    expect(parseRecord(phone.text(recordPath(file))!)!.hrSource).toBeDefined();
    expect(recordOf(file).hrSource).toBeDefined();
  });

  it('autre dossier mémoire : ce qui a été lu dans le premier n\'y compte plus', async () => {
    const file = phoneSession(0, 200);
    putTrace(0, 200, folder.text(sessionPath(file))!);
    const { start } = await launch();
    await start();
    expect(writesTo(file)).toEqual([]);
    // Le même nom de trace, cette fois de la montre, dans un autre dossier.
    putTrace(0, 200);
    const { tendWatchHeart } = await import('./watchHeart');
    const { lib } = await import('./memory');
    await tendWatchHeart(lib.folder!, () => true);
    expect(writesTo(file)).toEqual([]);
    lib.folder = memory();
    await tendWatchHeart(lib.folder, () => true);
    expect(recordOf(file).hrSource).toBeDefined();
  });

  it('fiche d\'une version plus récente : jamais réécrite', async () => {
    const file = phoneSession(0, 200, { version: 99 });
    putTrace(0, 200);
    const { start } = await launch();
    await start();
    expect(writesTo(file)).toEqual([]);
  });
});
