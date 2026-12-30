import { describe, expect, it } from 'vitest';
import { compareAddressOf } from '../core/parentPage';
import { SPORT_PROFILES } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { compareFamilyOf } from './comparePath';
import { checkNote, compareSelectionPath, leftOutText, otherSportText, showsOutside, startNote } from './compareSelection';
import { OUTING_FILTERS_DEFAULT } from './outingsView';

const outing = (file: string, base: SportType) => ({ file, activity: { base } });
const ZONE = { kind: 'zone', zone: { kind: 'rect', x0: 1, y0: 2, x1: 3, y1: 4 }, filters: OUTING_FILTERS_DEFAULT } as const;
const addressOf = (path: string | null) => compareAddressOf(path!.slice(path!.indexOf('?')));

describe('compareFamilyOf', () => {
  it('à pied et à vélo, fractionné et tests compris ; ni voile, ni surf, ni muscu', () => {
    expect((['running', 'run-intervals', 'run-test', 'cycling'] as const).map(compareFamilyOf)).toEqual(['course', 'course', 'course', 'velo']);
    expect([...(['wingfoil', 'surf', 'muscu', 'night-hr'] as const), null].map(compareFamilyOf)).toEqual([null, null, null, null, null]);
  });
});

describe('compareSelectionPath', () => {
  const from = '/carte/sorties?zone=rect%2C1%2C2%2C3%2C4';
  it('zone : la sortie de départ à choisir, onglet gardé ; rien sans sortie qui se compare', () => {
    const path = compareSelectionPath(ZONE, [outing('w', 'wingfoil'), outing('c', 'cycling')], { from, activity: 'vtt' });
    expect(addressOf(path)).toMatchObject({ family: null, file: null, activity: 'vtt', from });
    expect(compareSelectionPath(ZONE, [outing('w', 'wingfoil'), outing('s', 'surf')], { from })).toBeNull();
    expect(compareSelectionPath(ZONE, [], { from })).toBeNull();
  });

  it('semblables : droit aux autres sorties, « Changer » rendant les deux sports', () => {
    const similar = { kind: 'similar', file: 'c' } as const;
    const back = '/carte/sorties?semblables=c';
    expect(addressOf(compareSelectionPath(similar, [outing('c', 'cycling'), outing('r', 'running')], { from: back })))
      .toMatchObject({ family: 'velo', file: 'c', mixed: true, others: [], from: back });
    // Sortie de départ pas encore lue, ou disparue.
    expect(compareSelectionPath(similar, [outing('r', 'running')], { from: back })).toBeNull();
  });
});

describe('showsOutside', () => {
  const state = { inside: ['a'], outside: ['z'], checked: [], all: false, awaited: null, selection: 'settled' } as const;
  it('avec « Voir toutes », une coche, ou une sélection sans voisine', () => {
    expect(showsOutside(state)).toBe(false);
    expect(showsOutside({ ...state, all: true })).toBe(true);
    expect(showsOutside({ ...state, checked: ['z'] })).toBe(true);
    expect(showsOutside({ ...state, inside: [] })).toBe(true);
    expect(showsOutside({ ...state, all: true, outside: [] })).toBe(false);
  });
  it('attend une lecture en cours, pas celle qu’un enregistrement met en pause', () => {
    const none = { ...state, inside: [] };
    expect(showsOutside({ ...none, awaited: { from: 'reading' } })).toBe(false);
    expect(showsOutside({ ...none, selection: 'reading' })).toBe(false);
    expect(showsOutside({ ...none, awaited: { from: 'recording', missing: 1 } })).toBe(true);
    expect(showsOutside({ ...none, selection: 'paused' })).toBe(true);
  });
});

describe('phrases', () => {
  const rules = SPORT_PROFILES.running.compare!;
  it('disent ce qui est laissé de côté, au singulier et au pluriel', () => {
    expect(startNote('zone', [])).toBe('Sorties de la zone.');
    expect(startNote('zone', ['voile'])).toBe('Sorties de la zone. 1 en voile ne se compare pas.');
    expect(startNote('zone', ['voile', 'surf', 'voile'])).toBe('Sorties de la zone. 2 en voile et 1 en surf ne se comparent pas.');
    expect(checkNote('zone', 3)).toBe('Celles de la zone qui passent par les mêmes chemins. Cochez-en 3 au plus.');
    expect(leftOutText(1, 'zone', rules)).toBe("1 sortie de la zone ne se compare pas : elle ne suit pas ces chemins dans le même sens sur 500 m d'affilée.");
    expect(leftOutText(2, 'similar', rules)).toBe("2 sorties semblables ne se comparent pas : elles ne suivent pas ces chemins dans le même sens sur 500 m d'affilée.");
    expect(otherSportText(1, 'course')).toBe('1 sortie semblable à vélo ne se compare pas avec une sortie à pied.');
  });
});
