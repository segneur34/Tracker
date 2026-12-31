// Banc de test : carte de toutes les sorties (lot 345), page `/carte`.
// Usage : node carte-sorties.mjs <port> [<dossier des captures>] [--sessions N] [--zone | --semblables]
// Sur un profil neuf ; tuiles fausses (`lib/tuiles.mjs`), le reste bloqué. Le script range dans la mémoire du
// navigateur 303 sorties synthétiques (N + 3 avec `--sessions`) avec leur fiche : cinq familles, quatre endroits
// nommés (« Baie des Pins » en tête, trois traces qui passent au même point), une longue sortie à vélo qui part de l'un
// et finit dans l'autre, trois séances de muscu sans trace. Il laisse l'application refaire les résumés, puis :
//  1. ordinateur (1440 × 900), rien de gardé, seul (temps de lecture) : l'endroit de la dernière sortie, le compteur de
//     lecture qui avance puis disparaît, les nombres par famille et par endroit ;
//  2. en parallèle, un onglet par cas sur la même mémoire, que personne ne change :
//     - familles éteintes et rallumées, périodes ; « Tout voir » et ses anneaux ; un anneau mène à son endroit ; toucher
//       au point commun : la fiche, « 1 sur 3 », les flèches, « Ouvrir la sortie », le retour au même cadrage avec la même
//       fiche ; Échap ferme la fiche ; « Les voir » et son retour ;
//     - rien ne déborde de 1000 à 3440 px de large, sur un écran bas, au téléphone (360 et 390 px, tourné), en sombre et
//       en économe ; au téléphone, la ligne des sorties sans trace dans « Tout voir » seulement, sans rien recouvrir ;
//     - un document gardé abîmé (`Cache.match` détourné dans cet onglet) est relu ;
//     - « Planifier ici » (élément 397), à 1440 et 360 px, position permise et ailleurs : Planifier s'ouvre au même centre
//       et au même zoom, adresse nettoyée, et y reste ; retours ; l'itinéraire en cours est gardé, rechargement compris ;
//       sans vue demandée, ou absurde, la carte se centre sur la position comme avant ;
//  3. seul de nouveau : une session renommée, puis supprimée depuis sa bibliothèque, suit sans relancer l'application ;
//     relance sans relire un GPX ; redessin, processeur ralenti six fois.
// Pendant la mise en place, dans deux contextes neufs : des mémoires presque vides (aucune sortie, une seule, trois sans
// trace) et le fond satellite retenu pour cette carte seule ; un enregistrement en cours après une relance, où les traces
// gardées se montrent et les GPX qui manquent attendent. Dans un troisième (lot 371), neuf endroits à 10 ou 30 km les uns
// des autres : aux zooms 10, 9 et 6, à l'ordinateur et au téléphone, aucun anneau n'en touche un autre ni son nom, leurs
// nombres font le compteur, et toucher un anneau fondu rapproche et le sépare. Dans deux autres (lot 373), soixante
// sorties : la zone à la souris, à l'ordinateur, et au doigt, au téléphone. Carré et rond au point commun, nombre du
// bouton = lignes = traces ; un trait trop court, un pincement, un trait repris par le système n'en posent pas et la
// carte n'est jamais bloquée ; la page de liste que le bouton ouvre (lot 378) : onglets, tris, filtres dits, analyse et
// retour au même défilement, rechargement, retour à la carte ; puis, par « Voir sur la carte », la petite liste : filtre
// et double tri, retour d'une analyse à la même liste ; Échap et retour d'Android dans l'ordre ; rien ne déborde de 320
// à 3440 px. Dans deux autres encore (lot 374), les sorties
// semblables, au clic droit et à l'appui long : une boucle à l'endroit, à l'envers, partie d'ailleurs et à vélo, sans
// celle faite deux fois, sa moitié ni la même en wing ; le menu, son bouton dans la fiche, le relâcher, le retour d'une
// analyse. `--zone` ne joue que ces quatre-là, `--semblables` que les deux dernières (une minute).
// Les cas en parallèle sont affichés dans l'ordre, une fois tous finis. Les durées sont en secondes (le masque commun
// `N ms` les effacerait) et changent d'un passage à l'autre.
import { readFileSync } from 'node:fs';
import { BASE, connect } from './lib/cdp.mjs';
import { BLOCKED_EXCEPT_TILES, fakeTiles } from './lib/tuiles.mjs';

const args = process.argv.slice(2);
const sessionsAt = args.indexOf('--sessions');
const COUNT = sessionsAt >= 0 ? Number(args.splice(sessionsAt, 2)[1]) : 300;
const zoneAt = args.indexOf('--zone');
const ZONE_ONLY = zoneAt >= 0 && args.splice(zoneAt, 1).length > 0;
const similarAt = args.indexOf('--semblables');
const SIMILAR_ONLY = similarAt >= 0 && args.splice(similarAt, 1).length > 0;
const [port, shotDir] = args;
if (!port || !Number.isInteger(COUNT) || COUNT < 20) {
  console.error('Usage : node carte-sorties.mjs <port> [<dossier des captures>] [--sessions N] [--zone | --semblables]');
  process.exit(1);
}

const seconds = (ms, decimals = 2) => (ms == null ? '(absent)' : `${(ms / 1000).toFixed(decimals).replace('.', ',')} s`);
const begunAt = Date.now();
const phase = (name) => process.stderr.write(`[carte-sorties] ${name} : ${seconds(Date.now() - begunAt)}\n`);

// --- Sorties synthétiques ---
const CALC_VERSION = Number(/SUMMARY_CALC_VERSION = (\d+)/.exec(readFileSync(new URL('../../src/library/record.ts', import.meta.url), 'utf8'))[1]);
const R = 6_371_000;
const PLACES = [
  { name: 'Baie des Pins', lat: 43.52, lon: 3.93, share: 0.71 },
  { name: 'Val Clair', lat: 43.75, lon: 4.05, share: 0.21 },
  { name: 'Île Ronde', lat: 43.38, lon: 3.6, share: 0.05 },
  { name: 'Hautes Terres', lat: 43.6, lon: 4.4, share: 0.03 },
];
/** Position à (est, nord) mètres d'un lieu. */
const at = (place, east, north) => ({
  lat: place.lat + (north / R) * (180 / Math.PI),
  lon: place.lon + (east / (R * Math.cos((place.lat * Math.PI) / 180))) * (180 / Math.PI),
});
const noise = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
/** Tracé de chaque famille en mètres autour du lieu : bords de voile au sud, boucles à pied, grands tours à vélo, passages de surf, piste. */
const SHAPES = {
  voile: { sport: 'wingfoil', speed: 8, path: (i) => {
    const points = [[0, 0]];
    let north = -200;
    for (let k = 0; k < 9; k++) {
      north -= 150 + 250 * noise(i, k);
      points.push([(k % 2 ? 1 : -1) * (500 + 1500 * noise(i, k + 20)), north]);
    }
    return [...points, [0, 0]];
  } },
  course: { sport: 'running', speed: 3, path: (i) => Array.from({ length: 41 }, (_, k) => {
    const a = (2 * Math.PI * k) / 40;
    const r = 500 + 700 * noise(i, 1);
    return [r * Math.sin(a) * (1.2 + 0.3 * Math.sin(3 * a + i)), 50 + r * (1 - Math.cos(a)) * 0.6 * (1 + 0.3 * Math.sin(2 * a + i))];
  }) },
  velo: { sport: 'cycling', speed: 8, path: (i) => Array.from({ length: 61 }, (_, k) => {
    const a = (2 * Math.PI * k) / 60;
    const r = 1600 + 200 * (i % 6);
    return [r * Math.sin(a) * 1.7, 900 + r * (1 - Math.cos(a)) * 0.7 + 150 * Math.sin(5 * a)];
  }) },
  surf: { sport: 'surf', speed: 4, path: (i) => Array.from({ length: 24 }, (_, k) => [2500 + 25 * k + 30 * noise(i, k), k % 2 ? -350 : -80]) },
  fractionne: { sport: 'run-intervals', speed: 4, path: (i) => Array.from({ length: 121 }, (_, k) => {
    const a = (2 * Math.PI * k) / 20;
    return [900 + 65 * Math.cos(a) + i % 3, 300 + 40 * Math.sin(a)];
  }) },
};
const FAMILIES = [['voile', 0.28], ['course', 0.38], ['velo', 0.2], ['surf', 0.07], ['fractionne', 0.07]];
const picked = (list, x) => { let sum = 0; for (const [value, share] of list) { sum += share; if (x < sum) return value; } return list.at(-1)[0]; };
const DAY = 86_400_000;
/** La dernière sortie est d'il y a une heure ; les autres reculent, une et demie par jour. */
const NOW = Date.now();

const sessions = [];
for (let i = 0; i < COUNT; i++) {
  // Les trois premières, à voile, passent par le même point, à l'écart des autres ; la quatrième va d'un endroit à l'autre.
  const place = i < 4 ? PLACES[0] : PLACES[picked(PLACES.map((p, k) => [k, p.share]), noise(i, 99))];
  const family = i < 3 ? 'voile' : i === 3 ? 'velo' : picked(FAMILIES, noise(i, 77));
  const { sport, speed, path } = SHAPES[family];
  const vertices = i < 3 ? [[0, 0], [-1800, -4000 - 100 * i], [-1500, -4300], [-1200, -4000 - 100 * i], [0, 0]]
    : i === 3 ? [[0, 0], [3000, 9000], [9000, 20_000], [9500, 25_000]] : path(i);
  sessions.push({ i, place, family, sport, speed, vertices });
}
const COMMON = at(PLACES[0], -1500, -4300);
const expectFamily = Object.fromEntries(FAMILIES.map(([f]) => [f, sessions.filter((s) => s.family === f).length]));
const expectPlace = Object.fromEntries(PLACES.map((p) => [p.name, sessions.filter((s) => s.place === p).length]));
const TRACELESS = '3 sorties sans trace (muscu, tests au repos) ne sont pas sur la carte. Les voir';

const recordOf = ({ sport, place, start, startMs, endMs, pointCount, distanceM }, file) => ({
  format: 'tracker-session', version: 1, gpx: file, sport, activityId: null, source: 'import', addedAt: new Date(startMs).toISOString(),
  title: file, name: null, notes: null, analysis: null,
  summary: {
    calcVersion: CALC_VERSION, startMs, endMs, distanceM, movingTimeS: (endMs - startMs) / 1000, elevationGainM: null, maxSpeedMs: 9, pointCount, samplingS: 1,
    ...(start ? { start, end: start } : {}),
  },
  ...(place ? { place: { name: place.name, endSearched: true, kind: 'commune', search: sport === 'wingfoil' || sport === 'surf' ? 'eau' : 'commune', source: 'osm', version: 1, fetchedAt: '2026-12-01T00:00:00.000Z' } } : {}),
});
const gpxOf = (rows) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${rows}</trkseg></trk></gpx>\n`;
const filesOf = ({ i, place, sport, speed, vertices }) => {
  const startMs = NOW - 3_600_000 - Math.round(i * 0.66 * DAY);
  const points = [];
  for (let k = 1; k < vertices.length; k++) {
    const [e0, n0] = vertices[k - 1];
    const [e1, n1] = vertices[k];
    const steps = Math.max(1, Math.round(Math.hypot(e1 - e0, n1 - n0) / speed));
    for (let j = k === 1 ? 0 : 1; j <= steps; j++) points.push(at(place, e0 + ((e1 - e0) * j) / steps, n0 + ((n1 - n0) * j) / steps));
  }
  const rows = points.map((p, k) => `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><time>${new Date(startMs + k * 1000).toISOString()}</time></trkpt>`);
  const file = `sortie-${String(i).padStart(4, '0')}.gpx`;
  const [first] = points;
  const start = { lat: Number(first.lat.toFixed(5)), lon: Number(first.lon.toFixed(5)) };
  return [
    [file, gpxOf(rows.join(''))],
    [file.replace('.gpx', '.json'), `${JSON.stringify(recordOf({ sport, place, start, startMs, endMs: startMs + (points.length - 1) * 1000, pointCount: points.length, distanceM: points.length * speed }, file))}\n`],
  ];
};
const muscuFiles = (k) => {
  const startMs = NOW - (k + 2) * 5 * DAY;
  const file = `muscu-${k}.gpx`;
  const rows = [0, 60, 120].map((s) => `<trkpt><time>${new Date(startMs + s * 1000).toISOString()}</time></trkpt>`).join('');
  return [
    [file, gpxOf(rows)],
    [file.replace('.gpx', '.json'), `${JSON.stringify(recordOf({ sport: 'muscu', place: null, start: null, startMs, endMs: startMs + 120_000, pointCount: 3, distanceM: 0 }, file))}\n`],
  ];
};
const MUSCU = [0, 1, 2].flatMap(muscuFiles);

/** GPX lus par la page, et temps des tracés de chaque image du canevas (du premier au dernier trait). */
const PROBES = `(() => {
  // Le texte seulement : lister le dossier ouvre aussi chaque fichier, pour sa taille et sa date.
  window.__gpxLus = [];
  const text = Blob.prototype.text;
  Blob.prototype.text = function () {
    if (this.name?.endsWith('.gpx')) window.__gpxLus.push(this.name);
    return text.call(this);
  };
  window.__dessins = [];
  let current = null;
  const begin = CanvasRenderingContext2D.prototype.beginPath;
  const stroke = CanvasRenderingContext2D.prototype.stroke;
  CanvasRenderingContext2D.prototype.beginPath = function () {
    if (!current) {
      current = { from: performance.now(), to: 0, strokes: 0 };
      const mine = current;
      window.__dessins.push(mine);
      queueMicrotask(() => setTimeout(() => { if (current === mine) current = null; }, 0));
    }
    return begin.call(this);
  };
  CanvasRenderingContext2D.prototype.stroke = function (...rest) {
    const out = stroke.apply(this, rest);
    if (current) { current.to = performance.now(); current.strokes++; }
    return out;
  };
})()`;
/** Traces gardées : le cache et l'adresse du document. */
const DOCUMENT = `['tracker-carte-sorties', '/carte-gardee/carte-sorties.json']`;
/** Dans cet onglet seul, le document gardé est lu comme `change(texte)`, et rien ne s'y écrit. */
const documentRead = (change) => `(() => {
  const [name, url] = ${DOCUMENT};
  const { match, put } = Cache.prototype;
  const mine = (request) => String(request?.url ?? request).endsWith(url);
  Cache.prototype.match = async function (request, ...rest) {
    const answer = await match.call(this, request, ...rest);
    return answer && mine(request) ? new Response((${change})(await answer.text())) : answer;
  };
  Cache.prototype.put = function (request, ...rest) { return mine(request) ? Promise.resolve() : put.call(this, request, ...rest); };
})()`;

/** Ce que la page dit et montre. */
const READ = `(() => {
  const text = (s) => document.querySelector(s)?.innerText.replace(/\\s+/g, ' ').trim() ?? null;
  const all = (s) => [...document.querySelectorAll(s)];
  return {
    count: text('.outings-count'),
    status: text('.outings-status'),
    families: all('.outings-family').map((f) => f.getAttribute('aria-label') + (f.getAttribute('aria-pressed') === 'true' ? '' : ' (éteinte)')),
    places: all('.outings-place, .outings-chips > .outings-chip').map((p) => p.innerText.replace(/\\s+/g, ' ').trim() + (p.getAttribute('aria-pressed') === 'true' ? ' *' : '')),
    traceless: text('.outings-traceless'),
    rings: all('.outings-ring').map((r) => r.innerText.replace(/\\s+/g, ' ').trim()),
    card: text('.outing-card'),
  };
})()`;
/** Anneaux qui se touchent, ou qui couvrent le nom d'un autre. */
const TOUCHING = `(() => {
  const rings = [...document.querySelectorAll('.outings-ring')].map((e) => {
    const c = e.querySelector('svg').getBoundingClientRect();
    return { text: e.innerText.replace(/\\s+/g, ' ').trim(), x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2, r: c.width / 2, name: e.querySelector('.outings-ring__name').getBoundingClientRect() };
  });
  const out = [];
  for (const a of rings) for (const b of rings) {
    if (a === b) continue;
    if (a.text < b.text && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) out.push(a.text + ' touche ' + b.text);
    const dx = Math.max(0, b.name.left - a.x, a.x - b.name.right);
    const dy = Math.max(0, b.name.top - a.y, a.y - b.name.bottom);
    if (Math.hypot(dx, dy) < a.r) out.push(a.text + ' couvre le nom de ' + b.text);
  }
  return out.join(' ; ');
})()`;
/** Somme des nombres écrits dans les anneaux. */
const ringsTotal = (rings) => rings?.reduce((sum, r) => sum + Number.parseInt(r, 10), 0);
/** Ce qui déborde : la page, un bloc hors de l'écran, un texte coupé, la ligne des sorties sans trace sur autre chose, ou deux anneaux l'un sur l'autre. */
const OVERFLOW = `(() => {
  const out = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > innerWidth) out.push('page plus large que l’écran');
  if (doc.scrollHeight > innerHeight + 1) out.push('page plus haute que l’écran : ' + doc.scrollHeight);
  for (const s of ['.outings-panel', '.outings-head', '.outings-foot', '.outings-chips', '.outing-card', '.outings-stage', '.outings-map .leaflet-top.leaflet-right']) {
    const e = document.querySelector(s);
    if (!e) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) out.push(s + ' hors de l’écran');
  }
  for (const e of document.querySelectorAll('.outings-family, .outings-place, .outings-chips > .outings-chip, .outings-window__text, .outing-card__open, .outings-plan')) if (e.scrollWidth > e.clientWidth + 1) out.push('texte coupé : ' + e.textContent);
  const line = document.querySelector('.outings-foot__line[data-shown=true]')?.getBoundingClientRect();
  if (line) for (const e of document.querySelectorAll('.outings-ring, .outings-ring__name, .outings-chips > .outings-chip, .outings-status, .leaflet-control-zoom, .map-base-switch, .leaflet-control-attribution')) {
    const r = e.getBoundingClientRect();
    if (r.left < line.right && r.right > line.left && r.top < line.bottom && r.bottom > line.top) out.push('la ligne des sorties sans trace recouvre ' + (e.innerText || e.className));
  }
  const plan = document.querySelector('.outings-plan')?.getBoundingClientRect();
  if (plan) for (const e of document.querySelectorAll('.outings-ring, .outings-ring__name, .outings-chips > .outings-chip, .outings-foot__line, .outings-status, .outings-map .leaflet-top.leaflet-right > *, .leaflet-control-attribution')) {
    const r = e.getBoundingClientRect();
    if (r.left < plan.right && r.right > plan.left && r.top < plan.bottom && r.bottom > plan.top) out.push('« Planifier ici » recouvre ' + (e.innerText || e.className));
  }
  const map = document.querySelector('.outings-map')?.getBoundingClientRect();
  if (!map || map.width < 200 || map.height < 150) out.push('carte trop petite');
  const touching = ${TOUCHING};
  if (touching) out.push(touching);
  return out.join(' ; ');
})()`;
/** Tire un curseur de la période jusqu'à la place `to` de la barre, de 0 (aujourd'hui) à 1 (la première sortie). */
const WINDOW_CURSOR = (end, to) => `(() => {
  const input = document.querySelector('.outings-window input[aria-label^="${end === 'from' ? 'Premier' : 'Dernier'}"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(String(to))});
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`;
const WINDOW_TEXT = `document.querySelector('.outings-window__text').textContent`;
const VIEW = `(() => { const c = window.__carte.getCenter(); return [c.lat.toFixed(5), c.lng.toFixed(5), window.__carte.getZoom()].join(' '); })()`;
/** Même zoom, et même centre à un pixel près : Leaflet arrondit au pixel la vue qu'on lui rend. */
const sameView = (one, other) => {
  const [a, c] = [one, other].map((v) => v.split(' ').map(Number));
  const pixel = 360 / (256 * 2 ** a[2]);
  return a[2] === c[2] && Math.abs(a[0] - c[0]) <= pixel && Math.abs(a[1] - c[1]) <= pixel;
};
const sorted = (list) => [...list].sort((x, y) => x.localeCompare(y));
const RINGS = `document.querySelectorAll('.outings-ring').length > 0`;
const NO_RINGS = `document.querySelectorAll('.outings-ring').length === 0`;

/** Un onglet : celui de la mémoire commune, ou d'un contexte neuf (`isolated`). `script` : posé dans chaque document. */
const openTab = async ({ script, ...options } = {}) => {
  const b = await connect({ port, width: 1440, height: 900, shotDir, ...options });
  const { send, evaluate, go, settle, waitFor, wait, shoot } = b;
  // Plusieurs onglets à la fois : chacun se croit au premier plan, sinon Chrome ralentit ses images et ses minuteurs.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await fakeTiles(b);
  await b.blockNetwork(BLOCKED_EXCEPT_TILES);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBES });
  if (script) await send('Page.addScriptToEvaluateOnNewDocument', { source: script });

  /** Écrit des fichiers dans `Tracker/sessions/` de la mémoire du navigateur. */
  const store = (files) => evaluate(`(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker', { create: true })).getDirectoryHandle('sessions', { create: true });
    await Promise.all(${JSON.stringify(files)}.map(async ([name, text]) => {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    }));
    return 'ok';
  })()`);
  /** Vide la mémoire de ses sessions. */
  const eraseAll = () => evaluate(`(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions');
    const names = [];
    for await (const [name, h] of dir.entries()) if (h.kind === 'file') names.push(name);
    for (const name of names) await dir.removeEntry(name);
    return names.length;
  })()`);
  /** Résumés refaits (l'empreinte des réglages manque aux fiches écrites ici), une fois pour toutes. */
  const summarized = async (count) => {
    await waitFor(async () => (await evaluate(`(async () => {
      const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions');
      let n = 0;
      for await (const [name, h] of dir.entries()) if (name.startsWith('sortie') && name.endsWith('.json') && (await (await h.getFile()).text()).includes('optionsKey')) n++;
      return n;
    })()`)) >= count, { timeout: 300_000, every: 500, label: 'résumés' });
    await settle({ max: 5000, label: 'résumés' });
  };
  const read = async () => (await evaluate(READ)) ?? {};
  const gpxRead = () => evaluate(`window.__gpxLus.length`);
  /** Lecture des traces finie : la carte est là, message parti. */
  const ready = (timeout = 180_000) => waitFor(`(() => { const s = document.querySelector('.outings-status'); return Boolean(document.querySelector('.outings-map')) && (!s || !s.textContent.startsWith('Lecture')) && document.querySelectorAll('.outings-count').length > 0; })()`, { timeout, every: 50, label: 'traces lues' });
  /** Traces dessinées, plus d'un certain nombre. */
  const drawn = (count, timeout = 90_000) => waitFor(`window.__dessins.some((d) => d.strokes >= ${count})`, { timeout, every: 30, label: 'traces dessinées' });
  /** Autre page sans recharger l'application. */
  const move = (path) => evaluate(`(() => { history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })); return 'ok'; })()`);
  const size = async (width, height, { mobile = false, scale = 1 } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  };
  /**
   * Place à l'écran du point commun, et la carte Leaflet dans `window.__carte` : elle n'est pas dans le DOM, React la
   * tient dans la fibre du conteneur (contexte de la carte).
   */
  const commonPoint = () => evaluate(`(() => {
    const f = document.querySelector('.outings-map');
    if (!f) return null;
    const key = Object.keys(f).find((k) => k.startsWith('__reactFiber'));
    // La fibre du nœud peut être celle d'avant le dernier rendu : son double porte alors les enfants.
    const isMap = (fiber) => Boolean(fiber?.memoizedProps?.value?.latLngToContainerPoint);
    const holder = [f[key]?.child, f[key]?.alternate?.child].find(isMap);
    const map = holder?.memoizedProps.value;
    if (!map) return null;
    window.__carte = map;
    const p = map.latLngToContainerPoint([${COMMON.lat}, ${COMMON.lon}]);
    const r = f.getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  })()`);
  /** Touche la carte au point commun des trois premières sorties, au doigt ou à la souris ; vrai si une fiche s'ouvre. */
  const touchCommon = async (touch = false) => {
    let p = await commonPoint();
    if (!p) return false;
    // Sur un écran très bas, le cadrage de l'endroit laisse le point dehors : la carte est glissée jusqu'à lui.
    if (!(await evaluate(`document.elementFromPoint(${p.x}, ${p.y})?.closest('.outings-map') !== null && ${p.y} < innerHeight - 20`))) {
      await evaluate(`window.__carte.setView([${COMMON.lat}, ${COMMON.lon}], undefined, { animate: false })`);
      await wait(400);
      p = await commonPoint();
    }
    if (touch) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await b.mouse('mousePressed', p.x, p.y);
      await b.mouse('mouseReleased', p.x, p.y);
    }
    return waitFor(`Boolean(document.querySelector('.outing-card'))`, { timeout: 2000 });
  };
  return { ...b, store, eraseAll, summarized, read, gpxRead, ready, drawn, move, size, commonPoint, touchCommon, shoot, go };
};

/** Joue des cas à la fois, un onglet chacun ; `await playAll(…)` rend de quoi afficher leurs résultats, dans l'ordre. */
async function playAll(cases) {
  const played = await Promise.all(cases.map(async ([play, options]) => {
    const results = [];
    const tab = await openTab(options);
    try {
      await play(tab, (...result) => results.push(result));
    } catch (error) {
      results.push([`${play.name} : le cas va jusqu'au bout`, false, error.stack]);
    }
    await tab.close();
    phase(`  cas ${results[0]?.[0].split(' :')[0]}`);
    return { results, logs: tab.logs };
  }));
  return () => {
    for (const { results, logs } of played) {
      for (const result of results) check(...result);
      main.logs.push(...logs);
    }
  };
}
/** Sorties du cas de l'enregistrement en cours, dont celles qui ne sont plus dans le document gardé. */
const RECORDED = 12;
const LOST = 3;
/** Sorties des cas de la zone : les trois du point commun, et de quoi filtrer et trier. */
const ZONED = 60;

const main = await openTab();
const { check } = main;

// --- Mise en place, et les cas qui ont leur propre mémoire ---
const SIMILAR_CASES = [[similarDesktop, { isolated: true }], [similarPhone, { isolated: true }]];
const ZONE_CASES = [[zoneDesktop, { isolated: true }], [zonePhone, { isolated: true }], ...SIMILAR_CASES];
if (ZONE_ONLY || SIMILAR_ONLY) {
  (await playAll(ZONE_ONLY ? ZONE_CASES : SIMILAR_CASES))();
  console.log('--- console (erreurs, avertissements) ---');
  [...new Set(main.logs)].slice(0, 10).forEach((l) => console.log(l));
  await main.finish();
}
const alone = playAll([[nearlyEmpty, { isolated: true }], [recording, { isolated: true }], [neighbours, { isolated: true }], ...ZONE_CASES]);
await main.go('/accueil', 5000);
for (let i = 0; i < sessions.length; i += 20) await main.store(sessions.slice(i, i + 20).flatMap(filesOf));
await main.store(MUSCU);
phase('fichiers écrits');
await main.go('/accueil', 5000);
await main.summarized(COUNT);
phase('mémoire prête');
(await alone)();

// --- 1. Première ouverture, ordinateur ---
await main.send('Page.navigate', { url: `${BASE}/carte` });
const counters = new Set();
const openedAt = Date.now();
await main.waitFor(async () => {
  const s = (await main.read()).status;
  if (s?.startsWith('Lecture')) counters.add(s);
  return s === null && counters.size > 0;
}, { timeout: 240_000, every: 60, label: 'première lecture' });
console.log(`lecture de ${COUNT} sorties, rien de gardé :`, seconds(Date.now() - openedAt));
await main.settle({ max: 4000 });
const first = await main.read();
check('le compteur de lecture avance puis disparaît', counters.size > 1 && first.status === null, [...counters].slice(0, 3).join(' | '));
check('compte des sorties', first.count === `${COUNT} sorties sur la carte`, first.count);
check('nombre par famille', JSON.stringify(first.families) === JSON.stringify([
  `Voile, ${expectFamily.voile} sorties`, `À pied, ${expectFamily.course} sorties`, `Vélo, ${expectFamily.velo} sorties`, `Surf, ${expectFamily.surf} sorties`, `Entraînement, ${expectFamily.fractionne} sorties`,
]), first.families?.join(' | '));
check('endroits, le premier choisi, la sortie à cheval à son départ', JSON.stringify(first.places) === JSON.stringify([
  ...Object.entries(expectPlace).sort((x, y) => y[1] - x[1]).map(([name, n], k) => `${name} ${n}${k === 0 ? ' *' : ''}`), `Tout voir ${COUNT}`,
]), first.places?.join(' | '));
check('sorties sans trace', first.traceless === TRACELESS, first.traceless);
await main.shoot('carte-1440');
// Les traces gardées s'écrivent après la lecture : les onglets suivants les attendent.
await main.waitFor(async () => (await main.evaluate(`(async () => { const [cache, url] = ${DOCUMENT}; const r = await (await caches.open(cache)).match(url); return r ? Object.keys((await r.json()).entries).length : 0; })()`)) >= COUNT, { timeout: 15_000, label: 'traces gardées' });
phase('première lecture');

// --- 2. Cas en parallèle ---
/** Filtres, « Tout voir », fiche et retours, à l'ordinateur. */
const useCases = async (t, test) => {
  const { click, clickText, evaluate, read, settle, waitFor, commonPoint, touchCommon } = t;
  await t.go('/carte', 5000);
  await t.drawn(Math.floor(COUNT * 0.6));
  await settle({ max: 3000 });
  await click('.outings-family');
  let page = await read();
  test('famille éteinte : hors du compte, son nombre reste', page.count === `${COUNT - expectFamily.voile} sorties sur la carte` && page.families[0] === `Voile, ${expectFamily.voile} sorties (éteinte)`, page.count);
  await click('.outings-family');
  // Le vrai glisser : le curseur de la première sortie, tiré vers le milieu de la barre.
  const grip = await evaluate(`(() => { const r = document.querySelector('.outings-window__bar').getBoundingClientRect(); return [r.right - 13, r.left + r.width * 0.3, r.top + r.height / 2]; })()`);
  for (const [type, x] of [['mousePressed', grip[0]], ['mouseMoved', (grip[0] + grip[1]) / 2], ['mouseMoved', grip[1]], ['mouseReleased', grip[1]]]) {
    await t.send('Input.dispatchMouseEvent', { type, x, y: grip[2], button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  }
  await t.wait(200);
  test('curseur tiré : la date se lit', /^D'aujourd'hui au .+ \d{4}$/.test(await evaluate(WINDOW_TEXT)), await evaluate(WINDOW_TEXT));
  page = await read();
  const weekCount = Number.parseInt(page.count, 10);
  test('fenêtre récente : quelques sorties, « Tout voir » du même nombre', weekCount >= 1 && weekCount < 15 && page.places.at(-1).startsWith(`Tout voir ${weekCount}`), `${page.count} | ${page.places?.at(-1)}`);
  await evaluate(WINDOW_CURSOR('from', 1));
  await click(`[...document.querySelectorAll('.outings-place')].at(-1)`);
  await waitFor(RINGS, { label: 'anneaux' });
  await settle({ max: 3000 });
  page = await read();
  test('« Tout voir » : un anneau par endroit', JSON.stringify(sorted(page.rings)) === JSON.stringify(sorted(Object.entries(expectPlace).map(([name, n]) => `${n} ${name}`))), page.rings?.join(' | '));
  test('« Tout voir » choisi dans la liste', page.places?.at(-1) === `Tout voir ${COUNT} *`, page.places?.at(-1));
  await t.shoot('carte-1440-tout-voir');
  await click(`[...document.querySelectorAll('.outings-ring-icon')].find((r) => r.innerText.includes('Val Clair'))`);
  await waitFor(NO_RINGS, { label: 'endroit' });
  page = await read();
  test('un anneau mène à son endroit', page.places?.some((p) => p === `Val Clair ${expectPlace['Val Clair']} *`), page.places?.join(' | '));
  await click('.outings-place');
  await settle({ max: 3000 });

  test('toucher le point commun ouvre la fiche', await touchCommon());
  await settle({ max: 2000 });
  page = await read();
  test('trois sorties sous le doigt, la plus récente d’abord', page.card?.includes('1 sur 3 sorties à cet endroit'), page.card);
  await t.shoot('carte-1440-fiche');
  const firstCard = page.card;
  await click('button[aria-label="Sortie suivante"]');
  page = await read();
  test('la flèche passe à la suivante', page.card?.includes('2 sur 3') && page.card !== firstCard, page.card);
  await click('button[aria-label="Sortie précédente"]');
  await click('button[aria-label="Sortie précédente"]');
  page = await read();
  test('et revient, en boucle', page.card?.includes('3 sur 3'), page.card);
  const lastCard = page.card;
  await commonPoint();
  const viewBefore = await evaluate(VIEW);
  await clickText('Ouvrir la sortie');
  test('« Ouvrir la sortie » ouvre son analyse', await waitFor(`location.pathname === '/voile/analyse' && location.search.includes('depuis=carte')`));
  const BACK = `[...document.querySelectorAll('.an-page a, .an-sheet a')].find((a) => a.textContent.includes('Carte des activités'))`;
  test('le retour s’appelle « Carte des activités »', await waitFor(`Boolean(${BACK})`, { timeout: 15_000 }));
  await click(BACK);
  await waitFor(`Boolean(document.querySelector('.outings-map'))`);
  await settle({ max: 3000 });
  await commonPoint();
  test('le retour rend le même cadrage', sameView(await evaluate(VIEW), viewBefore), `${viewBefore} | ${await evaluate(VIEW)}`);
  page = await read();
  test('et la même fiche', page.card === lastCard, page.card);
  await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  test('Échap ferme la fiche', await waitFor(`!document.querySelector('.outing-card')`, { timeout: 1000 }));
  await touchCommon();
  test('le retour d’Android ferme la fiche sans quitter la carte', (await evaluate(`window.trackerBack()`)) === 'layer' && await waitFor(`!document.querySelector('.outing-card') && location.pathname === '/carte'`, { timeout: 1000 }));
  await clickText('Les voir', 'a');
  test('« Les voir » liste les trois séances sans trace', await waitFor(`location.pathname === '/recentes' && document.querySelectorAll('.lib-row').length === 3`));
  await settle({ max: 2000 });
  // Barre du haut et barre du bas, toutes deux dans la page : le Profil n'a de case que dans celle du bas.
  const LIT = `[...document.querySelectorAll('.shell-toplink.active, .shell-tab.active')].map((a) => a.textContent.trim()).join(', ')`;
  // Disposition des listes sur ordinateur (lot 357) : deux lignes par rangée à 1440 px, d'une marge à l'autre.
  const rows = await evaluate(`[...document.querySelectorAll('.lib-row')].map((r) => r.getBoundingClientRect()).map((r) => [r.left, r.right, r.top].map(Math.round))`);
  test('leur liste prend toute la largeur, deux lignes par rangée', rows.length === 3 && rows[0][2] === rows[1][2] && rows[2][2] > rows[0][2] && rows[0][0] === 20 && rows[1][1] >= 1400 && rows[1][1] <= 1420, JSON.stringify(rows));
  await t.shoot('carte-1440-les-voir');
  test('le retour d’Android ramène à la carte, au même cadrage', (await evaluate(`window.trackerBack()`)) === 'page' && await waitFor(`Boolean(document.querySelector('.outings-map'))`));
  await settle({ max: 3000 });
  await commonPoint();
  test('(même cadrage)', sameView(await evaluate(VIEW), viewBefore), await evaluate(VIEW));
  test('« Profil » seul allumé sur la carte', (await evaluate(LIT)) === 'Profil', await evaluate(LIT));
  test('la carte remonte au Profil', (await evaluate(`window.trackerBack()`)) === 'page' && await waitFor(`location.pathname === '/'`));
  // Tuile du Profil (27/12), l'application rechargée : aucun GPX lu, aucune trace gardée ouverte.
  await t.go('/', 5000);
  const TILE = `document.querySelector('.profile > .outings-tile')`;
  await waitFor(`Boolean(${TILE}?.querySelector('.outings-tile__name')) && document.querySelectorAll('.profile .actchart').length > 0`, { timeout: 15_000 });
  await settle({ max: 3000 });
  const tile = await evaluate(`${TILE}?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);
  test('tuile du Profil : le nom seul', tile === 'Carte des activités', tile);
  test('sans lire de GPX pour elle', (await t.gpxRead()) === 0, JSON.stringify(await evaluate(`window.__gpxLus.slice(0, 5)`)));
  for (const [width, height] of [[1366, 768], [2560, 1440], [1440, 900], [360, 740], [390, 844]]) {
    await t.size(width, height, width < 1000 ? { mobile: true, scale: 2 } : {});
    await settle({ max: 2000 });
    const place = await evaluate(`(() => {
      const el = ${TILE};
      const r = el.getBoundingClientRect();
      const page = document.querySelector('.profile');
      const p = page.getBoundingClientRect();
      const style = getComputedStyle(page);
      const others = [...page.children].filter((c) => c !== el && !c.matches('.page-backdrop, .page-field, .profile-root'));
      return {
        cut: [...el.querySelectorAll('.outings-tile__name')].some((n) => n.scrollWidth > n.clientWidth + 1),
        height: Math.round(r.height),
        wide: Math.round(r.width / 9.2),
        last: others.every((c) => c.getBoundingClientRect().bottom <= r.top),
        full: Math.abs(r.left - p.left - parseFloat(style.paddingLeft)) < 1 && Math.abs(p.right - r.right - parseFloat(style.paddingRight)) < 1,
      };
    })()`);
    test(`tuile à ${width} px : nom entier, sous tout le reste, d'une marge à l'autre`, !place.cut && place.last && place.full && place.height === (width < 1000 ? 132 : width < 1500 ? 150 : place.wide), JSON.stringify(place));
    // Bas de la page : la barre du bas ne la recouvre pas.
    const covered = await evaluate(`(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const r = ${TILE}.getBoundingClientRect();
      return [[r.left + 30, r.bottom - 6], [r.right - 30, r.bottom - 6], [(r.left + r.right) / 2, r.top + 6]].some(([x, y]) => !document.elementFromPoint(x, y)?.closest('.outings-tile'));
    })()`);
    test(`tuile à ${width} px : entière au bout de la page`, covered === false);
    await t.shoot(`carte-profil-${width}`);
  }
  await evaluate(`document.documentElement.dataset.theme = 'dark'`);
  await t.shoot('carte-profil-390-sombre');
  await evaluate(`document.documentElement.dataset.eco = ''; window.scrollTo(0, document.documentElement.scrollHeight)`);
  await t.shoot('carte-profil-390-econome');
  await evaluate(`delete document.documentElement.dataset.eco`);
  await evaluate(`document.documentElement.dataset.theme = 'light'`);
  await t.size(1440, 900);
  await click(TILE);
  test('elle ouvre la carte', await waitFor(`location.pathname === '/carte' && Boolean(document.querySelector('.outings-map'))`));
};

/** Capture d'un écran où rien ne doit déborder ; `eco`, `theme` : posés sur la page déjà ouverte. */
async function layout(t, test, label, { eco, theme } = {}) {
  if (theme) await t.evaluate(`(() => { document.documentElement.dataset.theme = ${JSON.stringify(theme)}; ${eco ? `document.documentElement.dataset.eco = '';` : ''} })()`);
  await t.settle({ max: 2500 });
  const problems = await t.evaluate(OVERFLOW);
  test(`${label} : rien ne déborde`, problems === '', problems);
  await t.shoot(`carte-${label.replace(/[^a-z0-9]+/gi, '-')}`);
}
/** La carte à une taille d'écran, ses traces dessinées : l'application se charge à la première, la page seule se rouvre ensuite. */
const openAt = async (t, [width, height], mobile, again) => {
  await t.size(width, height, mobile ? { mobile: true, scale: 2 } : {});
  if (again) {
    await t.move('/accueil');
    await t.waitFor(`!document.querySelector('.outings-map')`);
    await t.evaluate(`window.__dessins.length = 0`);
    await t.move('/carte');
  } else await t.go('/carte', 5000);
  await t.drawn(Math.floor(COUNT * 0.6));
};
const wideSizes = (sizes) => async (t, test) => {
  for (const [k, [width, height, theme]] of sizes.entries()) {
    await openAt(t, [width, height], false, k > 0);
    await layout(t, test, `${width}x${height}${theme ? '-sombre' : ''}`, { theme });
  }
};
const LAST_CHOICE = `[...document.querySelectorAll('.outings-place, .outings-chips > .outings-chip')].at(-1)`;
/** Au téléphone : un endroit, sans la ligne des sorties sans trace ; « Tout voir », avec elle ; puis la fiche, au doigt. */
const phoneSizes = (sizes, { themes = false, link = false } = {}) => async (t, test) => {
  for (const [k, [width, height]] of sizes.entries()) {
    const label = `${width}x${height}`;
    await openAt(t, [width, height], true, k > 0);
    await layout(t, test, label);
    let page = await t.read();
    test(`${label} : un endroit, sans la ligne des sorties sans trace`, page.places?.length >= 4 && page.places[0].endsWith('*') && page.places.at(-1).startsWith('Tout voir') && page.traceless === null && page.count.startsWith(`${COUNT} sorties`) && !page.count.includes('sans trace'), JSON.stringify([page.places, page.traceless, page.count]));
    if (themes) {
      await layout(t, test, `${label}-sombre`, { theme: 'dark' });
      await layout(t, test, `${label}-econome`, { theme: 'dark', eco: true });
      await t.evaluate(`delete document.documentElement.dataset.eco; document.documentElement.dataset.theme = 'light'`);
    }
    await t.click(LAST_CHOICE);
    await t.waitFor(RINGS);
    await layout(t, test, `${label}-tout-voir`);
    page = await t.read();
    test(`${label} : « Tout voir » dit combien de sorties sont sans trace, sur la carte`, page.traceless === TRACELESS && page.rings.length >= 1 && ringsTotal(page.rings) === COUNT && await t.evaluate(`Boolean(document.querySelector('.outings-stage .outings-traceless')) && document.querySelectorAll('.outings-traceless').length === 1`), page.traceless);
    if (link) {
      await t.clickText('Les voir', 'a');
      test(`${label} : « Les voir » mène à leur liste`, await t.waitFor(`location.pathname === '/recentes' && document.querySelectorAll('.lib-row').length === 3`));
      await t.evaluate(`window.trackerBack()`);
      test(`${label} : le retour rend « Tout voir » et sa ligne`, await t.waitFor(`${RINGS} && document.querySelector('.outings-foot__line')?.dataset.shown === 'true'`));
      await t.settle({ max: 2500 });
    }
    await t.click('.outings-place, .outings-chips > .outings-chip');
    await t.waitFor(NO_RINGS);
    await t.settle({ max: 2500 });
    test(`${label} : la ligne part avec « Tout voir »`, (await t.read()).traceless === null);
    test(`${label} : toucher au doigt`, await t.touchCommon(true));
    await layout(t, test, `${label}-fiche`);
  }
};
const damaged = async (t, test) => {
  await t.go('/carte', 5000);
  await t.waitFor(`window.__gpxLus.length > 0`, { timeout: 10_000 });
  await t.ready();
  test('document abîmé : les traces sont relues', (await t.gpxRead()) >= COUNT, String(await t.gpxRead()));
};
/** Position permise et donnée tout de suite, loin de toutes les sorties : Planifier s'y centre à l'ouverture quand rien ne l'en retient. */
const ELSEWHERE = { lat: 45.5, lon: 2.5 };
const POSITION = `(() => {
  const query = Permissions.prototype.query;
  Permissions.prototype.query = function (what) { return what?.name === 'geolocation' ? Promise.resolve({ state: 'granted' }) : query.call(this, what); };
  const give = (ok) => { setTimeout(() => ok({ coords: { latitude: ${ELSEWHERE.lat}, longitude: ${ELSEWHERE.lon}, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() }), 100); return 1; };
  Geolocation.prototype.watchPosition = give;
  Geolocation.prototype.getCurrentPosition = give;
})()`;
/** « Planifier ici » (élément 397) : la même vue dans Planifier, l'itinéraire en cours gardé. */
const planHere = async (t, test) => {
  const { evaluate, waitFor, settle } = t;
  /** Vue de la carte de Planifier, tenue comme l'autre dans la fibre de son conteneur ; `null` sans carte. */
  const planView = () => evaluate(`(() => {
    const f = document.querySelector('.plan-map .leaflet-container');
    if (!f) return null;
    const key = Object.keys(f).find((k) => k.startsWith('__reactFiber'));
    const map = [f[key]?.child, f[key]?.alternate?.child].find((fiber) => fiber?.memoizedProps?.value?.latLngToContainerPoint)?.memoizedProps.value;
    if (!map) return null;
    const c = map.getCenter();
    return [c.lat.toFixed(5), c.lng.toFixed(5), map.getZoom()].join(' ');
  })()`);
  /** Itinéraire en cours gardé sur l'appareil : ses points ; `null` sans lui. */
  const draftPoints = () => evaluate(`(() => { const d = JSON.parse(localStorage.getItem('tracker.itineraireEnCours') ?? 'null'); return d ? JSON.stringify(d.record.waypoints) : null; })()`);
  const nearElsewhere = (view) => { const [lat, lon] = (view ?? '0 0').split(' ').map(Number); return Math.abs(lat - ELSEWHERE.lat) < 0.01 && Math.abs(lon - ELSEWHERE.lon) < 0.01; };
  /** Glisse la carte des activités vers une vue, puis touche le bouton ; rend la vue quittée, et si le doigt atteint le bouton. */
  const leaveFor = async (east, north, zoom) => {
    const { lat, lon } = at(PLACES[0], east, north);
    await t.commonPoint();
    await evaluate(`window.__carte.setView([${lat}, ${lon}], ${zoom}, { animate: false }); 'ok'`);
    await settle({ max: 2000 });
    const view = await evaluate(VIEW);
    const reached = await evaluate(`(() => { const r = document.querySelector('.outings-plan')?.getBoundingClientRect(); return Boolean(r && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest('.outings-plan')); })()`);
    await t.click('.outings-plan');
    await waitFor(planView, { label: 'carte de Planifier' });
    // De quoi recevoir la position, si la page la demandait.
    await settle({ max: 2000 });
    await t.wait(500);
    return { view, reached };
  };
  const clean = () => evaluate(`location.pathname === '/itineraires' && location.search === ''`);

  for (const [width, height] of [[1440, 900], [360, 740]]) {
    const mobile = width < 1000;
    const label = `« Planifier ici », ${width} px`;
    await openAt(t, [width, height], mobile, false);
    const { view, reached } = await leaveFor(1234, -2345, 14);
    test(`${label} : le bouton est là, rien dessus`, reached);
    const shown = await planView();
    test(`${label} : Planifier au même centre et au même zoom, sans se centrer sur la position`, shown !== null && sameView(shown, view), `${view} | ${shown}`);
    test(`${label} : adresse nettoyée`, await clean(), await evaluate('location.href'));
    await t.shoot(`carte-planifier-ici-${width}`);
    await evaluate(`history.back(); 'ok'`);
    await waitFor(`location.pathname === '/carte' && Boolean(document.querySelector('.outings-map'))`);
    await settle({ max: 3000 });
    await t.commonPoint();
    test(`${label} : « précédent » rend la carte, même vue`, sameView(await evaluate(VIEW), view), `${view} | ${await evaluate(VIEW)}`);
    await leaveFor(1234, -2345, 14);
    test(`${label} : le retour d'Android mène à l'accueil, comme avant`, (await evaluate(`window.trackerBack()`)) === 'page' && await waitFor(`location.pathname === '/accueil'`));
  }

  // Sans vue demandée, ou absurde : comme avant, centrée sur la position.
  for (const [what, path] of [['sans vue demandée', '/itineraires'], ['une vue absurde est ignorée', '/itineraires?vue=999,3.9,14']]) {
    await t.go(path, 5000);
    await waitFor(async () => nearElsewhere(await planView()), { timeout: 5000 });
    const found = await planView();
    test(`« Planifier ici » : ${what}, la carte se centre sur la position`, nearElsewhere(found) && await clean(), `${found} | ${await evaluate('location.href')}`);
  }

  // Itinéraire en cours : un point posé ici, puis « Planifier ici » ailleurs.
  await t.size(1440, 900);
  const spot = await evaluate(`(() => { const r = document.querySelector('.plan-map .leaflet-container').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await t.mouse('mousePressed', ...spot);
  await t.mouse('mouseReleased', ...spot);
  await waitFor(draftPoints, { label: 'itinéraire gardé' });
  const kept = await draftPoints();
  test('« Planifier ici » : (un itinéraire est en cours)', kept !== null && JSON.parse(kept).length === 1, kept);
  await openAt(t, [1440, 900], false, false);
  const { view } = await leaveFor(-1500, 800, 13);
  const shown = await planView();
  test('« Planifier ici », itinéraire en cours : la vue bouge', shown !== null && sameView(shown, view), `${view} | ${shown}`);
  const markers = `document.querySelectorAll('.plan-map .plan-marker').length`;
  test("« Planifier ici », itinéraire en cours : il reste en place, sans question", (await evaluate(markers)) === 1 && (await draftPoints()) === kept && await clean() && await evaluate(`!document.querySelector('[role=dialog], [role=alertdialog]')`), `${await evaluate(markers)} repère(s), ${await draftPoints()}`);
  await t.go('/itineraires', 5000);
  await waitFor(planView);
  await t.wait(500);
  const reloaded = await planView();
  test('« Planifier ici » : la page rechargée garde la vue et l’itinéraire', reloaded !== null && sameView(reloaded, view) && (await evaluate(markers)) === 1 && (await draftPoints()) === kept, `${view} | ${reloaded}`);
};
/** Mémoires presque vides, dans un contexte neuf, et le fond retenu pour cette carte seule. */
async function nearlyEmpty(t, test) {
  await t.go('/accueil', 4000);
  await t.go('/carte', 5000);
  await t.waitFor(`document.querySelector('.outings-status')?.textContent.startsWith('Aucune')`, { timeout: 10_000 });
  let page = await t.read();
  test('aucune sortie : la carte le dit', page.status === "Aucune sortie avec une trace pour l'instant." && page.families?.length === 0 && page.traceless === null, JSON.stringify(page));
  await t.shoot('carte-vide');
  await t.store(filesOf(sessions[5]));
  await t.go('/accueil', 4000);
  await t.summarized(1);
  await t.go('/carte', 5000);
  await t.waitFor(`document.querySelector('.outings-count')?.textContent.startsWith('1 sortie')`, { timeout: 10_000 });
  await t.drawn(1);
  page = await t.read();
  test('une seule sortie', page.count === '1 sortie sur la carte' && page.places?.length === 2 && page.traceless === null, JSON.stringify(page));
  await t.shoot('carte-une-sortie');
  await t.click('.map-base-switch__button');
  await t.clickText('Satellite', '.map-base-switch__choice');
  await t.settle({ max: 3000 });
  const base = await t.evaluate(`localStorage.getItem('tracker.fondCarte')`);
  test('fond satellite retenu à part', base === '{"toutes":"satellite"}', base);
  await t.shoot('carte-1440-satellite');
  await t.click('.map-base-switch__button');
  await t.clickText('Plan', '.map-base-switch__choice');
  await t.go('/accueil', 4000);
  await t.eraseAll();
  await t.store(MUSCU);
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await t.size(width, height, { mobile: true, scale: 2 });
    await t.go('/carte', 5000);
    await t.waitFor(`Boolean(document.querySelector('.outings-traceless'))`, { timeout: 10_000 });
    page = await t.read();
    test(`${width}x${height} : toutes sans trace, la ligne est là`, page.traceless === TRACELESS && page.status?.startsWith('Aucune sortie avec une trace'), JSON.stringify(page));
    await layout(t, test, `${width}x${height}-sans-trace`);
  }
}
/** Endroits voisins (lot 371), dans un contexte neuf : les anneaux qui se toucheraient n'en font qu'un. */
async function neighbours(t, test) {
  // [est, nord] en km autour du plus fréquenté, et nombre de sorties.
  const around = [['Baie des Pins', 0, 0, 12], ['Le Phare', 11, 0, 5], ['Port Vieux', -10, 4, 4], ['La Garrigue', 3, 14, 4], ['Pont Neuf', 14, 12, 3],
    ['Les Salines', -20, -9, 3], ['Grand Étang', -30, 2, 2], ['Mas Blanc', 28, 8, 2], ['Col Vert', 6, 30, 1]];
  const total = around.reduce((sum, [, , , n]) => sum + n, 0);
  const kinds = ['voile', 'course', 'velo'];
  const files = around.flatMap(([name, east, north, n]) => Array.from({ length: n }, () => ({ name, ...at(PLACES[0], east * 1000, north * 1000) })))
    .flatMap((place, i) => {
      const { sport, speed, path } = SHAPES[kinds[i % 3]];
      return filesOf({ i, place, sport, speed, vertices: path(i) });
    });
  await t.go('/accueil', 4000);
  await t.store(files);
  await t.go('/accueil', 4000);
  await t.summarized(total);
  const ringsNow = async () => (await t.read()).rings ?? [];
  const zoomNow = () => t.evaluate(`window.__carte.getZoom()`);
  /** L'anneau du plus grand nombre : dans la vue, il est fondu dès qu'il dépasse son endroit. */
  const BIGGEST = `[...document.querySelectorAll('.outings-ring-icon')].sort((a, b) => parseInt(b.innerText, 10) - parseInt(a.innerText, 10))[0]`;
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const mobile = width < 1000;
    await t.size(width, height, mobile ? { mobile: true, scale: 2 } : {});
    await t.go('/carte', 5000);
    await t.drawn(Math.floor(total * 0.3));
    await t.settle({ max: 3000 });
    const counted = Number.parseInt((await t.read()).count, 10);
    const placesBefore = (await t.read()).places.length;
    const lengths = [];
    for (const zoom of [10, 9, 6]) {
      await t.commonPoint();
      await t.evaluate(`window.__carte.setView([${PLACES[0].lat}, ${PLACES[0].lon}], ${zoom}, { animate: false }); 'ok'`);
      await t.waitFor(RINGS);
      await t.settle({ max: 2000 });
      const rings = await ringsNow();
      const touching = await t.evaluate(TOUCHING);
      lengths.push(rings.length);
      test(`endroits voisins, ${width} px, zoom ${zoom} : aucun anneau sur un autre ni sur son nom`, rings.length > 0 && touching === '', touching || rings.join(' | '));
      test(`endroits voisins, ${width} px, zoom ${zoom} : leurs nombres font le compteur`, ringsTotal(rings) === counted && counted === total, `${ringsTotal(rings)} sur ${counted}`);
      if (zoom === 9) await t.shoot(`carte-${width}-anneaux-fondus`);
    }
    test(`endroits voisins, ${width} px : de moins en moins d'anneaux en dézoomant, un seul au plus loin`, lengths[0] > lengths[1] && lengths[1] > lengths[2] && lengths[2] === 1, lengths.join(', '));
    const page = await t.read();
    test(`endroits voisins, ${width} px : la liste reste par endroit`, page.places.length === placesBefore && page.places.length === (mobile ? 6 : around.length + 1),page.places.join(' | '));
    const from = await zoomNow();
    await t.click(BIGGEST);
    await t.waitFor(`window.__carte.getZoom() > ${from}`, { timeout: 3000 });
    await t.settle({ max: 2500 });
    const apart = await ringsNow();
    test(`endroits voisins, ${width} px : toucher l'anneau fondu rapproche et le sépare`, (await zoomNow()) > from && apart.length > 1, `zoom ${from} → ${await zoomNow()} : ${apart.join(' | ')}`);
    test(`endroits voisins, ${width} px : ses endroits sont dans la vue, sans se toucher`, (await t.evaluate(TOUCHING)) === '' && await t.evaluate(`(() => {
      const m = document.querySelector('.outings-map').getBoundingClientRect();
      const left = document.querySelector('.outings-panel--floating')?.getBoundingClientRect().right ?? m.left;
      return [...document.querySelectorAll('.outings-ring svg')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom; });
    })()`), await t.evaluate(TOUCHING));
    // Au clavier : Entrée sur l'anneau, toucher après toucher, jusqu'aux traces.
    const again = await zoomNow();
    await t.evaluate(`window.__carte.setZoom(6, { animate: false }); 'ok'`);
    await t.settle({ max: 2000 });
    await t.evaluate(`${BIGGEST}.focus(); 'ok'`);
    await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    test(`endroits voisins, ${width} px : Entrée fait comme le toucher`, await t.waitFor(`window.__carte.getZoom() === ${again}`, { timeout: 3000 }), `${again} | ${await zoomNow()}`);
    await t.settle({ max: 2000 });
  }
}
// Des fonctions, pas des constantes : ces cas sont lancés dès la mise en place, plus haut dans le fichier.
/** Ce que montrent la zone et sa liste. */
function zoneRead() {
  return `(() => {
  const text = (s) => document.querySelector(s)?.innerText.replace(/\\s+/g, ' ').trim() ?? null;
  const all = (s) => [...document.querySelectorAll(s)];
  return {
    button: document.querySelector('.outing-zone-button')?.getAttribute('aria-pressed') ?? null,
    bar: text('.outing-zone-bar__hint'),
    show: text('.outing-zone-actions__show')?.toLowerCase() ?? null,
    title: text('.outing-results .outings-title')?.toLowerCase() ?? null,
    rows: all('.outing-result').length,
    selected: text('.outing-result__main[aria-pressed=true]'),
    families: all('.outing-results .outings-family').map((f) => f.getAttribute('aria-label') + (f.getAttribute('aria-pressed') === 'true' ? '' : ' (éteinte)')),
    groups: all('.outing-results .session-group__title').map((g) => g.innerText.replace(/\\s+/g, ' ').trim()),
    handles: all('.outing-zone-handle').length,
    raised: Boolean(document.querySelector('.leaflet-sortie-choisie-pane path')),
    card: Boolean(document.querySelector('.outing-card')),
    menu: text('.outing-menu'),
    note: text('.outing-results__note:not([role=status])'),
    message: text('.outing-results__note[role=status]'),
    sources: all('.outing-result__source').length,
    dragging: window.__carte?.dragging.enabled() ?? null,
  };
})()`;
}
/** Ce que montre la page de liste d'une sélection (lot 378) ; `names` dans l'ordre des lignes. */
function selectionRead() {
  return `(() => {
  const clean = (e) => e?.innerText.replace(/\\s+/g, ' ').trim() ?? null;
  const all = (s) => [...document.querySelectorAll(s)];
  return {
    path: location.pathname,
    title: clean(document.querySelector('.lib-banner h1'))?.toLowerCase() ?? null,
    count: clean(document.querySelector('.lib-banner__count')),
    rows: all('.lib-row').length,
    names: all('.lib-row').map((r) => clean(r.querySelector('.lib-row__name')) + ' ' + clean(r.querySelector('.lib-row__date'))),
    previews: all('.lib-row__preview').length,
    text: clean(document.querySelector('.selection-head__text')),
    link: clean(document.querySelector('.selection-head .ui-btn'))?.toLowerCase() ?? null,
    tabs: all('.lib-bar .ui-tab').map((b) => clean(b).toLowerCase() +(b.getAttribute('aria-pressed') === 'true' ? ' *' : '')),
    groups: all('.session-group__title').map(clean),
    scroll: Math.round(scrollY),
  };
})()`;
}
/** Ce qui déborde dans la page de liste d'une sélection. */
function selectionOverflow() {
  return `(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('page plus large que l’écran');
  for (const e of document.querySelectorAll('.lib-banner, .lib-banner h1, .selection-head > *, .lib-bar > *, .lib-bar .ui-tab, .session-sort__button, .lib-row')) {
    const r = e.getBoundingClientRect();
    if (r.width > 0 && (r.left < -1 || r.right > innerWidth + 1)) out.push((e.className || e.tagName) + ' hors de l’écran');
  }
  for (const e of document.querySelectorAll('.lib-banner h1, .selection-head .ui-btn, .lib-bar .ui-tab, .session-sort__button span')) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) out.push('texte coupé : ' + e.textContent);
  const parts = [...document.querySelectorAll('.lib-bar > *, .selection-head > *')].map((e) => [e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width > 0 && r.height > 0);
  for (const [i, [name, a]] of parts.entries()) for (const [other, b] of parts.slice(i + 1)) if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) out.push(name + ' sur ' + other);
  return out.join(' ; ');
})()`;
}
/** Ce qui déborde autour de la zone et de sa liste. */
function zoneOverflow() {
  return `(() => {
  const out = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > innerWidth) out.push('page plus large que l’écran');
  if (doc.scrollHeight > innerHeight + 1) out.push('page plus haute que l’écran : ' + doc.scrollHeight);
  const box = (s) => document.querySelector(s)?.getBoundingClientRect();
  const stage = box('.outings-stage');
  for (const s of ['.outings-map .leaflet-top.leaflet-right', '.outing-zone-bar', '.outing-zone-actions', '.outings-panel', '.outings-sheet', '.outing-card', '.outing-menu']) {
    const r = box(s);
    if (r && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1)) out.push(s + ' hors de l’écran');
  }
  const menu = box('.outing-menu');
  if (menu && (menu.left < stage.left || menu.right > stage.right || menu.top < stage.top || menu.bottom > stage.bottom)) out.push('le menu sort de la carte');
  const column = box('.outings-map .leaflet-top.leaflet-right');
  if (column && column.bottom > stage.bottom + 1) out.push('la colonne des boutons sort de la carte');
  const parts = [...document.querySelectorAll('.outings-panel--floating, .outing-zone-bar > *, .outing-zone-actions > *, .outings-map .leaflet-top.leaflet-right > *, .outings-status')].map((e) => [e.className, e.getBoundingClientRect()]);
  for (const [i, [name, a]] of parts.entries()) for (const [other, b] of parts.slice(i + 1)) if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) out.push(name + ' sur ' + other);
  for (const e of document.querySelectorAll('.outing-zone-bar__kinds button, .outing-zone-bar__hint, .outing-zone-actions button, .outing-zone-button, .outing-menu > *, .outing-card button, .outing-results button,.outing-results .outings-title, .outing-result span, .session-sort__button span')) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) out.push('texte coupé : ' + e.textContent);
  const map = box('.outings-map');
  if (!map || map.width < 200 || map.height < 100) out.push('carte trop petite : ' + map?.width + ' x ' + map?.height);
  return out.join(' ; ');
})()`;
}
/** Sorties de la première place qui passent à `halfM` au plus d'un point (est, nord), dans un carré ; le long du tracé, tous les 2 m. */
function passing(halfM, east, north) {
  return sessions.slice(0, ZONED).filter(({ place, vertices }) => place === PLACES[0] && vertices.some(([e1, n1], k) => {
    const [e0, n0] = vertices[Math.max(0, k - 1)];
    const steps = Math.max(1, Math.ceil(Math.hypot(e1 - e0, n1 - n0) / 2));
    return Array.from({ length: steps + 1 }, (_, j) => j / steps).some((s) => Math.abs(e0 + (e1 - e0) * s - east) <= halfM && Math.abs(n0 + (n1 - n0) * s - north) <= halfM);
  }));
}
/** Outils des cas de la zone, sur la mémoire de l'onglet. */
function zoneTools(t) {
  /** Le point commun des trois premières sorties, en mètres autour du premier endroit. */
  const COMMON_AT = [-1500, -4300];
  // Le calcul de fond (LISEZMOI, « settle et les workers ») mène ici chaque `settle` à son plafond : ces cas, tous sur la
  // carte déjà ouverte, attendent seulement que la page ne bouge plus, un zoom animé compris (250 ms).
  t.settle = () => t.waitFor(`window.__banc.now() - window.__banc.lastMutation > 350`, { timeout: 2000, every: 50, label: 'carte immobile' });
  /** Remplit la mémoire, avec ces sorties en plus, puis ouvre la carte. */
  const fill = async (more = []) => {
    await t.go('/accueil', 5000);
    await t.store([...sessions.slice(0, ZONED), ...more].flatMap(filesOf));
    await t.go('/accueil', 5000);
    await t.summarized(ZONED + more.length);
    await t.go('/carte', 5000);
    await t.ready();
    await t.drawn(Math.floor(ZONED * 0.4));
    await t.settle({ max: 2000 });
  };
  const look = async () => (await t.evaluate(zoneRead())) ?? {};
  /** Pose la vue, puis rend la place à l'écran d'un point en mètres autour du premier endroit. */
  const view = async (east, north, zoom) => {
    const c = at(PLACES[0], east, north);
    await t.commonPoint();
    // Prise en main, comme par un toucher : une trace lue plus tard ne recadre plus la carte.
    await t.evaluate(`document.querySelector('.outings-map').dispatchEvent(new Event('pointerdown')); window.__carte.setView([${c.lat}, ${c.lon}], ${zoom}, { animate: false }); 'ok'`);
    await t.settle({ max: 1500 });
  };
  const spot = async (east, north) => {
    const c = at(PLACES[0], east, north);
    await t.commonPoint();
    return t.evaluate(`(() => { const p = window.__carte.latLngToContainerPoint([${c.lat}, ${c.lon}]); const r = document.querySelector('.outings-map').getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
  };
  /** Glisse d'un point à l'autre, à la souris ou d'un doigt, en `steps` pas. */
  const drag = async (from, to, { touch = false, steps = 6, release = true } = {}) => {
    const step = (k) => ({ x: from.x + ((to.x - from.x) * k) / steps, y: from.y + ((to.y - from.y) * k) / steps });
    if (touch) await t.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 1 }] });
    else await t.mouse('mousePressed', from.x, from.y);
    for (let k = 1; k <= steps; k++) {
      if (touch) await t.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...step(k), id: 1 }] });
      else await t.mouse('mouseMoved', step(k).x, step(k).y);
      await t.wait(20);
    }
    if (!release) return;
    if (touch) await t.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await t.mouse('mouseReleased', to.x, to.y);
    await t.wait(200);
  };
  /** Carré ou rond de `halfM` autour d'un point, tracé comme le ferait l'utilisateur. */
  const trace = async (kind, halfM, east, north, options) => {
    await t.clickText(kind, '.outing-zone-bar button');
    const from = kind === 'rond' ? await spot(east, north) : await spot(east - halfM, north + halfM);
    await drag(from, kind === 'rond' ? await spot(east + halfM, north) : await spot(east + halfM, north - halfM), options);
  };
  /** Traces du dernier dessin complet, après un glissement d'un pixel qui le provoque. */
  const drawnNow = async () => {
    await t.commonPoint();
    await t.evaluate(`window.__dessins.length = 0; window.__carte.panBy([1, 0], { animate: false }); 'ok'`);
    await t.wait(300);
    return t.evaluate(`Math.max(0, ...window.__dessins.map((d) => d.strokes))`);
  };
  const escape = async () => {
    await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await t.wait(150);
  };
  /** Choisit un tri : `field` 0 pour le premier, 1 pour le second. */
  const sortBy = async (field, label) => {
    await t.click(`[...document.querySelectorAll('.outing-results .session-sort__button')][${field}]`);
    await t.waitFor(`Boolean(document.querySelector('.session-sort__sheet'))`, { timeout: 2000 });
    await t.click(`[...document.querySelectorAll('.session-sort__sheet [role=option]')].find((o) => o.textContent.trim() === ${JSON.stringify(label)})`);
    await t.wait(150);
  };
  const fits = async (test, label, shot = true) => {
    await t.settle({ max: 1500 });
    const problems = await t.evaluate(zoneOverflow());
    test(`zone, ${label} : rien ne déborde`, problems === '', problems);
    if (shot) await t.shoot(`carte-zone-${label.replace(/[^a-z0-9]+/gi, '-')}`);
  };
  const list = async () => (await t.evaluate(selectionRead())) ?? {};
  /** Attend la page de liste, ses traces lues. */
  const listOpen = async () => {
    await t.waitFor(`location.pathname === '/carte/sorties' && document.querySelectorAll('.lib-row').length > 0 && !document.querySelector('.selection-head__text')?.textContent.includes('Lecture des sorties')`, { timeout: 15_000 });
    await t.settle();
    return list();
  };
  /** « Voir les n sorties » : la page de liste (lot 378). */
  const openList = async () => {
    await t.click('.outing-zone-actions__show');
    return listOpen();
  };
  /** « Voir sur la carte » : la carte avec elles seules et leur petite liste. */
  const showOnMap = async () => {
    await t.clickText('Voir sur la carte', '.selection-head a');
    await t.waitFor(`location.pathname === '/carte' && Boolean(document.querySelector('.outing-results')) && Boolean(document.querySelector('.outings-map .leaflet-top'))`, { timeout: 5000 });
    await t.settle();
    await t.commonPoint();
  };
  /** Retour du navigateur, jusqu'à ce que `ready` soit vrai. */
  const back = async (ready) => {
    await t.evaluate(`history.back(); 'ok'`);
    await t.waitFor(ready, { timeout: 5000 });
    await t.settle();
    await t.commonPoint();
  };
  const listFits = async (test, label, shot = true) => {
    await t.settle();
    const problems = await t.evaluate(selectionOverflow());
    test(`page de liste, ${label} : rien ne déborde`, problems === '', problems);
    if (shot) await t.shoot(`selection-${label.replace(/[^a-z0-9]+/gi, '-')}`);
  };
  /** La carte est là, sans liste. */
  const ON_MAP = `location.pathname === '/carte' && !document.querySelector('.outing-results') && Boolean(document.querySelector('.outings-map .leaflet-top'))`;
  return { COMMON_AT, ON_MAP, fill, look, view, spot, drag, trace, drawnNow, escape, sortBy, fits, list, listOpen, openList, showOnMap, back, listFits };
}
/** Zone, liste et retours, à la souris. */
async function zoneDesktop(t, test) {
  const { COMMON_AT, ON_MAP, fill, look, view, spot, drag, trace, drawnNow, escape, sortBy, fits, list, listOpen, openList, showOnMap, back, listFits } = zoneTools(t);
  await fill();
  // La zone du point commun : les trois sorties, carré puis rond.
  await view(...COMMON_AT, 15);
  await t.click('.outing-zone-button');
  let page = await look();
  test('zone : le bouton passe en tracé, la carte ne glisse plus', page.button === 'true' && page.bar === "Tirez d'un coin à l'autre" && page.dragging === false, JSON.stringify(page));
  await fits(test, '1440-trace');
  const before = await t.evaluate(VIEW);
  await t.evaluate(`window.__dessins.length = 0; 'ok'`);
  await trace('carré', 120, ...COMMON_AT);
  page = await look();
  test('zone carrée au point commun : ses trois sorties', page.show === 'voir les 3 sorties' && page.handles === 2, JSON.stringify(page));
  test('le relâcher n’ouvre pas de fiche, le trait ne déplace pas la carte et ne redessine aucune trace', !page.card && page.dragging === true && (await t.evaluate(VIEW)) === before && (await t.evaluate(`window.__dessins.filter((d) => d.strokes > 0).length`)) === 0, JSON.stringify([page, before, await t.evaluate(VIEW)]));
  await fits(test, '1440-posee');
  // Zone posée : la carte glisse, un clic sur une trace n'ouvre rien, une poignée change la zone.
  const common = await spot(...COMMON_AT);
  await t.mouse('mousePressed', common.x, common.y);
  await t.mouse('mouseReleased', common.x, common.y);
  await t.wait(200);
  await drag({ x: common.x, y: common.y + 250 }, { x: common.x + 60, y: common.y + 250 });
  page = await look();
  test('zone posée : la carte glisse, la zone reste, aucune fiche', (await t.evaluate(VIEW)) !== before && page.show === 'voir les 3 sorties' && !page.card, JSON.stringify([page, await t.evaluate(VIEW)]));
  // Le coin du haut descend sous le point commun : aucune trace ne va plus au sud.
  await drag(await spot(-1500 - 120, -4300 + 120), await spot(-1500 - 100, -4300 - 80));
  page = await look();
  test('la poignée d’un coin réduit le carré : plus aucune sortie', page.show === 'aucune sortie ici' && !page.card, JSON.stringify(page));
  await t.clickText('Effacer');
  page = await look();
  test('« Effacer » rend le tracé', page.bar !== null && page.show === null && page.handles === 0, JSON.stringify(page));
  const at0 = await spot(...COMMON_AT);
  await drag(at0, { x: at0.x + 9, y: at0.y + 9 });
  page = await look();
  test('un trait trop court est ignoré, on reste en tracé', page.bar !== null && page.show === null && !page.card, JSON.stringify(page));
  await trace('rond', 120, ...COMMON_AT);
  page = await look();
  test('zone ronde au point commun : les trois mêmes', page.show === 'voir les 3 sorties', JSON.stringify(page));
  // La page de liste (lot 378), le retour du navigateur, puis « Voir sur la carte ».
  await t.commonPoint();
  const posed = await t.evaluate(VIEW);
  let open = await openList();
  test('« Voir les 3 sorties » ouvre la page de liste, sans onglet pour une seule activité', open.title === 'sorties de la zone' && open.count === '3 sorties' && open.rows === 3 && open.previews === 3 && open.text === '' && open.tabs.length === 0, JSON.stringify(open));
  await back(ON_MAP);
  await t.commonPoint();
  page = await look();
  test('le retour du navigateur rend la carte, la zone posée, sans liste, à la même vue', page.show === 'voir les 3 sorties' && page.handles === 2 && page.title === null && sameView(await t.evaluate(VIEW), posed), JSON.stringify([page, posed, await t.evaluate(VIEW)]));
  await openList();
  await showOnMap();
  page = await look();
  test('la liste : trois lignes, leur sport seul, trois traces', page.rows === 3 && page.title === '3 sorties dans la zone' && JSON.stringify(page.families) === '["Voile, 3 sorties"]' && page.button === null && page.handles === 0 && (await drawnNow()) === 3, JSON.stringify([page, await drawnNow()]));
  await fits(test, '1440-liste');
  // Échap, puis le retour d'Android : la liste, la zone, la page.
  await escape();
  await t.settle();
  page = await look();
  test('Échap ferme la liste, la zone reste, à la vue d’avant', page.title === null && page.show === 'voir les 3 sorties' && page.handles === 2 && sameView(await t.evaluate(VIEW), posed), JSON.stringify([page, posed, await t.evaluate(VIEW)]));
  // Retour, retour : la page, puis la carte d'avant.
  await back(`location.pathname === '/carte/sorties' && document.querySelectorAll('.lib-row').length === 3`);
  await back(ON_MAP);
  page = await look();
  test('deux retours du navigateur depuis « Voir sur la carte » : la zone est encore posée', page.show === 'voir les 3 sorties' && page.handles === 2, JSON.stringify(page));
  await escape();
  page = await look();
  test('puis la zone, la carte reste', page.button === 'false' && page.show === null && page.dragging === true && (await t.evaluate(`location.pathname`)) === '/carte', JSON.stringify(page));
  // Vue des anneaux : le trait part d'un anneau, sans y mener, et les sorties se comptent sans être dessinées.
  await view(0, 0, 9);
  await t.waitFor(RINGS);
  await t.click('.outing-zone-button');
  const ring = await t.evaluate(`(() => { const r = document.querySelector('.outings-ring svg').getBoundingClientRect(); return { x: r.left + r.width / 2 - 25, y: r.top + r.height / 2 }; })()`);
  const wide = await t.evaluate(VIEW);
  await drag(ring, { x: ring.x + 50, y: ring.y + 30 });
  page = await look();
  test('dans la vue des anneaux, le trait compte les sorties et la vue ne change pas', /^voir les \d+ sorties$/.test(page.show ?? '') && await t.evaluate(RINGS) && (await t.evaluate(VIEW)) === wide, JSON.stringify([page.show, wide, await t.evaluate(VIEW)]));
  await escape();
  await view(...COMMON_AT, 15);
  await t.click('.outing-zone-button');
  test('le retour d’Android quitte le tracé', (await t.evaluate(`window.trackerBack()`)) === 'layer');
  await t.wait(150);
  page = await look();
  test('et rend le glissement', page.button === 'false' && page.dragging === true, JSON.stringify(page));

  // Une zone au départ des sorties : plusieurs sports, filtres et tris. Le nombre ne tient pas à quelques mètres près.
  const half = [300, 320, 340, 360, 280, 260].find((h) => passing(h - 12, 0, 0).length === passing(h + 12, 0, 0).length) ?? 300;
  const through = passing(half, 0, 0);
  const onFoot = through.filter((s) => s.family === 'course').length;
  await view(0, 0, 15);
  await t.click('.outing-zone-button');
  await trace('carré', half, 0, 0);
  page = await look();
  test('zone au départ : le nombre du bouton', page.show === `voir les ${through.length} sorties`, `${page.show}, attendu ${through.length}`);
  open = await openList();
  const tabCounts = open.tabs.slice(1).map((tab) => Number(/\((\d+)\)/.exec(tab)?.[1]));
  test('page de liste : autant de lignes que le bouton, un onglet par activité', open.rows === through.length && open.count === `${through.length} sorties` && open.tabs[0] === `tous (${through.length}) *` && tabCounts.length > 1 && tabCounts.reduce((sum, n) => sum + n, 0) === through.length, JSON.stringify([open.rows, open.count, open.tabs]));
  await listFits(test, '1440x900');
  // Un onglet, deux tris, une ligne du bas : l'analyse, puis la même page.
  const biggest = tabCounts.indexOf(Math.max(...tabCounts)) + 1;
  await t.click(`document.querySelectorAll('.lib-bar .ui-tab')[${biggest}]`);
  await t.wait(200);
  const pageSort = async (field, label) => {
    await t.click(`[...document.querySelectorAll('.lib-bar .session-sort__button')][${field}]`);
    await t.waitFor(`Boolean(document.querySelector('.session-sort__sheet'))`, { timeout: 2000 });
    await t.click(`[...document.querySelectorAll('.session-sort__sheet [role=option]')].find((o) => o.textContent.trim() === ${JSON.stringify(label)})`);
    await t.wait(150);
  };
  const byDate = (await list()).names;
  await pageSort(0, 'distance');
  const byDistance = await list();
  test('un onglet réduit la liste, un tri la réordonne', byDate.length === tabCounts[biggest - 1] && byDistance.names.length === byDate.length && byDistance.names.join() !== byDate.join() && byDistance.groups.length === 0, JSON.stringify([byDate.length, tabCounts, byDistance.names.length]));
  await pageSort(1, 'v. max');
  open = await list();
  test('deux tris : des paliers, qui font tout l’onglet', open.groups.length > 1 && open.groups.reduce((sum, g) => sum + Number(/(\d+) sorties?$/.exec(g)?.[1]), 0) === byDate.length, open.groups.join(' | '));
  await listFits(test, '1440x900-deux-tris', false);
  await t.evaluate(`[...document.querySelectorAll('.lib-row')].at(-1).scrollIntoView({ block: 'center' }); 'ok'`);
  await t.settle();
  open = await list();
  await t.click(`[...document.querySelectorAll('.lib-row__main')].at(-1)`);
  test('une ligne ouvre son analyse', await t.waitFor(`location.pathname.endsWith('/analyse') && location.search.includes('depuis=selection')`));
  const LIST_BACK = `[...document.querySelectorAll('.an-page a, .an-sheet a')].find((a) => a.textContent.includes('Sorties de la zone'))`;
  await t.waitFor(`Boolean(${LIST_BACK})`, { timeout: 15_000 });
  await t.click(LIST_BACK);
  let again = await listOpen();
  test('son retour rend la page : même onglet, mêmes lignes, même défilement', open.scroll > 0 && JSON.stringify([again.tabs, again.names, again.scroll]) === JSON.stringify([open.tabs, open.names, open.scroll]), JSON.stringify([open.tabs, again.tabs, open.scroll, again.scroll]));
  // Partie par la barre du haut puis revenue, sans rechargement : le tri gardé au retour de l'analyse est oublié.
  await t.click(`document.querySelector('.shell-toplink[href="/parametres"]')`);
  await t.waitFor(`location.pathname === '/parametres'`, { timeout: 5000 });
  await t.evaluate(`history.back(); 'ok'`);
  again = await listOpen();
  test('quittée pour une autre page puis rouverte : triée par date', again.groups.length === 0 && again.names.join() === byDate.join(), JSON.stringify([again.names, byDate, again.groups]));
  // Rechargée, l'adresse suffit : même page, puis la carte sans vue d'avant.
  await t.go(await t.evaluate(`location.pathname + location.search`), 5000);
  again = await listOpen();
  test('rechargée, la même page, triée par date', JSON.stringify(again.tabs) === JSON.stringify(open.tabs) && again.groups.length === 0 && again.names.join() === byDate.join(), JSON.stringify([open.tabs, again.tabs, again.rows, again.groups]));
  await showOnMap();
  page = await look();
  test('autant de lignes que de traces', page.rows === through.length && page.title === `${through.length} sorties dans la zone` && (await drawnNow()) === through.length, JSON.stringify([page.title, page.rows, await drawnNow()]));
  const framed = await t.evaluate(VIEW);
  await t.click(`[...document.querySelectorAll('.outing-results .outings-family')].find((f) => f.getAttribute('aria-label').startsWith('À pied'))`);
  await t.wait(300);
  page = await look();
  const left = through.length - onFoot;
  test('sport éteint : lignes et traces suivent, la carte ne bouge pas', onFoot > 0 && page.rows === left && page.title === `${left} sorties dans la zone` && page.families.some((f) => f === `À pied, ${onFoot} sorties (éteinte)`) && (await t.evaluate(VIEW)) === framed && (await drawnNow()) === left, JSON.stringify([page.title, page.rows, page.families, onFoot]));
  await t.click(`[...document.querySelectorAll('.outing-results .outings-family')].find((f) => f.getAttribute('aria-label').startsWith('À pied'))`);
  await sortBy(0, 'distance');
  await sortBy(1, 'v. max');
  page = await look();
  test('deux tris : des paliers de distance, qui font toute la liste', page.groups.length > 1 && page.groups.every((g) => /km|\bm\b/.test(g)) && page.groups.reduce((sum, g) => sum + Number(/(\d+) sorties?$/.exec(g)?.[1]), 0) === through.length && page.rows === through.length, page.groups.join(' | '));
  test('triée par vitesse max, elle s’écrit aussi à pied', await t.evaluate(`[...document.querySelectorAll('.outing-result__stats')].every((s) => s.textContent.includes('max ') || s.textContent.includes('vague'))`));
  await fits(test, '1440-deux-tris');
  // Une ligne au milieu, son analyse, et retour à la même liste.
  const middle = Math.floor(through.length / 2);
  await t.click(`[...document.querySelectorAll('.outing-result__main')][${middle}]`);
  await t.wait(200);
  page = await look();
  test('toucher une ligne met sa trace en relief', page.selected !== null && page.raised, JSON.stringify(page.selected));
  await drawnNow();
  const listView = await t.evaluate(VIEW);
  const chosen = page.selected;
  await t.clickText('Ouvrir la sortie');
  test('« Ouvrir la sortie » ouvre son analyse', await t.waitFor(`location.pathname.endsWith('/analyse') && location.search.includes('depuis=carte')`));
  const BACK = `[...document.querySelectorAll('.an-page a, .an-sheet a')].find((a) => a.textContent.includes('Carte des activités'))`;
  await t.waitFor(`Boolean(${BACK})`, { timeout: 15_000 });
  await t.click(BACK);
  await t.waitFor(`Boolean(document.querySelector('.outing-results'))`);
  await t.settle({ max: 3000 });
  await t.commonPoint();
  page = await look();
  test('le retour rend la même liste, la même ligne, la même vue', page.rows === through.length && page.groups.length > 1 && page.selected === chosen && page.raised && sameView(await t.evaluate(VIEW), listView), JSON.stringify([page.rows, page.selected, chosen, listView, await t.evaluate(VIEW)]));
  test('et sa ligne en vue', await t.evaluate(`(() => { const r = document.querySelector('.outing-result__main[aria-pressed=true]').getBoundingClientRect(); const p = document.querySelector('.outings-panel').getBoundingClientRect(); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1; })()`));
  test('Échap y ferme encore la liste d’abord', await (async () => { await escape(); const p = await look(); return p.title === null && p.show === `voir les ${through.length} sorties`; })());
  // Un sport éteint et une période : la page compte comme le bouton, et le dit.
  await t.click(`[...document.querySelectorAll('.outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo'))`);
  await t.evaluate(WINDOW_CURSOR('from', 0.6));
  await t.wait(200);
  const filtered = (await look()).show;
  const some = Number(/voir les (\d+) sorties/.exec(filtered)?.[1]);
  open = some > 0 ? await openList() : {};
  test('filtres de la carte : même nombre, dits en une ligne', some > 0 && some < through.length && open.rows === some && /^Filtres de la carte : d'aujourd'hui au .+ \d{4}, sans Vélo$/.test(open.text), JSON.stringify([filtered, open.rows, open.text]));
  await listFits(test, '1440x900-filtres');
  await back(ON_MAP);
  await t.click(`[...document.querySelectorAll('.outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo'))`);
  await t.evaluate(WINDOW_CURSOR('from', 1));
  await openList();
  for (const [width, height, theme] of [[1000, 700], [1100, 700], [3440, 1300], [1440, 900, 'dark']]) {
    await t.size(width, height);
    await t.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme ?? 'light')}`);
    await listFits(test, `${width}x${height}${theme ? '-sombre' : ''}`, theme !== undefined);
  }
  await showOnMap();
  for (const [width, height, theme] of [[1000, 700], [1280, 420], [3440, 1300], [1440, 900, 'dark']]) {
    await t.size(width, height);
    await t.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme ?? 'light')}`);
    await fits(test, `${width}x${height}${theme ? '-sombre' : ''}-liste`, width !== 1280);
    await escape();
    await fits(test, `${width}x${height}${theme ? '-sombre' : ''}-posee`, Boolean(theme));
    await t.clickText('Effacer');
    await fits(test, `${width}x${height}${theme ? '-sombre' : ''}-trace`, false);
    // Le glissement est rendu même si la page part en plein tracé.
    const c = await t.evaluate(`(() => { const r = document.querySelector('.outings-map').getBoundingClientRect(); return { x: r.right - 260, y: r.top + r.height / 2 }; })()`);
    await drag(c, { x: c.x + 120, y: c.y + 80 });
    await t.wait(100);
    if (!(await look()).show?.startsWith('voir')) {
      await t.clickText('Effacer');
      await view(0, 0, 13);
      await trace('carré', 400, 0, 0);
    }
    await openList();
    await showOnMap();
  }
  // Adresse sans sélection lisible : la carte.
  await t.go('/carte/sorties?zone=rect,1,2', 5000);
  test('une adresse abîmée mène à la carte', await t.waitFor(`location.pathname === '/carte' && location.search === ''`, { timeout: 3000 }));
}
/** Zone au doigt : trait, pincement, second doigt, reprise par le système, liste sous la carte. */
async function zonePhone(t, test) {
  const { COMMON_AT, ON_MAP, fill, look, view, spot, drag, trace, drawnNow, escape, fits, openList, showOnMap, listFits } = zoneTools(t);
  await t.size(390, 844, { mobile: true, scale: 2 });
  await fill();
  await view(...COMMON_AT, 14);
  const zoomNow = () => t.evaluate(`window.__carte.getZoom()`);
  const touch = (type, ...points) => t.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id: id + 1 })) });
  /** Deux doigts qui s'écartent autour d'un point, le premier déjà posé si `held`. */
  const pinch = async ({ x, y }, held = false) => {
    if (!held) await touch('touchStart', [x - 30, y]);
    await touch('touchStart', [x - 30, y], [x + 30, y]);
    for (let k = 1; k <= 8; k++) {
      await touch('touchMove', [x - 30 - 8 * k, y], [x + 30 + 8 * k, y]);
      await t.wait(20);
    }
    // Un doigt se lève, l'autre bouge encore : il ne trace rien.
    await touch('touchEnd', [x - 94, y]);
    await touch('touchMove', [x - 94, y + 60]);
    await touch('touchEnd');
    await t.settle({ max: 1500 });
  };
  await t.click('.outing-zone-button');
  let page = await look();
  test('zone au doigt : le tracé, sans les pastilles des endroits', page.bar !== null && page.dragging === false && await t.evaluate(`!document.querySelector('.outings-foot') && getComputedStyle(document.querySelector('.outings-map')).touchAction === 'none'`), JSON.stringify(page));
  await fits(test, '390x844-trace');
  const middle = await spot(...COMMON_AT);
  let from = await zoomNow();
  await pinch(middle);
  page = await look();
  test('en tracé, deux doigts zooment, sans poser de zone', (await zoomNow()) > from && page.bar !== null && page.show === null, `zoom ${from} → ${await zoomNow()}, ${JSON.stringify(page)}`);
  await view(...COMMON_AT, 14);
  from = await zoomNow();
  await drag({ x: middle.x - 90, y: middle.y }, { x: middle.x - 30, y: middle.y }, { touch: true, release: false });
  await pinch(middle, true);
  page = await look();
  test('un second doigt abandonne le trait et rend le zoom', (await zoomNow()) > from && page.bar !== null && page.show === null && await t.evaluate(`!document.querySelector('.leaflet-zone-pane path')`), `zoom ${from} → ${await zoomNow()}, ${JSON.stringify(page)}`);
  await view(...COMMON_AT, 14);
  await drag(middle, { x: middle.x + 60, y: middle.y + 60 }, { touch: true, release: false });
  const drafted = await t.evaluate(`Boolean(document.querySelector('.leaflet-zone-pane path'))`);
  await touch('touchCancel');
  await t.wait(150);
  page = await look();
  test('un trait repris par le système est abandonné, on reste en tracé', drafted && page.bar !== null && page.show === null && await t.evaluate(`!document.querySelector('.leaflet-zone-pane path')`), JSON.stringify(page));
  await t.click('.outing-zone-button');
  page = await look();
  test('« Zone » de nouveau : le tracé finit, le glissement est rendu', page.button === 'false' && page.dragging === true, JSON.stringify(page));
  let was = await t.evaluate(VIEW);
  await drag(middle, { x: middle.x + 80, y: middle.y }, { touch: true });
  await t.settle({ max: 1500 });
  test('un doigt glisse la carte', (await t.evaluate(VIEW)) !== was);
  await view(...COMMON_AT, 14);
  await t.click('.outing-zone-button');
  await trace('carré', 250, ...COMMON_AT, { touch: true });
  page = await look();
  test('zone carrée au doigt : les trois sorties, sans fiche', page.show === 'voir les 3 sorties' && !page.card && page.dragging === true, JSON.stringify(page));
  await fits(test, '390x844-posee');
  was = await t.evaluate(VIEW);
  await drag({ x: middle.x, y: middle.y + 140 }, { x: middle.x + 70, y: middle.y + 140 }, { touch: true });
  await t.settle({ max: 1500 });
  page = await look();
  test('zone posée : un doigt glisse la carte', (await t.evaluate(VIEW)) !== was && page.show === 'voir les 3 sorties', JSON.stringify(page));
  await t.commonPoint();
  from = await zoomNow();
  await pinch(await spot(...COMMON_AT));
  test('et deux doigts zooment', (await zoomNow()) > from && (await look()).show === 'voir les 3 sorties');
  await view(...COMMON_AT, 14);
  was = await t.evaluate(VIEW);
  await drag(await spot(-1500 - 250, -4300 + 250), await spot(-1500 - 200, -4300 - 150), { touch: true });
  page = await look();
  test('une poignée au doigt change la zone, pas la carte', page.show === 'aucune sortie ici' && (await t.evaluate(VIEW)) === was, JSON.stringify([page, was, await t.evaluate(VIEW)]));
  await t.clickText('Effacer');
  await trace('rond', 250, ...COMMON_AT, { touch: true });
  await view(-1000, -3500, 13);
  const chosenView = await t.evaluate(VIEW);
  const open = await openList();
  test('la page de liste au téléphone : trois lignes et leurs vignettes', open.rows === 3 && open.previews === 3 && open.count === '3 sorties', JSON.stringify(open));
  test('le retour d’Android y rend la carte, la zone posée', (await t.evaluate(`window.trackerBack()`)) === 'page' && await t.waitFor(ON_MAP) && await (async () => { await t.settle(); await t.commonPoint(); const p = await look(); return p.show === 'voir les 3 sorties' && p.handles === 2 && sameView(await t.evaluate(VIEW), chosenView); })(), JSON.stringify([await look(), chosenView, await t.evaluate(VIEW)]));
  await openList();
  await showOnMap();
  page = await look();
  const share = await t.evaluate(`document.querySelector('.outings-stage').getBoundingClientRect().height / document.querySelector('.outings').getBoundingClientRect().height`);
  test('la carte en haut, la liste dessous : trois lignes, trois traces', page.rows === 3 && page.title === '3 sorties dans la zone' && Math.abs(share - 0.43) < 0.02 && (await drawnNow()) === 3, JSON.stringify([page, share, await drawnNow()]));
  const p = await spot(...COMMON_AT);
  await touch('touchStart', [p.x, p.y]);
  await touch('touchEnd');
  test('toucher une trace choisit sa ligne', await t.waitFor(`Boolean(document.querySelector('.outing-result__main[aria-pressed=true]')) && Boolean(document.querySelector('.leaflet-sortie-choisie-pane path')) && !document.querySelector('.outing-card')`, { timeout: 2000 }), JSON.stringify(await look()));
  await t.settle({ max: 1500 });
  test('et la liste y vient', await t.evaluate(`(() => { const r = document.querySelector('.outing-result__main[aria-pressed=true]').getBoundingClientRect(); const s = document.querySelector('.outings-sheet').getBoundingClientRect(); return r.top >= s.top - 1 && r.bottom <= s.bottom + 1; })()`));
  await fits(test, '390x844-liste');
  test('le retour d’Android ferme la liste', (await t.evaluate(`window.trackerBack()`)) === 'layer');
  await t.settle({ max: 1500 });
  await t.commonPoint();
  test('et rend la vue d’avant', sameView(await t.evaluate(VIEW), chosenView), `${chosenView} | ${await t.evaluate(VIEW)}`);
  test('puis la zone, puis la page', (await t.evaluate(`window.trackerBack()`)) === 'layer' && await (async () => { await t.wait(150); return (await t.evaluate(`window.trackerBack()`)) === 'page'; })());
  await t.waitFor(`location.pathname === '/'`);
  for (const [width, height, theme] of [[320, 640], [360, 740], [844, 390], [740, 360], [390, 844], [390, 844, 'dark']]) {
    const label = `${width}x${height}${theme ? '-sombre' : ''}`;
    await t.size(width, height, { mobile: true, scale: 2 });
    await t.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme ?? 'light')}`);
    await t.move('/carte');
    await t.waitFor(`Boolean(document.querySelector('.outing-zone-button'))`);
    await t.settle({ max: 1500 });
    await view(0, 0, 13);
    await t.click('.outing-zone-button');
    await fits(test, `${label}-trace`, width === 320);
    await trace('carré', 500, 0, 0, { touch: true });
    await fits(test, `${label}-posee`, false);
    test(`${label} : une zone au départ des sorties`, /^voir les \d+ sorties$/.test((await look()).show ?? ''), JSON.stringify(await look()));
    await openList();
    await listFits(test, label, width < 400);
    await showOnMap();
    await t.click('.outing-result__main');
    await fits(test, `${label}-liste`, theme !== undefined || width === 320 || width === 844);
    await escape();
    await escape();
    await t.move('/accueil');
    await t.waitFor(`!document.querySelector('.outings-map')`);
  }
}
/** Sorties du cas des semblables (lot 374), en plus de celles de la zone : une grande boucle à l'écart, faite de plusieurs façons. */
function similarSessions() {
  const loop = [[0, 0], [-2000, 300], [-4500, 200], [-5000, 1800], [-3500, 2600], [-1500, 1700], [-300, 600], [0, 0]];
  const half = loop.slice(0, 4);
  /** À quelques mètres, comme un autre jour. */
  const shifted = (path, m) => path.map(([e, n]) => [e + m, n - m]);
  const place = PLACES[0];
  const session = (rank, family, vertices) => ({ i: 400 + rank, place, family, sport: SHAPES[family].sport, speed: SHAPES[family].speed, vertices });
  return [
    session(0, 'course', loop),
    session(1, 'course', shifted([...loop].reverse(), 5)),
    session(2, 'course', shifted([...loop.slice(3, -1), ...loop.slice(0, 4)], -4)),
    session(3, 'velo', shifted(loop, 8)),
    // Pas semblables : la boucle deux fois, sa moitié aller et retour, et la même en wing, par une pointe à l'ouest.
    session(4, 'course', [...loop, ...loop.slice(1)]),
    session(5, 'course', [...half, ...[...half].reverse().slice(1)]),
    session(6, 'voile', [...half, [-5600, 1800], ...loop.slice(3)]),
  ];
}
/** Outils des cas des semblables : au-dessus de ceux de la zone, le menu d'une trace. */
function similarTools(t) {
  const tools = zoneTools(t);
  return {
    ...tools,
    /** Coin ouest de la boucle, où ne passent que ses sorties ; la pointe, où ne passe que la wing. */
    CORNER: [-5000, 1800],
    SPIKE: [-5550, 1800],
    SIMILAR_FAMILIES: '["À pied, 3 sorties","Vélo, 1 sortie"]',
    fill: () => tools.fill(similarSessions()),
    rightClick: async ({ x, y }) => {
      for (const type of ['mousePressed', 'mouseReleased']) await t.send('Input.dispatchMouseEvent', { type, x, y, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1 });
      await t.wait(200);
    },
    /** « Sorties semblables » du menu : la page de liste (lot 378). */
    similar: async () => {
      await t.clickText('Sorties semblables', '.outing-menu button');
      return tools.listOpen();
    },
  };
}
/** Sorties semblables à la souris : menu, liste, fiche, voile, retour d'une analyse. */
async function similarDesktop(t, test) {
  const { CORNER, SPIKE, SIMILAR_FAMILIES, ON_MAP, fill, look, view, spot, rightClick, similar, drawnNow, escape, fits, trace, list, listOpen, showOnMap, back, listFits } = similarTools(t);
  await fill();
  await view(...CORNER, 15);
  // Un sport éteint sur la carte : les semblables le montrent quand même, et la carte le garde éteint.
  await t.click(`[...document.querySelectorAll('.outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo'))`);
  await t.evaluate(`window.__menus = []; addEventListener('contextmenu', (e) => setTimeout(() => window.__menus.push(e.defaultPrevented)), true); 'ok'`);
  await t.commonPoint();
  const before = await t.evaluate(VIEW);
  const corner = await spot(...CORNER);
  await rightClick({ x: corner.x, y: corner.y - 250 });
  test('semblables : clic droit hors d’une trace, ni menu ni celui du navigateur', (await look()).menu === null && JSON.stringify(await t.evaluate(`window.__menus`)) === '[true]', JSON.stringify([(await look()).menu, await t.evaluate(`window.__menus`)]));
  await rightClick(corner);
  let page = await look();
  test('clic droit sur une trace : son nom, sa date, les deux entrées, la trace en relief', /^Course\S* · Baie des Pins, .*\d{4} Ouvrir la sortie Sorties semblables$/i.test(page.menu ?? '') && page.raised && !page.card, JSON.stringify(page));
  await fits(test, '1440-menu');
  await escape();
  page = await look();
  test('Échap ferme le menu, et lui seul', page.menu === null && !page.raised && (await t.evaluate(`location.pathname`)) === '/carte', JSON.stringify(page));
  await rightClick(corner);
  test('le retour d’Android aussi', (await t.evaluate(`window.trackerBack()`)) === 'layer' && await t.waitFor(`!document.querySelector('.outing-menu') && location.pathname === '/carte'`, { timeout: 1000 }));
  // Près du coin de la carte, le menu se décale pour tenir.
  const edge = await t.evaluate(`(() => { const r = document.querySelector('.outings-map').getBoundingClientRect(); const p = window.__carte.latLngToContainerPoint([${at(PLACES[0], ...CORNER).lat}, ${at(PLACES[0], ...CORNER).lon}]); window.__carte.panBy([p.x - (r.width - 80), p.y - (r.height - 40)], { animate: false }); return { x: r.right - 80, y: r.bottom - 40 }; })()`);
  await t.settle();
  await rightClick(edge);
  test('au bord de la carte, le menu reste entier', (await look()).menu !== null);
  await fits(test, '1440-menu-au-bord');
  await escape();
  await view(...CORNER, 15);

  await rightClick(corner);
  let open = await similar();
  test('« Sorties semblables » ouvre la page de liste, le sport éteint de la carte compris', open.title === 'sorties semblables' && open.count === '4 sorties' && open.rows === 4 && open.previews === 4 && open.tabs.length === 3 && open.tabs[0] === 'tous (4) *', JSON.stringify(open));
  test('elle dit de quelle sortie', /^Même trajet que Course\S* · Baie des Pins, .*\d{4}, dans un sens ou dans l'autre$/i.test(open.text ?? ''), open.text);
  await listFits(test, '1440x900-semblables');
  await back(ON_MAP);
  await t.commonPoint();
  test('le retour du navigateur rend la carte, même vue, même sport éteint', sameView(await t.evaluate(VIEW), before) && await t.evaluate(`document.querySelectorAll('.outings-family[aria-pressed=false]').length === 1`), `${before} | ${await t.evaluate(VIEW)}`);
  await rightClick(corner);
  await similar();
  await showOnMap();
  page = await look();
  test('la liste : à l’endroit, à l’envers, partie d’ailleurs, à vélo ; sans intrus, la sortie de départ marquée', page.rows === 4 && page.title === '4 sorties semblables' && JSON.stringify(page.families) === SIMILAR_FAMILIES && page.sources === 1 && page.menu === null, JSON.stringify(page));
  test('sa note dit de quelle sortie', /^Même trajet que Course\S* · Baie des Pins, .*\d{4}, dans un sens ou dans l'autre$/i.test(page.note ?? ''), page.note);
  test('elles seules sur la carte', (await drawnNow()) === 4, String(await drawnNow()));
  test('toute la boucle est dans la vue, à droite du panneau', await t.evaluate(`(() => {
    const p = document.querySelector('.outings-panel').getBoundingClientRect();
    const m = document.querySelector('.outings-map').getBoundingClientRect();
    return ${JSON.stringify([[-5000, 1800], [-3500, 2600], [0, 0]].map(([e, n]) => at(PLACES[0], e, n)))}.every(({ lat, lon }) => { const q = window.__carte.latLngToContainerPoint([lat, lon]); return m.left + q.x > p.right && q.x < m.width && q.y > 0 && q.y < m.height; });
  })()`));
  await fits(test, '1440-semblables');
  // Une autre ligne que la première, son analyse, et retour à la même liste.
  await t.click(`[...document.querySelectorAll('.outing-result__main')][1]`);
  await t.wait(200);
  await t.commonPoint();
  const listView = await t.evaluate(VIEW);
  const chosen = (await look()).selected;
  await t.clickText('Ouvrir la sortie');
  await t.waitFor(`location.pathname.endsWith('/analyse') && location.search.includes('depuis=carte')`);
  const BACK = `[...document.querySelectorAll('.an-page a, .an-sheet a')].find((a) => a.textContent.includes('Carte des activités'))`;
  await t.waitFor(`Boolean(${BACK})`, { timeout: 15_000 });
  await t.click(BACK);
  await t.waitFor(`Boolean(document.querySelector('.outing-results'))`);
  await t.settle();
  await t.commonPoint();
  page = await look();
  test('le retour d’une analyse rend la même liste, la même ligne, la même vue', page.title === '4 sorties semblables' && page.rows === 4 && page.sources === 1 && page.selected === chosen && sameView(await t.evaluate(VIEW), listView), JSON.stringify([page, chosen, listView, await t.evaluate(VIEW)]));
  // De la liste, une autre recherche : la vue à rendre reste celle de la carte.
  await rightClick(await spot(...CORNER));
  await similar();
  await showOnMap();
  test('redemandées depuis la liste, les mêmes', (await look()).title === '4 sorties semblables');
  await t.click(`[...document.querySelectorAll('.outing-results .outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo'))`);
  await t.wait(200);
  await t.commonPoint();
  const framed = await t.evaluate(VIEW);
  page = await look();
  test('sport éteint dans la liste : les autres restent, la carte ne bouge pas', page.title === '3 sorties semblables' && page.rows === 3 && page.families.includes('Vélo, 1 sortie (éteinte)'), JSON.stringify(page));
  await t.click(`[...document.querySelectorAll('.outing-results .outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo'))`);
  await t.wait(200);
  test('(même vue)', (await t.evaluate(VIEW)) === framed, `${framed} | ${await t.evaluate(VIEW)}`);
  await escape();
  await t.settle();
  await t.commonPoint();
  page = await look();
  test('Échap ferme la liste : la vue d’avant, les filtres de la carte', page.title === null && page.button === 'false' && sameView(await t.evaluate(VIEW), before) && await t.evaluate(`[...document.querySelectorAll('.outings-family[aria-pressed=false]')].map((f) => f.getAttribute('aria-label').split(',')[0]).join() === 'Vélo'`), JSON.stringify([page, before, await t.evaluate(VIEW)]));

  // La wing : ni menu, ni bouton de la fiche, ni dans les listes des autres (plus haut).
  await rightClick(await spot(...SPIKE));
  page = await look();
  test('en voile : « Ouvrir la sortie » seul', /^\S+ · Baie des Pins, .*\d{4} Ouvrir la sortie$/i.test(page.menu ?? ''), page.menu);
  await escape();
  const click = async (p) => { await t.mouse('mousePressed', p.x, p.y); await t.mouse('mouseReleased', p.x, p.y); await t.wait(200); };
  await click(await spot(...SPIKE));
  test('et sa fiche sans le bouton', (await t.evaluate(`document.querySelector('.outing-card')?.textContent.includes('semblables')`)) === false);
  await click(await spot(...CORNER));
  await fits(test, '1440-fiche-semblables');
  test('la fiche d’une course a le bouton, qui ouvre la même liste', (await t.clickText('Sorties semblables', '.outing-card button')) === 'ok' && (await listOpen()).rows === 4);
  await back(ON_MAP);
  test('et le retour rend la fiche ouverte', (await look()).card);
  await escape();
  // Zone posée : le menu s'ouvre, et la liste la remplace ; en plein tracé, rien.
  await view(...CORNER, 15);
  await t.click('.outing-zone-button');
  await rightClick(corner);
  test('pendant un tracé, aucun menu', (await look()).menu === null && (await look()).bar !== null);
  await trace('carré', 200, ...CORNER);
  await rightClick(corner);
  await similar();
  await showOnMap();
  page = await look();
  test('zone posée : les semblables la remplacent', page.title === '4 sorties semblables' && page.handles === 0 && page.button === null, JSON.stringify(page));
  await escape();
  test('et rien ne reste de la zone en les fermant', (await look()).button === 'false' && (await look()).show === null);
  // Une sortie sans pareille.
  const alone = at(PLACES[0], 9500, 25_000);
  await t.evaluate(`[...document.querySelectorAll('.outings-family')].find((f) => f.getAttribute('aria-label').startsWith('Vélo')).click(); window.__carte.setView([${alone.lat}, ${alone.lon}], 15, { animate: false }); 'ok'`);
  await t.settle();
  await rightClick(await spot(9500, 25_000));
  open = await similar();
  test('sans pareille : la page le dit', open.rows === 1 && open.count === '1 sortie' && open.tabs.length === 0 && open.text?.endsWith('Aucune autre sortie sur ce trajet.'), JSON.stringify(open));
  await listFits(test, '1440x900-sans-pareille', false);
  await showOnMap();
  page = await look();
  test('sans pareille : elle seule, et la liste le dit', page.title === '1 sortie semblable' && page.rows === 1 && page.sources === 1 && page.message === 'Aucune autre sortie sur ce trajet.', JSON.stringify(page));
  await fits(test, '1440-sans-pareille');
  // La sortie de départ supprimée depuis la page.
  await back(`location.pathname === '/carte/sorties' && document.querySelectorAll('.lib-row').length === 1`);
  await t.clickText('Supprimer');
  await t.evaluate(`[...document.querySelectorAll('.lib-row button')].find((x) => /Confirmer|corbeille/i.test(x.textContent))?.click()`);
  await t.waitFor(`document.querySelectorAll('.lib-row').length === 0`, { timeout: 3000 });
  await t.settle();
  open = await list();
  test('la sortie de départ supprimée : la page le dit et ramène à la carte', open.text === "La sortie de départ n'est plus sur la carte." && open.link === 'retour à la carte', JSON.stringify(open));
  await t.click('.selection-head .ui-btn');
  test('(la carte)', await t.waitFor(ON_MAP));
}
/** Sorties semblables au doigt : appui long, relâcher, liste sous la carte, petits écrans. */
async function similarPhone(t, test) {
  const { CORNER, SIMILAR_FAMILIES, ON_MAP, fill, look, view, spot, similar, escape, fits, showOnMap, listFits } = similarTools(t);
  await t.size(390, 844, { mobile: true, scale: 2 });
  await fill();
  await view(...CORNER, 14);
  const touch = (type, ...points) => t.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id: id + 1 })) });
  const corner = await spot(...CORNER);
  await t.commonPoint();
  const before = await t.evaluate(VIEW);
  /** Doigt tenu : Android envoie un clic droit ; Chrome sur ordinateur n'en envoie pas toujours, le banc l'envoie alors à sa place. */
  const hold = async ({ x, y }) => {
    await touch('touchStart', [x, y]);
    const sent = await t.waitFor(`Boolean(document.querySelector('.outing-menu'))`, { timeout: 1500, every: 50, label: 'appui long' });
    if (!sent) await t.evaluate(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, pointerType: 'touch' })); 'ok'`);
    await t.wait(150);
    return sent;
  };
  const sent = await hold(corner);
  process.stderr.write(`[carte-sorties] appui long : clic droit ${sent ? 'du système' : 'simulé'}\n`);
  let page = await look();
  test('semblables au doigt : l’appui long ouvre le menu', /Ouvrir la sortie Sorties semblables$/i.test(page.menu ?? ''), JSON.stringify(page));
  // Le doigt tremble avant de se lever.
  await touch('touchMove', [corner.x + 7, corner.y + 5]);
  await touch('touchMove', [corner.x + 12, corner.y + 6]);
  await t.wait(100);
  await touch('touchEnd');
  await t.wait(400);
  page = await look();
  test('le relâcher ne ferme pas le menu, n’ouvre pas la fiche, ne glisse pas la carte', page.menu !== null && !page.card && (await t.evaluate(VIEW)) === before, JSON.stringify([page, before, await t.evaluate(VIEW)]));
  await fits(test, '390x844-menu');
  // Toucher ailleurs le ferme ; la carte glisse ensuite comme avant.
  await touch('touchStart', [corner.x - 40, corner.y - 150]);
  for (let k = 1; k <= 5; k++) { await touch('touchMove', [corner.x - 40 + 12 * k, corner.y - 150]); await t.wait(20); }
  await touch('touchEnd');
  await t.settle();
  page = await look();
  test('toucher ailleurs le ferme, et un doigt glisse encore la carte', page.menu === null && (await t.evaluate(VIEW)) !== before, JSON.stringify(page));
  await view(...CORNER, 14);
  await hold(corner);
  await touch('touchEnd');
  await t.wait(400);
  // Sans trembler, un clic suit le relâcher.
  test('ni sans trembler', (await look()).menu !== null && !(await look()).card, JSON.stringify(await look()));
  test('le retour d’Android ferme le menu', (await t.evaluate(`window.trackerBack()`)) === 'layer' && await t.waitFor(`!document.querySelector('.outing-menu') && Boolean(document.querySelector('.outings-map'))`, { timeout: 1000 }));
  await hold(corner);
  await touch('touchEnd');
  const open = await similar();
  test('« Sorties semblables » ouvre la page de liste', open.rows === 4 && open.count === '4 sorties' && open.previews > 0, JSON.stringify(open));
  await listFits(test, '390x844-semblables');
  test('le retour d’Android y rend la carte, même vue, sans menu', (await t.evaluate(`window.trackerBack()`)) === 'page' && await t.waitFor(ON_MAP) && await (async () => { await t.settle(); await t.commonPoint(); return (await look()).menu === null && sameView(await t.evaluate(VIEW), before); })(), `${before} | ${await t.evaluate(VIEW)}`);
  await hold(corner);
  await touch('touchEnd');
  await similar();
  await showOnMap();
  page = await look();
  test('la carte en haut, les quatre semblables dessous', page.title === '4 sorties semblables' && page.rows === 4 && JSON.stringify(page.families) === SIMILAR_FAMILIES && page.sources === 1 && await t.evaluate(`Boolean(document.querySelector('.outings-sheet'))`), JSON.stringify(page));
  await fits(test, '390x844-semblables');
  test('le retour d’Android ferme la liste, sur la vue d’avant', (await t.evaluate(`window.trackerBack()`)) === 'layer' && await (async () => { await t.settle(); await t.commonPoint(); return sameView(await t.evaluate(VIEW), before); })(), `${before} | ${await t.evaluate(VIEW)}`);
  for (const [width, height, theme] of [[320, 640], [740, 360], [390, 844, 'dark']]) {
    const label = `${width}x${height}${theme ? '-sombre' : ''}`;
    await t.size(width, height, { mobile: true, scale: 2 });
    await t.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme ?? 'light')}`);
    await t.settle();
    await view(...CORNER, 14);
    const p = await spot(...CORNER);
    await touch('touchStart', [p.x, p.y]);
    await touch('touchEnd');
    await t.waitFor(`Boolean(document.querySelector('.outing-card'))`, { timeout: 2000 });
    await fits(test, `${label}-fiche-semblables`, theme === undefined && width === 740);
    await escape();
    await hold(await spot(...CORNER));
    await touch('touchEnd');
    await fits(test, `${label}-menu`, width === 320);
    await similar();
    await listFits(test, `${label}-semblables`, false);
    await showOnMap();
    await hold(await spot(...CORNER));
    await touch('touchEnd');
    await fits(test, `${label}-liste-et-menu`, true);
    test(`${label} : depuis la liste aussi`, (await look()).menu !== null && (await look()).title === '4 sorties semblables', JSON.stringify(await look()));
    await escape();
    test(`${label} : Échap ferme le menu d’abord`, (await look()).menu === null && (await look()).title !== null);
    await escape();
  }
}
/** Enregistrement en cours après une relance : douze sorties, dont trois ne sont plus dans le document gardé. */
async function recording(t, test) {
  await t.go('/accueil', 4000);
  await t.store(sessions.slice(0, RECORDED).flatMap(filesOf));
  await t.go('/accueil', 4000);
  await t.summarized(RECORDED);
  await t.go('/carte', 5000);
  await t.drawn(RECORDED - 4);
  await t.waitFor(async () => (await t.evaluate(`(async () => { const [cache, url] = ${DOCUMENT}; const r = await (await caches.open(cache)).match(url); return r ? Object.keys((await r.json()).entries).length : 0; })()`)) >= RECORDED, { timeout: 15_000 });
  await t.evaluate(`(async () => {
    const [cache, url] = ${DOCUMENT};
    const c = await caches.open(cache);
    const doc = await (await c.match(url)).json();
    for (const key of Object.keys(doc.entries).sort().slice(-${LOST})) delete doc.entries[key];
    await c.put(url, new Response(JSON.stringify(doc)));
    return 'ok';
  })()`);
  await t.go('/enregistrer', 6000);
  await t.clickText('À pied');
  await t.wait(300);
  await t.evaluate(`[...document.querySelectorAll('input[type=radio]')][1].click(); 'ok'`);
  await t.wait(300);
  await t.importGpx(filesOf(sessions[3])[0][1], 'rejeu.gpx', 'input[type=file]');
  await t.waitFor(`/\\d points/.test(document.body.innerText.replace(/\\s/g, ' '))`, { timeout: 5000, label: 'rejeu chargé' });
  const started = await t.clickText('Démarrer');
  await t.wait(1500);
  await t.evaluate(`window.__gpxLus.length = 0; window.__dessins.length = 0`);
  await t.move('/carte');
  test('enregistrement en cours : les traces gardées se dessinent', started === 'ok' && await t.drawn(RECORDED - LOST - 2, 5000), `${started}, ${await t.evaluate(`Math.max(0, ...window.__dessins.map((d) => d.strokes))`)} traits`);
  await t.wait(1000);
  const page = await t.read();
  test('le compteur ne parle que de ce qui manque', page.status === `Lecture des sorties en pause pendant l'enregistrement : 0 sur ${LOST}`, page.status);
  test('aucun GPX lu', (await t.gpxRead()) === 0, String(await t.gpxRead()));
  await t.shoot('carte-1440-enregistrement');
  // Zone pendant que des traces manquent (lot 373) : la liste le dit.
  const { look, view, trace, list: listPage, showOnMap } = zoneTools(t);
  await view(0, 0, 14);
  await t.click('.outing-zone-button');
  await trace('carré', 500, 0, 0);
  await t.click('.outing-zone-actions__show');
  await t.waitFor(`document.querySelectorAll('.lib-row').length > 0`);
  await t.settle();
  const open = await listPage();
  test('la page de liste d’une zone le dit aussi', open.rows > 0 && open.rows <= RECORDED - LOST && open.text === page.status, `${open.rows} lignes, ${open.text}`);
  await showOnMap();
  const list = await look();
  const note = await t.evaluate(`document.querySelector('.outing-results__note')?.textContent ?? null`);
  test('une zone n’a que les sorties lues, et la liste le dit', list.rows > 0 && list.rows <= RECORDED - LOST && note === page.status, `${list.rows} lignes, ${note}`);
}

const together = await playAll([
  [useCases],
  [wideSizes([[1000, 700], [1024, 768], [1366, 768], [1280, 420], [2560, 1300], [3440, 1300], [1440, 900, 'dark']])],
  [phoneSizes([[390, 844]], { themes: true, link: true })],
  [phoneSizes([[360, 740], [844, 390], [740, 360]])],
  [damaged, { script: documentRead(`() => '{abîmé'`) }],
  [planHere, { script: POSITION }],
]);
together();
phase('cas en parallèle');

// --- 3. Renommer, supprimer sans relancer ---
const { clickText, evaluate, go, move, read, ready, settle, touchCommon, wait, waitFor } = main;
await move('/voile');
await waitFor(`document.querySelectorAll('.lib-row').length > 0`);
await clickText('Renommer');
await evaluate(`(() => { const i = document.querySelector('.lib-row__rename'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Grande sortie'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(100);
await evaluate(`document.querySelector('.lib-row__rename').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
await wait(300);
await evaluate(`window.__gpxLus.length = 0`);
await move('/carte');
await waitFor(`Boolean(document.querySelector('.outings-map'))`);
await ready();
await settle({ max: 3000 });
await touchCommon();
let page = await read();
check('la sortie renommée porte son nouveau nom', page.card?.startsWith('Grande sortie'), page.card);
check('sans que son GPX soit relu', (await main.gpxRead()) === 0, JSON.stringify(await evaluate(`window.__gpxLus`)));
await move('/voile');
await waitFor(`document.querySelectorAll('.lib-row').length > 0`);
await clickText('Supprimer');
await evaluate(`[...document.querySelectorAll('.lib-row button')].find((x) => /Confirmer|corbeille/i.test(x.textContent))?.click()`);
await wait(800);
await move('/carte');
await waitFor(`Boolean(document.querySelector('.outings-map'))`);
await ready();
await settle({ max: 3000 });
page = await read();
check('une sortie supprimée quitte la carte sans relancer', page.count === `${COUNT - 1} sorties sur la carte`, page.count);
await touchCommon();
page = await read();
check('et la fiche du point commun', page.card?.includes('1 sur 2'), page.card);

// --- 4. Relance, redessin ---
await wait(1000);
await go('/accueil', 4000);
const relaunched = Date.now();
await main.send('Page.navigate', { url: `${BASE}/carte` });
await waitFor(`document.querySelector('.outings-count')?.textContent.startsWith(${JSON.stringify(String(COUNT - 1))})`, { timeout: 20_000, every: 30 });
await main.drawn(Math.floor(COUNT * 0.6), 20_000);
console.log('relance jusqu’aux traces dessinées :', seconds(Date.now() - relaunched));
await settle({ max: 3000 });
check('relance : aucun GPX relu', (await main.gpxRead()) === 0, JSON.stringify((await evaluate(`window.__gpxLus`))?.slice(0, 5)));
const storeKb = await evaluate(`(async () => { const [cache, url] = ${DOCUMENT}; const r = await (await caches.open(cache)).match(url); return r ? Math.round((await r.blob()).size / 1000) : 0; })()`);
console.log('traces gardées :', `${storeKb} ko`);
const redraw = async (rate) => {
  await main.commonPoint();
  await main.send('Emulation.setCPUThrottlingRate', { rate });
  const times = [];
  for (let k = 0; k < 5; k++) {
    await evaluate(`window.__dessins.length = 0; window.__carte.panBy([${k % 2 ? -60 : 60}, 0], { animate: false })`);
    await wait(250);
    times.push(await evaluate(`Math.max(0, ...window.__dessins.filter((d) => d.strokes > 20).map((d) => d.to - d.from))`));
  }
  await main.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return times.sort((x, y) => x - y)[2];
};
console.log('redessin de toutes les traces, sans ralenti :', seconds(await redraw(1), 3));
console.log('redessin de toutes les traces, ralenti ×6 :', seconds(await redraw(6), 3));
/** Du choix de « Sorties semblables » d'un tour à vélo du premier endroit à la première ligne de sa page (lot 378) ; médiane de cinq. */
const similarDelay = async (rate) => {
  const { ON_MAP, view, spot, rightClick, listOpen, back } = similarTools(main);
  const corner = sessions.find(({ i, family, place }) => i > 3 && family === 'velo' && place === PLACES[0]).vertices[15];
  const times = [];
  let rows = 0;
  for (let k = 0; k < 5; k++) {
    await view(...corner, 15);
    await rightClick(await spot(...corner));
    await main.send('Emulation.setCPUThrottlingRate', { rate });
    times.push(await evaluate(`new Promise((done) => {
      const from = performance.now();
      [...document.querySelectorAll('.outing-menu button')].find((b) => b.textContent === 'Sorties semblables').click();
      // Bornée : une liste qui ne vient pas se dit « absente », elle ne fige pas le script.
      const shown = () => (document.querySelector('.lib-row') ? done(performance.now() - from) : performance.now() - from > 20_000 ? done(null) : requestAnimationFrame(shown));
      requestAnimationFrame(shown);
    })`));
    await main.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    ({ rows } = await listOpen());
    await back(ON_MAP);
  }
  check('semblables : la page s’ouvre à chaque fois', times.every((t) => t !== null) && rows > 1, JSON.stringify([times, rows]));
  return `${seconds(times.sort((x, y) => x - y)[2], 3)}, ${rows} sorties`;
};
console.log(`semblables parmi ${COUNT - 1} sorties, sans ralenti :`, await similarDelay(1));
console.log(`semblables parmi ${COUNT - 1} sorties, ralenti ×6 :`, await similarDelay(6));
// Les traces synthétiques n'ont que quelques dizaines de points une fois réduites : le même dessin sur des traces de
// 1 000 points, zigzag de 10 m entre deux.
const points = await evaluate(`(async () => {
  const [cache, url] = ${DOCUMENT};
  const c = await caches.open(cache);
  const doc = await (await c.match(url)).json();
  let total = 0;
  for (const entry of Object.values(doc.entries)) {
    if (entry.p.length < 4) continue;
    const pieces = Math.ceil(1000 / (entry.p.length / 2 - 1));
    const p = entry.p.slice(0, 2);
    for (let i = 2; i < entry.p.length; i += 2) {
      let lat = 0; let lon = 0;
      for (let k = 1; k <= pieces; k++) {
        const side = k === pieces ? 0 : (k % 2 ? 10 : -10);
        const y = Math.round((entry.p[i] * k) / pieces) + side;
        const x = Math.round((entry.p[i + 1] * k) / pieces) + side;
        p.push(y - lat, x - lon);
        lat = y; lon = x;
      }
    }
    entry.p = p;
    total += p.length / 2;
  }
  await c.put(url, new Response(JSON.stringify(doc)));
  return total;
})()`);
await go('/carte', 5000);
await main.drawn(Math.floor(COUNT * 0.6), 20_000);
await settle({ max: 3000 });
console.log(`redessin de ${points} points, sans ralenti :`, seconds(await redraw(1), 3));
console.log(`redessin de ${points} points, ralenti ×6 :`, seconds(await redraw(6), 3));
console.log(`semblables sur ${points} points, ralenti ×6 :`, await similarDelay(6));
phase('fin');

console.log('--- console (erreurs, avertissements) ---');
[...new Set(main.logs)].slice(0, 10).forEach((l) => console.log(l));
await main.finish();
