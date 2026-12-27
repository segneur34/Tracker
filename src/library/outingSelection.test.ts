import { describe, expect, it } from 'vitest';
import { mapFiltersText, selectionOf, selectionParams, selectionTitle, type OutingSelection } from './outingSelection';

const ZONE = { kind: 'circle', x0: 130.80000000000001, y0: 93.1 / 3, x1: 1e-7, y1: -12.25 } as const;
const roundTrip = (selection: OutingSelection): OutingSelection | null => selectionOf(`?${selectionParams(selection)}`);

describe("adresse d'une sélection de la carte des sorties (lot 378)", () => {
  it('la zone et les filtres reviennent au bit près', () => {
    const selection: OutingSelection = { kind: 'zone', zone: ZONE, filters: { off: ['course', 'surf'], period: 'trente' } };
    expect(roundTrip(selection)).toEqual(selection);
  });

  it('sans filtre, l’adresse ne porte que la zone', () => {
    const selection: OutingSelection = { kind: 'zone', zone: { ...ZONE, kind: 'rect' }, filters: { off: [], period: 'tout' } };
    expect([...selectionParams(selection).keys()]).toEqual(['zone']);
    expect(roundTrip(selection)).toEqual(selection);
  });

  it('les semblables, nom de fichier difficile compris ; ils l’emportent sur une zone', () => {
    const selection: OutingSelection = { kind: 'similar', file: '2026-09-23 été & co=1,2+3.gpx' };
    expect(roundTrip(selection)).toEqual(selection);
    expect(selectionOf('?zone=rect,1,2,3,4&semblables=a.gpx')).toEqual({ kind: 'similar', file: 'a.gpx' });
  });

  it('une zone abîmée ou absente : rien', () => {
    for (const zone of ['', 'rect', 'rect,1,2,3', 'rect,1,2,3,4,5', 'rect,1,,3,4', 'rect,1,x,3,4', 'rect,1,Infinity,3,4', 'ovale,1,2,3,4']) {
      expect(selectionOf(`?zone=${zone}`)).toBeNull();
    }
    expect(selectionOf('')).toBeNull();
    expect(selectionOf('?semblables=&activite=a')).toBeNull();
  });

  it('un filtre inconnu est ignoré', () => {
    expect(selectionOf('?zone=rect,1,2,3,4&sans=velo,moto&periode=siecle')).toEqual({
      kind: 'zone', zone: { kind: 'rect', x0: 1, y0: 2, x1: 3, y1: 4 }, filters: { off: ['velo'], period: 'tout' },
    });
  });
});

describe('textes de la page', () => {
  it('les filtres de la carte, rien sans filtre', () => {
    expect(mapFiltersText({ off: ['velo'], period: 'trente' })).toBe('Filtres de la carte : 30 derniers jours, sans Vélo');
    expect(mapFiltersText({ off: ['voile', 'surf'], period: 'tout' })).toBe('Filtres de la carte : sans Voile ni Surf');
    expect(mapFiltersText({ off: [], period: 'semaine' })).toBe('Filtres de la carte : cette semaine');
    expect(mapFiltersText({ off: [], period: 'tout' })).toBeNull();
  });

  it('le titre, que le retour d’une analyse reprend', () => {
    expect(selectionTitle('similar')).toBe('Sorties semblables');
    expect(selectionTitle('zone')).toBe('Sorties de la zone');
  });
});
