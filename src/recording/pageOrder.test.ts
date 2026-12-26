import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_ORDER, PAGE_BLOCKS, dropRank, movePageBlock, readPageOrder, type PageBlock } from './pageOrder';

describe('readPageOrder', () => {
  it('rend un ordre rangé tel quel', () => {
    const blocs = [...PAGE_BLOCKS].reverse();
    expect(readPageOrder({ blocs })).toEqual({ blocs });
  });

  it('pose un bloc manquant après celui qui le précède au départ', () => {
    // Rangé avant que « coeur » n'existe, compteur monté en tête : le cœur suit les grands chiffres, où qu'ils soient.
    const { blocs } = readPageOrder({ blocs: ['compteur', 'chiffres', ...PAGE_BLOCKS.filter((b) => !['compteur', 'chiffres', 'coeur'].includes(b))] });
    expect(blocs.slice(0, 4)).toEqual(['compteur', 'chiffres', 'coeur', 'commandes']);
    expect([...blocs].sort()).toEqual([...PAGE_BLOCKS].sort());
    // Le premier bloc de départ manquant : en tête.
    expect(readPageOrder({ blocs: ['gps', 'note'] }).blocs[0]).toBe('commandes');
    expect(readPageOrder({ blocs: ['gps', 'note'] }).blocs).toHaveLength(PAGE_BLOCKS.length);
  });

  it('ignore les inconnus et les doubles', () => {
    expect(readPageOrder({ blocs: ['meteo', ...PAGE_BLOCKS, 'commandes', 3, null] })).toEqual(DEFAULT_PAGE_ORDER);
  });

  it('rend l’ordre de départ pour une valeur abîmée', () => {
    for (const raw of [undefined, null, 'compteur', 4, [], {}, { blocs: 'compteur' }, { blocs: {} }, { blocs: [] }, { blocs: ['meteo'] }]) {
      expect(readPageOrder(raw)).toEqual(DEFAULT_PAGE_ORDER);
    }
  });
});

describe('movePageBlock', () => {
  /** Un fractionné sans trace suivie, carte ouverte : ni balise, ni dénivelé, ni grands chiffres. */
  const visible: PageBlock[] = ['commandes', 'note', 'etat', 'trace', 'compteur', 'carte', 'coeur', 'encours', 'gps'];
  const seen = (blocs: readonly PageBlock[]) => blocs.filter((b) => visible.includes(b));

  it('monte le compteur puis le cœur en tête, les blocs absents gardant leur place', () => {
    const first = movePageBlock(DEFAULT_PAGE_ORDER, visible, 'compteur', 0);
    const second = movePageBlock(first, seen(first.blocs), 'coeur', 1);
    expect(second.blocs).toEqual([
      'compteur', 'coeur', 'commandes', 'note', 'etat', 'trace', 'balise', 'carte', 'denivele', 'chiffres', 'encours', 'gps',
    ]);
  });

  it('descend un bloc sous la carte sans le glisser entre elle et son dénivelé absent', () => {
    const moved = movePageBlock(DEFAULT_PAGE_ORDER, visible, 'commandes', 5);
    expect(seen(moved.blocs)).toEqual(['note', 'etat', 'trace', 'compteur', 'carte', 'commandes', 'coeur', 'encours', 'gps']);
    expect(moved.blocs.slice(6, 10)).toEqual(['denivele', 'chiffres', 'commandes', 'coeur']);
  });

  it('descend tout en bas', () => {
    expect(movePageBlock(DEFAULT_PAGE_ORDER, visible, 'note', 8).blocs.at(-1)).toBe('note');
    expect(movePageBlock(DEFAULT_PAGE_ORDER, visible, 'note', 40).blocs.at(-1)).toBe('note');
  });

  it('ne change rien pour un bloc resté à son rang ou absent de l’écran', () => {
    expect(movePageBlock(DEFAULT_PAGE_ORDER, visible, 'carte', 5)).toBe(DEFAULT_PAGE_ORDER);
    expect(movePageBlock(DEFAULT_PAGE_ORDER, visible, 'balise', 0)).toBe(DEFAULT_PAGE_ORDER);
  });

  it('garde chaque bloc une fois, où qu’on le pose', () => {
    for (const block of visible) {
      for (let to = 0; to < visible.length; to++) {
        const { blocs } = movePageBlock(DEFAULT_PAGE_ORDER, visible, block, to);
        expect([...blocs].sort()).toEqual([...PAGE_BLOCKS].sort());
        expect(seen(blocs).indexOf(block)).toBe(to);
      }
    }
  });
});

describe('dropRank', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ top: i * 70, height: 60 }));

  it('change de rang quand le bord avancé passe le milieu de la voisine', () => {
    expect(dropRank(rows, 2, 0)).toBe(2);
    expect(dropRank(rows, 2, 39)).toBe(2);
    expect(dropRank(rows, 2, 41)).toBe(3);
    expect(dropRank(rows, 2, -39)).toBe(2);
    expect(dropRank(rows, 2, -41)).toBe(1);
  });

  it('s’arrête aux bouts', () => {
    expect(dropRank(rows, 2, 5000)).toBe(4);
    expect(dropRank(rows, 2, -5000)).toBe(0);
    expect(dropRank(rows, 0, -10)).toBe(0);
  });

  it('suit des lignes de hauteurs différentes', () => {
    const uneven = [{ top: 0, height: 200 }, { top: 210, height: 40 }, { top: 260, height: 100 }];
    expect(dropRank(uneven, 0, 35)).toBe(1);
    expect(dropRank(uneven, 0, 115)).toBe(2);
    expect(dropRank(uneven, 2, -100)).toBe(1);
  });
});
