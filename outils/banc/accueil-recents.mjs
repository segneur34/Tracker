// Banc de test : activités récentes de la page Sport (lots 285 et 285b).
// Usage : node accueil-recents.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Le script importe par la page neuf courtes sorties synthétiques (course et vélo, du
// 1er au 9 novembre 2026, plus une sans type, à classer, le 12), et range trois itinéraires dans la mémoire (le 2,
// le 10 sans activité et le 11 en course). Il vérifie :
//  1. sur Sport, la dernière activité (l'itinéraire du 11) en entier sous son titre, au-dessus des familles, et la
//     carte « Activités récentes » en tête des familles, son nombre en sous-titre, juste avant Voile ; la tuile
//     « Carte des activités » (lot 345) est au Profil ;
//  2. un toucher sur la carte ouvre /recentes : bandeau, 10 lignes de la plus récente à la plus ancienne, sessions et
//     itinéraires mêlés, la session à classer absente, vignettes et actions ;
//  3. Route cachée dans Réglages : ses sessions sortent de la page et du nombre de la carte, la suivante remonte ;
//  4. depuis /recentes, une session ouvre son analyse, dont le retour (« ← ») ramène à /recentes ; un itinéraire
//     ouvre la page Itinéraires ;
//  5. deuxième rangée de chiffres des cadres (lot 383) : quatre sorties de 10 min de plus (course, gravel, wingfoil,
//     surf, du 13 au 16) ; à 1400 px à la souris, dans chaque bibliothèque, sur /recentes et sur Sport, les cases
//     attendues, entières et à gauche de la vignette, aucune sur les sorties qui n'ont pas ces chiffres ; à 390 px au
//     doigt, aucune.
import { connect } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node accueil-recents.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go,settle, waitFor, wait, blockNetwork, importGpx, records, shoot, check, finish } =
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
/** Tuile « Carte des activités », en bas du Profil : nom et adresse. */
const readMapTile = async () => {
  await go('/', 4000);
  await waitFor(`Boolean(document.querySelector('.profile > .outings-tile .outings-tile__name'))`, { timeout: 5000, label: 'tuile du Profil' });
  return evaluate(`(() => { const c = document.querySelector('.profile > .outings-tile');
    return c && { name: c.querySelector('.outings-tile__name').textContent, href: c.getAttribute('href') }; })()`);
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
check('au Profil, « Carte des activités » mène à /carte', mapTile?.name === 'Carte des activités' && mapTile.href === '/carte', JSON.stringify(mapTile));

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
const hiddenHome = await openHome();
console.log('\n--- Route cachée ---');
console.log(`carte : ${hiddenHome.cards?.[0]?.name} · ${hiddenHome.cards?.[0]?.sub}`);
check('sous-titre de la carte : « 5 sorties, 3 itinéraires »', hiddenHome.cards?.[0]?.sub === '5 sorties, 3 itinéraires', hiddenHome.cards?.[0]?.sub);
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

// --- 5. Deuxième rangée de chiffres ---
/** Sortie de 10 min vers l'est à `speed` m/s, avec une FC de 150 si `heart`. */
const longGpx = (day, type, speed, heart) => {
  const t0 = Date.UTC(2026, 10, day, 10, 0, 0);
  const extensions = heart ? '<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>150</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>' : '';
  const points = [];
  for (let k = 0; k <= 600; k++) {
    points.push(`<trkpt lat="43.6000000" lon="${(3.8 + (k * speed) / 80500).toFixed(7)}"><time>${new Date(t0 + k * 1000).toISOString()}</time>${extensions}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>L${day}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
/** Jour, type, vitesse, FC ; bibliothèque et cases attendues (la FC à pied seulement). */
const TILED = [
  { day: 13, type: 'running', speed: 3, heart: true, path: '/course', tiles: [/^5 min 3\d meilleur km$/, /^150 bpm FC moyenne$/] },
  { day: 14, type: 'cycling', speed: 6, heart: true, path: '/velo', tiles: [/^21,\d km\/h meilleures 5 min$/] },
  { day: 15, type: 'wingfoil', speed: 8, heart: true, path: '/voile', tiles: [/^8\/12 virements$/, /^11\/14 empannages$/, /^\d+ min en vol$/] },
  { day: 16, type: 'surfing', speed: 2, heart: false, path: '/surf', tiles: [/^\d+ min à l'eau$/] },
];
await go('/course', 5000);
for (const { day, type, speed, heart } of TILED) {
  const before = (await records()).length;
  check(`import du ${day}`, (await importGpx(longGpx(day, type, speed, heart), `l${day}.gpx`)) === 'ok');
  await waitFor(async () => (await records()).length > before, { timeout: 8000, label: `fiche du ${day}` });
}
await settle({ max: 2000, label: 'imports' });
// Une trace droite n'a pas de manœuvre : celles de la wing sont posées dans sa fiche, avec leur sceau. La sortie à vélo
// passe en Gravel, Route étant cachée.
const edited = await evaluate(`(async () => {
  const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions');
  let n = 0;
  for await (const [name, handle] of dir.entries()) {
    if (!name.endsWith('.json')) continue;
    const record = JSON.parse(await (await handle.getFile()).text());
    if (record.sport === 'wingfoil') {
      Object.assign(record.summary, { windDirDeg: 0, maneuverCount: 26, maneuverResults: { tackSuccess: 8, tackFail: 4, jibeSuccess: 11, jibeFail: 3 }, sailingSeal: '[0,26,[8,4,11,3]]' });
    } else if (record.summary.startMs === ${Date.UTC(2026, 10, 14, 10)}) record.activityId = 'a-gravel';
    else continue;
    const w = await handle.createWritable();
    await w.write(JSON.stringify(record));
    await w.close();
    n++;
  }
  return n;
})()`);
check('fiches de la wing et du gravel complétées', edited === 2, String(edited));

/** Lignes d'une liste : jour, cases, et ce qui dépasse du texte de la ligne (à gauche de la vignette). */
const readTiles = async (path) => {
  await go(path, 5000);
  await waitFor(`document.querySelectorAll('.lib-row').length > 0`, { timeout: 5000, label: `lignes de ${path}` });
  await settle({ max: 2000, label: path });
  return evaluate(`[...document.querySelectorAll('.lib-row')].map((row) => {
    const main = row.querySelector('.lib-row__main');
    const limit = main.getBoundingClientRect();
    const tiles = [...row.querySelectorAll('.session-row__tile')];
    return {
      date: row.querySelector('.lib-row__date').textContent,
      tiles: tiles.map((t) => t.textContent.replace(/\\s+/g, ' ').trim()),
      inside: tiles.every((t) => { const r = t.getBoundingClientRect(); return r.width > 0 && r.right <= limit.right + 0.5 && r.bottom <= limit.bottom + 0.5 && t.scrollWidth <= t.clientWidth + 1; }),
    };
  })`);
};
const PAGES_TILED = [...TILED.map(({ path, day }) => ({ path, days: [day] })), { path: '/recentes', days: [13, 14, 15, 16] }, { path: '/accueil', days: [16] }];
console.log('\n--- Deuxième rangée de chiffres, ordinateur ---');
for (const { path, days: expected } of PAGES_TILED) {
  const rows = await readTiles(path);
  for (const { day, tiles } of TILED.filter((t) => expected.includes(t.day))) {
    const row = rows.find((r) => dayOf(r.date) === day);
    console.log(`${path}, le ${day} : ${row?.tiles.join(' | ')}`);
    check(`${path}, le ${day} : ses cases, entières`, Boolean(row) && row.inside && row.tiles.length === tiles.length && tiles.every((t, i) => t.test(row.tiles[i])), JSON.stringify(row));
  }
  const others = rows.filter((r) => !TILED.some((t) => t.day === dayOf(r.date)));
  check(`${path} : aucune case sur les autres lignes`, others.every((r) => r.tiles.length === 0), JSON.stringify(others));
  await shoot(`cases${path.replace('/', '-')}`);
}
console.log('\n--- Deuxième rangée de chiffres, téléphone ---');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
for (const { path } of PAGES_TILED) {
  const rows = await readTiles(path);
  check(`${path} : des lignes, aucune case`, rows.length > 0 && rows.every((r) => r.tiles.length === 0), JSON.stringify(rows));
}

await finish('Tout passe.');
