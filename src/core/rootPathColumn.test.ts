import { describe, expect, it } from 'vitest';
import { buildRootModel, rootRoute, tourLength, type Box, type RootLayout } from './rootPath';

/**
 * Non-régression du lot 356 : sur une colonne (téléphone, tablette, fenêtre étroite), la racine est au point près celle
 * d'avant les cadres côte à côte. Valeurs relevées sur le code d'avant, dispositions mesurées sur la page au banc.
 */
const card = (x: number, y: number, w: number, h: number): Box => ({ x, y, r: x + w, b: y + h });

const LAYOUTS: Record<string, RootLayout> = {
  'téléphone debout': {
    slot: { x: 304, y: 129, r: 376, b: 225 },
    cards: [card(20, 230, 350, 46), card(20, 286, 350, 34), card(20, 330, 350, 194), card(20, 534, 350, 318), card(20, 862, 350, 211), card(20, 1083, 350, 210)],
  },
  'téléphone debout, semaine sans session, niveau déplié': {
    slot: { x: 304, y: 129, r: 376, b: 225 },
    cards: [card(20, 230, 350, 649.4), card(20, 889.4, 350, 34), card(20, 933.4, 350, 174.2), card(20, 1117.6, 350, 140)],
  },
  'téléphone tourné': {
    slot: { x: 686.9, y: 49.8, r: 748.1, b: 131.4 },
    cards: [card(20, 146, 720, 46), card(20, 212, 720, 34), card(20, 266, 720, 221), card(20, 506, 720, 266), card(20, 792, 720, 211), card(20, 1024, 720, 190)],
  },
  'tablette, sans charge': {
    slot: { x: 652.5, y: 213, r: 742.5, b: 333 },
    cards: [card(20, 348, 720, 46), card(20, 414, 720, 34), card(20, 468, 720, 105), card(20, 593, 720, 266), card(20, 879, 720, 190)],
  },
  'départ donné': {
    slot: { x: 304, y: 129, r: 376, b: 225 },
    seed: { x: 330, y: 228 },
    cards: [card(20, 230, 350, 46), card(20, 286, 350, 34)],
  },
  'un seul cadre': { slot: { x: 304, y: 129, r: 376, b: 225 }, cards: [card(20, 230, 350, 46)] },
};

/** Empreinte d'une suite de nombres, au millième de pixel (FNV-1a, 32 bits). */
const digest = (values: Iterable<number>): string => {
  let h = 0x811c9dc5;
  for (const v of values) {
    for (const c of `${Math.round(v * 1000)};`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  }
  return (h >>> 0).toString(16);
};

const signature = (layout: RootLayout): string => {
  const route = rootRoute(layout, 37)!;
  const model = buildRootModel(layout)!;
  const lines = [route.trunk, ...route.branches];
  return [
    digest([route.seed.x, route.seed.y, ...lines.flatMap((l) => [...l.vertices.flatMap((v) => [v.x, v.y]), ...l.radii])]),
    tourLength(layout)!.toFixed(3),
    model.pieces.length,
    model.mains,
    model.reach.toFixed(3),
    model.bottom.toFixed(3),
    digest(model.pieces.flatMap((p) => [p.len, p.base, p.delay, p.rate, p.q, p.extra ?? -1, p.parent, ...p.pts.flatMap((q) => [q.x, q.y, q.s, q.tx, q.ty])])),
  ].join(' ');
};

describe('racine sur une colonne : la même qu\'avant le lot 356', () => {
  it.each([
    ['téléphone debout', 'f7dad0e7 2740.332 321 6 3227.731 1306.590 b05c06dd'],
    ['téléphone debout, semaine sans session, niveau déplié', '38dd0764 2740.332 276 4 2740.332 1520.918 9f25e17c'],
    ['téléphone tourné', '88cb6501 4589.017 699 6 5448.405 1228.292 d252dd8f'],
    ['tablette, sans charge', '8994d49 4609.417 571 5 4609.417 1291.541 5deae7ab'],
    ['départ donné', '6b391e1b 2747.332 302 2 2747.332 2223.576 16254c95'],
    ['un seul cadre', '52a1d281 2740.332 358 1 2740.332 2575.094 9ec4da34'],
  ])('%s', (name, expected) => {
    expect(signature(LAYOUTS[name])).toBe(expected);
  });
});
