import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SummarizeGpxOptions } from '../../library/summarizeGpx';
import { parseRecordWithRaw, serializeRecord, type SessionAnalysis } from '../../library/record';
import type { AnalyzedGpx } from '../../library/summaryOptions';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';
import { sessionRecord } from '../../test/record.fixture';
import { gpxOf, sailRaw, upDownLegs } from '../../test/sailing.fixture';

/**
 * « Enregistrer la session » et l'altitude du terrain refont le résumé hors du fil de l'affichage (lot 315 B) :
 * mêmes chiffres qu'en ligne (`analyzeGpx`), et un changement fait pendant le calcul n'est jamais recouvert par un
 * résumé calculé avant lui (comme la file des résumés, `summaryQueue.test.ts`).
 */

const files = new Map<string, string>();
const log: string[] = [];
const fakeFolder: MemoryFolder = createFakeFolder(files, log);

/** Un appel de `runInWorker('summarize', …)` retenu : il ne rend sa réponse qu'à `resolve`. */
interface HeldCall {
  options: SummarizeGpxOptions;
  resolve: (analyzed: AnalyzedGpx | null) => void;
}

/** Appels retenus, à la place du calcul, tant que `hold` est vrai ; sinon le calcul réel (en ligne, sans worker). */
const held: HeldCall[] = [];
let hold = false;
/** Réglages de chaque calcul, relevés, qu'il soit retenu ou non. */
const seen: SummarizeGpxOptions[] = [];

const text = gpxOf(sailRaw({ windDeg: 20, legs: upDownLegs(4, 60), hz: 1 }));

const analysis = (patch: Partial<SessionAnalysis>): SessionAnalysis => ({
  windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null,
  pumping: null, waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 1, ...patch,
});

const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));
const waitFor = async (what: string, done: () => boolean): Promise<void> => {
  for (let i = 0; i < 10_000 && !done(); i++) await turn();
  if (!done()) throw new Error(`attendu : ${what}`);
};

const openFresh = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: fakeFolder }),
    pendingFolder: () => null,
  }));
  vi.doMock('../../library/trackWorkerClient', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../library/trackWorkerClient')>();
    return {
      ...real,
      runInWorker: (kind: string, gpx: string, options: SummarizeGpxOptions) => {
        if (kind !== 'summarize') return (real.runInWorker as (...args: unknown[]) => unknown)(kind, gpx, options);
        seen.push(options);
        if (!hold) return real.runInWorker('summarize', gpx, options);
        return new Promise<AnalyzedGpx | null>((resolve) => held.push({ options, resolve }));
      },
    };
  });
  const library = await import('../useSessionLibrary');
  const settings = await import('./summarySettings');
  const options = await import('../../library/summaryOptions');
  await library.openLibrary();
  // Premier tour : la file des résumés peut refaire celui de la fiche d'essai, en ligne.
  await waitFor('balayage fini', () => library.readLibraryState().scanning === null && library.readLibraryState().sessions.length === 1);
  for (let i = 0; i < 5; i++) await turn();
  return { library, settings, options };
};

const diskRecord = () => parseRecordWithRaw(files.get('sessions/a.json') ?? '')?.parts;

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  files.clear();
  log.length = 0;
  held.length = 0;
  seen.length = 0;
  hold = false;
  files.set('sessions/a.gpx', text);
  files.set('sessions/a.json', serializeRecord(sessionRecord({ gpx: 'a.gpx', sport: 'wingfoil', activityId: 'wingfoil', title: null })));
  stopTestTimers = trackTestTimers();
});
afterEach(() => {
  stopTestTimers();
  vi.doUnmock('../../platform/memoryFolder');
  vi.doUnmock('../../library/trackWorkerClient');
});

describe('resummarize par le worker : mêmes résumés qu’en ligne', () => {
  it('un seuil et une allure saisis : le résumé de la fiche est celui d’analyzeGpx, au chiffre près', async () => {
    const { library, settings, options } = await openFresh();
    const before = library.readLibraryState().sessions[0].record;
    seen.length = 0;
    library.updateSessionRecord('a.gpx', { analysis: analysis({ referenceSpeedMs: 5, activeThreshold: 7 }) });
    await waitFor('résumé refait', () => seen.length === 1 && library.readLibraryState().sessions[0].record.summary !== before.summary);
    const after = library.readLibraryState().sessions[0].record;
    const online = options.analyzeGpx(text, after.sport, after.analysis, settings.sessionSummarySettings(after), after);
    expect(online).not.toBeNull();
    expect(after.summary).toStrictEqual(options.withSummary({ ...after, summary: before.summary }, online!.summary).summary);
    // Des données seulement : les réglages traversent un message vers le worker.
    expect(structuredClone(seen[0])).toStrictEqual(seen[0]);
  });

  it('summarizeGpxText : le résumé d’analyzeGpx avec les réglages de l’activité', async () => {
    const { settings, options } = await openFresh();
    const viaWorker = await settings.summarizeGpxText(text, 'wingfoil', 'wingfoil');
    const online = options.analyzeGpx(text, 'wingfoil', null, settings.activitySummarySettings('wingfoil'))?.summary ?? null;
    expect(viaWorker).not.toBeNull();
    expect(viaWorker).toStrictEqual(online);
    expect(await settings.summarizeGpxText('<gpx></gpx>', 'wingfoil', 'wingfoil')).toBeNull();
  });
});

describe('resummarize : la fiche relue quand le résumé revient', () => {
  /** Résumé d'essai : parti d'une minute de plus que celui de la fiche, pour le reconnaître. */
  const analyzedAfter = (library: Awaited<ReturnType<typeof openFresh>>['library'], minutes: number): AnalyzedGpx => ({
    summary: { ...library.readLibraryState().sessions[0].record.summary, startMs: Date.UTC(2026, 8, 23, 12, minutes, 0) },
    sport: 'wingfoil',
    title: null,
  });

  it('nom saisi pendant le calcul : gardé avec le résumé, sans second calcul', async () => {
    const { library } = await openFresh();
    hold = true;
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 7 }) });
    await waitFor('un calcul demandé', () => held.length === 1);
    library.updateSessionRecord('a.gpx', { name: 'Au large' });
    held[0].resolve(analyzedAfter(library, 11));
    await waitFor('résumé posé', () => library.readLibraryState().sessions[0].record.summary.startMs === Date.UTC(2026, 8, 23, 12, 11, 0));
    await waitFor('fiche écrite', () => diskRecord()?.summary?.startMs === Date.UTC(2026, 8, 23, 12, 11, 0));
    expect(held).toHaveLength(1);
    expect(library.readLibraryState().sessions[0].record.name).toBe('Au large');
    expect(diskRecord()?.name).toBe('Au large');
  });

  it('seuil changé pendant le calcul : le résumé de l’ancien seuil n’est jamais posé, celui du nouveau l’est', async () => {
    const { library } = await openFresh();
    const startBefore = library.readLibraryState().sessions[0].record.summary.startMs;
    hold = true;
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 7 }) });
    await waitFor('un calcul demandé', () => held.length === 1);
    expect(held[0].options.analysis?.activeThreshold).toBe(7);
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 3 }) });
    held[0].resolve(analyzedAfter(library, 11));
    await waitFor('un second calcul', () => held.length >= 2);
    expect(held[1].options.analysis?.activeThreshold).toBe(3);
    expect(library.readLibraryState().sessions[0].record.summary.startMs).toBe(startBefore);
    held[1].resolve(analyzedAfter(library, 13));
    await waitFor('résumé posé', () => library.readLibraryState().sessions[0].record.summary.startMs === Date.UTC(2026, 8, 23, 12, 13, 0));
    await waitFor('fiche écrite', () => diskRecord()?.summary?.startMs === Date.UTC(2026, 8, 23, 12, 13, 0));
    expect(diskRecord()?.analysis?.activeThreshold).toBe(3);
  });
});

describe('« Enregistrer la session » : vent, manœuvres et part du vol pompée dans le résumé refait', () => {
  /** Mémoire ouverte, la part du vol pompée déjà posée par l'analyse au seuil d'avant ; les calculs suivants sont retenus. */
  const opened = async () => {
    const app = await openFresh();
    app.library.updateSessionRecord('a.gpx', { pumpingShare: 0.3 });
    hold = true;
    const summary = () => app.library.readLibraryState().sessions[0].record.summary;
    expect(summary().pumpingShare).toBe(0.3);
    /** Rend le vrai résumé du calcul retenu, et attend qu'il soit posé. */
    const answer = async (): Promise<void> => {
      await waitFor('un calcul demandé', () => held.length === 1);
      const { record } = app.library.readLibraryState().sessions[0];
      const analyzed = app.options.analyzeGpx(text, record.sport, held[0].options.analysis, app.settings.sessionSummarySettings(record), record);
      held[0].resolve(analyzed);
      await waitFor('résumé posé', () => summary().optionsKey === analyzed?.summary.optionsKey);
    };
    return { ...app, summary, answer };
  };

  it('seuil enregistré, l’analyse écrit sa valeur neuve avant que le résumé refait n’arrive : elle survit', async () => {
    const { library, summary, answer } = await opened();
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 7 }) });
    library.updateSessionRecord('a.gpx', { pumpingShare: 0.5 });
    await answer();
    expect(summary().pumpingShare).toBe(0.5);
    await waitFor('fiche écrite', () => diskRecord()?.summary?.optionsKey === summary().optionsKey);
    expect(diskRecord()?.summary).toEqual(summary());
  });

  it('de même si la valeur neuve est égale à l’ancienne, ou si elle vient après le résumé', async () => {
    const { library, summary, answer } = await opened();
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 7 }) });
    library.updateSessionRecord('a.gpx', { pumpingShare: 0.3 });
    await answer();
    expect(summary().pumpingShare).toBe(0.3);
    held.length = 0;
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 5 }) });
    await answer();
    library.updateSessionRecord('a.gpx', { pumpingShare: 0.6 });
    expect(summary().pumpingShare).toBe(0.6);
  });

  it('seuil enregistré, l’analyse fermée avant d’écrire : la valeur de l’ancien seuil ne reste pas', async () => {
    const { library, summary, answer } = await opened();
    library.updateSessionRecord('a.gpx', { analysis: analysis({ activeThreshold: 7 }) });
    await answer();
    expect(summary().pumpingShare).toBeUndefined();
  });

  it('vent enregistré : le résumé se refait, avec ce vent et ses manœuvres, sans l’analyse', async () => {
    const { library, summary, answer } = await opened();
    const before = summary();
    library.updateSessionRecord('a.gpx', { analysis: analysis({ windDeg: 200 }) });
    await answer();
    expect(summary().windDirDeg).toBe(200);
    expect(summary().maneuverResults).toBeDefined();
    expect(summary().maneuverResults).not.toEqual(before.maneuverResults);
  });
});
