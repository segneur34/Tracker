// Banc de test : panneaux des analyses tassés par colonne sur ordinateur (lot 245, `components/panelPacking.ts`).
// Usage : node tassement.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, environ 1 min. Le script :
//  1. importe une course (30 min, FC et altitude) et une session de voile (`make-gpx.mjs`) ;
//  2. pour chacune, à 1 280 puis 1 920 px de large, « tout ouvrir » : dans chaque colonne, chaque panneau est posé
//     à l'espacement de la boîte sous le plus bas des panneaux qui le précèdent et qu'il chevauche en largeur (en
//     haut s'il n'en a pas) : ni vide de plus que l'espacement, ni chevauchement ; l'ordre des panneaux d'une
//     colonne est celui de la page ; pas de vide sous le dernier ;
//  3. course à 1 280 px : un onglet fermé puis rouvert par sa tuile de « général », la page défile jusqu'à son
//     panneau ; la poignée d'un panneau tirée à la souris, la colonne se retasse ;
//  4. à 390 px (téléphone) : aucun panneau remonté, pas de marge posée, pas de débordement.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCKED_URLS, connect, diag } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node tassement.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go: goRaw, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, mouse, click, check, finish, logs } =
  await connect({ port, shotDir });
const go = async (path, max) => {
  const ms = await goRaw(path, max);
  await waitFor(`Boolean(document.querySelector('.shell-main'))`, { timeout: 5000, every: 50, label: 'premier rendu' });
  return ms;
};
await blockNetwork(BLOCKED_URLS);
const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
await viewport(1280, 900);

// --- 1. Sessions ---
const T_RUN = Date.UTC(2026, 9, 1, 8, 0, 0);
const courseGpx = () => {
  const lat = 43.7;
  const mPerDegLon = (Math.PI / 180) * 6371e3 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  for (let k = 0; k <= 1800; k++) {
    const speed = 3 + 0.4 * Math.sin(k / 120);
    const ele = 50 + 20 * Math.sin(k / 300);
    const hr = 140 + 15 * Math.sin(k / 200);
    pts.push(`<trkpt lat="${lat}" lon="${(3.85 + (k * 3) / mPerDegLon).toFixed(7)}"><ele>${ele.toFixed(1)}</ele>`
      + `<time>${new Date(T_RUN + k * 1000).toISOString()}</time><extensions><speed>${speed.toFixed(2)}</speed>`
      + `<gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(hr)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" `
    + `xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Ligne</name><type>running</type><trkseg>\n`
    + `${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
};
const voilePath = join(tmpdir(), 'tassement-voile.gpx');
execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'make-gpx.mjs'), voilePath]);
const voileGpx = readFileSync(voilePath, 'utf8');
const T_VOILE = Date.parse(voileGpx.match(/<time>([^<]+)<\/time>/)[1]);

const paths = {};
for (const [page, start, gpx] of [['course', T_RUN, courseGpx()], ['voile', T_VOILE, voileGpx]]) {
  await go(`/${page}`, 3000);
  await importGpx(gpx, `${page}.gpx`);
  await waitFor(async () => (await records())?.some((r) => Math.abs((r.summary?.startMs ?? 0) - start) < 2000), { timeout: 8000, label: `fiche ${page}` });
  await settle({ max: 2000, label: `import ${page}` });
  const rec = (await records()).find((r) => Math.abs((r.summary?.startMs ?? 0) - start) < 2000);
  paths[page] = `/${page}/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`;
  check(`${page} rangée`, Boolean(rec));
}

// --- Mesure ---
/** Panneaux montrés de la boîte, dans l'ordre de la page, relatifs à la boîte. */
const measure = () => evaluate(`(() => {
  const box = document.querySelector('.an-carte-panels');
  if (!box) return null;
  const o = box.getBoundingClientRect();
  const items = [...box.children].filter((el) => el.getClientRects().length > 0).map((el) => {
    const r = el.getBoundingClientRect();
    const title = el.querySelector('.ui-panel-title__text')?.textContent.trim() ?? el.id ?? '';
    return { title, left: r.left - o.left, top: r.top - o.top, width: r.width, height: r.height, lifted: el.style.top !== '' };
  });
  return { gap: parseFloat(getComputedStyle(box).rowGap) || 0, width: o.width, height: o.height, marginBottom: parseFloat(box.style.marginBottom) || 0, items };
})()`);
/** Mesure stable : deux relevés de suite identiques (graphes montés, tassement fait). */
const stableMeasure = async () => {
  let last = null;
  for (let k = 0; k < 20; k++) {
    await wait(250);
    const m = await measure();
    if (last && JSON.stringify(m) === JSON.stringify(last)) return m;
    last = m;
  }
  return last;
};
const overlaps = (a, b) => a.left < b.left + b.width - 1 && b.left < a.left + a.width - 1;
/** Écarts au tassement attendu : chaque panneau à `gap` sous le plus bas de ceux qui le précèdent et qu'il chevauche. */
const packingErrors = (m) => {
  const errors = [];
  m.items.forEach((it, i) => {
    const above = m.items.slice(0, i).filter((p) => overlaps(p, it));
    const floor = above.length === 0 ? 0 : Math.max(...above.map((p) => p.top + p.height)) + m.gap;
    if (Math.abs(it.top - floor) > 1) {
      const where = (p) => `${p.title || '?'} [${Math.round(p.left)}+${Math.round(p.width)}, ${Math.round(p.top)}+${Math.round(p.height)}]`;
      errors.push(`${where(it)} : ${Math.round(it.top - floor)} px sous ${above.map(where).join(', ') || 'le haut'}`);
    }
  });
  const bottom = Math.max(0, ...m.items.map((p) => p.top + p.height));
  // La marge du bas est négative : la boîte finit à sa hauteur moins le vide gagné.
  const spare = m.height + m.marginBottom - bottom;
  if (Math.abs(spare) > 1) errors.push(`vide du bas : ${Math.round(spare)} px`);
  return errors;
};
/** Panneau d'une seule colonne (pas pleine largeur). */
const narrowPanel = (m, p) => p.width < 0.75 * m.width;
/** Colonnes : bords gauches distincts des panneaux qui n'en couvrent qu'une. */
const columnsOf = (m) => Math.max(1, new Set(m.items.filter((p) => narrowPanel(m, p)).map((p) => Math.round(p.left))).size);
/** Tuiles de « général » reliées à un onglet (`GeneralStats`, « … Ouvrir l'onglet X » ou « Fermer l'onglet X »). */
const TILES = `[...document.querySelectorAll(${JSON.stringify(`[aria-label*="l'onglet "]`)})]`;
const openAll = () => click('.an-tabs-open-all');

// --- 2. Tassement, tous onglets ouverts ---
for (const page of ['course', 'voile']) {
  for (const [width, height] of [[1280, 900], [1920, 1080]]) {
    await viewport(width, height);
    await go(paths[page], 8000);
    check(`${page} ${width} : « tout ouvrir »`, (await openAll()) === 'ok');
    await settle({ max: 3000 });
    const m = await stableMeasure();
    if (!m) { check(`${page} ${width} : panneaux`, false, 'boîte absente'); continue; }
    const errors = packingErrors(m);
    // En cas d'écart, la remontée posée sur chaque panneau, sur la sortie d'erreur (diagnostic, hors relevé).
    if (errors.length > 0) {
      diag(`${page} ${width} : ${JSON.stringify(await evaluate(`[...document.querySelector('.an-carte-panels').children].map((el) => [el.querySelector('.ui-panel-title__text')?.textContent ?? '', el.style.top])`))}`);
    }
    const lifted = m.items.filter((p) => p.lifted).length;
    console.log(`${page} ${width} : ${m.items.length} panneaux, ${columnsOf(m)} colonne(s), ${lifted} remonté(s)`);
    check(`${page} ${width} : chaque panneau à l'espacement sous son voisin de colonne, sans vide en bas`, errors.length === 0, errors.join(' ; '));
    await shoot(`tassement-${page}-${width}`);
  }
}

// --- 3. Tuile de « général » et poignée, course à 1 280 px ---
await viewport(1280, 900);
await go(paths.course, 8000);
await openAll();
await settle({ max: 3000 });
await stableMeasure();
const tile = await evaluate(`(() => {
  const tiles = ${TILES};
  const last = tiles[tiles.length - 1];
  const tab = last?.getAttribute('aria-label').match(/(?:Ouvrir|Fermer) l.onglet (.+)$/)?.[1] ?? null;
  return { count: tiles.length, tab };
})()`);
check('course : une tuile de « général » reliée à un onglet', tile.count > 0 && tile.tab !== null, JSON.stringify(tile));
if (tile.tab) {
  const tabClick = await evaluate(`(() => {
    const b = [...document.querySelectorAll('.an-tabs [data-tab]')].find((x) => x.textContent.trim().toLowerCase() === ${JSON.stringify(tile.tab.toLowerCase())});
    if (!b) return 'absent';
    b.click();
    return b.dataset.tab;
  })()`);
  check(`onglet « ${tile.tab} » refermé par la barre`, tabClick !== 'absent', tabClick);
  await settle({ max: 1500 });
  await evaluate(`window.scrollTo(0, 0)`);
  await wait(300);
  await evaluate(`(() => { const tiles = ${TILES}; tiles[tiles.length - 1]?.click(); })()`);
  await settle({ max: 1500 });
  await wait(600);
  const seen = await evaluate(`(() => {
    const p = document.getElementById('an-onglet-' + ${JSON.stringify(tabClick)});
    if (!p) return null;
    const r = p.getBoundingClientRect();
    return { top: Math.round(r.top), inner: innerHeight, scrolled: scrollY > 0 };
  })()`);
  check(`tuile : la page défile jusqu'au panneau « ${tile.tab} »`, seen !== null && seen.top >= 0 && seen.top <= seen.inner - 80, JSON.stringify(seen));
  const m = await stableMeasure();
  const errors = packingErrors(m);
  check('tuile : colonnes toujours tassées', errors.length === 0, errors.join(' ; '));
}

// Poignée : le premier panneau de la colonne de gauche qui a un voisin dessous, tiré de 150 px vers le bas.
await evaluate(`window.scrollTo(0, 0)`);
await wait(300);
const before = await stableMeasure();
const target = before.items.findIndex((it, i) => narrowPanel(before, it) && before.items.slice(i + 1).some((q) => overlaps(q, it)));
check('poignée : un panneau avec un voisin dessous', target >= 0);
if (target >= 0) {
  const handle = await evaluate(`(() => {
    const box = document.querySelector('.an-carte-panels');
    const el = [...box.children].filter((x) => x.getClientRects().length > 0)[${target}];
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.right - 3, y: r.bottom - 3, height: r.height };
  })()`);
  await wait(300);
  await mouse('mouseMoved', handle.x, handle.y);
  await mouse('mousePressed', handle.x, handle.y);
  for (let k = 1; k <= 10; k++) await mouse('mouseMoved', handle.x, handle.y + 15 * k);
  await mouse('mouseReleased', handle.x, handle.y + 150);
  await settle({ max: 1500 });
  const after = await stableMeasure();
  const grown = Math.round(after.items[target].height - before.items[target].height);
  check('poignée : le panneau a grandi', grown > 100, `${grown} px`);
  const errors = packingErrors(after);
  check('poignée : la colonne se retasse', errors.length === 0, errors.join(' ; '));
  await shoot('tassement-poignee');
  // Taille par défaut rendue (« ↺ ») : rien ne reste retenu pour la suite.
  await evaluate(`(() => { const b = document.querySelector('.an-carte-panels button[title="Revenir à la taille par défaut"]'); b?.click(); })()`);
  await settle({ max: 1000 });
}

// --- 4. Téléphone ---
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const page of ['course', 'voile']) {
  await go(paths[page], 8000);
  await openAll();
  await settle({ max: 3000 });
  const m = await stableMeasure();
  const phone = await evaluate(`(() => {
    const box = document.querySelector('.an-carte-panels');
    return {
      lifted: [...(box?.children ?? [])].filter((el) => el.style.top !== '').length,
      margin: box?.style.marginBottom ?? '',
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
  check(`${page} 390 : ${m?.items.length ?? 0} panneaux, aucun remonté, pas de marge, pas de débordement`,
    phone.lifted === 0 && phone.margin === '' && phone.overflow <= 0, JSON.stringify(phone));
  await shoot(`tassement-${page}-390`);
}

console.log('\n--- console (erreurs, avertissements) ---');
logs.forEach((l) => console.log(l));
await finish();
