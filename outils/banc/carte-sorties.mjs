// Banc de test : carte de toutes les sorties (lot 345), page `/carte`.
// Usage : node carte-sorties.mjs <port> [<dossier des captures>] [--sessions N]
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
//  3. seul de nouveau : une session renommée, puis supprimée depuis sa bibliothèque, suit sans relancer l'application ;
//     relance sans relire un GPX ; redessin, processeur ralenti six fois.
// Pendant la mise en place, dans deux contextes neufs : des mémoires presque vides (aucune sortie, une seule, trois sans
// trace) et le fond satellite retenu pour cette carte seule ; un enregistrement en cours après une relance, où les traces
// gardées se montrent et les GPX qui manquent attendent. Dans un troisième (lot 371), neuf endroits à 10 ou 30 km les uns
// des autres : aux zooms 10, 9 et 6, à l'ordinateur et au téléphone, aucun anneau n'en touche un autre ni son nom, leurs
// nombres font le compteur, et toucher un anneau fondu rapproche et le sépare.
// Les cas en parallèle sont affichés dans l'ordre, une fois tous finis. Les durées sont en secondes (le masque commun
// `N ms` les effacerait) et changent d'un passage à l'autre.
import { readFileSync } from 'node:fs';
import { BASE, connect } from './lib/cdp.mjs';
import { BLOCKED_EXCEPT_TILES, fakeTiles } from './lib/tuiles.mjs';

const args = process.argv.slice(2);
const sessionsAt = args.indexOf('--sessions');
const COUNT = sessionsAt >= 0 ? Number(args.splice(sessionsAt, 2)[1]) : 300;
const [port, shotDir] = args;
if (!port || !Number.isInteger(COUNT) || COUNT < 20) {
  console.error('Usage : node carte-sorties.mjs <port> [<dossier des captures>] [--sessions N]');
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
  for (const e of document.querySelectorAll('.outings-family, .outings-place, .outings-chips > .outings-chip, .outings-periods button, .outing-card__open')) if (e.scrollWidth > e.clientWidth + 1) out.push('texte coupé : ' + e.textContent);
  const line = document.querySelector('.outings-foot__line[data-shown=true]')?.getBoundingClientRect();
  if (line) for (const e of document.querySelectorAll('.outings-ring, .outings-ring__name, .outings-chips > .outings-chip, .outings-status, .leaflet-control-zoom, .map-base-switch, .leaflet-control-attribution')) {
    const r = e.getBoundingClientRect();
    if (r.left < line.right && r.right > line.left && r.top < line.bottom && r.bottom > line.top) out.push('la ligne des sorties sans trace recouvre ' + (e.innerText || e.className));
  }
  const map = document.querySelector('.outings-map')?.getBoundingClientRect();
  if (!map || map.width < 200 || map.height < 150) out.push('carte trop petite');
  const touching = ${TOUCHING};
  if (touching) out.push(touching);
  return out.join(' ; ');
})()`;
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

const main = await openTab();
const { check } = main;

// --- Mise en place, et les cas qui ont leur propre mémoire ---
const alone = playAll([[nearlyEmpty, { isolated: true }], [recording, { isolated: true }], [neighbours, { isolated: true }]]);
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
  await clickText('Semaine');
  page = await read();
  const weekCount = Number.parseInt(page.count, 10);
  test('période « Semaine » : quelques sorties, « Tout voir » du même nombre', weekCount >= 1 && weekCount < 15 && page.places.at(-1).startsWith(`Tout voir ${weekCount}`), `${page.count} | ${page.places?.at(-1)}`);
  await click(`[...document.querySelectorAll('.outings-periods button')].at(-1)`);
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
  const BACK = `[...document.querySelectorAll('.an-page a, .an-sheet a')].find((a) => a.textContent.includes('Carte des sorties'))`;
  test('le retour s’appelle « Carte des sorties »', await waitFor(`Boolean(${BACK})`, { timeout: 15_000 }));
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
  const LIT = `[...document.querySelectorAll('.shell-toplink.active')].map((a) => a.textContent.trim()).join(', ')`;
  // Disposition des listes sur ordinateur (lot 357) : deux lignes par rangée à 1440 px, d'une marge à l'autre.
  const rows = await evaluate(`[...document.querySelectorAll('.lib-row')].map((r) => r.getBoundingClientRect()).map((r) => [r.left, r.right, r.top].map(Math.round))`);
  test('leur liste prend toute la largeur, deux lignes par rangée', rows.length === 3 && rows[0][2] === rows[1][2] && rows[2][2] > rows[0][2] && rows[0][0] === 20 && rows[1][1] >= 1400 && rows[1][1] <= 1420, JSON.stringify(rows));
  await t.shoot('carte-1440-les-voir');
  test('le retour d’Android ramène à la carte, au même cadrage', (await evaluate(`window.trackerBack()`)) === 'page' && await waitFor(`Boolean(document.querySelector('.outings-map'))`));
  await settle({ max: 3000 });
  await commonPoint();
  test('(même cadrage)', sameView(await evaluate(VIEW), viewBefore), await evaluate(VIEW));
  test('« Sport » allumé sur la carte', (await evaluate(LIT)) === 'Sport', await evaluate(LIT));
  test('la carte remonte à la page Sport', (await evaluate(`window.trackerBack()`)) === 'page' && await waitFor(`location.pathname === '/accueil'`));
  // Tuile de la page Sport, l'application rechargée : aucun GPX lu, aucune trace gardée ouverte.
  await t.go('/accueil', 5000);
  const TILE = `document.querySelector('.home-family--map')`;
  await waitFor(`Boolean(${TILE}?.querySelector('.home-family__activities'))`, { timeout: 15_000 });
  await settle({ max: 3000 });
  const tile = await evaluate(`${TILE}?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);
  test('tuile de la page Sport : toutes les sorties, sans trace comprises, et leurs endroits', tile?.toLowerCase() === `carte des sorties ${COUNT + 3} sorties, 4 endroits`, tile);
  // La vignette de la dernière activité lit sa propre trace : rien d'autre.
  test('sans lire de GPX pour elle', (await t.gpxRead()) <= 1, JSON.stringify(await evaluate(`window.__gpxLus.slice(0, 5)`)));
  for (const [width, height] of [[1366, 768], [2560, 1440], [1440, 900], [360, 740], [390, 844]]) {
    await t.size(width, height, width < 1000 ? { mobile: true, scale: 2 } : {});
    await settle({ max: 2000 });
    const cut = await evaluate(`(() => { const n = ${TILE}.querySelector('.home-family__name'); const s = ${TILE}.querySelector('.home-family__activities'); return n.scrollWidth > n.clientWidth + 1 || s.scrollWidth > s.clientWidth + 1; })()`);
    test(`tuile à ${width} px : nom et nombre entiers`, cut === false);
    await t.shoot(`carte-sport-${width}`);
  }
  await evaluate(`document.documentElement.dataset.theme = 'dark'`);
  await t.shoot('carte-sport-390-sombre');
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
}

const together = await playAll([
  [useCases],
  [wideSizes([[1000, 700], [1024, 768], [1366, 768], [1280, 420], [2560, 1300], [3440, 1300], [1440, 900, 'dark']])],
  [phoneSizes([[390, 844]], { themes: true, link: true })],
  [phoneSizes([[360, 740], [844, 390], [740, 360]])],
  [damaged, { script: documentRead(`() => '{abîmé'`) }],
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
phase('fin');

console.log('--- console (erreurs, avertissements) ---');
[...new Set(main.logs)].slice(0, 10).forEach((l) => console.log(l));
await main.finish();
