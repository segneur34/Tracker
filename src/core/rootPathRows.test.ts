import { describe, expect, it } from 'vitest';
import {
  buildRootModel, inCard, referenceRowHeights, ROOT_STYLE, rootRoute, rootVisibility, standingPlotHeight, type Box, type RootLayout,
} from './rootPath';

/** Racine autour de cadres côte à côte (lot 356, Profil sur ordinateur). */
const FLAT = { ...ROOT_STYLE, wobble: 0 };
const GAP = 20;
const box = (x: number, y: number, r: number, b: number): Box => ({ x, y, r, b });

/** Page de `width` px, chaque rangée découpée en colonnes égales : `[hauteur, nombre de cadres]`, le premier à 169 px du haut. */
const page = (width: number, rows: readonly (readonly [number, number])[]): RootLayout => {
  let y = 169;
  const cards = rows.flatMap(([h, n]) => {
    const w = (width - GAP * (n + 1)) / n;
    const row = Array.from({ length: n }, (_, i) => box(GAP + i * (w + GAP), y, GAP + i * (w + GAP) + w, y + h));
    y += h + GAP;
    return row;
  });
  return { slot: { x: width - 107, y: 34, r: width - 17, b: 154 }, cards };
};
const TWO = page(1440, [[46, 2], [266, 2], [248, 2]]);
const THREE = page(2560, [[46, 2], [448, 3], [448, 1]]);
const twoHeights = referenceRowHeights(2, true, 120);
const threeHeights = referenceRowHeights(3, true, 320);

describe('standingPlotHeight', () => {
  it('les rangées de cadres remplissent la hauteur de la carte debout sans la dépasser', () => {
    for (const [viewportH, columns] of [[900, 2], [1080, 2], [1440, 3]] as const) {
      const mapH = viewportH - 56 - Math.min(220, 0.165 * viewportH) - 44;
      const rows = referenceRowHeights(columns, true, standingPlotHeight(viewportH, columns));
      const pageH = rows.reduce((sum, h) => sum + h, 0) + 20 * (rows.length - 1);
      expect(pageH).toBeLessThanOrEqual(mapH);
      expect(pageH).toBeGreaterThan(mapH - 20);
    }
    expect(standingPlotHeight(900, 2)).toBe(170);
  });

  it('bornée sur un écran bas comme sur un très grand', () => {
    expect(standingPlotHeight(600, 2)).toBe(80);
    expect(standingPlotHeight(4000, 3)).toBe(440);
  });
});

describe('referenceRowHeights', () => {
  it('les cadres se rangent à la suite, la rangée prend la hauteur du plus haut', () => {
    expect(referenceRowHeights(2, true, 120)).toEqual([46, 266, 248]);
    // Sans charge : le graphe d'activités seul sur la dernière rangée.
    expect(referenceRowHeights(2, false, 120)).toEqual([46, 266, 248]);
    expect(referenceRowHeights(3, true, 320)).toEqual([46, 448, 448]);
    expect(referenceRowHeights(3, false, 320)).toEqual([46, 448]);
  });
});

describe('racine autour de cadres côte à côte', () => {
  it('contourne chaque rangée comme un seul cadre, une branche dans chaque allée sauf celle de la première rangée', () => {
    // Deux branches de côté, plus une allée dans chacune des deux rangées de cartes ; puis deux allées dans la rangée de trois.
    expect(rootRoute(TWO)!.branches).toHaveLength(2 + 2);
    expect(rootRoute(THREE)!.branches).toHaveLength(2 + 2);
    const alleys = rootRoute(TWO)!.branches.map((b) => b.vertices.at(-1)!.x).filter((x) => x === 720);
    expect(alleys).toHaveLength(2);
  });

  it.each([['deux colonnes', TWO, twoHeights], ['trois colonnes', THREE, threeHeights]] as const)(
    '%s : au tour complet, chaque côté de chaque carte est longé, sans qu\'aucune soit traversée', (_, layout, heights) => {
      const model = buildRootModel(layout, FLAT, heights)!;
      const vis = rootVisibility(model, 26, 26, 1.4);
      const shown = model.pieces.slice(0, model.mains).flatMap((p, i) => p.pts.filter((q) => q.s <= (vis[i] ?? -1)));
      const near = (x: number, y: number) => shown.some((p) => Math.hypot(p.x - x, p.y - y) < 14);
      for (const c of layout.cards.slice(2)) {
        const mx = (c.x + c.r) / 2;
        const my = (c.y + c.b) / 2;
        for (const [x, y, side] of [[mx, c.y, 'dessus'], [mx, c.b, 'dessous'], [c.x, my, 'gauche'], [c.r, my, 'droite']] as const) {
          expect(near(x, y), side).toBe(true);
        }
      }
      for (const p of shown) expect(inCard(layout.cards, p.x, p.y, 0)).toBe(false);
    });

  it('ondulée et ramifiée, elle ne mord un cadre que de son bord', () => {
    for (const [layout, heights] of [[TWO, twoHeights], [THREE, threeHeights]] as const) {
      const model = buildRootModel(layout, ROOT_STYLE, heights)!;
      for (const p of model.pieces) for (const q of p.pts) expect(inCard(layout.cards, q.x, q.y, 3.5)).toBe(false);
    }
  });

  it('même longueur à chaque étape quelle que soit la période, sans queue sous une page plus courte', () => {
    const week = page(1440, [[46, 2], [248, 2]]);
    const unfolded = page(1440, [[46, 2], [500, 2], [400, 2]]);
    const front = (layout: RootLayout) => rootVisibility(buildRootModel(layout, FLAT, twoHeights)!, 13, 26, 1.4)[0]!;
    expect(front(week)).toBeCloseTo(front(TWO), 6);
    expect(front(unfolded)).toBeCloseTo(front(TWO), 6);
    const model = buildRootModel(week, FLAT, twoHeights)!;
    expect(model.bottom).toBeLessThanOrEqual(week.cards.at(-1)!.b + 10.01);
  });

  it('même longueur, niveau replié ou déplié sur sa propre rangée, barre de défilement parue avec lui comprise', () => {
    const step = (layout: RootLayout) => rootVisibility(buildRootModel(layout, FLAT, twoHeights)!, 13, 26, 1.4)[0]!;
    const rows = [[287, 1], [46, 1], [266, 2], [248, 2]] as const;
    expect(step(page(1440, rows))).toBeCloseTo(step(TWO), 6);
    const scrolled = page(1425, rows);
    expect(step(scrolled)).toBeLessThan(step(TWO) - 10);
    expect(step({ ...scrolled, scrollbar: 15 })).toBeCloseTo(step(TWO), 6);
    const seed = { x: 1378, y: 160 };
    expect(step({ ...scrolled, seed: { ...seed, x: seed.x - 15 }, scrollbar: 15 })).toBeCloseTo(step({ ...TWO, seed }), 6);
  });

  it('même longueur, choix de la photo ouvert entre la bande et le premier cadre', () => {
    const lowered: RootLayout = { ...TWO, cards: TWO.cards.map((c) => ({ ...c, y: c.y + 216, b: c.b + 216 })), firstTop: TWO.cards[0].y };
    const front = (layout: RootLayout) => rootVisibility(buildRootModel(layout, FLAT, twoHeights)!, 13, 26, 1.4)[0]!;
    expect(front(lowered)).toBeCloseTo(front(TWO), 6);
  });

  it('le tour prend 26 étapes sur la page de référence', () => {
    const model = buildRootModel(TWO, FLAT, twoHeights)!;
    expect(model.tour).toBeCloseTo(model.pieces[0].len, 6);
  });
});
