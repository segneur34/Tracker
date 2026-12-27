import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesktopPhoneBridge } from './desktopBridge';
import { phoneDepositPaths } from '../library/syncBase';
import { DEPOSIT_FILE, TRASH_DIR, trashDirName } from '../library/trash';
import {
  PHONE_RECORDING_MESSAGE, PHONE_TRASH_DIR, chooseSafetyCopyFolder, interruptedSafetyCopies, isPhoneRecordingError, keepReplacedFile, phoneCableAvailable,
  phoneCanWrite, phoneMemoryFolder, phoneState, trashInterruptedCopies,
} from './phoneCable';

/**
 * Le téléphone branché, vu de la page : le pont est le vrai code de la coquille (`bureau/telephone.ts`), sur un
 * dossier temporaire qui joue la mémoire du téléphone (`dossierLocal`, celui du banc).
 */

// Les types de Node ne sont pas ceux de l'application : le peu qui sert est décrit à la main, et le code de la
// coquille est chargé par un chemin en variable.
interface NodeFs {
  mkdtemp(prefix: string): Promise<string>;
  mkdir(dir: string, options?: { recursive?: boolean }): Promise<unknown>;
  rm(target: string, options: { recursive: boolean; force: boolean }): Promise<void>;
  writeFile(file: string, data: string | Uint8Array): Promise<void>;
  readdir(dir: string, options: { recursive: boolean }): Promise<string[]>;
  readFile(file: string, encoding: 'utf8'): Promise<string>;
}
const fs = (await import(/* @vite-ignore */ 'node:fs/promises' as string)) as NodeFs;
const { join } = (await import(/* @vite-ignore */ 'node:path' as string)) as { join(...parts: string[]): string };
const { tmpdir } = (await import(/* @vite-ignore */ 'node:os' as string)) as { tmpdir(): string };
const { fileURLToPath } = (await import(/* @vite-ignore */ 'node:url' as string)) as { fileURLToPath(url: URL): string };

type Reponse = { ok: true; valeur: unknown } | { ok: false; code: string; message: string };
type EtatImpose = { etat: 'pret'; nom: string } | { etat: 'absent' } | { etat: 'adbIntrouvable'; dossier: string } | { etat: 'plusieurs'; nombre: number };
type Options = { etatImpose?: EtatImpose | null; coupureApres?: number | null; enregistrement?: boolean };
interface ShellPhone {
  dossierLocal(stockage: string | null, options?: Options): unknown;
  gestionnairesTelephone(dossier: unknown, dossierTemp: string): Record<string, (argument: unknown) => Promise<Reponse>>;
  MESSAGE_ENREGISTREMENT: string;
  DEPOT_TELEPHONE: string;
}
const SHELL_PHONE = fileURLToPath(new URL('../../bureau/telephone.ts', import.meta.url));
const shell = (await import(/* @vite-ignore */ SHELL_PHONE)) as ShellPhone;

let tmp: string;
let stockage: string;
/** Lectures demandées à la coquille, par chemin. */
let reads: string[];

const write = async (path: string, text: string): Promise<void> => {
  const full = join(stockage, 'Documents', 'Tracker', ...path.split('/'));
  await fs.mkdir(join(full, '..'), { recursive: true });
  await fs.writeFile(full, text);
};

/** Le pont de la mémoire, réduit à ce que `isDesktopApp()` regarde. */
const memoire = { ouvrir: async () => ({ ok: true, valeur: { etat: 'aucun' } }) };

/** Le programme Windows avec un téléphone branché, joué par `stockage`. */
const plug = (options: Options = {}, ancienne = false): void => {
  const g = shell.gestionnairesTelephone(shell.dossierLocal(stockage, options), join(tmp, 'lecture'));
  const telephone = {
    etat: () => g['telephone:etat'](undefined),
    lister: () => g['telephone:lister'](undefined),
    lireOctets: (argument: { chemin: string }) => {
      reads.push(argument.chemin);
      return g['telephone:lireOctets'](argument);
    },
    // Une coquille d'avant l'écriture (lot 2) n'a que les trois canaux de lecture.
    ...(ancienne ? {} : {
      enregistrement: () => g['telephone:enregistrement'](undefined),
      ecrireOctets: (argument: unknown) => g['telephone:ecrireOctets'](argument),
      listerCorbeille: (argument: unknown) => g['telephone:listerCorbeille'](argument),
      mettreDeCote: (argument: unknown) => g['telephone:mettreDeCote'](argument),
    }),
  } as unknown as DesktopPhoneBridge;
  vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire, telephone } });
};

beforeEach(async () => {
  tmp = await fs.mkdtemp(join(tmpdir(), 'tracker-cable-'));
  stockage = join(tmp, 'sdcard');
  await fs.mkdir(stockage, { recursive: true });
  reads = [];
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('téléphone branché par câble', () => {
  it("absent hors du programme Windows et d'un pont sans téléphone", () => {
    expect(phoneCableAvailable()).toBe(false);
    vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire } });
    expect(phoneCableAvailable()).toBe(false);
    plug();
    expect(phoneCableAvailable()).toBe(true);
  });

  it('état du téléphone, prêt ou imposé', async () => {
    plug();
    expect(await phoneState()).toEqual({ etat: 'pret', nom: "Téléphone d'essai", ecriture: true });
    plug({ etatImpose: { etat: 'adbIntrouvable', dossier: 'C:\\profil' } });
    expect(await phoneState()).toEqual({ etat: 'adbIntrouvable', dossier: 'C:\\profil' });
    plug({ etatImpose: { etat: 'plusieurs', nombre: 2 } });
    expect(await phoneState()).toEqual({ etat: 'plusieurs', nombre: 2 });
  });

  it('listage : racine et sous-dossiers listés, rien sans dossier Documents/Tracker', async () => {
    plug();
    const phone = phoneMemoryFolder('Téléphone');
    expect(await phone.list('')).toEqual([]);
    await write('sessions/a.gpx', '<gpx/>');
    await write('itineraires/b.gpx', '<gpx/>');
    await write('autre/c.gpx', '<gpx/>');
    await write('tracker.json', '{}');
    expect((await phone.list('')).map((e) => [e.name, e.kind, e.size]).sort()).toEqual([['itineraires', 'directory', 0], ['sessions', 'directory', 0], ['tracker.json', 'file', 2]]);
    expect((await phone.list('sessions')).map((e) => [e.name, e.size])).toEqual([['a.gpx', 6]]);
    expect((await phone.list('itineraires')).map((e) => [e.name, e.size])).toEqual([['b.gpx', 6]]);
  });

  it('le téléphone joué reste intact après lectures', async () => {
    await write('sessions/a.gpx', '<gpx/>');
    await write('sessions/a.json', '{}');
    plug();
    const before = (await fs.readdir(stockage, { recursive: true })).sort();
    const phone = phoneMemoryFolder('Téléphone');
    await phone.list('');
    expect(await phone.readText('sessions/a.gpx')).toBe('<gpx/>');
    expect(await phone.readText('sessions/a.json')).toBe('{}');
    expect(reads).toEqual(['sessions/a.gpx', 'sessions/a.json']);
    expect((await fs.readdir(stockage, { recursive: true })).sort()).toEqual(before);
  });
});

describe('le téléphone comme dossier mémoire (sorte phone)', () => {
  const NOW = new Date(2026, 10, 26, 12).getTime();
  const dir = trashDirName(NOW, '1795000000000', []);
  const onPhone = (relatif: string): Promise<string> => fs.readFile(join(stockage, 'Documents', ...relatif.split('/')), 'utf8');
  const allFiles = async (): Promise<string[]> => (await fs.readdir(join(stockage, 'Documents'), { recursive: true })).map((p) => p.replace(/\\/g, '/')).sort();

  it("écrire n'existe que dans le programme Windows, et que l'état du téléphone prêt dit", async () => {
    const ready = { etat: 'pret', nom: 'Téléphone', ecriture: true } as const;
    expect(phoneCanWrite(ready)).toBe(false);
    expect(() => phoneMemoryFolder('Téléphone')).toThrow('ne sait pas lire');
    plug();
    // L'état que rend la coquille porte l'écriture du câble.
    const state = await phoneState();
    expect(state).toMatchObject({ etat: 'pret', ecriture: true });
    expect(phoneCanWrite(state)).toBe(true);
    expect(phoneCanWrite({ etat: 'pret', nom: 'Téléphone' })).toBe(false);
    expect(phoneCanWrite({ etat: 'absent' })).toBe(false);
  });

  it('liste, lit et date d’après le listage, écrit par la coquille et tient le listage à jour', async () => {
    await write('sessions/a.gpx', '<gpx/>');
    await write('itineraires/t.json', '{}');
    await write('tracker.json', '{}');
    plug();
    const phone = phoneMemoryFolder('Téléphone');
    expect(phone.kind).toBe('phone');
    expect((await phone.list('')).map((e) => [e.name, e.kind]).sort()).toEqual([['itineraires', 'directory'], ['sessions', 'directory'], ['tracker.json', 'file']]);
    expect((await phone.list('sessions')).map((e) => e.name)).toEqual(['a.gpx']);
    expect(await phone.readText('sessions/a.gpx')).toBe('<gpx/>');
    expect(await phone.readText('sessions/absent.gpx')).toBeNull();
    await phone.writeText('sessions/b.json', '{"b":1}');
    expect(await onPhone('Tracker/sessions/b.json')).toBe('{"b":1}');
    expect((await phone.stat('sessions/b.json'))?.size).toBe(7);
    expect(await phone.readText('sessions/b.json')).toBe('{"b":1}');
    await phone.writeText('tracker.json', '{"id":"abcdefgh12"}');
    expect(await onPhone('Tracker/tracker.json')).toBe('{"id":"abcdefgh12"}');
    expect(await phone.recording()).toBe(false);
    // Rien de provisoire laissé sur le téléphone.
    expect((await allFiles()).filter((p) => /\.tracker-(new|tmp)$/.test(p))).toEqual([]);
  });

  it('n’efface jamais : remove lève et ne touche à rien', async () => {
    await write('sessions/a.gpx', '<gpx/>');
    plug();
    const phone = phoneMemoryFolder('Téléphone');
    await phone.list('');
    const before = await allFiles();
    await expect(phone.remove('sessions/a.gpx')).rejects.toThrow("Rien ne s'efface du téléphone");
    expect(await allFiles()).toEqual(before);
  });

  it('dépose dans la corbeille de la mémoire du téléphone, depose.json d’abord, sous les noms d’origine, sans écraser', async () => {
    expect(PHONE_TRASH_DIR).toBe(TRASH_DIR);
    expect(shell.DEPOT_TELEPHONE).toBe(TRASH_DIR);
    await write('sessions/a.gpx', '<gpx>a</gpx>');
    await write('sessions/a.json', '{"a":1}');
    plug();
    const phone = phoneMemoryFolder('Téléphone');
    await phone.list('');
    expect(await phone.asideTaken()).toEqual([]);
    const paths = ['sessions/a.gpx', 'sessions/a.json'];
    const targets = phoneDepositPaths(dir, paths);
    // Sans sa fiche, le dépôt n'est pas ouvert : la coquille refuse, rien ne bouge.
    await expect(phone.moveAside('sessions/a.gpx', targets.get('sessions/a.gpx') as string)).rejects.toMatchObject({ code: 'PERMISSION' });
    await phone.writeText(`${TRASH_DIR}/${dir}/${DEPOSIT_FILE}`, '{"depot":1}');
    expect(await phone.asideTaken()).toEqual([dir]);
    for (const path of paths) await phone.moveAside(path, targets.get(path) as string);
    expect(await onPhone(`Tracker/corbeille/${dir}/a.gpx`)).toBe('<gpx>a</gpx>');
    expect(await onPhone(`Tracker/corbeille/${dir}/depose.json`)).toBe('{"depot":1}');
    expect(await phone.stat('sessions/a.gpx')).toBeNull();
    expect((await phone.list('sessions')).map((e) => e.name)).toEqual([]);
    // Une seconde fiche de dépôt au même endroit : refusée, la première reste.
    await expect(phone.writeText(`${TRASH_DIR}/${dir}/${DEPOSIT_FILE}`, '{}')).rejects.toThrow('déjà pris');
    // L'index de la corbeille n'est jamais écrit par l'ordinateur.
    await expect(phone.writeText(`${TRASH_DIR}/corbeille.json`, '{}')).rejects.toMatchObject({ code: 'PERMISSION' });
    // Un fichier que le dernier listage ne porte pas : rien.
    await phone.moveAside('sessions/inconnu.gpx', `${TRASH_DIR}/${dir}/inconnu.gpx`);
    // Un chemin hors liste : refus de la coquille, sa phrase gardée.
    await write('reglages/pc.json', '{}');
    await phone.list('');
    await expect(phone.moveAside('reglages/pc.json', `${TRASH_DIR}/${dir}/pc.json`)).rejects.toMatchObject({ code: 'PERMISSION', message: expect.stringContaining('Chemin refusé') });
    expect((await allFiles()).filter((p) => p.startsWith('Tracker-corbeille'))).toEqual([]);
  });

  it('n’écrit ni ne met de côté pendant un enregistrement, et le dit', async () => {
    await write('sessions/a.gpx', '<gpx/>');
    plug({ enregistrement: true });
    expect(PHONE_RECORDING_MESSAGE).toBe(shell.MESSAGE_ENREGISTREMENT);
    const phone = phoneMemoryFolder('Téléphone');
    expect(await phone.recording()).toBe(true);
    const before = await allFiles();
    const refused = await phone.writeText('sessions/b.json', '{}').catch((err: unknown) => err);
    expect(isPhoneRecordingError(refused)).toBe(true);
    expect((refused as Error).message).toBe(PHONE_RECORDING_MESSAGE);
    const aside = await phone.moveAside('sessions/a.gpx', `${TRASH_DIR}/${dir}/a.gpx`).catch((err: unknown) => err);
    expect(isPhoneRecordingError(aside)).toBe(true);
    expect(await allFiles()).toEqual(before);
    expect(isPhoneRecordingError(new Error(PHONE_RECORDING_MESSAGE))).toBe(false);
  });
});

describe('dossier des copies refusé (lot 366)', () => {
  it('la raison en clair, le dossier conseillé, puis ce dossier retenu sans fenêtre', async () => {
    const asked: unknown[] = [];
    const answers = [
      { issue: 'refuse', dossier: 'C:\\D\\Tracker-copies', chemin: 'C:\\Program Files', raison: 'systeme', conseil: 'C:\\Users\\a\\Tracker-copies', garde: null },
      { issue: 'choisi', dossier: 'C:\\Users\\a\\Tracker-copies' },
    ];
    const telephone = {
      choisirDossierCopies: async (argument: unknown) => {
        asked.push(argument);
        return { ok: true, valeur: answers.shift() };
      },
    };
    vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire, telephone } });
    expect(await chooseSafetyCopyFolder('Copies')).toEqual({
      outcome: 'refused',
      folder: 'C:\\D\\Tracker-copies',
      reason: 'Tracker ne peut rien enregistrer dans C:\\Program Files : Windows réserve ce dossier aux programmes. Dossier conseillé : C:\\Users\\a\\Tracker-copies.',
      advised: 'C:\\Users\\a\\Tracker-copies',
    });
    expect(await chooseSafetyCopyFolder('Copies', true)).toEqual({ outcome: 'chosen', folder: 'C:\\Users\\a\\Tracker-copies' });
    expect(asked).toEqual([{ titre: 'Copies' }, { conseil: true }]);
  });
});

describe('anciennes versions gardées et copies interrompues (lot 368)', () => {
  it('l’ancienne version part avec son côté et son chemin, et rend son dossier ; la page ne donne aucun chemin pour les copies interrompues', async () => {
    const asked: unknown[][] = [];
    const telephone = {
      garderRemplace: async (...argument: unknown[]) => {
        asked.push(['garder', ...argument]);
        return { ok: true, valeur: 'C:\\D\\Tracker-copies\\2026-12-27 10-00-00' };
      },
      copiesInterrompues: async (...argument: unknown[]) => {
        asked.push(['compter', ...argument]);
        return { ok: true, valeur: { nombre: 3, octets: 1200 } };
      },
      jeterCopiesInterrompues: async (...argument: unknown[]) => {
        asked.push(['jeter', ...argument]);
        return { ok: true, valeur: 3 };
      },
    };
    // Hors du programme Windows : aucune copie interrompue, et rien ne se lève.
    expect(await interruptedSafetyCopies()).toEqual({ count: 0, bytes: 0 });
    vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire, telephone } });
    const old = new TextEncoder().encode('{"a":1}');
    expect(await keepReplacedFile('phone', 'sessions/a.json', old)).toBe('C:\\D\\Tracker-copies\\2026-12-27 10-00-00');
    await keepReplacedFile('computer', 'reglages/PC.json', old);
    expect(await interruptedSafetyCopies()).toEqual({ count: 3, bytes: 1200 });
    expect(await trashInterruptedCopies()).toBe(3);
    expect(asked).toEqual([
      ['garder', { cote: 'telephone', chemin: 'sessions/a.json', octets: old }],
      ['garder', { cote: 'ordinateur', chemin: 'reglages/PC.json', octets: old }],
      ['compter'], ['jeter'],
    ]);
  });
});

describe('erreurs du téléphone dites telles quelles', () => {
  it('un listage refusé garde la phrase de la coquille, jamais « Autorisation refusée »', async () => {
    const refus = { ok: false, code: 'UNKNOWN', message: 'Listage du téléphone incomplet : find: Permission denied' };
    const telephone = {
      etat: async () => ({ ok: true, valeur: { etat: 'pret', nom: 'X' } }), lister: async () => refus, lireOctets: async () => refus,
      enregistrement: async () => refus, ecrireOctets: async () => refus, listerCorbeille: async () => refus, mettreDeCote: async () => refus,
    };
    vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire, telephone } });
    await expect(phoneMemoryFolder('X').list('')).rejects.toThrow('Listage du téléphone incomplet : find: Permission denied');
  });
});
