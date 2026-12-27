// Banc de test : activités récentes de la page Sport (lots 285 et 285b).
// Usage : node accueil-recents.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Le script importe par la page neuf courtes sorties synthétiques (course et vélo, du
// 1er au 9 novembre 2026, plus une sans type, à classer, le 12), et range trois itinéraires dans la mémoire (le 2,
// le 10 sans activité et le 11 en course). Il vérifie :
//  1. sur Sport, la dernière activité (l'itinéraire du 11) en entier sous son titre, au-dessus des familles, et la
//     carte « Activités récentes » en tête des familles, son nombre en sous-titre, juste avant Voile ; la tuile
//     « Carte des sorties » (lot 345) est au Profil, avec son nombre ;
//  2. un toucher sur la carte ouvre /recentes : bandeau, 10 lignes de la plus récente à la plus ancienne, sessions et
//     itinéraires mêlés, la session à classer absente, vignettes et actions ;
//  3. Route cachée dans Réglages : ses sessions sortent de la page et du nombre de la carte, la suivante remonte ;
//  4. depuis /recentes, une session ouvre son analyse, dont le retour (« ← ») ramène à /recentes ; un itinéraire
//     ouvre la page Itinéraires.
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

/** Lignes des activités récentes : texte du bouton principal, sur une ligne ; titre ; place par rapport aux familles. */
const readRows = () => evaluate(`(() => {
  const section = document.querySelector('.recent-activities');
  if (!section) return null;
  const rows = [...section.querySelectorAll('.lib-row')];
  const families = document.querySelector('.home-families');
  return {
    title: section.querySelector('h2')?.textContent ?? null,
    rows: rows.map((r) => r.querySelector('.lib-row__main').innerText.replace(/\\s+/g, ' ').trim()),
    previews: rows.filter((r) => r.querySelector('.lib-row__preview')).length,
    actions: rows.map((r) => [...r.querySelectorAll('.lib-row__actions button')].map((b) => b.textContent.trim()).join('/')),
    beforeFamilies: families ? Boolean(section.compareDocumentPosition(families) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
  };
})()`);
/** Cartes de la liste des familles de l'accueil : nom et sous-titre, dans l'ordre. */
const readCards = () => evaluate(`[...document.querySelectorAll('.home-families > .home-family')].map((c) => ({
  name: c.querySelector('.home-family__name')?.textContent ?? '',
  sub: c.querySelector('.home-family__activities')?.textContent ?? '',
  recent: c.classList.contains('home-family--recent'),
  href: c.getAttribute('href'),
}))`);
/** Jour de la date d'une ligne (« jeu. 5 nov. 2026 »). */
const dayOf = (text) => Number(/(\d{1,2}) nov/.exec(text)?.[1] ?? NaN);
const openHome = async () => {
  await go('/accueil', 4000);
  await waitFor(`document.querySelectorAll('.recent-activities .lib-row').length > 0`, { timeout: 5000, label: 'dernière activité' });
  await settle({ max: 2000, label: 'dernière activité' });
  return { latest: await readRows(), cards: await readCards() };
};
/** Tuile « Carte des sorties », en bas du Profil : nom, nombre, adresse. */
const readMapTile = async () => {
  await go('/', 4000);
  await waitFor(`Boolean(document.querySelector('.profile > .outings-tile .outings-tile__count'))`, { timeout: 5000, label: 'tuile du Profil' });
  return evaluate(`(() => { const c = document.querySelector('.profile > .outings-tile');
    return c && { name: c.querySelector('.outings-tile__name').textContent, sub: c.querySelector('.outings-tile__count')?.textContent ?? '', href: c.getAttribute('href') }; })()`);
};
/** Ouvre /recentes par la carte de l'accueil (déjà ouvert) et relève ses lignes et son bandeau. */
const openRecentFromCard = async () => {
  check('toucher sur la carte', (await evaluate(`(() => { const c = document.querySelector('.home-family--recent'); if (!c) return false; c.click(); return true; })()`)) === true);
  await waitFor(`location.pathname === '/recentes' && document.querySelectorAll('.recent-activities .lib-row').length > 0`, { timeout: 5000, label: 'activités récentes' });
  await settle({ max: 2000, label: 'activités récentes' });
  const banner = await evaluate(`(() => {
    const b = document.querySelector('.lib-banner');
    return b ? { title: b.querySelector('h1')?.textContent ?? null, count: b.querySelector('.lib-banner__count')?.textContent ?? null } : null;
  })()`);
  return { path: await evaluate('location.pathname'), banner, list: await readRows() };
};

// --- 1. Sport : la dernière activité et la carte ---
const home = await openHome();
console.log('\n--- Sport ---');
console.log(`titre : ${home.latest?.title}`);
for (const row of home.latest?.rows ?? []) console.log(`dernière : ${row} | ${home.latest.actions[0]}`);
for (const c of home.cards ?? []) console.log(`carte : ${c.name}${c.sub ? ` · ${c.sub}` : ''}`);
check('titre « Dernière activité »', home.latest?.title === 'Dernière activité', home.latest?.title);
check('une seule ligne, la plus récente (l\'itinéraire du 11)', home.latest?.rows.length === 1 && dayOf(home.latest.rows[0]) === 11, home.latest?.rows.join(' ; '));
check('sa vignette et son action « Partir »', home.latest?.previews === 1 && home.latest?.actions[0] === 'Partir', `${home.latest?.previews} ; ${home.latest?.actions.join(' ; ')}`);
check('au-dessus des cartes de familles', home.latest?.beforeFamilies === true);
check('carte « Activités récentes » en tête, juste avant Voile', home.cards?.[0]?.recent === true && home.cards[0].name === 'Activités récentes'
  && home.cards[1]?.name === 'Voile', (home.cards ?? []).map((c) => c.name).join(', '));
const litTabs = () => evaluate(`[...document.querySelectorAll('.shell-toplink.active')].map((a) => a.textContent.trim()).join(', ')`);
check('« Sport » allumé sur Sport', (await litTabs()) === 'Sport', await litTabs());
check('elle mène à /recentes', home.cards?.[0]?.href === '/recentes', home.cards?.[0]?.href);
check('son sous-titre : « 7 sorties, 3 itinéraires »', home.cards?.[0]?.sub === '7 sorties, 3 itinéraires', home.cards?.[0]?.sub);
await shoot('accueil-recents');

// --- 2. La page des activités récentes ---
const page = await openRecentFromCard();
console.log('\n--- /recentes ---');
console.log(`bandeau : ${page.banner?.title} · ${page.banner?.count}`);
for (const [i, row] of (page.list?.rows ?? []).entries()) console.log(`${i + 1}. ${row} | ${page.list.actions[i]}`);
const days = (page.list?.rows ?? []).map(dayOf);
check('adresse /recentes', page.path === '/recentes', page.path);
check('bandeau « Activités récentes », « 7 sorties, 3 itinéraires »', page.banner?.title === 'Activités récentes' && page.banner?.count === '7 sorties, 3 itinéraires',
  JSON.stringify(page.banner));
check('pas de petit titre au-dessus des lignes', page.list?.title === null, page.list?.title);
check('10 lignes', page.list?.rows.length === 10, String(page.list?.rows.length));
check('de la plus récente à la plus ancienne : 11, 10, 9, 8, 7, 6, 5, 4, 3, 2', days.join(',') === '11,10,9,8,7,6,5,4,3,2', days.join(','));
check('la session à classer (le 12) absente', !days.includes(12));
check('itinéraires : « Partir », sessions : « Renommer » et « Supprimer »',
  page.list?.actions[0] === 'Partir' && page.list?.actions[2] === 'Renommer/Supprimer', page.list?.actions.join(' ; '));
check('une vignette par ligne', page.list?.previews === page.list?.rows.length, String(page.list?.previews));
await shoot('recentes');
const mapTile = await readMapTile();
check('au Profil, « Carte des sorties » mène à /carte, « 8 sorties, 1 endroit » (sans la session à classer)', mapTile?.name === 'Carte des sorties' && mapTile.href === '/carte' && mapTile.sub === '8 sorties, 1 endroit', JSON.stringify(mapTile));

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
const hiddenTile = await readMapTile();
const hiddenHome = await openHome();
console.log('\n--- Route cachée ---');
console.log(`carte : ${hiddenHome.cards?.[0]?.name} · ${hiddenHome.cards?.[0]?.sub}`);
check('sous-titre de la carte : « 5 sorties, 3 itinéraires »', hiddenHome.cards?.[0]?.sub === '5 sorties, 3 itinéraires', hiddenHome.cards?.[0]?.sub);
check('« Carte des sorties » : « 5 sorties, 1 endroit »', hiddenTile?.sub === '5 sorties, 1 endroit', hiddenTile?.sub);
const hidden = (await openRecentFromCard()).list;
for (const row of hidden?.rows ?? []) console.log(row);
const hiddenDays = (hidden?.rows ?? []).map(dayOf);
check('sans les sorties à vélo (3, 5, 8), le 1 remonte : 11, 10, 9, 7, 6, 4, 2, 1', hiddenDays.join(',') === '11,10,9,7,6,4,2,1', hiddenDays.join(','));

// --- 4. Ouvrir, et revenir ---
await evaluate(`[...document.querySelectorAll('.recent-activities .lib-row__main')][2].click()`);
await waitFor(`location.pathname === '/course/analyse' && document.querySelector('.ui-back')`, { timeout: 8000, label: 'analyse' });
const sessionPath = await evaluate('location.pathname + location.search');
check('une session ouvre son analyse, marquée « depuis=recentes »', /^\/course\/analyse\?session=[^&]+&depuis=recentes$/.test(sessionPath), sessionPath.replace(/session=[^&]*/, 'session=…'));
const backLink = await evaluate(`(() => { const a = document.querySelector('.ui-back'); return a ? { text: a.textContent.trim(), href: a.getAttribute('href') } : null; })()`);
check('son retour « ← Activités récentes » mène à /recentes', backLink?.href === '/recentes' && backLink.text.endsWith('Activités récentes'), JSON.stringify(backLink));
await evaluate(`document.querySelector('.ui-back').click()`);
await waitFor(`location.pathname === '/recentes' && document.querySelectorAll('.recent-activities .lib-row').length > 0`, { timeout: 5000, label: 'retour' });
check('le retour ramène aux activités récentes', (await evaluate('location.pathname')) === '/recentes');
await evaluate(`[...document.querySelectorAll('.recent-activities .lib-row__main')][0].click()`);
// La page Itinéraires ouvre l'itinéraire de `?itineraire=`, puis retire le paramètre de l'adresse.
await waitFor(`location.pathname === '/itineraires' && location.search === ''`, { timeout: 5000, label: 'itinéraire ouvert' });
const routePath = await evaluate('location.pathname + location.search');
check('un itinéraire ouvre la page Itinéraires, qui le prend', routePath === '/itineraires', routePath);

await finish('Tout passe.');
