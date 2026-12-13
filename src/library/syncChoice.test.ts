import { describe, expect, it } from 'vitest';
import {
  WATCH_PHONE_LATER_TEXT, syncClickPlan, syncListingKnowsPhone, syncNeedsPhoneProbe, syncReadsWatch, syncWatchNoticeText, syncWatchNoticeTrouble,
  watchPlugNeedsProbe, watchPlugSyncPlan, type SyncWatchReading, type WatchPlugMoment,
} from './syncChoice';

/** « Synchroniser » à flèche (lot 304) : que faire à chaque choix, selon la montre lue et le téléphone relié. */

const ABSENT: SyncWatchReading = { kind: 'absent' };
const UNKNOWN: SyncWatchReading = { kind: 'unknown' };
const FRESH: SyncWatchReading = { kind: 'read', fresh: true };
const NOTHING: SyncWatchReading = { kind: 'read', fresh: false };
const BUSY: SyncWatchReading = { kind: 'busy' };

describe('lire la montre ?', () => {
  it('jamais pour « Téléphone seulement », ni sans montre possible ; le bouton pas pendant une synchronisation en route', () => {
    expect(syncReadsWatch('phone', true, false)).toBe(false);
    expect(syncReadsWatch('all', false, false)).toBe(false);
    expect(syncReadsWatch('watch', false, false)).toBe(false);
    expect(syncReadsWatch('all', true, false)).toBe(true);
    expect(syncReadsWatch('all', true, true)).toBe(false);
    expect(syncReadsWatch('watch', true, true)).toBe(true);
  });

  it('le téléphone relié n\'est demandé que pour le bouton, montre vue', () => {
    expect(syncNeedsPhoneProbe('all', FRESH)).toBe(true);
    expect(syncNeedsPhoneProbe('all', NOTHING)).toBe(true);
    expect(syncNeedsPhoneProbe('all', BUSY)).toBe(true);
    for (const reading of [ABSENT, UNKNOWN, null]) expect(syncNeedsPhoneProbe('all', reading)).toBe(false);
    expect(syncNeedsPhoneProbe('watch', FRESH)).toBe(false);
    expect(syncNeedsPhoneProbe('phone', FRESH)).toBe(false);
  });
});

describe('ce que fait chaque choix', () => {
  it('« Téléphone seulement » : la fenêtre du téléphone, rien de dit', () => {
    expect(syncClickPlan('phone', null, null)).toEqual({ phone: true, notice: null });
  });

  it('« Montre seulement » : jamais la fenêtre du téléphone ; sans montre, ou illisible, ou rien de nouveau, une phrase', () => {
    expect(syncClickPlan('watch', ABSENT, null)).toEqual({ phone: false, notice: 'noWatch' });
    expect(syncClickPlan('watch', null, null)).toEqual({ phone: false, notice: 'noWatch' });
    expect(syncClickPlan('watch', UNKNOWN, null)).toEqual({ phone: false, notice: 'unreadable' });
    expect(syncClickPlan('watch', NOTHING, null)).toEqual({ phone: false, notice: 'nothingNew' });
    // Lue et traitée (son bandeau dit ce qui est fait), ou un branchement mené à son terme : rien de plus.
    expect(syncClickPlan('watch', FRESH, null)).toEqual({ phone: false, notice: null });
    expect(syncClickPlan('watch', BUSY, null)).toEqual({ phone: false, notice: null });
  });

  it('le bouton sans montre (ou illisible, ou pas lue) : le téléphone comme avant, fenêtre « Aucun téléphone relié » comprise', () => {
    for (const reading of [ABSENT, UNKNOWN, null]) expect(syncClickPlan('all', reading, null)).toEqual({ phone: true, notice: null });
  });

  it('le bouton, montre vue : le téléphone seulement s\'il est relié', () => {
    expect(syncClickPlan('all', FRESH, true)).toEqual({ phone: true, notice: null });
    expect(syncClickPlan('all', FRESH, false)).toEqual({ phone: false, notice: null });
    expect(syncClickPlan('all', NOTHING, true)).toEqual({ phone: true, notice: 'nothingNew' });
    expect(syncClickPlan('all', NOTHING, false)).toEqual({ phone: false, notice: 'nothingNew' });
    expect(syncClickPlan('all', BUSY, false)).toEqual({ phone: false, notice: null });
    expect(syncClickPlan('all', BUSY, true)).toEqual({ phone: true, notice: null });
  });
});

/** Montre branchée sans clic (lot 297) : la synchronisation enchaînée seule après un import qui a rangé quelque chose. */
describe('après l\'import d\'une montre branchée', () => {
  const CALM: WatchPlugMoment = { imported: 1, clickReading: false, phoneBusy: false, importing: false, writesSuspended: false };

  it('une ou plusieurs sessions rangées, rien d\'autre en route : le téléphone est demandé', () => {
    expect(watchPlugNeedsProbe(CALM)).toBe(true);
    expect(watchPlugNeedsProbe({ ...CALM, imported: 3 })).toBe(true);
  });

  it('rien de rangé (« Pas maintenant », « Ignorer celles-ci », rien de neuf) : rien', () => {
    expect(watchPlugNeedsProbe({ ...CALM, imported: 0 })).toBe(false);
  });

  it('le bouton lit la montre, une synchronisation en route, un import, les écritures suspendues : rien', () => {
    expect(watchPlugNeedsProbe({ ...CALM, clickReading: true })).toBe(false);
    expect(watchPlugNeedsProbe({ ...CALM, phoneBusy: true })).toBe(false);
    expect(watchPlugNeedsProbe({ ...CALM, importing: true })).toBe(false);
    expect(watchPlugNeedsProbe({ ...CALM, writesSuspended: true })).toBe(false);
  });

  it('téléphone joignable : la synchronisation ; injoignable : une phrase s\'il est connu, rien sinon', () => {
    expect(watchPlugSyncPlan(true, 'linked', null)).toBe('sync');
    expect(watchPlugSyncPlan(true, 'linked', false)).toBe('sync');
    expect(watchPlugSyncPlan(true, 'none', true)).toBe('notice');
    expect(watchPlugSyncPlan(true, 'none', false)).toBe('nothing');
    expect(watchPlugSyncPlan(true, 'none', null)).toBe('nothing');
  });

  it('outil du câble absent sans sans-fil : injoignable, la fenêtre ne s\'ouvre pas seule (le clic, lui, l\'ouvre)', () => {
    expect(watchPlugSyncPlan(true, 'toolMissing', true)).toBe('notice');
    expect(watchPlugSyncPlan(true, 'toolMissing', false)).toBe('nothing');
  });

  it('pas de demande au téléphone : rien, quoi qu\'on sache de lui', () => {
    expect(watchPlugSyncPlan(false, 'linked', true)).toBe('nothing');
    expect(watchPlugSyncPlan(false, null, null)).toBe('nothing');
    expect(watchPlugSyncPlan(true, null, true)).toBe('nothing');
  });

  it('un téléphone déjà synchronisé : la base d\'un téléphone dans synchro/, pas le témoin ni un sous-dossier', () => {
    expect(syncListingKnowsPhone([])).toBe(false);
    expect(syncListingKnowsPhone([{ name: 'en-cours.json', kind: 'file' }])).toBe(false);
    expect(syncListingKnowsPhone([{ name: 'a1b2c3d4e5f6', kind: 'directory' }])).toBe(false);
    expect(syncListingKnowsPhone([{ name: 'a1b2c3d4e5f6.json.tmp', kind: 'file' }])).toBe(false);
    expect(syncListingKnowsPhone([{ name: 'a1b2c3d4e5f6', kind: 'directory' }, { name: 'a1b2c3d4e5f6.json', kind: 'file' }])).toBe(true);
  });

  it('la phrase d\'un téléphone injoignable', () => {
    expect(WATCH_PHONE_LATER_TEXT).toBe('Le téléphone sera mis à jour à la prochaine synchronisation.');
  });
});

describe('phrases', () => {
  it('aucune montre : dit en clair, avec le mode USB « MTP » ; un ennui sauf « rien de nouveau »', () => {
    expect(syncWatchNoticeText('noWatch')).toBe('Aucune montre branchée. Si elle est branchée, mettez-la en mode USB « MTP » : dans les réglages de la montre, souvent sous Système, puis Mode USB.');
    expect(syncWatchNoticeText('unreadable')).toBe("La montre n'a pas pu être lue. Réessayez dans un instant.");
    expect(syncWatchNoticeText('nothingNew')).toBe('Rien de nouveau sur la montre.');
    expect(syncWatchNoticeTrouble('noWatch')).toBe(true);
    expect(syncWatchNoticeTrouble('unreadable')).toBe(true);
    expect(syncWatchNoticeTrouble('nothingNew')).toBe(false);
  });
});
