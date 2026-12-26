import { DEFAULT_INTERVAL_PRESETS } from '../settings/activityPresets';
import type { IntervalPreset } from '../recording/intervalTimer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITIES_VERSION, DEFAULT_ACTIVITIES, upgradeActivities } from '../core/activities';
import { settle, trackTestTimers } from '../test/library.fixture';
import { createFakeFolder } from '../test/memoryFolder.fixture';

/**
 * Bandeau des réglages entre deux appareils (lot 294) : un téléphone et le programme Windows, chacun son stockage, un
 * même dossier `reglages/` (celui que la synchronisation laisse des deux côtés : chaque appareil y a son fichier et la
 * copie de celui de l'autre). Une réponse donnée tient tant qu'aucun réglage ne change vraiment.
 */

const files = new Map<string, string>();
const log: string[] = [];
const folder = createFakeFolder(files, log);

type DeviceName = 'pc' | 'tel';
const storages: Record<DeviceName, Map<string, string>> = { pc: new Map(), tel: new Map() };

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  stopTestTimers = trackTestTimers();
  files.clear();
  log.length = 0;
  for (const name of ['pc', 'tel'] as const) storages[name].clear();
  storages.pc.set('tracker.deviceId', JSON.stringify('id-pc'));
  storages.pc.set('tracker.deviceName', JSON.stringify('PC'));
  storages.tel.set('tracker.deviceId', JSON.stringify('id-tel'));
  storages.tel.set('tracker.deviceName', JSON.stringify('Téléphone'));
  vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' });
  vi.stubGlobal('window', { addEventListener: () => undefined });
});
afterEach(() => {
  stopTestTimers();
  vi.unstubAllGlobals();
});

/**
 * Lance l'application sur l'appareil `name`, comme `main.tsx` : ouverture de la mémoire, puis mise à jour de la liste
 * d'activités et des pré-réglages, et le fichier de l'appareil récrit s'il le faut.
 */
const launch = async (name: DeviceName) => {
  const data = storages[name];
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) });
  vi.resetModules();
  vi.doMock('../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder }),
  }));
  const library = await import('./useSessionLibrary');
  const settings = await import('./useSportSettings');
  await library.openLibrary();
  await settle(library);
  const activities = settings.upgradeStoredActivities();
  const presets = settings.upgradeStoredPresets();
  if (activities || presets) await library.settingsUpgraded();
  await settle(library);
  return { library, settings };
};

const offerOn = async (name: DeviceName): Promise<string | null> =>
  (await launch(name)).library.readLibraryState().settingsOffer?.name ?? null;

/** Réglages rangés tels quels sur l'appareil, datés comme par un geste : son fichier suit au lancement suivant. */
const setStored = (name: DeviceName, key: string, value: unknown, savedAt = Date.now()): void => {
  storages[name].set(key, JSON.stringify(value));
  storages[name].set('tracker.settingsSavedAt', JSON.stringify(savedAt));
};

const sport = (name: DeviceName): Record<string, unknown> => JSON.parse(storages[name].get('tracker.sportSettings') ?? '{}');

describe('réglages pris d’un autre appareil : la réponse tient (lot 294)', () => {
  it('même version : après « Prendre ceux du téléphone », ni l’un ni l’autre ne se voit reproposer l’autre', async () => {
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 9 }, presetsVersion: 5, activitiesVersion: 11 }, 2000);
    expect(await offerOn('tel')).toBeNull();
    setStored('pc', 'tracker.sportSettings', { thresholds: { wingfoil: 6 }, presetsVersion: 5, activitiesVersion: 11 }, 1000);
    const pc = await launch('pc');
    expect(pc.library.readLibraryState().settingsOffer?.name).toBe('Téléphone');
    await pc.library.adoptSettingsFile('telephone.json');
    expect(await offerOn('pc')).toBeNull();
    expect(await offerOn('tel')).toBeNull();
    expect(await offerOn('pc')).toBeNull();
  });

  it('le téléphone change un réglage après que l’ordinateur a pris les siens : proposé à l’ordinateur, et l’ancien réglage jamais au téléphone', async () => {
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 9 }, presetsVersion: 5, activitiesVersion: 11 }, 2000);
    await launch('tel');
    setStored('pc', 'tracker.sportSettings', { thresholds: { wingfoil: 6 }, presetsVersion: 5, activitiesVersion: 11 }, 1000);
    await (await launch('pc')).library.adoptSettingsFile('telephone.json');
    // Avant le lot 294, le téléphone se voyait proposer « Prendre ceux de PC », c'est-à-dire son propre ancien réglage.
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 11 }, presetsVersion: 5, activitiesVersion: 11 }, 5000);
    expect(await offerOn('tel')).toBeNull();
    expect(await offerOn('pc')).toBe('Téléphone');
    expect(await offerOn('tel')).toBeNull();
  });

  it('l’ordinateur change un réglage après avoir pris ceux du téléphone : proposé au téléphone', async () => {
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 9 }, presetsVersion: 5 }, 2000);
    await launch('tel');
    setStored('pc', 'tracker.sportSettings', { thresholds: { wingfoil: 6 }, presetsVersion: 5 }, 1000);
    await (await launch('pc')).library.adoptSettingsFile('telephone.json');
    expect(await offerOn('tel')).toBeNull();
    setStored('pc', 'tracker.sportSettings', { thresholds: { wingfoil: 12 }, presetsVersion: 5 });
    expect(await offerOn('pc')).toBeNull();
    expect(await offerOn('tel')).toBe('PC');
  });

  it('réglages identiques, vus sans réponse : un changement ici ne fait pas proposer ceux de l’autre, un changement là-bas oui', async () => {
    // Pris avant le lot 294 : le fichier de l'ordinateur ne dit pas de qui viennent ses réglages.
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 9 }, presetsVersion: 5 }, 2000);
    await launch('tel');
    setStored('pc', 'tracker.sportSettings', { thresholds: { wingfoil: 9 }, presetsVersion: 5 }, 3000);
    expect(await offerOn('pc')).toBeNull();
    expect(await offerOn('tel')).toBeNull();
    // Le téléphone change un réglage : il ne se voit pas proposer l'ancien, celui de l'ordinateur.
    setStored('tel', 'tracker.sportSettings', { thresholds: { wingfoil: 11 }, presetsVersion: 5 }, 4000);
    expect(await offerOn('tel')).toBeNull();
    expect(await offerOn('pc')).toBe('Téléphone');
  });

  it('« Garder les miens » tient à la mise à jour de l’autre appareil, qui ne fait que récrire les mêmes réglages', async () => {
    const before = DEFAULT_ACTIVITIES.map((a) => (a.id === 'wingfoil' ? { ...a, name: 'Bateau' } : a));
    // Le téléphone, d'avant le lot 280, aux réglages différents de ceux de l'ordinateur, déjà à jour.
    setStored('tel', 'tracker.sportSettings', { activities: before, activitiesVersion: 10, presetsVersion: 5, thresholds: { wingfoil: 9 } }, 2000);
    files.set('reglages/telephone.json', JSON.stringify({
      format: 'tracker-reglages', version: 2, savedAt: 2000, device: { id: 'id-tel', name: 'Téléphone' },
      values: { 'tracker.sportSettings': JSON.parse(storages.tel.get('tracker.sportSettings')!) },
    }));
    setStored('pc', 'tracker.sportSettings', { activitiesVersion: ACTIVITIES_VERSION, presetsVersion: 5, thresholds: { wingfoil: 6 } }, 1000);
    const pc = await launch('pc');
    expect(pc.library.readLibraryState().settingsOffer?.name).toBe('Téléphone');
    pc.library.keepOwnSettings('telephone.json');
    // Le téléphone est mis à jour : sa liste aussi, son fichier est récrit, ses réglages n'ont pas changé.
    expect(await offerOn('tel')).toBe('PC');
    expect(JSON.parse(files.get('reglages/telephone.json')!).values['tracker.sportSettings'].activitiesVersion).toBe(ACTIVITIES_VERSION);
    expect(await offerOn('pc')).toBeNull();
  });

  it('mise à jour de l’ordinateur après celle du téléphone : sa liste d’activités mise à jour au lancement ne fait pas proposer celle du téléphone', async () => {
    // Liste d'avant le lot 280 : l'ancienne « Voile », renommée « Bateau » par l'utilisateur, à côté du vrai bateau.
    const before = DEFAULT_ACTIVITIES.map((a) => (a.id === 'wingfoil' ? { ...a, name: 'Bateau' } : a));
    const after = upgradeActivities(before, 10);
    expect(after.find((a) => a.id === 'wingfoil')?.name).toBe('Wing');
    // Téléphone déjà mis à jour : sa liste est celle d'après, son fichier aussi.
    setStored('tel', 'tracker.sportSettings', { activities: after, activitiesVersion: ACTIVITIES_VERSION, presetsVersion: 5, thresholds: { wingfoil: 9 } }, 2000);
    expect(await offerOn('tel')).toBeNull();
    // L'ordinateur, aux mêmes réglages, lancé pour la première fois dans la nouvelle version.
    setStored('pc', 'tracker.sportSettings', { activities: before, activitiesVersion: 10, presetsVersion: 5, thresholds: { wingfoil: 9 } }, 1000);
    expect(await offerOn('pc')).toBeNull();
    expect((sport('pc').activities as { id: string; name: string }[]).find((a) => a.id === 'wingfoil')?.name).toBe('Wing');
    expect(await offerOn('tel')).toBeNull();
  });

  it('une écriture de tenue (version des pré-réglages ajoutée en ouvrant un module) ne fait pas reproposer des réglages pris', async () => {
    // Réglages d'une écriture d'avant la version des pré-réglages : rien à effacer, la version reste absente.
    setStored('tel', 'tracker.sportSettings', { longPressMs: 3000 }, 2000);
    await launch('tel');
    setStored('pc', 'tracker.sportSettings', { longPressMs: 1500, presetsVersion: 5 }, 1000);
    const pc = await launch('pc');
    expect(pc.library.readLibraryState().settingsOffer?.name).toBe('Téléphone');
    await pc.library.adoptSettingsFile('telephone.json');
    // Le téléphone ouvre un module : choix retenu, et version des pré-réglages ajoutée par l'écriture.
    setStored('tel', 'tracker.sportSettings', { longPressMs: 3000, moduleActivity: { voile: 'wingfoil' }, presetsVersion: 5 }, 3000);
    expect(await offerOn('tel')).toBeNull();
    expect(await offerOn('pc')).toBeNull();
  });

  it('un réglage mis puis remis à son défaut là-bas (table vide) ne compte pas comme une différence', async () => {
    setStored('tel', 'tracker.sportSettings', { longPressMs: 3000, presetsVersion: 5 }, 2000);
    await launch('tel');
    setStored('pc', 'tracker.sportSettings', { longPressMs: 1500, presetsVersion: 5 }, 1000);
    await (await launch('pc')).library.adoptSettingsFile('telephone.json');
    // Le téléphone règle un seuil puis le remet au défaut : la table reste, vide.
    setStored('tel', 'tracker.sportSettings', { longPressMs: 3000, thresholds: {}, presetsVersion: 5 }, 3000);
    expect(await offerOn('tel')).toBeNull();
    expect(await offerOn('pc')).toBeNull();
  });
});

/**
 * Lot 361 : matériel, case « Zones », séances gardées, réglages des tests et profil passent d'un appareil à l'autre
 * sans question, le plus récent l'emportant ; la question reste pour les autres réglages. Les gestes partent des
 * fonctions que l'écran appelle, l'horloge est posée par l'essai.
 */
describe('fondus sans question d’un appareil à l’autre (lot 361)', () => {
  const COMMUN = {
    presetsVersion: 5, activitiesVersion: ACTIVITIES_VERSION, longPressMs: 1500,
    gearGroups: { running: [{ id: 'g1', name: 'Chaussures', items: [{ id: 'i1', name: 'Route' }, { id: 'i2', name: 'Trail' }] }] },
  };
  const SEANCE = { reps: 5, workS: 240, restS: 0 };
  let now = 1_000_000;
  /** Une minute plus tard. */
  const later = () => { now += 60_000; };

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.stubGlobal('window', { addEventListener: () => undefined, location: { reload: () => undefined, replace: () => undefined } });
    for (const name of ['pc', 'tel'] as const) setStored(name, 'tracker.sportSettings', COMMUN, 1000);
  });
  afterEach(() => vi.restoreAllMocks());

  type App = Awaited<ReturnType<typeof launch>> & { records: typeof import('../settings/storedRecord') };

  /** L'application ouverte sur l'appareil, interface affichée : ses gestes sont suivis. */
  const open = async (name: DeviceName): Promise<App> => {
    const app = await launch(name);
    app.library.startLibraryUi(() => false);
    return { ...app, records: await import('../settings/storedRecord') };
  };
  /** Un geste fait sur l'appareil, une minute après le précédent, puis l'application fermée. */
  const on = async (name: DeviceName, gesture: (app: App) => void): Promise<void> => {
    later();
    const app = await open(name);
    gesture(app);
    await app.library.flushBeforeExit();
  };
  /** Chaque appareil ouvre une fois la mémoire commune : ce qu'une synchronisation leur apporte. */
  const exchange = async (...names: DeviceName[]): Promise<(string | null)[]> => {
    const offers: (string | null)[] = [];
    for (const name of names) offers.push((await open(name)).library.readLibraryState().settingsOffer?.name ?? null);
    return offers;
  };

  type Group = { id: string; name: string; items: { id: string; name: string }[] };
  const gear = (name: DeviceName, activity = 'running'): string[] | null =>
    (sport(name).gearGroups as Record<string, Group[]> | undefined)?.[activity]
      ?.map((g) => `${g.name} : ${g.items.map((i) => i.name).join(', ')}`) ?? null;
  const setGear = (change: (groups: Group[]) => Group[], activity = 'running') => ({ settings }: App) =>
    settings.updateStoredSettings((s) => ({ ...s, gearGroups: { ...s.gearGroups, [activity]: change((s.gearGroups?.[activity] ?? []) as Group[]) } }));
  const removePiece = (id: string) => setGear((groups) => groups.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== id) })));
  const renamePiece = (id: string, name: string) =>
    setGear((groups) => groups.map((g) => ({ ...g, items: g.items.map((i) => (i.id === id ? { ...i, name } : i)) })));
  const presets = (name: DeviceName, key: 'intervalPresets' | 'timerPresets' = 'timerPresets'): string[] | null =>
    (sport(name)[key] as { name: string }[] | undefined)?.map((p) => p.name) ?? null;
  const me = (name: DeviceName): Record<string, unknown> => JSON.parse(storages[name].get('tracker.runnerProfile') ?? '{}').me ?? {};
  const setMe = (patch: Record<string, unknown>) => ({ records }: App) =>
    records.writeStoredRecords('tracker.runnerProfile', { me: { ...records.readStoredRecords<Record<string, unknown>>('tracker.runnerProfile').me, ...patch } });

  /** Fichier d'un appareil resté en 1.1.21 : ses réglages, sans date par élément. */
  const oldFile = (name: DeviceName, sportSettings: Record<string, unknown>, savedAt: number, profile?: Record<string, unknown>): void => {
    const [fileName, device] = name === 'tel' ? ['telephone.json', { id: 'id-tel', name: 'Téléphone' }] : ['pc.json', { id: 'id-pc', name: 'PC' }];
    files.set(`reglages/${fileName}`, `${JSON.stringify({
      format: 'tracker-reglages', version: 2, savedAt, device,
      values: { 'tracker.sportSettings': sportSettings, ...(profile ? { 'tracker.runnerProfile': { me: profile } } : {}) },
    }, null, 2)}\n`);
  };

  const GESTES: Record<string, { geste: (app: App) => void; lu: (name: DeviceName) => unknown; attendu: unknown }> = {
    'pièce ajoutée à la liste depuis une session': {
      geste: ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'), lu: gear, attendu: ['Chaussures : Route, Trail, Pointes'],
    },
    'pièce retirée dans Réglages': { geste: removePiece('i1'), lu: gear, attendu: ['Chaussures : Trail'] },
    'pièce renommée dans Réglages': { geste: renamePiece('i1', 'Route usée'), lu: gear, attendu: ['Chaussures : Route usée, Trail'] },
    'case « Zones »': {
      geste: ({ settings }) => settings.updateStoredSettings((s) => ({ ...s, hrZoneLines: { running: true } })),
      lu: (name) => (sport(name).hrZoneLines as Record<string, unknown> | undefined)?.running, attendu: true,
    },
    'séance du Timer gardée': { geste: ({ settings }) => settings.saveIntervalPreset('timer', 'Gainage', SEANCE), lu: (name) => presets(name), attendu: ['Gainage'] },
    'séance du Fractionné retirée': {
      geste: ({ settings }) => settings.removeShownPreset('fractionne', DEFAULT_INTERVAL_PRESETS.find((p) => p.id === 's2')!),
      lu: (name) => presets(name, 'intervalPresets'), attendu: ['20 × 10-10', '20 × 30-30'],
    },
    'réglage d’un test': {
      geste: ({ settings }) => settings.saveFitnessTestSettings('vo2max', { effortS: 720 }),
      lu: (name) => sport(name).fitnessTests, attendu: { vo2max: { effortS: 720 } },
    },
    'FC max retenue d’une séance': {
      geste: setMe({ hrMax: 190, hrMaxSource: { kind: 'seance', atMs: 5 } }),
      lu: (name) => [me(name).hrMax, me(name).hrMaxSource], attendu: [190, { kind: 'seance', atMs: 5 }],
    },
  };
  for (const [title, { geste, lu, attendu }] of Object.entries(GESTES)) {
    it(`${title} : sur l’autre appareil sans question, puis plus rien ne s’écrit`, async () => {
      await exchange('tel', 'pc', 'tel');
      await on('tel', geste);
      expect(lu('tel')).toEqual(attendu);
      expect(await exchange('pc', 'tel')).toEqual([null, null]);
      expect(lu('pc')).toEqual(attendu);
      expect(lu('tel')).toEqual(attendu);
      // Aucune boucle : les deux appareils rouverts, ni leurs réglages ni leurs fichiers ne bougent.
      await exchange('pc', 'tel');
      const before = [storages.pc.get('tracker.sportSettings'), storages.tel.get('tracker.sportSettings')];
      log.length = 0;
      await exchange('tel', 'pc', 'tel');
      expect(log.filter((l) => l.includes('reglages/'))).toEqual([]);
      expect([storages.pc.get('tracker.sportSettings'), storages.tel.get('tracker.sportSettings')]).toEqual(before);
    });
  }

  it('un seuil et une pièce changés ensemble : la pièce est passée, la question reste pour le seuil seul', async () => {
    await exchange('tel', 'pc', 'tel');
    await on('tel', ({ settings }) => {
      settings.updateStoredSettings((s) => ({ ...s, thresholds: { wingfoil: 9 } }));
      settings.addGearItem('running', 'g1', 'Pointes');
    });
    const pc = await open('pc');
    expect(pc.library.readLibraryState().settingsOffer?.name).toBe('Téléphone');
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail, Pointes']);
    expect(sport('pc').thresholds).toBeUndefined();
    // « Garder les miens » : le seuil reste, la pièce aussi.
    pc.library.keepOwnSettings('telephone.json');
    expect(await exchange('pc', 'tel', 'pc')).toEqual([null, null, null]);
    expect(sport('pc').thresholds).toBeUndefined();
  });

  it('« Prendre ceux de … » du bandeau prend le seuil, sans toucher à la pièce ni au poids changés ici depuis', async () => {
    await exchange('tel', 'pc', 'tel');
    await on('tel', ({ settings }) => settings.updateStoredSettings((s) => ({ ...s, thresholds: { wingfoil: 9 } })));
    await on('pc', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
    await on('pc', setMe({ weightKg: 71 }));
    later();
    const pc = await open('pc');
    await pc.library.adoptSettingsFile('telephone.json', 'question');
    expect(sport('pc').thresholds).toEqual({ wingfoil: 9 });
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail, Pointes']);
    expect(me('pc').weightKg).toBe(71);
    // Lot 294 : ni l'un ni l'autre ne se voit reproposer l'autre, et la pièce et le poids passent.
    expect(await exchange('tel', 'pc', 'tel')).toEqual([null, null, null]);
    expect(gear('tel')).toEqual(['Chaussures : Route, Trail, Pointes']);
    expect(me('tel').weightKg).toBe(71);
    // Le téléphone change encore son seuil : l'ancien ne lui est jamais proposé en retour, malgré la fusion.
    await on('tel', ({ settings }) => settings.updateStoredSettings((s) => ({ ...s, thresholds: { wingfoil: 11 } })));
    await on('tel', ({ settings }) => settings.addGearItem('running', 'g1', 'Cross'));
    expect(await exchange('pc')).toEqual(['Téléphone']);
    expect(await exchange('tel')).toEqual([null]);
  });

  it('« Reprendre » (Réglages) remplace tout et date les différences : l’autre appareil suit', async () => {
    await exchange('tel', 'pc', 'tel');
    await on('pc', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
    later();
    const pc = await open('pc');
    await pc.library.adoptSettingsFile('telephone.json');
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail']);
    await exchange('tel', 'pc', 'tel');
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail']);
    expect(gear('tel')).toEqual(['Chaussures : Route, Trail']);
  });

  it('pièce ajoutée puis retirée avant le retour de l’autre : elle ne revient pas', async () => {
    await exchange('tel', 'pc', 'tel');
    await on('tel', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
    await exchange('pc');
    const id = (sport('tel').gearGroups as Record<string, Group[]>).running[0].items[2].id;
    await on('tel', removePiece(id));
    await exchange('pc', 'tel', 'pc');
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail']);
    expect(gear('tel')).toEqual(['Chaussures : Route, Trail']);
  });

  it('retrait d’un côté, ajout de l’autre, le même jour : les deux tiennent, dans un ordre d’ouverture ou l’autre', async () => {
    for (const order of [['pc', 'tel'], ['tel', 'pc']] as DeviceName[][]) {
      files.clear();
      for (const name of ['pc', 'tel'] as const) {
        setStored(name, 'tracker.sportSettings', COMMUN, 1000);
        storages[name].delete('tracker.settingsEdits');
        storages[name].delete('tracker.answeredSettings');
      }
      await exchange('tel', 'pc', 'tel');
      // Les deux gestes se font sans que l'un ait vu l'autre : le fichier du premier est rangé après.
      const pcBefore = files.get('reglages/pc.json')!;
      await on('pc', removePiece('i1'));
      const pcAfter = files.get('reglages/pc.json')!;
      files.set('reglages/pc.json', pcBefore);
      await on('tel', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
      files.set('reglages/pc.json', pcAfter);
      await exchange(...order, ...order);
      expect(gear('pc')).toEqual(['Chaussures : Trail, Pointes']);
      expect(gear('tel')).toEqual(['Chaussures : Trail, Pointes']);
    }
  });

  it('deux séances d’avant au même numéro sur deux appareils : aucune ne se perd', async () => {
    const liste = (name: string, reps: number) => [{ id: 's1', name, workout: { reps, workS: 40, restS: 20 } }];
    setStored('tel', 'tracker.sportSettings', { ...COMMUN, timerPresets: liste('Gainage', 4) }, 1000);
    setStored('pc', 'tracker.sportSettings', { ...COMMUN, timerPresets: liste('Tabata', 8) }, 1000);
    await exchange('tel', 'pc', 'tel', 'pc');
    expect(presets('tel')!.sort()).toEqual(['Gainage', 'Tabata']);
    expect(presets('pc')!.sort()).toEqual(['Gainage', 'Tabata']);
    // Retirée ici, elle l'est là-bas, et l'autre reste.
    await on('pc', ({ settings }) => {
      settings.removeShownPreset('timer', (sport('pc').timerPresets as IntervalPreset[]).find((p) => p.name === 'Gainage')!);
    });
    await exchange('tel', 'pc', 'tel');
    expect([presets('tel'), presets('pc')]).toEqual([['Tabata'], ['Tabata']]);
  });

  it('séance ouverte dans l’éditeur ou en cours de retrait pendant une fusion : la bonne est modifiée ou retirée, rien ne se perd', async () => {
    const seance = (id: string, name: string, reps: number) => ({ id, name, workout: { reps, workS: 40, restS: 20 } });
    const [gainage, tabata] = [seance('s1', 'Gainage', 4), seance('s2', 'Tabata', 8)];
    const list = () => (sport('pc').timerPresets as { name: string; workout: { reps: number } }[]).map((p) => `${p.name} ${p.workout.reps}`);
    setStored('pc', 'tracker.sportSettings', { ...COMMUN, timerPresets: [gainage, tabata] }, 1000);
    setStored('tel', 'tracker.sportSettings', { ...COMMUN, timerPresets: [gainage, seance('s2', 'Pompes', 10)] }, 1000);
    // Les séances montrées sont celles d'avant la fusion ; Gainage, modifiée au téléphone, a changé de contenu ici.
    await on('tel', ({ settings }) => void settings.saveShownPreset('timer', gainage, 'Gainage', { ...gainage.workout, reps: 5 }));
    await exchange('pc', 'tel', 'pc');
    expect(list().sort()).toEqual(['Gainage 5', 'Pompes 10', 'Tabata 8']);
    await on('pc', ({ settings }) => {
      expect(settings.saveShownPreset('timer', gainage, 'Gainage', { ...gainage.workout, reps: 6 })).toBe(true);
      settings.removeShownPreset('timer', tabata);
    });
    expect(list().sort()).toEqual(['Gainage 6', 'Pompes 10']);
    // Retirée entre-temps : la saisie s'ajoute ; dans une liste pleine, rien n'est écrit et la page le dit.
    await on('pc', ({ settings }) => {
      expect(settings.saveShownPreset('timer', tabata, 'Tabata', { ...tabata.workout, reps: 9 })).toBe(true);
      settings.removeShownPreset('timer', seance('s9', 'Inconnue', 1));
      expect(list().sort()).toEqual(['Gainage 6', 'Pompes 10', 'Tabata 9']);
      while (list().length < 30) settings.saveIntervalPreset('timer', 'Autre', tabata.workout);
      expect(settings.saveShownPreset('timer', null, 'De trop', tabata.workout)).toBe(false);
    });
    expect(list()).toHaveLength(30);
    expect(list()).not.toContain('De trop 8');
  });

  it('le même champ du profil changé des deux côtés : la saisie la plus récente gagne, un champ vidé reste vidé', async () => {
    await on('tel', setMe({ weightKg: 70, heightCm: 180, name: 'Tom' }));
    await exchange('pc', 'tel');
    expect(me('pc')).toMatchObject({ weightKg: 70, heightCm: 180, name: 'Tom' });
    const telBefore = files.get('reglages/telephone.json')!;
    await on('tel', setMe({ weightKg: 72 }));
    const telAfter = files.get('reglages/telephone.json')!;
    files.set('reglages/telephone.json', telBefore);
    await on('pc', setMe({ weightKg: 74, heightCm: null }));
    files.set('reglages/telephone.json', telAfter);
    await exchange('tel', 'pc', 'tel');
    for (const name of ['pc', 'tel'] as const) expect(me(name)).toMatchObject({ weightKg: 74, heightCm: null, name: 'Tom' });
  });

  it('activité supprimée ici : son matériel n’est pas retiré là-bas', async () => {
    const trail = { id: 'a-essai', name: 'Essai', base: 'running', color: '#d11a1a' };
    const avec = { ...COMMUN, activities: [...DEFAULT_ACTIVITIES, trail], gearGroups: { ...COMMUN.gearGroups, 'a-essai': COMMUN.gearGroups.running } };
    for (const name of ['pc', 'tel'] as const) setStored(name, 'tracker.sportSettings', avec, 1000);
    await exchange('tel', 'pc', 'tel');
    await on('pc', ({ settings }) => settings.updateStoredSettings((s) => ({
      ...s, activities: DEFAULT_ACTIVITIES, gearGroups: { running: s.gearGroups!.running! },
    })));
    expect(await exchange('tel', 'pc')).toEqual(['PC', null]);
    expect(gear('tel', 'a-essai')).toEqual(['Chaussures : Route, Trail']);
    expect(gear('pc', 'a-essai')).toBeNull();
  });

  describe('avec un appareil resté en 1.1.21', () => {
    it('une pièce ajoutée là-bas arrive, une pièce retirée ici ne revient pas, un ancien poids n’écrase pas le nouveau', async () => {
      oldFile('tel', COMMUN, 1000, { weightKg: 70 });
      setStored('pc', 'tracker.runnerProfile', { me: { weightKg: 70 } }, 1000);
      await exchange('pc');
      await on('pc', removePiece('i1'));
      await on('pc', setMe({ weightKg: 73 }));
      // Le téléphone ajoute une pièce ; il a toujours la pièce retirée ici, et l'ancien poids.
      later();
      oldFile('tel', { ...COMMUN, gearGroups: { running: [{ id: 'g1', name: 'Chaussures', items: [...COMMUN.gearGroups.running[0].items, { id: 'i3', name: 'Pointes' }] }] } }, now, { weightKg: 70 });
      expect(await exchange('pc')).toEqual([null]);
      expect(gear('pc')).toEqual(['Chaussures : Trail, Pointes']);
      expect(me('pc').weightKg).toBe(73);
      // Le poids changé là-bas ensuite est, lui, le plus récent.
      later();
      oldFile('tel', COMMUN, now, { weightKg: 69 });
      await exchange('pc');
      expect(me('pc').weightKg).toBe(69);
      // Une pièce absente de son fichier n'est jamais prise pour un retrait.
      expect(gear('pc')).toEqual(['Chaussures : Trail, Pointes']);
    });

    it('il a pris les réglages d’ici : ses anciennes valeurs ne reviennent pas par-dessus les nouvelles', async () => {
      const { buildSettingsFile, serializeSettingsFile } = await import('../library/settingsFile');
      setStored('pc', 'tracker.runnerProfile', { me: { weightKg: 70 } }, 1000);
      await exchange('pc');
      oldFile('tel', COMMUN, 1000, { weightKg: 68 });
      await exchange('pc');
      await on('pc', setMe({ weightKg: 73 }));
      later();
      const pris = buildSettingsFile({ 'tracker.sportSettings': COMMUN, 'tracker.runnerProfile': { me: { weightKg: 70 } } }, now, null, { id: 'id-tel', name: 'Téléphone' }, 'id-pc');
      files.set('reglages/telephone.json', serializeSettingsFile(pris));
      await exchange('pc');
      expect(me('pc').weightKg).toBe(73);
    });

    it('pièce et poids changés là-bas en 1.1.21, puis « Prendre ceux du PC » après sa mise à jour : ils arrivent ici', async () => {
      const sansPointes = { weightKg: 70 };
      setStored('pc', 'tracker.runnerProfile', { me: sansPointes }, 1000);
      setStored('pc', 'tracker.sportSettings', { ...COMMUN, thresholds: { wingfoil: 9 } }, 1000);
      oldFile('tel', COMMUN, 1000, sansPointes);
      await exchange('pc');
      // Téléphone encore en 1.1.21 : « Pointes » et 72 kg, sans date ; l'ordinateur ne lit pas son fichier d'ici la reprise.
      later();
      const [chaussures] = COMMUN.gearGroups.running;
      setStored('tel', 'tracker.sportSettings', { ...COMMUN, gearGroups: { running: [{ ...chaussures, items: [...chaussures.items, { id: 'i3', name: 'Pointes' }] }] } }, now);
      setStored('tel', 'tracker.runnerProfile', { me: { weightKg: 72 } }, now);
      later();
      const tel = await open('tel');
      expect(tel.library.readLibraryState().settingsOffer?.name).toBe('PC');
      await tel.library.adoptSettingsFile('pc.json', 'question');
      expect(gear('tel')).toEqual(['Chaussures : Route, Trail, Pointes']);
      expect(await exchange('pc', 'tel', 'pc')).toEqual([null, null, null]);
      for (const name of ['pc', 'tel'] as const) {
        expect(gear(name)).toEqual(['Chaussures : Route, Trail, Pointes']);
        expect(me(name).weightKg).toBe(72);
      }
    });

    it('un poids saisi ici après celui de là-bas reste, quel que soit le réglage changé ensuite là-bas', async () => {
      for (const first of ['pc', 'tel'] as const) {
        files.clear();
        for (const name of ['pc', 'tel'] as const) {
          for (const key of ['tracker.settingsEdits', 'tracker.answeredSettings']) storages[name].delete(key);
          setStored(name, 'tracker.sportSettings', COMMUN, 1000);
          setStored(name, 'tracker.runnerProfile', { me: { weightKg: 70 } }, 1000);
        }
        await exchange('tel', 'pc', 'tel');
        // Le téléphone redevient un appareil en 1.1.21, sans dates : 72 kg.
        storages.tel.delete('tracker.settingsEdits');
        later();
        setStored('tel', 'tracker.runnerProfile', { me: { weightKg: 72 } }, now);
        await on('pc', setMe({ weightKg: 75 }));
        // Un autre réglage, plus tard, puis sa mise à jour.
        later();
        setStored('tel', 'tracker.sportSettings', { ...COMMUN, longPressMs: 3000 }, now);
        if (first === 'pc') oldFile('tel', { ...COMMUN, longPressMs: 3000 }, now, { weightKg: 72 });
        await exchange(first, 'tel', 'pc', 'tel');
        expect([first, me('pc').weightKg, me('tel').weightKg]).toEqual([first, 75, 75]);
      }
    });

    it('le fichier écrit ici reste à la version 2, lisible par lui', async () => {
      await on('pc', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
      const file = JSON.parse(files.get('reglages/pc.json')!);
      expect(file.version).toBe(2);
      expect(Object.values(file.edits)).toEqual([{ at: now }]);
      expect(JSON.stringify(file.values)).not.toContain('edits');
    });
  });

  it('« Réglages d’usine » : ni matériel ni séance ne reviennent, ici ; l’autre appareil garde les siens', async () => {
    await exchange('tel', 'pc', 'tel');
    await on('pc', ({ settings }) => settings.saveIntervalPreset('timer', 'Gainage', SEANCE));
    await on('pc', setMe({ weightKg: 71 }));
    await exchange('tel', 'pc');
    later();
    const pc = await open('pc');
    await pc.library.factoryReset();
    // L'appui long remis à son défaut ici est un réglage à question, d'un côté comme de l'autre : proposé, jamais pris.
    expect(await exchange('pc', 'tel', 'pc')).toEqual(['Téléphone', 'PC', 'Téléphone']);
    expect(gear('pc')).toBeNull();
    expect(presets('pc')).toBeNull();
    expect(me('pc').weightKg).toBe(71);
    expect(gear('tel')).toEqual(['Chaussures : Route, Trail']);
    expect(presets('tel')).toEqual(['Gainage']);
    // Ce qui se change ensuite là-bas arrive, sans ramener le reste.
    await on('tel', ({ settings }) => settings.addGearItem('running', 'g1', 'Pointes'));
    await exchange('pc');
    expect(gear('pc')).toEqual(['Chaussures : Pointes']);
    // « Prendre ceux du téléphone » : tout revient.
    later();
    await (await open('pc')).library.adoptSettingsFile('telephone.json', 'question');
    expect(presets('pc')).toEqual(['Gainage']);
    expect(gear('pc')!.join()).toContain('Route');
  });

  it('un appareil neuf reprend les réglages du plus récent avec leurs dates', async () => {
    await exchange('tel');
    await on('tel', removePiece('i1'));
    storages.pc.delete('tracker.sportSettings');
    storages.pc.delete('tracker.settingsSavedAt');
    files.delete('reglages/pc.json');
    await exchange('pc', 'tel', 'pc');
    expect(gear('pc')).toEqual(['Chaussures : Trail']);
    expect(gear('tel')).toEqual(['Chaussures : Trail']);
    expect(JSON.parse(files.get('reglages/pc.json')!).edits).toEqual(JSON.parse(files.get('reglages/telephone.json')!).edits);
  });

  it('pendant un enregistrement, rien n’est fondu : la relecture suivante s’en charge', async () => {
    await exchange('tel', 'pc', 'tel');
    const pc = await launch('pc');
    let recording = true;
    pc.library.startLibraryUi(() => recording);
    const mine = storages.pc;
    // Le téléphone, lui, a ajouté une pièce entre-temps (son fichier, tel que la synchronisation l'apporte).
    const file = JSON.parse(files.get('reglages/telephone.json')!);
    file.values['tracker.sportSettings'].gearGroups.running[0].items.push({ id: 'i3', name: 'Pointes' });
    file.edits = { 'piece/running/i3': { at: now } };
    files.set('reglages/telephone.json', JSON.stringify(file));
    await pc.library.refreshLibrary();
    expect(mine.get('tracker.sportSettings')).not.toContain('Pointes');
    recording = false;
    await pc.library.refreshLibrary();
    expect(gear('pc')).toEqual(['Chaussures : Route, Trail, Pointes']);
  });
});
