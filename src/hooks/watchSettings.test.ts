import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** La montre simulée : messages envoyés, écouteur. Les réglages, eux, sont les vrais (`watchTimer.test.ts` les simule). */
const watch = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], receive: undefined as unknown as (message: unknown) => void }));
vi.mock('../platform/watchApp', () => ({
  listenToWatchApp: async (onMessage: (m: unknown) => void) => { watch.receive = onMessage; return true; },
  sendToWatchApp: (m: Record<string, unknown>) => { watch.sent.push(m); },
  proposeWatchAppOpening: () => undefined,
}));

let settings: typeof import('../settings/storedSettings');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  watch.sent = [];
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined });
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v); }, removeItem: (k: string) => { memory.delete(k); } });
  settings = await import('../settings/storedSettings');
  (await import('./watchTimer')).startWatchTimer();
  await vi.advanceTimersByTimeAsync(0);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const lists = () => watch.sent.filter((m) => m.t === 'cfg');
const names = (list: unknown) => (list as [string, unknown][]).map(([name]) => name);
const add = (kind: 'fractionne' | 'timer', name: string) => settings.saveIntervalPreset(kind, name, { reps: 7, workS: 11, restS: 13 });

/** Une montre d'aujourd'hui, ouverte, qui garde déjà les listes d'ici. */
const upToDate = () => {
  watch.receive({ t: 'h', q: 1, m: 5, v: 0 });
  watch.receive({ t: 'h', q: 0, m: 6, v: lists()[0].v });
  watch.sent.length = 0;
};

describe('listes de la montre, redites jusqu’à ce qu’elle les garde (éléments 363 et 364)', () => {
  it('listes perdues après l’heure : redemandées, renvoyées, puis confirmées en un mot', async () => {
    watch.receive({ t: 'h', q: 1, m: 5, v: 0 });
    const { v } = lists()[0];
    expect(lists()[0]).toMatchObject({ a: expect.any(Array), p: expect.any(Array), u: [] });
    // Perdues : la montre redit sa version, l'heure reçue ou non.
    watch.receive({ t: 'h', q: 0, m: 9, v: 0 });
    expect(lists()).toHaveLength(2);
    expect(lists()[1]).toStrictEqual(lists()[0]);
    // Gardées : la version seule, une fois, et plus rien.
    watch.receive({ t: 'h', q: 1, m: 12, v });
    expect(lists()[2]).toStrictEqual({ t: 'cfg', v });
    await vi.advanceTimersByTimeAsync(120_000);
    watch.receive({ t: 'h', q: 0, m: 15, v });
    expect(lists()).toHaveLength(3);
  });

  it('changement perdu : redit, puis arrêté à l’accusé ; une séance effacée disparaît ; borné sans réponse', async () => {
    upToDate();
    add('timer', 'Muscu salle');
    await vi.advanceTimersByTimeAsync(3100);
    expect(names(lists()[0].u)).toStrictEqual(['Muscu salle']);
    await vi.advanceTimersByTimeAsync(8100);
    expect(lists()).toHaveLength(3);
    watch.receive({ t: 'h', q: 0, m: 7, v: lists()[0].v });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toHaveLength(3);
    settings.removeShownPreset('timer', settings.intervalSettings.timer.get().presets[0]);
    await vi.advanceTimersByTimeAsync(3100);
    expect(lists().at(-1)?.u).toStrictEqual([]);
    // Montre partie : quinze essais, pas plus.
    await vi.advanceTimersByTimeAsync(600_000);
    expect(lists()).toHaveLength(3 + 15);
  });

  it('la dernière séance lancée, une fois effacée, ne revient pas sur la montre', async () => {
    upToDate();
    add('fractionne', 'Essai');
    settings.rememberIntervalWorkout('fractionne', { reps: 7, workS: 11, restS: 13 });
    await vi.advanceTimersByTimeAsync(3100);
    expect(names(lists().at(-1)?.p)[0]).toBe('Essai');
    const mine = settings.intervalSettings.fractionne.get().presets.find((p) => p.name === 'Essai')!;
    settings.removeShownPreset('fractionne', mine);
    await vi.advanceTimersByTimeAsync(3100);
    expect(names(lists().at(-1)?.p)).toStrictEqual(settings.intervalSettings.fractionne.get().presets.map((p) => p.name));
  });

  it('un changement défait avant l’envoi ne renvoie rien', async () => {
    upToDate();
    add('fractionne', 'Neuve');
    settings.removeShownPreset('fractionne', settings.intervalSettings.fractionne.get().presets.at(-1)!);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(watch.sent).toHaveLength(0);
  });

  it('montre d’avant : les listes à chaque demande et à chaque changement, une seule fois', async () => {
    watch.receive({ t: 'h', q: 0, m: 5 });
    expect(watch.sent).toHaveLength(0);
    watch.receive({ t: 'h', q: 1, m: 5 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toHaveLength(1);
    add('fractionne', 'Neuve');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toHaveLength(2);
    expect(names(lists()[1].p)).toContain('Neuve');
  });
});
