import { describe, expect, it } from 'vitest';
import { addRecordEdits, conflictLabels, mergeChangedRecord, mergedPlace, sameFileStat, sameStamp, withEditTimes } from './recordMerge';
import { PLACE_VERSION, type SessionPlace } from './sessionPlace';
import { SUMMARY_CALC_VERSION, type SessionRecord, type StoredSessionNotes } from './record';
import { sessionRecord } from '../test/record.fixture';

const notes = (patch: Partial<StoredSessionNotes>): StoredSessionNotes => ({
  foil: '', mast: '', wing: '', gear1: '', gear2: '', conditions: '', gear: null, comment: '', windLevel: null, waterState: null, rating: null, savedAt: 100, ...patch,
});

/** Chemins changés ici entre la fiche lue et la fiche en mémoire. */
const editsOf = (before: SessionRecord, after: SessionRecord): Map<string, unknown> => {
  const edits = new Map<string, unknown>();
  addRecordEdits(edits, before, after);
  return edits;
};

describe('chemins changés ici', () => {
  it('nom, repères, un champ de notes, sans le savedAt', () => {
    const before = sessionRecord({ notes: notes({ comment: 'a' }) });
    const after = { ...before, name: 'X', notes: notes({ comment: 'b', savedAt: 200 }) };
    expect([...editsOf(before, after).keys()].sort()).toEqual(['name', 'notes.comment']);
  });

  it('garde la valeur d\'avant le premier changement', () => {
    const a = sessionRecord({ name: 'A' });
    const b = { ...a, name: 'B' };
    const edits = editsOf(a, b);
    addRecordEdits(edits, b, { ...b, name: 'C' });
    expect(edits.get('name')).toBe('A');
  });

  it('résumé refait, vent et manœuvres compris ; chiffres de l’analyse à part ; rien pour la même fiche', () => {
    const a = sessionRecord();
    expect([...editsOf(a, { ...a, summary: { ...a.summary, distanceM: 1 } }).keys()]).toEqual(['summary']);
    expect([...editsOf(a, { ...a, summary: { ...a.summary, maneuverCount: 3, windDirDeg: 40 } }).keys()]).toEqual(['summary']);
    expect([...editsOf(a, { ...a, summary: { ...a.summary, avgPowerW: 180 } }).keys()]).toEqual(['summary.avgPowerW']);
    expect(editsOf(a, { ...a }).size).toBe(0);
  });
});

describe('instants de saisie (lot 242-3)', () => {
  it('posés sur chaque champ saisi changé, jamais sur le résumé ; les instants seuls ne sont pas un changement', () => {
    const before = sessionRecord({ notes: notes({ comment: 'a' }), editedAt: { marks: 10 } });
    const after = { ...before, name: 'X', notes: notes({ comment: 'b', savedAt: 200 }), summary: { ...before.summary, distanceM: 1 } };
    expect(withEditTimes(before, after, 500).editedAt).toEqual({ marks: 10, name: 500, 'notes.comment': 500 });
    expect(withEditTimes(before, { ...before }, 500)).toEqual(before);
    expect(editsOf(before, { ...before, editedAt: { name: 1 } }).size).toBe(0);
  });

  it('un bloc de notes né : chacun de ses champs daté', () => {
    const before = sessionRecord({ notes: null });
    const editedAt = withEditTimes(before, { ...before, notes: notes({ comment: 'b' }) }, 500).editedAt ?? {};
    expect(editedAt.notes).toBe(500);
    expect(editedAt['notes.comment']).toBe(500);
    expect(editedAt['notes.savedAt']).toBeUndefined();
  });

  it('le lieu seulement corrigé par l’utilisateur', () => {
    const found: SessionPlace = { name: 'Carnon', kind: 'eau', search: 'eau', source: 'osm', version: PLACE_VERSION, fetchedAt: '2026-11-01T10:00:00.000Z' };
    const before = sessionRecord();
    expect(withEditTimes(before, { ...before, place: found }, 500).editedAt).toBeUndefined();
    expect(withEditTimes(before, { ...before, place: { ...found, source: 'appris' } }, 500).editedAt).toBeUndefined();
    const fixed = { ...before, place: found };
    expect(withEditTimes(fixed, { ...fixed, place: { ...found, name: 'Palavas', source: 'user' } }, 500).editedAt).toEqual({ place: 500 });
  });

  it('fondus au plus grand, sauf une saisie d’ici qui ne change rien au disque', () => {
    const base = sessionRecord({ name: 'A', editedAt: { name: 100, marks: 50 } });
    const mine = { ...base, name: 'B', editedAt: { name: 300, marks: 50 } };
    const disk = { ...base, editedAt: { name: 100, marks: 80 } };
    expect(mergeChangedRecord(disk, mine, editsOf(base, mine)).record.editedAt).toEqual({ name: 300, marks: 80 });
    // Le même nom déjà sur le disque : sa date reste celle du disque.
    const same = { ...base, name: 'B', editedAt: { name: 200 } };
    expect(mergeChangedRecord(same, mine, editsOf(base, mine)).record.editedAt).toEqual({ name: 200 });
  });
});

describe('fiche changée sur le disque', () => {
  const read = sessionRecord({ notes: notes({ comment: 'lu', conditions: 'lu' }) }, { maneuverCount: 5, distanceM: 1000 });

  it('saisie facultative effacée ici : elle ne revient pas à la fusion', () => {
    const analysis = {
      windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, pumping: null,
      waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: 100,
    };
    const before = sessionRecord({ analysis: { ...analysis, intervalTargets: [{ atMs: 1000, speedMs: 4 }] } });
    const after = sessionRecord({ analysis: { ...analysis, savedAt: 200 } });
    const { record } = mergeChangedRecord(before, after, editsOf(before, after));
    expect(record.analysis).toEqual({ ...analysis, savedAt: 200 });
    expect(Object.keys(record.analysis!)).not.toContain('intervalTargets');
  });

  it('la date de saisie ne recule jamais à la fusion', () => {
    const before = sessionRecord({ name: 'Lu' });
    const mine = { ...before, name: 'Ici', editedAt: { name: 500 } };
    const disk = { ...before, name: 'Là-bas', editedAt: { name: 900 } };
    const { record } = mergeChangedRecord(disk, mine, editsOf(before, mine));
    expect(record.name).toBe('Ici');
    expect(record.editedAt).toEqual({ name: 900 });
  });

  it('rien saisi ici : le disque, partout, champs inconnus compris', () => {
    const disk = { ...read, name: 'Autre', notes: notes({ comment: 'là-bas', savedAt: 300 }), futur: { a: 1 } };
    const { record, conflicts } = mergeChangedRecord(disk, read, new Map());
    expect(record).toEqual(disk);
    expect(conflicts).toEqual([]);
  });

  it('champs différents des deux côtés : les deux gardés, sans message', () => {
    const mine = { ...read, notes: notes({ comment: 'ici', conditions: 'lu', savedAt: 150 }) };
    const disk = { ...read, name: 'Autre', notes: notes({ comment: 'lu', conditions: 'là-bas', savedAt: 300 }) };
    const { record, conflicts } = mergeChangedRecord(disk, mine, editsOf(read, mine));
    expect(record.name).toBe('Autre');
    expect(record.notes?.comment).toBe('ici');
    expect(record.notes?.conditions).toBe('là-bas');
    expect(record.notes?.savedAt).toBe(300);
    expect(conflicts).toEqual([]);
  });

  it('même champ de notes des deux côtés : le bloc le plus récent, et c\'est dit', () => {
    const mine = { ...read, notes: notes({ comment: 'ici', conditions: 'lu', savedAt: 150 }) };
    const newerDisk = { ...read, notes: notes({ comment: 'là-bas', conditions: 'lu', savedAt: 300 }) };
    const older = mergeChangedRecord(newerDisk, mine, editsOf(read, mine));
    expect(older.record.notes?.comment).toBe('là-bas');
    expect(conflictLabels(older.conflicts)).toEqual(['notes']);

    const oldDisk = { ...read, notes: notes({ comment: 'là-bas', conditions: 'lu', savedAt: 120 }) };
    const newer = mergeChangedRecord(oldDisk, mine, editsOf(read, mine));
    expect(newer.record.notes?.comment).toBe('ici');
    expect(newer.conflicts).toEqual(['notes.comment']);
  });

  it('deux appareils (`datedByClock` faux) : même champ de notes, la mémoire l’emporte quelle que soit la date, et le bloc garde celle du disque', () => {
    const mine = { ...read, notes: notes({ comment: 'ici', conditions: 'lu', savedAt: 150 }) };
    const newerDisk = { ...read, notes: notes({ comment: 'là-bas', conditions: 'lu', savedAt: 300 }) };
    const merged = mergeChangedRecord(newerDisk, mine, editsOf(read, mine), { datedByClock: false });
    expect(merged.record.notes).toMatchObject({ comment: 'ici', savedAt: 300 });
    expect(merged.conflicts).toEqual(['notes.comment']);
    // Bloc né de ce côté seulement : il arrive sans date de l'autre appareil.
    const noNotes = { ...read, notes: null };
    expect(mergeChangedRecord(noNotes, mine, editsOf(noNotes, mine), { datedByClock: false }).record.notes?.savedAt).toBe(0);
  });

  it('même valeur des deux côtés : pas de message', () => {
    const mine = { ...read, name: 'Pareil' };
    expect(mergeChangedRecord({ ...read, name: 'Pareil' }, mine, editsOf(read, mine)).conflicts).toEqual([]);
  });

  it('nom changé des deux côtés : la mémoire, et c\'est dit', () => {
    const mine = { ...read, name: 'Ici' };
    const { record, conflicts } = mergeChangedRecord({ ...read, name: 'Là-bas' }, mine, editsOf(read, mine));
    expect(record.name).toBe('Ici');
    expect(conflictLabels(conflicts)).toEqual(['nom']);
  });

  it('notes vidées ici, inchangées là-bas : vidées', () => {
    const mine = { ...read, notes: null };
    expect(mergeChangedRecord(read, mine, editsOf(read, mine)).record.notes).toBeNull();
  });

  it('champ calculé des deux côtés (sauts) : la mémoire, sans message', () => {
    const before = sessionRecord();
    const jumps = { version: 1, computedAt: 'x', jumps: [] };
    const mine = { ...before, jumps };
    const { record, conflicts } = mergeChangedRecord({ ...before, jumps: { ...jumps, computedAt: 'y' } }, mine, editsOf(before, mine));
    expect(record.jumps?.computedAt).toBe('x');
    expect(conflicts).toEqual([]);
  });

  describe('lieu changé des deux côtés (lot 215)', () => {
    const place = (name: string, source: SessionPlace['source'], fetchedAt: string, over: Partial<SessionPlace> = {}): SessionPlace => ({
      name, kind: 'eau', search: 'eau', source, version: PLACE_VERSION, fetchedAt, ...over,
    });
    const merge = (diskPlace: SessionPlace, minePlace: SessionPlace) => {
      const before = sessionRecord();
      const mine = { ...before, place: minePlace };
      return mergeChangedRecord({ ...before, place: diskPlace }, mine, editsOf(before, mine));
    };

    it('même lieu trouvé sur deux appareils : pas de conflit, le plus ancien gardé des deux côtés', () => {
      const early = place('Carnon-Plage', 'osm', '2026-11-21T08:00:00.000Z');
      const late = place('Carnon-Plage', 'osm', '2026-11-21T09:00:00.000Z');
      expect(merge(early, late)).toEqual({ record: expect.objectContaining({ place: early }), conflicts: [] });
      expect(merge(late, early)).toEqual({ record: expect.objectContaining({ place: early }), conflicts: [] });
      // Lieux appris de même nom : de même.
      expect(merge(place('Travers', 'appris', 'b'), place('Travers', 'appris', 'a')).conflicts).toEqual([]);
      // À égalité de date : celui du disque.
      const disk = place('Carnon-Plage', 'osm', 'x', { kind: 'commune' });
      expect(mergedPlace(disk, place('Carnon-Plage', 'osm', 'x')).place).toBe(disk);
    });

    it('un lieu corrigé à la main l\'emporte sur un lieu trouvé ou appris, sans conflit', () => {
      const user = place('Le Grand Travers', 'user', '2026-11-21T10:00:00.000Z');
      expect(merge(place('Carnon-Plage', 'osm', 'a'), user)).toEqual({ record: expect.objectContaining({ place: user }), conflicts: [] });
      expect(merge(user, place('Carnon-Plage', 'appris', 'z'))).toEqual({ record: expect.objectContaining({ place: user }), conflicts: [] });
      // Un lieu appris passe devant un lieu trouvé.
      const learned = place('Travers', 'appris', 'z');
      expect(mergedPlace(place('Carnon-Plage', 'osm', 'a'), learned)).toEqual({ place: learned, conflict: false });
    });

    it('deux lieux corrigés à la main différents : la mémoire, et c\'est dit ; les mêmes : rien', () => {
      const mine = place('Ici', 'user', 'a');
      const { record, conflicts } = merge(place('Là-bas', 'user', 'b'), mine);
      expect(record.place).toEqual(mine);
      expect(conflictLabels(conflicts)).toEqual(['lieu']);
      expect(merge(place('Ici', 'user', 'b'), mine).conflicts).toEqual([]);
      expect(merge(place('Ici', 'user', 'b', { to: 'Sète' }), mine).conflicts).toEqual(['place']);
    });
  });

  describe('résumé', () => {
    it('refait ici : le nôtre, vent et manœuvres compris, même si le disque en a reçu d’un ancien calcul', () => {
      const mine = { ...read, summary: { ...read.summary, distanceM: 2000, windDirDeg: 131 } };
      const disk = { ...read, summary: { ...read.summary, calcVersion: 29, maneuverCount: 9, windDirDeg: 123 } };
      expect(mergeChangedRecord(disk, mine, editsOf(read, mine)).record.summary).toEqual(mine.summary);
    });

    it('chiffre posé ici par l’analyse : le nôtre, sur le résumé du disque', () => {
      const mine = { ...read, summary: { ...read.summary, avgPowerW: 180 } };
      const disk = { ...read, summary: { ...read.summary, distanceM: 3000 } };
      expect(mergeChangedRecord(disk, mine, editsOf(read, mine)).record.summary).toEqual({ ...disk.summary, avgPowerW: 180 });
    });

    it('refait ici, mais le disque vient d\'un calcul plus récent : le disque', () => {
      const mine = { ...read, summary: { ...read.summary, distanceM: 2000 } };
      const disk = { ...read, summary: { ...read.summary, calcVersion: SUMMARY_CALC_VERSION + 1, distanceM: 3000 } };
      expect(mergeChangedRecord(disk, mine, editsOf(read, mine)).record.summary.distanceM).toBe(3000);
    });

    it('pas refait ici : celui du disque', () => {
      const mine = { ...read, name: 'Ici' };
      const disk = { ...read, summary: { ...read.summary, distanceM: 3000 } };
      expect(mergeChangedRecord(disk, mine, editsOf(read, mine)).record.summary.distanceM).toBe(3000);
    });

    it('altitude d’un autre que celui du résumé gardé : sans empreinte, réglages portés figés d’après la fiche d’où il vient', () => {
      const terrainElevation = { source: 'ign' as const, resource: 'r', version: 1, stepM: 10, fetchedAt: '2026-11-02T10:00:00.000Z', startMs: 0, t: [0, 1000], z: [10, 60] };
      const run: SessionRecord = { ...read, sport: 'running', summary: { ...read.summary, optionsKey: '[8,null,null,null]' } };
      // Résumé refait ici pendant que le disque recevait l'altitude : le nôtre est gardé, à refaire.
      const mine = { ...run, summary: { ...run.summary, distanceM: 2000 } };
      const { summary } = mergeChangedRecord({ ...run, terrainElevation }, mine, editsOf(run, mine)).record;
      expect(summary).toMatchObject({ distanceM: 2000, activitySettings: { threshold: 8 } });
      expect(summary.optionsKey).toBeUndefined();
      // Altitude posée ici, résumé du disque : de même.
      const posed = { ...run, terrainElevation };
      expect(mergeChangedRecord(run, posed, editsOf(run, posed)).record.summary.optionsKey).toBeUndefined();
      // Altitude déjà des deux côtés, ou posée ici avec son résumé : rien à refaire.
      const both = { ...posed, name: 'Ici' };
      expect(mergeChangedRecord(posed, both, editsOf(posed, both)).record.summary).toEqual(posed.summary);
      const redone = { ...posed, summary: { ...run.summary, elevationGainM: 50 } };
      expect(mergeChangedRecord(run, redone, editsOf(run, redone)).record.summary).toEqual(redone.summary);
    });

    it('résumé du disque illisible : celui de la mémoire', () => {
      const { summary } = mergeChangedRecord({ ...read, summary: null }, read, new Map()).record;
      expect(summary).toEqual(read.summary);
    });
  });
});

describe('tampon d’une fiche (lot 113)', () => {
  it('ne tient pour inchangé qu’un fichier de même taille et de même date, connues', () => {
    expect(sameStamp({ size: 10, mtimeMs: 5 }, { size: 10, mtimeMs: 5 })).toBe(true);
    expect(sameStamp({ size: 10, mtimeMs: 5 }, { size: 11, mtimeMs: 5 })).toBe(false);
    expect(sameStamp({ size: 10, mtimeMs: 5 }, { size: 10, mtimeMs: 4 })).toBe(false);
  });

  it('ne prouve rien sans tampon, sans fichier ni date (fournisseur du téléphone qui ne la donne pas)', () => {
    expect(sameStamp(undefined, { size: 10, mtimeMs: 5 })).toBe(false);
    expect(sameStamp({ size: 10, mtimeMs: 5 }, null)).toBe(false);
    expect(sameStamp({ size: 10, mtimeMs: 0 }, { size: 10, mtimeMs: 0 })).toBe(false);
  });

  it('sans date d’un côté, l’exécutant tient pourtant le fichier de même taille pour celui qu’il a listé', () => {
    expect(sameFileStat({ size: 10, mtimeMs: 5 }, { size: 10, mtimeMs: 5 })).toBe(true);
    expect(sameFileStat({ size: 10, mtimeMs: 0 }, { size: 10, mtimeMs: 5 })).toBe(true);
    expect(sameFileStat({ size: 10, mtimeMs: 0 }, { size: 10, mtimeMs: 0 })).toBe(true);
    expect(sameFileStat({ size: 10, mtimeMs: 5 }, { size: 10, mtimeMs: 4 })).toBe(false);
    expect(sameFileStat({ size: 10, mtimeMs: 0 }, { size: 11, mtimeMs: 0 })).toBe(false);
  });
});
