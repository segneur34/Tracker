import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_JOURNAL_LINE_MAX, noteJournal, onDesktopClose, type DesktopCloseReason } from './desktopBridge';

/** Le pont du programme Windows posé sur la page, avec ce que `extra` y ajoute. */
const shell = (extra: Record<string, unknown>) =>
  vi.stubGlobal('window', { trackerBureau: { version: '0.0.0', memoire: { ouvrir: async () => null }, ...extra } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fermeture du programme Windows, vue de la page (lot 232)', () => {
  it('pose la tâche à attendre ; son échec ne remonte pas à la coquille', async () => {
    let rappel: (() => Promise<void>) | null = null;
    shell({ surFermeture: (r: () => Promise<void>) => { rappel = r; } });
    const task = vi.fn(async () => Promise.reject(new Error('disque plein')));
    onDesktopClose(task);
    expect(rappel).not.toBeNull();
    await expect(rappel!()).resolves.toBeNull();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('rend l\'échange en cours, lu une fois la tâche finie, même ratée (lot 341)', async () => {
    let rappel: (() => Promise<unknown>) | null = null;
    shell({ surFermeture: (r: () => Promise<unknown>) => { rappel = r; } });
    let running: DesktopCloseReason | null = { enCours: 'synchronisation', brouillon: true };
    let fails = false;
    onDesktopClose(async () => {
      if (fails) throw new Error('disque plein');
    }, () => running);
    await expect(rappel!()).resolves.toEqual({ enCours: 'synchronisation', brouillon: true });
    fails = true;
    await expect(rappel!()).resolves.toEqual({ enCours: 'synchronisation', brouillon: true });
    // Finie pendant que les écritures se vidaient : plus rien à demander.
    const closing = rappel!();
    running = null;
    await expect(closing).resolves.toBeNull();
  });

  it('sans effet hors du programme Windows, et un pont refermé ne fait rien remonter', () => {
    const task = vi.fn(async () => undefined);
    expect(() => onDesktopClose(task)).not.toThrow();
    shell({});
    expect(() => onDesktopClose(task)).not.toThrow();
    expect(task).not.toHaveBeenCalled();
  });
});

describe('journal du programme Windows, vu de la page', () => {
  it('sans effet hors du programme Windows', () => {
    expect(() => noteJournal('synchronisation : départ')).not.toThrow();
  });

  it('envoie la ligne à la coquille, sans les blancs autour, coupée à 300 caractères, jamais vide', () => {
    const recues: unknown[] = [];
    shell({ noter: async (argument: unknown) => (recues.push(argument), { ok: true, valeur: null }) });
    noteJournal('  attente du téléphone  ');
    noteJournal('   ');
    noteJournal('é'.repeat(DESKTOP_JOURNAL_LINE_MAX + 20));
    expect(recues).toEqual([{ texte: 'attente du téléphone' }, { texte: 'é'.repeat(DESKTOP_JOURNAL_LINE_MAX) }]);
  });

  it('ne laisse passer ni un refus ni une panne du pont', async () => {
    shell({ noter: async () => Promise.reject(new Error('fenêtre fermée')) });
    expect(() => noteJournal('a')).not.toThrow();
    shell({
      noter: () => {
        throw new Error('pont refermé');
      },
    });
    expect(() => noteJournal('b')).not.toThrow();
    // La promesse rejetée du premier appel est avalée : rien ne remonte comme rejet non traité.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
