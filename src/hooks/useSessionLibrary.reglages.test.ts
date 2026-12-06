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
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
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
