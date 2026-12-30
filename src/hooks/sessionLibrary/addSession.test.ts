import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SportType } from '../../core/types';
import type { RecordWithoutSummary, SessionAnalysis, SessionSource } from '../../library/record';
import { MAX_LISTED_FILE_BYTES } from '../../library/reconcile';
import { analyzeGpx } from '../../library/summaryOptions';
import { handleTrackRequest, type TrackRequest, type TrackResponse } from '../../library/trackWorkerProtocol';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { SessionTest } from '../../recording/fitnessTest';
import { sessionFileName } from '../../recording/session';
import { settle, trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';
import { sessionRecord } from '../../test/record.fixture';
import { gpxOf, sailRaw, slowPolar, upDownLegs } from '../../test/sailing.fixture';
import type { AddOptions } from './addSession';

/**
 * Entrée d'une session dans la mémoire avec son résumé calculé par le worker des traces (lot 161) : la fiche et le
 * résumé sont les mêmes par le worker et en ligne, et ceux du calcul direct ; le fil de l'affichage rend la main
 * pendant le calcul ; GPX illisible, écriture en échec, élagage en échec, worker mort : rien ne change. Les capteurs
 * ne partent jamais au worker. Les imports, qui passent par le même chemin, gardent leur ordre et leur rapport.
 */

/** Faux worker : le vrai aiguillage, messages clonés à l'aller et au retour ; `hold` garde les demandes jusqu'à `release`. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  static hold = false;
  /** Tout ce qu'a reçu `postMessage` : le message, et un éventuel transfert. */
  static posts: unknown[][] = [];
  onmessage: ((event: { data: TrackResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  held: TrackRequest[] = [];

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(...args: [TrackRequest, ...unknown[]]): void {
    FakeWorker.posts.push(args);
    const request = structuredClone(args[0]);
    if (FakeWorker.hold) this.held.push(request);
    else queueMicrotask(() => this.answer(request));
  }

  answer(request: TrackRequest): void {
    if (!this.terminated) this.onmessage?.({ data: structuredClone(handleTrackRequest(request)) });
  }

  release(): void {
    for (const request of this.held.splice(0)) this.answer(request);
  }

  terminate(): void {
    this.terminated = true;
  }
}

const files = new Map<string, string>();
const bytes = new Map<string, Uint8Array>();
const log: string[] = [];
/** Les fiches ne s'écrivent pas : le GPX, écrit d'abord, doit être retiré. */
let refuseRecords = false;

const fakeFolder: MemoryFolder = createFakeFolder(files, log, {
  writeText: async (path, text) => {
    if (refuseRecords && path.startsWith('sessions/') && path.endsWith('.json')) throw new Error('écriture refusée');
    log.push(`write ${path}`);
    files.set(path, text);
  },
  writeBytes: async (path, data) => {
    log.push(`write ${path}`);
    bytes.set(path, data);
  },
});

/** Élagage simulé : rend ce résultat, ou lève ; `null` : le vrai. */
let pruneResult: Uint8Array | Error | null = null;

const openFresh = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: fakeFolder }),
    pendingFolder: () => null,
  }));
  vi.doMock('../../core/imuPrune', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../core/imuPrune')>()),
    pruneImuFile: async (motion: Uint8Array) => {
      if (pruneResult instanceof Error) throw pruneResult;
      return pruneResult ?? motion;
    },
  }));
  const library = await import('../useSessionLibrary');
  const { addGpx } = await import('./addSession');
  const { sessionSummarySettings } = await import('./summarySettings');
  await library.openLibrary();
  await settle(library);
  return { library, addGpx, sessionSummarySettings };
};

const useWorker = (): void => {
  vi.stubGlobal('Worker', FakeWorker);
};

const reset = (): void => {
  files.clear();
  bytes.clear();
  log.length = 0;
  refuseRecords = false;
  FakeWorker.instances = [];
  FakeWorker.posts = [];
  FakeWorker.hold = false;
  pruneResult = null;
};

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  reset();
  stopTestTimers = trackTestTimers();
  // Date figée seulement : les fiches des deux chemins portent le même `addedAt`, les minuteries restent vraies.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 5, 12, 0, 0) });
});
afterEach(() => {
  vi.useRealTimers();
  stopTestTimers();
  vi.unstubAllGlobals();
  vi.doUnmock('../../platform/memoryFolder');
  vi.doUnmock('../../core/imuPrune');
});

/** Un tour de boucle, par une minuterie : tout ce qui pouvait se faire sans le worker est fait. */
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));

const analysis = (patch: Partial<SessionAnalysis>): SessionAnalysis => ({
  windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, waveThreshold: null, ...patch,
} as SessionAnalysis);

const TEST_START = Date.UTC(2026, 10, 4, 8);
const TEST: SessionTest = {
  protocol: 'fc-max',
  version: 1,
  settings: { warmupS: 480, age: 35, ageSource: 'profil', lowBpm: 110, highBpm: 147, zoneMethod: 'max' },
  startMs: TEST_START,
  rampStartMs: TEST_START + 5_000,
  v0Ms: 2.5,
  steps: [{ startMs: TEST_START + 5_000, targetMs: 2.5 }],
  rampEndMs: null,
  dropMs: null,
  endReason: null,
  endMs: null,
  signals: [{ t: TEST_START, s: 'debut' }],
};

const sail = (hz: number, meta?: { name: string; type: string }): string => gpxOf(sailRaw({ windDeg: 20, legs: upDownLegs(2, 60), hz }), 'simple', meta);
const run = (hz: number, meta?: { name: string; type: string }): string => gpxOf(sailRaw({ windDeg: 0, legs: upDownLegs(2, 60), hz, polar: slowPolar }), 'simple', meta);

interface Case {
  name: string;
  text: (hz: number) => string;
  source: SessionSource;
  options: AddOptions;
  /** Calcul attendu dans la fiche. */
  sport: SportType | null;
}

const CASES: Case[] = [
  {
    name: 'sport imposé, activité et test d’un enregistrement',
    text: (hz) => run(hz),
    source: 'enregistrement',
    options: { sport: 'running', activityId: 'a-marche', test: TEST, intervals: [], marks: [] },
    sport: 'running',
  },
  {
    name: 'sport deviné de la trace, sans fiche',
    text: (hz) => run(hz, { name: 'Footing', type: 'running' }),
    source: 'import',
    options: {},
    sport: 'running',
  },
  {
    name: 'sport null : session à classer',
    text: (hz) => sail(hz),
    source: 'enregistrement',
    options: { sport: null },
    sport: null,
  },
  {
    name: 'fiche qui accompagne le GPX, avec le seuil et l’allure de la session',
    text: (hz) => sail(hz),
    source: 'import',
    options: { record: sessionRecord({ sport: 'wingfoil', analysis: analysis({ activeThreshold: 7, referenceSpeedMs: 5 }) }) },
    sport: 'wingfoil',
  },
  {
    name: 'fiche sans calcul : le calcul se devine',
    text: (hz) => sail(hz, { name: 'Bords', type: 'wingfoil' }),
    source: 'import',
    options: { record: sessionRecord({ sport: null }) },
    sport: 'wingfoil',
  },
];

/** Fichiers des sessions sur le disque, dans l'ordre d'écriture ; le fichier de réglages de l'appareil porte un identifiant tiré au sort. */
const sessionFiles = (): [string, string][] => [...files].filter(([path]) => path.startsWith('sessions/'));

/** Range une session sur une mémoire vide ; rend ce qui est sur le disque, et le résultat. */
const addOnce = async (text: string, source: SessionSource, options: AddOptions) => {
  reset();
  const { library, addGpx, sessionSummarySettings } = await openFresh();
  const result = await addGpx(text, source, options);
  const from = (options.record ?? null) as RecordWithoutSummary | null;
  // La formule d'avant le lot 161, gardée ici comme référence.
  const direct = analyzeGpx(
    text,
    options.sport !== undefined ? options.sport : from?.sport ?? undefined,
    from?.analysis,
    sessionSummarySettings(from, options.activityId ?? from?.activityId),
    options.test ? { ...from, test: options.test } : from
  );
  return { result, disk: sessionFiles(), session: result.file ? library.librarySession(result.file) : undefined, direct };
};

describe('addGpx : résumé par le worker', () => {
  for (const hz of [1, 5]) {
    for (const c of CASES) {
      it(`même fiche et même résumé en ligne et par le worker, ${c.name}, à ${hz} Hz`, async () => {
        const text = c.text(hz);
        const inline = await addOnce(text, c.source, c.options);
        useWorker();
        const worker = await addOnce(text, c.source, c.options);
        vi.unstubAllGlobals();
        expect(inline.result.status).toBe('added');
        expect(FakeWorker.posts).toHaveLength(1);
        expect(worker.result).toStrictEqual(inline.result);
        // Les fichiers, au caractère près : GPX et fiche.
        expect(worker.disk).toStrictEqual(inline.disk);
        expect(worker.session?.record).toStrictEqual(inline.session?.record);
        expect(worker.session?.record.sport).toBe(c.sport);
        // Et le résumé d'avant le lot, par le calcul direct.
        expect(worker.session?.record.summary).toStrictEqual(worker.direct?.summary);
      });
    }
  }

  it('rend la main au fil de l’affichage pendant le calcul : rien n’est écrit avant sa réponse', async () => {
    useWorker();
    FakeWorker.hold = true;
    const { addGpx } = await openFresh();
    let finished = false;
    const adding = addGpx(run(1), 'enregistrement', { sport: 'running' }).then((r) => {
      finished = true;
      return r;
    });
    // Sans capteurs ni scan à attendre, plusieurs tours de boucle passent : c'est là que « Rangement… » se peint.
    for (let i = 0; i < 3; i++) await turn();
    expect(finished).toBe(false);
    expect(log.filter((l) => l.includes('sessions/'))).toEqual([]);
    expect(FakeWorker.instances[0].held).toHaveLength(1);
    FakeWorker.instances[0].release();
    expect((await adding).status).toBe('added');
    expect(log.some((l) => l.endsWith('.gpx'))).toBe(true);
  });

  it('envoie le GPX et les réglages résolus, ceux de l’activité imposée, jamais les capteurs ni un transfert', async () => {
    useWorker();
    const { addGpx } = await openFresh();
    const motion = new Uint8Array([1, 2, 3, 4]);
    const buffer = motion.buffer;
    const result = await addGpx(run(1), 'enregistrement', { sport: 'running', activityId: 'a-marche', motion });
    expect(result.status).toBe('added');
    expect(FakeWorker.posts).toHaveLength(1);
    const [request, ...transfer] = FakeWorker.posts[0] as [TrackRequest, ...unknown[]];
    expect(transfer).toEqual([]);
    expect(Object.keys(request).sort()).toEqual(['gpxText', 'id', 'kind', 'options']);
    expect(request.kind).toBe('summarize');
    const { activitySummarySettings } = await import('./summarySettings');
    expect(request.options).toMatchObject({ sport: 'running', activitySettings: { running: activitySummarySettings('a-marche')('running') } });
    expect(Object.keys((request.options as { activitySettings: object }).activitySettings)).toEqual(['running']);
    // Rien n'est détaché : `savePendingSession` (« Réessayer ») réutilise ces octets à chaque essai.
    expect(motion.buffer).toBe(buffer);
    expect(motion.byteLength).toBe(4);
    expect([...motion]).toEqual([1, 2, 3, 4]);
  });

  it('GPX illisible et trace trop courte : mêmes refus en ligne et par le worker, rien d’écrit', async () => {
    const one = gpxOf(sailRaw({ windDeg: 0, legs: [{ twa: 90, durationS: 0 }] }));
    const refusals = async () => {
      const { addGpx } = await openFresh();
      return [await addGpx('<gpx><trk>', 'import', {}), await addGpx(one, 'enregistrement', { sport: 'running' })];
    };
    const inline = await refusals();
    useWorker();
    const worker = await refusals();
    expect(worker).toStrictEqual(inline);
    expect(worker[0].status).toBe('invalid');
    expect(worker[0].message).toMatch(/illisible/);
    expect(worker[1]).toEqual({ status: 'invalid', file: null, message: 'Pas assez de points horodatés.' });
    expect(log.filter((l) => l.includes('sessions/'))).toEqual([]);
  });

  it('écriture en échec : l’erreur remonte, rien ne reste, et un nouvel essai range la session sous le même nom', async () => {
    useWorker();
    const { library, addGpx } = await openFresh();
    const text = run(1);
    refuseRecords = true;
    await expect(addGpx(text, 'enregistrement', { sport: 'running' })).rejects.toThrow('écriture refusée');
    refuseRecords = false;
    expect(log.some((l) => l.startsWith('write sessions/') && l.endsWith('.gpx'))).toBe(true);
    expect(sessionFiles()).toEqual([]);
    expect(library.readLibraryState().sessions).toEqual([]);
    const again = await addGpx(text, 'enregistrement', { sport: 'running' });
    expect(again.status).toBe('added');
    expect(again.file).not.toMatch(/-2\.gpx$/);
    expect(files.has(`sessions/${again.file}`)).toBe(true);
  });

  it('élagage : appliqué à l’enregistrement, capture entière s’il échoue, jamais à l’import', async () => {
    useWorker();
    const { addGpx } = await openFresh();
    const motion = new Uint8Array([9, 9, 9, 9]);
    pruneResult = new Uint8Array([9]);
    const pruned = await addGpx(sail(1), 'enregistrement', { sport: 'wingfoil', motion });
    expect(bytes.get(`sessions/${pruned.file?.replace(/\.gpx$/, '.imu')}`)).toEqual(new Uint8Array([9]));
    expect(motion.byteLength).toBe(4);

    reset();
    useWorker();
    const again = await openFresh();
    pruneResult = new Error('élagage impossible');
    const whole = await again.addGpx(sail(1), 'enregistrement', { sport: 'wingfoil', motion });
    expect(whole.status).toBe('added');
    expect(bytes.get(`sessions/${whole.file?.replace(/\.gpx$/, '.imu')}`)).toBe(motion);

    reset();
    useWorker();
    const imported = await openFresh();
    pruneResult = new Uint8Array([9]);
    const kept = await imported.addGpx(sail(1), 'import', { sport: 'wingfoil', motion });
    expect(bytes.get(`sessions/${kept.file?.replace(/\.gpx$/, '.imu')}`)).toBe(motion);
  });

  it('worker mort pendant le calcul : refait en ligne, la session est rangée pareil', async () => {
    const text = run(1);
    const inline = await addOnce(text, 'enregistrement', { sport: 'running' });
    reset();
    useWorker();
    FakeWorker.hold = true;
    const { addGpx } = await openFresh();
    const adding = addGpx(text, 'enregistrement', { sport: 'running' });
    await turn();
    FakeWorker.instances[0].onerror?.();
    expect((await adding).status).toBe('added');
    expect(sessionFiles()).toStrictEqual(inline.disk);
  });
});

describe('imports, par le même chemin', () => {
  const entry = (name: string, text: string) => ({
    name, key: name.replace(/\.gpx$/, ''), readText: async () => text, readBytes: async () => null,
  });
  const entries = () => [
    entry('a.gpx', run(1, { name: 'A', type: 'running' })),
    entry('illisible.gpx', '<gpx><trk>'),
    entry('vide.gpx', '  '),
    entry('b.gpx', gpxOf(sailRaw({ windDeg: 20, legs: upDownLegs(2, 60), startMs: Date.UTC(2026, 9, 3, 10) }), 'simple', { name: 'B', type: 'wingfoil' })),
    entry('a-encore.gpx', run(1, { name: 'A', type: 'running' })),
  ];

  it('même rapport et mêmes écritures, dans le même ordre, en ligne et par le worker, une session à la fois', async () => {
    const importAll = async () => {
      reset();
      const { library } = await openFresh();
      const report = await library.importEntries(entries());
      return { report, log: log.filter((l) => l.includes('sessions/')), disk: sessionFiles() };
    };
    const inline = await importAll();
    useWorker();
    const worker = await importAll();
    expect(worker.report).toStrictEqual(inline.report);
    expect(worker.log).toEqual(inline.log);
    expect(worker.disk).toStrictEqual(inline.disk);
    expect(worker.report.added).toHaveLength(2);
    expect(worker.report.invalid).toEqual(['illisible.gpx']);
    expect(worker.report.ignored).toEqual(['vide.gpx']);
    expect(worker.report.duplicates).toBe(1);
    expect(worker.report.existing).toEqual([worker.report.added[0]]);
    expect(worker.log.filter((l) => l.endsWith('.gpx')).map((l) => l.slice('write sessions/'.length))).toEqual(worker.report.added);
    // Trois GPX non vides lisibles, un illisible : une demande par GPX, dans l'ordre.
    expect(FakeWorker.posts).toHaveLength(4);
  });

  it('attend la réponse de chaque session avant de passer à la suivante', async () => {
    useWorker();
    FakeWorker.hold = true;
    const { library } = await openFresh();
    const importing = library.importEntries(entries());
    for (let answered = 0; answered < 4; answered++) {
      for (let i = 0; i < 20 && FakeWorker.instances[0]?.held.length !== 1; i++) await turn();
      expect(FakeWorker.instances[0].held).toHaveLength(1);
      FakeWorker.instances[0].release();
    }
    const report = await importing;
    expect(report.added).toHaveLength(2);
    expect(report.duplicates).toBe(1);
  });
});

describe('plafond de taille d’une session à l’import (repris de Gtracker, lot 239)', () => {
  /** La trace, et un commentaire qui la porte juste au-delà du plafond de la liste. */
  const oversized = (): string => run(1).replace('</gpx>', `<!--${'x'.repeat(MAX_LISTED_FILE_BYTES)}--></gpx>`);

  it('GPX importé trop gros : refusé sans calcul ni écriture ; un enregistrement de même taille est rangé', async () => {
    useWorker();
    const { addGpx } = await openFresh();
    const big = oversized();
    expect(await addGpx(big, 'import', {})).toStrictEqual({ status: 'invalid', file: null, tooLarge: true, message: 'il dépasse 30 Mo' });
    expect(FakeWorker.posts).toHaveLength(0);
    expect(log.filter((l) => l.includes('sessions/'))).toEqual([]);
    expect((await addGpx(big, 'enregistrement', { sport: 'wingfoil' })).status).toBe('added');
  });

  it('dans un import de fichiers : nommé avec sa raison, sans nouvel essai, les autres rangés', async () => {
    const { library } = await openFresh();
    const entry = (name: string, text: string) => ({ name, key: name.replace(/\.gpx$/, ''), readText: async () => text, readBytes: async () => null });
    const report = await library.importEntries([entry('gros.gpx', oversized()), entry('a.gpx', run(1, { name: 'A', type: 'wingfoil' }))]);
    expect(report.failed).toEqual(['gros.gpx : il dépasse 30 Mo']);
    expect(report.retryable).toEqual([]);
    expect(report.invalid).toEqual([]);
    expect(report.added).toHaveLength(1);
  });
});

describe.each([1, 5])('enregistrement parti à la même seconde qu’une autre session (lot 389), à %i Hz', (hz) => {
  const raw = sailRaw({ windDeg: 20, legs: upDownLegs(2, 60), hz });
  const phone = gpxOf(raw);
  /** La montre, au même poignet et au même instant : quelques mètres à côté, et arrêtée 30 s plus tôt. */
  const watch = gpxOf(raw.slice(0, -30 * hz).map((p) => ({ ...p, lat: p.lat + 0.00003 })));
  const MARKS = [{ timeMs: Date.parse(String(raw[0].time)) + 5_000, lat: null, lon: null, label: 'Bouée' }];
  /** Rangement de l'enregistreur : ce qu'il efface ensuite dépend de ce qui est rendu ici. */
  const save = (library: Awaited<ReturnType<typeof openFresh>>['library'], text = phone, motion: Uint8Array | null = null) =>
    library.saveRecordedSession(text, 'wingfoil', 'voile', [], motion, MARKS);

  /** La mémoire du téléphone, la session de la montre recopiée par la synchronisation. */
  const withWatch = async (notes: string | null = null) => {
    const opened = await openFresh();
    const added = await opened.addGpx(watch, 'import', { sport: 'kite', record: sessionRecord({ source: 'import', sport: 'kite', name: notes }) });
    const watchFile = added.file!;
    const paths = [`sessions/${watchFile}`, `sessions/${watchFile.replace(/\.gpx$/, '.json')}`];
    return { ...opened, watchFile, before: paths.map((path) => [path, files.get(path)] as const) };
  };
  const gpxCount = (): number => sessionFiles().filter(([path]) => path.endsWith('.gpx')).length;

  it('la trace du téléphone est rangée à côté, avec sa fiche et ses capteurs ; celle de la montre n’est pas touchée', async () => {
    const { library, watchFile, before } = await withWatch('Au poignet');
    pruneResult = new Uint8Array([1, 2]);
    const { file, kept, location } = await save(library, phone, new Uint8Array([1, 2, 3]));
    expect(kept).toBe(true);
    expect(location).not.toBe('déjà dans la mémoire');
    expect(file).not.toBe(watchFile);
    expect(files.get(`sessions/${file}`)).toBe(phone);
    expect(library.librarySession(file!)?.record).toMatchObject({ source: 'enregistrement', activityId: 'voile', marks: MARKS, name: null });
    expect([...bytes.keys()]).toEqual([`sessions/${file!.replace(/\.gpx$/, '.imu')}`]);
    for (const [path, text] of before) expect(files.get(path)).toBe(text);
    // Celle qui vient d'être enregistrée est montrée : cachée, l'effacement de l'autre l'emporterait sans un mot.
    expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([file]);
    // Dite à part des vraies copies : elle ne s'efface pas comme un double.
    expect(library.readLibraryState()).toMatchObject({ duplicates: [], otherTracks: [watchFile] });
  });

  it.each([
    ['même fin à la seconde', raw, 'phone'],
    ['téléphone coupé avant la moitié', raw.slice(0, Math.floor(raw.length / 4)), 'watch'],
  ])('%s, montre annotée : la bonne est montrée ; la montre part avec l’enregistrement qui la cache, jamais l’inverse', async (_what, phoneRaw, shown) => {
    const whole = gpxOf(raw.map((p) => ({ ...p, lat: p.lat + 0.00003 })));
    const text = gpxOf(phoneRaw);
    for (const removed of ['phone', 'watch'] as const) {
      reset();
      const { library, addGpx } = await openFresh();
      const record = sessionRecord({ source: 'import', sport: 'wingfoil', name: 'Au poignet', notes: { comment: 'Belle heure', savedAt: 5 } as never });
      const watchFile = (await addGpx(whole, 'import', { record })).file!;
      const phoneFile = (await save(library, text)).file!;
      const file = { phone: phoneFile, watch: watchFile };
      const left = removed === 'watch' ? [file.phone] : shown === 'phone' ? [] : [file.watch];
      expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual([file[shown as 'phone' | 'watch']]);
      await library.removeSession(file[removed]);
      expect(sessionFiles().map(([path]) => path).filter((path) => path.endsWith('.gpx'))).toEqual(left.map((name) => `sessions/${name}`));
      expect(library.readLibraryState().sessions.map((s) => s.file)).toEqual(left);
    }
  });

  it('journal rejoué deux fois de suite, puis après un redémarrage : jamais de troisième copie', async () => {
    const { library } = await withWatch();
    const { file } = await save(library);
    for (let k = 0; k < 2; k++) expect(await save(library)).toEqual({ file, location: 'déjà dans la mémoire', kept: true });
    // Application tuée entre le GPX et sa fiche : la relecture en refait une, que le journal complète.
    await library.flushBeforeExit();
    files.delete(`sessions/${file!.replace(/\.gpx$/, '.json')}`);
    const { library: again } = await openFresh();
    expect(await save(again)).toEqual({ file, location: 'déjà dans la mémoire', kept: true });
    expect(again.librarySession(file!)?.record.marks).toEqual(MARKS);
    expect(gpxCount()).toBe(2);
    // Ce GPX ne dit pas d'où il vient : c'est le journal, aux mêmes points, qui le prouve (lot 391), jusque sur le disque.
    expect(again.librarySession(file!)?.record.source).toBe('enregistrement');
    expect(JSON.parse(files.get(`sessions/${file!.replace(/\.gpx$/, '.json')}`)!).source).toBe('enregistrement');
    expect(again.readLibraryState()).toMatchObject({ duplicates: [], otherTracks: [expect.not.stringMatching(file!)] });
  });

  it('un import plus long que le journal le tient, mais ce n’est pas prouvé que c’est lui (lot 391) : il reste un import', async () => {
    const { library, addGpx } = await openFresh();
    const { file } = await addGpx(phone, 'import', { sport: 'wingfoil' });
    expect((await save(library, gpxOf(raw.slice(0, -10 * hz)))).file).toBe(file);
    expect(library.librarySession(file!)?.record.source).toBe('import');
  });

  it('import (lot 391) : une session arrivée sous son nom depuis la dernière lecture du dossier n’est pas écrasée', async () => {
    const { addGpx } = await openFresh();
    const name = sessionFileName(Date.parse(String(raw[0].time)), 'wingfoil');
    const own = name.replace(/\.gpx$/, '-2.gpx');
    const there = [[name, watch], [name.replace(/\.gpx$/, '.json'), 'fiche de la montre'], [own.replace(/\.gpx$/, '.imu'), 'capteurs seuls']];
    for (const [one, text] of there) files.set(`sessions/${one}`, text);
    const { status, file } = await addGpx(phone, 'import', { sport: 'wingfoil' });
    expect([status, file]).toEqual(['added', name.replace(/\.gpx$/, '-3.gpx')]);
    expect(files.get(`sessions/${file}`)).toBe(phone);
    for (const [one, text] of there) expect(files.get(`sessions/${one}`)).toBe(text);
  });

  it('écriture refusée : l’erreur remonte, le journal reste, la montre est intacte, et un nouvel essai range la trace', async () => {
    const { library, before } = await withWatch();
    refuseRecords = true;
    for (let k = 0; k < 2; k++) await expect(save(library)).rejects.toThrow('écriture refusée');
    refuseRecords = false;
    expect(sessionFiles().sort()).toEqual([...before].sort());
    const { file } = await save(library);
    expect(files.get(`sessions/${file}`)).toBe(phone);
    expect(gpxCount()).toBe(2);
  });

  it('la session de la montre copiée depuis la dernière lecture du dossier, sous le nom que prendrait l’enregistrement : pas écrasée', async () => {
    const { library } = await openFresh();
    const name = sessionFileName(Date.parse(String(raw[0].time)), 'wingfoil');
    files.set(`sessions/${name}`, watch);
    files.set(`sessions/${name.replace(/\.gpx$/, '.json')}`, 'fiche de la montre');
    const { file } = await save(library);
    expect(file).toBe(name.replace(/\.gpx$/, '-2.gpx'));
    expect(files.get(`sessions/${file}`)).toBe(phone);
    expect(files.get(`sessions/${name}`)).toBe(watch);
    expect(files.get(`sessions/${name.replace(/\.gpx$/, '.json')}`)).toBe('fiche de la montre');
  });

  it('un enregistrement rangé plus court que son journal : la suite n’est pas perdue', async () => {
    const { library } = await openFresh();
    const short = await save(library, gpxOf(raw.slice(0, -10 * hz)));
    const whole = await save(library);
    expect(whole.file).not.toBe(short.file);
    expect(files.get(`sessions/${whole.file}`)).toBe(phone);
  });

  it('un import du même instant reste un doublon, comme avant : rien n’en est effacé ensuite', async () => {
    const { addGpx, watchFile } = await withWatch();
    expect(await addGpx(phone, 'import', {})).toMatchObject({ status: 'duplicate', file: watchFile });
    expect(gpxCount()).toBe(1);
  });
});

describe('résumé au-delà du délai du calcul de fond (lot 245)', () => {
  /** Tout résumé refusé à l'échéance de la file du fond, par l'erreur que le client lève alors. */
  const summariesTimeOut = (): void => {
    vi.doMock('../../library/trackWorkerClient', async (importOriginal) => {
      const original = await importOriginal<typeof import('../../library/trackWorkerClient')>();
      const timedOut = (): Error => Object.assign(new Error(original.TRACK_JOB_TIMEOUT_MESSAGE), { name: original.TRACK_JOB_TIMEOUT });
      const runInWorker = ((kind, gpxText, options) =>
        kind === 'summarize' ? Promise.reject(timedOut()) : original.runInWorker(kind, gpxText, options)) as typeof original.runInWorker;
      return { ...original, runInWorker };
    });
  };
  afterEach(() => {
    vi.doUnmock('../../library/trackWorkerClient');
  });

  it('un enregistrement n’est jamais refusé pour cela : l’erreur remonte, sans « refused », rien n’est écrit', async () => {
    summariesTimeOut();
    const { library, addGpx } = await openFresh();
    await expect(addGpx(run(1), 'enregistrement', { sport: 'running' })).rejects.toThrow('lecture trop longue : fichier refusé');
    const err = await library.saveRecordedSession(run(1), 'running', null).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    // Pas `refused` : le journal mis de côté est retenté, jamais copié comme illisible (`setAsideJournals.ts`).
    expect((err as { refused?: unknown }).refused).toBeUndefined();
    expect(sessionFiles()).toEqual([]);
  });

  it('un import est refusé avec sa raison, sans nouvel essai', async () => {
    summariesTimeOut();
    const { library, addGpx } = await openFresh();
    expect(await addGpx(run(1), 'import', {})).toStrictEqual({
      status: 'invalid', file: null, timedOut: true, message: 'lecture trop longue : fichier refusé',
    });
    const entry = { name: 'long.gpx', key: 'long', readText: async () => run(1), readBytes: async () => null };
    const report = await library.importEntries([entry]);
    expect(report.failed).toEqual(['long.gpx : lecture trop longue : fichier refusé']);
    expect(report.invalid).toEqual([]);
    expect(report.retryable).toEqual([]);
    expect(sessionFiles()).toEqual([]);
  });
});
