import {
  indexAt, placeRootlets, rootMaturity, rootVisibility, seededRandom, type RootModel, type RootPiece, type RootStyle,
} from '../core/rootPath';
import { clamp } from '../core/basics';

/**
 * Dessin de la racine du Profil sur un canevas (`ProfileRoot.tsx`), d'après
 * sa géométrie (`core/rootPath.ts`) : partie sèche, racine et ramifications,
 * radicelles de la période, puis la pousse, qui sort de l'eau peinte du coin
 * de la bande (lot 279) : tige qui prolonge la racine, feuilles, fleur et libellule.
 */

/**
 * Étapes nommées de la fleur (lot 147) : ouverte à 1 fois l'objectif, épanouie à 4 (4e étape, maquette du 31/10), puis
 * la libellule (lot 279, à la place du papillon), qui arrive à côté de la fleur à 4,6 fois (5e) et s'y pose à 5 fois (6e).
 */
export const BLOOM_STEPS = 6;
/** Multiple où tout est figé, libellule posée : `bloom` est plafonné là. */
export const BLOOM_MAX = 5;
/** La fleur est épanouie à ce multiple, et ne change plus au-delà : la libellule prend la suite. */
const BLOOM_FULL = 4;
/** Le bouton s'entrouvre sur le dernier tiers avant l'objectif, de ce multiple à 1. */
const BUD_OPENING_FROM = 0.7;
/** Le second rang de pétales pousse entre ces deux multiples. */
const BLOOM_RING2: readonly [number, number] = [2, 3];
/** Les graines du cœur paraissent entre ces deux multiples. */
const BLOOM_SEEDS: readonly [number, number] = [3, 4];
/** Multiple où la libellule arrive à côté de la fleur (étape 5 sur 6), d'un coup ; elle s'y pose à `BLOOM_MAX`. */
export const BLOOM_BESIDE = 4.6;
/** Marge d'arrondi sur le multiple, la même que celle de la bulle : une étape dite dans la bulle est une étape dessinée. */
const BLOOM_ROUNDING = 1e-9;
/** Envergure de la libellule, en pixels du carré de 88 px (`k` = 1) : environ 16 px (lot 279). */
export const DRAGONFLY_SPAN = 16;
/**
 * Poses de la libellule (maquettes du 02/12) : place de son thorax depuis le sommet de la tige (le cœur de la fleur), en
 * pixels du carré ; angle du corps, en radians ; ouverture des ailes, de 0 (repliées) à 1 (à plat).
 */
const DRAGONFLY_POSES = {
  // En vol à droite de la fleur, plus haut que le cœur, ailes battantes.
  beside: { x: 18, y: -8, angle: -0.5, spread: 1, flutter: true },
  // Posée sur les pétales de droite, sans couvrir le cœur ; ailes à peine entrouvertes : repliées, la demoiselle ne
  // serait qu'un trait sombre sur la fleur.
  perched: { x: 6.5, y: -3, angle: -0.3, spread: 0.3, flutter: false },
} as const;
/** Hauteur de la tige, rapportée à celle d'avant le lot 279 (maquette N1). */
const STEM_SCALE = 1.5;
/** La tige part dans le sens de la racine, vers la gauche, de tant de pixels du carré, puis se redresse. */
const STEM_LEAN = 12;
/** Épaisseur du haut de la tige, en pixels ; le pied a celle du départ de la racine. */
const STEM_TOP_WIDTH = 1.7;
/** Surface de l'eau, en pixels du carré au-dessus de la graine : la tige en sort, entourée de deux ronds. */
const WATER_ABOVE_SEED = 14;
/** Fleur agrandie (ajustements du 02/12) : le bouton ×1,6 ; ouverte, ×1,3 à l'objectif, ramenée à 1 à 2 fois l'objectif. */
const BUD_SCALE = 1.6;
const OPEN_SCALE = 1.3;

/** Couleurs du dessin, lues sur les variables `--root-*` de `theme/tokens.css`. */
export interface RootColors {
  live: string;
  edge: string;
  fresh: string;
  withered: string;
  dry: string;
  dryEdge: string;
  sprout: string;
  seed: string;
  flower: string;
  flowerEdge: string;
  flowerHeart: string;
  water: string;
  ripple: string;
  dragonfly: string;
  dragonflyMid: string;
  dragonflySheen: string;
  dragonflyEye: string;
  dragonflyEyeLight: string;
  dragonflyWing: string;
  dragonflyWingMid: string;
  dragonflyWingTip: string;
  dragonflyVein: string;
}

const COLOR_VARS: Record<keyof RootColors, string> = {
  live: '--root-live', edge: '--root-edge', fresh: '--root-fresh',
  withered: '--root-withered', dry: '--root-dry', dryEdge: '--root-dry-edge', sprout: '--root-sprout',
  seed: '--root-seed', flower: '--root-flower', flowerEdge: '--root-flower-edge', flowerHeart: '--root-flower-heart',
  water: '--root-water', ripple: '--root-ripple',
  dragonfly: '--root-dragonfly', dragonflyMid: '--root-dragonfly-mid', dragonflySheen: '--root-dragonfly-sheen',
  dragonflyEye: '--root-dragonfly-eye', dragonflyEyeLight: '--root-dragonfly-eye-light', dragonflyWing: '--root-dragonfly-wing',
  dragonflyWingMid: '--root-dragonfly-wing-mid', dragonflyWingTip: '--root-dragonfly-wing-tip', dragonflyVein: '--root-dragonfly-vein',
};

export const readRootColors = (el: Element): RootColors => {
  const style = getComputedStyle(el);
  const out = {} as RootColors;
  for (const key of Object.keys(COLOR_VARS) as (keyof RootColors)[]) out[key] = style.getPropertyValue(COLOR_VARS[key]).trim() || '#808080';
  return out;
};

/** État d'un instant du dessin. */
export interface RootFrame {
  /** Niveau montré, en étapes (fractionnaire pendant une animation). */
  level: number;
  /** Plus haut niveau atteint : la partie sèche au-delà de `level`. */
  maxLevel: number;
  /** Étapes du tour complet. */
  growthSteps: number;
  /** Minutes d'activité de la période en cours : les radicelles. */
  minutes: number;
  /** Flétrissement des radicelles, de 0 (fraîches) à 1 (mortes). */
  wither: number;
  /** Part de l'objectif faite dans la période, de 0 à 1 : la pousse grandit (tige et feuilles). */
  progress: number;
  /** Temps de la période en multiples de l'objectif, de 0 à `BLOOM_MAX` : la fleur, en bouton avant 1, épanouie à 4, puis la libellule, à côté d'elle à 4,6, posée à 5. */
  bloom: number;
  /** Feuilles tombées, de 0 (sur la tige) à 1 (mortes au sol) : la dernière période close a été manquée ; de nouvelles repoussent avec `progress`. */
  fallen: number;
}

const TAU = Math.PI * 2;

const rgb = (hex: string): number[] | null =>
  /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : null;

/** Mélange de deux couleurs `#rrggbb` ; `a` seule si l'une n'est pas de cette forme. */
const mix = (a: string, b: string, t: number): string => {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return a;
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`;
};

/** Trace un morceau jusqu'à `vis`, en paquets de même épaisseur : moins d'appels, pas de perles aux jonctions. */
const strokePiece = (ctx: CanvasRenderingContext2D, piece: RootPiece, vis: number, width: (s: number) => number) => {
  const { pts } = piece;
  let prev = pts[0];
  let cur = -1;
  ctx.beginPath();
  ctx.moveTo(prev.x, prev.y);
  for (let i = 1; i < pts.length; i++) {
    let p = pts[i];
    let last = false;
    if (p.s > vis) {
      const t = (vis - prev.s) / (p.s - prev.s || 1);
      if (t <= 0) break;
      p = { ...p, x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t, s: vis };
      last = true;
    }
    const w = Math.round(width((prev.s + p.s) / 2) * 4) / 4;
    if (w !== cur) {
      if (cur > 0) {
        ctx.lineWidth = cur;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
      }
      cur = w;
    }
    ctx.lineTo(p.x, p.y);
    if (last) break;
    prev = p;
  }
  if (cur > 0) {
    ctx.lineWidth = cur;
    ctx.stroke();
  }
};

const baseWidth = (piece: RootPiece, s: number, thickness: number): number => {
  switch (piece.kind) {
    case 'trunk': return thickness * (1 + 0.9 * Math.exp(-s / 160));
    case 'branch': return thickness * 0.72 * (1 - (0.3 * s) / piece.len);
    case 'lateral': return thickness * 0.46 * (1 - (0.55 * s) / piece.len);
    default: return thickness * 0.3 * (1 - (0.4 * s) / piece.len);
  }
};

/** Racine et ramifications à un niveau : un liseré sombre, puis la couleur ; renvoie les longueurs visibles. */
const drawStructure = (
  ctx: CanvasRenderingContext2D, model: RootModel, level: number, growthSteps: number, style: RootStyle,
  live: string, edge: string, thickness: number, highlight: boolean,
): (number | null)[] => {
  const vis = rootVisibility(model, level, growthSteps, style.ramifications);
  const mature = rootMaturity(level, growthSteps);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? live : edge;
    model.pieces.forEach((piece, i) => {
      const v0 = vis[i];
      if (v0 === null) return;
      const v = Math.min(v0, piece.len);
      if (v <= 0.5) return;
      const main = piece.kind === 'trunk' || piece.kind === 'branch';
      const growing = v0 < piece.len;
      const taper = main ? 30 : 8;
      const rim = pass ? 0 : main ? 1.3 : 0.9;
      strokePiece(ctx, piece, v, (s) => baseWidth(piece, s, thickness) * mature * (growing ? clamp((v - s) / taper, 0.28, 1) : 1) + rim);
    });
  }
  const trunk = model.pieces[0];
  const shown = Math.min(vis[0] ?? 0, trunk.len) - 12;
  if (highlight && shown > 4) {
    // Reflet d'un seul trait : des bouts semi-transparents feraient des perles.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = Math.max(0.5, thickness * mature * 0.3);
    ctx.beginPath();
    const start = indexAt(trunk.pts, 4);
    ctx.moveTo(trunk.pts[start].x, trunk.pts[start].y);
    for (let i = start + 1; i < trunk.pts.length && trunk.pts[i].s <= shown; i++) ctx.lineTo(trunk.pts[i].x, trunk.pts[i].y);
    ctx.stroke();
  }
  return vis;
};

const drawRootlets = (
  ctx: CanvasRenderingContext2D, model: RootModel, vis: readonly (number | null)[], frame: RootFrame, colors: RootColors, thickness: number,
) => {
  if (frame.wither >= 1) return;
  const placed = placeRootlets(model, vis, frame.minutes);
  if (placed.length === 0) return;
  const color = mix(colors.fresh, colors.withered, frame.wither);
  ctx.globalAlpha = 1 - 0.85 * frame.wither;
  ctx.lineCap = 'round';
  for (const { rootlet: r, at: p, side, grow } of placed) {
    const nx = -p.ty * side;
    const ny = p.tx * side;
    const L = r.len * grow * (1 - 0.45 * frame.wither) * (0.6 + (0.4 * thickness) / 2.8);
    const dx = p.tx * Math.cos(r.ang) + nx * Math.sin(r.ang);
    const dy = p.ty * Math.cos(r.ang) + ny * Math.sin(r.ang);
    const ex = p.x + dx * L;
    const ey = p.y + dy * L + frame.wither * 2;
    const cx = p.x + dx * L * 0.5 + nx * r.bend * L * 0.5;
    const cy = p.y + dy * L * 0.5 + ny * r.bend * L * 0.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, thickness * 0.5);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
    // Poils absorbants ; le bout reste nu, sans coiffe (26/10).
    if (L > 5) {
      ctx.lineWidth = 0.8;
      for (const [f, a] of [[0.45, 1], [0.7, -1]]) {
        const hx = (1 - f) * (1 - f) * p.x + 2 * f * (1 - f) * cx + f * f * ex;
        const hy = (1 - f) * (1 - f) * p.y + 2 * f * (1 - f) * cy + f * f * ey;
        const hl = L * (0.22 + 0.15 * r.hairs) * 0.7;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(hx + (dx * 0.5 + nx * a) * hl, hy + (dy * 0.5 + ny * a) * hl);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
};

/** Un pétale : ellipse posée à `dist` du centre, longueur `len`, largeur `wid`, tournée de `angle`. */
const petal = (ctx: CanvasRenderingContext2D, angle: number, dist: number, len: number, wid: number, fill: string, edge: string) => {
  ctx.save();
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(dist, 0, len, wid, 0, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.restore();
};

/**
 * La fleur, centrée sur l'origine (le sommet de la tige), pour `t` multiples de
 * l'objectif (maquette du 31/10, quatre étapes). Avant 1 : un bouton qui
 * grossit et s'entrouvre sur le dernier tiers ; à 1 : cinq pétales ; de 1 à 2 :
 * pétales plus longs et cœur plus gros ; de 2 à 3, un second rang de pétales
 * pousse derrière ; jusqu'à 4, tout grandit et le cœur se garnit de graines.
 * Continue d'une étape à l'autre.
 */
const drawFlower = (ctx: CanvasRenderingContext2D, bloom: number, k: number, colors: RootColors) => {
  const t = clamp(bloom, 0, BLOOM_FULL);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = colors.flowerEdge;
  if (t < 1) {
    const r = (1.4 + 1.6 * t) * k;
    const opening = clamp((t - BUD_OPENING_FROM) / (1 - BUD_OPENING_FROM), 0, 1);
    if (opening <= 0) {
      // Pétales serrés en goutte, pointe vers le haut, tenus par deux sépales.
      ctx.fillStyle = colors.flower;
      ctx.beginPath();
      ctx.moveTo(0, -r * 2.1);
      ctx.quadraticCurveTo(r * 1.1, -r * 0.8, 0, 0);
      ctx.quadraticCurveTo(-r * 1.1, -r * 0.8, 0, -r * 2.1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = colors.sprout;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 0.4 * r);
        ctx.quadraticCurveTo(side * r * 1.05, -r * 0.3, side * r * 0.25, -r * 1.35);
        ctx.quadraticCurveTo(side * r * 0.2, -r * 0.4, 0, 0.4 * r);
        ctx.fill();
      }
      return;
    }
    // Cinq pétales qui s'écartent depuis le haut, régulièrement répartis à l'objectif ; celui du haut en dernier.
    const spread = opening * (TAU / 5);
    const length = 0.75 + 0.25 * opening;
    for (const i of [0, 4, 1, 3, 2]) {
      petal(ctx, -Math.PI / 2 + (i - 2) * spread, r * 1.05 * length, r * 0.95 * length, r * (0.4 + 0.15 * opening), colors.flower, colors.flowerEdge);
    }
    ctx.fillStyle = colors.flowerHeart;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55 * (0.5 + 0.5 * opening), 0, TAU);
    ctx.fill();
    return;
  }
  // Ouverte : la taille suit le multiple.
  const r = (3.0 + 0.55 * (t - 1)) * k;
  const length = 1 + 0.25 * clamp(t - 1, 0, 1) + 0.1 * clamp(t - 3, 0, 1);
  const width = 0.55 + (0.08 * clamp(t - 1, 0, 3)) / 3;
  const ring2 = clamp((t - BLOOM_RING2[0]) / (BLOOM_RING2[1] - BLOOM_RING2[0]), 0, 1);
  if (ring2 > 0) {
    // Rang du dos : un peu plus foncé, décalé d'un demi-pétale, qui grandit depuis le cœur.
    const back = mix(colors.flower, colors.flowerEdge, 0.3);
    for (let i = 0; i < 5; i++) {
      petal(ctx, -Math.PI / 2 + (i + 0.5) * (TAU / 5), r * 1.1 * length * ring2, r * 1.05 * length * ring2, r * width * 0.95 * ring2, back, colors.flowerEdge);
    }
  }
  for (const i of [0, 4, 1, 3, 2]) {
    petal(ctx, -Math.PI / 2 + i * (TAU / 5), r * 1.05 * length, r * 0.95 * length, r * width, colors.flower, colors.flowerEdge);
  }
  const heart = r * (0.55 + (0.15 * clamp(t - 1, 0, 3)) / 3);
  ctx.fillStyle = colors.flowerHeart;
  ctx.beginPath();
  ctx.arc(0, 0, heart, 0, TAU);
  ctx.fill();
  // Les graines du cœur : la fleur est mûre.
  const seeds = clamp((t - BLOOM_SEEDS[0]) / (BLOOM_SEEDS[1] - BLOOM_SEEDS[0]), 0, 1);
  if (seeds > 0) {
    ctx.fillStyle = mix(colors.flowerHeart, '#000000', 0.3);
    ctx.globalAlpha = seeds;
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6 + 0.4;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * heart * 0.5, Math.sin(a) * heart * 0.5, heart * 0.12, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
};

/** Couleurs de la libellule, lues sur les variables `--root-dragonfly*` de `theme/tokens.css`. */
interface DragonflyLook {
  /** Corps : fond sombre, couleur métallique du milieu, reflet. */
  body: string;
  bodyMid: string;
  sheen: string;
  /** Yeux : couleur, puis clair du reflet. */
  eye: string;
  eyeLight: string;
  /** Ailes : trois teintes de la base au bout (irisation), nervures, tache du bout. */
  wing: readonly [string, string, string];
  vein: string;
  stigma: string;
}

/**
 * La libellule de la fleur (lot 279, choix de l'utilisateur du 02/12 : la demoiselle émeraude), qui remplace le
 * papillon, en (`x`, `y`), d'envergure `size`, tournée de `angle` (radians, 0 : tête en haut). Vue de dessus, centrée
 * sur le thorax. Corps fin et segmenté, effilé vers la queue, thorax plus épais ; grands yeux ronds écartés, à
 * reflets ; ailes longues et étroites à la base, fumées et légèrement irisées, nervures fines, tache sombre au bout ;
 * un reflet de lumière sur le thorax et le dos. `pose.spread` : 1 ailes à plat, 0 repliées le long du corps ;
 * `pose.flutter` : un second jeu d'ailes pâle, décalé (le battement en vol).
 */
const drawDragonfly = (
  ctx: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number,
  pose: { spread: number; flutter?: boolean }, look: DragonflyLook,
) => {
  const a = size / 2;
  const hair = Math.max(0.3, a * 0.03);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  /** Une aile du côté `side`, attachée en `baseY`, longue de `len` et large de `wid` (en demi-envergures). */
  const wing = (side: number, baseY: number, len: number, wid: number, sweep: number, alpha: number) => {
    const open = pose.spread;
    // Repliée : l'aile se couche vers l'arrière, le long de l'abdomen.
    const ang = sweep * open + (1 - open) * (Math.PI / 2 - 0.11);
    const L = len * a;
    const W = wid * a;
    const B = 0.12 * W;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(side * 0.05 * a, baseY * a);
    ctx.scale(side, 1);
    ctx.rotate(ang);
    const leading = () => {
      ctx.moveTo(0, -B * 0.5);
      ctx.bezierCurveTo(L * 0.3, -W * 0.5, L * 0.78, -W * 0.58, L * 0.96, -W * 0.34);
    };
    ctx.beginPath();
    leading();
    ctx.quadraticCurveTo(L * 1.03, 0, L * 0.94, W * 0.32);
    ctx.bezierCurveTo(L * 0.7, W * 0.72, L * 0.32, W * 0.62, L * 0.04, B);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0.05, look.wing[0]);
    g.addColorStop(0.55, look.wing[1]);
    g.addColorStop(0.97, look.wing[2]);
    ctx.fillStyle = g;
    ctx.fill();
    const shimmer = ctx.createLinearGradient(0, -W * 0.6, L * 0.4, W * 0.8);
    shimmer.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    shimmer.addColorStop(0.35, 'rgba(120, 255, 220, 0.12)');
    shimmer.addColorStop(0.7, 'rgba(200, 120, 255, 0.16)');
    shimmer.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shimmer;
    ctx.fill();
    ctx.strokeStyle = look.vein;
    ctx.lineWidth = hair;
    ctx.stroke();
    // Bord d'attaque plus marqué, nervures en long, puis transverses fines.
    ctx.lineWidth = hair * 1.7;
    ctx.beginPath();
    leading();
    ctx.stroke();
    ctx.globalAlpha *= 0.55;
    ctx.lineWidth = hair;
    ctx.beginPath();
    ctx.moveTo(L * 0.04, -B * 0.1);
    ctx.quadraticCurveTo(L * 0.5, -W * 0.18, L * 0.95, -W * 0.08);
    ctx.moveTo(L * 0.06, B * 0.4);
    ctx.quadraticCurveTo(L * 0.5, W * 0.2, L * 0.9, W * 0.2);
    ctx.stroke();
    ctx.globalAlpha *= 0.5;
    ctx.lineWidth = hair * 0.7;
    ctx.beginPath();
    for (let f = 0.16; f < 0.92; f += 0.055 + 0.03 * Math.abs(Math.sin(f * 37))) {
      const top = -W * (0.5 * Math.sin(Math.PI * Math.min(1, f + 0.15)) + 0.04);
      const bottom = W * (0.5 - 0.15 * f) * Math.sin(Math.PI * Math.min(1, f + 0.1));
      ctx.moveTo(L * f, top);
      ctx.lineTo(L * (f + 0.02), bottom);
    }
    ctx.stroke();
    ctx.globalAlpha /= 0.55 * 0.5;
    // Tache sombre près du bout, sur le bord d'attaque.
    ctx.fillStyle = look.stigma;
    ctx.beginPath();
    ctx.ellipse(L * 0.84, -W * 0.42, L * 0.055, W * 0.1, -0.12, 0, TAU);
    ctx.fill();
    // Reflet de lumière le long du bord d'attaque.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = hair * 1.3;
    ctx.beginPath();
    ctx.moveTo(L * 0.14, -W * 0.3);
    ctx.quadraticCurveTo(L * 0.35, -W * 0.42, L * 0.55, -W * 0.4);
    ctx.stroke();
    ctx.restore();
  };

  const wings = (offset: number, alpha: number) => {
    // Ailes postérieures d'abord, puis antérieures.
    for (const side of [-1, 1]) wing(side, -0.2, 0.9, 0.2, 0.16 + offset, alpha);
    for (const side of [-1, 1]) wing(side, -0.32, 0.92, 0.19, -0.1 + offset, alpha);
  };
  if (pose.flutter) wings(-0.45, 0.3);
  wings(0, 1);

  // Abdomen : segments effilés vers la queue, joints sombres, reflet métallique au milieu.
  const y0 = 0.02 * a;
  const y1 = 1.62 * a;
  const n = 10;
  const widthAt = (t: number) => a * (0.095 - 0.03 * t + 0.01 * Math.exp(-t * 9));
  for (let i = 0; i < n; i++) {
    const ys = y0 + ((y1 - y0) * i) / n;
    const ye = y0 + ((y1 - y0) * (i + 1)) / n;
    const w = widthAt((i + 0.5) / n);
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, look.body);
    g.addColorStop(0.38, look.bodyMid);
    g.addColorStop(0.5, look.sheen);
    g.addColorStop(0.64, look.bodyMid);
    g.addColorStop(1, look.body);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, (ys + ye) / 2, w / 2, (ye - ys) / 2 + w * 0.12, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = look.body;
    ctx.lineWidth = hair * 0.8;
    ctx.stroke();
    ctx.lineWidth = hair;
    ctx.beginPath();
    ctx.moveTo(-w / 2, ye);
    ctx.lineTo(w / 2, ye);
    ctx.stroke();
  }
  // Appendices du bout.
  ctx.strokeStyle = look.body;
  ctx.lineWidth = hair * 1.2;
  ctx.beginPath();
  ctx.moveTo(-0.01 * a, y1);
  ctx.lineTo(-0.05 * a, y1 + 0.09 * a);
  ctx.moveTo(0.01 * a, y1);
  ctx.lineTo(0.05 * a, y1 + 0.09 * a);
  ctx.stroke();

  // Thorax plus épais, reflet en haut à gauche.
  const tx = 0.13 * a;
  const ty = 0.21 * a;
  const tc = -0.27 * a;
  const tg = ctx.createRadialGradient(-tx * 0.35, tc - ty * 0.35, 0, 0, tc, ty * 1.1);
  tg.addColorStop(0, look.sheen);
  tg.addColorStop(0.35, look.bodyMid);
  tg.addColorStop(1, look.body);
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.ellipse(0, tc, tx, ty, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.lineWidth = hair;
  ctx.stroke();

  // Tête : grands yeux ronds écartés, reflets blancs.
  const ey = -0.6 * a;
  const er = 0.11 * a;
  const ex = 0.2 * a;
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.ellipse(0, ey + er * 0.35, ex, er * 0.7, 0, 0, TAU);
  ctx.fill();
  for (const side of [-1, 1]) {
    const eg = ctx.createRadialGradient(side * ex - er * 0.35, ey - er * 0.35, 0, side * ex, ey, er);
    eg.addColorStop(0, look.eyeLight);
    eg.addColorStop(0.55, look.eye);
    eg.addColorStop(1, look.body);
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(side * ex, ey, er, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(side * ex - er * 0.38, ey - er * 0.4, er * 0.24, 0, TAU);
    ctx.fill();
  }

  // Reflet de lumière le long du dos : il garde la demoiselle lisible, posée ailes presque repliées.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = hair * 1.2;
  ctx.beginPath();
  ctx.moveTo(-widthAt(0.1) * 0.18, y0 + 0.05 * a);
  ctx.lineTo(-widthAt(0.7) * 0.18, y0 + (y1 - y0) * 0.7);
  ctx.stroke();
  ctx.restore();
};

/** État de la libellule pour `t` multiples de l'objectif, sans entre-deux : absente, à côté de la fleur, ou posée sur elle. */
export const dragonflyStateAt = (t: number): keyof typeof DRAGONFLY_POSES | null => {
  if (t + BLOOM_ROUNDING >= BLOOM_MAX) return 'perched';
  return t + BLOOM_ROUNDING >= BLOOM_BESIDE ? 'beside' : null;
};

/** Place, angle, envergure et ailes de la libellule pour `t` multiples de l'objectif ; `top` : le sommet de la tige (le cœur). */
export const dragonflyPlacement = (t: number, top: { x: number; y: number }, k: number) => {
  const state = dragonflyStateAt(t);
  if (state === null) return null;
  const pose = DRAGONFLY_POSES[state];
  return { state, x: top.x + pose.x * k, y: top.y + pose.y * k, angle: pose.angle, size: DRAGONFLY_SPAN * k, spread: pose.spread, flutter: pose.flutter };
};

const dragonflyLook = (colors: RootColors): DragonflyLook => ({
  body: colors.dragonfly, bodyMid: colors.dragonflyMid, sheen: colors.dragonflySheen, eye: colors.dragonflyEye, eyeLight: colors.dragonflyEyeLight,
  wing: [colors.dragonflyWing, colors.dragonflyWingMid, colors.dragonflyWingTip], vein: colors.dragonflyVein, stigma: colors.dragonflyVein,
});

/**
 * Taille de la fleur, rapportée à son dessin (`drawFlower`), pour `t` multiples de l'objectif : le bouton ×1,6,
 * ramené à ×1,3 pendant qu'il s'ouvre, puis la fleur ouverte de ×1,3 à l'objectif à ×1 à 2 fois l'objectif.
 */
export const flowerScale = (t: number): number => {
  if (t >= 1) return 1 + (OPEN_SCALE - 1) * clamp(2 - t, 0, 1);
  const opening = clamp((t - BUD_OPENING_FROM) / (1 - BUD_OPENING_FROM), 0, 1);
  return BUD_SCALE + (OPEN_SCALE - BUD_SCALE) * opening;
};

/** Hauteur de la tige pour la pousse `grown` (de 0 à 1), en pixels, `k` : la taille du carré. */
export const stemHeight = (grown: number, k: number): number => (4 + 26 * grown) * k * STEM_SCALE;

/**
 * Tige de hauteur `h` : du pied (la graine), elle part dans le sens de la racine, vers la gauche, puis se redresse
 * jusqu'au sommet (le cœur de la fleur). `at(t)` : son point à la part `t` de son tracé.
 */
export const stemCurve = (seed: { x: number; y: number }, h: number, k: number) => {
  const c = { x: seed.x - STEM_LEAN * k, y: seed.y - 4 };
  const top = { x: seed.x - STEM_LEAN * k, y: seed.y - h };
  const at = (t: number) => ({
    x: (1 - t) ** 2 * seed.x + 2 * t * (1 - t) * c.x + t * t * top.x,
    y: (1 - t) ** 2 * seed.y + 2 * t * (1 - t) * c.y + t * t * top.y,
  });
  return { top, at };
};

/** Épaisseur de la tige à la part `t` de son tracé : celle du départ de la racine au pied (`foot`), effilée jusqu'au haut. */
export const stemWidth = (t: number, foot: number): number => foot + (STEM_TOP_WIDTH - foot) * Math.pow(clamp(t, 0, 1), 0.75);

/** Tige effilée : liseré sombre puis vert de la racine, qu'elle prolonge ; le liseré ne recoupe pas la racine au pied. */
const drawStem = (ctx: CanvasRenderingContext2D, at: (t: number) => { x: number; y: number }, foot: number, colors: RootColors) => {
  const n = 16;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? colors.live : colors.edge;
    for (let i = pass ? 0 : 2; i < n; i++) {
      const a = at(i / n);
      const b = at((i + 1) / n);
      ctx.lineWidth = stemWidth((i + 0.5) / n, foot) + (pass ? 0 : 1.2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
};

/**
 * Deux ronds dans l'eau autour de la tige, à la surface, en deux moitiés : celle de derrière (`back`, le haut de
 * l'ellipse) se peint avant la tige, celle de devant après, pour que la tige passe au milieu (demande du 04/12).
 */
const drawRipples = (ctx: CanvasRenderingContext2D, x: number, y: number, k: number, colors: RootColors, back: boolean) => {
  const from = back ? 1.15 : 0.15;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1;
  for (const [rx, ry, toward] of [[7, 2.2, 0], [12, 3.4, 0.25]]) {
    ctx.strokeStyle = mix(colors.ripple, colors.water, toward);
    ctx.beginPath();
    ctx.ellipse(x, y, rx * k, ry * k, 0, from * Math.PI, (from + 0.7) * Math.PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
};

/**
 * Pied de la tige dans l'eau peinte : un voile d'eau de plus en plus marqué vers le bas (elle sort de l'eau sans
 * coupure nette), puis la moitié de devant des ronds (`drawRipples`). (`x`, `y`) : la tige à la surface de l'eau.
 */
const drawWater = (ctx: CanvasRenderingContext2D, x: number, y: number, k: number, colors: RootColors) => {
  const rng = seededRandom(77);
  const w = 50 * k;
  const h = 15 * k;
  const top = y - 5 * k;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2 * k;
  for (let i = 0; i < 48; i++) {
    const sx = x - w / 2 + 3 * k + rng() * (w - 6 * k);
    const depth = rng();
    const sy = top + depth * h;
    const len = (5 + rng() * 7) * k;
    ctx.globalAlpha = 0.12 + 0.4 * depth * rng();
    ctx.strokeStyle = mix(colors.water, '#ffffff', rng() * 0.45);
    ctx.beginPath();
    ctx.moveTo(sx - len / 2, sy);
    ctx.quadraticCurveTo(sx, sy + 0.6, sx + len / 2, sy);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  drawRipples(ctx, x, y, k, colors, false);
};

/**
 * Pousse hors de l'eau (lot 279), depuis la graine, au départ de la racine.
 * Une graine tant que la racine n'a rien et que la période est vide ; dès
 * qu'elle a une étape, une plante qui reste debout d'une période à l'autre et
 * grandit avec l'objectif. La fleur n'est là qu'avec du temps dans la
 * période : un bouton dès la première minute, qui grossit puis s'ouvre avec le
 * temps fait, en entier à l'objectif, et continue d'évoluer par multiples de
 * l'objectif jusqu'à 4 fois (`drawFlower`) ; à 4,6 fois, une libellule arrive
 * à côté d'elle, puis s'y pose à 5 fois (`dragonflyPlacement`). Après une
 * période manquée (`fallen`), les feuilles tombent et flottent mortes sur
 * l'eau ; de nouvelles repoussent sur la tige avec le temps fait.
 */
const drawSprout = (ctx: CanvasRenderingContext2D, model: RootModel, frame: RootFrame, colors: RootColors, style: RootStyle) => {
  const { seed, slot } = model;
  const k = (slot.b - slot.y) / 88;
  const progress = frame.progress * (1 - frame.wither);
  const flowering = frame.minutes > 0 && frame.wither < 1;
  const planted = frame.level > 0.01 ? 0.62 + 0.3 * clamp(frame.level / frame.growthSteps, 0, 1) : 0;
  const grown = Math.max(progress, planted);
  const fallen = clamp(frame.fallen, 0, 1);

  /** Une feuille ; `edge` : liseré et nervure. */
  const leaf = (at: { x: number; y: number }, angle: number, size: number, color: string, edge?: string) => {
    if (size <= 0.3) return;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(size * 0.55, 0, size * 0.6, size * 0.28, 0, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(size * 1.05, 0);
      ctx.stroke();
    }
    ctx.restore();
  };

  /** Les anciennes feuilles tombent de la tige jusqu'à l'eau en brunissant, et y flottent, même revenue à la graine. */
  const fallenLeaves = () => {
    if (fallen <= 0) return;
    const stem0 = stemCurve(seed, stemHeight(Math.max(grown, 0.62), k), k);
    const node = stem0.at(0.62);
    const size0 = 12 * k * 0.85;
    const dead = mix(colors.sprout, colors.withered, Math.min(1, fallen * 1.4));
    for (const side of [1, -1]) {
      const rest = { x: stem0.top.x + side * 7 * k - (side > 0 ? 0 : size0 * 1.1), y: water + 1 };
      const at = { x: node.x + (rest.x - node.x) * fallen, y: node.y + (rest.y - node.y) * fallen * fallen };
      const from = side > 0 ? -0.5 : Math.PI + 0.5;
      const to = side > 0 ? 0.1 : -0.06;
      leaf(at, from + (to - from) * fallen, size0 * (side > 0 ? 1 : 0.9), dead, mix(colors.sprout, colors.dryEdge, fallen));
    }
  };

  const water = seed.y - WATER_ABOVE_SEED * k;
  if (grown <= 0.02) {
    ctx.fillStyle = colors.seed;
    ctx.beginPath();
    ctx.ellipse(seed.x, seed.y - 2.2, 3.4, 2.2, -0.3, 0, TAU);
    ctx.fill();
    fallenLeaves();
    return;
  }
  // La tige prolonge la racine : même vert, même liseré, du départ de la racine jusqu'au haut, effilée.
  // Jamais plus courte que l'eau n'est profonde : même la première pousse sort de la surface.
  const { top, at } = stemCurve(seed, Math.max(stemHeight(grown, k), (WATER_ABOVE_SEED + 6) * k), k);
  // Elle sort de l'eau : la moitié de derrière des ronds sous elle, le voile et la moitié de devant sur elle, là où
  // elle passe la surface.
  let surface = at(0);
  for (let i = 1; i <= 16 && surface.y > water; i++) surface = at(i / 16);
  drawRipples(ctx, surface.x, water, k, colors, true);
  drawStem(ctx, at, style.thickness * 1.9 * rootMaturity(frame.level, frame.growthSteps), colors);
  drawWater(ctx, surface.x, water, k, colors);
  fallenLeaves();

  // Feuilles de la tige, bordées du liseré : pleines, ou qui repoussent avec le temps fait après une période manquée.
  const full = (2 + 10 * clamp((grown - 0.15) / 0.85, 0, 1)) * k;
  const regrown = (2 + 10 * clamp(progress, 0, 1)) * k * (progress > 0 ? 1 : 0);
  const node = at(0.62);
  if (grown > 0.15) {
    const size = fallen > 0 ? regrown : full;
    leaf(node, -0.5, size, colors.sprout, colors.edge);
    leaf(node, Math.PI + 0.5, size * 0.9, colors.sprout, colors.edge);
  }

  // La fleur : rien sans temps dans la période ; un bouton, ouvert à l'objectif, puis ses étapes jusqu'à 4 fois ;
  // ensuite la libellule. Quand la fleur se fane, elle rétrécit ; la libellule garde son état, lu sur le multiple non
  // fané, et s'efface.
  if (flowering) {
    const bloom = frame.bloom * (1 - frame.wither);
    const scale = flowerScale(bloom);
    ctx.save();
    ctx.translate(top.x, top.y);
    ctx.scale(scale, scale);
    drawFlower(ctx, bloom, k, colors);
    ctx.restore();
    const fly = dragonflyPlacement(frame.bloom, top, k);
    if (fly) {
      ctx.globalAlpha = 1 - frame.wither;
      drawDragonfly(ctx, fly.x, fly.y, fly.size, fly.angle, fly, dragonflyLook(colors));
      ctx.globalAlpha = 1;
    }
  }
};

/** Tout le dessin d'un instant, sur un canevas déjà effacé et mis à l'échelle. */
export const drawRoot = (ctx: CanvasRenderingContext2D, model: RootModel, frame: RootFrame, colors: RootColors, style: RootStyle) => {
  if (frame.maxLevel > frame.level + 0.01) {
    drawStructure(ctx, model, frame.maxLevel, frame.growthSteps, style, colors.dry, colors.dryEdge, style.thickness * 0.92, false);
  }
  const vis = drawStructure(ctx, model, frame.level, frame.growthSteps, style, colors.live, colors.edge, style.thickness, true);
  drawRootlets(ctx, model, vis, frame, colors, style.thickness);
  drawSprout(ctx, model, frame, colors, style);
};
