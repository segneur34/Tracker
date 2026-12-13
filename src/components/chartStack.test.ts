import { describe, expect, it } from 'vitest';
import { chartBox, foldTitle, overlayAxes, overlaySeriesOrder, shownCharts, stackReadout } from './chartStack';
import type { TrackSeries, TrackYAxis } from './TrackChart';

const speed: TrackYAxis = { id: 'speed', color: '#00f', domain: [0, 'auto'], width: 46 };
const altitude: TrackYAxis = { id: 'altitude', color: '#888', domain: ['auto', 'auto'], width: 44, orientation: 'left' };
const hr: TrackYAxis = { id: 'hr', color: '#f00', domain: ['dataMin - 5', 'dataMax + 5'], width: 46 };

describe('shownCharts', () => {
  const charts = [{ key: 'a' }, { key: 'b' }, { key: 'c' }] as const;

  it('garde les graphes dépliés, dans leur ordre', () => {
    expect(shownCharts(charts, { a: true, b: false, c: true }).map((c) => c.key)).toEqual(['a', 'c']);
  });

  it("montre un graphe seul même replié : il n'a pas de repli", () => {
    expect(shownCharts([{ key: 'a' }], { a: false }).map((c) => c.key)).toEqual(['a']);
  });
});

describe('overlayAxes', () => {
  it('garde le premier axe à sa place et passe le suivant à droite', () => {
    const axes = overlayAxes([{ axis: speed }, { axis: altitude }]);
    expect(axes[0]).toBe(speed);
    expect(axes[1]).toEqual({ ...altitude, orientation: 'right' });
  });

  it("laisse l'altitude à gauche sans vitesse", () => {
    expect(overlayAxes([{ axis: altitude }, { axis: hr, quiet: true }])[0]).toBe(altitude);
  });

  it("cache un axe discret dès qu'il y a plus d'une courbe, le montre seul", () => {
    expect(overlayAxes([{ axis: speed }, { axis: hr, quiet: true }])[1].hide).toBe(true);
    expect(overlayAxes([{ axis: hr, quiet: true }])[0]).toEqual({ ...hr, hide: false });
  });

  it("ne compte pas un axe discret parmi les côtés", () => {
    const axes = overlayAxes([{ axis: hr, quiet: true }, { axis: altitude }]);
    expect(axes[1]).toBe(altitude);
  });
});

describe('overlaySeriesOrder', () => {
  type Row = { a: number; b: number; c: number };
  const line = (key: keyof Row): TrackSeries<Row> => ({ kind: 'line', key, name: key, color: '#000', width: 1, activeDotR: 4 });
  const area: TrackSeries<Row> = { kind: 'area', key: 'b', name: 'b', color: '#000', width: 1, activeDotR: 4 };

  it("passe l'aire dessous, les courbes gardent leur ordre", () => {
    expect(overlaySeriesOrder([line('a'), area, line('c')]).map((s) => s.key)).toEqual(['b', 'a', 'c']);
  });
});

describe('foldTitle', () => {
  it('nomme le graphe en minuscules, ou par sa fin donnée', () => {
    expect(foldTitle(true, 'Vitesse')).toBe('Replier le graphe de vitesse');
    expect(foldTitle(false, 'FC', 'de FC')).toBe('Montrer le graphe de FC');
  });
});

describe('stackReadout', () => {
  const axis = [0, 0.5, 1, 1.5, 2];
  const read = stackReadout(axis, { min: 0.4, max: 1.6 }, (i) => `${axis[i]} km`, (i) => [{ text: `v${i}` }]);

  it('lit un point de la plage zoomée, bornes comprises', () => {
    expect(read(1)).toEqual({ values: [{ text: 'v1' }], at: '0.5 km' });
    expect(read(3)).toEqual({ values: [{ text: 'v3' }], at: '1.5 km' });
  });

  it('ne lit rien hors de la plage ni hors de la trace', () => {
    expect(read(0)).toBeNull();
    expect(read(4)).toBeNull();
    expect(read(9)).toBeNull();
  });

  it('lit tout point sans zoom', () => {
    expect(stackReadout(axis, null, () => '', () => [])(4)).toEqual({ values: [], at: '' });
  });
});

describe('chartBox', () => {
  it('donne une hauteur de base et sa part de la hauteur tirée', () => {
    expect(chartBox(170)).toEqual({ width: '100%', flex: '1 0 170px', height: '170px', marginTop: '4px' });
  });
});
