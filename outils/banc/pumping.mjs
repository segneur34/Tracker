// Banc de test : pumping foil en surf (§10, point 104 ; séries validées par leur cadence, lot 50).
// Usage : node pumping.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, serveur de développement (le script importe `/src/...` dans la page).
// Le script fabrique lui-même, dans la page, une session de surf foil de quatre vols et ses capteurs
// (`.imu` synthétique, `core/imuSynthetic.fixture.ts` : chocs de l'eau hors des vols ; pumping à 1,5 Hz sur une partie
// des vols seulement : deux séries dans le vol 1, une dans le vol 2, aucune dans le vol 3, une dans le vol 4), et vérifie :
//  1. Réglages, carte « Surf foil » : la case « Pumping foil » (partie Onglet analyse), cochée d'office (lot 234), puis le résumé de la carte ;
//     carte « Surf » (sans foil) : pas de case ;
//  2. l'import de la session avec ses capteurs, puis l'analyse : Foil et Pumping cochés pour la session (onglet
//     réglages), onglet « pumping » : titre « Pumping (4 séries) », tuiles (cadence vers 90 /min, séries, temps pompé,
//     coups, par coup, part du vol pompée), le classement et ses courbes, « Superposer » ; onglet « vols », à
//     part depuis le 31/10 : tuiles, 3 plus longs, « Tous les vols (4) » replié puis déplié ; « Voir » d'une série
//     puis d'un vol : une seule surbrillance sur la carte ;
//  3. Pumping décoché pour la session : les vols seuls, colonnes du GPS « Hors vague », l'onglet « pumping » sans
//     séries ; « Enregistrer la session » range le foil, pas le pumping, égal à celui de son activité (lot 234) ;
//  4. Enregistrer, dans le navigateur : pas de case « Mesurer le pumping » (téléphone seulement) ;
//  5. la page à 390 × 844, sans débordement ;
//  6. « général » (lot 234, repris de Gtracker) : après « Plus long vol », la cadence de pumping (vers 90 /min) puis la
//     part du vol pompée ; l'onglet « pumping » relâché pour l'activité de la session, les deux tuiles partent.
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node pumping.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, go, settle, waitFor, wait, blockNetwork, shoot, close, logs } = await connect({ port, width: 1400, height: 1000, shotDir });
// Ici une exception de la page rend un texte « ERREUR : … » au lieu de `undefined`.
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return `ERREUR : ${r.result.exceptionDetails.exception?.description?.split('\n')[0] ?? r.result.exceptionDetails.text}`;
  return r.result?.result?.value;
};

const clickText = (text, selector = 'button') => evaluate(`(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.trim() === ${JSON.stringify(text)})
    ?? [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.includes(${JSON.stringify(text)}));
  if (!b) return 'absent'; if (b.disabled) return 'désactivé'; b.click(); return 'ok';
})()`);
const openTab = (label) => evaluate(`(() => {
  const t = [...document.querySelectorAll('.an-carte-col .ui-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
  if (!t) return 'absent'; if (t.getAttribute('aria-pressed') === 'true') return 'déjà ouvert'; t.click(); return 'ok';
})()`);
const panel = (title) => evaluate(`(() => {
  const t = [...document.querySelectorAll('.an-carte-panels [role=button]')].find((h) => h.textContent.trim().startsWith(${JSON.stringify(title)}));
  return t ? t.closest('.an-carte-panels > *').innerText.replace(/\\n+/g, ' / ').slice(0, 4000) : '(absent)';
})()`);
/** Panneau titré `title` (« Pumping », « Pumping (N séries) », « Vols (N) »). */
const panelOf = (title) => `[...document.querySelectorAll('.an-carte-panels [role=button]')].find((h) => h.textContent.trim() === '${title}' || h.textContent.trim().startsWith('${title} ('))?.closest('.an-carte-panels > *')`;
/** Panneaux ouverts des onglets « pumping » puis « vols » (deux onglets depuis le 31/10). */
const pumpPanels = `[${panelOf('Pumping')}, ${panelOf('Vols')}].filter(Boolean)`;
/** Tableaux des deux panneaux : séries d'abord, puis vols. */
const pumpTables = `${pumpPanels}.flatMap((p) => [...p.querySelectorAll('table')])`;
/**
 * Capteurs lus : depuis le lot 63, le surf ne lit le `.imu` qu'à l'ouverture de l'onglet (« vols » ou « pumping »).
 * Attend que « Lecture des capteurs » disparaisse et que la tuile « Cadence » paraisse (plafond 10 s).
 */
const sensorsRead = () => waitFor(`(() => {
  const text = ${panelOf('Pumping')}?.innerText ?? '';
  return !text.includes('Lecture des capteurs') && text.includes('Cadence');
})()`, { timeout: 10000, label: 'capteurs lus' });
/** En-têtes des tableaux des deux panneaux, dans l'ordre. */
const flightHeads = () => evaluate(`(() => {
  const tables = ${pumpTables};
  return tables.length ? tables.map((tb) => [...tb.querySelectorAll('th')].map((h) => h.textContent).join(', ')).join(' || ') : '(absent)';
})()`);
/** Lignes du tableau du panneau dont le premier en-tête est `first` (`Cadence` : séries ; `Vol` : vols), le `rank`-ième de ce genre. */
const tableRows = (first, rank = 0) => evaluate(`(() => {
  const tables = ${pumpTables}.filter((tb) => tb.querySelector('th')?.textContent === ${JSON.stringify(first)});
  const tb = tables[${rank}];
  return tb ? [...tb.querySelectorAll('tbody tr')].map((r) => [...r.cells].slice(0, -1).map((c) => c.textContent).join(' ')).join(' | ') : '(absent)';
})()`);
/** « Voir » de la ligne `row` du premier tableau dont le premier en-tête est `first`. */
const showRow = (first, row) => evaluate(`(() => {
  const tb = ${pumpTables}.find((t) => t.querySelector('th')?.textContent === ${JSON.stringify(first)});
  const b = tb?.querySelectorAll('tbody tr')[${row}]?.querySelector('td:last-child button');
  if (!b) return 'absent'; b.click(); return 'ok';
})()`);
/** Barres du classement des pumpings : numéro, chiffre lu à voix haute, choisie ou non. */
const bars = () => evaluate(`[...(${panelOf('Pumping')}?.querySelectorAll('.an-ivl-graph__cols button') ?? [])].map((b) => b.getAttribute('aria-label') + (b.getAttribute('aria-pressed') === 'true' ? ' *' : '')).join(' | ')`);
const pressBar = (rank) => evaluate(`(() => { const b = ${panelOf('Pumping')}?.querySelectorAll('.an-ivl-graph__cols button')[${rank}]; if (!b) return 'absente'; b.click(); return 'ok'; })()`);
/** Traits d'une couleur sur la carte. */
const mapPaths = (color) => evaluate(`document.querySelectorAll('.leaflet-overlay-pane path[stroke="${color}"]').length`);
/** Couleurs des courbes du panneau, graphe par graphe. */
const curveColors = () => evaluate(`[...(${panelOf('Pumping')}?.querySelectorAll('.an-pump-curves > div') ?? [])].map((g) => [...g.querySelectorAll('.recharts-line-curve')].map((p) => p.getAttribute('stroke')).join(' ')).join(' | ')`);
/** Traits et points violets (passage montré seul) sur la carte. */
const violetPaths = () => evaluate(`document.querySelectorAll('.leaflet-overlay-pane path[stroke="#7b1fa2"]').length`);
const sessionBox = (label) => evaluate(`(() => {
  const box = [...document.querySelectorAll('.an-carte-panels label')].find((l) => l.querySelector('strong')?.textContent === ${JSON.stringify(label)})?.querySelector('input[type=checkbox]');
  if (!box) return 'absente'; box.click(); return box.checked ? 'cochée' : 'décochée';
})()`);
const sessionsDir = `(await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions'))`;
const recordAt = (startMs) => evaluate(`(async () => {
  for await (const [name, h] of ${sessionsDir}.entries()) {
    if (!name.endsWith('.json')) continue;
    const r = JSON.parse(await (await h.getFile()).text());
    if (r.summary?.startMs === ${startMs}) return r;
  }
  return null;
})()`);
/** Ouvre la section « Activités » de Réglages si elle est fermée (son état est mémorisé). */
const openActivities = async () => {
  if (!(await evaluate(`document.querySelector('.settings-activities') !== null`))) await clickText('Activités', '[role=button]');
  await wait(400);
  // Familles repliées depuis le lot 2 des demandes du 15/10 : toutes ouvertes.
  await evaluate(`document.querySelectorAll('.settings-activities__family-toggle[aria-expanded="false"]').forEach((b) => b.click()); 'ok'`);
  await wait(300);
};
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}${detail ? ` : ${detail}` : ''}`);
};

await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
await blockNetwork();

// --- 1. Réglages ---
await go('/parametres', 4000);
await openActivities();
// Carte d'une activité, repliée (son nom) ou ouverte (le choix de sa couleur) : l'état ouvert est mémorisé.
const card = (name) => `[...document.querySelectorAll('.settings-activity')].find((c) => c.querySelector('.settings-activity__name')?.textContent === ${JSON.stringify(name)}
  || c.querySelector('[aria-label="Couleur de ${name}"]'))`;
const setCardOpen = (name, open) => evaluate(`(() => {
  const c = ${card(name)}; if (!c) return 'absente';
  if ((c.querySelector('.settings-activity__body') !== null) !== ${open}) c.querySelector('.settings-activity__toggle').click();
  return 'ok';
})()`);
for (const name of ['Surf foil', 'Surf']) {
  await setCardOpen(name, true);
  await wait(300);
}
await clickText('Onglet analyse', '.settings-activity button');
await wait(300);
const rows = (name) => evaluate(`[...(${card(name)}?.querySelectorAll('.settings-row__label') ?? [])].map((l) => l.textContent).join(', ')`);
const foilRows = await rows('Surf foil');
check('case Pumping sur Surf foil', /Pumping/.test(foilRows ?? ''), foilRows);
const surfRows = await rows('Surf');
check('pas de case Pumping sur Surf (sans foil)', !/Pumping/.test(surfRows ?? ''), surfRows);
// L'aide du seuil est sous son « ? » (lot 3 des demandes du 19/10) : ouverte, lue, refermée.
console.log('aide du seuil de vol :', await evaluate(`(() => {
  const row = [...(${card('Surf foil')}?.querySelectorAll('.settings-row') ?? [])].find((r) => r.textContent.includes('Seuil de vol'));
  const help = row?.querySelector('.ui-help'); if (!help) return '(absente)';
  help.click();
  return new Promise((ok) => setTimeout(() => { const text = row.querySelector('.settings-help')?.textContent ?? '(absente)'; help.click(); ok(text); }, 100));
})()`));
// Le pumping est coché d'office sur le calcul du surf (lot 234) : aucun clic, la case est déjà cochée.
const foilPumpingBox = await evaluate(`(() => {
  const row = [...(${card('Surf foil')}?.querySelectorAll('.settings-row') ?? [])].find((r) => r.querySelector('.settings-row__label')?.textContent === 'Pumping');
  const box = row?.querySelector('input[type=checkbox]'); if (!box) return 'absente'; return box.checked ? 'cochée' : 'décochée';
})()`);
check('Pumping coché d’office sur Surf foil', foilPumpingBox === 'cochée', foilPumpingBox);
await wait(300);
await go('/parametres', 3000);
await openActivities();
await setCardOpen('Surf foil', false);
await wait(300);
const summary = await evaluate(`${card('Surf foil')}?.innerText.replace(/\\n+/g, ' ')`);
check('résumé de la carte repliée', /foil · pumping/.test(summary ?? ''), summary);
await shoot('pumping-reglages');

// --- 2. Session de surf foil et ses capteurs ---
// 450 s : quatre vols à 4,5 m/s (16 km/h, sous le seuil de vague en foil), de 60, 30, 20 et 10 s ; rame à 1 m/s
// entre eux, départ à 2 m/s les 4 s qui précèdent chaque vol. Capteurs : chocs de l'eau hors des vols, pumping
// vertical de 0,3 g à 1,5 Hz sur une partie des vols : 15 s puis 20 s dans le vol 1, 12 s dans le vol 2, rien dans
// le vol 3, 7 s dans le vol 4 ; le reste du vol, calme.
await go('/surf', 4000);
const imported = await evaluate(`(async () => {
  const { encodeImu } = await import('/src/core/imuFile.ts');
  const { synthImu, SYNTH_WALL_MS } = await import('/src/core/imuSynthetic.fixture.ts');
  const start = SYNTH_WALL_MS;
  const flights = [[64, 124], [200, 230], [300, 320], [400, 410]];
  const inFlight = (t) => flights.some(([a, b]) => t >= a && t < b);
  const speed = (t) => (inFlight(t) ? 4.5 : flights.some(([a]) => t >= a - 4 && t < a) ? 2 : 1);
  const pts = [];
  let lat = 43.4;
  for (let i = 0; i <= 450; i++) {
    lat += speed(i) / 111195;
    pts.push('<trkpt lat="' + lat.toFixed(7) + '" lon="3.6"><time>' + new Date(start + i * 1000).toISOString() + '</time><extensions><speed>' + speed(i) + '</speed><course>0</course></extensions></trkpt>');
  }
  const gpx = '<?xml version="1.0"?><gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Pumping</name><type>surf</type><trkseg>' + pts.join('') + '</trkseg></trk></gpx>';
  const G = 9.80665;
  const water = (t) => 0.4 * G * Math.sin(2 * Math.PI * 5.3 * t) + 0.3 * G * Math.sin(2 * Math.PI * 7.1 * t + 1) + 0.2 * G * Math.sin(2 * Math.PI * 3.3 * t + 2);
  const pumped = [[70, 85], [100, 120], [206, 218], [402, 409]];
  const pump = (t) => (pumped.some(([a, b]) => t >= a && t < b) ? Math.sin(2 * Math.PI * 1.5 * t) : 0);
  const rec = synthImu({ durationS: 450, az: (t) => (inFlight(t) ? 0.3 * G * pump(t) : water(t)), ay: (t) => 0.1 * G * pump(t), tilt: (t) => Math.PI / 6 + 0.1 * pump(t) });
  const imu = await encodeImu(rec.header, rec.series);
  const input = [...document.querySelectorAll('input[type=file]')].find((i) => !i.accept);
  if (!input) return 'champ absent';
  const dt = new DataTransfer();
  dt.items.add(new File([gpx], 'pumping.gpx', { type: 'application/gpx+xml' }));
  dt.items.add(new File([imu], 'pumping.imu'));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return { start, size: imu.length };
})()`);
console.log('import :', JSON.stringify(imported));
const startMs = imported?.start;
// Le dossier n'existe qu'à la première écriture, après le calcul dans le worker (lot 161) : l'erreur de lecture rendue avant n'est pas une fiche.
const record = await waitFor(async () => { const r = await recordAt(startMs); return r && typeof r === 'object' ? r : null; }, { timeout: 20000, label: 'fiche' });
await settle({ max: 2000, label: 'import' });
check('session rangée', record !== null, record ? `${record.gpx}, activité ${record.activityId}` : '');
const path = `/surf/analyse?session=${encodeURIComponent(record?.gpx ?? '')}`;
await go(path, 5000);
console.log('réglages :', await openTab('réglages'));
await wait(400);
const foilBox = await sessionBox('Foil');
if (foilBox === 'décochée') await sessionBox('Foil');
await wait(500);
let pumpBox = await evaluate(`[...document.querySelectorAll('.an-carte-panels label')].find((l) => l.querySelector('strong')?.textContent === 'Pumping')?.querySelector('input')?.checked`);
if (pumpBox !== true) pumpBox = await sessionBox('Pumping');
console.log('Foil :', foilBox, '| Pumping :', pumpBox);
await settle({ max: 1500 });
console.log('vols :', await openTab('vols'), '| pumping :', await openTab('pumping'));
await settle({ max: 2000 });
await sensorsRead();
const vols = await panel('Pumping');
console.log('panneau :', vols);
const flightsText = await panel('Vols');
console.log('panneau des vols :', flightsText);
// Titre en capitales à l'écran (titres de panneau, `--title-*`) : comparé sans la casse.
check('titre « Pumping (4 séries) »', /^Pumping \(4 séries\)/i.test(vols ?? ''), /^[^/]+/.exec(vols ?? '')?.[0]);
// Le texte du panneau, coupé à chaque ligne : une tuile est son libellé, puis sa valeur.
const tokens = (vols ?? '').split(' / ');
const tile = (label) => { const i = tokens.indexOf(label); return i < 0 ? undefined : tokens[i + 1]; };
const cadence = Number(/^(\d+) \/min$/.exec(tile('Cadence') ?? '')?.[1]);
check('tuile Cadence vers 90 coups par minute, en tête', Math.abs(cadence - 90) <= 5 && tokens.indexOf('Cadence') >= 0 && tokens.indexOf('Cadence') < tokens.indexOf('Séries'), tile('Cadence'));
check('tuile Séries', tile('Séries') === '4', tile('Séries'));
console.log('tuiles : temps pompé', tile('Temps pompé'), '| coups', tile('Coups'), '| par coup', tile('Par coup'), '| part du vol pompée', tile('Part du vol pompée'));
// 4,5 m/s à 1,5 coup par seconde : 3 m par coup.
check('distance par coup', /^(2,9|3,\d) m$/.test(tile('Par coup') ?? ''), tile('Par coup'));
check('part du vol pompée entre 30 et 60 %', (() => { const v = Number(/^(\d+) %$/.exec(tile('Part du vol pompée') ?? '')?.[1]); return v >= 30 && v <= 60; })(), tile('Part du vol pompée'));
const flightTokens = (flightsText ?? '').split(' / ');
const flightTile = (label) => { const i = flightTokens.indexOf(label); return i < 0 ? undefined : flightTokens[i + 1]; };
check('pas de vols dans l\u2019onglet pumping', !tokens.includes('Temps de vol') && !tokens.some((t) => /^Vols/i.test(t)));
check('onglet vols à part : tuiles Vols, Temps de vol, Plus long vol', /^Vols \(4\)/i.test(flightsText ?? '') && flightTile('Vols') === '4'
  && flightTile('Temps de vol') !== undefined && flightTile('Plus long vol') !== undefined, `${flightTile('Vols')} · ${flightTile('Temps de vol')} · ${flightTile('Plus long vol')}`);
check('pas de séries dans l\u2019onglet vols', !flightTokens.includes('Cadence') && !/Toutes les séries/i.test(flightsText ?? ''));
const heads = await flightHeads();
check('plus de tableau des séries : le classement le remplace', !/Cadence/.test(heads ?? ''), heads);
check('les 3 plus longs vols : décollage, séries, temps pompé', /Vol, Début, Durée, Distance, Décollage \(km\/h\), Séries, Temps pompé, Carte/.test(heads ?? ''));
check('tableaux complets repliés', (heads ?? '').split(' || ').length === 1);
console.log('3 plus longs vols :', await tableRows('Vol'));
console.log('déplier les vols :', await clickText('Tous les vols (4)'));
await wait(400);
const allHeads = await flightHeads();
check('tableaux complets dépliés', (allHeads ?? '').split(' || ').length === 2
  && /Vol, Début, Durée, Distance, Décollage \(km\/h\), Vagues, Séries, Temps pompé, Carte/.test(allHeads ?? ''), allHeads);
const ranking = await bars();
console.log('classement :', ranking);
const metersOf = (text) => [...(text ?? '').matchAll(/, (\d+) m/g)].map((m) => Number(m[1]));
check('quatre barres, par distance décroissante, la première choisie', metersOf(ranking).length === 4 && metersOf(ranking).every((v, k, all) => k === 0 || v <= all[k - 1])
  && /^[^|]*\*/.test(ranking) && ranking.split('*').length === 2, ranking);
console.log('classer par cadence :', await clickText('Cadence', '.an-pump-rank button'));
await wait(300);
check('le classement change avec son bouton', /\/min/.test(await bars()), await bars());
await clickText('Distance', '.an-pump-rank button');
await wait(300);
check('vitesse et cadence du pumping choisi, sans cœur dans cette session', /^#\w{6} \| #\w{6}$/.test(await curveColors()), await curveColors());
await pressBar(1);
await wait(300);
check('une barre touchée se choisit', /^[^*]*\|[^|]*\*/.test(await bars()), await bars());
await pressBar(0);
await wait(300);
const allFlights = await tableRows('Vol', 1);
console.log('tous les vols :', allFlights);
check('le vol 3, sans pompe, sans série', /Vol 3 [^|]* 0 0 s(?: \||$)/.test(allFlights ?? ''), allFlights);
console.log('Voir le premier pumping :', await clickText('Voir sur la carte', '.an-pump-rank button'));
await wait(500);
const seriesPaths = await violetPaths();
check('série sur la carte', seriesPaths > 0, String(seriesPaths));
await shoot('pumping-vols');
console.log('Superposer :', await clickText('Superposer', '.an-pump-rank button'));
await wait(500);
check('superposer efface la surbrillance du pumping seul et prend les trois premiers', (await violetPaths()) === 0 && (await bars()).split('*').length === 4, await bars());
const overlaid = await curveColors();
check('trois courbes par graphe, à trois couleurs', overlaid.split(' | ').every((g) => g.split(' ').length === 3 && new Set(g.split(' ')).size === 3), overlaid);
console.log('Voir les trois :', await clickText('Voir sur la carte', '.an-pump-rank button'));
await wait(500);
check('les trois sur la carte, à leurs couleurs', (await mapPaths('#338ced')) > 0 && (await mapPaths('#f47230')) > 0 && (await mapPaths('#00b894')) > 0);
await pressBar(0);
await wait(500);
check('une barre retouchée s’enlève, carte comprise ; les autres gardent leur couleur', (await mapPaths('#338ced')) === 0 && (await mapPaths('#f47230')) > 0, await bars());
await shoot('pumping-superposer');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await wait(700);
check('fenêtre devenue étroite : la carte passe au pumping seul, à son bouton', (await mapPaths('#f47230')) === 0 && (await violetPaths()) > 0);
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await wait(700);
await clickText('Un seul en détail', '.an-pump-rank button');
await wait(400);
await clickText('Voir sur la carte', '.an-pump-rank button');
await wait(400);
console.log('Voir le plus long vol :', await showRow('Vol', 0));
await wait(500);
const flightPaths = await violetPaths();
check('le vol remplace la série : une seule surbrillance', flightPaths === seriesPaths, `${seriesPaths} puis ${flightPaths}`);

// « Général » (surf foil, lot 234) : après « Plus long vol », la cadence de pumping puis la part du vol pompée.
const generalText = await panel('Général');
console.log('général :', generalText);
const generalTokens = (generalText ?? '').split(' / ');
const generalTile = (label) => { const i = generalTokens.indexOf(label); return i < 0 ? undefined : generalTokens[i + 1]; };
check('général : cadence de pumping vers 90 /min', Math.abs(Number(/^(\d+) \/min$/.exec(generalTile('Cadence de pumping') ?? '')?.[1]) - 90) <= 5, generalTile('Cadence de pumping'));
check('général : part du vol pompée entre 30 et 60 %', (() => { const v = Number(/^(\d+) %$/.exec(generalTile('Part du vol pompée') ?? '')?.[1]); return v >= 30 && v <= 60; })(), generalTile('Part du vol pompée'));
check('général : « Plus long vol », puis les deux tuiles de pumping', generalTokens.indexOf('Plus long vol') >= 0
  && generalTokens.indexOf('Plus long vol') < generalTokens.indexOf('Cadence de pumping')
  && generalTokens.indexOf('Cadence de pumping') < generalTokens.indexOf('Part du vol pompée'), generalTokens.join(' | '));

// --- 3. Pumping décoché pour la session, puis enregistré ---
console.log('Pumping :', await sessionBox('Pumping'));
await settle({ max: 800 });
console.log('panneau sans pumping :', await panel('Vols'));
console.log('onglet pumping sans pumping :', await panel('Pumping'));
const gpsHeads = await flightHeads();
check('les vols seuls, colonnes du GPS « Hors vague »', /Vagues, Hors vague, Vitesse hors vague \(km\/h\)/.test(gpsHeads ?? '')
  && !/Décollage|Cadence|Pompage/.test(gpsHeads ?? ''), gpsHeads);
console.log('Pumping :', await sessionBox('Pumping'));
await settle({ max: 800 });
console.log('Enregistrer la session :', await clickText('Enregistrer la session'));
await waitFor(async () => (await recordAt(startMs))?.analysis?.foil === true, { timeout: 2500, label: 'fiche enregistrée' });
const saved = await recordAt(startMs);
// Le pumping est coché d'office sur le calcul du surf (lot 234) : la session, qui le garde coché comme son activité, ne range que son foil.
check('foil rangé dans la fiche, pumping non rangé (comme son activité)', saved?.analysis?.foil === true && saved?.analysis?.pumping !== false, JSON.stringify({ foil: saved?.analysis?.foil, pumping: saved?.analysis?.pumping }));

// --- 4. Enregistrer ---
await go('/enregistrer', 3000);
await clickText('Surf', '[aria-label=Famille] button');
await wait(300);
// Activité : bouton glissant d'Enregistrer (23/10).
console.log('activité Surf foil :', await clickText('Surf foil', '[aria-label=Activité] button'));
await wait(300);
check('pas de case « Mesurer le pumping » dans le navigateur', !(await evaluate(`document.body.innerText.includes('Mesurer le pumping')`)));

// --- 5. Téléphone ---
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go(path, 5000);
await openTab('vols');
await openTab('pumping');
await settle({ max: 1500 });
await sensorsRead();
console.log('Tous les vols :', await clickText('Tous les vols (4)'));
await wait(400);
check('au téléphone, pas de « Superposer »', !(await evaluate(`${panelOf('Pumping')}?.innerText.includes('Superposer')`)));
await evaluate(`${panelOf('Pumping')}?.scrollIntoView(); 'ok'`);
await wait(300);
await shoot('pumping-telephone');
const width = await evaluate('document.documentElement.scrollWidth');
check('pas de débordement à 390 px', width <= 390, String(width));

// --- 6. Onglet « pumping » relâché pour l'activité de la session : les deux tuiles du général partent (lot 234) ---
// Choix d'onglets rangé comme Réglages le range (`tabs`, par activité).
await send('Emulation.clearDeviceMetricsOverride');
await go('/parametres', 3000);
const sessionActivity = record?.activityId ?? 'surf';
console.log(`onglet « pumping » relâché pour ${sessionActivity} :`, await evaluate(`(() => {
  const stored = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  const id = ${JSON.stringify(sessionActivity)};
  stored.tabs = { ...stored.tabs, [id]: { ...stored.tabs?.[id], pumping: false } };
  localStorage.setItem('tracker.sportSettings', JSON.stringify(stored));
  return JSON.stringify(stored.tabs);
})()`));
await go(path, 5000);
await settle({ max: 2000 });
await wait(1500);
const generalOff = await panel('Général');
console.log('général sans pumping :', generalOff);
check('général : plus de tuiles de pumping, « Plus long vol » resté', !/Cadence de pumping|Part du vol pompée/.test(generalOff ?? '') && /Plus long vol/.test(generalOff ?? ''), generalOff);

console.log(logs.length ? `console :\n${[...new Set(logs)].join('\n')}` : 'console : aucune erreur');
console.log(failures === 0 ? 'Tout passe.' : `${failures} échec(s).`);
await close();
process.exit(0);
