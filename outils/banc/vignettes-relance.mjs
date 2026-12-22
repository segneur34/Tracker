// Banc de test : vignettes de la bibliothèque gardées d'un lancement à l'autre (lot 118 : traces ; lot 121 : images finies).
// Usage : node vignettes-relance.mjs <port> <dossier de travail, chemin Windows>
// Sur un profil neuf ; tuiles fausses (`lib/tuiles.mjs`, servies en 50 ms, sans réseau), le reste bloqué. Le script :
//  1. écrit 30 courses synthétiques de 20 min à 1 Hz (boucles de tailles et de lieux différents) et les importe ;
//  2. efface les vignettes gardées (caches `tracker-vignettes` et `tracker-vignettes-images`), puis ouvre la bibliothèque
//     à pied à 390 × 844, densité 2 (premier lancement : chaque vignette relit son GPX), attend les vignettes visibles,
//     laisse 3 s à l'écriture du magasin et relève l'empreinte SHA-1 de chaque image visible (la référence), puis le
//     nombre et le poids moyen des images finies gardées (cache `tracker-vignettes-images` ; 0 avant le lot 121) ;
//  3. relance la page trois fois, processeur ralenti six fois (`Emulation.setCPUThrottlingRate`), et mesure depuis la
//     navigation : « trace », jusqu'à ce que chaque vignette visible porte une image (la trace seule, d'attente, compte) ;
//     « fond », jusqu'à ce que chaque vignette visible ait montré son image finie (empreinte égale à la référence),
//     heure d'apparition de l'image et non de son empreinte ; médianes des trois ;
//  4. compare les images de chaque relance à celles du premier lancement ;
//  5. (lot 272a) refait trois relances ralenties en passant par le Profil : toucher « Sport », puis la famille « Course »
//     (`trace` et `fond` comptés depuis le premier toucher) ;
//  6. relève, après chaque lancement, les repères de temps de l'application (`performance.mark` « tracker:… »,
//     `src/core/launchTiming.ts` : dossier ouvert, liste publiée, magasin des traces, index des images, première et
//     dernière vignette affichée) et les écrit en secondes depuis le début de la page, avec leur médiane.
// Option `--sessions N` (30 par défaut) : N courses au lieu de 30. Au-delà de 30, le premier lancement fait défiler toute
// la liste pour que chaque vignette soit dessinée et gardée (sans cela, seules celles de l'écran le sont : le
// `vignettes.json` de la mesure serait petit) ; avec 300, il approche les 3 Mo de la borne. Le poids relevé en fin
// de premier lancement le dit. Exemple : `node outils/banc/vignettes-relance.mjs <port> <dossier> --sessions 300`
// (Chrome et serveur Vite à la main : `LISEZMOI.md`, « Mise en place »).
// Les durées sont en secondes (le masque commun `N ms` les effacerait) et changent d'un passage à l'autre.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, connect } from './lib/cdp.mjs';
import { BLOCKED_EXCEPT_TILES, fakeTiles } from './lib/tuiles.mjs';

const args = process.argv.slice(2);
const sessionsAt = args.indexOf('--sessions');
const requested = sessionsAt >= 0 ? Number(args.splice(sessionsAt, 2)[1]) : 30;
const [port, workDir] = args;
if (!port || !workDir || !Number.isInteger(requested) || requested < 1) {
  console.error('Usage : node vignettes-relance.mjs <port> <dossier de travail> [--sessions N]');
  process.exit(1);
}

const b = await connect({ port, width: 390, height: 844 });
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importFiles, records, close, logs } = b;
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await fakeTiles(b, { delayMs: 50 });
await blockNetwork(BLOCKED_EXCEPT_TILES);
const seconds = (ms) => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;

// 1. 30 courses : boucles de 300 à 1 200 m de rayon autour de Montpellier, une par jour.
const COUNT = requested;
/** Attente maximale d'un lancement (vignettes visibles), plus longue avec une grande liste (lot 272a). */
const LAUNCH_TIMEOUT_MS = Math.max(60000, COUNT * 1000);
const R = 6_371_000;
const files = [];
for (let i = 0; i < COUNT; i++) {
  const t0 = Date.UTC(2026, 5, 1, 7, 0, 0) - i * 86_400_000;
  const lat0 = 43.55 + (i % 10) * 0.015;
  const lon0 = 3.8 + Math.floor(i / 10) * 0.012;
  const radius = 300 + (i % 7) * 150;
  const squash = 0.5 + ((i % 3) * 0.25);
  const pts = [];
  for (let s = 0; s < 1200; s++) {
    const a = (2 * Math.PI * s) / 1200;
    const r = radius * (1 + 0.15 * Math.sin(5 * a + i));
    const north = r * Math.sin(a) * squash;
    const east = r * Math.cos(a) * (i % 2 ? Math.cos(a) : 1);
    const lat = lat0 + (north / R) * (180 / Math.PI);
    const lon = lon0 + (east / (R * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI);
    pts.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>50</ele><time>${new Date(t0 + s * 1000).toISOString()}</time></trkpt>`);
  }
  const path = join(workDir, `relance-${String(i).padStart(2, '0')}.gpx`);
  writeFileSync(path, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Course ${i}</name><type>running</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`);
  files.push(path);
}

await go('/course');
console.log('import                :', await importFiles(files, 'input[type=file][accept*=".gpx"][multiple]:not([disabled])'));
const imported = await waitFor(async () => (await records()).length >= COUNT, { timeout: Math.max(120000, COUNT * 2000), every: 1000, label: 'fiches' });
console.log('fiches                :', imported ? COUNT : (await records()).length);

// Vignettes visibles (dans l'écran, même en partie) et vrai quand chacune porte son image.
const VISIBLE = `[...document.querySelectorAll('.lib-row__preview')].filter((f) => { const r = f.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; })`;
const ALL_DRAWN = `(() => { const v = ${VISIBLE}; return document.querySelectorAll('.lib-row').length >= ${COUNT} && v.length > 0 && v.every((f) => f.querySelector('img.lib-row__preview-image')); })()`;
/** Empreinte SHA-1 (12 premiers chiffres) de l'image d'adresse `src`, dans la page. */
const HASH_OF = `async (src) => {
  const bytes = await (await fetch(src)).arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  return [...digest].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 12);
}`;
const HASHES = `(async () => {
  const hashOf = ${HASH_OF};
  const out = [];
  for (const f of ${VISIBLE}) {
    const img = f.querySelector('img.lib-row__preview-image');
    out.push(img ? await hashOf(img.src) : '(sans image)');
  }
  return out;
})()`;
/** Images finies gardées sur l'appareil (lot 121) : nombre et poids total, sans créer le cache s'il manque. */
const KEPT_IMAGES = `(async () => {
  if (!(await caches.has('tracker-vignettes-images'))) return { count: 0, bytes: 0 };
  const cache = await caches.open('tracker-vignettes-images');
  let count = 0;
  let bytes = 0;
  for (const request of await cache.keys()) {
    if (!request.url.endsWith('.png')) continue;
    const response = await cache.match(request);
    if (!response) continue;
    count++;
    bytes += (await response.blob()).size;
  }
  return { count, bytes };
})()`;

/**
 * Chemin du Profil à la liste d'une famille (lot 272a) : touche « Sport » de la barre, puis la famille « Course » de la
 * page Sport, comme l'utilisateur ; rend l'heure de la page au premier toucher, `null` si un lien manque.
 */
const PROFIL_VERS_LISTE = `(async () => {
  const until = async (find) => {
    for (let i = 0; i < 3000; i++) {
      const found = find();
      if (found) return found;
      await new Promise((r) => setTimeout(r, 10));
    }
    return null;
  };
  const home = await until(() => document.querySelector('a[href="/accueil"]'));
  if (!home) return null;
  const at = performance.now();
  home.click();
  const family = await until(() => document.querySelector('.home-families a[href="/course"]'));
  if (!family) return null;
  family.click();
  await until(() => location.pathname === '/course');
  return at;
})()`;

/**
 * Lance `/course` (ou le Profil, puis `PROFIL_VERS_LISTE`, avec `viaProfile`) et rend, en ms depuis le début de la
 * navigation (horloge de la page ; depuis le premier toucher avec `viaProfile`), `trace` : le temps jusqu'à ce
 * que chaque vignette visible porte une image, et `fond` : jusqu'à ce que chacune ait montré l'image d'empreinte
 * `expected[i]` (la plus tardive des heures d'apparition de ces images ; `null` sans `expected`). `null` après
 * `LAUNCH_TIMEOUT_MS`.
 */
const launch = async (expected = null, { viaProfile = false } = {}) => {
  const before = await evaluate(`window.__banc?.doc ?? null`);
  await send('Page.navigate', { url: `${BASE}${viaProfile ? '/' : '/course'}` });
  await waitFor(async () => {
    const doc = await evaluate(`window.__banc?.doc ?? null`);
    return doc && doc !== before;
  }, { timeout: 30000, every: 20, label: 'nouveau document' });
  return (await evaluate(`(async () => {
    // Heure de la page du premier toucher (0 : depuis la navigation).
    const base = ${viaProfile} ? await ${PROFIL_VERS_LISTE} : 0;
    if (base === null) return null;
    return new Promise((resolve) => {
    const expected = ${JSON.stringify(expected)};
    const hashOf = ${HASH_OF};
    const t0 = performance.now();
    let trace = null;
    // Par vignette : chaque adresse d'image vue, l'heure de son apparition et son empreinte (calculée à part).
    const seen = new Map();
    const fondAt = (frames) => {
      if (!expected || frames.length !== expected.length) return null;
      let last = 0;
      for (let i = 0; i < frames.length; i++) {
        const shown = [...(seen.get(frames[i])?.values() ?? [])].filter((r) => r.hash === expected[i]);
        if (shown.length === 0) return null;
        last = Math.max(last, Math.min(...shown.map((r) => r.at)));
      }
      return last;
    };
    const tick = () => {
      const now = performance.now();
      const frames = ${VISIBLE};
      for (const f of frames) {
        const img = f.querySelector('img.lib-row__preview-image');
        if (!img) continue;
        if (!seen.has(f)) seen.set(f, new Map());
        const images = seen.get(f);
        if (images.has(img.src)) continue;
        const record = { at: now, hash: null };
        images.set(img.src, record);
        hashOf(img.src).then((h) => { record.hash = h; }, () => { record.hash = '?'; });
      }
      if (trace === null && ${ALL_DRAWN}) trace = now;
      const fond = trace === null ? null : fondAt(frames);
      const since = (t) => (t === null ? null : t - base);
      if (trace !== null && (!expected || fond !== null)) resolve({ trace: since(trace), fond: since(fond) });
      else if (now - t0 > ${LAUNCH_TIMEOUT_MS}) resolve({ trace: since(trace), fond: since(fond) });
      else setTimeout(tick, 16);
    };
    tick();
    });
  })()`)) ?? { trace: null, fond: null };
};

/** Défile toute la liste pour que chaque vignette soit dessinée (donc gardée), puis revient en haut ; rend le nombre de vignettes restées sans image. */
const FILL_LIST = `(async () => {
  let missing = 0;
  for (const row of document.querySelectorAll('.lib-row')) {
    row.scrollIntoView({ block: 'center' });
    const frame = row.querySelector('.lib-row__preview');
    for (let i = 0; i < 500 && !frame?.querySelector('img.lib-row__preview-image'); i++) await new Promise((r) => setTimeout(r, 40));
    if (!frame?.querySelector('img.lib-row__preview-image')) missing++;
  }
  scrollTo(0, 0);
  return missing;
})()`;
/** Poids du document des traces gardées (`vignettes.json`, Cache API dans le navigateur), 0 s'il manque. */
const STORE_BYTES = `(async () => {
  if (!(await caches.has('tracker-vignettes'))) return 0;
  const response = await (await caches.open('tracker-vignettes')).match('/vignettes-gardees/vignettes.json');
  return response ? (await response.blob()).size : 0;
})()`;

// Repères de l'application (`src/core/launchTiming.ts`), dans l'ordre du déroulé ; « :dernier » pour ceux qui se répètent.
const MARK_ORDER = [
  'script', 'dossier-ouvert', 'liste-publiee', 'liste-complete', 'ligne-montee', 'traces-lecture', 'traces-chargees',
  'index-images-lecture', 'index-images-lu', 'vignette-trace', 'vignette-trace:dernier', 'vignette-trace-visible',
  'vignette-trace-visible:dernier', 'vignette-image', 'vignette-image:dernier', 'vignette-image-visible', 'vignette-image-visible:dernier',
];
/** Repères posés depuis le début de la page (ms), par nom sans le préfixe `tracker:`. */
const READ_MARKS = `(() => {
  const out = {};
  for (const entry of performance.getEntriesByType('mark')) if (entry.name.startsWith('tracker:')) out[entry.name.slice(8)] = entry.startTime;
  return out;
})()`;
const median = (values) => {
  const measured = values.filter((t) => t != null).sort((x, y) => x - y);
  return measured.length ? seconds(measured[Math.floor(measured.length / 2)]) : '(aucune)';
};
/** Une ligne par repère : ses heures dans chaque lancement (en s depuis le début de la page) et leur médiane. */
const printMarks = (title, runs) => {
  console.log(`--- repères, ${title} ---`);
  for (const name of MARK_ORDER) {
    const values = runs.map((run) => run[name]);
    if (values.every((v) => v === undefined)) continue;
    const text = values.map((v) => (v === undefined ? 'absent' : seconds(v))).join(', ');
    console.log(`${name.padEnd(32)}:`, runs.length > 1 ? `${text} ; médiane ${median(values)}` : text);
  }
};

/** Images finales (l'image d'attente de la trace seule remplacée) : page calme puis un temps pour le dernier dessin. */
const finalHashes = async (label) => {
  await settle({ max: 10000, label });
  await wait(1500);
  return (await evaluate(HASHES)) ?? [];
};

// 2. Premier lancement : rien de gardé.
await go('/accueil', 5000);
await evaluate(`Promise.all(['tracker-vignettes', 'tracker-vignettes-images'].map((name) => caches.delete(name))).then(() => true, () => true)`);
const firstMs = (await launch()).trace;
console.log('1er lancement         :', firstMs == null ? `(vignettes absentes après ${LAUNCH_TIMEOUT_MS / 1000} s)` : `${seconds(firstMs)}, sans ralenti`);
const firstMarks = (await evaluate(READ_MARKS)) ?? {};
// Grande liste : tout est dessiné, donc gardé, avant de mesurer les relances (lot 272a).
if (COUNT > 30) console.log('vignettes sans image après le défilement :', await evaluate(FILL_LIST));
const reference = await finalHashes('1er lancement');
console.log('vignettes visibles    :', reference.length);
// Écriture du magasin (2 s après la dernière vignette gardée).
await wait(3000);
const kept = (await evaluate(KEPT_IMAGES)) ?? { count: 0, bytes: 0 };
console.log('images finies gardées :', kept.count === 0
  ? '0'
  : `${kept.count}, poids moyen ${(kept.bytes / kept.count / 1000).toFixed(1).replace('.', ',')} ko`);
console.log('vignettes.json        :', `${(((await evaluate(STORE_BYTES)) ?? 0) / 1e6).toFixed(2).replace('.', ',')} Mo`);
printMarks('1er lancement, sans ralenti, rien de gardé', [firstMarks]);

// 3. Relances, processeur ralenti.
await send('Emulation.setCPUThrottlingRate', { rate: 6 });
const times = [];
const directMarks = [];
let identical = reference.length > 0;
for (let k = 0; k < 3; k++) {
  times.push(await launch(reference.length > 0 ? reference : null));
  const hashes = await finalHashes(`relance ${k + 1}`);
  directMarks.push((await evaluate(READ_MARKS)) ?? {});
  if (hashes.length !== reference.length || hashes.some((h, i) => h !== reference[i])) identical = false;
}
// Passage par le Profil, puis « Sport », puis la famille (lot 272a) : mêmes relances, comptées depuis le premier toucher.
const profileTimes = [];
const profileMarks = [];
for (let k = 0; k < 3; k++) {
  profileTimes.push(await launch(reference.length > 0 ? reference : null, { viaProfile: true }));
  await finalHashes(`Profil → liste ${k + 1}`);
  profileMarks.push((await evaluate(READ_MARKS)) ?? {});
}
await send('Emulation.setCPUThrottlingRate', { rate: 1 });
const traces = times.map((t) => t.trace);
const fonds = times.map((t) => t.fond);
console.log('2e lancement ralenti×6:', traces.map((t) => (t == null ? 'absentes' : seconds(t))).join(', '));
console.log('médiane               :', median(traces));
console.log('fond de carte ×6      :', fonds.map((t) => (t == null ? 'absent' : seconds(t))).join(', '));
console.log('médiane fond          :', median(fonds));
// 4. Mêmes images qu'au premier lancement.
console.log('vignettes identiques au 1er lancement :', identical ? 'oui' : 'non');
// 5. Par le Profil : durées depuis le premier toucher.
const profileTraces = profileTimes.map((t) => t.trace);
const profileFonds = profileTimes.map((t) => t.fond);
console.log('Profil → liste ×6     :', profileTraces.map((t) => (t == null ? 'absentes' : seconds(t))).join(', '));
console.log('médiane               :', median(profileTraces));
console.log('Profil → fond ×6      :', profileFonds.map((t) => (t == null ? 'absent' : seconds(t))).join(', '));
console.log('médiane fond          :', median(profileFonds));
// 6. Repères de l'application.
printMarks('ouverture directe de /course, ralenti×6', directMarks);
printMarks('Profil → Sport → liste, ralenti×6 (liste et dossier posés avant le toucher ; vignettes depuis le début de la page)', profileMarks);

console.log('--- console (erreurs, avertissements) ---');
[...new Set(logs)].slice(0, 10).forEach((l) => console.log(l));
await close();
process.exit(0);
