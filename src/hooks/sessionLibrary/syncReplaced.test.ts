import { describe, expect, it } from 'vitest';
import { MARKER_FILE, RESTING_HR_FILE, routePath, sessionPath, settingsPath } from '../../library/folderLayout';
import { imuFileName, recordFileName, type StoredSessionNotes } from '../../library/record';
import { restingHrFileText, type StoredRestingResult } from '../../library/restingHrStore';
import { buildSettingsFile, serializeSettingsFile, type SettingsEdits } from '../../library/settingsFile';
import { SYNC_DIR, markerTextWithDevice, syncFileRole, type SyncSideName } from '../../library/syncBase';
import { TRASH_DIR } from '../../library/trash';
import { ROUTE_FORMAT, ROUTE_VERSION, serializeRouteRecord } from '../../planning/routeRecord';
import type { MemoryFolder } from '../../platform/memoryFolder';
import {
  deleteSyncSession, editSyncRecord, putSyncSession, syncGpxName, syncMemoryFolder, syncSessionFiles, trashSyncSession, type SyncFolder,
} from '../../test/syncFolder.fixture';
import { SYNC_RUNNING_PATH, executeSync, type SyncOptions, type SyncOutcome, type SyncRemote } from './sync';
import type { KeepReplaced } from './syncReplaced';

/**
 * Preuve du lot 368 : la copie entière des deux mémoires n'existe plus. Une première synchronisation depuis un
 * ordinateur neuf ne change aucun fichier du téléphone ; depuis un ordinateur qui a déjà des données, chaque fichier
 * remplacé, d'un côté ou de l'autre, a d'abord été gardé, à l'octet, même quand la liaison est coupée en route.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;
const T0 = Date.UTC(2026, 10, 1, 10, 0, 0);
const NOW = Date.UTC(2026, 10, 21, 12, 0, 0);
const at = (k: number): number => T0 + k * HOUR;
const fileOf = (k: number): string => syncGpxName(at(k));
const iso = (k: number): string => new Date(T0 + k * DAY).toISOString();

const PC_ID = 'appareil-ordinateur';
const TEL_ID = 'appareil-telephone';
const TAB_ID = 'appareil-tablette';

const note = (comment: string, savedAt: number): StoredSessionNotes => ({
  foil: '', mast: '', wing: '', gear1: '', gear2: '', conditions: '', gear: null, comment, windLevel: null, waterState: null, rating: null, savedAt,
});

const resting = (startedAtMs: number): StoredRestingResult => ({
  startedAtMs, version: 1, lowestBpm: 48, fromS: 60, toS: 120, meanBpm: 52, maxBpm: 60, coverage: 1, series: [50, 49, 48],
});

const settings = (id: string, name: string, savedAt: number, me: Record<string, unknown> | null, edits: SettingsEdits = {}): string =>
  serializeSettingsFile(buildSettingsFile({
    'tracker.sportSettings': { activities: [] }, ...(me ? { 'tracker.runnerProfile': { me } } : {}),
  }, savedAt, null, { id, name }, undefined, edits));

const putRoute = (folder: SyncFolder, base: string, created: number, updated: number, lat = 43.5): void => {
  folder.put(routePath(`${base}.gpx`), `<gpx>${base} ${updated} ${lat}</gpx>`);
  folder.put(routePath(`${base}.json`), serializeRouteRecord({
    format: ROUTE_FORMAT, version: ROUTE_VERSION, name: base, activityId: null, createdAt: iso(created), updatedAt: iso(updated),
    waypoints: [{ lat, lon: 3.9 }, { lat: lat + 0.01, lon: 3.91 }], legs: [],
  }));
};

/** Pose l'identifiant de l'appareil dans le marqueur d'un dossier. */
const setDevice = (folder: SyncFolder, id: string): void => folder.put(MARKER_FILE, markerTextWithDevice(folder.text(MARKER_FILE), id) as string);

/** Un téléphone qui a servi : sessions avec capteurs, itinéraires, réglages avec profil et photo, tests de FC, journal, corbeille pleine. */
const fullPhone = ({ cable = true, device = true }: { cable?: boolean; device?: boolean } = {}): SyncFolder => {
  const phone = syncMemoryFolder({ phone: true, clockMs: 1_800_000_417_000, cable });
  if (device) setDevice(phone, TEL_ID);
  for (let k = 0; k < 5; k++) putSyncSession(phone, at(k), { imuBytes: k % 2 === 0 ? 64 + k : undefined, hz: k === 1 ? 5 : 1, record: { notes: note(`note ${k}`, 100 + k) } });
  for (let k = 0; k < 3; k++) putRoute(phone, `tour ${k}`, k, k + 1);
  phone.put(settingsPath('Redmi.json'), settings(TEL_ID, 'Redmi', 500, { name: 'Moi', photo: 'data:image/jpeg;base64,AAAA', weightKg: 78 }, { 'profil/me/weightKg': { at: 400 } }));
  phone.put(settingsPath('Tablette.json'), settings(TAB_ID, 'Tablette', 200, null));
  phone.put(RESTING_HR_FILE, restingHrFileText([resting(3), resting(2), resting(1)]));
  phone.put('journaux/enregistrement-1.json', '{"journal":1}');
  phone.put(`${TRASH_DIR}/corbeille.json`, '{"version":1,"entries":[]}');
  phone.put(`${TRASH_DIR}/1700000000000-vieille/a.gpx`, '<gpx>vieille</gpx>');
  return phone;
};

/** Un ordinateur neuf : son marqueur, et son fichier de réglages, écrit au premier lancement et sans rien de saisi. */
const newComputer = (clockMs = 1_800_000_000_000): SyncFolder => {
  const computer = syncMemoryFolder({ clockMs });
  setDevice(computer, PC_ID);
  computer.put(settingsPath('PC.json'), settings(PC_ID, 'PC', 900, null));
  return computer;
};

/** Contenu de chaque fichier d'un dossier, octet pour octet, par chemin. */
const bytesOf = async (folder: SyncFolder): Promise<Map<string, string>> => {
  await folder.list('');
  const all = new Map<string, string>();
  for (const path of folder.paths()) all.set(path, ((await folder.readBytes(path)) ?? new Uint8Array()).join(','));
  return all;
};

/** Le marqueur sans ce que la synchronisation y pose. */
const markerRest = (folder: SyncFolder): Record<string, unknown> => {
  const { id: _id, passage: _passage, synchro: _synchro, ...rest } = JSON.parse(folder.text(MARKER_FILE) as string) as Record<string, unknown>;
  return rest;
};

interface Kept {
  side: SyncSideName;
  path: string;
  bytes: string;
}

interface Audit {
  kept: Kept[];
  /** Fichiers remplacés par un autre contenu, avec celui d'avant. */
  replaced: Kept[];
  /** Remplacements faits sans que l'ancienne version, à l'octet, ait été gardée avant : jamais. */
  unguarded: string[];
}

/** Un dossier dont chaque remplacement est relevé au moment où il se fait, sous la garde : l'ancienne version doit être déjà gardée. */
const audited = <F extends MemoryFolder>(side: SyncSideName, folder: F, audit: Audit, mustKeep: boolean): F => {
  const check = async (path: string, next: Uint8Array): Promise<void> => {
    if (['ignored', 'marker'].includes(syncFileRole(path))) return;
    const old = (await folder.stat(path)) === null ? null : await folder.readBytes(path);
    if (old === null || old.join(',') === next.join(',')) return;
    const entry = { side, path, bytes: old.join(',') };
    audit.replaced.push(entry);
    // Relevé et non levé ici : l'exécutant attraperait l'erreur (`run` la dit à la fin).
    if (mustKeep && !audit.kept.some((k) => k.side === side && k.path === path && k.bytes === entry.bytes)) audit.unguarded.push(`${side} ${path}`);
  };
  return {
    ...folder,
    writeBytes: async (path: string, bytes: Uint8Array) => {
      await check(path, bytes);
      await folder.writeBytes(path, bytes);
    },
    writeText: async (path: string, text: string) => {
      await check(path, new TextEncoder().encode(text));
      await folder.writeText(path, text);
    },
  };
};

let ids = 0;
const FOLDER = 'C:\\copies\\2026-11-21 12-00-00';

/** Une synchronisation relevée ; `mustKeep` : tout remplacement doit avoir été gardé avant. */
const run = async (
  computer: SyncFolder, phone: SyncFolder, audit: Audit, options: SyncOptions = {}, mustKeep = true,
): Promise<SyncOutcome> => {
  const keepReplaced: KeepReplaced = async (side, path, bytes) => {
    audit.kept.push({ side, path, bytes: bytes.join(',') });
    return FOLDER;
  };
  const outcome = await executeSync(audited('computer', computer, audit, mustKeep), audited('phone', phone as SyncRemote, audit, mustKeep), {
    now: () => NOW, newFolderId: () => `dossier-garde-${String(++ids).padStart(4, '0')}`, computerDeviceId: PC_ID, phoneRoutes: true, keepReplaced, ...options,
  });
  expect(audit.unguarded).toEqual([]);
  return outcome;
};

const newAudit = (): Audit => ({ kept: [], replaced: [], unguarded: [] });

/** Chaque fichier que le téléphone portait est encore là, au même endroit, à l'octet ; seul son marqueur a reçu ce que la synchronisation y pose. */
const expectUntouched = async (phone: SyncFolder, before: Map<string, string>, rest: Record<string, unknown>, except: readonly string[] = []): Promise<string[]> => {
  const after = await bytesOf(phone);
  for (const [path, bytes] of before) {
    if (path !== MARKER_FILE && !except.includes(path)) expect(after.get(path) === bytes, `${path} inchangé`).toBe(true);
  }
  expect(markerRest(phone)).toEqual(rest);
  return [...after.keys()].filter((path) => !before.has(path));
};

describe('preuve : un ordinateur neuf ne change aucun fichier du téléphone', () => {
  const variants: { name: string; prepare?: (computer: SyncFolder, phone: SyncFolder) => void | Promise<void>; options?: SyncOptions; clockMs?: number; device?: boolean }[] = [
    { name: 'ordinateur vierge' },
    { name: 'marqueur du téléphone sans identifiant d’appareil', device: false },
    { name: 'horloge de l’ordinateur cinq ans en avance', clockMs: 1_800_000_000_000 + 5 * YEAR, options: { now: () => NOW + 5 * YEAR } },
    { name: 'horloge de l’ordinateur cinq ans en retard', clockMs: 1_800_000_000_000 - 5 * YEAR, options: { now: () => NOW - 5 * YEAR } },
    {
      name: 'corbeille de l’ordinateur pleine des mêmes sessions',
      prepare: async (computer) => {
        for (const k of [0, 1, 2]) {
          putSyncSession(computer, at(k));
          await trashSyncSession(computer, at(k), fileOf(k));
        }
      },
    },
    {
      name: 'téléphone avec un GPX sans fiche et une fiche illisible',
      prepare: (_computer, phone) => {
        putSyncSession(phone, at(20), { withRecord: false });
        putSyncSession(phone, at(21));
        phone.put(sessionPath(recordFileName(fileOf(21))), '{ illisible');
      },
    },
  ];
  for (const { name, prepare, options, clockMs, device } of variants) {
    for (const cable of [true, false]) {
      it(`${name}${cable ? '' : ', téléphone lu en direct'}`, async () => {
        const phone = fullPhone({ cable, device });
        const computer = newComputer(clockMs);
        await prepare?.(computer, phone);
        const before = await bytesOf(phone);
        const rest = markerRest(phone);
        const audit = newAudit();
        const outcome = await run(computer, phone, audit, { confirmDeletions: true, ...options });
        expect(outcome.refusal).toBeNull();
        expect(outcome.first).not.toBeNull();
        expect(outcome).toMatchObject({ linkLost: null, error: null, safetyCopy: null, notKept: [] });
        // Seul ajout possible : le fichier de réglages de l'ordinateur.
        expect(await expectUntouched(phone, before, rest)).toEqual([settingsPath('PC.json')]);
        expect(audit.kept).toEqual([]);
        expect(audit.replaced.filter((r) => r.side === 'phone')).toEqual([]);
        expect(phone.aside().size).toBe(0);
      });
    }
  }

  it('après « Tout supprimer » sur un ordinateur déjà synchronisé : première rencontre, seule l’ancienne copie de ses réglages est remplacée, et gardée', async () => {
    const phone = fullPhone();
    const old = newComputer();
    expect((await run(old, phone, newAudit())).complete).toBe(true);
    const before = await bytesOf(phone);
    const rest = markerRest(phone);
    // Dossier vidé, marqueur sans identifiant : l'appareil, lui, garde le sien, et réécrit des réglages neufs.
    const computer = newComputer();
    computer.put(settingsPath('PC.json'), settings(PC_ID, 'PC', 1200, null));
    const audit = newAudit();
    const outcome = await run(computer, phone, audit, { confirmDeletions: true });
    expect(outcome.first).not.toBeNull();
    expect(outcome.complete).toBe(true);
    expect(await expectUntouched(phone, before, rest, [settingsPath('PC.json')])).toEqual([]);
    expect(audit.kept).toEqual([{ side: 'phone', path: settingsPath('PC.json'), bytes: before.get(settingsPath('PC.json')) }]);
    expect(await syncSessionFiles(computer)).toEqual([0, 1, 2, 3, 4].map(fileOf));
  });
});

/** Un ordinateur qui a déjà servi : sessions et itinéraire communs changés des deux côtés, test de FC, réglages d'un autre appareil plus récents, profil saisi. */
const usedPair = (): { computer: SyncFolder; phone: SyncFolder } => {
  const phone = fullPhone();
  const computer = newComputer();
  for (const k of [0, 1]) {
    putSyncSession(computer, at(k), { imuBytes: k === 0 ? 64 : undefined, hz: k === 1 ? 5 : 1, record: { notes: note(`note ${k} de l’ordinateur`, 900 + k) } });
  }
  editSyncRecord(phone, fileOf(1), (r) => ({ ...r, name: 'Nommée au téléphone' }));
  putSyncSession(computer, at(9));
  // Le même itinéraire, changé après sur l'ordinateur ; un autre, changé après sur le téléphone.
  putRoute(computer, 'tour 0', 0, 8, 44);
  putRoute(computer, 'tour 1', 1, 1, 44);
  computer.put(settingsPath('Tablette.json'), settings(TAB_ID, 'Tablette', 700, null));
  computer.put(settingsPath('PC.json'), settings(PC_ID, 'PC', 900, { name: 'Moi', weightKg: 80 }, { 'profil/me/weightKg': { at: 800 } }));
  computer.put(RESTING_HR_FILE, restingHrFileText([resting(5)]));
  return { computer, phone };
};

/** Ce que portent les deux dossiers à la fin, hors base, témoin et marqueurs. */
const finalOf = async ({ computer, phone }: { computer: SyncFolder; phone: SyncFolder }): Promise<Record<string, string>> => {
  const picture: Record<string, string> = {};
  for (const [side, folder] of [['ordinateur', computer], ['telephone', phone]] as const) {
    for (const [path, bytes] of await bytesOf(folder)) {
      if (['ignored', 'marker'].includes(syncFileRole(path))) continue;
      picture[`${side} ${path}`] = bytes;
    }
  }
  return picture;
};

describe('preuve : chaque remplacement est gardé avant, à l’octet', () => {
  it('ordinateur qui a déjà servi : fiches, itinéraire, réglages d’un autre appareil, FC repos, et les réglages du téléphone', async () => {
    const pair = usedPair();
    const before = { computer: await bytesOf(pair.computer), phone: await bytesOf(pair.phone) };
    const audit = newAudit();
    const outcome = await run(pair.computer, pair.phone, audit);
    expect(outcome).toMatchObject({ complete: true, safetyCopy: FOLDER, notKept: [] });
    const on = (side: SyncSideName): string[] => audit.replaced.filter((r) => r.side === side).map((r) => r.path).sort();
    expect(on('phone')).toEqual(expect.arrayContaining([
      RESTING_HR_FILE, routePath('tour 0.gpx'), routePath('tour 0.json'), settingsPath('Tablette.json'), sessionPath(recordFileName(fileOf(0))),
    ]));
    expect(on('computer')).toEqual(expect.arrayContaining([RESTING_HR_FILE, routePath('tour 1.json')]));
    // Jamais un GPX de session ni des capteurs.
    expect(audit.replaced.filter((r) => /^sessions\/.*\.(gpx|imu)$/i.test(r.path))).toEqual([]);
    // Chaque ancienne version gardée est celle d'avant la synchronisation, une seule fois.
    for (const k of audit.kept) expect(before[k.side].get(k.path) === k.bytes, `${k.side} ${k.path}`).toBe(true);
    const keys = audit.kept.map((k) => `${k.side} ${k.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Rien d'autre que ce qui est remplacé, et les réglages propres de chaque appareil, que le profil de l'autre peut changer
    // quand il relira sa mémoire (la relecture de l'ordinateur : `syncOwnSettings.test.ts`).
    expect(keys.filter((key) => !audit.replaced.some((r) => `${r.side} ${r.path}` === key)).sort())
      .toEqual([`computer ${settingsPath('PC.json')}`, `phone ${settingsPath('Redmi.json')}`]);
    // Une fois la première synchronisation finie, plus rien n'est gardé.
    const later = newAudit();
    editSyncRecord(pair.phone, fileOf(0), (r) => ({ ...r, name: 'Renommée' }));
    expect((await run(pair.computer, pair.phone, later, {}, false)).safetyCopy).toBeNull();
    expect(later.replaced.length).toBeGreaterThan(0);
    expect(later.kept).toEqual([]);
  });

  it('marqueur du téléphone sans identifiant : tous ses fichiers de réglages qui ne sont pas ceux de l’ordinateur sont gardés', async () => {
    const phone = fullPhone({ device: false });
    const computer = newComputer();
    computer.put(settingsPath('PC.json'), settings(PC_ID, 'PC', 900, { weightKg: 80 }, { 'profil/me/weightKg': { at: 800 } }));
    const audit = newAudit();
    expect((await run(computer, phone, audit)).complete).toBe(true);
    expect(audit.kept.filter((k) => k.side === 'phone').map((k) => k.path).sort()).toEqual([settingsPath('Redmi.json'), settingsPath('Tablette.json')]);
    expect(audit.kept.filter((k) => k.side === 'computer').map((k) => k.path)).toEqual([settingsPath('PC.json')]);
  });

  it('capteurs restés seuls sur le téléphone, de même taille : gardés avant d’être remplacés', async () => {
    const phone = syncMemoryFolder({ phone: true, clockMs: 1_800_000_417_000, cable: true });
    const computer = newComputer();
    putSyncSession(computer, at(0), { imuBytes: 40 });
    phone.put(sessionPath(imuFileName(fileOf(0))), new Uint8Array(40).fill(9));
    const audit = newAudit();
    await run(computer, phone, audit);
    expect(audit.kept).toEqual([{ side: 'phone', path: sessionPath(imuFileName(fileOf(0))), bytes: new Uint8Array(40).fill(9).join(',') }]);
  });

  it('ordinateur déjà synchronisé puis vidé à la main : rien d’effacé au téléphone, les retraits vont dans sa corbeille, après la question du garde-fou', async () => {
    const phone = fullPhone();
    const computer = newComputer();
    expect((await run(computer, phone, newAudit())).complete).toBe(true);
    for (let k = 0; k < 5; k++) deleteSyncSession(computer, fileOf(k));
    const before = await bytesOf(phone);
    const audit = newAudit();
    // Le garde-fou retient tout tant que l'utilisateur n'a pas répondu.
    const asked = await run(computer, phone, audit, {}, false);
    expect(asked.deletions).toBe('awaitingConfirmation');
    expect(await syncSessionFiles(phone)).toHaveLength(5);
    const outcome = await run(computer, phone, audit, { confirmDeletions: true }, false);
    expect(outcome.first).toBeNull();
    expect(audit.replaced).toEqual([]);
    expect(await syncSessionFiles(phone)).toEqual([]);
    const after = await bytesOf(phone);
    const inTrash = [...after].filter(([path]) => path.startsWith(`${TRASH_DIR}/`)).map(([, bytes]) => bytes);
    for (const [path, bytes] of before) {
      if (path === MARKER_FILE) continue;
      expect(after.get(path) === bytes || (path.startsWith('sessions/') && inTrash.includes(bytes)), `${path} gardé`).toBe(true);
    }
  });
});

describe('preuve : une coupure après chaque opération, puis la reprise', () => {
  it('tout finit comme sans coupure, chaque remplacement gardé une fois, dans sa version d’origine', async () => {
    const whole = usedPair();
    expect((await run(whole.computer, whole.phone, newAudit())).complete).toBe(true);
    const expected = await finalOf(whole);
    for (const cutSide of ['phone', 'computer'] as const) {
      let cuts = 0;
      for (let n = 0; n < 400; n++) {
        const pair = usedPair();
        const before = { computer: await bytesOf(pair.computer), phone: await bytesOf(pair.phone) };
        const audit = newAudit();
        pair[cutSide].cutAfter(n);
        const cut = await run(pair.computer, pair.phone, audit);
        pair[cutSide].cutAfter(null);
        if (cut.complete) break;
        cuts++;
        const label = `coupure ${cutSide} après ${n}`;
        let last = await run(pair.computer, pair.phone, audit);
        // Un reste d'une copie coupée peut demander une passe de plus ; jamais une réponse.
        if (!last.complete) last = await run(pair.computer, pair.phone, audit);
        expect(last.complete, label).toBe(true);
        const final = await finalOf(pair);
        expect(Object.keys(final).filter((key) => final[key] !== expected[key]), label).toEqual([]);
        expect(Object.keys(final).sort(), label).toEqual(Object.keys(expected).sort());
        // Une même version peut être redemandée (coupée entre la garde et l'écriture) : la coquille ne la range qu'une fois.
        const versions = new Map<string, Set<string>>();
        for (const k of audit.kept) versions.set(`${k.side} ${k.path}`, (versions.get(`${k.side} ${k.path}`) ?? new Set()).add(k.bytes));
        for (const [key, seen] of versions) {
          const [side, ...path] = key.split(' ');
          expect(seen.size, `${label} : ${key} gardé une fois`).toBe(1);
          expect(before[side as SyncSideName].get(path.join(' ')) === [...seen][0], `${label} : ${key} d'origine`).toBe(true);
        }
        expect(pair.computer.text(SYNC_RUNNING_PATH), label).toBeNull();
      }
      expect(cuts, cutSide).toBeGreaterThan(15);
    }
  });

  it('ordinateur neuf : coupé n’importe où puis repris, le téléphone ne change pas et rien n’est gardé', async () => {
    let cuts = 0;
    for (let n = 0; n < 400; n++) {
      const phone = fullPhone();
      const computer = newComputer();
      const before = await bytesOf(phone);
      const rest = markerRest(phone);
      const audit = newAudit();
      computer.cutAfter(n);
      const cut = await run(computer, phone, audit);
      computer.cutAfter(null);
      if (cut.complete) break;
      cuts++;
      let last = await run(computer, phone, audit, { confirmDeletions: true });
      if (!last.complete) last = await run(computer, phone, audit, { confirmDeletions: true });
      expect(last.complete, `coupure après ${n}`).toBe(true);
      expect(await expectUntouched(phone, before, rest), `coupure après ${n}`).toEqual([settingsPath('PC.json')]);
      expect(audit.kept.filter((k) => k.side === 'phone'), `coupure après ${n}`).toEqual([]);
      expect(await syncSessionFiles(computer), `coupure après ${n}`).toEqual([0, 1, 2, 3, 4].map(fileOf));
    }
    expect(cuts).toBeGreaterThan(15);
  });

  it('témoin d’une version précédente, avec sa copie de sécurité : lu sans erreur, la copie n’est ni redite ni refaite', async () => {
    const phone = fullPhone();
    const computer = newComputer();
    computer.put(SYNC_RUNNING_PATH, JSON.stringify({ startedAtMs: NOW - HOUR, safetyCopy: 'C:\\copies\\vieille', safetyCopyAtMs: NOW - HOUR, phone: 'x' }));
    expect(await run(computer, phone, newAudit())).toMatchObject({ interrupted: true, complete: true, safetyCopy: null });
    expect(computer.paths().some((p) => p === SYNC_RUNNING_PATH)).toBe(false);
    expect(computer.paths().some((p) => p.startsWith(`${SYNC_DIR}/`))).toBe(true);
  });
});

describe('preuve : une garde qui échoue n’arrête pas la synchronisation', () => {
  it('tout se fait, chaque fichier remplacé sans garde est nommé, et la liaison n’est pas dite perdue', async () => {
    const pair = usedPair();
    const audit = newAudit();
    const outcome = await run(pair.computer, pair.phone, audit, { keepReplaced: async () => Promise.reject(new Error('disque plein')) }, false);
    expect(outcome).toMatchObject({ complete: true, linkLost: null, error: null, safetyCopy: null });
    const replaced = new Set(audit.replaced.map((r) => r.path));
    expect([...outcome.notKept].sort()).toEqual([...replaced, settingsPath('PC.json'), settingsPath('Redmi.json')].sort());
  });
});
