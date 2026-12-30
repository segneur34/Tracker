# 388 · Prototype de l'étude (30/12)

Code jetable, gardé pour les lots du n° 388 seulement ; aucune coordonnée réelle. À supprimer avec la fiche.

## lib.ts
```ts
import { readFileSync, readdirSync } from 'node:fs';
import { parseGpx } from '@/core/gpxParser';
import { planeProjection } from '@/core/geo';
import { buildCumulativeTrack, thresholdActivityMask } from '@/core/sessionStats';
import { getSportProfile } from '@/core/sportProfiles';
import { analysisTrack } from '@/library/summary';
import { applyTerrainElevation } from '@/land/terrainElevation';
import { smoothElevation } from '@/core/elevation';
import type { TrackPoint } from '@/core/types';

export const DIR = process.env.ETUDE_DIR + '/';
export const STEP = 10;
export interface Raw { x: Float64Array; y: Float64Array; t: Float64Array; mv: Float64Array; d: Float64Array; }
export interface Outing {
  n: number; id: string; sport: string; act: string; fam: 'pied' | 'velo'; kind: 'libre' | 'fractionne'; startMs: number; endMs: number; km: number;
  raw: Raw; gx: Float64Array; gy: Float64Array; gt: Float64Array; gmv: Float64Array; gz: Float64Array; ghr: Float64Array; hx: Float64Array; hy: Float64Array; N: number;
  latlon: Float64Array; segs: number; track: TrackPoint[];
}
let plane: ReturnType<typeof planeProjection> | null = null;
const lerp = (xs: Float64Array | number[], ys: ArrayLike<number>, x: number, k: number) => {
  const a = xs[k], b = xs[k + 1]; return b > a ? ys[k] + ((ys[k + 1] - ys[k]) * (x - a)) / (b - a) : ys[k];
};
export const build = (n: number, id: string, rec: any, text: string, opt: { every?: number } = {}): Outing => {
  let { rawPoints } = parseGpx(text);
  if (opt.every) { let last = -1e18; rawPoints = rawPoints.filter((p) => { const t = p.rawTimeMs!; if (p.segmentStart || t - last >= opt.every! * 1000 - 1) { last = t; return true; } return false; }); }
  const sport = rec.sport;
  let track = analysisTrack(rawPoints, sport);
  const { cumDist } = buildCumulativeTrack(track);
  if (rec.terrainElevation) track = applyTerrainElevation(track, cumDist, rec.terrainElevation).track;
  const profile = getSportProfile(sport);
  const mask = thresholdActivityMask(track, profile, 0);
  const z = smoothElevation(track, rec.terrainElevation ? 5 : 35);
  plane ??= planeProjection(track[0].lat, track[0]);
  const m = track.length;
  const raw: Raw = { x: new Float64Array(m), y: new Float64Array(m), t: new Float64Array(m), mv: new Float64Array(m), d: Float64Array.from(cumDist) };
  let mv = 0;
  for (let i = 0; i < m; i++) {
    const q = plane.to(track[i]); raw.x[i] = q.x; raw.y[i] = q.y; raw.t[i] = track[i].timeMs / 1000;
    if (i > 0 && mask[i] && !track[i].segmentStart) mv += raw.t[i] - raw.t[i - 1];
    raw.mv[i] = mv;
  }
  const L = raw.d[m - 1]; const N = Math.floor(L / STEP) + 1;
  const g = () => new Float64Array(N);
  const [gx, gy, gt, gmv, gz, ghr, hx, hy] = [g(), g(), g(), g(), g(), g(), g(), g()];
  let k = 0;
  for (let i = 0; i < N; i++) {
    const d = i * STEP; while (k < m - 2 && raw.d[k + 1] < d) k++;
    gx[i] = lerp(raw.d, raw.x, d, k); gy[i] = lerp(raw.d, raw.y, d, k); gt[i] = lerp(raw.d, raw.t, d, k); gmv[i] = lerp(raw.d, raw.mv, d, k); gz[i] = lerp(raw.d, z, d, k);
    ghr[i] = track[k].hr ?? NaN;
  }
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2); const dx = gx[b] - gx[a], dy = gy[b] - gy[a], h = Math.hypot(dx, dy) || 1; hx[i] = dx / h; hy[i] = dy / h;
  }
  const ll = new Float64Array(2 * m); track.forEach((p, i) => { ll[2 * i] = p.lat; ll[2 * i + 1] = p.lon; });
  return { n, id, sport, act: rec.activityId ?? sport, fam: sport === 'cycling' ? 'velo' : 'pied', kind: /run-/.test(sport) ? 'fractionne' : 'libre', startMs: track[0].timeMs, endMs: track[m - 1].timeMs, km: L / 1000, raw, gx, gy, gt, gmv, gz, ghr, hx, hy, N, latlon: ll, segs: track.filter((p) => p.segmentStart).length + 1, track };
};
export const records = () => readdirSync(DIR + 'data').filter((f) => f.endsWith('.json')).sort().map((f) => ({ id: f.slice(0, 16), rec: JSON.parse(readFileSync(DIR + 'data/' + f, 'utf8')), gpx: () => readFileSync(DIR + 'data/' + f.replace('.json', '.gpx'), 'utf8') }));
/** Sorties d'au moins 500 m, sans celle qui recouvre le temps d'une autre (deux appareils, deux fichiers). */
export const loadAll = (opt = {}): Outing[] => {
  const all = records().map((r, i) => build(i, r.id, r.rec, r.gpx(), opt)).filter((o) => o.km >= 0.5);
  return all;
};
export interface Run { i0: number; i1: number; j0: number; j1: number; map: Int32Array; }
export interface MatchOpt { tol: number; gap: number; cos: number; }
export const MATCH: MatchOpt = { tol: 25, gap: 5, cos: 0.5 };
const gridOf = (o: Outing, cell: number) => { const m = new Map<number, number[]>(); for (let j = 0; j < o.N; j++) { const k = Math.floor(o.gx[j] / cell) * 1e6 + Math.floor(o.gy[j] / cell); const a = m.get(k); if (a) a.push(j); else m.set(k, [j]); } return m; };
const cache = new WeakMap<Outing, Map<number, Map<number, number[]>>>();
const grid = (o: Outing, cell: number) => { let c = cache.get(o); if (!c) cache.set(o, (c = new Map())); let g = c.get(cell); if (!g) c.set(cell, (g = gridOf(o, cell))); return g; };
/** Morceaux de A refaits par B dans le même sens et dans l'ordre. */
export const runs = (A: Outing, B: Outing, { tol, gap, cos }: MatchOpt = MATCH, minCells = 10): Run[] => {
  const g = grid(B, tol); const out: Run[] = []; const self = A === B;
  const seen = new Set<number>();
  const ok = (i: number, j: number) => Math.hypot(A.gx[i] - B.gx[j], A.gy[i] - B.gy[j]) <= tol && A.hx[i] * B.hx[j] + A.hy[i] * B.hy[j] >= cos;
  const cand = (i: number) => { const cx = Math.floor(A.gx[i] / tol), cy = Math.floor(A.gy[i] / tol); const r: number[] = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of g.get((cx + a) * 1e6 + cy + b) ?? []) if ((!self || j > i + 20) && ok(i, j)) r.push(j); return r.sort((a, b) => Math.hypot(A.gx[i] - B.gx[a], A.gy[i] - B.gy[a]) - Math.hypot(A.gx[i] - B.gx[b], A.gy[i] - B.gy[b])); };
  for (let i = 0; i < A.N; i++) for (const j of cand(i)) {
    if (seen.has(i * 1e5 + j)) continue;
    const pairs: [number, number][] = [[i, j]]; let ci = i, cj = j, miss = 0, gi = i, gj = j;
    while (ci + 1 < A.N) {
      ci++; let best = -1, bd = tol + 1e-9; const far = miss > 0 ? 3 + miss * 2 : 3;
      for (let q = gj; q <= Math.min(B.N - 1, gj + far); q++) { if (A.hx[ci] * B.hx[q] + A.hy[ci] * B.hy[q] < cos) continue; const d = Math.hypot(A.gx[ci] - B.gx[q], A.gy[ci] - B.gy[q]); if (d < bd) { bd = d; best = q; } }
      if (best < 0) { if (++miss > gap) break; continue; }
      miss = 0; gi = ci; gj = best; cj = best; pairs.push([ci, best]);
    }
    for (const [p, q] of pairs) for (let e = -5; e <= 5; e++) seen.add(p * 1e5 + q + e);
    if (gi - i >= minCells && cj - j >= minCells * 0.7) { const map = new Int32Array(gi - i + 1).fill(-1); for (const [p, q] of pairs) map[p - i] = q; let l = map[0]; for (let k = 0; k < map.length; k++) { if (map[k] < 0) map[k] = l; else l = map[k]; } out.push({ i0: i, i1: gi, j0: j, j1: cj, map }); }
  }
  // Doublons d'un même passage : un morceau contenu dans un plus long, décalé de moins de 5 pas.
  out.sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0)); const kept: Run[] = [];
  for (const r of out) if (!kept.some((k) => { const m = Math.max(r.i0, k.i0), e = Math.min(r.i1, k.i1); return e - m > 0.5 * (r.i1 - r.i0) && Math.abs(r.map[((m + e) >> 1) - r.i0] - k.map[((m + e) >> 1) - k.i0]) < 8; })) kept.push(r);
  return kept.sort((a, b) => a.i0 - b.i0);
};
/** Franchissement d'une porte (point, sens) par la trace brute, près du pas j : heure, temps en mouvement, écart sur le côté. */
export const gate = (px: number, py: number, hx: number, hy: number, B: Outing, j: number, latMax = 40): { t: number; mv: number; lat: number } | null => {
  const { raw } = B; const d0 = j * STEP; let lo = 0, hi = raw.d.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (raw.d[m] < d0 - 40) lo = m + 1; else hi = m; }
  let best: { t: number; mv: number; lat: number; e: number } | null = null;
  for (let k = Math.max(1, lo); k < raw.d.length && raw.d[k - 1] <= d0 + 40; k++) {
    const a = (raw.x[k - 1] - px) * hx + (raw.y[k - 1] - py) * hy, b = (raw.x[k] - px) * hx + (raw.y[k] - py) * hy;
    if (!(a < 0 && b >= 0)) continue; const f = -a / (b - a);
    const x = raw.x[k - 1] + f * (raw.x[k] - raw.x[k - 1]), y = raw.y[k - 1] + f * (raw.y[k] - raw.y[k - 1]); const lat = Math.hypot(x - px, y - py); if (lat > latMax) continue;
    const e = Math.abs(raw.d[k - 1] + f * (raw.d[k] - raw.d[k - 1]) - d0) + lat;
    if (!best || e < best.e) best = { t: raw.t[k - 1] + f * (raw.t[k] - raw.t[k - 1]), mv: raw.mv[k - 1] + f * (raw.mv[k] - raw.mv[k - 1]), lat, e };
  }
  return best;
};
export const quant = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
export const mmss = (s: number) => { const r = Math.round(s); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; };

```

## sect.ts
```ts
import { runs, gate, type Outing, type Run, type MatchOpt, MATCH } from './lib';
export interface Section { i0: number; i1: number; who: number[]; runs: Run[] }
/** Couverture de la base par B : le passage retenu (le plus long) à chaque pas, et le nombre de passages. */
export const cover = (A: Outing, B: Outing, opt: MatchOpt = MATCH, minCells = 20) => {
  const rs = runs(A, B, opt, minCells); const pick: (Run | null)[] = new Array(A.N).fill(null); const n = new Uint8Array(A.N);
  for (const r of [...rs].sort((a, b) => (b.i1 - b.i0) - (a.i1 - a.i0))) for (let i = r.i0; i <= r.i1; i++) { n[i]++; pick[i] ??= r; }
  return { rs, pick, n };
};
/** Sections de la base : suites de pas où les mêmes sorties, dans le même passage, sont là. mode 'toutes' ou 'une' (au moins une autre). */
export const sections = (A: Outing, others: Outing[], mode: 'toutes' | 'une', opt: MatchOpt = MATCH, minM = 300): Section[] => {
  const C = others.map((b) => cover(A, b, opt)); const out: Section[] = []; let cur: Section | null = null;
  const close = () => { if (cur && (cur.i1 - cur.i0) * 10 >= minM) out.push(cur); cur = null; };
  for (let i = 0; i < A.N; i++) {
    const rs = C.map((c) => c.pick[i]); const who = rs.flatMap((r, k) => (r ? [k] : []));
    if (mode === 'toutes' ? who.length < others.length : who.length < 1) { close(); continue; }
    const same: boolean = cur !== null && (cur as Section).who.length === who.length && who.every((w, q) => (cur as Section).who[q] === w && (cur as Section).runs[q] === rs[w]);
    if (!same) { close(); cur = { i0: i, i1: i, who, runs: who.map((w) => rs[w]!) }; } else cur!.i1 = i;
  }
  close(); return out;
};
export const timesOf = (A: Outing, s: { i0: number; i1: number }, B: Outing, r: Run | null) => {
  const at = (i: number) => gate(A.gx[i], A.gy[i], A.hx[i], A.hy[i], B, r ? r.map[i - r.i0] : i);
  const a = at(s.i0), b = at(s.i1); return a && b && b.t > a.t ? { clock: b.t - a.t, moving: b.mv - a.mv, lat: Math.max(a.lat, b.lat) } : null;
};
/** Bouts reculés vers l'intérieur (10 m à la fois, 100 m au plus) jusqu'à ce que toutes les sorties franchissent les deux portes. */
export const tighten = (A: Outing, o: Outing[], s: Section, max = 10): { i0: number; i1: number; t: ({ clock: number; moving: number; lat: number } | null)[] } | null => {
  const all = [{ B: A, r: null as Run | null }, ...s.who.map((w, q) => ({ B: o[w], r: s.runs[q] }))];
  const at = (i: number, x: { B: Outing; r: Run | null }) => gate(A.gx[i], A.gy[i], A.hx[i], A.hy[i], x.B, x.r ? x.r.map[i - x.r.i0] : i);
  let i0 = -1, i1 = -1; for (let e = 0; e <= max; e++) if (all.every((x) => at(s.i0 + e, x))) { i0 = s.i0 + e; break; } for (let e = 0; e <= max; e++) if (all.every((x) => at(s.i1 - e, x))) { i1 = s.i1 - e; break; }
  if (i0 < 0 || i1 < 0 || i1 <= i0) return null;
  const t = all.map((x) => { const a = at(i0, x)!, b = at(i1, x)!; return { clock: b.t - a.t, moving: b.mv - a.mv, lat: Math.max(a.lat, b.lat) }; });
  return { i0, i1, t: [t[0], ...o.map((_, k) => { const q = s.who.indexOf(k); return q < 0 ? null : t[q + 1]; })] };
};

```

## m4.ts
```ts
import { loadAll, runs, gate, mmss, quant, MATCH, type Outing, type Run } from './lib';
const all = loadAll().filter((o) => o.id !== '2026-11-06_16-57');
const R = new Map<string, Run[]>(); for (const a of all) for (const b of all) if (a !== b && a.fam === b.fam) R.set(a.n + '|' + b.n, runs(a, b, MATCH, 10));
const climbs = (o: Outing, rise: number, minCells: number) => {
  const z = Array.from(o.gz, (_, i) => { let s = 0; for (let e = -3; e <= 3; e++) s += o.gz[Math.min(o.N - 1, Math.max(0, i + e))]; return s / 7; });
  const out: { lo: number; hi: number; up: number }[] = []; let lo = 0, hi = 0;
  for (let i = 1; i < z.length; i++) { if (z[i] > z[hi]) hi = i; if (z[hi] - z[i] > 5 || i === z.length - 1) { if (z[hi] - z[lo] >= rise && hi - lo >= minCells) out.push({ lo, hi, up: z[hi] - z[lo] }); lo = hi = i; } else if (z[i] < z[lo]) { lo = i; hi = i; } }
  return out;
};
for (const [fam, rise] of [['pied', 20], ['pied', 10], ['velo', 20], ['velo', 10]] as const) for (const slack of [2, 5]) {
  const S = all.filter((o) => o.fam === fam); let nc = 0;
  const cand = S.flatMap((A) => climbs(A, rise, 20).map((c) => { nc++; const pass = [{ o: A, s: A.gt[c.hi] - A.gt[c.lo], mv: A.gmv[c.hi] - A.gmv[c.lo] }];
    for (const B of S) if (B !== A) for (const r of R.get(A.n + '|' + B.n)!) if (r.i0 <= c.lo + slack && r.i1 >= c.hi - slack) { const lo = Math.max(c.lo, r.i0), hi = Math.min(c.hi, r.i1); const a = gate(A.gx[lo], A.gy[lo], A.hx[lo], A.hy[lo], B, r.map[lo - r.i0]), b = gate(A.gx[hi], A.gy[hi], A.hx[hi], A.hy[hi], B, r.map[hi - r.i0]); if (a && b) pass.push({ o: B, s: b.t - a.t, mv: b.mv - a.mv }); }
    return { A, ...c, pass, outs: new Set(pass.map((p) => p.o.n)).size }; }));
  cand.sort((a, b) => b.outs * b.up - a.outs * a.up); const kept: typeof cand = [];
  for (const c of cand) { const dup = kept.some((k) => { let n = 0; if (k.A === c.A) n = Math.max(0, Math.min(k.hi, c.hi) - Math.max(k.lo, c.lo)); else for (const r of R.get(c.A.n + '|' + k.A.n)!) for (let i = Math.max(r.i0, c.lo); i <= Math.min(r.i1, c.hi); i++) { const j = r.map[i - r.i0]; if (j >= k.lo && j <= k.hi) n++; } return n > 0.5 * Math.min(c.hi - c.lo, k.hi - k.lo); }); if (!dup) kept.push(c); }
  const ge = (n: number) => kept.filter((c) => c.outs >= n).length;
  console.log(`\n${fam}, montée >=${rise} m, bouts à ${slack * 10} m : ${nc} montées relevées, ${kept.length} distinctes ; sorties >=2 : ${ge(2)}, >=3 : ${ge(3)}, >=4 : ${ge(4)}, >=5 : ${ge(5)}`);
  if (slack === 2) for (const c of kept.filter((c) => c.outs >= 2)) console.log(`  ${(c.hi - c.lo) * 10} m, +${Math.round(c.up)} m, ${Math.round(c.up / (c.hi - c.lo) * 10)} % :`, c.pass.sort((a, b) => a.o.startMs - b.o.startMs).map((p) => `${p.o.id.slice(5, 10)} ${mmss(p.s)}${p.s - p.mv > 5 ? ` (arrêts ${Math.round(p.s - p.mv)} s)` : ''}`).join(' · '));
}

```
