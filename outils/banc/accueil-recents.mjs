// Banc de test : rangée « Dernières activités » de la page Sport (lot 285).
// Usage : node accueil-recents.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Le script importe par la page neuf courtes sorties synthétiques (course et vélo, du
// 1er au 9 novembre 2026, plus une sans type, à classer, le 12), et range trois itinéraires dans la mémoire (le 2,
// le 10 sans activité et le 11 en course). Il vérifie :
//  1. la rangée sous les cartes d'alerte, au-dessus des familles : 10 lignes au plus, de la plus récente à la plus
//     ancienne, sessions et itinéraires mêlés ; la session à classer absente ; vignettes présentes ;
//  2. Route cachée dans Réglages : ses sessions sortent de la rangée, la suivante remonte ;
//  3. un toucher sur une session ouvre son analyse, sur un itinéraire la page Itinéraires.
import { connect } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node accueil-recents.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, check, finish } =
  await connect({ port, width: 1400, height: 1000, shotDir });
await blockNetwork(['*://data.geopf.fr/*', '*://overpass-api.de/*', '*://*.openstreetmap.org/*', '*://brouter.de/*', '*://server.arcgisonline.com/*']);

/** Sortie synthétique de 2 min vers l'est, le `day` novembre 2026 à 10 h UTC. */
const gpx = (day, type) => {
  const t0 = Date.UTC(2026, 10, day, 10, 0, 0);
  const speed = type === 'cycling' ? 6 : 3;
  const points = [];
  for (let k = 0; k <= 120; k++) {
    points.push(`<trkpt lat="43.6000000" lon="${(3.8 + (k * speed) / 80500).toFixed(7)}"><time>${new Date(t0 + k * 1000).toISOString()}</time></trkpt>`);
  }
  const typeTag = type ? `<type>${type}</type>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>J${day}</name>${typeTag}<trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};

/** Sessions : jour et type (`null` : à classer). */
const SESSIONS = [
  [1, 'running'], [3, 'cycling'], [4, 'running'], [5, 'cycling'], [6, 'running'], [7, 'running'], [8, 'cycling'], [9, 'running'], [12, null],
];
/** Itinéraires : jour, nom et activité. */
const ROUTES = [[2, 'Boucle du 2', 'running'], [10, 'Tracé libre du 10', null], [11, 'Sortie du 11', 'running']];

// --- Mise en place ---
await go('/velo', 5000);
for (const [day, type] of SESSIONS) {
  const before = (await records()).length;
  check(`import du ${day}`, (await importGpx(gpx(day, type), `j${day}.gpx`)) === 'ok');
  await waitFor(async () => (await records()).length > before, { timeout: 5000, label: `fiche du ${day}` });
}
await settle({ max: 2000, label: 'imports' });

const routeRecord = (day, name, activityId) => {
  const at = new Date(Date.UTC(2026, 10, day, 10, 0, 0)).toISOString();
  return {
    format: 'tracker-itineraire', version: 3, name, activityId, createdAt: at, updatedAt: at,
    waypoints: [{ lat: 43.6, lon: 3.8 }, { lat: 43.61, lon: 3.81 }],
    legs: [{ mode: 'straight', points: [[43.6, 3.8], [43.61, 3.81]] }],
  };
};
const written = await evaluate(`(async () => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker', { create: true });
  const dir = await root.getDirectoryHandle('itineraires', { create: true });
  const files = ${JSON.stringify(ROUTES.map(([day, name, activityId]) => [`it-${day}.json`, JSON.stringify(routeRecord(day, name, activityId))]))};
  for (const [name, text] of files) {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(text + '\\n');
    await w.close();
  }
  return files.length;
})()`);
check('trois itinéraires rangés', written === 3, String(written));

/** Lignes de la rangée : texte du bouton principal, sur une ligne ; et ce qui précède et suit la rangée. */
const readRow = () => evaluate(`(() => {
  const section = document.querySelector('.recent-activities');
  if (!section) return null;
  const rows = [...section.querySelectorAll('.lib-row')];
  return {
    title: section.querySelector('h2')?.textContent,
    rows: rows.map((r) => r.querySelector('.lib-row__main').innerText.replace(/\\s+/g, ' ').trim()),
    previews: rows.filter((r) => r.querySelector('.lib-row__preview')).length,
    actions: rows.map((r) => [...r.querySelectorAll('.lib-row__actions button')].map((b) => b.textContent.trim()).join('/')),
    beforeFamilies: Boolean(section.compareDocumentPosition(document.querySelector('.home-families')) & Node.DOCUMENT_POSITION_FOLLOWING),
  };
})()`);
/** Jour de la date d'une ligne (« jeu. 5 nov. 2026 »). */
const dayOf = (text) => Number(/(\d{1,2}) nov/.exec(text)?.[1] ?? NaN);
const openHome = async () => {
  await go('/accueil', 4000);
  await waitFor(`document.querySelectorAll('.recent-activities .lib-row').length > 0`, { timeout: 5000, label: 'rangée' });
  await settle({ max: 2000, label: 'rangée' });
  return readRow();
};

// --- 1. La rangée ---
const shown = await openHome();
console.log('\n--- rangée ---');
console.log(`titre : ${shown?.title}`);
for (const [i, row] of (shown?.rows ?? []).entries()) console.log(`${i + 1}. ${row} | ${shown.actions[i]}`);
const days = (shown?.rows ?? []).map(dayOf);
check('titre « Dernières activités »', shown?.title === 'Dernières activités', shown?.title);
check('10 lignes', shown?.rows.length === 10, String(shown?.rows.length));
check('de la plus récente à la plus ancienne : 11, 10, 9, 8, 7, 6, 5, 4, 3, 2', days.join(',') === '11,10,9,8,7,6,5,4,3,2', days.join(','));
check('la session à classer (le 12) absente', !days.includes(12));
check('itinéraires : « Partir », sessions : « Renommer » et « Supprimer »',
  shown?.actions[0] === 'Partir' && shown?.actions[2] === 'Renommer/Supprimer', shown?.actions.join(' ; '));
check('une vignette par ligne', shown?.previews === shown?.rows.length, String(shown?.previews));
check('au-dessus des cartes de familles', shown?.beforeFamilies === true);
await shoot('accueil-recents');

// --- 2. Route cachée ---
await go('/parametres', 3000);
await waitFor(`document.querySelectorAll('.settings-activities__family-toggle').length > 0 || document.querySelector('[role=button]')`, { timeout: 5000, label: 'réglages' });
await evaluate(`(() => {
  if (document.querySelector('.settings-activities')) return true;
  [...document.querySelectorAll('[role=button]')].find((el) => el.textContent.trim() === 'Activités')?.click();
  return true;
})()`);
await wait(300);
await evaluate(`document.querySelectorAll('.settings-activities__family-toggle[aria-expanded="false"]').forEach((b) => b.click()); 'ok'`);
await wait(300);
const hid = await evaluate(`(() => {
  const b = [...document.querySelectorAll('.settings-eye')].find((el) => (el.getAttribute('aria-label') ?? '').startsWith('Cacher Route'));
  if (!b) return false;
  b.click();
  return true;
})()`);
check('œil « Cacher Route »', hid === true);
await wait(300);
const hidden = await openHome();
console.log('\n--- Route cachée ---');
for (const row of hidden?.rows ?? []) console.log(row);
const hiddenDays = (hidden?.rows ?? []).map(dayOf);
check('sans les sorties à vélo (3, 5, 8), le 1 remonte : 11, 10, 9, 7, 6, 4, 2, 1', hiddenDays.join(',') === '11,10,9,7,6,4,2,1', hiddenDays.join(','));

// --- 3. Ouvrir ---
await evaluate(`[...document.querySelectorAll('.recent-activities .lib-row__main')][2].click()`);
await wait(500);
const sessionPath = await evaluate('location.pathname + location.search');
check('une session ouvre son analyse (/course/analyse?session=…)', /^\/course\/analyse\?session=/.test(sessionPath), sessionPath.replace(/session=.*/, 'session=…'));
await openHome();
await evaluate(`[...document.querySelectorAll('.recent-activities .lib-row__main')][0].click()`);
// La page Itinéraires ouvre l'itinéraire de `?itineraire=`, puis retire le paramètre de l'adresse.
await waitFor(`location.pathname === '/itineraires' && location.search === ''`, { timeout: 5000, label: 'itinéraire ouvert' });
const routePath = await evaluate('location.pathname + location.search');
check('un itinéraire ouvre la page Itinéraires, qui le prend', routePath === '/itineraires', routePath);

await finish('Tout passe.');
