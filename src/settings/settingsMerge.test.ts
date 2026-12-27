import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES } from '../core/activities';
import { EMPTY_RUNNER_PROFILE } from '../library/athleteProfile';
import type { GearGroup } from '../library/notes';
import { SPORT_FIELD_CLASSES, normalizedJson, type SettingsEdits, type SportFieldClass } from '../library/settingsFile';
import { MAX_INTERVAL_PRESETS } from '../recording/intervalTimer';
import { DEFAULT_INTERVAL_PRESETS } from './activityPresets';
import { PER_ACTIVITY_KEYS, type StoredSettings } from './activitySettings';
import { currentPreset, editsAfterFactoryReset, hasOwnElements, mergeSettings, readLocalSettingsEdits, trackSettingsEdits, type OtherSettings, type SeenSettings } from './settingsMerge';

type Values = Record<string, unknown>;

/** Un appareil : ses réglages, leurs dates, et ce qu'il a déjà lu de l'autre. */
interface Device {
  values: Values;
  edits: SettingsEdits;
  seen?: SeenSettings;
}

const values = (sport: Values, me?: Values): Values => ({
  'tracker.sportSettings': sport, ...(me ? { 'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, ...me } } } : {}),
});
const sportOf = (v: Values): StoredSettings => v['tracker.sportSettings'] as StoredSettings;
const meOf = (v: Values): Values => (v['tracker.runnerProfile'] as { me: Values }).me;
const group = (id: string, name: string, ...items: [string, string][]): GearGroup => ({ id, name, items: items.map(([i, n]) => ({ id: i, name: n })) });
const gear = (...groups: GearGroup[]) => ({ gearGroups: { running: groups } });
const listOf = (v: Values, activity = 'running') =>
  sportOf(v).gearGroups?.[activity]?.map((g) => [g.id, g.name, ...g.items.map((i) => `${i.id}=${i.name}`)]) ?? null;

const device = (v: Values, edits: SettingsEdits = {}): Device => ({ values: v, edits });
const change = (d: Device, now: number, sport: (s: StoredSettings) => Values, me?: Values): Device => {
  const next: Values = { ...d.values, 'tracker.sportSettings': sport(sportOf(d.values)) };
  if (me) next['tracker.runnerProfile'] = { me: { ...EMPTY_RUNNER_PROFILE, ...(d.values['tracker.runnerProfile'] ? meOf(d.values) : {}), ...me } };
  return { ...d, values: next, edits: trackSettingsEdits(d.edits, d.values, next, now) };
};
const take = (mine: Device, theirs: Device, extra: Partial<OtherSettings> = {}, floor = 0): Device => {
  const merged = mergeSettings(mine.values, mine.edits, { values: theirs.values, edits: theirs.edits, savedAt: 0, seen: mine.seen, ...extra }, floor);
  return { ...merged, seen: { at: extra.savedAt ?? 0, paths: merged.seen } };
};
/** Chacun lit le fichier de l'autre, tel qu'il était avant (`crossed`) ou l'un après l'autre. */
const exchange = (a: Device, b: Device, crossed: boolean): [Device, Device] => {
  const a2 = take(a, b);
  return [a2, take(b, crossed ? a : a2)];
};

describe('sort de chaque réglage (lot 361)', () => {
  it('chaque réglage rangé est classé : une question, fondu, choix retenu ou tenue', () => {
    // Un réglage ajouté à `StoredSettings` sans être classé ne compile pas ici.
    const classes: Record<keyof StoredSettings, SportFieldClass> = SPORT_FIELD_CLASSES;
    for (const key of PER_ACTIVITY_KEYS) expect(classes[key]).toBe(key === 'gearGroups' || key === 'hrZoneLines' ? 'fondu' : 'question');
    expect(Object.entries(classes).filter(([, c]) => c === 'fondu').map(([key]) => key).sort())
      .toEqual(['fitnessTests', 'gearGroups', 'hrZoneLines', 'intervalPresets', 'timerPresets']);
  });
});

describe('dates des changements d’ici', () => {
  const start = values(gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'])), { weightKg: 70 });

  it('date l’élément ajouté, changé ou retiré, et lui seul', () => {
    const next = values(gear(group('g1', 'Chaussures', ['i1', 'Route usée'], ['i3', 'Pointes'])), { weightKg: 71, hrMax: 190 });
    expect(trackSettingsEdits({}, start, next, 500)).toEqual({
      'piece/running/i1': { at: 500 }, 'piece/running/i3': { at: 500 }, 'piece/running/i2': { at: 500, removed: true },
      'profil/me/weightKg': { at: 500 }, 'profil/me/hrMax': { at: 500 },
    });
  });

  it('rend les mêmes dates quand rien de fondu ne change, l’ordre et un seuil compris', () => {
    const edits = { 'piece/running/i1': { at: 5 } };
    const next = { ...start, 'tracker.sportSettings': { ...sportOf(start), thresholds: { running: 3 }, moduleActivity: { course: 'running' } } };
    expect(trackSettingsEdits(edits, start, next, 500)).toBe(edits);
  });

  it('une horloge en retard ne date jamais avant le changement précédent', () => {
    const next = values(gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'])), { weightKg: 71 });
    expect(trackSettingsEdits({ 'profil/me/weightKg': { at: 9000 } }, start, next, 500)).toEqual({ 'profil/me/weightKg': { at: 9001 } });
  });

  it('activité supprimée : son matériel n’est pas daté comme retiré, ses dates sont oubliées', () => {
    const activities = [...DEFAULT_ACTIVITIES, { id: 'a-essai', name: 'Essai', base: 'running', color: '#d11a1a' }];
    const before = values({ activities, gearGroups: { 'a-essai': [group('g1', 'Mât', ['i1', '4 m'])] }, hrZoneLines: { 'a-essai': true } });
    const after = values({ activities: DEFAULT_ACTIVITIES, gearGroups: {}, hrZoneLines: {} });
    expect(trackSettingsEdits({ 'piece/a-essai/i1': { at: 5 }, 'zones/a-essai': { at: 6 }, 'test/vo2max': { at: 7 } }, before, after, 500))
      .toEqual({ 'test/vo2max': { at: 7 } });
  });
});

describe('première synchronisation avec un ordinateur neuf (lot 368)', () => {
  const YEARS = 5 * 365 * 86_400_000;
  const NOW = Date.UTC(2026, 11, 27);
  const phoneValues = values({
    ...gear(group('g1', 'Chaussures', ['i1', 'Route'])), thresholds: { wingfoil: 7 }, hrZoneLines: { running: true },
    intervalPresets: [...DEFAULT_INTERVAL_PRESETS],
  }, { name: 'Banc', weightKg: 70, hrMax: 190 });
  // Le téléphone d'avant les dates par élément (rien de daté), et celui qui les tient.
  const phones: [string, SettingsEdits][] = [['sans date', {}], ['daté', { 'profil/me/weightKg': { at: NOW - 1000 }, 'piece/running/i1': { at: NOW - 1000 } }]];

  it.each(phones)('le fichier d’un ordinateur vierge ne change aucun réglage du téléphone (%s), même son horloge décalée de 5 ans', (_nom, edits) => {
    for (const virgin of [values({}), values({ activities: DEFAULT_ACTIVITIES }), values({}, {}), { 'tracker.sportSettings': {}, 'tracker.runnerProfile': {} }]) {
      for (const savedAt of [NOW, NOW + YEARS, NOW - YEARS]) {
        const merged = mergeSettings(phoneValues, edits, { values: virgin, edits: {}, savedAt });
        expect(merged.values).toBe(phoneValues);
      }
    }
  });

  it('un profil saisi sur l’ordinateur, plus récent, remplace celui du téléphone : c’est ce que la garde des anciennes versions couvre', () => {
    const typed = device(values({}, { weightKg: 71 }), { 'profil/me/weightKg': { at: NOW } });
    for (const [, edits] of phones) {
      const merged = mergeSettings(phoneValues, edits, { values: typed.values, edits: typed.edits, savedAt: NOW });
      expect(meOf(merged.values)).toMatchObject({ weightKg: 71, name: 'Banc', hrMax: 190 });
    }
  });

  it('ce qu’un appareil est seul à porter : une saisie, un retrait, une autre date ; jamais les réglages de départ ni ce qu’il a reçu', () => {
    const phone = { values: phoneValues, edits: phones[1][1] };
    for (const virgin of [values({}), values({ activities: DEFAULT_ACTIVITIES }), values({}, {})]) {
      expect(hasOwnElements({ values: virgin }, [phone])).toBe(false);
      const received = mergeSettings(virgin, {}, { values: phone.values, edits: phone.edits, savedAt: NOW });
      expect(hasOwnElements(received, [phone])).toBe(false);
      expect(hasOwnElements(received, [])).toBe(true);
    }
    // Saisie d'avant les dates par élément, même valeur saisie à une autre date, pièce retirée.
    expect(hasOwnElements({ values: values({}, { weightKg: 80 }) }, [phone])).toBe(true);
    expect(hasOwnElements({ values: values({}, { weightKg: 70 }), edits: { 'profil/me/weightKg': { at: 5 } } }, [phone])).toBe(true);
    expect(hasOwnElements({ values: values({}), edits: { 'piece/running/i1': { at: 5, removed: true } } }, [phone])).toBe(true);
  });
});

describe('fusion des réglages de deux appareils', () => {
  const start = device(values(gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'])), { weightKg: 70 }));

  it('rien de neuf : l’objet reçu, sans aucune date', () => {
    const merged = mergeSettings(start.values, {}, { values: structuredClone(start.values), edits: {}, savedAt: 9 });
    expect(merged.values).toBe(start.values);
    expect(merged.edits).toEqual({});
  });

  it('retrait et renommage du même jour : le plus récent des deux, dans un sens ou l’autre', () => {
    const removed = (at: number) => change(start, at, () => gear(group('g1', 'Chaussures', ['i2', 'Trail'])));
    const renamed = (at: number) => change(start, at, () => gear(group('g1', 'Chaussures', ['i1', 'Route usée'], ['i2', 'Trail'])));
    for (const crossed of [false, true]) {
      for (const d of exchange(removed(100), renamed(200), crossed)) expect(listOf(d.values)).toEqual([['g1', 'Chaussures', expect.anything(), expect.anything()]]);
      for (const d of exchange(removed(200), renamed(100), crossed)) expect(listOf(d.values)).toEqual([['g1', 'Chaussures', 'i2=Trail']]);
    }
  });

  it('groupe retiré ici, pièce ajoutée dedans là-bas : la pièce reste, avec son groupe, sans les pièces retirées', () => {
    const removed = change(start, 200, () => gear());
    const added = change(start, 100, () => gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'], ['i3', 'Pointes'])));
    for (const crossed of [false, true]) {
      const [a, b] = exchange(removed, added, crossed);
      expect(listOf(a.values)).toEqual([['g1', 'Chaussures', 'i3=Pointes']]);
      expect(listOf(b.values)).toEqual([['g1', 'Chaussures', 'i3=Pointes']]);
    }
    // Option décochée ici : pareil, elle revient avec la pièce ; sans pièce neuve là-bas, elle reste décochée des deux côtés.
    const off = change(start, 200, () => ({ gearGroups: {} }));
    expect(listOf(take(off, added).values)).toEqual([['g1', 'Chaussures', 'i3=Pointes']]);
    const [a, b] = exchange(off, start, false);
    expect([listOf(a.values), listOf(b.values)]).toEqual([null, null]);
  });

  it('même groupe et même pièce créés des deux côtés : un seul de chaque, le même des deux côtés, rien d’autre de perdu', () => {
    const empty = device(values(gear()));
    const a = change(empty, 100, () => gear(group('gb', 'Voiles', ['pb', '5,5'], ['pc', '7'])));
    const b = change(empty, 200, () => gear(group('ga', 'voiles', ['pa', '5.5'], ['pd', '9'])));
    for (const crossed of [false, true]) {
      const [a2, b2] = exchange(a, b, crossed);
      const [a3, b3] = exchange(a2, b2, crossed);
      for (const d of [a2, b2, a3, b3]) {
        const [list] = sportOf(d.values).gearGroups!.running!;
        expect(sportOf(d.values).gearGroups!.running).toHaveLength(1);
        expect(list.id).toBe('ga');
        expect(list.items.map((i) => i.id).sort()).toEqual(['pa', 'pc', 'pd']);
      }
      expect([a3.values, b3.values]).toEqual([a2.values, b2.values]);
    }
  });

  it('un groupe déjà en double chez l’un reste en double', () => {
    const twice = device(values(gear(group('g1', 'Mât'), group('g2', 'Mât'))));
    expect(listOf(take(twice, device(values(gear(group('g1', 'Mât'))))).values)).toHaveLength(2);
  });

  it('une pièce neuve se range après celle qui la précède chez l’autre', () => {
    const theirs = change(start, 100, () => gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i3', 'Pointes'], ['i2', 'Trail'])));
    expect(listOf(take(start, theirs).values)).toEqual([['g1', 'Chaussures', 'i1=Route', 'i3=Pointes', 'i2=Trail']]);
  });

  it('activité que l’un n’a pas : son matériel attend, sans être ni pris ni retiré', () => {
    const activities = [...DEFAULT_ACTIVITIES, { id: 'a-essai', name: 'Essai', base: 'running', color: '#d11a1a' }];
    const theirs = device(values({ activities, gearGroups: { 'a-essai': [group('g1', 'Mât', ['i1', '4 m'])] } }), { 'piece/a-essai/i1': { at: 50 } });
    const merged = take(device(values({ activities: DEFAULT_ACTIVITIES })), theirs);
    expect(listOf(merged.values, 'a-essai')).toBeNull();
    expect(merged.edits).toEqual({});
    // L'activité arrivée ici, son matériel la suit.
    expect(listOf(take({ ...merged, values: values({ activities }) }, theirs).values, 'a-essai')).toEqual([['g1', 'Mât', 'i1=4 m']]);
  });

  describe('séances gardées', () => {
    const preset = (id: string, name: string, reps = 5) => ({ id, name, workout: { reps, workS: 40, restS: 20 } });
    const names = (d: Device) => sportOf(d.values).timerPresets?.map((p) => p.name) ?? null;

    it('une liste jamais écrite prend celle de l’autre, séances de départ retirées comprises', () => {
      const chosen = device(values({ intervalPresets: [DEFAULT_INTERVAL_PRESETS[2], preset('x', 'Pyramide')] }));
      const [a, b] = exchange(device(values({})), chosen, false);
      for (const d of [a, b]) expect(sportOf(d.values).intervalPresets?.map((p) => p.name)).toEqual(['20 × 30-30', 'Pyramide']);
      // Rien n'est écrit quand les deux en sont aux séances de départ.
      expect(take(device(values({})), device(values({}))).values).toEqual(values({}));
    });

    const ids = (d: Device) => sportOf(d.values).timerPresets!.map((p) => `${p.id}=${p.name}`);

    it('les numéros d’avant ne changent pas : une séance reçue, modifiée ou retirée ne renumérote aucune autre', () => {
      const old = device(values({ timerPresets: [preset('s1', 'A'), preset('s2', 'B'), preset('s3', 'C')] }));
      const added = change(old, 100, (s) => ({ timerPresets: [...s.timerPresets!, preset('neuve', 'D')] }));
      expect(ids(take(old, added))).toEqual(['s1=A', 's2=B', 's3=C', 'neuve=D']);
      const edited = change(old, 100, () => ({ timerPresets: [preset('s1', 'A', 9), preset('s2', 'B'), preset('s3', 'C')] }));
      expect(ids(take(old, edited))).toEqual(['s1=A', 's2=B', 's3=C']);
      expect(sportOf(take(old, edited).values).timerPresets![0].workout.reps).toBe(9);
      expect(ids(take(old, change(old, 100, () => ({ timerPresets: [preset('s1', 'A'), preset('s3', 'C')] }))))).toEqual(['s1=A', 's3=C']);
    });

    it('même numéro, séances différentes : chacun garde le numéro de la sienne, l’autre en change ; les gestes suivants visent la bonne', () => {
      const [a, b] = exchange(
        device(values({ timerPresets: [preset('s1', 'Commune'), preset('s4', 'X')] })),
        device(values({ timerPresets: [preset('s1', 'Commune'), preset('s4', 'Y', 8)] })), true,
      );
      expect(ids(a)).toEqual(['s1=Commune', expect.stringMatching(/^s4-\w+=Y$/), 's4=X']);
      expect(ids(b)).toEqual(['s1=Commune', expect.stringMatching(/^s4-\w+=X$/), 's4=Y']);
      // X modifiée là où elle a changé de numéro : modifiée partout, Y intacte.
      const xOnB = sportOf(b.values).timerPresets!.find((p) => p.name === 'X')!.id;
      const edited = change(b, 100, (s) => ({ timerPresets: s.timerPresets!.map((p) => (p.id === xOnB ? preset(xOnB, 'X', 12) : p)) }));
      const reps = (d: Device) => Object.fromEntries(sportOf(d.values).timerPresets!.map((p) => [p.name, p.workout.reps]));
      const [b2, a2] = exchange(edited, a, false);
      expect([reps(a2), reps(b2)]).toEqual([{ Commune: 5, X: 12, Y: 8 }, { Commune: 5, X: 12, Y: 8 }]);
      expect(take(a2, b2).values).toBe(a2.values);
      // X retirée là-bas avant que Y ne soit lue ici : Y ne prend pas le numéro de X, qu'une page peut encore montrer.
      const removed = change(b, 200, (s) => ({ timerPresets: s.timerPresets!.filter((p) => p.id !== xOnB) }));
      const onlyX = device(values({ timerPresets: [preset('s1', 'Commune'), preset('s4', 'X')] }));
      expect(ids(take(onlyX, removed))).toEqual(['s1=Commune', expect.stringMatching(/^s4-\w+=Y$/)]);
    });

    it('séance montrée par une page : retrouvée après une fusion, renumérotée ou modifiée ailleurs, sans en viser une autre', () => {
      const x = preset('s4', 'X');
      const [, b] = exchange(device(values({ timerPresets: [x] })), device(values({ timerPresets: [preset('s4', 'Y')] })), true);
      const list = sportOf(b.values).timerPresets!;
      const renumbered = list.find((p) => p.name === 'X')!;
      expect(currentPreset([x], x)).toBe(x);
      expect(currentPreset([preset('s4', 'X', 9)], x)?.id).toBe('s4');
      expect(currentPreset([renumbered], x)).toBe(renumbered);
      expect(currentPreset([{ ...renumbered, workout: { reps: 12, workS: 40, restS: 20 } }], x)?.id).toBe(renumbered.id);
      expect(currentPreset([preset('autre', 'X')], x)?.id).toBe('autre');
      expect(currentPreset([preset('s5', 'Z')], x)).toBeNull();
    });

    it('même séance d’avant des deux côtés, modifiée ici : modifiée là-bas, sans double', () => {
      const same = device(values({ timerPresets: [preset('s1', 'Gainage')] }));
      const edited = change(same, 100, () => ({ timerPresets: [preset('s1', 'Gainage', 9)] }));
      const [a, b] = exchange(edited, same, true);
      for (const d of [a, b]) expect(sportOf(d.values).timerPresets?.map((p) => p.workout.reps)).toEqual([9]);
    });

    it('liste pleine : ce qui n’y tient pas reste chez l’autre, n’est retiré nulle part, et entre quand une place se libère', () => {
      const full = device(values({ timerPresets: Array.from({ length: MAX_INTERVAL_PRESETS }, (_, i) => preset(`a${i}`, `A${i}`)) }));
      const other = device(values({ timerPresets: [preset('b1', 'B1'), preset('b2', 'B2')] }));
      const merged = take(full, other);
      expect(merged.values).toBe(full.values);
      expect(Object.values(merged.edits).some((e) => e.removed)).toBe(false);
      const freed = change(merged, 100, (s) => ({ timerPresets: s.timerPresets!.slice(1) }));
      expect(names(take(freed, other))).toContain('B1');
      expect(names(take(freed, other))).toHaveLength(MAX_INTERVAL_PRESETS);
    });
  });

  describe('élément sans date (changé en 1.1.21)', () => {
    const lighter = device(values(sportOf(start.values) as Values, { weightKg: 68 }));

    it('jamais lu, sans réponse : ce qui manque ici est ajouté, une valeur d’ici reste', () => {
      const theirs = device(values(gear(group('g1', 'Chaussures', ['i1', 'Autre nom'], ['i3', 'Pointes'])), { weightKg: 68, heightCm: 180 }));
      const merged = take(start, theirs, { savedAt: 900 });
      expect(listOf(merged.values)).toEqual([['g1', 'Chaussures', 'i1=Route', 'i3=Pointes', 'i2=Trail']]);
      expect(meOf(merged.values)).toMatchObject({ weightKg: 70, heightCm: 180 });
    });

    it('jamais lu, mais changé depuis la dernière réponse au bandeau : il l’emporte sur une valeur sans date, jamais sur une saisie datée', () => {
      const changed = { savedAt: 900, answered: () => 'changed' as const };
      expect(meOf(take(start, lighter, changed).values).weightKg).toBe(68);
      expect(take(start, lighter, { savedAt: 900, answered: () => 'same' }).values).toBe(start.values);
      expect(meOf(take(change(start, 100, (s) => s as Values, { weightKg: 75 }), lighter, changed).values).weightKg).toBe(75);
    });

    it('déjà lu : sans effet tant qu’il ne bouge pas ; changé depuis, il l’emporte sur ce qui date d’avant cette lecture', () => {
      const read = take(start, lighter, { savedAt: 900 });
      expect(meOf(read.values).weightKg).toBe(70);
      expect(take(read, lighter, { savedAt: 1900 }).values).toBe(read.values);
      const again = device(values(sportOf(start.values) as Values, { weightKg: 66 }));
      expect(meOf(take(read, again, { savedAt: 1900 }).values).weightKg).toBe(66);
      expect(meOf(take(change(read, 800, (s) => s as Values, { weightKg: 71 }), again, { savedAt: 1900 }).values).weightKg).toBe(66);
      // Changé ici depuis cette lecture : le mien, la date du fichier pouvant être celle d'un autre réglage.
      const mine = change(read, 1000, (s) => s as Values, { weightKg: 72 });
      expect(meOf(take(mine, again, { savedAt: 1900 }).values).weightKg).toBe(72);
      // Pris d'ici, tels quels : ce sont mes valeurs d'avant.
      expect(meOf(take(mine, again, { savedAt: 2900, takenFromHere: true }).values).weightKg).toBe(72);
    });

    it('changé ici en 1.1.21 avant la mise à jour : une saisie datée de l’autre l’emporte, même antérieure à mes réglages', () => {
      const theirs = change(start, 500, (s) => s as Values, { weightKg: 75 });
      expect(meOf(take(lighter, theirs, { savedAt: 500, mine: { answered: () => 'changed', savedAt: 800 } }).values).weightKg).toBe(75);
    });

    it('changé des deux côtés en 1.1.21 : les réglages les plus récents l’emportent, sans se croiser', () => {
      const heavier = device(values(sportOf(start.values) as Values, { weightKg: 74 }));
      const answered = () => 'changed' as const;
      for (const [a, b, expected] of [[800, 300, 74], [300, 800, 68], [500, 500, 74]]) {
        const [mine, theirs] = [
          take(heavier, lighter, { savedAt: b, answered, mine: { answered, savedAt: a } }), take(lighter, heavier, { savedAt: a, answered, mine: { answered, savedAt: b } }),
        ];
        expect([meOf(mine.values).weightKg, meOf(theirs.values).weightKg]).toEqual([expected, expected]);
      }
    });

    it('une date de retrait d’ici l’emporte sur la pièce sans date qui y est encore', () => {
      const removed = change(start, 100, () => gear(group('g1', 'Chaussures', ['i2', 'Trail'])));
      expect(take(removed, start, { savedAt: 900 }).values).toBe(removed.values);
    });
  });

  it('« Réglages d’usine » : rien d’antérieur ne revient hors du profil, ce qui change ensuite là-bas arrive', () => {
    const theirs = change(start, 100, () => gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'], ['i3', 'Pointes'])), { heightCm: 180 });
    const local = editsAfterFactoryReset({ edits: { 'piece/running/i1': { at: 5 }, 'profil/me/weightKg': { at: 6 } }, seen: { tel: { at: 7, paths: { 'piece/running/i2': 'x', 'profil/me/name': 'y' } } }, floor: 0 }, 500);
    expect(local).toEqual({ edits: { 'profil/me/weightKg': { at: 6 } }, seen: { tel: { at: 7, paths: { 'profil/me/name': 'y' } } }, floor: 500 });
    const mine = device(values({}, { weightKg: 70 }), local.edits);
    const merged = take(mine, theirs, {}, 500);
    expect(sportOf(merged.values).gearGroups).toBeUndefined();
    expect(meOf(merged.values).heightCm).toBe(180);
    const later = change(theirs, 900, () => gear(group('g1', 'Chaussures', ['i1', 'Route'], ['i2', 'Trail'], ['i3', 'Pointes'], ['i4', 'Cross'])));
    expect(listOf(take(merged, later, {}, 500).values)).toEqual([['g1', 'Chaussures', 'i4=Cross']]);
  });

  it('relit ce que l’appareil retient, valeurs abîmées écartées', () => {
    expect(readLocalSettingsEdits(null)).toEqual({ edits: {}, seen: {}, floor: 0 });
    expect(readLocalSettingsEdits({ edits: { a: { at: 'x' }, b: { at: 5, removed: 'oui' }, c: { at: 6, removed: true } }, seen: { tel: { at: 7, paths: { p: 'h', q: 1 } }, pc: 3, ancien: { paths: {} } }, floor: -1 }))
      .toEqual({ edits: { b: { at: 5 }, c: { at: 6, removed: true } }, seen: { tel: { at: 7, paths: { p: 'h' } } }, floor: 0 });
  });

  /**
   * Deux appareils tirés au hasard : des gestes de chaque côté, des échanges croisés ou non. À la fin, les deux ont les
   * mêmes éléments, un échange de plus n'écrit rien, et chaque pièce jamais retirée est là.
   */
  it('gestes tirés au hasard : les deux appareils convergent, sans boucle ni pièce perdue', () => {
    let state = 361;
    const random = (n: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((state / 0x80000000) * n);
    };
    const content = (d: Device) => normalizedJson({
      gear: sportOf(d.values).gearGroups?.running?.map((g) => ({ ...g, items: [...g.items].sort((x, y) => (x.id < y.id ? -1 : 1)) })).sort((x, y) => (x.id < y.id ? -1 : 1)),
      presets: (sportOf(d.values).timerPresets ?? []).map((p) => `${p.name} ${p.workout.reps}`).sort(), me: d.values['tracker.runnerProfile'],
    });
    for (let round = 0; round < 150; round++) {
      let pair: [Device, Device] = [structuredClone(start), structuredClone(start)];
      let now = 1000;
      const removedNames = new Set<string>();
      const addedNames = new Set<string>();
      for (let step = 0; step < 12; step++) {
        now += 1 + random(50);
        const i = random(2);
        const list = [...(sportOf(pair[i].values).gearGroups?.running ?? [])];
        const g = random(Math.max(1, list.length));
        const act = random(7);
        if (act === 0) pair = exchange(pair[0], pair[1], random(2) === 0);
        else if (act === 1) list.push(group(`g${round}-${step}`, `Groupe ${random(3)}`));
        else if (act === 2 && list[g]) {
          list[g].items.forEach((item) => removedNames.add(item.name));
          list.splice(g, 1);
        } else if (act === 3 && list[g]?.items.length) {
          const k = random(list[g].items.length);
          removedNames.add(list[g].items[k].name);
          list[g] = { ...list[g], items: list[g].items.filter((_, j) => j !== k) };
        } else if (list[g]) {
          const name = `Pièce ${round}-${step}`;
          addedNames.add(name);
          list[g] = { ...list[g], items: [...list[g].items, { id: `p${round}-${step}-${random(99)}`, name }] };
        }
        if (act !== 0) {
          // Numéros d'avant, les mêmes sur les deux appareils : ajoutée au premier libre, modifiée ou retirée.
          const presets = [...(sportOf(pair[i].values).timerPresets ?? [])];
          if (act === 5) {
            const n = random(presets.length + 2);
            if (!presets[n]) presets.push({ id: `s${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].find((k) => !presets.some((p) => p.id === `s${k}`))}`, name: `T${step}`, workout: { reps: 2, workS: 30, restS: 0 } });
            else if (random(3) === 0) presets.splice(n, 1);
            else presets[n] = { ...presets[n], workout: { ...presets[n].workout, reps: 3 + step } };
          }
          pair[i] = change(pair[i], now, (s) => ({ ...s, ...gear(...list), timerPresets: presets }),
            act === 6 ? { weightKg: 60 + random(20) } : undefined);
        }
      }
      pair = exchange(pair[0], pair[1], random(2) === 0);
      pair = exchange(pair[0], pair[1], false);
      expect(content(pair[0])).toBe(content(pair[1]));
      for (const d of pair) expect(new Set(sportOf(d.values).timerPresets?.map((p) => p.id)).size).toBe(sportOf(d.values).timerPresets?.length ?? 0);
      expect(normalizedJson(pair[0].edits)).toBe(normalizedJson(pair[1].edits));
      const [a, b] = exchange(pair[0], pair[1], true);
      expect(a.values).toBe(pair[0].values);
      expect(b.values).toBe(pair[1].values);
      expect([a.edits, b.edits]).toEqual([pair[0].edits, pair[1].edits]);
      const present = content(a)!;
      for (const name of addedNames) if (!removedNames.has(name)) expect(present).toContain(name);
    }
  });
});
