import { describe, expect, it } from 'vitest';
import {
  syncClickPlan, syncNeedsPhoneProbe, syncReadsWatch, syncWatchNoticeText, syncWatchNoticeTrouble, type SyncWatchReading,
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
