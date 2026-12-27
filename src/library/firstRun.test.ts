import { describe, expect, it } from 'vitest';
import type { FolderRefusal } from '../platform/folderRefusal';
import type { FolderEntry } from '../platform/memoryFolder';
import {
  RESUME_WINDOW_MS, beforeSyncText, countSessions, firstRunOpens, firstRunRefusalText, firstSyncProgressText, foundSessionsText, nextInstallStep,
  parseStoredFirstRun, phoneLostText, readyTiles, resumeStillValid,
} from './firstRun';

describe('quand la fenêtre du premier lancement s’ouvre', () => {
  const fresh = { desktop: true, status: 'unavailable', place: 'none', closed: false } as const;

  it('programme Windows sans dossier retenu, et seulement là', () => {
    expect(firstRunOpens(fresh)).toBe(true);
    expect(firstRunOpens({ ...fresh, desktop: false })).toBe(false);
    expect(firstRunOpens({ ...fresh, closed: true })).toBe(false);
  });

  it('jamais sur un PC déjà servi, dossier introuvable ou illisible compris', () => {
    for (const place of ['ready', 'missing', 'unreadable', null] as const) expect(firstRunOpens({ ...fresh, place })).toBe(false);
    for (const status of ['opening', 'ready', 'needs-permission']) expect(firstRunOpens({ ...fresh, status })).toBe(false);
  });
});

describe('l’étape qui reste', () => {
  it('le dossier, puis le téléphone, puis la synchronisation, puis rien', () => {
    expect(nextInstallStep({ folder: false, phone: 'known', synced: true })).toBe('folder');
    expect(nextInstallStep({ folder: true, phone: 'unknown', synced: false })).toBe('phone');
    expect(nextInstallStep({ folder: true, phone: 'known', synced: false })).toBe('sync');
    expect(nextInstallStep({ folder: true, phone: 'unknown', synced: true })).toBeNull();
  });

  it('programme sans liaison sans câble : l’étape du téléphone est sautée', () => {
    expect(nextInstallStep({ folder: true, phone: 'unavailable', synced: false })).toBe('sync');
  });

  it('reprise après un rechargement : deux minutes, jamais une heure à venir', () => {
    expect(resumeStillValid(null, 1000)).toBe(false);
    expect(resumeStillValid(1000, 1000)).toBe(true);
    expect(resumeStillValid(1000, 1000 + RESUME_WINDOW_MS)).toBe(true);
    expect(resumeStillValid(1000, 1001 + RESUME_WINDOW_MS)).toBe(false);
    expect(resumeStillValid(1001, 1000)).toBe(false);
  });

  it('ce qui est rangé se relit, toute autre forme vaut « rien »', () => {
    expect(parseStoredFirstRun({ pending: 5, resumeAt: 6 })).toEqual({ pending: 5, resumeAt: 6 });
    for (const odd of [null, 'x', { pending: true, resumeAt: '6' }]) expect(parseStoredFirstRun(odd)).toEqual({ pending: null, resumeAt: null });
  });
});

describe('ce que dit la fenêtre', () => {
  const file = (name: string, size = 10, kind: FolderEntry['kind'] = 'file'): FolderEntry => ({ name, size, kind, mtimeMs: 0 });

  it('sorties comptées sur la liste seule : GPX non vides, quelle que soit la casse', () => {
    expect(countSessions([
      file('a.gpx'), file('B.GPX'), file('vide.gpx', 0), file('a.json'), file('a.imu'), file('dossier.gpx', 0, 'directory'), file('c.gpx.tmp'),
    ])).toBe(2);
    expect(countSessions([])).toBe(0);
  });

  it('accord d’une ou plusieurs sorties', () => {
    expect(foundSessionsText(1)).toBe("Tracker y a trouvé 1 sortie. Elle s'affichera dès que vous l'utiliserez ; rien n'y est effacé.");
    expect(foundSessionsText(312)).toBe("Tracker y a trouvé 312 sorties. Elles s'afficheront dès que vous l'utiliserez ; rien n'y est effacé.");
  });

  it('refus de Windows : le dossier choisi, pas le « Tracker » qu’on voulait y créer', () => {
    const folder = 'C:\\Program Files\\Tracker';
    for (const reason of ['systeme', 'acces', 'protege'] as const) {
      expect(firstRunRefusalText({ reason, folder }, true)).toBe("Windows ne laisse pas Tracker écrire dans «\u00a0C:\\Program Files\u00a0». Rien n'y a été créé.");
    }
    expect(firstRunRefusalText({ reason: 'acces', folder }, false)).toBe(`Windows ne laisse pas Tracker écrire dans «\u00a0${folder}\u00a0». Rien n'y a été créé.`);
  });

  it('autres refus : leur phrase, puis que rien n’a été créé', () => {
    const refusal = (reason: FolderRefusal['reason']): FolderRefusal => ({ reason, folder: 'D:\\Tracker' });
    for (const reason of ['lectureSeule', 'plein', 'nomPris', 'introuvable', 'programme', 'copies'] as const) {
      const text = firstRunRefusalText(refusal(reason), true);
      expect(text).toContain('D:\\');
      expect(text).toMatch(/\. Rien n'y a été créé\.$/);
    }
  });

  it('avant et pendant l’échange', () => {
    expect(beforeSyncText(false)).toBe('Le PC va recevoir les sorties, les itinéraires et le profil du téléphone.');
    expect(beforeSyncText(true)).toBe('Chaque appareil va recevoir ce qui lui manque.');
    expect(firstSyncProgressText({ done: 0, total: 312 })).toBe('Sortie 1 sur 312');
    expect(firstSyncProgressText({ done: 311, total: 312 })).toBe('Sortie 312 sur 312');
    expect(firstSyncProgressText({ done: 312, total: 312 })).toBe('Itinéraires et réglages…');
    expect(firstSyncProgressText({ done: 0, total: 0 })).toBe('Itinéraires et réglages…');
  });

  it('téléphone parti : la cause qu’on connaît, et le compte s’il est connu', () => {
    expect(phoneLostText({ done: 128, total: 312 }, 'closedByPhone'))
      .toBe('Il a été verrouillé, ou Tracker a été quitté. Ce qui est déjà arrivé est gardé : 128 sorties sur 312. La suite repart toute seule.');
    expect(phoneLostText(undefined, null))
      .toBe('Il a été verrouillé, Tracker a été quitté, ou le Wi-Fi a été coupé. Ce qui est déjà arrivé est gardé. La suite repart toute seule.');
    expect(phoneLostText({ done: 1, total: 3 }, 'closedByPhone')).toContain('1 sortie sur 3');
  });

  it('« Tout est prêt » : une tuile par chose connue', () => {
    expect(readyTiles({ sessions: 312, routes: 1, profile: true })).toEqual([
      { count: '312', label: 'sorties' }, { count: '1', label: 'itinéraire' }, { count: '1', label: 'profil' },
    ]);
    expect(readyTiles({ sessions: null, routes: null, profile: false })).toEqual([{ count: '…', label: 'sorties' }]);
  });
});
