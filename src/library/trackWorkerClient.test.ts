import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kinematicsProfileOf, prepareTrack } from '../core/prepareTrack';
import { getSportProfile } from '../core/sportProfiles';
import { sessionRecord } from '../test/record.fixture';
import { gpxOf, sailRaw, upDownLegs } from '../test/sailing.fixture';
import { createAnalysisStore, type AnalyzeSailingOptions } from './analysisStore';
import { sessionColorTrack } from './sessionTrack';
import { summarizeGpx, summarizeGpxOptions } from './summarizeGpx';
import {
  FOND_JOB_TIMEOUT_MS, TRACK_QUEUE, analyzeOnKeptTrace, isTrackJobTimeout, resetTrackWorker, runInWorker,
} from './trackWorkerClient';
import { analysisMemoryKey, handleTrackRequest, type TrackRequest, type TrackResponse } from './trackWorkerProtocol';

/**
 * Client du worker des traces (lot 126 B), sous node par un faux worker : il répond par le vrai aiguillage
 * (`handleTrackRequest`), messages passés par un clonage structuré à l'aller et au retour, comme un vrai. Un seul
 * worker pour plusieurs demandes, réponses rendues par leur identifiant, worker mort ou refusé : calcul en ligne,
 * mêmes chiffres, mêmes erreurs. Deux files depuis le lot 235 : l'analyse ouverte et les résumés, chacune son worker.
 */

/** Faux worker : répond au tour suivant, sauf `hold`, où il garde les demandes jusqu'à `release`. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  static hold = false;
  /** Toutes les demandes reçues, tous workers confondus. */
  static sent: TrackRequest[] = [];
  onmessage: ((event: { data: TrackResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  held: TrackRequest[] = [];
  readonly url: string;
  readonly options: unknown;

  constructor(url: URL, options: unknown) {
    this.url = String(url);
    this.options = options;
    FakeWorker.instances.push(this);
  }

  postMessage(data: TrackRequest): void {
    const request = structuredClone(data);
    FakeWorker.sent.push(request);
    if (FakeWorker.hold) this.held.push(request);
    else queueMicrotask(() => this.answer(request));
  }

  answer(request: TrackRequest): void {
    if (!this.terminated) this.onmessage?.({ data: structuredClone(handleTrackRequest(request)) });
  }

  /** Rend les demandes gardées, dans l'ordre donné. */
  release(order: 'reverse' | 'same' = 'same'): void {
    const held = order === 'reverse' ? [...this.held].reverse() : [...this.held];
    this.held = [];
    for (const request of held) this.answer(request);
  }

  terminate(): void {
    this.terminated = true;
  }
}

const wing = kinematicsProfileOf(getSportProfile('wingfoil'));
const textA = gpxOf(sailRaw({ windDeg: 20, legs: upDownLegs(2, 60), hz: 5 }));
const textB = gpxOf(sailRaw({ windDeg: 200, legs: upDownLegs(3, 40), hz: 1, seed: 3 }));
const BAD = '<gpx><trk>';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** Erreur levée par un appel, ou `null`. */
const thrown = async (run: () => Promise<unknown>): Promise<Error | null> => {
  try {
    await run();
    return null;
  } catch (err) {
    return err as Error;
  }
};

afterEach(() => {
  resetTrackWorker();
  vi.unstubAllGlobals();
  FakeWorker.instances = [];
  FakeWorker.hold = false;
});

describe('runInWorker', () => {
  it('sans Worker : en ligne, le résultat de prepareTrack', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await runInWorker('prepare', textA, { profile: wing, fileName: 'a.gpx' })).toStrictEqual(prepareTrack(textA, { profile: wing, fileName: 'a.gpx' }));
  });

  it('un worker par file pour plusieurs demandes, module ES, mêmes résultats qu’en ligne', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const record = sessionRecord({ sport: 'wingfoil' });
    const options = summarizeGpxOptions(record, () => ({ thresholdOverride: 8, foil: true }));
    const [a, b, summary] = await Promise.all([
      runInWorker('prepare', textA, { profile: wing }),
      runInWorker('prepare', textB, {}),
      runInWorker('summarize', textA, options),
    ]);
    // Les deux lectures dans le worker de l'analyse, le résumé dans celui du fond : le même script, deux fois.
    expect(FakeWorker.instances).toHaveLength(2);
    for (const instance of FakeWorker.instances) {
      expect(instance.url).toMatch(/trackWorker\.ts/);
      expect(instance.options).toEqual({ type: 'module' });
    }
    expect(a).toStrictEqual(prepareTrack(textA, { profile: wing }));
    expect(b).toStrictEqual(prepareTrack(textB, {}));
    expect(summary).toStrictEqual(summarizeGpx(textA, options));
  });

  it('réponses dans le désordre : chacune rendue à sa demande', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const a = runInWorker('prepare', textA, {});
    const b = runInWorker('prepare', textB, {});
    FakeWorker.instances[0].release('reverse');
    expect(await a).toStrictEqual(prepareTrack(textA));
    expect(await b).toStrictEqual(prepareTrack(textB));
  });

  it('erreur du calcul : même nom et même message qu’en ligne', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const viaWorker = await thrown(() => runInWorker('prepare', BAD, {}));
    vi.stubGlobal('Worker', undefined);
    resetTrackWorker();
    const inline = await thrown(() => runInWorker('prepare', BAD, {}));
    expect(viaWorker).toBeInstanceOf(Error);
    expect(viaWorker?.message).toBe(inline?.message);
    expect(viaWorker?.name).toBe(inline?.name);
    expect(inline?.message).toMatch(/illisible/);
  });

  it('worker mort après avoir répondu : demandes en cours refaites en ligne, le suivant est recréé', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    await runInWorker('prepare', textB, {});
    FakeWorker.hold = true;
    const waiting = runInWorker('prepare', textA, { profile: wing });
    FakeWorker.instances[0].onerror?.();
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(await waiting).toStrictEqual(prepareTrack(textA, { profile: wing }));
    FakeWorker.hold = false;
    expect(await runInWorker('prepare', textB, {})).toStrictEqual(prepareTrack(textB));
    expect(FakeWorker.instances).toHaveLength(2);
  });

  it('worker mort avant toute réponse : en ligne jusqu’au rechargement', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const waiting = runInWorker('prepare', textB, {});
    FakeWorker.instances[0].onmessageerror?.();
    expect(await waiting).toStrictEqual(prepareTrack(textB));
    FakeWorker.hold = false;
    expect(await runInWorker('prepare', textA, {})).toStrictEqual(prepareTrack(textA));
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('création qui lève : en ligne, sans retenter', async () => {
    let attempts = 0;
    vi.stubGlobal('Worker', class {
      constructor() {
        attempts += 1;
        throw new Error('refusé');
      }
    });
    expect(await runInWorker('prepare', textB, {})).toStrictEqual(prepareTrack(textB));
    expect(await runInWorker('prepare', textB, {})).toStrictEqual(prepareTrack(textB));
    expect(attempts).toBe(1);
  });

  it('une réponse d’un worker déjà remplacé n’est rendue à personne', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const waiting = runInWorker('prepare', textB, {});
    const first = FakeWorker.instances[0];
    resetTrackWorker();
    // Refaite en ligne par l'oubli du worker ; sa réponse tardive ne change rien.
    first.terminated = false;
    first.release();
    await flush();
    expect(await waiting).toStrictEqual(prepareTrack(textB));
  });

  it('l’analyse ouverte ne passe pas derrière les résumés : chaque file son worker', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    expect(TRACK_QUEUE).toEqual({
      prepare: 'analyse', analyzeSailing: 'analyse', release: 'analyse', summarize: 'fond', colorTrack: 'fond', outingTrack: 'fond',
      comparePath: 'fond', profileMap: 'fond',
    });
    FakeWorker.hold = true;
    const record = sessionRecord({ sport: 'wingfoil' });
    const summary = runInWorker('summarize', textA, summarizeGpxOptions(record, () => ({ thresholdOverride: 8, foil: true })));
    const prepared = runInWorker('prepare', textB, {});
    expect(FakeWorker.instances).toHaveLength(2);
    const [fond, analyse] = FakeWorker.instances;
    expect(fond.held.map((r) => r.kind)).toEqual(['summarize']);
    expect(analyse.held.map((r) => r.kind)).toEqual(['prepare']);
    // La lecture rendue d'abord, le résumé toujours en attente.
    analyse.release();
    expect(await prepared).toStrictEqual(prepareTrack(textB));
    fond.release();
    expect(await summary).not.toBeNull();
  });

  it('un worker mort n’emporte pas l’autre file', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const record = sessionRecord({ sport: 'wingfoil' });
    await runInWorker('summarize', textA, summarizeGpxOptions(record, () => ({ thresholdOverride: 8, foil: true })));
    await runInWorker('prepare', textB, {});
    const [fond, analyse] = FakeWorker.instances;
    fond.onerror?.();
    expect(fond.terminated).toBe(true);
    expect(analyse.terminated).toBe(false);
    expect(await runInWorker('prepare', textA, {})).toStrictEqual(prepareTrack(textA));
    expect(FakeWorker.instances).toHaveLength(2);
  });
});

describe('runInWorker : analyse à voile de la session ouverte (lot 235)', () => {
  const profile = getSportProfile('wingfoil');
  const prepare = { fileName: 'a.gpx', profile: wing };
  const options: AnalyzeSailingOptions = {
    key: 'page', traceId: 1, prepare, sport: 'wingfoil', profile, thresholdKn: 11, windDeg: 25,
    color: { treatment: 'voile', sessionRange: null, activityRange: null, fallback: profile.speedRange },
  };
  /** Le résultat attendu, d'une mémoire neuve en ligne : mêmes fonctions, mêmes arguments. */
  const expected = () => createAnalysisStore().analyzeSailing(textA, options);

  it('par le worker, après sa lecture gardée : le résultat du calcul en ligne, passé par un message', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const prepared = await runInWorker('prepare', textA, { ...prepare, analysisKey: 'page', traceId: 1 });
    // La clé ne change rien à la trace rendue.
    expect(prepared).toStrictEqual(prepareTrack(textA, prepare));
    expect(analysisMemoryKey()).toBe('page');
    expect(await runInWorker('analyzeSailing', textA, options)).toStrictEqual(expected());
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('sans Worker : en ligne, mêmes chiffres', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await runInWorker('analyzeSailing', textA, options)).toStrictEqual(expected());
  });

  it('worker mort pendant le calcul : refait en ligne, mêmes chiffres', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    await runInWorker('prepare', textA, { ...prepare, analysisKey: 'page', traceId: 1 });
    FakeWorker.hold = true;
    const waiting = runInWorker('analyzeSailing', textA, options);
    FakeWorker.instances[0].onerror?.();
    expect(await waiting).toStrictEqual(expected());
  });

  it('release : vide la mémoire de la session, sans jamais créer de worker pour cela', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    await runInWorker('prepare', textB, { analysisKey: 'quittée' });
    resetTrackWorker();
    FakeWorker.instances = [];
    expect(analysisMemoryKey()).toBe('quittée');
    expect(await runInWorker('release', '', { key: 'quittée' })).toBeNull();
    expect(FakeWorker.instances).toHaveLength(0);
    expect(analysisMemoryKey()).toBeNull();
    // Avec un worker vivant, il reçoit la demande aussi.
    await runInWorker('prepare', textB, { analysisKey: 'ouverte' });
    expect(await runInWorker('release', '', { key: 'ouverte' })).toBeNull();
    expect(FakeWorker.instances).toHaveLength(1);
    expect(analysisMemoryKey()).toBeNull();
  });

  it('analyzeOnKeptTrace : la trace gardée, la demande part sans le texte du GPX, mêmes chiffres', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.sent = [];
    await runInWorker('prepare', textA, { ...prepare, analysisKey: 'page', traceId: 1 });
    expect(await analyzeOnKeptTrace(textA, options)).toStrictEqual(expected());
    expect(await analyzeOnKeptTrace(textA, { ...options, windDeg: 40 })).toStrictEqual(createAnalysisStore().analyzeSailing(textA, { ...options, windDeg: 40 }));
    expect(FakeWorker.sent.filter((r) => r.kind === 'analyzeSailing').map((r) => r.gpxText.length)).toEqual([0, 0]);
  });

  it('analyzeOnKeptTrace : trace libérée ou worker relancé, le texte repart une fois, mêmes chiffres', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.sent = [];
    await runInWorker('prepare', textA, { ...prepare, analysisKey: 'page', traceId: 1 });
    await runInWorker('release', '', { key: 'page' });
    expect(await analyzeOnKeptTrace(textA, options)).toStrictEqual(expected());
    const texts = () => FakeWorker.sent.filter((r) => r.kind === 'analyzeSailing').map((r) => r.gpxText.length);
    expect(texts()).toEqual([0, textA.length]);
    // La trace relue est gardée : la suivante repart sans texte.
    await analyzeOnKeptTrace(textA, options);
    expect(texts()).toEqual([0, textA.length, 0]);
    // Worker mort : le suivant ne tient rien, le texte repart une fois.
    FakeWorker.instances[0].onerror?.();
    expect(analysisMemoryKey()).toBe('page');
    await runInWorker('release', '', { key: 'page' });
    FakeWorker.sent = [];
    expect(await analyzeOnKeptTrace(textA, options)).toStrictEqual(expected());
    expect(texts()).toEqual([0, textA.length]);
  });

  it('analyzeOnKeptTrace sans Worker : en ligne, sans texte si la trace est gardée, avec sinon', async () => {
    vi.stubGlobal('Worker', undefined);
    await runInWorker('release', '', { key: 'page' });
    expect(await analyzeOnKeptTrace(textA, options)).toStrictEqual(expected());
    expect(await analyzeOnKeptTrace(textA, options)).toStrictEqual(expected());
  });
});

describe('runInWorker : trace colorée des vignettes et des images partagées (lot 245)', () => {
  it('par le worker du fond comme en ligne : le résultat de sessionColorTrack', async () => {
    const cases = [
      { gpx: textA, options: { sport: 'wingfoil', referenceOverrideMs: null, family: 'voile' } },
      { gpx: textB, options: { sport: 'kite', referenceOverrideMs: 6.5, family: 'voile' } },
      { gpx: textB, options: { sport: null, referenceOverrideMs: null, family: 'course' } },
    ] as const;
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.sent = [];
    const viaWorker = await Promise.all(cases.map(({ gpx, options }) => runInWorker('colorTrack', gpx, { ...options })));
    // Un seul worker, celui du fond : la file de l'analyse n'en a pas reçu.
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.sent.map((r) => r.kind)).toEqual(['colorTrack', 'colorTrack', 'colorTrack']);
    vi.stubGlobal('Worker', undefined);
    resetTrackWorker();
    const inline = await Promise.all(cases.map(({ gpx, options }) => runInWorker('colorTrack', gpx, { ...options })));
    cases.forEach(({ gpx, options }, i) => {
      const expected = sessionColorTrack(gpx, options.sport, options.referenceOverrideMs, options.family);
      expect(expected?.points.length).toBeGreaterThan(100);
      expect(viaWorker[i]).toStrictEqual(expected);
      expect(inline[i]).toStrictEqual(expected);
    });
    expect(viaWorker[0]?.suggested).not.toBeNull();
  });

  it('moins de deux points : `null` ; XML illisible : la même erreur par les deux chemins', async () => {
    const options = { sport: 'wingfoil', referenceOverrideMs: null, family: 'voile' } as const;
    const onePoint = gpxOf(sailRaw({ windDeg: 0, legs: upDownLegs(1, 60), hz: 1 }).slice(0, 1));
    vi.stubGlobal('Worker', FakeWorker);
    expect(await runInWorker('colorTrack', onePoint, options)).toBeNull();
    const viaWorker = await thrown(() => runInWorker('colorTrack', BAD, options));
    vi.stubGlobal('Worker', undefined);
    resetTrackWorker();
    expect(await runInWorker('colorTrack', onePoint, options)).toBeNull();
    const inline = await thrown(() => runInWorker('colorTrack', BAD, options));
    expect(viaWorker).toBeInstanceOf(Error);
    expect(viaWorker?.message).toBe(inline?.message);
    expect(viaWorker?.name).toBe(inline?.name);
  });

  it('une analyse demandée derrière des vignettes en attente reçoit sa réponse sans attendre les leurs', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const color = { sport: 'wingfoil', referenceOverrideMs: null, family: 'voile' } as const;
    FakeWorker.hold = true;
    const thumbnails = [textA, textB].map((gpx) => runInWorker('colorTrack', gpx, color));
    const background = FakeWorker.instances[0];
    const prepared = runInWorker('prepare', textA, { profile: wing });
    const analyse = FakeWorker.instances[1];
    analyse.release();
    expect(await prepared).toStrictEqual(prepareTrack(textA, { profile: wing }));
    expect(background.held).toHaveLength(2);
    background.release();
    expect(await Promise.all(thumbnails)).toStrictEqual([textA, textB].map((gpx) => sessionColorTrack(gpx, 'wingfoil', null, 'voile')));
  });
});

describe('runInWorker : délai de la file du fond (lot 245)', () => {
  const options = summarizeGpxOptions(sessionRecord({ sport: 'wingfoil' }), () => ({ thresholdOverride: 8, foil: true }));
  const color = { sport: 'wingfoil', referenceOverrideMs: null, family: 'voile' } as const;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('worker muet : à l’échéance, la plus ancienne refusée par une erreur nommée, la suivante servie par un worker neuf, jamais en ligne', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const stuck = thrown(() => runInWorker('summarize', textA, options));
    let settled = false;
    const next = runInWorker('summarize', textB, options).finally(() => {
      settled = true;
    });
    const first = FakeWorker.instances[0];
    vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS - 1);
    await flush();
    expect(first.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    const refused = await stuck;
    expect(refused?.message).toBe('lecture trop longue : fichier refusé');
    expect(isTrackJobTimeout(refused)).toBe(true);
    expect(isTrackJobTimeout(new Error('lecture trop longue : fichier refusé'))).toBe(false);
    expect(first.terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(2);
    const fresh = FakeWorker.instances[1];
    expect(fresh.held.map((r) => r.gpxText)).toEqual([textB]);
    // Rien refait sur le fil de l'affichage : la suivante attend son worker neuf.
    await flush();
    expect(settled).toBe(false);
    // Réponse tardive du worker arrêté : rendue à personne.
    first.terminated = false;
    first.release();
    await flush();
    expect(settled).toBe(false);
    fresh.release();
    expect(await next).toStrictEqual(summarizeGpx(textB, options));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('le délai se réarme à chaque réponse : une file lente mais vivante ne refuse rien', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const all = Promise.all([textA, textB, textA].map((gpx) => runInWorker('colorTrack', gpx, color)));
    const worker = FakeWorker.instances[0];
    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS - 1000);
      worker.answer(worker.held.shift()!);
    }
    vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS - 1000);
    worker.release();
    expect(await all).toStrictEqual([textA, textB, textA].map((gpx) => sessionColorTrack(gpx, 'wingfoil', null, 'voile')));
    expect(FakeWorker.instances).toHaveLength(1);
    expect(worker.terminated).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('journal du programme Windows (élément 350)', () => {
    /** Lignes reçues par la coquille. */
    let lines: string[] = [];
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      lines = [];
      vi.stubGlobal('window', {
        trackerBureau: {
          memoire: { ouvrir: async () => null },
          noter: async ({ texte }: { texte: string }) => (lines.push(texte), { ok: true, valeur: null }),
        },
      });
      vi.stubGlobal('Worker', FakeWorker);
      FakeWorker.hold = true;
    });
    const kb = (text: string): number => Math.round(text.length / 1024);

    it('échéance passée : une ligne sur la demande abandonnée, une autre quand la suite finit, sans rien du GPX', async () => {
      const first = runInWorker('colorTrack', textB, color);
      const worker = FakeWorker.instances[0];
      vi.advanceTimersByTime(4000);
      const stuck = thrown(() => runInWorker('summarize', textA, options));
      const rest = [textB, textA].map((gpx) => runInWorker('colorTrack', gpx, color));
      vi.advanceTimersByTime(1000);
      worker.answer(worker.held.shift()!);
      await first;
      expect(lines).toEqual([]);
      vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS);
      expect(isTrackJobTimeout(await stuck)).toBe(true);
      const abandoned = `Calcul de fond : demande abandonnée (summarize ; ${kb(textA)} Ko ; envoyée depuis 61,0 s ; 2 derrière elle ; `
        + 'calcul lancé depuis 65,0 s, avait déjà répondu ; page visible)';
      expect(lines).toEqual([abandoned]);
      expect(abandoned.length).toBeLessThan(300);
      const fresh = FakeWorker.instances[1];
      // Une demande arrivée depuis ne compte pas dans la suite.
      const later = runInWorker('colorTrack', textB, color);
      vi.advanceTimersByTime(1500);
      fresh.answer(fresh.held.shift()!);
      expect(lines).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      fresh.answer(fresh.held.shift()!);
      expect(lines.slice(1)).toEqual(["Calcul de fond : suite finie après l'abandon (2 renvoyées, en 2,5 s)"]);
      fresh.release();
      await Promise.all([...rest, later]);
      expect(lines).toHaveLength(2);
    });

    it('seule demande, page cachée, calcul jamais répondu : une seule ligne', async () => {
      vi.stubGlobal('document', { visibilityState: 'hidden' });
      const stuck = thrown(() => runInWorker('outingTrack', textB, {} as never));
      vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS);
      await stuck;
      expect(lines).toEqual([
        `Calcul de fond : demande abandonnée (outingTrack ; ${kb(textB)} Ko ; envoyée depuis 60,0 s ; 0 derrière elle ; `
        + "calcul lancé depuis 60,0 s, n'avait jamais répondu ; page cachée)",
      ]);
    });

    it('relance morte : dite aussi, la suite refaite en ligne comme avant', async () => {
      const stuck = thrown(() => runInWorker('colorTrack', textA, color));
      const next = runInWorker('colorTrack', textB, color);
      vi.advanceTimersByTime(FOND_JOB_TIMEOUT_MS);
      await stuck;
      FakeWorker.instances[1].onerror?.();
      expect(await next).toStrictEqual(sessionColorTrack(textB, 'wingfoil', null, 'voile'));
      expect(lines.slice(1)).toEqual(["Calcul de fond : relance morte après l'abandon (1 sur 1 refaites par la page)"]);
    });

    it('réponse normale : aucune ligne', async () => {
      FakeWorker.hold = false;
      await runInWorker('summarize', textA, options);
      await runInWorker('prepare', textB, {});
      expect(lines).toEqual([]);
    });
  });

  it('ni pour la file de l’analyse, ni sans Worker', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.hold = true;
    const waiting = runInWorker('prepare', textB, {});
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10 * FOND_JOB_TIMEOUT_MS);
    FakeWorker.instances[0].release();
    expect(await waiting).toStrictEqual(prepareTrack(textB));
    vi.stubGlobal('Worker', undefined);
    resetTrackWorker();
    const inline = runInWorker('summarize', textA, options);
    expect(vi.getTimerCount()).toBe(0);
    expect(await inline).toStrictEqual(summarizeGpx(textA, options));
  });
});
