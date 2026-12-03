// Fond de page à pied (lot 261, choix du 03/12 : « spectre ») : écrit `outils/champ/apied-clair.svg` et
// `apied-sombre.svg`, sources des images WebP que fait `outils/champ/rendre.mjs`.
//
//   node outils/champ/apied/dessiner.mjs        refait les deux SVG (une demi-minute : le relief se calcule d'abord)
//
// Le relief (`relief.mjs`) est reconstruit d'après un extrait de carte IGN de l'utilisateur (Forêt domaniale de
// l'Espinouse) : points cotés, ruisseaux, ravines. Ses courbes de niveau tous les 20 m sont tracées en tirets
// irréguliers, colorées du fond des vallées aux sommets par la palette de vitesse de l'application
// (`core/speedGradient.ts`, prolongée d'un violet), cousines des traînées de la voile. Chaque altitude prend sa place
// dans la longueur totale des courbes plutôt que dans la plage des altitudes : toute la palette se voit.
import { writeFileSync } from 'node:fs';
import { buildRelief, levels, d, lengthOf, W, H } from './relief.mjs';

const SORTIE = new URL('../', import.meta.url);
/** Fond de la page par thème, celui de `rendre.mjs` (`--bg` de `tokens.css`). */
const THEMES = { clair: '#eaeff3', sombre: '#12161b' };
/** Palette du bas vers le haut, par thème (plus lumineuse de nuit). */
const SPECTRE = {
  clair: ['#1e88e5', '#00acc1', '#43a047', '#c0ca33', '#fb8c00', '#e53935', '#8e24aa'],
  sombre: ['#42a5f5', '#26c6da', '#66bb6a', '#d4e157', '#ffa726', '#ef5350', '#ba68c8'],
};

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
const ramp = (stops, t) => { t = Math.max(0, Math.min(1, t)) * (stops.length - 1); const i = Math.min(Math.floor(t), stops.length - 2); return mix(stops[i], stops[i + 1], t - i); };

const r = buildRelief();
const C20 = levels(r, 20);

// Rang de chaque altitude dans la longueur totale des courbes.
const lenBy = new Map();
for (const k of C20) lenBy.set(k.L, (lenBy.get(k.L) ?? 0) + lengthOf(k.pts));
const tot = [...lenBy.values()].reduce((a, b) => a + b, 0);
const rank = new Map();
let acc = 0;
for (const L of [...lenBy.keys()].sort((a, b) => a - b)) { const l = lenBy.get(L); rank.set(L, (acc + l / 2) / tot); acc += l; }

for (const [theme, fond] of Object.entries(THEMES)) {
  let b = '<g fill="none" stroke-linecap="round">';
  C20.forEach((k, n) => {
    const opacite = (0.6 + 0.3 * ((n * 0.618) % 1)).toFixed(2);
    b += `<path d="${d(k.pts)}" stroke="${ramp(SPECTRE[theme], rank.get(k.L))}" stroke-width="1.7" stroke-opacity="${opacite}" stroke-dasharray="${14 + (n % 5) * 3} ${7 + (n % 3) * 2}" stroke-dashoffset="${(n * 37) % 50}"/>`;
  });
  b += '</g>';
  const texte = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${fond}"/>${b}</svg>`;
  writeFileSync(new URL(`apied-${theme}.svg`, SORTIE), texte);
  console.log(`apied-${theme}.svg : ${C20.length} courbes, ${Math.round(texte.length / 1024)} Ko`);
}
