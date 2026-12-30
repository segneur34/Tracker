import { describe, expect, it } from 'vitest';
import { gridColumns } from './pathGrid';

describe('gridColumns', () => {
  it('une case tous les 10 m, interpolée entre les deux points qui l’encadrent, dernière case comprise', () => {
    const { tS } = gridColumns([0, 4, 16, 30], { tS: [0, 2, 8, 22] }, 10);
    expect([...tS]).toEqual([0, 5, 12, 22]);
    // Distance cumulée de sommes : 30 m à un milliardième près font bien quatre cases.
    expect(gridColumns([0, 30 - 1e-10], { tS: [0, 30] }, 10).tS).toHaveLength(4);
    expect(gridColumns([0, 29], { tS: [0, 29] }, 10).tS).toHaveLength(3);
  });

  it('un arrêt tombe entier dans le pas suivant : la case est à l’heure d’arrivée', () => {
    const { tS, stopS } = gridColumns([0, 10, 10, 10, 20], { tS: [0, 5, 6, 65, 70], stopS: [0, 0, 1, 60, 60] }, 10);
    expect([...tS]).toEqual([0, 5, 70]);
    expect([...stopS]).toEqual([0, 0, 60]);
    // Arrêt au départ : la première case est à zéro.
    expect([...gridColumns([0, 0, 10], { tS: [0, 40, 45] }, 10).tS]).toEqual([0, 45]);
  });

  it('valeur absente : NaN entre ses deux points seulement ; sans point, aucune case', () => {
    expect([...gridColumns([0, 15, 25, 40], { ele: [1, NaN, 3, 4] }, 10).ele].map(Number.isNaN)).toEqual([false, true, true, false, false]);
    expect(gridColumns([], { ele: [] }, 10).ele).toHaveLength(0);
    expect([...gridColumns([0], { ele: [7] }, 10).ele]).toEqual([7]);
  });
});
