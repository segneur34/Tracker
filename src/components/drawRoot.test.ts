import { describe, expect, it } from 'vitest';
import { buildRootModel, ROOT_STYLE, type Box } from '../core/rootPath';
import {
  BLOOM_BESIDE, BLOOM_MAX, DRAGONFLY_SPAN, dragonflyPlacement, dragonflyStateAt, drawRoot, flowerScale, stemCurve, stemHeight,
  stemWidth, type RootColors, type RootFrame,
} from './drawRoot';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, r: x + w, b: y + h });
// Carré de la pousse de 88 px : `k` = 1 ; la graine au milieu de son bas, 5 px au-dessus du premier cadre.
const model = buildRootModel({
  slot: box(652, 35, 88, 88),
  cards: [box(20, 128, 720, 40), box(20, 188, 720, 110), box(20, 318, 720, 260), box(20, 598, 720, 220)],
})!;

const COLORS: RootColors = {
  live: '#000001', edge: '#000002', fresh: '#000003', withered: '#000004', dry: '#000005', dryEdge: '#000006', sprout: '#000007',
  seed: '#000009', flower: '#00000a', flowerEdge: '#00000b', flowerHeart: '#00000c', water: '#309fc4', ripple: '#e8fbff',
  dragonfly: '#05352a', dragonflyMid: '#0f7a56', dragonflySheen: '#86f2c6', dragonflyEye: '#0b2c28', dragonflyEyeLight: '#5fd6b4',
  dragonflyWing: 'rgba(20, 80, 100, 0.4)', dragonflyWingMid: 'rgba(20, 95, 115, 0.55)', dragonflyWingTip: 'rgba(60, 40, 120, 0.62)',
  dragonflyVein: '#0a1c24',
};

interface Call { name: string; args: unknown[]; fill: unknown; stroke: unknown; alpha: unknown; width: unknown }

/** Dessine une image sur un faux canevas qui retient ses appels (les dégradés sont des objets vides ; `save` et `restore` gardent l'état). */
const callsOf = (frame: Partial<RootFrame>): Call[] => {
  let state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1 };
  const saved: Record<string, unknown>[] = [];
  const calls: Call[] = [];
  const ctx = new Proxy({}, {
    get: (_, key: string) => (key in state
      ? state[key]
      : (...args: unknown[]) => {
        if (key === 'save') saved.push({ ...state });
        if (key === 'restore') state = saved.pop() ?? state;
        calls.push({ name: key, args, fill: state.fillStyle, stroke: state.strokeStyle, alpha: state.globalAlpha, width: state.lineWidth });
        return key.startsWith('create') ? { addColorStop: () => {} } : undefined;
      }),
    set: (_, key: string, value) => { state[key] = value; return true; },
  }) as CanvasRenderingContext2D;
  drawRoot(ctx, model, {
    level: 5, maxLevel: 5, growthSteps: 26, minutes: 200, wither: 0, progress: 1, bloom: 0, fallen: 0, ...frame,
  }, COLORS, ROOT_STYLE);
  return calls;
};
/** Remplissages de la couleur du corps de la libellule (sa tête, sous les yeux). */
const bodyFills = (calls: readonly Call[]) => calls.filter((c) => c.name === 'fill' && c.fill === COLORS.dragonfly);

describe('départ de la pousse', () => {
  it('la graine est le départ de la racine, au milieu du bas du carré', () => {
    expect(model.seed).toEqual({ x: 696, y: 123 });
    expect(model.pieces[0].pts[0]).toMatchObject({ x: 696, y: 123 });
  });

  it("tige 1,5 fois plus haute qu'avant le lot 279, partie vers la gauche, son sommet au-dessus du pied", () => {
    expect(stemHeight(1, 1)).toBeCloseTo(45);
    expect(stemHeight(0, 2)).toBeCloseTo(12);
    const { top, at } = stemCurve(model.seed, stemHeight(1, 1), 1);
    expect(top).toEqual({ x: model.seed.x - 12, y: model.seed.y - 45 });
    expect(at(0)).toEqual(model.seed);
    expect(at(1)).toEqual(top);
  });

  it("tige effilée : au pied l'épaisseur du départ de la racine, puis de plus en plus fine jusqu'à 1,7 px", () => {
    const foot = ROOT_STYLE.thickness * 1.9;
    expect(stemWidth(0, foot)).toBeCloseTo(foot);
    expect(stemWidth(1, foot)).toBeCloseTo(1.7);
    for (let t = 0.1; t <= 1; t += 0.1) expect(stemWidth(t, foot)).toBeLessThan(stemWidth(t - 0.1, foot));
  });

  it('la tige prolonge la racine : son premier tronçon a le vert de la racine et son épaisseur au départ', () => {
    const calls = callsOf({ bloom: 1 });
    // Le dernier trait vert parti de la graine (le premier est celui de la racine).
    const seedStart = calls.map((c) => c.name === 'moveTo' && c.args[0] === model.seed.x && c.args[1] === model.seed.y && c.stroke === COLORS.live).lastIndexOf(true);
    expect(seedStart).toBeGreaterThan(0);
    const first = calls.slice(seedStart).find((c) => c.name === 'stroke')!;
    // Épaisseur au milieu du premier des seize tronçons.
    expect(first.width).toBeCloseTo(stemWidth(1 / 32, ROOT_STYLE.thickness * 1.9));
  });

  it("deux ronds dans l'eau autour de la tige", () => {
    const ripples = callsOf({ bloom: 1 }).filter((c) => c.name === 'ellipse' && (c.stroke === COLORS.ripple || String(c.stroke).startsWith('rgb(')) && c.alpha === 0.75);
    expect(ripples).toHaveLength(4);
  });
});

describe('fleur', () => {
  it('bouton ×1,6, ramené à ×1,3 en s\'ouvrant ; ×1,3 à l\'objectif, ×1 à 2 fois et au-delà', () => {
    expect(flowerScale(0.2)).toBeCloseTo(1.6);
    expect(flowerScale(0.5)).toBeCloseTo(1.6);
    expect(flowerScale(0.85)).toBeGreaterThan(1.3);
    expect(flowerScale(0.85)).toBeLessThan(1.6);
    expect(flowerScale(1)).toBeCloseTo(1.3);
    expect(flowerScale(1.5)).toBeCloseTo(1.15);
    expect(flowerScale(2)).toBe(1);
    expect(flowerScale(5)).toBe(1);
  });
});

describe('dragonflyStateAt', () => {
  it('deux états sans entre-deux : rien sous 4,6, à côté de 4,6 inclus à 5 exclu, posée dès 5', () => {
    expect(BLOOM_BESIDE).toBe(4.6);
    expect(BLOOM_MAX).toBe(5);
    for (const t of [0, 1, 4, 4.3, 4.59]) expect(dragonflyStateAt(t)).toBeNull();
    for (const t of [4.6, 4.8, 4.99]) expect(dragonflyStateAt(t)).toBe('beside');
    expect(dragonflyStateAt(5)).toBe('perched');
  });

  it("garde la marge d'arrondi de la bulle : 4,6 et 5 fois un rien trop courts comptent", () => {
    expect(dragonflyStateAt(4.6 - 1e-12)).toBe('beside');
    expect(dragonflyStateAt(5 - 1e-12)).toBe('perched');
  });
});

describe('libellule', () => {
  const top = { x: 100, y: 50 };

  it('en vol à droite de la fleur, plus haut que le cœur, ailes ouvertes et battantes, environ 16 px', () => {
    const fly = dragonflyPlacement(4.6, top, 1)!;
    expect(fly).toMatchObject({ state: 'beside', x: 118, y: 42, angle: -0.5, spread: 1, flutter: true, size: DRAGONFLY_SPAN });
    expect(DRAGONFLY_SPAN).toBe(16);
    expect(dragonflyPlacement(4.6, top, 2)!.size).toBe(32);
  });

  it('posée sur les pétales de droite, sans couvrir le cœur, ailes à peine entrouvertes', () => {
    const fly = dragonflyPlacement(5, top, 1)!;
    expect(fly).toMatchObject({ state: 'perched', x: 106.5, y: 47, angle: -0.3, flutter: false });
    expect(fly.spread).toBeGreaterThan(0);
    expect(fly.spread).toBeLessThan(0.5);
    // Plus à gauche qu'en vol (le banc le vérifie aux pixels).
    expect(dragonflyPlacement(4.6, top, 1)!.x - fly.x).toBeGreaterThan(10);
    expect(dragonflyPlacement(4.59, top, 1)).toBeNull();
  });

  it('dessinée dès 4,6 fois seulement', () => {
    expect(bodyFills(callsOf({ bloom: 4 }))).toHaveLength(0);
    expect(bodyFills(callsOf({ bloom: 4.59 }))).toHaveLength(0);
    expect(bodyFills(callsOf({ bloom: 4.6 })).length).toBeGreaterThan(0);
    expect(bodyFills(callsOf({ bloom: 5 })).length).toBeGreaterThan(0);
  });

  it("quand la fleur se fane, elle garde son état et s'efface par l'opacité", () => {
    for (const bloom of [4.6, 5]) {
      const fills = bodyFills(callsOf({ bloom, wither: 0.5 }));
      expect(fills.length).toBeGreaterThan(0);
      for (const f of fills) expect(f.alpha).toBeCloseTo(0.5);
    }
    expect(bodyFills(callsOf({ bloom: 5, wither: 1 }))).toHaveLength(0);
    expect(bodyFills(callsOf({ bloom: 4, wither: 0.5 }))).toHaveLength(0);
  });
});
