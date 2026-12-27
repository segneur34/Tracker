import { describe, expect, it } from 'vitest';
import {
  SESSION_SORT_OPTIONS, commonSortUnits, isSessionSort, ordersBy, readSessionOrder, sessionGroupCount, sessionGroupLabel, sessionOrder, sortBySession,
  sortSessions, type SessionGroup, type SessionSort,
} from './sessionSort';

type TestSession = { name: string } & Parameters<typeof sortSessions>[0][number];

const session = (name: string, startMs: number, durationMs: number, distanceM: number, maxSpeedMs: number, sport: 'wingfoil' | 'muscu' = 'wingfoil', movingTimeS: number | null = null) =>
  ({ name, record: { sport, summary: { startMs, endMs: startMs + durationMs, distanceM, maxSpeedMs, movingTimeS } } }) as never as TestSession;

const names = (list: { name: string }[]) => list.map((s) => s.name).join(',');
/** Liste d'un seul tri, comme avant le lot 372. */
const single = (list: TestSession[], sort: SessionSort) => {
  const groups = sortSessions(list, sessionOrder(sort, null));
  expect(groups.map((g) => g.kind)).toEqual(['all']);
  return names(groups[0].items);
};
/** Paliers lus d'un coup : « a,b | c ». */
const read = (groups: SessionGroup<TestSession>[]) => groups.map((g) => names(g.items)).join(' | ');

describe('sortSessions, un seul tri', () => {
  const a = session('a', 1000, 60_000, 5000, 8);
  const b = session('b', 3000, 30_000, 9000, 6);
  const c = session('c', 2000, 90_000, 1000, 12);
  const gym = session('m', 4000, 120_000, 0, 0, 'muscu');

  it('récentes : la plus récente d\'abord', () => {
    expect(single([a, b, c], 'recent')).toBe('b,c,a');
  });
  it('distance, durée et vitesse max : du plus grand au plus petit', () => {
    expect(single([a, b, c], 'distance')).toBe('b,a,c');
    expect(single([a, b, c], 'duration')).toBe('c,a,b');
    expect(single([a, b, c], 'maxSpeed')).toBe('c,a,b');
  });
  it('vitesse moyenne : celle en mouvement, sans valeur en fin de liste par date', () => {
    const slow = session('lente', 1, 1000, 9000, 9, 'wingfoil', 3000);
    const fast = session('vive', 2, 9_000_000, 5000, 4, 'wingfoil', 1000);
    expect(single([a, slow, gym, fast, b], 'avgSpeed')).toBe('vive,lente,m,b,a');
  });
  it('sans valeur (muscu) : en fin de liste, par date', () => {
    expect(single([gym, a, b], 'distance')).toBe('b,a,m');
    expect(single([gym, a, b], 'duration')).toBe('m,a,b');
  });
  it('surf sans vague (vitesse max 0) : en fin de liste au tri « v. max », par date, avant une muscu', () => {
    const old = session('p1', 1500, 60_000, 500, 0);
    const recent = session('p2', 2500, 60_000, 500, 0);
    expect(single([old, gym, a, recent, b], 'maxSpeed')).toBe('a,b,p2,p1,m');
  });
  it('égalité : la plus récente d\'abord', () => {
    const x = session('x', 1000, 10_000, 100, 5);
    const y = session('y', 2000, 10_000, 100, 5);
    expect(single([x, y], 'distance')).toBe('y,x');
  });
  it('ne modifie pas la liste reçue', () => {
    const list = [a, b, c];
    sortSessions(list, { first: 'distance', then: null });
    sortSessions(list, { first: 'distance', then: 'duration' });
    expect(names(list)).toBe('a,b,c');
  });
  it('un second tri égal au premier est ignoré', () => {
    expect(read(sortSessions([a, b, c], { first: 'distance', then: 'distance' }))).toBe('b,a,c');
  });
  it('liste vide : aucun palier', () => {
    expect(sortSessions([], { first: 'distance', then: null })).toEqual([]);
    expect(sortSessions([], { first: 'distance', then: 'duration' })).toEqual([]);
  });
});

describe('sortSessions, deux tris', () => {
  /** Sorties d'une distance donnée (km) ; la durée croît avec le rang, sauf si `minutes` la donne. */
  const runs = (km: number[], minutes?: number[]) =>
    km.map((d, i) => session(`${d}`, 1000 * i, (minutes?.[i] ?? i + 1) * 60_000, d * 1000, 3));
  const byDistance = { first: 'distance', then: 'duration' } as const;

  it('des valeurs proches se rangent ensemble, et le second tri les classe', () => {
    const groups = sortSessions(runs([57.46, 57.54], [90, 80]), byDistance);
    expect(read(groups)).toBe('57.46,57.54');
    expect(groups[0]).toMatchObject({ kind: 'near', from: 57_460, to: 57_540 });
  });
  it('des valeurs éloignées sont séparées, la plus grande en tête', () => {
    expect(read(sortSessions(runs([5, 20, 10]), byDistance))).toBe('20 | 10 | 5');
  });
  it('le second tri vaut dans chaque palier', () => {
    expect(read(sortSessions(runs([10, 10.2, 5, 10.4, 5.1], [50, 70, 20, 60, 30]), byDistance))).toBe('10.2,10.4,10 | 5.1,5');
  });
  it('la coupure tombe au plus grand trou', () => {
    // De 8 à 9,8 : trop étalé ; le trou est entre 8,3 et 9,5.
    expect(read(sortSessions(runs([8, 8.3, 9.5, 9.8], [1, 2, 3, 4]), byDistance))).toBe('9.8,9.5 | 8.3,8');
  });
  it('chaîne continue de 5 à 15 km : aucun palier trop étalé, rien de perdu', () => {
    const list = runs(Array.from({ length: 101 }, (_, i) => 5 + i / 10));
    const groups = sortSessions(list, byDistance);
    expect(groups.length).toBeGreaterThan(5);
    for (const g of groups) expect(g.to! / g.from!).toBeLessThanOrEqual(SESSION_SORT_OPTIONS.spread);
    expect(groups.flatMap((g) => g.items.map((s) => s.name)).sort()).toEqual(list.map((s) => s.name).sort());
    for (let i = 1; i < groups.length; i++) expect(groups[i - 1].from!).toBeGreaterThan(groups[i].to!);
  });
  it('des centaines de valeurs très étalées passent, chacune dans son palier', () => {
    const list = Array.from({ length: 2000 }, (_, i) => session(`${i}`, i, 1000, 1.2 ** (i % 300) * (1 + i / 1e6), 3));
    expect(sortSessions(list, byDistance).reduce((n, g) => n + g.items.length, 0)).toBe(2000);
  });
  it('l\'étalement se règle', () => {
    expect(sortSessions(runs([10, 12]), byDistance)).toHaveLength(2);
    expect(sortSessions(runs([10, 12]), byDistance, { spread: 1.3 })).toHaveLength(1);
  });
  it('valeurs égales, ou une seule : un palier', () => {
    expect(sortSessions(runs([10, 10, 10]), byDistance)).toHaveLength(1);
    expect(sortSessions(runs([10]), byDistance)).toMatchObject([{ kind: 'near', from: 10_000, to: 10_000 }]);
  });
  it('l\'ordre reçu ne change rien', () => {
    const list = runs([5, 10, 10.5, 11, 12, 13, 20, 21], [4, 8, 1, 9, 3, 7, 2, 6]);
    expect(read(sortSessions([...list].reverse(), byDistance))).toBe(read(sortSessions(list, byDistance)));
  });
  it('sans la valeur du premier tri : dernier palier, classé par le second', () => {
    const gym = (name: string, minutes: number) => session(name, minutes, minutes * 60_000, 0, 0, 'muscu');
    const groups = sortSessions([gym('courte', 20), ...runs([10]), gym('longue', 60)], byDistance);
    expect(read(groups)).toBe('10 | longue,courte');
    expect(groups[1].kind).toBe('none');
    // Vitesse max nulle (surf sans vague) : pas une valeur.
    expect(sortSessions([session('sans vague', 1, 1000, 500, 0)], { first: 'maxSpeed', then: 'duration' })[0].kind).toBe('none');
  });
  it('« récentes » en premier : un palier par mois, à cheval sur l\'année', () => {
    const at = (name: string, date: Date, km: number) => session(name, date.getTime(), 1000, km * 1000, 3);
    const list = [
      at('31 déc', new Date(2025, 11, 31, 23, 59), 8), at('1 jan', new Date(2026, 0, 1, 0, 0), 5), at('30 jan', new Date(2026, 0, 30), 9),
      at('2 déc', new Date(2025, 11, 2), 12), at('jan 2025', new Date(2025, 0, 15), 7),
    ];
    const groups = sortSessions(list, { first: 'recent', then: 'distance' });
    expect(read(groups)).toBe('30 jan,1 jan | 2 déc,31 déc | jan 2025');
    expect(groups.map((g) => sessionGroupLabel(g, 'recent', { speed: 'kmh', distance: 'km' }))).toEqual(['janvier 2026', 'décembre 2025', 'janvier 2025']);
  });
  it('range tout élément qui porte une session', () => {
    const items = runs([5, 20]).map((s, rank) => ({ rank, session: s }));
    expect(sortBySession(items, (item) => item.session, byDistance).map((g) => g.items[0].rank)).toEqual([1, 0]);
  });
});

describe('titres de palier', () => {
  const near = (from: number, to: number): SessionGroup<number> => ({ kind: 'near', from, to, items: [1, 2] });
  const land = { speed: 'kmh', distance: 'km' } as const;

  it('bornes dans l\'unité, écrite une fois ; une seule borne si elles s\'écrivent pareil', () => {
    expect(sessionGroupLabel(near(8400, 8900), 'distance', land)).toBe('8,4 à 8,9 km');
    expect(sessionGroupLabel(near(57_460, 57_540), 'distance', land)).toBe('57,5 km');
    expect(sessionGroupLabel(near(410, 450), 'distance', land)).toBe('0,41 à 0,45 km');
    expect(sessionGroupLabel(near(18_520, 20_372), 'distance', { speed: 'kn', distance: 'nm' })).toBe('10,0 à 11,0 NM');
    expect(sessionGroupLabel(near(55 * 60_000, 62 * 60_000), 'duration', land)).toBe('55 min à 1 h 02');
    expect(sessionGroupLabel(near(5, 5.5), 'avgSpeed', land)).toBe('18,0 à 19,8 km/h');
    expect(sessionGroupLabel(near(1000 / 360, 1000 / 330), 'avgSpeed', { speed: 'minkm', distance: 'km' })).toBe('6:00 à 5:30 /km');
  });
  it('liste entière sans titre, palier sans valeur nommé, nombre de sorties', () => {
    expect(sessionGroupLabel({ kind: 'all', from: null, to: null, items: [] }, 'distance', land)).toBeNull();
    expect(sessionGroupLabel({ kind: 'none', from: null, to: null, items: [] }, 'distance', land)).toBe('sans distance');
    expect(sessionGroupCount(near(1, 1))).toBe('2 sorties');
  });
  it('unités mêlées : km/h et kilomètres', () => {
    expect(commonSortUnits([{ speed: 'minkm', distance: 'km' }, { speed: 'minkm', distance: 'km' }])).toEqual({ speed: 'minkm', distance: 'km' });
    expect(commonSortUnits([{ speed: 'kn', distance: 'nm' }, { speed: 'minkm', distance: 'km' }])).toEqual(land);
    expect(commonSortUnits([])).toEqual(land);
  });
});

describe('tris retenus', () => {
  it('reconnaît un tri valide', () => {
    expect(isSessionSort('distance')).toBe(true);
    expect(isSessionSort('avgSpeed')).toBe(true);
    expect(isSessionSort('autre')).toBe(false);
  });
  it('relit une valeur d\'avant le lot 372, et retombe sur « récentes »', () => {
    expect(readSessionOrder({ sort: 'distance' })).toEqual({ first: 'distance', then: null });
    expect(readSessionOrder({ sort: 'distance', then: 'avgSpeed' })).toEqual({ first: 'distance', then: 'avgSpeed' });
    expect(readSessionOrder({ sort: 'distance', then: 'distance' })).toEqual({ first: 'distance', then: null });
    expect(readSessionOrder({ sort: 'distance', then: 'autre' })).toEqual({ first: 'distance', then: null });
    for (const stored of [null, undefined, {}, 'x', { sort: 'autre', then: 'distance' }]) expect(readSessionOrder(stored)).toEqual({ first: 'recent', then: null });
  });
  it('dit si un des deux tris est demandé', () => {
    expect(ordersBy({ first: 'recent', then: 'avgSpeed' }, 'avgSpeed')).toBe(true);
    expect(ordersBy({ first: 'recent', then: null }, 'avgSpeed')).toBe(false);
  });
});
