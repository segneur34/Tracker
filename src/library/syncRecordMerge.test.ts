import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import {
  RECORD_VERSION, SUMMARY_CALC_VERSION, applyRecordPatch, serializeRecord, withoutCarriedSettings, type SessionAnalysis, type SessionRecord,
  type SessionTerrainElevation, type StoredSessionNotes,
} from './record';
import { isSummaryOutdated, recordOptionsKey, withSummary, type ActivitySummarySettings } from './summaryOptions';
import { shownAnalysisValues, withAnalysisSeal, type AnalysisSummaryValues } from './summarySeals';
import {
  FUTURE_SKEW_MS, inspectSyncRecord, mergeSyncRecords, renamedSyncRecord, syncRecordChanged, syncRecordEdited, type SyncRecordMerge,
} from './syncRecordMerge';
import { sessionRecord } from '../test/record.fixture';

const notes = (patch: Partial<StoredSessionNotes>): StoredSessionNotes => ({
  foil: '', mast: '', wing: '', gear1: '', gear2: '', conditions: '', gear: null, comment: '', windLevel: null, waterState: null, rating: null, savedAt: 100, ...patch,
});

const MARK = { timeMs: 5000, lat: null, lon: null, label: 'chute' };

type Loose = SessionRecord & Record<string, unknown>;

/** La fiche de l'ordinateur : son GPX, sa date d'entrée et son résumé à lui. */
const onComputer = (patch: Partial<Loose> = {}): Loose =>
  ({ ...sessionRecord({ gpx: 'pc.gpx', addedAt: '2026-11-02T08:00:00.000Z', source: 'import' }, { distanceM: 25_100, optionsKey: '[8]' }), ...patch });

/** La même session sur le téléphone. */
const onPhone = (patch: Partial<Loose> = {}): Loose =>
  ({ ...sessionRecord({ gpx: 'tel.gpx', addedAt: '2026-11-01T18:00:00.000Z' }, { distanceM: 24_900, optionsKey: '[6]' }), ...patch });

const text = (record: SessionRecord): string => serializeRecord(record);

interface Sides {
  computer: Loose;
  phone: Loose;
}

/** Fond deux fiches ; `before` : ce qu'elles étaient à la dernière synchronisation, absent à une première rencontre. */
const merge = (now: Sides, before?: Sides, options?: { editsOnly?: boolean; nowMs?: number }): SyncRecordMerge => {
  const merged = mergeSyncRecords({
    computer: text(now.computer), phone: text(now.phone),
    computerAncestor: before ? text(before.computer) : null, phoneAncestor: before ? text(before.phone) : null,
  }, options);
  if (!merged) throw new Error('fiches non fondues');
  return merged;
};

/** Les fiches après la fusion : le texte écrit, sinon la fiche restée telle quelle. */
const after = (now: Sides, merged: SyncRecordMerge): Sides => ({
  computer: merged.computer === null ? now.computer : JSON.parse(merged.computer),
  phone: merged.phone === null ? now.phone : JSON.parse(merged.phone),
});

describe('ce que la synchronisation peut faire d’une fiche', () => {
  it('fiche ordinaire, d’une version plus récente, illisible, sans résumé', () => {
    expect(inspectSyncRecord(text(onPhone()))).toMatchObject({ state: 'ok', startMs: onPhone().summary.startMs });
    expect(inspectSyncRecord(text(onPhone({ version: RECORD_VERSION + 1 })))).toMatchObject({ state: 'future', startMs: onPhone().summary.startMs });
    expect(inspectSyncRecord('{ coupé')).toEqual({ state: 'unreadable', startMs: null, record: null });
    expect(inspectSyncRecord(JSON.stringify({ ...onPhone(), summary: null }))).toEqual({ state: 'unreadable', startMs: null, record: null });
  });

  it('une fiche au fond de carte choisi se lit et se fond comme une autre', () => {
    const old = JSON.stringify({ ...onPhone(), mapBase: 'satellite' });
    const info = inspectSyncRecord(old);
    expect(info.state).toBe('ok');
    expect(mergeSyncRecords({ computer: text(onComputer()), phone: old, computerAncestor: null, phoneAncestor: null })).toMatchObject({ conflicts: [] });
  });

  it('une fiche recopiée sous un autre nom nomme son nouveau GPX et garde tout le reste', () => {
    const renamed = JSON.parse(renamedSyncRecord(text(onPhone({ futur: { a: 1 } })), 'tel-2.gpx') as string);
    expect(renamed).toEqual({ ...onPhone({ futur: { a: 1 } }), gpx: 'tel-2.gpx' });
    expect(renamedSyncRecord(text(onPhone({ version: RECORD_VERSION + 1 })), 'tel-2.gpx')).toBeNull();
  });
});

describe('même champ changé des deux côtés : l’ordinateur l’emporte, aucune date ne départage', () => {
  it('notes plus récentes sur le téléphone : celles de l’ordinateur quand même, et chaque bloc garde la date de son appareil', () => {
    const begin: Sides = { computer: onComputer({ notes: notes({ comment: 'lu', savedAt: 100 }) }), phone: onPhone({ notes: notes({ comment: 'lu', savedAt: 100 }) }) };
    const now: Sides = {
      computer: onComputer({ notes: notes({ comment: 'ordinateur', conditions: 'clapot', savedAt: 200 }) }),
      phone: onPhone({ notes: notes({ comment: 'téléphone', savedAt: 9_000 }) }),
    };
    const merged = merge(now, begin);
    const both = after(now, merged);
    expect(merged.conflicts).toEqual(['notes.comment']);
    expect(merged.winners).toEqual({ 'notes.comment': 'computer' });
    for (const side of [both.computer, both.phone]) expect(side.notes).toMatchObject({ comment: 'ordinateur', conditions: 'clapot' });
    expect(both.computer.notes?.savedAt).toBe(200);
    expect(both.phone.notes?.savedAt).toBe(9_000);
    expect(merge(both, both)).toMatchObject({ computer: null, phone: null, conflicts: [] });
  });

  it('activité changée des deux côtés : celle de l’ordinateur, avec son calcul, même si seul le téléphone a changé le calcul', () => {
    const begin: Sides = { computer: onComputer({ activityId: 'a-wing' }), phone: onPhone({ activityId: 'a-wing' }) };
    const now: Sides = { computer: onComputer({ activityId: 'a-wing-2' }), phone: onPhone({ sport: 'kite', activityId: 'a-kite' }) };
    const merged = merge(now, begin);
    expect(merged.winners).toEqual({ activityId: 'computer' });
    const both = after(now, merged);
    for (const side of [both.computer, both.phone]) {
      expect(side.sport).toBe(now.computer.sport);
      expect(side.activityId).toBe('a-wing-2');
    }
  });
});

describe('même champ changé des deux côtés : la version écrite en dernier l’emporte', () => {
  const NOW = 1_800_000_000_000;
  const at = (minutes: number): number => NOW - 60 * 60_000 + minutes * 60_000;
  const start: Sides = {
    computer: onComputer({ name: 'Matin', editedAt: { name: at(0) } }), phone: onPhone({ name: 'Matin', editedAt: { name: at(0) } }),
  };
  const renamed = (computerAt: number | undefined, phoneAt: number | undefined): Sides => ({
    computer: onComputer({ name: 'Ordinateur', editedAt: { name: computerAt ?? at(0) } }),
    phone: onPhone({ name: 'Téléphone', editedAt: { name: phoneAt ?? at(0) } }),
  });

  it('téléphone plus récent : son nom passe aux deux fiches, c’est dit, et sa date le suit', () => {
    const now = renamed(at(10), at(20));
    const merged = merge(now, start, { nowMs: NOW });
    const both = after(now, merged);
    expect(merged.conflicts).toEqual(['name']);
    expect(merged.winners).toEqual({ name: 'phone' });
    expect(merged.phone).toBeNull();
    expect(both.computer).toEqual({ ...now.computer, name: 'Téléphone', editedAt: { name: at(20) } });
    expect(merge(both, both, { nowMs: NOW })).toMatchObject({ computer: null, phone: null, conflicts: [] });
  });

  it('ordinateur plus récent : son nom l’emporte', () => {
    const now = renamed(at(20), at(10));
    const merged = merge(now, start, { nowMs: NOW });
    expect(merged.winners).toEqual({ name: 'computer' });
    expect(merged.computer).toBeNull();
    expect(after(now, merged).phone).toEqual({ ...now.phone, name: 'Ordinateur', editedAt: { name: at(20) } });
  });

  it('date absente d’un côté, dates égales, date trop loin dans le futur, ou heure inconnue : l’ordinateur l’emporte', () => {
    const cases: [Sides, number | undefined][] = [
      // Téléphone d'une version qui ne datait pas ses saisies : sa date est restée celle de l'ancêtre.
      [renamed(at(10), undefined), NOW],
      [renamed(undefined, at(20)), NOW],
      [renamed(at(10), at(10)), NOW],
      [renamed(at(10), NOW + FUTURE_SKEW_MS + 1), NOW],
      [renamed(at(10), at(20)), undefined],
    ];
    for (const [now, nowMs] of cases) {
      const merged = merge(now, start, { nowMs });
      expect(merged.winners).toEqual({ name: 'computer' });
      expect(after(now, merged).phone.name).toBe('Ordinateur');
    }
    // Un peu d'avance reste crue : une horloge n'est jamais réglée à la seconde.
    expect(merge(renamed(at(10), NOW + FUTURE_SKEW_MS), start, { nowMs: NOW }).winners).toEqual({ name: 'phone' });
  });

  it('première rencontre : aucune date ne départage', () => {
    const now = renamed(at(10), at(20));
    const merged = merge(now, undefined, { nowMs: NOW });
    expect(merged.union).toBe(true);
    expect(after(now, merged).phone.name).toBe('Ordinateur');
  });

  it('notes datées par leur bloc seul : la plus récente l’emporte, champ par champ', () => {
    const begin: Sides = { computer: onComputer({ notes: notes({ comment: 'lu', savedAt: at(0) }) }), phone: onPhone({ notes: notes({ comment: 'lu', savedAt: at(0) }) }) };
    const now: Sides = {
      computer: onComputer({ notes: notes({ comment: 'ordinateur', conditions: 'clapot', savedAt: at(10) }) }),
      phone: onPhone({ notes: notes({ comment: 'téléphone', savedAt: at(20) }) }),
    };
    const merged = merge(now, begin, { nowMs: NOW });
    const both = after(now, merged);
    expect(merged.winners).toEqual({ 'notes.comment': 'phone' });
    for (const side of [both.computer, both.phone]) expect(side.notes).toMatchObject({ comment: 'téléphone', conditions: 'clapot' });
  });

  it('activité choisie en dernier sur le téléphone : elle passe avec son calcul, même si l’ordinateur n’a changé que le calcul', () => {
    const begin: Sides = { computer: onComputer({ activityId: 'a-wing' }), phone: onPhone({ activityId: 'a-wing' }) };
    const now: Sides = {
      computer: onComputer({ sport: 'kite', activityId: 'a-kite', editedAt: { sport: at(10), activityId: at(10) } }),
      phone: onPhone({ activityId: 'a-wing-2', editedAt: { activityId: at(20) } }),
    };
    const both = after(now, merge(now, begin, { nowMs: NOW }));
    for (const side of [both.computer, both.phone]) {
      expect(side.sport).toBe(now.phone.sport);
      expect(side.activityId).toBe('a-wing-2');
    }
  });

  it('activité choisie en dernier sur l’ordinateur, ou sans date : son calcul la suit, même si seul le téléphone en a changé', () => {
    const begin: Sides = { computer: onComputer({ activityId: 'a-wing' }), phone: onPhone({ activityId: 'a-wing' }) };
    const now: Sides = {
      computer: onComputer({ activityId: 'a-wing-2', editedAt: { activityId: at(20) } }),
      phone: onPhone({ sport: 'kite', activityId: 'a-kite', editedAt: { sport: at(10), activityId: at(10) } }),
    };
    for (const nowMs of [NOW, undefined]) {
      const merged = merge(now, begin, { nowMs });
      expect(merged.winners).toEqual({ activityId: 'computer' });
      const both = after(now, merged);
      for (const side of [both.computer, both.phone]) {
        expect(side.sport).toBe(now.computer.sport);
        expect(side.activityId).toBe('a-wing-2');
      }
    }
  });
});

describe('fusion à trois : ce qu’un côté a changé passe à l’autre', () => {
  const before: Sides = { computer: onComputer(), phone: onPhone() };

  it('rien de changé : rien à écrire', () => {
    expect(merge(before, before)).toEqual({ computer: null, phone: null, conflicts: [], winners: {}, union: false });
  });

  it('le résumé seul refait d’un côté n’est pas un changement', () => {
    const now = { ...before, computer: onComputer({ summary: { ...before.computer.summary, distanceM: 26_000, optionsKey: '[10]' } }) };
    expect(merge(now, before)).toMatchObject({ computer: null, phone: null });
    expect(syncRecordChanged(text(before.computer), text(now.computer))).toBe(false);
  });

  it('un chiffre de l’analyse scellé, posé ou retiré par un recalcul n’est pas un changement : une suppression de l’autre côté tient', () => {
    const { summary } = before.computer;
    const legacy = onComputer({ summary: { ...summary, avgPowerW: 180, pumpingShare: 0.2 } });
    const sealed = onComputer({ summary: { ...summary, avgPowerW: 180, analysisSeal: '30||[null,180]' } });
    expect(syncRecordChanged(text(legacy), text(sealed))).toBe(false);
    expect(syncRecordChanged(text(before.computer), text(legacy))).toBe(false);
    expect(syncRecordChanged(text(legacy), text({ ...sealed, name: 'Mistral' }))).toBe(true);
  });

  it('ce que l’application pose seule change la fiche, mais n’est pas une saisie, séances du compteur comprises (355)', () => {
    const place = { name: 'Ville-Essai', kind: 'eau', search: 'eau', version: 1, source: 'osm', fetchedAt: '2026-11-02T10:00:00.000Z' } as const;
    const jumps = { version: 1, computedAt: '2026-11-02T10:00:00.000Z', jumps: [] };
    const seen = (patch: Partial<Loose>, from: Partial<Loose> = {}): [boolean, boolean] => {
      const [old, now] = [text(onPhone(from)), text(onPhone({ ...from, ...patch }))];
      return [syncRecordChanged(old, now), syncRecordEdited(old, now)];
    };
    expect(seen({ jumps })).toEqual([true, false]);
    expect(seen({ speedAccuracy: { version: 1, cms: [30] } })).toEqual([true, false]);
    expect(seen({ place })).toEqual([true, false]);
    expect(seen({ place: { ...place, name: 'Autre', source: 'appris' } }, { place })).toEqual([true, false]);
    expect(seen({ place: { ...place, name: 'Mon coin', source: 'user' } }, { place })).toEqual([true, true]);
    expect(seen({ marks: [MARK] })).toEqual([true, true]);
    expect(seen({ intervals: [{ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail', rep: 1, startMs: 0, endMs: 60_000 }] }] })).toEqual([true, false]);
    expect(seen({})).toEqual([false, false]);
    // Rien à comparer : dans le doute, la session reste.
    expect(syncRecordEdited(null, text(onPhone()))).toBe(true);
  });

  it('nom changé sur le téléphone : l’ordinateur le reçoit, et garde son GPX, sa date d’entrée et son résumé', () => {
    const now = { ...before, phone: onPhone({ name: 'Mistral', futur: { a: 1 } }) };
    const merged = merge(now, before);
    expect(merged.phone).toBeNull();
    expect(merged.conflicts).toEqual([]);
    // Un champ que cette version ne connaît pas voyage comme les autres.
    expect(after(now, merged).computer).toEqual({ ...before.computer, name: 'Mistral', futur: { a: 1 } });
    expect(syncRecordChanged(text(before.phone), text(now.phone))).toBe(true);
  });

  it('un champ que cette version ne sait pas lire reste intact du côté qui reçoit', () => {
    const computer = onComputer({ mapBase: 'relief' as never, analysis: { windDeg: 400 } as never });
    const start: Sides = { computer, phone: onPhone() };
    const now = { ...start, phone: onPhone({ name: 'Mistral' }) };
    const written = after(now, merge(now, start)).computer;
    expect(written.name).toBe('Mistral');
    expect(written.mapBase).toBe('relief');
    expect((written.analysis as unknown as Record<string, unknown>).windDeg).toBe(400);
  });

  it('champs différents changés des deux côtés : chacun reçoit ceux de l’autre, sans message', () => {
    const start: Sides = { computer: onComputer({ notes: notes({ comment: 'lu' }) }), phone: onPhone({ notes: notes({ comment: 'lu' }) }) };
    const now: Sides = {
      computer: onComputer({ name: 'Mistral', notes: notes({ comment: 'lu', conditions: 'clapot', savedAt: 300 }) }),
      phone: onPhone({ notes: notes({ comment: 'belle session', savedAt: 200 }), marks: [MARK] }),
    };
    const merged = merge(now, start);
    const both = after(now, merged);
    expect(merged.conflicts).toEqual([]);
    for (const side of [both.computer, both.phone]) {
      expect(side.name).toBe('Mistral');
      expect(side.marks).toEqual([MARK]);
      expect(side.notes).toMatchObject({ comment: 'belle session', conditions: 'clapot' });
    }
    // Chaque bloc garde la date de son appareil : aucune ne passe de l'un à l'autre.
    expect(both.computer.notes?.savedAt).toBe(300);
    expect(both.phone.notes?.savedAt).toBe(200);
    expect(both.computer.summary).toEqual(now.computer.summary);
    expect(both.phone.summary).toEqual(now.phone.summary);
    expect(both.phone.gpx).toBe('tel.gpx');
  });

  it('même champ de notes changé des deux côtés : l’ordinateur l’emporte et c’est dit, quelle que soit l’horloge du téléphone', () => {
    const start: Sides = { computer: onComputer({ notes: notes({ comment: 'lu' }) }), phone: onPhone({ notes: notes({ comment: 'lu' }) }) };
    // Le téléphone est en avance d'un an : sa date ne fait pas de lui le gagnant, et elle ne passe pas à l'ordinateur.
    const ahead = 200 + 365 * 86_400_000;
    const now: Sides = {
      computer: onComputer({ notes: notes({ comment: 'ordinateur', savedAt: 200 }) }),
      phone: onPhone({ notes: notes({ comment: 'téléphone', rating: 4, savedAt: ahead }) }),
    };
    const merged = merge(now, start);
    const both = after(now, merged);
    expect(merged.conflicts).toEqual(['notes.comment']);
    expect(both.computer.notes).toEqual(notes({ comment: 'ordinateur', rating: 4, savedAt: 200 }));
    expect(both.phone.notes).toEqual(notes({ comment: 'ordinateur', rating: 4, savedAt: ahead }));
    expect(merge(both, both)).toMatchObject({ computer: null, phone: null });
  });

  it('notes nées des deux côtés depuis : fondues champ par champ, aucun bloc n’écrase l’autre', () => {
    const now: Sides = {
      computer: onComputer({ notes: notes({ conditions: 'clapot', savedAt: 200 }) }),
      phone: onPhone({ notes: notes({ comment: 'belle session', savedAt: 300 }) }),
    };
    const merged = merge(now, before);
    expect(merged.conflicts).toEqual([]);
    for (const side of Object.values(after(now, merged))) expect(side.notes).toMatchObject({ comment: 'belle session', conditions: 'clapot' });
  });

  it('même nom changé des deux côtés : celui de l’ordinateur, et c’est dit', () => {
    const now: Sides = { computer: onComputer({ name: 'Ordinateur' }), phone: onPhone({ name: 'Téléphone' }) };
    const merged = merge(now, before);
    expect(merged.conflicts).toEqual(['name']);
    expect(merged.computer).toBeNull();
    expect(after(now, merged).phone.name).toBe('Ordinateur');
  });

  it('lieu corrigé des deux côtés : celui de l’ordinateur, et c’est dit ; un lieu corrigé ne cède pas à un lieu trouvé', () => {
    const found = { name: 'Carnon', kind: 'eau' as const, search: 'eau' as const, source: 'osm' as const, version: 1, fetchedAt: '2026-11-01T10:00:00.000Z' };
    const start: Sides = { computer: onComputer({ place: found }), phone: onPhone({ place: found }) };
    const fixed = (name: string) => ({ ...found, name, source: 'user' as const });
    const twice: Sides = { computer: onComputer({ place: fixed('Le Grand Travers') }), phone: onPhone({ place: fixed('Petit Travers') }) };
    const merged = merge(twice, start);
    expect(merged.conflicts).toEqual(['place']);
    expect(after(twice, merged).phone.place).toEqual(fixed('Le Grand Travers'));
    const once: Sides = { computer: onComputer({ place: { ...found, name: 'Palavas' } }), phone: onPhone({ place: fixed('Petit Travers') }) };
    const both = after(once, merge(once, start));
    expect(both.computer.place).toEqual(fixed('Petit Travers'));
    expect(both.phone.place).toEqual(fixed('Petit Travers'));
  });

  it('un nom effacé d’un côté s’efface de l’autre', () => {
    const start: Sides = { computer: onComputer({ name: 'Mistral' }), phone: onPhone({ name: 'Mistral' }) };
    const now = { ...start, phone: onPhone({ name: null }) };
    expect(after(now, merge(now, start)).computer.name).toBeNull();
  });

  it('une activité changée emporte son calcul, et le résumé de l’autre côté est à refaire', () => {
    const start: Sides = {
      computer: onComputer({ activityId: 'a-wing-2', summary: { ...onComputer().summary, activitySettings: { threshold: 8 } } }),
      phone: onPhone({ activityId: 'a-wing-2' }),
    };
    const now = { ...start, phone: onPhone({ sport: 'kite', activityId: null }) };
    const computer = after(now, merge(now, start)).computer;
    expect(computer.sport).toBe('kite');
    expect(computer.activityId).toBeNull();
    expect(computer.summary.optionsKey).toBeUndefined();
    expect(computer.summary.activitySettings).toBeUndefined();
    expect(computer.summary.distanceM).toBe(start.computer.summary.distanceM);
  });

  it('un chiffre posé par l’analyse voyage, pas le reste du résumé', () => {
    const now = { ...before, phone: onPhone({ summary: { ...before.phone.summary, avgPowerW: 180, distanceM: 1 } }) };
    const computer = after(now, merge(now, before)).computer;
    expect(computer.summary).toEqual({ ...before.computer.summary, avgPowerW: 180 });
  });

  it('vent et manœuvres d’un appareil resté à l’ancien calcul : ils ne passent pas dans le résumé de l’autre', () => {
    const old = { ...before.phone.summary, calcVersion: 29 };
    const start = { ...before, phone: onPhone({ summary: old }) };
    const now = { ...before, phone: onPhone({ name: 'Mistral', summary: { ...old, windDirDeg: 123, maneuverCount: 22 } }) };
    const computer = after(now, merge(now, start)).computer;
    expect(computer.name).toBe('Mistral');
    expect(computer.summary).toEqual(before.computer.summary);
  });

  it('une fois les deux fiches écrites et gardées, la fusion suivante n’a plus rien à faire', () => {
    const now: Sides = { computer: onComputer({ name: 'Ordinateur', mapBase: 'plan' }), phone: onPhone({ name: 'Téléphone', notes: notes({ comment: 'x' }) }) };
    const settled = after(now, merge(now, before));
    expect(merge(settled, settled)).toMatchObject({ computer: null, phone: null, conflicts: [] });
  });

  it('une moitié seulement écrite : la fusion suivante finit l’autre sans rien défaire', () => {
    const now: Sides = { computer: onComputer({ name: 'Ordinateur' }), phone: onPhone({ name: 'Téléphone', notes: notes({ comment: 'x' }) }) };
    const full = after(now, merge(now, before));
    // Seule la fiche de l'ordinateur a été écrite, et les fiches gardées sont restées celles d'avant.
    const half: Sides = { computer: full.computer, phone: now.phone };
    const second = merge(half, before);
    expect(second.computer).toBeNull();
    expect(after(half, second).phone).toEqual(full.phone);
  });
});

describe('sans ancêtre : les deux fiches se complètent, rien n’est effacé', () => {
  it('chaque côté reçoit ce que l’autre a de plus', () => {
    const now: Sides = {
      computer: onComputer({ name: 'Mistral', notes: null, marks: [] }),
      phone: onPhone({ notes: notes({ comment: 'belle session' }), marks: [MARK], mapBase: 'plan' }),
    };
    const merged = merge(now);
    const both = after(now, merged);
    expect(merged.union).toBe(true);
    expect(merged.conflicts).toEqual([]);
    for (const side of [both.computer, both.phone]) {
      expect(side.name).toBe('Mistral');
      expect(side.notes?.comment).toBe('belle session');
      expect(side.marks).toEqual([MARK]);
      expect(side.mapBase).toBe('plan');
    }
    // Les notes arrivent sur l'ordinateur sans la date de l'horloge du téléphone.
    expect(both.computer.notes?.savedAt).toBe(0);
    expect(both.phone.notes?.savedAt).toBe(100);
  });

  it('notes des deux côtés : fondues champ par champ ; même champ, celui de l’ordinateur, sans regarder les dates', () => {
    const now: Sides = {
      computer: onComputer({ notes: notes({ comment: 'ordinateur', conditions: 'clapot', savedAt: 100 }) }),
      phone: onPhone({ notes: notes({ comment: 'téléphone', foil: '1100', savedAt: 300 }) }),
    };
    const merged = merge(now);
    const both = after(now, merged);
    expect(merged.conflicts).toEqual(['notes.comment']);
    expect(both.computer.notes).toEqual(notes({ comment: 'ordinateur', conditions: 'clapot', foil: '1100', savedAt: 100 }));
    expect(both.phone.notes).toEqual(notes({ comment: 'ordinateur', conditions: 'clapot', foil: '1100', savedAt: 300 }));
  });

  it('une seule des deux fiches gardées manque : fondue sans ancêtre, rien n’est effacé, et le côté resté suivi l’emporte', () => {
    const start: Sides = { computer: onComputer({ name: 'Avant' }), phone: onPhone({ name: 'Avant' }) };
    const now: Sides = { computer: onComputer({ name: 'Avant', mapBase: 'plan' }), phone: onPhone({ name: 'Renommée' }) };
    const merged = mergeSyncRecords({ computer: text(now.computer), phone: text(now.phone), computerAncestor: null, phoneAncestor: text(start.phone) });
    expect(merged).toMatchObject({ union: true, conflicts: ['name'] });
    const both = after(now, merged as SyncRecordMerge);
    expect(both.computer).toMatchObject({ name: 'Renommée', mapBase: 'plan' });
    expect(both.phone).toMatchObject({ name: 'Renommée', mapBase: 'plan' });
  });

  it('nom différent des deux côtés : celui de l’ordinateur, et c’est dit', () => {
    const now: Sides = { computer: onComputer({ name: 'Ordinateur' }), phone: onPhone({ name: 'Téléphone' }) };
    const merged = merge(now);
    expect(merged.conflicts).toEqual(['name']);
    expect(after(now, merged).phone.name).toBe('Ordinateur');
  });

  it('même calcul : l’activité choisie d’un côté complète l’autre ; calculs différents : ceux de l’ordinateur', () => {
    const same: Sides = { computer: onComputer(), phone: onPhone({ activityId: 'a-wing-2' }) };
    expect(after(same, merge(same)).computer.activityId).toBe('a-wing-2');
    const differ: Sides = { computer: onComputer({ sport: 'kite', activityId: null }), phone: onPhone({ activityId: 'a-wing-2' }) };
    const phone = after(differ, merge(differ)).phone;
    expect(phone.sport).toBe('kite');
    expect(phone.activityId).toBeNull();
  });

  it('une fiche perdue puis recréée vide sur le téléphone n’efface rien sur l’ordinateur', () => {
    const start: Sides = {
      computer: onComputer({ name: 'Mistral', notes: notes({ comment: 'belle session' }) }),
      phone: onPhone({ name: 'Mistral', notes: notes({ comment: 'belle session' }) }),
    };
    const now = { ...start, phone: onPhone({ addedAt: '2026-11-20T09:00:00.000Z' }) };
    const merged = merge(now, start);
    expect(merged.union).toBe(true);
    expect(merged.computer).toBeNull();
    expect(after(now, merged).phone).toMatchObject({ name: 'Mistral', notes: { comment: 'belle session' }, addedAt: '2026-11-20T09:00:00.000Z' });
  });

  it('une fiche recréée sur l’ordinateur ne l’emporte pas sur celle du téléphone', () => {
    const start: Sides = { computer: onComputer({ name: 'Mistral' }), phone: onPhone({ name: 'Mistral' }) };
    const now: Sides = { computer: onComputer({ name: 'Import', addedAt: '2026-11-20T09:00:00.000Z' }), phone: onPhone({ name: 'Mistral' }) };
    const merged = merge(now, start);
    expect(merged.phone).toBeNull();
    expect(after(now, merged).computer.name).toBe('Mistral');
  });
});

describe('ce que seul l’enregistrement a donné', () => {
  const INTERVALS = [{ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail' as const, rep: 1, startMs: 1000, endMs: 61_000 }] }];

  it('première rencontre : les séances du compteur et les repères passent au côté qui ne les a pas (GPX importé seul)', () => {
    const now: Sides = { computer: onComputer(), phone: onPhone({ intervals: INTERVALS, marks: [MARK] }) };
    const merged = merge(now);
    expect(merged.phone).toBeNull();
    const both = after(now, merged);
    expect(both.computer.intervals).toEqual(INTERVALS);
    expect(both.computer.marks).toEqual([MARK]);
    expect(merge(both)).toMatchObject({ computer: null, phone: null, conflicts: [] });
  });

  it('première rencontre : la précision de la vitesse passe au côté qui ne l’a pas (lot 338)', () => {
    const speedAccuracy = { version: 1 as const, cms: [30, -1] };
    const now: Sides = { computer: onComputer(), phone: onPhone({ speedAccuracy }) };
    const merged = merge(now);
    expect(merged.phone).toBeNull();
    const both = after(now, merged);
    expect(both.computer.speedAccuracy).toEqual(speedAccuracy);
    expect(merge(both)).toMatchObject({ computer: null, phone: null, conflicts: [] });
  });

  it('séance de muscu ou nuit de FC, sans position : sa fiche se fond comme une autre', () => {
    const muscu = (patch: Partial<Loose>): Loose => ({ ...onPhone({ sport: 'muscu', activityId: 'muscu' }), ...patch });
    const start: Sides = { computer: { ...muscu({}), gpx: 'pc.gpx' }, phone: muscu({}) };
    const now: Sides = { ...start, phone: muscu({ name: 'Jambes' }) };
    const merged = merge(now, start);
    expect(after(now, merged).computer).toMatchObject({ name: 'Jambes', sport: 'muscu', gpx: 'pc.gpx' });
  });
});

describe('matériel des notes : remplacé en entier, jamais mis bout à bout', () => {
  const choice = (groupId: string, groupName: string, itemId: string, itemName: string) => ({ groupId, groupName, itemId, itemName });
  // Choix d'un catalogue d'avant, puis ceux du catalogue refait : mêmes noms de lignes, articles écrits autrement.
  const old = [choice('avant-voile', 'Voile', 'avant-60', 'Strato six'), choice('avant-foil', 'Foil', 'avant-1100', 'Glisse v1 1100')];
  const fixed = [choice('cat-voile', 'Voile', 'v-60', 'Strato 6.0'), choice('cat-foil', 'Foil', 'f-1100', 'Glisse 1100')];
  const other = [choice('cat-voile', 'Voile', 'v-50', 'Nimbus 5.0'), choice('cat-foil', 'Foil', 'f-1100', 'Glisse 1100')];
  const start: Sides = { computer: onComputer({ notes: notes({ gear: old }) }), phone: onPhone({ notes: notes({ gear: old }) }) };

  it('corrigé sur l’ordinateur, le téléphone inchangé : le téléphone reçoit la correction seule', () => {
    const now: Sides = { ...start, computer: onComputer({ notes: notes({ gear: fixed, savedAt: 200 }) }) };
    const merged = merge(now, start);
    expect(merged.conflicts).toEqual([]);
    expect(merged.computer).toBeNull();
    expect(after(now, merged).phone.notes?.gear).toEqual(fixed);
  });

  it('corrigé sur l’ordinateur, sans ancêtre : l’ordinateur l’emporte, et c’est dit', () => {
    const now: Sides = { ...start, computer: onComputer({ notes: notes({ gear: fixed, savedAt: 200 }) }) };
    const merged = merge(now);
    expect(merged.union).toBe(true);
    expect(merged.conflicts).toEqual(['notes.gear']);
    const both = after(now, merged);
    expect(both.computer.notes?.gear).toEqual(fixed);
    expect(both.phone.notes?.gear).toEqual(fixed);
  });

  it('corrigé sur le téléphone, l’ordinateur inchangé : l’ordinateur reçoit la correction seule', () => {
    const now: Sides = { ...start, phone: onPhone({ notes: notes({ gear: fixed, savedAt: 200 }) }) };
    const merged = merge(now, start);
    expect(merged.conflicts).toEqual([]);
    expect(merged.phone).toBeNull();
    expect(after(now, merged).computer.notes?.gear).toEqual(fixed);
  });

  it('changé des deux côtés : celui de l’ordinateur, entier, et c’est dit', () => {
    const now: Sides = { computer: onComputer({ notes: notes({ gear: fixed, savedAt: 200 }) }), phone: onPhone({ notes: notes({ gear: other, savedAt: 300 }) }) };
    const merged = merge(now, start);
    expect(merged.conflicts).toEqual(['notes.gear']);
    const both = after(now, merged);
    expect(both.computer.notes?.gear).toEqual(fixed);
    expect(both.phone.notes?.gear).toEqual(fixed);
    expect(merge(both, both)).toMatchObject({ computer: null, phone: null });
  });
});

describe('vitesses visées des séries du fractionné (lot 330)', () => {
  const settings = (patch: Partial<SessionAnalysis> = {}): SessionAnalysis => ({
    windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null,
    pumping: null, waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, intervalTargets: null, savedAt: 100, ...patch,
  });
  const TARGETS = [{ atMs: 60_000, speedMs: 5 }];

  it('indiquée sur un appareil, elle passe à l’autre, avec les réglages changés là-bas ; retirée, elle s’y retire', () => {
    const start: Sides = { computer: onComputer({ analysis: settings() }), phone: onPhone({ analysis: settings() }) };
    const now: Sides = { computer: onComputer({ analysis: settings({ intervalTargets: TARGETS, savedAt: 200 }) }), phone: onPhone({ analysis: settings({ effortThresholdMs: 4, savedAt: 150 }) }) };
    const merged = merge(now, start);
    expect(merged.conflicts).toEqual([]);
    const both = after(now, merged);
    for (const side of [both.computer, both.phone]) expect(side.analysis).toMatchObject({ intervalTargets: TARGETS, effortThresholdMs: 4 });
    const removed: Sides = { ...both, phone: { ...both.phone, analysis: { ...both.phone.analysis!, intervalTargets: null, savedAt: 300 } } };
    expect(after(removed, merge(removed, both)).computer.analysis?.intervalTargets).toBeNull();
  });

  it('première rencontre, ou fiche d’avant elles : la visée passe au côté qui n’en a pas', () => {
    const now: Sides = { computer: onComputer(), phone: onPhone({ analysis: settings({ intervalTargets: TARGETS }) }) };
    expect(after(now, merge(now)).computer.analysis?.intervalTargets).toEqual(TARGETS);
  });
});

describe('vent saisi au poignet : son origine suit son vent (lot 341)', () => {
  const settings = (patch: Partial<SessionAnalysis> = {}): SessionAnalysis => ({
    windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null,
    pumping: null, waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, intervalTargets: null, savedAt: 100, ...patch,
  });
  const WATCH = { windDeg: 240, windWatchDeg: 240 };
  /** Le vent de chaque côté après la fusion, et s'il est dit de la montre. */
  const winds = (sides: Sides) => [sides.computer, sides.phone].map(({ analysis }) => [analysis?.windDeg ?? null, analysis?.windWatchDeg]);

  it('posé d’un côté, il passe à l’autre avec son origine, première rencontre comprise ; puis plus rien à faire', () => {
    for (const analysis of [null, settings({ activeThreshold: 7 })]) {
      const start: Sides = { computer: onComputer({ analysis }), phone: onPhone({ analysis }) };
      const now: Sides = { ...start, computer: onComputer({ analysis: settings({ ...analysis, ...WATCH, savedAt: 200 }) }) };
      for (const before of [start, undefined]) {
        const both = after(now, merge(now, before));
        expect(winds(both)).toEqual([[240, 240], [240, 240]]);
        expect(both.phone.analysis?.activeThreshold ?? null).toBe(analysis?.activeThreshold ?? null);
        expect(merge(both, both)).toMatchObject({ computer: null, phone: null });
      }
    }
  });

  it('changé ou retiré ensuite d’un côté, l’origine s’en va aussi de l’autre ; de même si une version ancienne l’y laisse traîner', () => {
    const start: Sides = { computer: onComputer({ analysis: settings(WATCH) }), phone: onPhone({ analysis: settings(WATCH) }) };
    for (const windDeg of [200, null]) {
      const changed: Sides = { ...start, phone: onPhone({ analysis: settings({ windDeg, savedAt: 200 }) }) };
      expect(winds(after(changed, merge(changed, start)))).toEqual([[windDeg, undefined], [windDeg, undefined]]);
      const old: Sides = { ...start, phone: onPhone({ analysis: settings({ windDeg, windWatchDeg: 240, savedAt: 200 }) }) };
      expect(winds(after(old, merge(old, start)))[0]).toEqual([windDeg, undefined]);
    }
  });

  it('sens des vagues du poignet : il voyage avec son origine, et la perd changé d’un côté', () => {
    const waves = { waveDirectionDeg: 60, waveWatchDeg: 60 };
    const [computer, phone] = [onComputer({ sport: 'surf' }), onPhone({ sport: 'surf' })];
    const start: Sides = { computer, phone };
    const given: Sides = { computer: onComputer({ sport: 'surf', analysis: settings({ ...waves, savedAt: 200 }) }), phone };
    const both = after(given, merge(given, start));
    expect(both.phone.analysis).toMatchObject(waves);
    const old: Sides = { ...both, phone: { ...both.phone, analysis: settings({ ...waves, waveDirectionDeg: 80, savedAt: 300 }) } };
    const received = after(old, merge(old, both)).computer.analysis;
    expect(received?.waveDirectionDeg).toBe(80);
    expect(received).not.toHaveProperty('waveWatchDeg');
  });

  it('vent de la montre d’un côté, vent saisi à la main de l’autre : celui qui l’emporte garde sa propre origine, des deux côtés', () => {
    const start: Sides = { computer: onComputer(), phone: onPhone() };
    const at = (ms: number) => ({ 'analysis.windDeg': ms });
    for (const [computerAt, phoneAt, expected] of [[100, 200, [200, undefined]], [200, 100, [240, 240]]] as const) {
      const now: Sides = {
        computer: onComputer({ analysis: settings({ ...WATCH, savedAt: computerAt }), editedAt: { ...at(computerAt), 'analysis.windWatchDeg': computerAt } }),
        phone: onPhone({ analysis: settings({ windDeg: 200, savedAt: phoneAt }), editedAt: at(phoneAt) }),
      };
      const both = after(now, merge(now, start, { nowMs: 1000 }));
      expect(winds(both), `${computerAt}/${phoneAt}`).toEqual([expected, expected]);
      expect(merge(both, both)).toMatchObject({ computer: null, phone: null });
    }
  });
});

describe('chiffre de l’analyse et réglage dont il sort, d’un appareil à l’autre', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: 8, foil: true, cycling: { bikeType: 'route', bikeKg: 9, riderKg: 75 } };
  const noSettings: SessionAnalysis = {
    windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null,
    pumping: null, waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 100,
  };
  const keyOf = (record: SessionRecord): string | undefined => recordOptionsKey(record, () => activity);

  /** Le résumé refait en fond aux réglages de la fiche, comme à l'ouverture de la bibliothèque. */
  const redone = (record: Loose): Loose => {
    const { pumpingShare: _share, avgPowerW: _power, analysisSeal: _seal, ...fresh } = record.summary;
    return withSummary(record, { ...fresh, optionsKey: keyOf(record) }) as Loose;
  };
  /** « Enregistrer » dans l'analyse : réglages et chiffres écrits et scellés ensemble, avant que le résumé ne soit refait. */
  const saved = (record: Loose, settings: Partial<SessionAnalysis>, values: AnalysisSummaryValues = {}): Loose => {
    const next = applyRecordPatch(record, { analysis: { ...noSettings, ...settings, savedAt: 200 }, ...values }).record;
    return { ...next, summary: withAnalysisSeal(next.summary, { calcVersion: SUMMARY_CALC_VERSION, optionsKey: keyOf(next) }) } as Loose;
  };
  /** Les deux appareils à jour, aux mêmes réglages d'activité, le même chiffre scellé sur chacun. */
  const agreed = (sport: SportType, values: AnalysisSummaryValues): Sides => {
    const ready = (record: Loose): Loose => redone(saved(withoutCarriedSettings({ ...record, sport }), {}, values));
    return { computer: ready(onComputer()), phone: ready(onPhone()) };
  };

  const CASES: { what: string; sport: SportType; values: AnalysisSummaryValues; settings: Partial<SessionAnalysis>; next: AnalysisSummaryValues }[] = [
    { what: 'poids du vélo changé, puissance refaite', sport: 'cycling', values: { avgPowerW: 150 }, settings: { bikeWeightKg: 14 }, next: { avgPowerW: 180 } },
    { what: 'seuil changé, part pompée refaite', sport: 'wingfoil', values: { pumpingShare: 0.3 }, settings: { activeThreshold: 7 }, next: { pumpingShare: 0.4 } },
    { what: 'seuil changé, part pompée refaite et restée la même', sport: 'wingfoil', values: { pumpingShare: 0.3 }, settings: { activeThreshold: 7 }, next: { pumpingShare: 0.3 } },
    { what: 'vent saisi, part pompée inchangée', sport: 'wingfoil', values: { pumpingShare: 0.3 }, settings: { windDeg: 40 }, next: {} },
  ];
  const sides = ['computer', 'phone'] as const;
  for (const { what, sport, values, settings, next } of CASES) {
    for (const side of sides) {
      it(`${what} sur ${side === 'computer' ? 'l’ordinateur' : 'le téléphone'} : le chiffre vaut des deux côtés, résumés refaits`, () => {
        const start = agreed(sport, values);
        for (const edited of [saved(start[side], settings, next), redone(saved(start[side], settings, next))]) {
          const now: Sides = { ...start, [side]: edited };
          const both = after(now, merge(now, start));
          const last: Sides = { computer: redone(both.computer), phone: redone(both.phone) };
          for (const s of sides) {
            expect(last[s].analysis).toMatchObject(settings);
            expect(shownAnalysisValues(last[s].summary), s).toEqual({ pumpingShare: undefined, avgPowerW: undefined, ...values, ...next });
          }
          expect(merge(last, both)).toMatchObject({ computer: null, phone: null });
        }
      });
    }
  }

  it('foil décoché sur l’ordinateur : la part pompée s’en va aussi du téléphone', () => {
    const start = agreed('wingfoil', { pumpingShare: 0.3 });
    const { pumpingShare: _share, ...without } = saved(start.computer, { foil: false }).summary;
    const now: Sides = { ...start, computer: { ...saved(start.computer, { foil: false }), summary: withAnalysisSeal(without, without) } };
    expect(after(now, merge(now, start)).phone.summary.pumpingShare).toBeUndefined();
  });

  it('poids changé, seuils d’activité différents sur les deux appareils : rien de faux chez l’autre, et aucun renvoi sans fin', () => {
    const ready = (record: Loose): Loose => redone(saved({ ...record, sport: 'cycling' }, {}, { avgPowerW: 150 }));
    const start: Sides = { computer: ready(onComputer()), phone: ready(onPhone()) };
    const now: Sides = { ...start, computer: redone(saved(start.computer, { bikeWeightKg: 14 }, { avgPowerW: 180 })) };
    const both = after(now, merge(now, start));
    const last: Sides = { computer: redone(both.computer), phone: redone(both.phone) };
    expect(shownAnalysisValues(last.computer.summary).avgPowerW).toBe(180);
    expect(shownAnalysisValues(last.phone.summary).avgPowerW).toBeUndefined();
    const again = after(last, merge(last, both));
    expect(shownAnalysisValues(again.computer.summary).avgPowerW).toBe(180);
    expect(merge(again, again)).toMatchObject({ computer: null, phone: null });
  });

  it('chiffre refait à un autre seuil d’activité, propre à l’appareil : l’autre garde le sien', () => {
    const start = agreed('wingfoil', { pumpingShare: 0.3 });
    const values = { ...start.computer.summary, pumpingShare: 0.6 };
    const now: Sides = { ...start, computer: { ...start.computer, summary: withAnalysisSeal(values, { calcVersion: SUMMARY_CALC_VERSION, optionsKey: '[5,null,null,null]' }) } };
    expect(after(now, merge(now, start)).phone.summary.pumpingShare).toBe(0.3);
  });
});

describe('altitude reçue de l’autre appareil : le dénivelé du résumé est à refaire (L3-1)', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: 0, foil: null };
  const activityOf = (): ActivitySummarySettings => activity;
  const terrain = (z: number[], fetchedAt = '2026-11-02T10:00:00.000Z'): SessionTerrainElevation =>
    ({ source: 'ign', resource: 'r', version: 1, stepM: 10, fetchedAt, startMs: 0, t: z.map((_, i) => i * 1000), z });
  /** Une course dont le résumé porte l'empreinte que son propre calcul lui a laissée. */
  const ready = (record: Loose, patch: Partial<Loose> = {}): Loose => {
    const run = { ...record, sport: 'running', ...patch, summary: { ...record.summary, activitySettings: { threshold: 0 } } } as Loose;
    return { ...run, summary: { ...run.summary, optionsKey: recordOptionsKey(run, activityOf) } };
  };
  const outdated = (record: SessionRecord): boolean => isSummaryOutdated(record, activityOf);
  const start = (patch: Partial<Loose> = {}): Sides => ({ computer: ready(onComputer(), patch), phone: ready(onPhone(), patch) });

  const CASES: { what: string; from: Partial<Loose>; to: Partial<Loose> }[] = [
    { what: 'altitude du terrain trouvée', from: {}, to: { terrainElevation: terrain([10, 60]) } },
    { what: 'altitude redemandée à un autre pas', from: { terrainElevation: terrain([10, 60]) }, to: { terrainElevation: terrain([10, 30, 60]) } },
    { what: 'altitude du GPS gardée', from: { terrainElevation: terrain([10, 60]) }, to: { elevationSource: 'gps' } },
    { what: 'retour à celle du terrain', from: { terrainElevation: terrain([10, 60]), elevationSource: 'gps' }, to: { elevationSource: undefined } },
    {
      what: 'répétitions de la montre reçues (élément 355)', from: {},
      to: { intervals: [{ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail', rep: 1, startMs: 0, endMs: 60_000 }] }] },
    },
  ];
  for (const { what, from, to } of CASES) {
    for (const [side, other] of [['computer', 'phone'], ['phone', 'computer']] as const) {
      it(`${what} sur ${side === 'computer' ? 'l’ordinateur' : 'le téléphone'} : l’autre refait son résumé, réglages portés gardés, celui d’ici reste`, () => {
        const before = start(from);
        const now: Sides = { ...before, [side]: { ...before[side], ...to } };
        expect(outdated(now[side])).toBe(false);
        const both = after(now, merge(now, before));
        expect(both[other].terrainElevation).toEqual(now[side].terrainElevation);
        expect(both[other].elevationSource).toBe(now[side].elevationSource);
        expect(both[other].intervals).toEqual(now[side].intervals);
        expect(outdated(both[other])).toBe(true);
        expect(outdated(both[side])).toBe(false);
        expect(both[other].summary.activitySettings).toEqual({ threshold: 0 });
        // Refait, ce n'est pas un changement : la synchronisation suivante n'écrit rien, d'aucun côté.
        const redone: Sides = { ...both, [other]: ready(both[other]) };
        expect(syncRecordChanged(text(both[other]), text(redone[other]))).toBe(false);
        expect(merge(redone, both)).toMatchObject({ computer: null, phone: null });
      });
    }
  }

  it('la même altitude demandée par les deux appareils, ou le terrain reçu sous « GPS » : rien n’est refait', () => {
    const before = start();
    const same: Sides = {
      computer: { ...before.computer, terrainElevation: terrain([10, 60]) },
      phone: { ...before.phone, terrainElevation: terrain([10, 60], '2026-11-03T10:00:00.000Z') },
    };
    const both = after(same, merge(same, before));
    expect([outdated(both.computer), outdated(both.phone)]).toEqual([false, false]);
    const gps = start({ elevationSource: 'gps' });
    const received: Sides = { ...gps, computer: { ...gps.computer, terrainElevation: terrain([10, 60]) } };
    expect(outdated(after(received, merge(received, gps)).phone)).toBe(false);
  });

  it('la puissance posée par l’analyse revient avec le résumé refait', () => {
    const cycling: ActivitySummarySettings = { thresholdOverride: 0, foil: null, cycling: { bikeType: 'route', bikeKg: 9, riderKg: 75 } };
    const keyOf = (record: SessionRecord): string | undefined => recordOptionsKey(record, () => cycling);
    const ride = (record: Loose): Loose => {
      const next = { ...record, sport: 'cycling', summary: { ...record.summary, activitySettings: { threshold: 0 } } } as Loose;
      const summary = { ...next.summary, optionsKey: keyOf(next), avgPowerW: 150 };
      return { ...next, summary: withAnalysisSeal(summary, summary) };
    };
    const before: Sides = { computer: ride(onComputer()), phone: ride(onPhone()) };
    const now: Sides = { ...before, computer: { ...before.computer, terrainElevation: terrain([10, 60]) } };
    const { phone } = after(now, merge(now, before));
    expect(shownAnalysisValues(phone.summary).avgPowerW).toBeUndefined();
    const { avgPowerW: _power, analysisSeal: _seal, ...fresh } = phone.summary;
    expect(shownAnalysisValues(withSummary(phone, { ...fresh, optionsKey: keyOf(phone) }).summary).avgPowerW).toBe(150);
  });
});

describe('fiches qui ne se fondent pas, et deux traces du même instant', () => {
  it('une fiche d’une version plus récente, ou illisible, n’est ni fondue ni réécrite', () => {
    const texts = { computer: text(onComputer({ name: 'A' })), phone: text(onPhone({ version: RECORD_VERSION + 1 })), computerAncestor: null, phoneAncestor: null };
    expect(mergeSyncRecords(texts)).toBeNull();
    expect(mergeSyncRecords({ ...texts, phone: '{ coupé' })).toBeNull();
  });

  it('deux traces différentes : seuls les champs saisis passent, ni les sauts ni les manœuvres', () => {
    const jumps = { version: 1, computedAt: '2026-11-02T08:00:00.000Z', jumps: [] };
    const before: Sides = { computer: onComputer(), phone: onPhone() };
    const now = { ...before, phone: onPhone({ name: 'Mistral', jumps, summary: { ...before.phone.summary, maneuverCount: 12 } }) };
    const computer = after(now, merge(now, before, { editsOnly: true })).computer;
    expect(computer).toEqual({ ...before.computer, name: 'Mistral' });
    const first = after(now, merge(now, undefined, { editsOnly: true })).computer;
    expect(first).toEqual({ ...before.computer, name: 'Mistral' });
  });
});
