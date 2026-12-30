// Banc de test : comparer ses sorties (élément 388), l'onglet « comparer » de Statistiques et sa page.
// Usage : node comparer.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (fausses tuiles). Le script importe neuf sorties synthétiques à 1 Hz : une course de
// départ de 6 km à 3 m/s avec une montée, une autre arrêtée à mi-chemin, une plus rapide, un fractionné plus lent sur la
// seconde moitié, une courte, la même à l'envers, une seule en son lieu, et deux sorties à vélo. Il vérifie :
//  1. l'onglet : dernier, à pied et à vélo seulement, fermé au départ, aucune trace préparée avant de l'ouvrir ;
//  2. à 1 280 px : les voisines et leur ordre, trois cochées d'office, pas une de plus ; le tableau, dont les écarts, connus,
//     tombent juste (« pareil », plus rapide, plus lent, arrêt, tiret), la carte et la section allumée des deux côtés ;
//  3. à 390 px : la liste, le tableau, la carte et l'en-tête collés, le retour d'Android et celui du navigateur ;
//  4. les cas vides : aucune voisine, une seule, sortie de départ supprimée, adresse incomplète, préparation en cours ;
//  5. un enregistrement en cours (rejeu) pendant que des traces manquent : ce qui manque est dit, jamais « rien à comparer » ;
//  6. rien qui déborde, en clair et en sombre.
import { connect } from './lib/cdp.mjs';
import { BLOCKED_EXCEPT_TILES, fakeTiles } from './lib/tuiles.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node comparer.mjs <port> [<dossier des captures>]');
  process.exit(1);
}
const b = await connect({ port, width: 1280, height: 900, shotDir });
const { send, evaluate, go, settle, waitFor, records, shoot, click, clickText, check, finish } = b;
await fakeTiles(b);
await b.blockNetwork(BLOCKED_EXCEPT_TILES);

// --- Sorties synthétiques : un chemin sinueux vers l'est, en plein océan ---
const M_PER_DEG = (6_371_000 * Math.PI) / 180;
const [LAT0, LON0] = [12, -30];
/** Position à `m` mètres du départ du chemin `road` : les virages sont larges, comme une route. */
const ROADS = Object.fromEntries(['course', 'seule', 'velo'].map((name, k) => {
  const points = [{ m: 0, e: 0, n: k * 9000 }];
  while (points.at(-1).m < 9000) {
    const last = points.at(-1);
    const [e, n] = [last.e + 5, k * 9000 + 250 * Math.sin((last.e + 5) / 700)];
    points.push({ m: last.m + Math.hypot(e - last.e, n - last.n), e, n });
  }
  return [name, points];
}));
const at = (road, m) => {
  const points = ROADS[road];
  let k = Math.min(points.length - 2, Math.max(0, Math.floor(m / 5) - 5));
  while (k < points.length - 2 && points[k + 1].m < m) k++;
  const part = (m - points[k].m) / (points[k + 1].m - points[k].m);
  const [e, n] = [points[k].e + part * (points[k + 1].e - points[k].e), points[k].n + part * (points[k + 1].n - points[k].n)];
  return { lat: LAT0 + n / M_PER_DEG, lon: LON0 + e / (M_PER_DEG * Math.cos((LAT0 * Math.PI) / 180)) };
};
/** Montée de 50 m entre 1 900 et 2 600 m. */
const eleAt = (m) => 40 + 50 * Math.min(1, Math.max(0, (m - 1900) / 700));
const day = (daysAgo) => { const d = new Date(Date.now() - daysAgo * 86_400_000); d.setHours(9, 0, 0, 0); return d.getTime(); };
const BASE_SPEED = 3;
const outing = (name, type, daysAgo, { road = 'course', from = 0, to = 6000, speed = BASE_SPEED, stop = null, hr = null, back = false }) => {
  const rows = [];
  let [m, t, left] = [from, day(daysAgo), stop?.s ?? 0];
  for (; m <= to; t += 1000) {
    const { lat, lon } = at(road, back ? to - m : m);
    rows.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${eleAt(back ? to - m : m).toFixed(1)}</ele><time>${new Date(t).toISOString()}</time>`
      + `${hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`);
    if (stop && m >= stop.atM && left > 0) left--;
    else m += speed;
  }
  return [`${name}.gpx`, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>${name}</name><type>${type}</type><trkseg>${rows.join('\n')}</trkseg></trk></gpx>\n`];
};
const FAST = 3.3;
const SLOW = 2.8;
const STOP_S = 30;
const OUTINGS = [
  outing('depart', 'running', 2, { hr: 150 }),
  outing('arretee', 'running', 9, { to: 4000, stop: { atM: 1400, s: STOP_S } }),
  outing('rapide', 'running', 16, { speed: FAST, hr: 162 }),
  outing('fractionnee', 'run-intervals', 23, { from: 3000, speed: SLOW }),
  outing('courte', 'running', 30, { to: 1200 }),
  outing('envers', 'running', 37, { back: true }),
  outing('seule', 'running', 44, { road: 'seule', to: 3000 }),
  outing('velo-1', 'cycling', 5, { road: 'velo', to: 5000, speed: 7 }),
  outing('velo-2', 'cycling', 12, { road: 'velo', to: 5000, speed: 6.5 }),
];

// --- Lecture de la page ---
const PAGE = '/statistiques/comparer';
const address = (family, name, rest = '') => `${PAGE}?famille=${family}&depart=${name}${rest}`;
const READ = `(() => {
  const text = (e) => e?.innerText.replace(/\\s+/g, ' ').trim() ?? null;
  const cells = (row) => [...row.querySelectorAll('td')].map((td) => ({
    text: text(td), time: td.querySelector('strong')?.textContent ?? null, gap: td.querySelector('.compare-gap')?.textContent ?? null,
    kind: td.querySelector('.compare-gap')?.className.split('--')[1] ?? null, stop: [...td.querySelectorAll('span')].map((s) => s.textContent).find((s) => s.startsWith('arrêt')) ?? null,
  }));
  return {
    neighbours: [...document.querySelectorAll('.compare-tick')].map((t) => ({ text: text(t), on: t.getAttribute('aria-checked') === 'true', off: t.getAttribute('aria-disabled') === 'true' })),
    head: [...document.querySelectorAll('.compare-table thead th')].slice(1).map((t) => t.textContent),
    total: [...document.querySelectorAll('.compare-total td')].map(text),
    sections: [...document.querySelectorAll('.compare-section')].map((r) => ({ label: text(r.querySelector('th')), lit: r.classList.contains('compare-section--lit'), cells: cells(r) })),
    pins: [...document.querySelectorAll('.compare-pin span')].map((p) => p.textContent + (p.style.background === 'rgb(123, 31, 162)' ? ' allumé' : '')),
    note: text(document.querySelector('.compare-note')),
    panels: [...document.querySelectorAll('.compare-panel')].map(text).join(' | '),
    buttons: [...document.querySelectorAll('.compare-page button.ui-btn')].map((x) => x.textContent + (x.disabled ? ' (éteint)' : '')),
    map: Boolean(document.querySelector('.compare-map')),
    path: location.pathname + location.search,
  };
})()`;
const read = async () => (await evaluate(READ)) ?? {};
const checkedOf = (page) => page.neighbours?.map((n) => (n.on ? 'x' : '-')).join('');
const ready = (label) => waitFor(`document.querySelectorAll('.compare-tick').length > 0`, { timeout: 20_000, every: 50, label });
const seconds = (text) => { const m = /^(?:(\d+) min )?(\d+)(?: s)?$/.exec(text ?? ''); return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN; };
const gapSeconds = (text) => (text === 'pareil' ? 0 : seconds(text?.slice(1)) * (text?.startsWith('−') ? -1 : 1));
/** Ce qui déborde : la page, ou un texte coupé ou sorti de son cadre dans le tableau et la liste. */
const OVERFLOW = `(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('page plus large que l’écran : ' + document.documentElement.scrollWidth);
  for (const box of document.querySelectorAll('.compare-table :is(td, thead th), .compare-tick, .compare-label, .compare-tab')) {
    const r = box.getBoundingClientRect();
    if (r.width === 0) continue;
    for (const e of box.querySelectorAll('*')) { const c = e.getBoundingClientRect(); if (c.right > r.right + 1.5) out.push(e.textContent + ' sort de sa case'); }
  }
  return out.join(' ; ');
})()`;
const fits = async (what) => { const out = await evaluate(OVERFLOW); check(`${what} : rien ne déborde`, out === '', out); };
const size = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
};
const theme = (name) => evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(name)}`);
/** Capture dans les deux thèmes, posés à la main sur la page. */
const shootBoth = async (name) => {
  await shoot(`${name}-clair`);
  await theme('dark');
  await settle({ max: 1000 });
  await shoot(`${name}-sombre`);
  await theme('light');
};
const tabs = () => evaluate(`[...document.querySelectorAll('.stats-col > .ui-tabs .ui-tab')].map((t) => t.textContent)`);
const prepared = () => evaluate(`caches.has('tracker-comparaison')`);

// --- Mise en place ---
await go('/course', 5000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 5000, every: 50 });
await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(OUTINGS)}) dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await waitFor(async () => (await records())?.length === OUTINGS.length, { timeout: 30_000, label: 'fiches' });
await settle({ max: 2000, label: 'import' });
/** Nom du fichier rangé de chaque sortie : l'import peut le changer. */
const FILES = Object.fromEntries((await records()).map((r) => [r.title, encodeURIComponent(r.gpx)]));
check('neuf sorties importées', OUTINGS.every(([name]) => FILES[name.replace('.gpx', '')]), Object.keys(FILES).join(', '));

// 1. L'onglet.
await go('/statistiques?famille=voile');
check('voile : pas d’onglet « comparer »', !(await tabs())?.includes('comparer'));
await go('/statistiques?famille=course');
check('à pied : « comparer » en dernier, fermé', (await tabs())?.at(-1) === 'comparer' && !(await evaluate(`Boolean(document.querySelector('.compare-tab'))`)), await tabs());
check('aucune trace préparée avant de l’ouvrir', (await prepared()) === false);
await clickText('comparer', '.ui-tab');
const tab = () => evaluate(`document.querySelector('.compare-tab')?.innerText.replace(/\\s+/g, ' ')`);
await waitFor(async () => (await tab())?.includes('mêmes chemins.'), { timeout: 20_000, every: 50, label: 'voisines de l’onglet' });
check('la dernière sortie de la sélection et ses voisines', /Votre dernière sortie .*, 6,0 km 4 autres sorties passent par les mêmes chemins\./.test(await tab()), await tab());
check('traces gardées sur l’appareil', await waitFor(prepared, { timeout: 5000, label: 'document' }));
await shoot('onglet-1280');

// 2. À 1 280 px : tout sur un écran.
await clickText('Comparer cette sortie');
await ready('voisines');
await settle({ max: 1500 });
let page = await read();
check('quatre voisines, la plus proche d’abord, sans celle à l’envers', page.neighbours?.length === 4
  && ['6,0 km', '4,0 km', '3,0 km', '1,2 km'].every((km, k) => page.neighbours[k].text.includes(`${km} `)), JSON.stringify(page.neighbours));
check('trois cochées d’office, la quatrième retenue', checkedOf(page) === 'xxx-' && page.neighbours[3].off, checkedOf(page));
check('le fractionné est étiqueté, dans la liste et le tableau', page.neighbours?.[2].text.includes('fractionné') && page.head?.[3]?.endsWith('fractionné'), page.head?.join(', '));
check('toute la sortie : distance, temps, montée, cœur ou son absence', /^6,0 km 33 min \d\d \+\d\d m 150 bpm$/.test(page.total?.[0]) && page.total?.[2].endsWith('pas de cœur'), page.total?.join(' ; '));
check('sept sections, autant de numéros sur la carte', page.sections?.length === 7 && page.pins?.join() === '1,2,3,4,5,6,7', `${page.sections?.map((s) => s.label).join(' ; ')} / ${page.pins}`);
check('la montée porte son dénivelé', page.sections?.filter((s) => /^3 Montée, \+(49|50|51) m du km 1,9 à 2,6$/.test(s.label)).length === 1, page.sections?.map((s) => s.label).join(' ; '));
/** Écarts d'une colonne face au temps de départ : à allure fixe, ils se calculent. */
const wrongGaps = (column, expected) => page.sections.flatMap(({ label, cells }) => {
  if (!cells[column].time) return [];
  const lengthM = seconds(cells[0].time) * BASE_SPEED;
  const want = expected(lengthM, cells[column]);
  return Math.abs(gapSeconds(cells[column].gap) - want) <= 2 ? [] : [`${label} : ${cells[column].gap} au lieu de ${want.toFixed(1)} s`];
}).join(' ; ');
check('plus rapide : écarts justes, en vert', wrongGaps(1, (m) => m / FAST - m / BASE_SPEED) === '' && page.sections.every((s) => s.cells[1].kind === 'faster' || s.cells[1].kind === 'small'), wrongGaps(1, (m) => m / FAST - m / BASE_SPEED));
const stopped = page.sections?.filter((s) => s.cells[2].stop) ?? [];
check('l’arrêt compte dans le temps, et il est écrit', stopped.length === 1 && Math.abs(seconds(stopped[0].cells[2].stop.replace('arrêt ', '')) - STOP_S) <= 2
  && Math.abs(gapSeconds(stopped[0].cells[2].gap) - STOP_S) <= 2 && stopped[0].cells[2].kind === 'slower', JSON.stringify(stopped.map((s) => s.cells[2])));
check('même allure : « pareil » partout ailleurs', page.sections?.filter((s) => s.cells[2].gap === 'pareil').length === 4, page.sections?.map((s) => s.cells[2].text).join(' ; '));
check('pas passé là : un tiret', page.sections?.slice(5).every((s) => s.cells[2].text === '—') && page.sections?.slice(0, 4).every((s) => s.cells[3].text === '—'), page.sections?.map((s) => s.cells.map((c) => c.text).join(' / ')).join(' ; '));
check('plus lent : écarts justes, en rouge', page.sections?.slice(4).every((s) => s.cells[3].kind === 'slower') && wrongGaps(3, (m) => m / SLOW - m / BASE_SPEED) === '', wrongGaps(3, (m) => m / SLOW - m / BASE_SPEED));
check('pied : face à la sortie de départ', /^Écarts face au \d+ [^ .]+\.$/.test(page.note), page.note);
await click(`document.querySelectorAll('.compare-section')[2]`);
await settle({ max: 800 });
page = await read();
check('une ligne touchée s’allume, sur la carte aussi', page.sections?.map((s) => (s.lit ? 1 : 0)).join('') === '0010000' && page.pins?.[2] === '3 allumé', page.pins?.join());
await shootBoth('ordinateur');
await fits('1 280 px');
await click(`document.querySelectorAll('.compare-pin')[4]`);
await settle({ max: 800 });
check('un numéro touché allume sa ligne', (await read()).sections?.[4].lit === true);
await click(`document.querySelectorAll('.compare-tick')[3]`);
check('pas de quatrième coche', checkedOf(await read()) === 'xxx-');
for (const k of [1, 2]) { await click(`document.querySelectorAll('.compare-tick')[${k}]`); await settle({ max: 800 }); }
page = await read();
check('décochées : une seule colonne d’écarts, la quatrième se coche', checkedOf(page) === 'x---' && page.head?.length === 2 && !page.neighbours[3].off, checkedOf(page));
await click(`document.querySelectorAll('.compare-tick')[0]`);
await settle({ max: 800 });
page = await read();
check('aucune coche : la carte, et quoi faire', page.map && page.sections?.length === 0 && page.panels.includes('Cochez une sortie pour voir le tableau.'), page.panels);
await clickText('Partir d\'une autre sortie');
await settle({ max: 800 });
check('toutes les sorties à pied pour en changer', (await evaluate(`document.querySelectorAll('.compare-line').length`)) === 7);

// 3. Téléphone, 390 px.
await size(390, 844, true);
await go('/statistiques?famille=course&periode=annee');
await waitFor(async () => (await tab())?.includes('mêmes chemins.'), { timeout: 10_000, every: 50, label: 'onglet au téléphone' });
await evaluate(`document.querySelector('.compare-tab').scrollIntoView({ block: 'center' })`);
await shootBoth('onglet-390');
await fits('onglet à 390 px');
await clickText('Comparer cette sortie');
await ready('liste au téléphone');
await settle({ max: 1500 });
page = await read();
check('la liste seule, et son bouton', !page.map && page.sections?.length === 0 && page.buttons?.at(-1) === 'Comparer ces 4 sorties', page.buttons?.join(', '));
await shootBoth('liste-390');
await fits('liste à 390 px');
await click(`document.querySelectorAll('.compare-tick')[1]`);
await settle({ max: 800 });
await clickText('Comparer ces 3 sorties');
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 5000, every: 50, label: 'tableau' });
await settle({ max: 1500 });
page = await read();
check('le tableau et la carte, sans la liste', page.map && page.head?.length === 3 && page.neighbours?.length === 0 && page.path.includes('vue=tableau'), page.path);
await evaluate('history.back()');
await ready('liste rendue');
check('retour du navigateur : la liste, coches gardées', checkedOf(await read()) === 'x-x-', checkedOf(await read()));
await click(`document.querySelectorAll('.compare-tick')[1]`);
await settle({ max: 800 });
await clickText('Comparer ces 4 sorties');
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 5000, every: 50, label: 'tableau' });
await click(`document.querySelectorAll('.compare-section')[2]`);
await settle({ max: 1500 });
await shootBoth('tableau-390');
await fits('tableau à 390 px');
await evaluate('window.scrollTo(0, 500)');
await settle({ max: 800 });
const stuck = await evaluate(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const [m, h] = [r('.compare-map'), r('.compare-table thead tr')]; return [scrollY, m.top, m.width, h.top - m.bottom].map(Math.round); })()`);
check('en descendant, la carte reste en haut, d’un bord à l’autre, l’en-tête du tableau dessous', stuck?.[0] > 300 && stuck[1] === 0 && stuck[2] === 390 && Math.abs(stuck[3]) <= 1, stuck?.join(', '));
await shoot('tableau-390-descendu');
await evaluate('window.trackerBack()');
await ready('liste au retour');
check('retour d’Android : la liste, coches gardées', checkedOf(await read()) === 'xxx-', checkedOf(await read()));
await evaluate('window.trackerBack()');
await waitFor(`Boolean(document.querySelector('.stats-page'))`, { timeout: 5000, every: 50 });
await settle({ max: 1000 });
check('puis Statistiques, même famille, même période, onglet ouvert', (await evaluate('location.pathname + location.search')) === '/statistiques?famille=course&periode=annee' && (await tab()) !== undefined, await evaluate('location.pathname + location.search'));
await size(360, 740, true);
await go(address('course', FILES.depart, '&vue=tableau'));
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 10_000, every: 50, label: 'lien du tableau' });
await fits('lien ouvert sur le tableau, à 360 px');

// 4. Cas vides et adresses incomplètes.
await size(390, 844, true);
await go(address('course', FILES.seule));
await waitFor(async () => (await read()).panels?.includes('Aucune sortie à comparer'), { timeout: 10_000, every: 50, label: 'aucune voisine' });
page = await read();
check('aucune voisine : dit pourquoi, et quoi faire', page.panels?.includes('dans le même sens sur 500 m d\'affilée') && page.buttons?.join() === 'Choisir une autre sortie', page.panels);
await shoot('aucune-voisine-390');
await clickText('Choisir une autre sortie');
await settle({ max: 800 });
await click(`document.querySelectorAll('.compare-line')[0]`);
await ready('autre départ');
check('une autre sortie de départ, prise dans la liste', (await read()).path.includes(`depart=${FILES.depart}`), (await read()).path);
await go(address('velo', FILES['velo-1'], '&vue=tableau'));
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 10_000, every: 50, label: 'vélo' });
await settle({ max: 1500 });
page = await read();
check('à vélo, une seule voisine : deux colonnes', page.head?.length === 2 && /1 sortie voisine, 5,0 km en commun/i.test(page.panels) && page.sections?.length === 5, `${page.head} ${page.panels}`);
await shoot('une-voisine-390');
await clickText('Changer les sorties');
await ready('liste depuis un lien');
page = await read();
check('« Changer les sorties », même d’un lien ouvert sur le tableau : la liste', checkedOf(page) === 'x' && !page.path.includes('vue=') && page.buttons?.at(-1) === 'Comparer ces 2 sorties', page.path);
await go(address('course', 'supprimee.gpx'));
await waitFor(async () => (await read()).panels?.includes('n’est plus dans Tracker'), { timeout: 10_000, every: 50, label: 'supprimée' });
check('sortie de départ supprimée : la liste pour en prendre une autre', (await evaluate(`document.querySelectorAll('.compare-line').length`)) === 7, (await read()).panels);
await shoot('supprimee-390');
await go(`${PAGE}?famille=course`);
await ready('sans départ');
check('sans sortie de départ : la dernière', (await read()).panels?.includes('Votre dernière sortie'), (await read()).panels);
await go(PAGE);
await waitFor(`location.pathname === '/statistiques'`, { timeout: 5000, every: 50 });
check('sans famille : Statistiques', (await evaluate('location.pathname')) === '/statistiques');

// Première ouverture sur un appareil lent : traces oubliées, chaque GPX retenu deux secondes.
await evaluate(`caches.delete('tracker-comparaison')`);
const slow = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const text = Blob.prototype.text;
  Blob.prototype.text = async function () { if (this.name?.endsWith('.gpx')) await new Promise((r) => setTimeout(r, 2000)); return text.call(this); };
})()` });
await go(address('course', FILES.depart), 1500);
await waitFor(async () => (await read()).panels?.includes('2 sorties prêtes'), { timeout: 10_000, every: 50, label: 'préparation' });
check('préparation : combien sont prêtes, une par une', /Vos sorties se préparent 2 sorties prêtes sur 7\./.test((await read()).panels), (await read()).panels);
await shoot('preparation-390');
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: slow.result.identifier });

// 5. Enregistrement en cours après une relance : trois traces gardées, quatre à préparer, qui attendent. En dernier :
// l'enregistrement reprendrait à toute relance de la page.
await size(1280, 900, false);
await go(address('course', FILES.depart));
await ready('tout préparé');
const DOCUMENT = `['tracker-comparaison', '/comparaison-gardee/comparaison.json']`;
const kept = () => evaluate(`(async () => { const [cache, url] = ${DOCUMENT}; const r = await (await caches.open(cache)).match(url); return r ? Object.keys((await r.json()).entries).length : 0; })()`);
await waitFor(async () => (await kept()) >= 7, { timeout: 15_000, label: 'document complet' });
await evaluate(`(async () => {
  const [cache, url] = ${DOCUMENT};
  const c = await caches.open(cache);
  const doc = await (await c.match(url)).json();
  const files = ${JSON.stringify([FILES.depart, FILES.rapide, FILES.seule].map(decodeURIComponent))};
  for (const key of Object.keys(doc.entries)) if (!files.some((file) => key.endsWith('|' + file))) delete doc.entries[key];
  await c.put(url, new Response(JSON.stringify(doc)));
})()`);
await go('/enregistrer', 6000);
await clickText('À pied');
await settle({ max: 800 });
await click(`[...document.querySelectorAll('input[type=radio]')][1]`);
await settle({ max: 800 });
await b.importGpx(OUTINGS[6][1], 'rejeu.gpx', 'input[type=file]');
await waitFor(`/\\d points/.test(document.body.innerText.replace(/\\s/g, ' '))`, { timeout: 5000, label: 'rejeu chargé' });
const started = await clickText('Démarrer');
await waitFor(`!document.body.innerText.includes('Démarrer')`, { timeout: 5000, label: 'enregistrement' });
/** Autre page sans relancer l'application, qui porte l'enregistrement. */
const move = (path) => evaluate(`(() => { history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })); })()`);
await move(address('course', FILES.depart));
await ready('voisine déjà prête');
await settle({ max: 1500 });
page = await read();
check('enregistrement en cours : la voisine prête, et ce qui manque, sans la dire seule', started === 'ok' && page.neighbours?.length === 1
  && page.sections?.length > 0 && !/1 sortie voisine/i.test(page.panels) &&page.panels.includes('Il manque 4 sorties : la préparation reprendra après l\'enregistrement en cours.'), page.panels);
await shoot('enregistrement-voisine-1280');
await move(address('course', FILES.seule));
await waitFor(async () => (await read()).panels?.includes('Vos sorties se préparent'), { timeout: 5000, every: 50, label: 'préparation en attente' });
await settle({ max: 1500 });
page = await read();
check('aucune voisine encore : la préparation attend, jamais « aucune sortie à comparer », la carte reste', page.map && !page.panels?.includes('Aucune')
  && page.panels?.includes('0 sortie prête sur 4. La suite reprendra après l’enregistrement en cours.'), page.panels);
await shoot('enregistrement-aucune-1280');
await move('/statistiques?famille=course');
await waitFor(async () => (await tab())?.includes('Il manque 4 sorties'), { timeout: 5000, every: 50, label: 'onglet pendant un enregistrement' });
check('l’onglet le dit aussi', /1 autre sortie passe par les mêmes chemins\. Il manque 4 sorties/.test(await tab()), await tab());

await finish();
