import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BridgeAnswer, DesktopAppBridge, DesktopAppInstall } from './desktopBridge';
import { NO_PHONE_APP, describePhoneAppInstall, installPhoneApp, phoneAppAvailable, phoneAppInfo, savePhoneApp } from './phoneApp';

/** L'application du téléphone vue de la page, sur un faux pont qui répond comme la coquille (lot 249). */

const ok = <T,>(valeur: T): Promise<BridgeAnswer<T>> => Promise.resolve({ ok: true, valeur });
const ko = (code: 'NOT_FOUND' | 'UNKNOWN', message: string): Promise<BridgeAnswer<never>> =>
  Promise.resolve({ ok: false, code, message });

/** Le programme Windows ; `application` absent : une coquille plus ancienne. */
const shell = (application?: Partial<DesktopAppBridge>): void => {
  vi.stubGlobal('window', {
    trackerBureau: {
      version: '1.0.92',
      memoire: { ouvrir: () => ok({ etat: 'aucun' }) },
      ...(application ? { application } : {}),
    },
  });
};

/** Un canal complet : état donné, enregistrement et installation imposés. */
const fullApp = (o: { disponible?: boolean; enregistrer?: DesktopAppBridge['enregistrer']; installer?: DesktopAppBridge['installer'] } = {}): DesktopAppBridge => ({
  etat: () => ok({ version: '1.0.92', disponible: o.disponible ?? true }),
  enregistrer: o.enregistrer ?? (() => ok('C:\\Users\\moi\\Downloads\\Tracker-1.0.92.apk')),
  installer: o.installer ?? (() => ok<DesktopAppInstall>({ etat: 'installee', nom: 'Redmi Note' })),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('phoneAppAvailable', () => {
  it('est faux hors du programme Windows et dans une coquille sans le canal ou incomplète', () => {
    expect(phoneAppAvailable()).toBe(false);
    shell();
    expect(phoneAppAvailable()).toBe(false);
    shell({ etat: fullApp().etat });
    expect(phoneAppAvailable()).toBe(false);
  });

  it('est vrai quand la coquille offre les trois fonctions', () => {
    shell(fullApp());
    expect(phoneAppAvailable()).toBe(true);
  });
});

describe('phoneAppInfo', () => {
  it('rend la version et la présence de l’APK', async () => {
    shell(fullApp({ disponible: false }));
    expect(await phoneAppInfo()).toEqual({ version: '1.0.92', available: false });
    shell(fullApp());
    expect(await phoneAppInfo()).toEqual({ version: '1.0.92', available: true });
  });

  it('lève hors du programme Windows', async () => {
    await expect(phoneAppInfo()).rejects.toThrow(NO_PHONE_APP);
  });
});

describe('savePhoneApp', () => {
  it('passe le titre et rend le chemin écrit, ou null si l’utilisateur renonce', async () => {
    const titles: unknown[] = [];
    let answer: string | null = 'D:\\Tracker-1.0.92.apk';
    shell(fullApp({ enregistrer: (argument) => { titles.push(argument); return ok(answer); } }));
    expect(await savePhoneApp('Enregistrer')).toBe('D:\\Tracker-1.0.92.apk');
    expect(titles).toEqual([{ titre: 'Enregistrer' }]);
    answer = null;
    expect(await savePhoneApp('Enregistrer')).toBeNull();
  });

  it('dit que le programme n’a pas l’application quand l’APK manque', async () => {
    shell(fullApp({ enregistrer: () => ko('NOT_FOUND', 'absente') }));
    await expect(savePhoneApp('x')).rejects.toMatchObject({ message: NO_PHONE_APP, code: 'NOT_FOUND' });
  });
});

describe('installPhoneApp', () => {
  it('rend l’issue de la coquille telle quelle', async () => {
    shell(fullApp({ installer: () => ok<DesktopAppInstall>({ etat: 'refusee', raison: 'signature', detail: 'INSTALL_FAILED_UPDATE_INCOMPATIBLE' }) }));
    expect(await installPhoneApp()).toEqual({ etat: 'refusee', raison: 'signature', detail: 'INSTALL_FAILED_UPDATE_INCOMPATIBLE' });
  });

  it('lève sans APK, et sur un délai dépassé avec la phrase de la coquille', async () => {
    shell(fullApp({ installer: () => ko('NOT_FOUND', 'absente') }));
    await expect(installPhoneApp()).rejects.toThrow(NO_PHONE_APP);
    shell(fullApp({ installer: () => ko('UNKNOWN', "L'installation ne s'est pas terminée à temps (délai dépassé).") }));
    await expect(installPhoneApp()).rejects.toMatchObject({ code: 'UNKNOWN' });
  });
});

describe('describePhoneAppInstall', () => {
  it('dit chaque issue en une phrase', () => {
    expect(describePhoneAppInstall({ etat: 'installee', nom: 'Redmi Note' })).toEqual({ ok: true, text: 'Application installée sur Redmi Note.' });
    expect(describePhoneAppInstall({ etat: 'absent' })).toEqual({ ok: false, text: 'Aucun téléphone branché par câble.' });
    expect(describePhoneAppInstall({ etat: 'enregistrement' })).toEqual({ ok: false, text: "Un enregistrement est en cours sur le téléphone : installez après l'avoir fini." });
    expect(describePhoneAppInstall({ etat: 'autorisation' }).text).toBe("Acceptez cet ordinateur sur l'écran du téléphone, puis réessayez.");
    expect(describePhoneAppInstall({ etat: 'horsLigne' }).text).toBe('Le téléphone ne répond pas : débranchez-le et rebranchez-le.');
    expect(describePhoneAppInstall({ etat: 'adbIntrouvable', dossier: 'C:\\outils' }).text)
      .toBe("L'outil du débogage USB n'est pas sur cet ordinateur : enregistrez l'APK et copiez-la sur le téléphone.");
    expect(describePhoneAppInstall({ etat: 'occupe' }).text).toBe('Un autre programme tient la liaison avec le téléphone : fermez-le et réessayez.');
    expect(describePhoneAppInstall({ etat: 'plusieurs', nombre: 2 })).toEqual({ ok: false, text: "Plusieurs appareils sont branchés : n'en laissez qu'un, puis réessayez." });
  });

  it('nomme la raison d’un refus, et montre le message d’Android pour une autre raison', () => {
    const refus = (raison: 'versionPlusRecente' | 'signature' | 'usbCoupee' | 'memoirePleine' | 'autre', detail = '') =>
      describePhoneAppInstall({ etat: 'refusee', raison, detail });
    expect(refus('versionPlusRecente').text).toBe("Le téléphone a refusé l'installation : une version plus récente y est déjà.");
    expect(refus('signature').text).toBe("Le téléphone a refusé l'installation : l'application installée n'a pas la même signature.");
    expect(refus('usbCoupee').text).toBe("Le téléphone a refusé l'installation : l'installation par USB est coupée dans les options pour les développeurs.");
    expect(refus('memoirePleine').text).toBe("Le téléphone a refusé l'installation : mémoire pleine.");
    expect(refus('autre', 'Failure [INSTALL_FAILED_ABORTED: User rejected permissions].')).toEqual({
      ok: false, text: "Le téléphone a refusé l'installation : Failure [INSTALL_FAILED_ABORTED: User rejected permissions].",
    });
    expect(refus('autre', '  ').text).toBe("Le téléphone a refusé l'installation : raison inconnue.");
  });
});
