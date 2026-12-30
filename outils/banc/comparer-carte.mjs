// Banc de test : comparer depuis une sélection de la carte des sorties (élément 394).
// Usage : node comparer-carte.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (fausses tuiles), huit sorties synthétiques sur un même chemin : quatre courses qui
// passent par la zone (dont une à l'envers), une course qui n'en suit que la fin, hors de la zone, deux à vélo, une en wing.
//  1. à 1 280 px et à 390 px, une zone : le bouton de la page de liste, le départ pris dans la zone seule, ses voisines
//     d'abord, celle à l'envers dite, « Voir toutes » et celle d'ailleurs cochée, le tableau, puis chaque retour jusqu'à la
//     liste, même tri, même onglet, même défilement ;
//  2. la petite liste de la carte : son bouton, et le retour à la même vue ;
//  3. les sorties semblables : droit aux autres, « Changer », les retours ;
//  4. une zone sans rien à comparer : pas de bouton ; une adresse abîmée ; un rechargement en route.
import { connectOnTiles } from './lib/tuiles.mjs';

const b = await connectOnTiles('comparer-carte.mjs');
const { send, evaluate, go, settle, waitFor, records, shoot, click, clickText, check, finish } = b;

const M_PER_DEG = (6_371_000 * Math.PI) / 180;
const [LAT0, LON0] = [12, -30];
/** Point à `e` mètres vers l'est sur le chemin, une route sinueuse en plein océan. */
const at = (e, n = 250 * Math.sin(e / 700)) => ({ lat: LAT0 + n / M_PER_DEG, lon: LON0 + e / (M_PER_DEG * Math.cos((LAT0 * Math.PI) / 180)) });
const outing = (name, type, daysAgo, { from = 0, to = 6000, speed = 3, back = false, spot = (e) => at(e) }) => {
  const start = new Date(Date.now() - daysAgo * 86_400_000).setHours(9, 0, 0, 0);
  const rows = [];
  for (let k = 0; from + k * speed <= to; k++) {
    const { lat, lon } = spot(back ? to - k * speed : from + k * speed);
    rows.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>40</ele><time>${new Date(start + k * 1000).toISOString()}</time></trkpt>`);
  }
  return [`${name}.gpx`, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><type>${type}</type><trkseg>${rows.join('\n')}</trkseg></trk></gpx>\n`];
};
const OUTINGS = [
  outing('depart', 'running', 2, {}), outing('rapide', 'running', 9, { speed: 3.3 }), outing('courte', 'running', 16, { to: 2400 }),
  outing('envers', 'running', 23, { back: true }), outing('ailleurs', 'running', 30, { from: 3500 }),
  outing('velo-1', 'cycling', 5, { speed: 7 }), outing('velo-2', 'cycling', 12, { speed: 6.5 }),
  outing('wing', 'wingfoil', 7, { to: 3000, speed: 6, spot: (e) => at(400 + 100 * Math.sin(e / 200), e - 1500) }),
];

/** Zone d'un coin à l'autre, en mètres, dans l'adresse. */
const zoneOf = (e0, n0, e1, n1) => {
  const world = ({ lat, lon }) => { const s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256]; };
  return new URLSearchParams({ zone: ['rect', ...world(at(e0, n1)), ...world(at(e1, n0))].join(',') }).toString();
};
const ZONE = zoneOf(200, -100, 1000, 600);
const LIST = '/carte/sorties';

const read = () => evaluate(`(() => {
  const text = (e) => e?.innerText.replace(/\\s+/g, ' ').trim() ?? null;
  const all = (s) => [...document.querySelectorAll(s)];
  return {
    path: location.pathname, search: location.search,
    rows: all('.lib-row').length, starts: all('.lib-row--pick').length, grey: all('.lib-row--off').length,
    checks: all('.lib-row--check [role=checkbox]').map((x) => (x.getAttribute('aria-checked') === 'true' ? 'x' : '-')).join(''),
    steps: all('.compare-step, .compare-panel').map(text).join(' | '),
    back: text(document.querySelector('.compare-page .ui-back')) ?? document.querySelector('.compare-page .ui-back')?.textContent,
    dock: text(document.querySelector('.selection-dock')), all: text(document.querySelector('.compare-all')),
    sort: text(document.querySelector('.session-sort__button')), tab: text(document.querySelector('.ui-tab[aria-pressed=true]')),
    columns: all('.compare-table thead th').length - 1, y: Math.round(scrollY), wide: document.documentElement.scrollWidth > innerWidth,
    results: text(document.querySelector('.outing-results .outings-title')),
  };
})()`);
const size = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
};
const until = (selector, label) => waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, { timeout: 20_000, every: 50, label });
const BUTTON = `[...document.querySelectorAll('.selection-head__actions a, .outing-results button')].find((x) => x.textContent.trim() === 'Comparer')`;
const press = async () => { await waitFor(`Boolean(${BUTTON})`, { timeout: 20_000, every: 50, label: 'bouton' }); await click(BUTTON); };
const up = async (selector, label) => { await evaluate('window.trackerBack()'); await until(selector, label); await settle({ max: 800 }); return read(); };
/** Voisines montrées, et ce qui est laissé de côté dit : la recherche et la sélection sont finies. */
const listed = async (count) => { await waitFor(`document.querySelectorAll('.lib-row--check').length >= ${count} && Boolean(document.querySelector('.compare-all'))`, { timeout: 20_000, every: 50, label: 'voisines' }); await settle({ max: 800 }); return read(); };
const row = (kind, k) => click(`document.querySelectorAll('.lib-row--${kind}')[${k}].querySelector('.lib-row__main')`);
/** Jour de la sortie « depart », tel que sa ligne l'écrit. */
const DEPART_DAY = new Date(Date.now() - 2 * 86_400_000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const LEFT_OUT = 'ne se compare pas : elle ne suit pas ces chemins dans le même sens';

await go('/course', 5000);
await until('input[type=file][accept*=".gpx"]', 'import');
await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(OUTINGS)}) dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await waitFor(async () => (await records())?.length === OUTINGS.length, { timeout: 30_000, label: 'fiches' });
await settle({ max: 2000 });
const FILES = Object.fromEntries((await records()).map((r) => [r.title, r.gpx]));

// 1. La page de liste d'une zone, à l'ordinateur puis au téléphone.
for (const [label, width, height, mobile] of [['1280', 1280, 900, false], ['390', 390, 844, true]]) {
  await size(width, height, mobile);
  await go(`${LIST}?${ZONE}`, 5000);
  await waitFor(`document.querySelectorAll('.lib-row').length === 7`, { timeout: 20_000, every: 50, label: 'zone' });
  await click(`document.querySelectorAll('.session-sort__button')[0]`);
  await settle({ max: 500 });
  await clickText('distance', '.session-sort__sheet button');
  await settle({ max: 500 });
  await evaluate('window.scrollTo(0, 120)');
  await settle({ max: 500 });
  const before = await read();
  check(`${label} : la zone a ses sept sorties, triées`, before.rows === 7 && before.sort === 'distance' && !before.wide, JSON.stringify(before));
  await shoot(`carte-liste-${label}`);
  await press();
  await until('.lib-row--pick', 'départ');
  await waitFor(`document.querySelectorAll('.lib-row--pick').length === 6`, { timeout: 10_000, every: 50, label: 'six départs' });
  await settle({ max: 800 });
  let page = await read();
  check(`${label} : le départ, dans la zone seule, la wing dite, même tri`, page.starts === 6 && page.steps.includes('Sorties de la zone. 1 en voile ne se compare pas.') && page.sort === 'distance' && !page.wide, JSON.stringify(page));
  check(`${label} : le retour porte le nom de la liste`, /Sorties de la zone/i.test(page.back ?? ''), page.back);
  await shoot(`carte-depart-${label}`);
  await click(`[...document.querySelectorAll('.lib-row--pick')].find((x) => x.textContent.includes(${JSON.stringify(DEPART_DAY)})).querySelector('.lib-row__main')`);
  page = await listed(2);
  const direct = new URLSearchParams(page.search).get('depart') === FILES.depart;
  check(`${label} : ses voisines de la zone, aucune cochée`, page.checks === '--' && page.steps.includes('Celles de la zone'), JSON.stringify(page));
  check(`${label} : celle à l’envers est dite`, page.steps.includes(`1 sortie de la zone ${LEFT_OUT}`), page.steps);
  check(`${label} : « Voir toutes » compte celle d’ailleurs et celle à l’envers`, direct && page.all?.toLowerCase() === 'voir toutes (2 autres)', page.all);
  await shoot(`carte-cocher-${label}`);
  await clickText('Voir toutes (2 autres)');
  await settle({ max: 800 });
  page = await read();
  check(`${label} : celle d’ailleurs se coche, celle à l’envers en gris`, page.checks === '---' && page.grey === 1 && page.steps.includes('Hors de votre sélection') && !page.wide, JSON.stringify(page));
  await row('check', 0);
  await settle({ max: 500 });
  await row('check', 2);
  await settle({ max: 500 });
  await shoot(`carte-toutes-${label}`);
  await clickText('Comparer ces 3 sorties');
  await until('.compare-section', 'tableau');
  await settle({ max: 1000 });
  check(`${label} : le tableau des trois`, (await read()).columns === 3, JSON.stringify(await read()));
  await evaluate('window.trackerBack()');
  page = await listed(3);
  check(`${label} : retour, les coches gardées, celle d’ailleurs montrée`, page.checks === 'x-x' && page.steps.includes('Hors de votre sélection'), JSON.stringify(page));
  page = await up('.lib-row--pick', 'départ rendu');
  check(`${label} : puis le départ, dans la zone`, page.starts === 6 && page.sort === 'distance', JSON.stringify(page));
  page = await up('.selection-head', 'liste rendue');
  check(`${label} : puis la liste telle que quittée`, page.path === LIST && page.rows === 7 && page.sort === 'distance' && page.y === before.y, JSON.stringify([page, before.y]));
}

// L'onglet d'activité suit, à l'aller comme au retour.
await clickText('Course (4)', '.selection-bar .ui-tab');
await settle({ max: 500 });
await press();
await waitFor(`document.querySelectorAll('.lib-row--pick').length === 4`, { timeout: 10_000, every: 50, label: 'quatre courses' });
let page = await read();
check('onglet « Course » : quatre courses au départ', page.starts === 4 && /^Course/i.test(page.tab ?? ''), JSON.stringify(page));
page = await up('.selection-head', 'liste rendue');
check('retour : le même onglet', /^Course/i.test(page.tab ?? '') && page.rows === 4, JSON.stringify(page));

// 2. La petite liste de la carte.
await evaluate(`document.querySelector('.selection-head__actions a:last-child').click()`);
await until('.outing-results', 'petite liste');
await settle({ max: 2500 });
/** Où la carte est posée : sa vue se lit sur ses tuiles et la zone. */
const place = () => evaluate(`(() => { const r = document.querySelector('.leaflet-zone-pane path, .leaflet-overlay-pane path')?.getBoundingClientRect(); return r ? [r.left, r.top, r.width].map(Math.round).join() : null; })()`);
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 250, id: 1 }] });
for (let k = 1; k <= 5; k++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 120 + 12 * k, y: 250 - 8 * k, id: 1 }] }); await b.wait(40); }
await b.wait(200);
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await settle({ max: 1500 });
await shoot('carte-petite-liste-390');
const [title, where] = [(await read()).results, await place()];
await press();
await until('.lib-row--pick', 'départ depuis la carte');
await waitFor(`document.querySelectorAll('.lib-row--pick').length === 6`, { timeout: 10_000, every: 50, label: 'six départs' });
page = await read();
check('de la petite liste : le départ, dans la zone ; le retour nomme la carte', page.starts === 6 && /Carte des activités/i.test(page.back ?? ''), JSON.stringify(page));
await evaluate('window.trackerBack()');
await until('.outing-results', 'petite liste rendue');
await settle({ max: 2000 });
check('retour : la même liste, la carte au même endroit', title !== null && (await read()).results === title && where !== null && (await place()) === where, `${title} ${where} | ${(await read()).results} ${await place()}`);

// 3. Les sorties semblables.
const similar = `${LIST}?${new URLSearchParams({ semblables: FILES.depart })}`;
await go(similar, 5000);
await waitFor(`document.querySelectorAll('.lib-row').length === 5`, { timeout: 20_000, every: 50, label: 'semblables' });
await shoot('carte-semblables-390');
await press();
page = await listed(1);
check('semblables : droit aux autres, celle à l’envers et celles à vélo dites', new URLSearchParams(page.search).get('depart') === FILES.depart && page.checks === '-'
  && page.steps.includes(`1 sortie semblable ${LEFT_OUT}`) && page.steps.includes('2 sorties semblables à vélo ne se comparent pas avec une sortie à pied.'), JSON.stringify(page));
check('le retour porte leur nom', /Sorties semblables/i.test(page.back ?? ''), page.back);
await evaluate('window.scrollTo(0, 99999)');
await settle({ max: 500 });
await shoot('carte-semblables-cocher-390');
await clickText('Changer');
await waitFor(`document.querySelectorAll('.lib-row--pick').length === 5`, { timeout: 10_000, every: 50, label: 'départ des semblables' });
check('« Changer » : les cinq semblables', (await read()).starts === 5);
check('puis la liste d’où l’on vient', (await up('.selection-head', 'semblables rendues')).search.includes('semblables='));

// 4. Rien à comparer, adresse abîmée, rechargement.
await go(`${LIST}?${zoneOf(200, 900, 1000, 1400)}`, 5000);
await waitFor(`document.querySelectorAll('.lib-row').length === 1`, { timeout: 20_000, every: 50, label: 'wing seule' });
await settle({ max: 1000 });
check('zone où seule la wing passe : pas de bouton', (await evaluate(`Boolean(${BUTTON})`)) === false);
await go(`/statistiques/comparer?${new URLSearchParams({ retour: '/carte/sorties?zone=abc' })}`, 5000);
await until('.lib-row--pick', 'adresse abîmée');
check('zone abîmée dans l’adresse : toutes les sorties qui se comparent', (await read()).starts === 7);
await go(`/statistiques/comparer?${new URLSearchParams({ retour: `/carte?reprise=1&${ZONE}` })}`, 5000);
await waitFor(`document.querySelectorAll('.lib-row--pick').length === 6`, { timeout: 20_000, every: 50, label: 'rechargement' });
await evaluate('window.trackerBack()');
await until('.outing-results', 'carte après rechargement');
check('après un rechargement, le retour rouvre la carte sur la zone', /7 sorties dans la zone/i.test((await read()).results ?? ''), (await read()).results);
await finish();
