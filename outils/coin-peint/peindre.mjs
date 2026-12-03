// Coin peint de la bande du Profil (lot 279, maquette N1) : refait les deux images WebP de `src/assets/accueil/`,
// - `coin-peint.webp` : la photo d'en-tête (`entete-accueil.webp`) repeinte façon Monet, touche par touche, à sa taille
//   et dans son cadre, pour être posée comme elle (`background-size: cover`, centrée) : chaque touche tombe sur ce
//   qu'elle repeint, quel que soit le recadrage (téléphone, téléphone tourné, ordinateur). Seule la partie droite et
//   basse est peinte, celle que peut montrer le coin ; le reste est la photo floue, que le fondu du CSS ne montre jamais ;
// - `coin-nenuphars.webp` : feuilles et fleurs de nymphéa, calées sur le coin bas droit de la bande.
// Le fondu dans la photo, sans bord net, et la place sont l'affaire de `WelcomeBanner.css` (`.welcome-pond`) ; aucun
// calcul de peinture au téléphone. Repris de la maquette (`M279Paint.tsx`, branche `maquettes-279`).
//
//   node outils/coin-peint/peindre.mjs                     refait les deux images
//   node outils/coin-peint/peindre.mjs --sortie <dossier>  les écrit ailleurs (essai)
//
// Rendu par le Chrome sans fenêtre du banc (`CHROME=<chemin>` s'il n'est pas à sa place ordinaire), encodé en WebP par
// le navigateur. Tirages au hasard reproductibles : la même photo donne les mêmes images.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from '../banc/lib/cdp.mjs';

const ICI = dirname(fileURLToPath(import.meta.url));
const ACCUEIL = join(ICI, '..', '..', 'src', 'assets', 'accueil');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const SORTIE = resolve(option('--sortie') ?? ACCUEIL);
/** Qualité WebP (sur 100). */
const QUALITE = 82;
const PORT = Number(process.env.COIN_PORT ?? 9452);
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`].find((p) => p && existsSync(p));
if (!CHROME) { console.error('Chrome introuvable : CHROME=<chemin du programme>'); process.exit(2); }

// Script de la page. Unités : pixels de la photo (1079 × 432). La maquette peignait la bande du téléphone (390 × 220),
// où la photo est à l'échelle 220 / 432 : ses tailles de touche sont reprises multipliées par `S`.
const PAGE = `window.__coin = (() => {
  const S = 432 / 220;
  /** Partie peinte : à droite de x0 et sous y0 (pixels de la photo), fondue sur 'FONDU' ; elle couvre le coin de tous les recadrages. */
  const X0 = 470, Y0 = 70, FONDU = 60;
  const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const rgb2hsl = (r, g, b) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  };
  const towards = (h, to, t) => { const d = ((to - h + 540) % 360) - 180; return (h + d * t + 360) % 360; };
  /** Couleur d'une touche : avivée, ombres bleu violet, lumières dorées, un peu de hasard. */
  const brush = (r, g, b, rand) => {
    let [h, s, l] = rgb2hsl(r, g, b);
    s = Math.min(1, s * 1.45 + 0.1);
    l = 0.2 + l * 0.8;
    if (l < 0.42) h = towards(h, 240, 0.35 * (0.42 - l) / 0.22);
    if (l > 0.55) h = towards(h, 48, 0.25);
    h += (rand() - 0.5) * 22;
    l = Math.max(0.12, Math.min(0.93, l + (rand() - 0.5) * 0.1 + 0.04));
    s = Math.max(0, Math.min(1, s + (rand() - 0.5) * 0.15));
    return 'hsl(' + h.toFixed(0) + ' ' + (s * 100).toFixed(0) + '% ' + (l * 100).toFixed(0) + '%)';
  };
  const stroke = (ctx, x, y, ang, len, w, bend, color) => {
    const dx = Math.cos(ang) * len / 2, dy = Math.sin(ang) * len / 2;
    const nx = -Math.sin(ang) * bend, ny = Math.cos(ang) * bend;
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.quadraticCurveTo(x + nx, y + ny, x + dx, y + dy);
    ctx.stroke();
  };
  const toile = (l, h, alpha) => { const c = document.createElement('canvas'); c.width = l; c.height = h; return [c, c.getContext('2d', { alpha, willReadFrequently: true })]; };
  const charger = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('photo illisible')); i.src = src; });

  /** La photo repeinte, à sa taille. */
  const peindre = (img) => {
    const W = img.naturalWidth, H = img.naturalHeight;
    const [sample, sctx] = toile(W, H, false);
    sctx.filter = 'blur(' + (1.2 * S) + 'px)';
    sctx.drawImage(img, 0, 0);
    const data = sctx.getImageData(0, 0, W, H).data;
    const at = (x, y) => {
      const i = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const lum = (x, y) => { const [r, g, b] = at(x, y); return 0.3 * r + 0.59 * g + 0.11 * b; };

    const [canvas, ctx] = toile(W, H, false);
    // Hors de la partie peinte, la photo très floue : jamais montrée, elle pèse peu.
    ctx.filter = 'blur(12px)';
    ctx.drawImage(img, 0, 0);
    // Sous-couche de la partie peinte : la photo floue et avivée, pour qu'aucun vide ne reste entre les touches.
    const [paint, pctx] = toile(W, H, true);
    pctx.filter = 'blur(' + (3 * S) + 'px) saturate(1.6) brightness(1.12)';
    pctx.drawImage(img, 0, 0);
    pctx.filter = 'none';
    pctx.lineCap = 'round';
    const rand = rng(1234);
    const passes = [
      { step: 8, len: [10, 16], w: [5, 7] },
      { step: 5.5, len: [7, 11], w: [3.2, 4.6] },
      { step: 3.6, len: [4, 7], w: [2, 2.8], edges: true },
    ];
    const g2 = 2 * S;
    for (const p of passes) {
      const step = p.step * S;
      const list = [];
      for (let y = Y0 - FONDU - step / 2; y < H + step; y += step) {
        for (let x = X0 - FONDU - step / 2; x < W + step; x += step) list.push([x + (rand() - 0.5) * step, y + (rand() - 0.5) * step]);
      }
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      for (const [x, y] of list) {
        const gx = lum(x + g2, y) - lum(x - g2, y);
        const gy = lum(x, y + g2) - lum(x, y - g2);
        const mag = Math.hypot(gx, gy);
        if (p.edges && mag < 14 && rand() < 0.75) continue;
        const water = y > H * 0.62;
        let ang = mag > 10 ? Math.atan2(gy, gx) + Math.PI / 2 : water ? 0 : (rand() < 0.5 ? 0.2 : -0.2) + (y < H * 0.55 ? Math.PI / 2 * 0.85 : 0);
        if (water) ang = ang * 0.25 + (rand() - 0.5) * 0.25; // l'eau : touches couchées
        ang += (rand() - 0.5) * 0.35;
        const [r, g, b] = at(x, y);
        const len = (p.len[0] + rand() * (p.len[1] - p.len[0])) * S;
        const w = (p.w[0] + rand() * (p.w[1] - p.w[0])) * S;
        pctx.globalAlpha = 0.82 + rand() * 0.18;
        stroke(pctx, x, y, ang, len, w, (rand() - 0.5) * len * 0.35, brush(r, g, b, rand));
      }
    }
    // Éclats de lumière : petites touches claires et chaudes sur l'eau et les cimes.
    for (let k = 0; k < 90; k++) {
      const x = X0 + rand() * (W - X0);
      const y = Y0 + rand() * (H - Y0);
      if (lum(x, y) < 120) continue;
      pctx.globalAlpha = 0.6;
      stroke(pctx, x, y, (rand() - 0.5) * 0.4, (3 + rand() * 4) * S, (1.2 + rand() * 0.6) * S, S, 'hsl(' + (48 + rand() * 15) + ' 90% ' + (74 + rand() * 12) + '%)');
    }
    pctx.globalAlpha = 1;
    // Fondu du bord de la partie peinte (à gauche et en haut), puis posée sur le fond.
    pctx.globalCompositeOperation = 'destination-in';
    for (const [x0, y0, x1, y1] of [[X0 - FONDU, 0, X0, 0], [0, Y0 - FONDU, 0, Y0]]) {
      const g = pctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, '#000');
      pctx.fillStyle = g;
      pctx.fillRect(0, 0, W, H);
    }
    ctx.filter = 'none';
    ctx.drawImage(paint, 0, 0);
    return canvas;
  };

  /** Feuilles et fleurs de nymphéa, dans une boîte de 150 × 50 px de la bande, calée sur le coin bas droit, à l'échelle 'E'. */
  const nenuphars = (E) => {
    const [canvas, ctx] = toile(150 * E, 50 * E, true);
    ctx.scale(E, E);
    ctx.lineCap = 'round';
    const rand = rng(4321);
    // Feuilles : centre et rayon, depuis le coin haut gauche de la boîte (maquette N1, à 390 px de large).
    for (const [cx, cy, r] of [[60, 42, 9], [124, 34, 8], [136, 16, 6], [42, 45, 5]]) {
      for (let k = 0; k < r * 7; k++) {
        const a = rand() * Math.PI * 2;
        if (Math.abs(((a - 0.35 + Math.PI) % (2 * Math.PI)) - Math.PI) < 0.22) continue; // l'encoche de la feuille
        const rr = Math.sqrt(rand()) * r;
        ctx.globalAlpha = 0.92;
        stroke(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.42, (rand() - 0.5) * 0.5, 4 + rand() * 4, 2.4, 0.8, 'hsl(' + (95 + rand() * 45) + ' ' + (50 + rand() * 25) + '% ' + (30 + rand() * 26) + '%)');
      }
    }
    // Fleurs roses, posées sur deux feuilles.
    for (const [cx, cy] of [[124, 31], [60, 39]]) {
      for (let k = 0; k < 10; k++) {
        ctx.globalAlpha = 0.95;
        stroke(ctx, cx + (rand() - 0.5) * 6, cy + (rand() - 0.5) * 3, -Math.PI / 2 + (rand() - 0.5) * 1.6, 3.5, 2, 0.5, 'hsl(' + (335 + rand() * 20) + ' 80% ' + (72 + rand() * 14) + '%)');
      }
    }
    return canvas;
  };

  return {
    async faire(photo, qualite) {
      const img = await charger(photo);
      return {
        peint: peindre(img).toDataURL('image/webp', qualite / 100),
        nenuphars: nenuphars(3).toDataURL('image/webp', qualite / 100),
      };
    },
  };
})(); 'ok'`;

const profil = process.env.COIN_PROFIL ?? join(tmpdir(), 'tracker-banc', 'coin-profil');
rmSync(profil, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
mkdirSync(profil, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profil}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const arreter = () => {
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* déjà fini */ } }
  else chrome.kill();
};
const pret = async (url) => { for (let k = 0; k < 60; k++) { try { if ((await fetch(url)).ok) return true; } catch { /* pas encore */ } await new Promise((r) => setTimeout(r, 500)); } return false; };

let code = 1;
try {
  if (!(await pret(`http://127.0.0.1:${PORT}/json/version`))) throw new Error('Chrome sans fenêtre absent');
  const page = await connect({ port: PORT });
  if ((await page.evaluate(PAGE)) !== 'ok') throw new Error('script de la page refusé');
  const photo = `data:image/webp;base64,${readFileSync(join(ACCUEIL, 'entete-accueil.webp')).toString('base64')}`;
  const images = await page.evaluate(`window.__coin.faire(${JSON.stringify(photo)}, ${QUALITE})`);
  mkdirSync(SORTIE, { recursive: true });
  for (const [nom, url] of [['coin-peint.webp', images?.peint], ['coin-nenuphars.webp', images?.nenuphars]]) {
    if (!url?.startsWith('data:image/webp')) throw new Error(`${nom} : le navigateur n'a pas encodé de WebP`);
    const octets = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    writeFileSync(join(SORTIE, nom), octets);
    console.log(`${nom} : ${Math.round(octets.length / 1024)} Ko`);
  }
  await page.close();
  code = 0;
} catch (err) {
  console.error(err.message);
} finally {
  arreter();
}
process.exit(code);
