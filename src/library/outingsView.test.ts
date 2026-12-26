import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES, isActivityShown, type Activity } from '../core/activities';
import type { SportType } from '../core/types';
import { at } from '../test/geo.fixture';
import { sessionRecord } from '../test/record.fixture';
import {
  chipsThatFit, isTraced, outingPeriods, outingsOf, outingsTotals, outingsTotalsText, outingsView, tracelessActivities, type TracedOuting,
} from './outingsView';
import type { LibrarySession } from './record';

const DAY = 86_400_000;
/** Un samedi à midi, heure de l'appareil. */
const NOW = new Date(2026, 11, 26, 12).getTime();

const session = (file: string, sport: SportType | null, daysAgo: number, start: { lat: number; lon: number } | null = at(0, 0)): LibrarySession => ({
  file,
  record: sessionRecord({ sport, activityId: sport }, { startMs: NOW - daysAgo * DAY, ...(start ? { start } : {}) }),
  readOnly: false,
  warning: null,
});
const all = () => true;
const files = (list: readonly { file: string }[]): string => list.map((o) => o.file).join(',');

const SESSIONS = [
  session('voile', 'wingfoil', 3), session('course', 'running', 1), session('vieille', 'running', 400), session('muscu', 'muscu', 2, null),
  session('classer', null, 0), session('zero', 'cycling', 5, { lat: 0, lon: 0 }), session('ancienne-fiche', 'cycling', 6, null),
];

describe('sorties de la carte', () => {
  it('les sorties classées, de la plus récente à la plus ancienne ; sans départ, sans trace', () => {
    const outings = outingsOf(SESSIONS, DEFAULT_ACTIVITIES, all);
    expect(files(outings)).toBe('course,muscu,voile,zero,ancienne-fiche,vieille');
    expect(files(outings.filter((o) => isTraced(o)))).toBe('course,voile,vieille');
    expect(files(outings.filter((o) => isTraced(o, new Set(['voile']))))).toBe('course,vieille');
  });

  it('famille ou activité cachée : absente, avec ou sans trace', () => {
    const activities = DEFAULT_ACTIVITIES.map((a): Activity => (a.base === 'running' ? { ...a, hidden: true } : a));
    const shown = outingsOf(SESSIONS, activities, (a) => isActivityShown(a, activities, ['velo']));
    expect(files(shown)).toBe('muscu,voile');
  });

  it('« Les voir » : les sorties que la carte compte sans trace, en lignes d’activités récentes', () => {
    const lines = tracelessActivities(SESSIONS, DEFAULT_ACTIVITIES, all, new Set(['course']));
    expect(files(lines.map((l) => (l.kind === 'session' ? l.session : { file: '?' })))).toBe('course,muscu,zero,ancienne-fiche');
  });

  it('filtres : la période compte pour toutes les familles, une famille éteinte garde son nombre', () => {
    const traced = outingsOf(SESSIONS, DEFAULT_ACTIVITIES, all).filter((o) => isTraced(o)) as TracedOuting<LibrarySession>[];
    const everything = outingsView(traced, { off: [], period: 'tout' }, NOW);
    expect(files(everything.shown)).toBe('course,voile,vieille');
    expect(everything.counts).toEqual({ voile: 1, course: 2, velo: 0, surf: 0, fractionne: 0 });
    const year = outingsView(traced, { off: ['course'], period: 'annee' }, NOW);
    expect(files(year.shown)).toBe('voile');
    expect(year.counts.course).toBe(1);
    // La semaine, bornes de l'accueil : du lundi 21 au dimanche 27 ; demain n'y ajoute rien, un an plus tard la vide.
    expect(files(outingsView(traced, { off: [], period: 'semaine' }, NOW).shown)).toBe('course,voile');
    expect(outingsView(traced, { off: [], period: 'semaine' }, NOW + 365 * DAY).shown).toEqual([]);
  });

  it('périodes du Profil, « 30 j » en court', () => {
    const labels = (short: boolean) => outingPeriods(short).map((p) => p.label.replace(/\u00a0/g, ' '));
    expect(labels(true)).toEqual(['Semaine', '30 j', '6 mois', 'Année', 'Depuis le début']);
    expect(labels(false)[1]).toBe('30 jours');
  });

  it('compte de la tuile : toutes les sorties, sans trace comprises, et les endroits', () => {
    const totals = outingsTotals([...SESSIONS, session('loin', 'surf', 9, at(60_000, 0))], DEFAULT_ACTIVITIES, all);
    expect(totals).toEqual({ outings: 7, places: 2 });
    expect(outingsTotalsText(totals)).toBe('7 sorties, 2 endroits');
    expect(outingsTotalsText({ outings: 1, places: 0 })).toBe('1 sortie');
    expect(outingsTotalsText({ outings: 0, places: 0 })).toBe('');
  });

  it('pastilles : autant qu’il en tient avec « Tout voir » en deux rangées', () => {
    expect(chipsThatFit([100, 100, 100, 100], 60, 300, 6, 2)).toBe(4);
    expect(chipsThatFit([140, 140, 140, 140, 140], 80, 300, 6, 2)).toBe(3);
    expect(chipsThatFit([400, 400], 80, 300, 6, 2)).toBe(1);
    expect(chipsThatFit([100], 60, 0, 6, 2)).toBe(0);
    expect(chipsThatFit([], 60, 300, 6, 2)).toBe(0);
  });
});
