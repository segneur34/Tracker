import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARKER_FILE, RESTING_HR_FILE, settingsPath } from '../../library/folderLayout';
import { restingHrFileText, type StoredRestingResult } from '../../library/restingHrStore';
import { buildSettingsFile, parseSettingsFile, serializeSettingsFile, type SettingsEdits } from '../../library/settingsFile';
import { markerTextWithDevice } from '../../library/syncBase';
import { settle, trackTestTimers } from '../../test/library.fixture';
import { putSyncSession, syncMemoryFolder, type SyncFolder } from '../../test/syncFolder.fixture';
import type { SyncLockOptions, SyncOutcome } from './sync';

/**
 * Preuve du lot 368, chaîne entière : la vraie bibliothèque de l'ordinateur, sa première synchronisation, puis la
 * relecture qui la suit. C'est elle, et non la synchronisation, qui récrit le fichier de réglages de l'ordinateur, fondu
 * avec celui du téléphone (lot 361) : l'ancienne version doit être gardée avant.
 */

const T0 = Date.UTC(2026, 10, 1, 10, 0, 0);
const HOUR = 3_600_000;
const TEL_ID = 'appareil-telephone';
const TAB_ID = 'appareil-tablette';
const OWN = settingsPath('pc.json');
const REDMI = settingsPath('redmi.json');
const FOLDER = 'C:\\copies\\2026-11-21 12-00-00';

const storage = new Map<string, string>();
let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  stopTestTimers = trackTestTimers();
  storage.clear();
  storage.set('tracker.deviceName', JSON.stringify('PC'));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k),
  });
  vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' });
  vi.stubGlobal('window', { addEventListener: () => undefined, location: { reload: () => undefined, replace: () => undefined } });
});
afterEach(() => {
  stopTestTimers();
  vi.unstubAllGlobals();
});

const resting = (startedAtMs: number): StoredRestingResult => ({
  startedAtMs, version: 1, lowestBpm: 48, fromS: 60, toS: 120, meanBpm: 52, maxBpm: 60, coverage: 1, series: [50, 49, 48],
});

const settings = (id: string, name: string, savedAt: number, me: Record<string, unknown>, edits: SettingsEdits = {}): string =>
  serializeSettingsFile(buildSettingsFile({ 'tracker.sportSettings': {}, 'tracker.runnerProfile': { me } }, savedAt, null, { id, name }, undefined, edits));

const weightOf = (text: string | null): unknown =>
  (parseSettingsFile(text)?.values['tracker.runnerProfile'] as { me?: Record<string, unknown> } | undefined)?.me?.weightKg ?? null;

/** Un téléphone dont le profil a été saisi après celui de l'ordinateur, avec la copie des réglages d'une tablette. */
const newPhone = (): SyncFolder => {
  const phone = syncMemoryFolder({ phone: true, cable: true, clockMs: 1_800_000_500_000 });
  phone.put(MARKER_FILE, markerTextWithDevice(phone.text(MARKER_FILE), TEL_ID) as string);
  putSyncSession(phone, T0);
  const later = Date.now() + HOUR;
  phone.put(REDMI, settings(TEL_ID, 'Redmi', later, { name: 'Téléphone', weightKg: 78 }, { 'profil/me/weightKg': { at: later }, 'profil/me/name': { at: later } }));
  phone.put(settingsPath('tablette.json'), settings(TAB_ID, 'Tablette', 500, { weightKg: 70 }));
  phone.put(RESTING_HR_FILE, restingHrFileText([resting(T0)]));
  return phone;
};

/** L'application de l'ordinateur, ouverte sur `computer`, interface affichée. */
const launch = async (computer: SyncFolder) => {
  const kept: { side: string; path: string; text: string }[] = [];
  /** Versions portant la saisie de l'ordinateur remplacées par une qui ne la porte plus, sans avoir été gardées. */
  const lost: string[] = [];
  /** Chemins dont la prochaine écriture échoue, une fois. */
  const failOnce = new Set<string>();
  const folder: SyncFolder = {
    ...computer,
    writeText: async (path, text) => {
      if (failOnce.delete(path)) throw new Error('fichier occupé');
      const old = path === OWN ? computer.text(path) : null;
      if (weightOf(old) === 80 && weightOf(text) !== 80 && !kept.some((k) => k.side === 'computer' && k.path === path && k.text === old)) lost.push(old!);
      await computer.writeText(path, text);
    },
  };
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder }),
  }));
  const library = await import('../useSessionLibrary');
  const { synchronizePhone } = await import('./sync');
  const records = await import('../../settings/storedRecord');
  await library.openLibrary();
  await settle(library);
  library.startLibraryUi(() => false);
  return {
    kept, lost, failOnce,
    /** Un geste dans le Profil. */
    setMe: (me: Record<string, unknown>) => records.writeStoredRecords('tracker.runnerProfile', { me }),
    /** Les réglages écrits dans le dossier, sans attendre leur délai. */
    written: () => library.flushBeforeExit(),
    /** Une synchronisation, sa relecture comprise. */
    synchronize: (phone: SyncFolder, options: SyncLockOptions = {}): Promise<SyncOutcome> => synchronizePhone(phone, {
      phoneRoutes: true,
      keepReplaced: async (side, path, bytes) => {
        kept.push({ side, path, text: new TextDecoder().decode(bytes) });
        return FOLDER;
      },
      ...options,
    }),
  };
};

const newComputer = (): SyncFolder => syncMemoryFolder({ clockMs: 1_800_000_000_000 });

describe('réglages de l’ordinateur récrits par la relecture qui suit la première synchronisation', () => {
  it('profil saisi sur l’ordinateur, plus récent au téléphone : l’ancien fichier est gardé à l’octet, et son dossier dit', async () => {
    const computer = newComputer();
    const app = await launch(computer);
    app.setMe({ name: 'Ordinateur', weightKg: 80 });
    await app.written();
    const before = computer.text(OWN);
    expect(weightOf(before)).toBe(80);
    const outcome = await app.synchronize(newPhone());
    expect(outcome).toMatchObject({ complete: true, safetyCopy: FOLDER, notKept: [] });
    expect(app.kept.filter((k) => k.side === 'computer')).toEqual([{ side: 'computer', path: OWN, text: before }]);
    // La relecture a bien fondu et récrit le fichier : c'est ce qui le rendait nécessaire.
    expect(weightOf(computer.text(OWN))).toBe(78);
    expect(app.lost).toEqual([]);
  });

  it('saisie encore en attente d’écriture au clic, ou faite pendant l’échange : la version gardée la porte', async () => {
    for (const during of [false, true]) {
      storage.clear();
      storage.set('tracker.deviceName', JSON.stringify('PC'));
      const computer = newComputer();
      const app = await launch(computer);
      const gesture = (): void => app.setMe({ weightKg: 80 });
      if (!during) gesture();
      expect(weightOf(computer.text(OWN))).toBeNull();
      const outcome = await app.synchronize(newPhone(), during ? { onPlanned: gesture } : {});
      expect(outcome).toMatchObject({ complete: true, safetyCopy: FOLDER });
      expect(app.kept.filter((k) => k.path === OWN && k.side === 'computer').map((k) => weightOf(k.text)), String(during)).toEqual([80]);
      expect(weightOf(computer.text(OWN))).toBe(78);
      expect(app.lost).toEqual([]);
    }
  });

  it('liaison coupée après chaque écriture du téléphone, relecture, puis reprise : jamais récrit sans avoir été gardé', async () => {
    let afterSettings = 0;
    for (let n = 0; n < 60; n++) {
      storage.clear();
      storage.set('tracker.deviceName', JSON.stringify('PC'));
      const computer = newComputer();
      const app = await launch(computer);
      app.setMe({ weightKg: 80 });
      await app.written();
      const before = computer.text(OWN);
      expect(weightOf(before)).toBe(80);
      // Un test de FC à envoyer au téléphone, après les réglages reçus : la liaison peut se couper entre les deux.
      computer.put(RESTING_HR_FILE, restingHrFileText([resting(T0 - 24 * HOUR)]));
      const phone = newPhone();
      phone.cutAfter(n);
      const cut = await app.synchronize(phone);
      if (cut.complete) {
        expect(afterSettings).toBeGreaterThan(0);
        return;
      }
      if (computer.text(REDMI) !== null) {
        afterSettings++;
        expect(weightOf(computer.text(OWN)), `fondu par la relecture de la coupure ${n}`).toBe(78);
        expect(cut.safetyCopy, `dossier dit dès la passe coupée ${n}`).toBe(FOLDER);
      }
      phone.cutAfter(null);
      let last = await app.synchronize(phone);
      if (!last.complete) last = await app.synchronize(phone);
      expect(last.complete, `coupure ${n}`).toBe(true);
      expect(app.lost, `coupure ${n}`).toEqual([]);
      expect(app.kept.some((k) => k.side === 'computer' && k.path === OWN && k.text === before), `coupure ${n}`).toBe(true);
    }
    throw new Error('la synchronisation ne finit jamais');
  });

  it('ordinateur neuf : les réglages du téléphone y arrivent, rien n’est gardé, coupé ou non', async () => {
    let cuts = 0;
    for (let n = 0; n < 60; n++) {
      storage.clear();
      storage.set('tracker.deviceName', JSON.stringify('PC'));
      const computer = newComputer();
      const app = await launch(computer);
      expect(computer.text(OWN)).not.toBeNull();
      const phone = newPhone();
      phone.cutAfter(n);
      let last = await app.synchronize(phone);
      const wasCut = !last.complete;
      phone.cutAfter(null);
      for (let i = 0; i < 2 && !last.complete; i++) last = await app.synchronize(phone);
      expect(last, `coupure ${n}`).toMatchObject({ complete: true, safetyCopy: null, notKept: [] });
      expect(weightOf(computer.text(OWN)), `coupure ${n}`).toBe(78);
      expect(app.kept, `coupure ${n}`).toEqual([]);
      if (!wasCut) {
        expect(cuts).toBeGreaterThan(3);
        return;
      }
      cuts++;
    }
    throw new Error('la synchronisation ne finit jamais');
  });

  it('ordinateur neuf, première passe incomplète : ce qu’il a reçu et fondu n’est pas pris pour une saisie à garder', async () => {
    const computer = newComputer();
    const app = await launch(computer);
    app.failOnce.add(settingsPath('tablette.json'));
    const phone = newPhone();
    const first = await app.synchronize(phone);
    expect(first.complete).toBe(false);
    expect(weightOf(computer.text(OWN))).toBe(78);
    const outcome = await app.synchronize(phone);
    expect(outcome).toMatchObject({ complete: true, notKept: [] });
    expect(computer.text(settingsPath('tablette.json'))).not.toBeNull();
    expect(app.kept.filter((k) => k.side === 'computer')).toEqual([]);
  });

  it('réglages qui ne s’écrivent pas dans le dossier : la version gardée peut être en retard, le compte rendu le dit', async () => {
    const computer = newComputer();
    const app = await launch(computer);
    app.setMe({ weightKg: 80 });
    await app.written();
    const outcome = await app.synchronize(newPhone(), { settleOwnSettings: () => Promise.reject(new Error('disque')) });
    expect(outcome).toMatchObject({ complete: true, safetyCopy: FOLDER, notKept: [OWN] });
  });
});
