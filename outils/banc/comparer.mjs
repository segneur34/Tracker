// Banc de test : comparer ses sorties (éléments 388 et 393) : le bouton de Statistiques, les trois écrans de
// /statistiques/comparer, et l'entrée du « … » d'une analyse.
// Usage : node comparer.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (fausses tuiles). Le script importe neuf sorties synthétiques à 1 Hz : une course de
// départ de 6 km à 3 m/s avec une montée, une autre arrêtée à mi-chemin, une plus rapide, un fractionné plus lent sur la
// seconde moitié, une courte, la même à l'envers, une seule en son lieu, et deux sorties à vélo. Il vérifie :
//  1. le bouton de Statistiques (Tout, à pied, vélo), plus d'onglet, un ancien onglet mémorisé sans effet ;
//  2. à 1 280 px : la liste de départ (activités, tris retenus), les voisines à cocher, trois au plus, « Voir toutes », le
//     tableau, dont les écarts, connus, tombent juste, la carte et la section allumée des deux côtés ;
//  3. à 390 px : le même parcours, le bouton du bas toujours en vue, la carte et l'en-tête collés, chaque retour ;
//  4. depuis une analyse : l’entrée du menu, le retour avec son origine, un fractionné ;
//  5. les cas vides : aucune voisine, une seule, sortie de départ supprimée, adresse incomplète, préparation en cours ;
//  6. un enregistrement en cours (rejeu) pendant que des traces manquent : ce qui manque est dit, jamais « rien à comparer » ;
//  7. rien qui déborde, en clair et en sombre.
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
    neighbours: [...document.querySelectorAll('.lib-row--check')].map((row) => { const t = row.querySelector('[role=checkbox]'); return { text: text(row), note: text(row.querySelector('.lib-row__choice')), on: t.getAttribute('aria-checked') === 'true', off: t.getAttribute('aria-disabled') === 'true' }; }),
    starts: document.querySelectorAll('.lib-row--pick').length,
    base: text(document.querySelector('.lib-row--fixed')),
    others: document.querySelectorAll('.lib-row--off').length,
    manage: [...document.querySelectorAll('.lib-row button')].map((x) => x.textContent).filter((x) => /Renommer|Supprimer/.test(x)).length,
    dock: document.querySelector('.selection-dock button')?.textContent ?? null,
    head: [...document.querySelectorAll('.compare-table thead th')].slice(1).map((t) => t.textContent),
    total: [...document.querySelectorAll('.compare-total td')].map(text),
    sections: [...document.querySelectorAll('.compare-section')].map((r) => ({ label: text(r.querySelector('th')), lit: r.classList.contains('compare-section--lit'), cells: cells(r) })),
    pins: [...document.querySelectorAll('.compare-pin span')].map((p) => p.textContent + (p.style.background === 'rgb(123, 31, 162)' ? ' allumé' : '')),
    note: text(document.querySelector('.compare-note')),
    panels: [...document.querySelectorAll('.compare-panel, .compare-step')].map(text).join(' | '),
    buttons: [...document.querySelectorAll('.compare-page button.ui-btn')].map((x) => x.textContent + (x.disabled ? ' (éteint)' : '')),
    map: Boolean(document.querySelector('.compare-map')),
    path: location.pathname + location.search,
  };
})()`;
const read = async () => (await evaluate(READ)) ?? {};
const checkedOf = (page) => page.neighbours?.map((n) => (n.on ? 'x' : '-')).join('');
const ready = (label) => waitFor(`document.querySelectorAll('.lib-row--check').length > 0`, { timeout: 20_000, every: 50, label });
const seconds = (text) => { const m = /^(?:(\d+) min )?(\d+)(?: s)?$/.exec(text ?? ''); return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN; };
const gapSeconds = (text) => (text === 'pareil' ? 0 : seconds(text?.slice(1)) * (text?.startsWith('−') ? -1 : 1));
/** Ce qui déborde : la page, ou un texte coupé ou sorti de son cadre dans le tableau et la liste. */
const OVERFLOW = `(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('page plus large que l’écran : ' + document.documentElement.scrollWidth);
  for (const box of document.querySelectorAll('.compare-table :is(td, thead th), .compare-label, .lib-row, .selection-dock')) {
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
/** Touche la ligne `k` d'une sorte de lignes, ou sa vignette. */
const touch = (kind, k, part = '.lib-row__main') => click(`document.querySelectorAll('.lib-row--${kind}')[${k}].querySelector('${part}')`);
const starting = () => waitFor(`document.querySelectorAll('.lib-row--pick').length > 0`, { timeout: 10_000, every: 50, label: 'liste de départ' });
const here = () => evaluate('location.pathname + location.search');
const path = async () => new URL(await evaluate('location.href'));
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

// 1. Le bouton de Statistiques.
await evaluate(`localStorage.setItem('tracker.sections', JSON.stringify({ ...JSON.parse(localStorage.getItem('tracker.sections') ?? '{}'), statistiques: { comparer: true, general: true } }))`);
const button = () => evaluate(`document.querySelector('.stats-choice__compare')?.getAttribute('href') ?? null`);
await go('/statistiques?famille=voile');
check('voile : pas de bouton', (await button()) === null);
await go('/statistiques?famille=course&periode=trente');
check('à pied : le bouton, au-dessus de « Sélection », sans la période', (await button()) === `${PAGE}?famille=course`
  && (await evaluate(`document.querySelector('.stats-choice__compare').getBoundingClientRect().bottom <= document.querySelector('.stats-choice__open').getBoundingClientRect().top`)), await button());
check('plus d’onglet « comparer », un ancien onglet ouvert ne montre rien', !(await tabs())?.includes('comparer') && (await tabs())?.length > 3 && !(await evaluate(`Boolean(document.querySelector('.compare-panel'))`)), await tabs());
check('aucune trace préparée avant de l’ouvrir', (await prepared()) === false);
await go('/statistiques?famille=course&activite=run-intervals');
await go('/statistiques?famille=course&activite=running');
check('l’activité choisie suit', (await button()) === `${PAGE}?famille=course&activite=running`, await button());
await go(PAGE);
await starting();
let page = await read();
check('ouverte sans sport : les neuf sorties, à pied et à vélo', page.starts === 9, String(page.starts));
check('ni « Renommer » ni « Supprimer »', page.manage === 0);
check('traces gardées sur l’appareil dès cet écran', await waitFor(prepared, { timeout: 10_000, label: 'document' }));

// 2. À 1 280 px.
const pills = () => evaluate(`[...document.querySelectorAll('.selection-bar .ui-tab')].map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | ')`);
await go(`${PAGE}?famille=course`);
await starting();
await settle({ max: 1500 });
check('à pied : sept sorties, fractionné compris', (await read()).starts === 7 && /tous \(7\)\*/.test(await pills()), await pills());
await shootBoth('depart-1280');
await fits('départ à 1 280 px');
await click(`document.querySelectorAll('.session-sort__button')[0]`);
await settle({ max: 800 });
await clickText('distance', '.session-sort__sheet button');
await settle({ max: 800 });
const sorted = () => evaluate(`document.querySelectorAll('.session-sort__button')[0].textContent`);
check('le tri choisi s’applique', (await sorted()) === 'distance', await sorted());
await click(`[...document.querySelectorAll('.lib-row--pick')].find((x) => /1,2/.test(x.textContent)).querySelector('.lib-row__preview')`);
await waitFor(`Boolean(document.querySelector('.lib-row--fixed'))`, { timeout: 5000, every: 50, label: 'départ choisi' });
check('toucher le tracé choisit la sortie, sans ouvrir son analyse', (await path()).searchParams.get('depart') === decodeURIComponent(FILES.courte), await here());
await clickText('Changer');
await starting();
check('« Changer » : la liste de départ, tri gardé', (await sorted()) === 'distance' && (await here()) === `${PAGE}?famille=course`, `${await sorted()} ${await here()}`);
await go(`${PAGE}?famille=course`);
await starting();
await touch('pick', 0);
await ready('voisines');
await settle({ max: 1500 });
page = await read();
check('la sortie de départ rappelée, avec « Changer »', page.base?.includes('6,0') && /changer$/i.test(page.base), page.base);
check('quatre voisines, la plus proche d’abord, sans celle à l’envers', page.neighbours?.length === 4
  && ['6,0 km', '4,0 km', '3,0 km', '1,2 km'].every((km, k) => page.neighbours[k].note.startsWith(`${km} en commun`)), JSON.stringify(page.neighbours));
check('aucune cochée d’avance, le bouton dit quoi faire', checkedOf(page) === '----' && page.dock === 'Cochez au moins une sortie' && page.buttons?.includes('Cochez au moins une sortie (éteint)'), `${checkedOf(page)} ${page.dock}`);
check('la barre du bas touche le bord de la fenêtre', (await evaluate(`Math.round(innerHeight - document.querySelector('.selection-dock').getBoundingClientRect().bottom)`)) === 0);
await shootBoth('cocher-1280');
await touch('check', 0);
await settle({ max: 800 });
await touch('check', 1, '.lib-row__preview');
await settle({ max: 800 });
await touch('check', 2, '.lib-row__choice');
await settle({ max: 800 });
page = await read();
check('la ligne, son tracé ou sa case cochent ; à trois, la quatrième se grise', checkedOf(page) === 'xxx-' && page.neighbours[3].off && page.dock === 'Comparer ces 4 sorties', `${checkedOf(page)} ${page.dock}`);
await touch('check', 3);
await settle({ max: 500 });
check('pas de quatrième coche', checkedOf(await read()) === 'xxx-');
await evaluate(`document.querySelectorAll('.lib-row--check [role=checkbox]')[2].focus()`);
for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ' } : {}) });
await settle({ max: 800 });
check('au clavier, l’espace décoche, une seule fois', checkedOf(await read()) === 'xx--', checkedOf(await read()));
await touch('check', 2);
await settle({ max: 800 });
await clickText('Voir toutes (2 autres)');
await settle({ max: 800 });
page = await read();
check('« Voir toutes » : les deux autres, en gris, sans case', page.others === 2 && (await evaluate(`document.querySelectorAll('.lib-row--off :is([role=checkbox], .lib-row__choice, button)').length`)) === 0, String(page.others));
await fits('à cocher, à 1 280 px');
await shoot('toutes-1280');
await clickText('Comparer ces 4 sorties');
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 5000, every: 50, label: 'tableau' });
await settle({ max: 1500 });
page = await read();
check('le tableau seul avec la carte, le fractionné étiqueté', page.map && page.neighbours?.length === 0 && page.head?.[3]?.endsWith('fractionné'), page.head?.join(', '));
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
await clickText('Changer les sorties');
await ready('liste rendue');
check('« Changer les sorties » : la liste, coches gardées', checkedOf(await read()) === 'xxx-', checkedOf(await read()));

// 3. Téléphone, 390 px.
await size(390, 844, true);
await go('/statistiques?famille=course&periode=annee');
await settle({ max: 1000 });
await shootBoth('statistiques-390');
await fits('Statistiques à 390 px');
await clickText('Comparer des sorties', 'a');
await starting();
await settle({ max: 1500 });
await shootBoth('depart-390');
await fits('départ à 390 px');
await touch('pick', 0);
await ready('liste au téléphone');
await settle({ max: 1500 });
/** Bas du bouton et haut de la barre du bas, pour voir s'il est en vue. */
const dock = () => evaluate(`(() => { const d = document.querySelector('.selection-dock')?.getBoundingClientRect(); return d ? [Math.round(d.top), Math.round(d.bottom), innerHeight] : null; })()`);
const inView = (d) => d !== null && d[0] > 0 && d[1] <= d[2] - 60 && d[1] >= d[2] - 70;
const [first] = [await dock()];
await evaluate('window.scrollTo(0, 99999)');
await settle({ max: 500 });
const last = await dock();
check('le bouton du bas en vue, en haut comme en bas de la liste, juste au-dessus de la barre', inView(first) && inView(last), `${first} ; ${last}`);
await evaluate('window.scrollTo(0, 0)');
await shootBoth('cocher-390');
await fits('à cocher, à 390 px');
for (const k of [0, 2]) { await evaluate(`document.querySelectorAll('.lib-row--check')[${k}].scrollIntoView({ block: 'center' })`); await touch('check', k); await settle({ max: 800 }); }
await shoot('coche-390');
await clickText('Comparer ces 3 sorties');
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 5000, every: 50, label: 'tableau' });
await settle({ max: 1500 });
page = await read();
check('le tableau et la carte, sans la liste', page.map && page.head?.length === 3 && page.neighbours?.length === 0 && page.path.includes('vue=tableau'), page.path);
await evaluate('history.back()');
await ready('liste rendue');
check('retour du navigateur : la liste, coches gardées', checkedOf(await read()) === 'x-x-', checkedOf(await read()));
await evaluate(`document.querySelectorAll('.lib-row--check')[1].scrollIntoView({ block: 'center' })`);
await touch('check', 1);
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
await starting();
check('puis la liste de départ', (await here()) === `${PAGE}?famille=course`, await here());
await evaluate('window.trackerBack()');
await waitFor(`Boolean(document.querySelector('.stats-page'))`, { timeout: 5000, every: 50 });
await settle({ max: 1000 });
check('puis Statistiques, même famille, même période', (await here()) === '/statistiques?famille=course&periode=annee', await here());
await go(PAGE);
await starting();
await touch('pick', 1);
await ready('vélo pris dans « Tout »');
check('ouverte dans « Tout » : la sortie choisie donne son sport', (await path()).searchParams.get('famille') === 'velo', await here());
await evaluate('window.trackerBack()');
await starting();
check('le retour rend la liste des deux sports', (await read()).starts === 9 && (await here()) === PAGE, await here());
await size(360, 740, true);
await go(address('course', FILES.depart, `&avec=${FILES.arretee}&avec=${FILES.rapide}&avec=${FILES.fractionnee}&vue=tableau`));
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 10_000, every: 50, label: 'lien du tableau' });
await fits('lien ouvert sur le tableau, à 360 px');

// 4. Depuis une analyse.
await size(390, 844, true);
const menu = async () => {
  await waitFor(`Boolean(document.querySelector('.an-name-line .ui-more__button'))`, { timeout: 10_000, every: 50, label: 'analyse' });
  await settle({ max: 2000 });
  await click('.an-name-line .ui-more__button');
  await settle({ max: 500 });
  return evaluate(`[...document.querySelectorAll('.an-name-line .ui-more__panel .ui-btn')].map((x) => x.textContent.trim())`);
};
const ENTRY = 'Comparer avec d\'autres sorties';
await go('/recentes');
await evaluate(`document.querySelector('.lib-row__main').click()`);
const entries = await menu();
check('l’entrée en tête du « … »', entries?.[0] === ENTRY, entries?.join(' | '));
await shootBoth('menu-390');
await clickText(ENTRY, '.ui-more__panel a');
await ready('depuis l’analyse');
check('directement les autres sorties, celle-ci au départ', (await path()).searchParams.get('depart') === decodeURIComponent(FILES.depart), await here());
await evaluate('window.trackerBack()');
await waitFor(`location.pathname === '/course/analyse'`, { timeout: 5000, every: 50 });
check('le retour rend l’analyse et son origine', (await path()).searchParams.get('depuis') === 'recentes' && (await path()).searchParams.get('session') === decodeURIComponent(FILES.depart), await here());
await go(`/fractionne/analyse?session=${FILES.fractionnee}`);
check('l’entrée aussi pour un fractionné', (await menu())?.[0] === ENTRY);
await clickText(ENTRY, '.ui-more__panel a');
await ready('depuis un fractionné');
check('il se compare avec les courses', (await path()).searchParams.get('famille') === 'course' && (await read()).neighbours.length > 0, await here());

// 5. Cas vides et adresses incomplètes.
await go(address('course', FILES.seule));
await waitFor(async () => (await read()).panels?.includes('Aucune sortie à comparer'), { timeout: 10_000, every: 50, label: 'aucune voisine' });
page = await read();
check('aucune voisine : dit pourquoi, et quoi faire', page.panels?.includes('dans le même sens sur 500 m d\'affilée') && /changer$/i.test(page.base) && page.dock === null, page.panels);
await shoot('aucune-voisine-390');
await go(address('velo', FILES['velo-1'], `&avec=${FILES['velo-2']}&vue=tableau`));
await waitFor(`document.querySelectorAll('.compare-section').length > 0`, { timeout: 10_000, every: 50, label: 'vélo' });
await settle({ max: 1500 });
page = await read();
check('à vélo, une seule voisine : deux colonnes', page.head?.length === 2 && /1 sortie voisine, 5,0 km en commun/i.test(page.panels) && page.sections?.length === 5, `${page.head} ${page.panels}`);
check('à vélo, le tableau et le titre passent au-dessus du fond dessiné', (await evaluate(`['.compare-table', '.ui-page-header'].every((s) => getComputedStyle(document.querySelector(s)).position !== 'static')`)) === true);
await shoot('une-voisine-390');
await clickText('Changer les sorties');
await ready('liste depuis un lien');
page = await read();
check('« Changer les sorties », même d’un lien ouvert sur le tableau : la liste', checkedOf(page) === 'x' && !page.path.includes('vue=') && page.dock === 'Comparer ces 2 sorties', page.path);
await go(address('course', FILES.depart, `&avec=${FILES.envers}&vue=tableau`));
await ready('tableau sans voisine');
check('tableau demandé avec une sortie d’ailleurs : la liste, rien de coché', checkedOf(await read()) === '----', checkedOf(await read()));
await go(address('course', 'supprimee.gpx'));
await waitFor(async () => (await read()).panels?.includes('n’est plus dans Tracker'), { timeout: 10_000, every: 50, label: 'supprimée' });
await shoot('supprimee-390');
await clickText('Choisir une autre sortie');
await starting();
check('sortie de départ supprimée : la liste pour en prendre une autre', (await read()).starts === 7, await here());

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

// 6. Enregistrement en cours après une relance : trois traces gardées, quatre à préparer, qui attendent. En dernier :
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
  && page.panels.includes('Il manque 4 sorties : la préparation reprendra après l\'enregistrement en cours.'), page.panels);
await shoot('enregistrement-voisine-1280');
await move(address('course', FILES.seule));
await waitFor(async () => (await read()).panels?.includes('Vos sorties se préparent'), { timeout: 5000, every: 50, label: 'préparation en attente' });
await settle({ max: 1500 });
page = await read();
check('aucune voisine encore : la préparation attend, jamais « aucune sortie à comparer »', !page.panels?.includes('Aucune')
  && page.panels?.includes('0 sortie prête sur 4. La suite reprendra après l’enregistrement en cours.'), page.panels);
await shoot('enregistrement-aucune-1280');
await finish();
