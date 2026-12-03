// Relief du fond de page à pied (lot 261), reconstruit d'après un extrait de carte IGN (Forêt domaniale de l'Espinouse) :
// points cotés, ruisseaux, ravines. Rend la grille des altitudes et ses courbes de niveau, en 1280 × 1024 comme le champ de la voile.
export const W = 1280, H = 1024;
const SX = W / 757, SY = H / 612;
export const STEP = 2;
export const NX = W / STEP + 1, NY = H / STEP + 1;

export function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function makeNoise(seed) {
  const r = rng(seed); const a = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const p = new Uint8Array(512); for (let i = 0; i < 512; i++) p[i] = a[i & 255];
  const g = (h, x, y) => { switch (h & 7) { case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y; case 4: return x; case 5: return -x; case 6: return y; default: return -y; } };
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255, u = f(xf), v = f(yf);
    const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
    const l1 = g(aa, xf, yf) + u * (g(ba, xf - 1, yf) - g(aa, xf, yf));
    const l2 = g(ab, xf, yf - 1) + u * (g(bb, xf - 1, yf - 1) - g(ab, xf, yf - 1));
    return (l1 + v * (l2 - l1)) * 0.7;
  };
}
const fbm = (n, x, y, o = 4) => { let s = 0, a = 1, f = 1, t = 0; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); t += a; a *= 0.5; f *= 2.03; } return s / t; };

// Points cotés lus sur l'extrait (pixels de l'image, altitude), plus quelques repères de bord.
const SPOTS = [[210, 45, 600], [230, 108, 778], [80, 185, 991], [150, 200, 920], [100, 325, 901], [230, 390, 813], [95, 480, 739], [105, 515, 807],
  [345, 560, 527], [250, 540, 620], [440, 272, 627], [470, 110, 602], [485, 160, 674], [510, 190, 638], [570, 180, 550], [690, 165, 445],
  [625, 250, 590], [545, 290, 746], [510, 350, 703], [610, 342, 701], [705, 360, 593], [660, 440, 650], [730, 560, 520], [590, 40, 520],
  [370, 290, 560], [300, 170, 720], [0, 40, 880], [0, 612, 700], [757, 612, 560], [757, 0, 520], [560, 560, 600], [380, 430, 600],
  [280, 250, 760], [20, 380, 950], [600, 470, 690], [330, 380, 640]].map(([x, y, h]) => [x * SX, y * SY, h]);

// Ruisseaux (pixels de l'image), altitude de la source à l'aval.
const STREAMS = [
  { p: [[330, 90], [360, 160], [405, 250], [438, 330], [442, 400], [448, 480], [450, 560], [445, 640]], e: [600, 330] }, // Coustagues, puis du Gros
  { p: [[-20, 250], [120, 265], [250, 300], [360, 345], [438, 372]], e: [760, 372] }, // Cabriol
  { p: [[40, 420], [180, 455], [300, 480], [380, 500], [446, 505]], e: [690, 352] }, // Vialgues
  { p: [[60, 110], [150, 85], [250, 55], [330, 20], [370, -20]], e: [760, 470] }, // Auriols
  { p: [[560, 60], [640, 110], [700, 150], [780, 210]], e: [520, 380] }, // ruisseau de las…
  { p: [[600, 240], [660, 300], [720, 340], [780, 370]], e: [560, 410] }, // la Combe
  { p: [[620, 420], [680, 500], [780, 545]], e: [610, 420] }, // la Devèse
  { p: [[180, 640], [300, 575], [420, 560], [449, 556]], e: [560, 345] }, // les Courtials
];

export function buildRelief({ seed = 7, K = 0.95, gullies = 650, gullyDepth = 38 } = {}) {
  const n1 = makeNoise(seed), n2 = makeNoise(seed + 1), n3 = makeNoise(seed + 2), n4 = makeNoise(seed + 3);
  // Ruisseaux méandrés, rééchantillonnés tous les 8 px, avec leur altitude le long du cours.
  const rivers = STREAMS.map(({ p, e }) => {
    const pts = p.map(([x, y]) => [x * SX, y * SY]);
    const out = [];
    let total = 0; const seg = [];
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); total += l; }
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; const l = seg[i - 1]; const nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
      const k = Math.max(1, Math.round(l / 8));
      for (let s = i === 1 ? 0 : 1; s <= k; s++) {
        const t = s / k, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, d = acc + l * t;
        const m = 55 * fbm(n3, x / 110, y / 110, 3);
        out.push([x + nx * m, y + ny * m, e[0] + (e[1] - e[0]) * (d / total)]);
      }
      acc += l;
    }
    return out;
  });
  const h = new Float32Array(NX * NY);
  const smin = (a, b, k) => { const r = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - r * r * k * 0.25; };
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = i * STEP, y = j * STEP;
    let sw = 0, sh = 0;
    for (const [sx, sy, sv] of SPOTS) { const w = 1 / ((x - sx) ** 2 + (y - sy) ** 2 + 4000); sw += w; sh += w * sv; }
    let base = sh / sw + 70 * fbm(n1, x / 170, y / 170, 4);
    let cone = Infinity;
    for (const r of rivers) for (let k = 1; k < r.length; k++) {
      const [ax, ay, ae] = r[k - 1], [bx, by, be] = r[k];
      const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      let t = ((x - ax) * vx + (y - ay) * vy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
      const c = ae + (be - ae) * t + K * d * (1 + 0.45 * fbm(n2, x / 130, y / 130, 3));
      if (c < cone) cone = c;
    }
    h[j * NX + i] = smin(base, cone, 60);
  }
  // Ravines : lignes de plus grande pente depuis des points tirés au hasard, creusées dans le relief.
  const R = rng(seed + 11);
  const at = (g, x, y) => { const fx = Math.min(Math.max(x / STEP, 0), NX - 1.001), fy = Math.min(Math.max(y / STEP, 0), NY - 1.001); const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j; const k = j * NX + i; return g[k] * (1 - u) * (1 - v) + g[k + 1] * u * (1 - v) + g[k + NX] * (1 - u) * v + g[k + NX + 1] * u * v; };
  const grad = (g, x, y) => [(at(g, x + 2, y) - at(g, x - 2, y)) / 4, (at(g, x, y + 2) - at(g, x, y - 2)) / 4];
  const carve = new Float32Array(NX * NY);
  const traces = [];
  for (let s = 0; s < gullies; s++) {
    let x = R() * W, y = R() * H; const tr = [];
    for (let k = 0; k < 400; k++) {
      const [gx, gy] = grad(h, x, y); const m = Math.hypot(gx, gy); if (m < 0.08) break;
      x -= (gx / m) * 3 + (n4(x / 30, y / 30)) * 0.8; y -= (gy / m) * 3 + (n4(y / 30 + 50, x / 30)) * 0.8;
      if (x < -10 || y < -10 || x > W + 10 || y > H + 10) break;
      tr.push([x, y]);
    }
    if (tr.length < 25) continue;
    traces.push(tr);
    const D = gullyDepth * (0.6 + 0.8 * R());
    for (let k = 0; k < tr.length; k++) {
      const depth = D * Math.min(1, k / (tr.length * 0.35)) * Math.min(1, (tr.length - k) / 12 + 0.3);
      const w = 20 + 18 * Math.min(1, k / tr.length);
      const [px, py] = tr[k]; const r = Math.ceil(w / STEP);
      const ci = Math.round(px / STEP), cj = Math.round(py / STEP);
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const ii = ci + di, jj = cj + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue;
        const d = Math.hypot(ii * STEP - px, jj * STEP - py) / w; if (d >= 1) continue;
        const v = depth * (1 - d) ** 1.6; const q = jj * NX + ii; if (v > carve[q]) carve[q] = v;
      }
    }
  }
  for (let q = 0; q < h.length; q++) { const x = (q % NX) * STEP, y = Math.floor(q / NX) * STEP; h[q] += -carve[q] + 4 * fbm(n4, x / 28, y / 28, 2); }
  // Léger lissage.
  const s2 = new Float32Array(h.length);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { let s = 0, c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; s += h[jj * NX + ii]; c++; } s2[j * NX + i] = s / c; }
  let lo = Infinity, hi = -Infinity; for (const v of s2) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return { h: s2, lo, hi, rivers: rivers.map((r) => r.map(([x, y]) => [x, y])), traces, at: (x, y) => at(s2, x, y), grad: (x, y) => grad(s2, x, y) };
}

// Courbe de niveau par carrés marchants, segments joints en lignes.
export function contour(h, L) {
  L += 1e-4;
  const nbr = new Map();
  const link = (a, b) => { let x = nbr.get(a); if (!x) nbr.set(a, (x = [])); x.push(b); let y = nbr.get(b); if (!y) nbr.set(b, (y = [])); y.push(a); };
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const k = j * NX + i; const a = h[k], b = h[k + 1], c = h[k + NX + 1], d = h[k + NX];
    const code = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0);
    if (code === 0 || code === 15) continue;
    const T = k * 2, R = (k + 1) * 2 + 1, B = (k + NX) * 2, Le = k * 2 + 1;
    const ctr = (a + b + c + d) / 4 > L;
    switch (code) {
      case 1: case 14: link(Le, B); break; case 2: case 13: link(B, R); break; case 3: case 12: link(Le, R); break;
      case 4: case 11: link(T, R); break; case 6: case 9: link(T, B); break; case 7: case 8: link(Le, T); break;
      case 5: if (ctr) { link(Le, T); link(B, R); } else { link(T, R); link(Le, B); } break;
      case 10: if (ctr) { link(T, R); link(Le, B); } else { link(Le, T); link(B, R); } break;
    }
  }
  const pt = (id) => { const k = id >> 1, i = k % NX, j = (k - i) / NX; const h0 = h[k]; const k1 = id & 1 ? k + NX : k + 1; const h1 = h[k1]; const t = (L - h0) / (h1 - h0); return id & 1 ? [i * STEP, (j + t) * STEP] : [(i + t) * STEP, j * STEP]; };
  const seen = new Set(); const lines = [];
  const walk = (start) => { const line = [start]; seen.add(start); let prev = -1, cur = start; for (;;) { const nx = (nbr.get(cur) || []).find((e) => e !== prev && !seen.has(e)); if (nx === undefined) { const back = (nbr.get(cur) || []).includes(start) && line.length > 2; if (back) line.push(start); break; } seen.add(nx); line.push(nx); prev = cur; cur = nx; } return line.map(pt); };
  for (const [id, ns] of nbr) if (ns.length === 1 && !seen.has(id)) lines.push(walk(id));
  for (const [id] of nbr) if (!seen.has(id)) lines.push(walk(id));
  return lines;
}

export const lengthOf = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };
export function chaikin(l, it = 2) { for (let n = 0; n < it; n++) { if (l.length < 3) return l; const o = [l[0]]; for (let i = 0; i < l.length - 1; i++) { const [a, b] = [l[i], l[i + 1]]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(l[l.length - 1]); l = o; } return l; }
export function thin(l, min = 3) { const o = [l[0]]; for (let i = 1; i < l.length - 1; i++) { const p = o[o.length - 1]; if (Math.hypot(l[i][0] - p[0], l[i][1] - p[1]) >= min) o.push(l[i]); } o.push(l[l.length - 1]); return o; }
export const d = (l) => l.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
export function levels(R, step, minLen = 60) { const out = []; for (let L = Math.ceil(R.lo / step) * step; L < R.hi; L += step) for (const l of contour(R.h, L)) { if (lengthOf(l) < minLen) continue; out.push({ L, pts: thin(chaikin(l), 2.5) }); } return out; }
