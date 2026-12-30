import { describe, expect, it, vi } from 'vitest';
import type { SessionRecord } from '../library/record';
import { COMPARE_PATH_VERSION } from '../library/comparePath';
import { createComparePathStore } from '../library/comparePathStore';
import { resetTrackWorker } from '../library/trackWorkerClient';
import { T0 } from '../test/geo.fixture';
import { sessionRecord } from '../test/record.fixture';
import { hillyRun } from '../test/track.fixture';
import { compareSources, createComparePathQueue } from './useComparePaths';

const NONE: ReadonlySet<string> = new Set();
const START = { start: { lat: 43.6, lon: 3.8 } };

/** Tours de la boucle d'événements : la lecture n'attend que des promesses. */
const turns = async (n = 300): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

const DAY_MS = 86_400_000;
const gpxOf = (day: number): string => {
  const rows = hillyRun([[100, 3, 0, 130]], 1, T0 + day * DAY_MS).map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele><time>${String(p.time)}</time></trkpt>`);
  return `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${rows.join('')}</trkseg></trk></gpx>`;
};
const run = (day: number, patch: Partial<SessionRecord> = {}): SessionRecord =>
  sessionRecord({ sport: 'running', ...patch }, { startMs: T0 + day * DAY_MS, endMs: T0 + day * DAY_MS + 100_000, elevationGainM: 0, ...START });

const setup = (text: string | null = null) => {
  const records = new Map([['a', run(0)], ['b', run(1)], ['c', run(2)]]);
  const backend = {
    text, writes: 0,
    read: async () => backend.text,
    write: async (next: string) => {
      backend.writes++;
      backend.text = next;
    },
  };
  const read: string[] = [];
  let busy = 0;
  let most = 0;
  const queue = createComparePathQueue(createComparePathStore(backend), async (file) => {
    read.push(file);
    most = Math.max(most, ++busy);
    await turns(5);
    busy--;
    const record = records.get(file);
    return record ? { gpx: file === 'c' ? 'pas un gpx' : gpxOf([...records.keys()].indexOf(file)), record } : null;
  });
  const sources = () => compareSources([...records.keys()], [...records].map(([file, record]) => ({ file, record })), 'T');
  return { queue, records, backend, read, sources, most: () => most };
};

describe('sorties à préparer', () => {
  it('celles de la liste qui se comparent et ont une trace, dans l’ordre demandé', () => {
    const sessions = [
      { file: 'pied', record: run(0) },
      { file: 'velo', record: run(1, { sport: 'cycling' }) },
      { file: 'fractionne', record: run(2, { sport: 'run-intervals' }) },
      { file: 'voile', record: run(3, { sport: 'wingfoil' }) },
      { file: 'muscu', record: run(4, { sport: 'muscu' }) },
      { file: 'sans-calcul', record: run(5, { sport: null }) },
      { file: 'sans-position', record: sessionRecord({ sport: 'running' }) },
      { file: 'non-demandee', record: run(6) },
    ];
    const wanted = ['velo', 'pied', 'fractionne', 'voile', 'muscu', 'sans-calcul', 'sans-position', 'inconnue'];
    expect(compareSources(wanted, sessions, 'T').map((s) => [s.file, s.key])).toEqual([['velo', 'T|velo'], ['pied', 'T|pied'], ['fractionne', 'T|fractionne']]);
  });
});

describe('file de la comparaison', () => {
  it('rien avant qu’un écran la demande ; une sortie à la fois ; tout gardé, rien n’est relu', async () => {
    const { queue, read, sources, backend, most } = setup();
    queue.want(sources(), new Set(['b']));
    await turns();
    expect(read).toEqual([]);
    queue.start();
    await turns(2000);
    expect(read).toEqual(['b', 'a', 'c']);
    expect(most()).toBe(1);
    const { tracks, done, total } = queue.state();
    expect([done, total]).toEqual([3, 3]);
    expect(tracks.get('a')!.startMs).toBe(T0);
    expect(tracks.get('a')!.lat.length).toBeGreaterThan(25);
    // GPX illisible : gardé sans trace.
    expect(tracks.get('c')).toBeNull();
    expect(backend.writes).toBe(1);
    // Au lancement suivant.
    const next = setup(backend.text);
    next.queue.want(next.sources(), NONE);
    next.queue.start();
    await turns();
    expect(next.read).toEqual([]);
    expect(next.queue.state().tracks.get('a')).toEqual(tracks.get('a'));
    expect(next.queue.state()).toMatchObject({ done: 0, total: 0 });
  });

  it('en pause pendant un enregistrement ; une altitude arrivée depuis fait relire la seule sortie touchée', async () => {
    const { queue, records, read, sources } = setup();
    queue.pause(true);
    queue.want(sources(), NONE);
    queue.start();
    await turns(1000);
    expect(read).toEqual([]);
    expect(queue.state()).toMatchObject({ done: 0, total: 3 });
    queue.pause(false);
    await turns(2000);
    expect(read).toEqual(['a', 'b', 'c']);
    const b = records.get('b')!;
    records.set('b', { ...b, summary: { ...b.summary, elevationGainM: 12 } });
    queue.want(sources(), NONE);
    await turns(1000);
    expect(read).toEqual(['a', 'b', 'c', 'b']);
    queue.stop();
  });

  /** Vrai dès qu'à un envoi, la file se dit réglée alors qu'une trace de `wanted` lui manque. */
  const watchEarly = ({ queue }: ReturnType<typeof setup>, wanted: ReturnType<typeof compareSources>) => {
    const seen = { early: false };
    queue.subscribe(() => {
      if (queue.isSettled(wanted) && wanted.some((s) => !queue.state().tracks.has(s.file))) seen.early = true;
    });
    return seen;
  };

  it('une sortie retirée de la liste puis redemandée, écran ouvert : relue dans le magasin, pas dans son GPX', async () => {
    const env = setup();
    const { queue, read, sources } = env;
    const [a, b, c] = sources();
    queue.want([a, b], NONE);
    queue.start();
    await turns(2000);
    expect(queue.isSettled([a, b])).toBe(true);
    queue.want([c], NONE);
    await turns(1000);
    expect(read).toEqual(['a', 'b', 'c']);
    const seen = watchEarly(env, [a, b]);
    queue.want([a, b], NONE);
    expect(queue.isSettled([a, b])).toBe(false);
    await turns(1000);
    expect(read).toEqual(['a', 'b', 'c']);
    expect([...queue.state().tracks.keys()]).toEqual(['a', 'b']);
    expect([queue.isSettled([a, b]), seen.early]).toEqual([true, false]);
  });

  it('réglée seulement quand plus rien ne viendra : seconde visite avec une sortie de plus, puis une empreinte changée', async () => {
    const env = setup();
    const { queue, records, sources } = env;
    const [a, b, c] = sources();
    queue.want([a, b], NONE);
    queue.start();
    await turns(2000);
    expect(queue.isSettled([a, b])).toBe(true);
    queue.stop();
    // Premier rendu de la seconde visite : les compteurs disent encore « 2 sur 2 ».
    expect(queue.state()).toMatchObject({ done: 2, total: 2 });
    expect([queue.isSettled([a, b]), queue.isSettled([a, b, c])]).toEqual([false, false]);
    const seen = watchEarly(env, [a, b, c]);
    queue.want([a, b, c], NONE);
    queue.start();
    expect(queue.isSettled([a, b, c])).toBe(false);
    await turns(2000);
    // Un GPX illisible est réglé, sans trace ; une liste refaite à l'identique le reste, avant même `want`.
    expect([queue.isSettled(sources()), seen.early]).toEqual([true, false]);
    const record = records.get('b')!;
    records.set('b', { ...record, summary: { ...record.summary, elevationGainM: 12 } });
    const changed = sources();
    expect(queue.isSettled(changed)).toBe(false);
    queue.want(changed, NONE);
    expect(queue.isSettled(changed)).toBe(false);
    await turns(1000);
    expect(queue.isSettled(changed)).toBe(true);
    // Un GPX introuvable aujourd'hui ne viendra plus pendant cette visite ; la suivante le réessaie.
    records.delete('a');
    queue.stop();
    queue.want([a], NONE);
    queue.want([{ ...a, fp: 'autre' }], NONE);
    queue.start();
    expect(queue.isSettled([{ ...a, fp: 'autre' }])).toBe(false);
    await turns(1000);
    expect([queue.isSettled([{ ...a, fp: 'autre' }]), queue.state().tracks.size]).toEqual([true, 0]);
  });

  it('document abîmé ou d’une autre version : refait, sans erreur', async () => {
    for (const text of ['{"version":', JSON.stringify({ version: COMPARE_PATH_VERSION + 1, entries: {} }), '[]']) {
      const { queue, read, sources, backend } = setup(text);
      queue.want(sources(), NONE);
      queue.start();
      await turns(2000);
      expect(read).toEqual(['a', 'b', 'c']);
      expect(Object.keys(JSON.parse(backend.text!).entries)).toEqual(['T|a', 'T|b', 'T|c']);
    }
  });

  it('le calcul demandé au worker rend la même trace qu’en ligne', async () => {
    const inline = setup();
    inline.queue.want(inline.sources(), NONE);
    inline.queue.start();
    await turns(2000);
    // Worker qui répond par le vrai aiguillage, messages clonés.
    const { handleTrackRequest } = await import('../library/trackWorkerProtocol');
    const kinds: string[] = [];
    vi.stubGlobal('Worker', class {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      postMessage(request: Parameters<typeof handleTrackRequest>[0]) {
        kinds.push(request.kind);
        const response = structuredClone(handleTrackRequest(structuredClone(request)));
        void Promise.resolve().then(() => this.onmessage?.({ data: response }));
      }
      terminate() {}
    });
    resetTrackWorker();
    try {
      const other = setup();
      other.queue.want(other.sources(), NONE);
      other.queue.start();
      await turns(2000);
      expect(kinds).toEqual(['comparePath', 'comparePath', 'comparePath']);
      expect(other.queue.state().tracks).toEqual(inline.queue.state().tracks);
    } finally {
      vi.unstubAllGlobals();
      resetTrackWorker();
    }
  });
});
