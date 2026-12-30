// Banc de test : la page des statistiques (lot 5 des demandes du 10-13/10).
// Usage : node statistiques.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Le script écrit lui-même douze sessions synthétiques (cinq courses, deux sorties
// à vélo, une de wingfoil, une de kite sans activité créée pour lui, une de surf, un fractionné à pied et un à vélo),
// datées en jours avant aujourd'hui,
// les importe par la page Course, et vérifie :
//  1. l'accès : « Statistiques » dans la barre du haut, qui ouvre la page ; plus de lien sur l'accueil ;
//  2. la vue d'ensemble : 12 sessions, une ligne par famille, pas de records, le graphique de la durée seule ;
//  1 bis. la fenêtre « Sélection » (lot 251) : le bouton montre le choix en cours et l'ouvre ; gros boutons de
//     44 px, « Tout » en gris neutre, pas de rangée d'activités sur « Tout » ; la flèche droite du clavier passe
//     à la famille suivante dans le brouillon, sans toucher à l'adresse ; « Annuler » et Échap ne changent rien ;
//     « Valider » une période seule remplace l'entrée d'historique ;
//  3. la descente : Course (5 sessions, graphique et records), 30 jours (2 sessions), le retour arrière
//     qui remonte à la vue d'ensemble ; Fractionné puis « Fractionné vélo » (1 session) ; les boutons
//     d'activité de chaque famille (Vélo : ses trois activités ; Voile : « Kite », de base, avec sa session) ;
//  4. le graphique (lot 2 des demandes du 16/10) : un point cliqué donne sa session, « Ouvrir » mène à son
//     analyse ; les données proposées par famille (course, voile : % de vol du wingfoil seul, surf), chacune
//     tracée ; le choix retenu après rechargement, la vitesse max à sa place là où il n'existe pas ; les fiches
//     en version 5 du résumé (distance en action) ;
//  5. une famille cachée (Surf) : absente des pastilles et des totaux, sa page ouverte par l'adresse le dit ;
//  5b. une session de voile de `make-gpx.mjs` : la réussite de ses manœuvres rangée dans sa fiche dès l'import, la
//     même que dans son analyse, qui n'y écrit rien, et « % de manœuvres réussies » tracé en deux séries, avec sa légende (empannage en rond,
//     virement en triangle, 23/10) ;
//  5c. l'onglet « niveau » (lot 146), après « records », à pied et à vélo seulement (ni voile, ni surf, ni
//     Entraînement, ni Marche) : sans profil, la phrase d'invite ; sans poids, « Poids à renseigner » à vélo ;
//     profil d'un homme de 40 ans, 70 kg, une course de 50 min (10 km en 41 min) et une sortie à vélo de 30 min
//     à 9 m/s importées : 5 km, 10 km et VO2max (celle du Profil, lot 263) situés, la ligne du 10 km ouvre sa session ; les meilleurs 20 min
//     à vélo (puissance du modèle, vélo Route de 12 kg) et leur niveau ; une sortie résumée sans poids, refaite ;
//  6. à 390×844 : rien ne déborde, la fenêtre « Sélection » tient sans défiler (et à 320 px) ; la case « Statistiques » de la barre du bas ouvre la page, allumée.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node statistiques.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go: goRaw, settle, waitFor, wait, importGpx, records: sessionRecords, shoot, logs, close } = await connect({ port, width: 1400, height: 1000, shotDir });
/** Navigation, puis attente du premier rendu de l'application : sous charge, `settle` seul peut rendre la main avant. */
const go = async (path, max) => {
  const ms = await goRaw(path, max);
  await waitFor(`Boolean(document.querySelector('.shell-main'))`, { timeout: 5000, every: 50, label: 'premier rendu' });
  return ms;
};
// Rangée « avancé » des analyses ouverte d'office, onglets posés dans `tracker.sections` rejoués à chaque analyse (`lib/onglets.mjs`, 05/11) ; `general.mjs` éprouve la rangée fermée.
await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
// Sortie propre à ce script (« OK » et « : détail » toujours montrés) : gardée telle quelle pour que le relevé reste comparable.
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}${detail ? ` : ${detail}` : ''}`);
};

// --- Sessions synthétiques : 20 min en ligne droite vers l'est, à 1 Hz, à 10 h du jour voulu ---
const day = (daysAgo) => {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  d.setHours(10, 0, 0, 0);
  return d.getTime();
};
const gpxOf = (type, daysAgo, speedMs) => {
  const t0 = day(daysAgo);
  const points = [];
  for (let k = 0; k <= 1200; k++) {
    points.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * speedMs) / 80500).toFixed(7)}"><ele>50</ele><time>${new Date(t0 + k * 1000).toISOString()}</time></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${type} ${daysAgo}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
const SESSIONS = [
  ['running', 345, 3.0], ['running', 226, 3.2], ['running', 219, 3.5], ['running', 16, 3.4], ['running', 2, 3.6],
  ['cycling', 135, 6], ['cycling', 9, 7],
  ['wingfoil', 92, 9], ['kite', 40, 10],
  ['surf', 55, 4],
  ['run-intervals', 7, 4], ['bike-intervals', 6, 8],
];

/** Clique l'élément dont le texte (ou l'étiquette) commence par `text`. */
const click = (selector, text) => evaluate(`(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => (el.getAttribute('aria-label') ?? el.textContent).trim().startsWith(${JSON.stringify(text)}));
  if (!b || b.disabled) return false;
  b.click();
  return true;
})()`);
/** Fenêtre « Sélection » (lot 251) : l'ouvre si elle est fermée. */
const selOpen = async () => {
  if (await evaluate(`!!document.querySelector('.stats-selection')`)) return true;
  await evaluate(`document.querySelector('.stats-choice__open')?.click()`);
  return waitFor(`!!document.querySelector('.stats-selection')`, { timeout: 3000, every: 50, label: 'fenêtre Sélection' });
};
const selShown = () => evaluate(`!!document.querySelector('.stats-selection')`);
/** Ferme la fenêtre par un de ses boutons du bas (« Annuler » ou « Valider »). */
const selFoot = async (text) => {
  const ok = await click('.stats-selection__foot .ui-btn', text);
  await waitFor(`!document.querySelector('.stats-selection')`, { timeout: 3000, every: 50, label: 'fenêtre fermée' });
  return ok;
};
/** Un choix de la fenêtre, rendu par « Valider » : un seul changement d'adresse. */
const choose = async (row, text) => {
  await selOpen();
  const ok = await click(`.stats-choices[aria-label=${JSON.stringify(row)}] [role=radio]`, text);
  await selFoot('Valider');
  return ok;
};
/** Valeur d'un chiffre du panneau Général (`an-sheet__stat`) par son libellé. */
const stat = (label) => evaluate(`(() => {
  const s = [...document.querySelectorAll('.an-sheet__stat')].find((el) => el.querySelector('.an-sheet__stat-label')?.textContent === ${JSON.stringify(label)});
  return s?.querySelector('.an-sheet__stat-value')?.textContent ?? null;
})()`);
const tabs = () => evaluate(`[...document.querySelectorAll('.stats-col > .ui-tabs .ui-tab')].map((b) => b.textContent).join(', ')`);
/** Choix d'une rangée : pastilles de la donnée du graphique, gros boutons de la fenêtre « Sélection ». */
const rowButtons = (label) => label === 'Donnée'
  ? `.stats-chips[aria-label=${JSON.stringify(label)}] .ui-tab`
  : `.stats-choices[aria-label=${JSON.stringify(label)}] [role=radio]`;
/** Lit une rangée ; celles de la sélection dans la fenêtre, ouverte pour l'occasion puis refermée sans rien changer. */
const readRow = async (label, expr) => {
  if (label === 'Donnée') return evaluate(expr);
  const was = await selShown();
  await selOpen();
  const value = await evaluate(expr);
  if (!was) await selFoot('Annuler');
  return value;
};
const chips = (label) => readRow(label, `[...document.querySelectorAll(${JSON.stringify(rowButtons(label))})].map((b) => b.textContent).join(', ')`);
const search = () => evaluate('location.pathname + location.search');
const points = () => evaluate(`document.querySelectorAll('.recharts-scatter-symbol').length`);
const pressed = (label) => readRow(label, `[...document.querySelectorAll(${JSON.stringify(rowButtons(label))})].find((b) => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true')?.textContent ?? null`);
// Seul l'axe vertical a une étiquette ; Recharts la pose dans une couche à part, hors du groupe de l'axe.
const yLabel = () => evaluate(`document.querySelector('.recharts-label')?.textContent ?? null`);
const overflow = () => evaluate('document.documentElement.scrollWidth > window.innerWidth');
/** Ouvre un onglet de la page s'il est fermé. */
const openTab = (label) => evaluate(`(() => {
  const b = [...document.querySelectorAll('.stats-col > .ui-tabs .ui-tab')].find((el) => el.textContent === ${JSON.stringify(label)});
  if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
  return !!b;
})()`);

// --- Mise en place ---
await go('/course', 5000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 3000, every: 50 });
console.log('import :', await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  if (!input) return 'absent';
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(SESSIONS.map(([type, d, v]) => [`${type}-${d}.gpx`, gpxOf(type, d, v)]))}) {
    dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  }
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`));
await waitFor(async () => (await sessionRecords())?.length === SESSIONS.length, { timeout: 15000, label: 'fiches' });
await settle({ max: 2000, label: 'import' });

// 1. Accès.
await go('/accueil');
check('lien dans la barre du haut', (await evaluate(`document.querySelector('.shell-toplinks')?.textContent`))?.includes('Statistiques'));
check('plus de lien sur l\'accueil (demande du 19/10)', !(await evaluate(`[...document.querySelectorAll('.shell-main a')].some((a) => a.textContent.trim().startsWith('Statistiques'))`)));
check('lien de la barre du haut', await click('.shell-toplinks a', 'Statistiques'));
await settle({ max: 1500 });
check('le lien ouvre la page', (await search()) === '/statistiques', await search());

// 1 bis. La fenêtre « Sélection » (lot 251) : le bouton montre le choix en cours et ouvre la fenêtre, qui travaille
// sur un brouillon (rien ne change avant « Valider ») ; la période seule remplace l'entrée d'historique.
const selection = `document.querySelector('.stats-choice__open')`;
check('« Sélection » : le choix en cours affiché, pas de fenêtre au départ', !(await selShown())
  && (await evaluate(`${selection}?.textContent`))?.includes('Toutes les familles · depuis le début'), await evaluate(`${selection}?.textContent`));
await selOpen();
check('le bouton ouvre la fenêtre', await selShown());
check('rangée des familles', (await chips('Famille')) === 'Tout, À pied, Vélo, Voile, Entraînement, Surf' || (await chips('Famille'))?.startsWith('Tout, '), await chips('Famille'));
check('« Tout » choisi, pas de rangée d\'activités', (await pressed('Famille')) === 'Tout' && (await chips('Activité')) === '', `${await pressed('Famille')} ; ${await chips('Activité')}`);
check('rangée des périodes, « Tout » choisi', (await chips('Période')) === 'Semaine, 30 jours, 6 mois, Année, Tout' && (await pressed('Période')) === 'Tout', await chips('Période'));
check('gros boutons de 44 px, « Tout » en gris neutre', await evaluate(`(() => {
  const on = document.querySelector('.stats-choices[aria-label="Famille"] [aria-checked=true]');
  const all = [...document.querySelectorAll('.stats-choices [role=radio]')];
  return !!on && all.every((b) => b.getBoundingClientRect().height >= 43.5) && getComputedStyle(on).backgroundColor === 'rgb(61, 68, 77)';
})()`));
await evaluate(`document.querySelector('.stats-choices[aria-label="Famille"] [aria-checked=true]').focus()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await settle({ max: 800 });
const keyed = await pressed('Famille');
check('flèche droite : famille suivante, rangée d\'activités, adresse inchangée', keyed !== 'Tout' && (await chips('Activité'))?.startsWith('Toutes, ')
  && (await evaluate(`document.activeElement?.getAttribute('aria-checked')`)) === 'true' && (await search()) === '/statistiques', `${keyed} ; ${await chips('Activité')} ; ${await search()}`);
await selFoot('Annuler');
check('« Annuler » : rien de changé', !(await selShown()) && (await search()) === '/statistiques' && (await evaluate(`${selection}?.textContent`))?.includes('Toutes les familles'),
  `${await search()} ; ${await evaluate(`${selection}?.textContent`)}`);
await selOpen();
await click('.stats-choices[aria-label="Famille"] [role=radio]', 'Vélo');
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await waitFor(`!document.querySelector('.stats-selection')`, { timeout: 3000, every: 50, label: 'Échap' });
check('Échap ferme sans rien changer', !(await selShown()) && (await search()) === '/statistiques', await search());
const depth = await evaluate('history.length');
await choose('Période', '30 jours');
await settle({ max: 800 });
check('« Valider » : la période seule remplace l\'entrée d\'historique', (await search()) === '/statistiques?periode=trente' && (await evaluate('history.length')) === depth,
  `${await search()} ; ${depth} → ${await evaluate('history.length')}`);
await choose('Période', 'Tout');
await settle({ max: 800 });

// 2. Vue d'ensemble.
check('12 sessions', (await stat('Sessions')) === '12', await stat('Sessions'));
// Motif tuilé (`.page-backdrop`) ou image d'une famille qui en a une (`.page-field`, voile et course à pied, lot 261).
const backdrop = () => evaluate(`document.querySelector('.page-backdrop, .page-field')?.getAttribute('class')`);
// Fond (lot 3 du 23/10) : dans « Tout », le motif du sport préféré ; dans une famille, celui de la famille choisie.
check('« Tout » : fond d’une famille, celle du sport préféré', /^(page-backdrop page-backdrop--(velo|surf|fractionne)|page-field page-field--(voile|course))$/.test((await backdrop()) ?? ''), await backdrop());
check('onglets de la vue d\'ensemble', (await tabs()) === 'général, graphique, régularité', await tabs());
check('graphique de la vue d\'ensemble : la durée seule, sans pastilles', (await chips('Donnée')) === '' && (await points()) === 12 && (await yLabel()) === 'min',
  `${await chips('Donnée')} ; ${await points()} ; ${await yLabel()}`);
const familyRows = await evaluate(`[...document.querySelectorAll('.stats-rows .stats-row__name')].map((e) => e.textContent).join(', ')`);
check('une ligne par famille', familyRows === 'À pied, Vélo, Voile, Entraînement, Surf' || familyRows?.split(', ').length === 5, familyRows);
check('pas de distance mêlée', (await stat('Distance')) === null);
check('régularité', (await stat('Semaines actives')) !== null && (await evaluate(`!!document.querySelector('.recharts-bar')`)));
await shoot('stats-ensemble');

// 3. Descente.
await choose('Famille','À pied');
await settle({ max: 800 });
check('famille dans l\'adresse', (await search()) === '/statistiques?famille=course', await search());
check('Course : 5 sessions', (await stat('Sessions')) === '5', await stat('Sessions'));
check('À pied : fond de la famille', (await backdrop()) === 'page-field page-field--course', await backdrop());
// Lot 146 : « niveau » après « records », à pied et à vélo.
check('onglets d\'une famille', (await tabs()) === 'général, graphique, régularité, records, niveau, comparer', await tabs());
check('vitesse max et D+', (await stat('Vitesse max')) !== null && (await stat('Vitesse moyenne en action')) !== null, `${await stat('Vitesse max')} ; ${await stat('Vitesse moyenne en action')}`);
check('graphique : la vitesse max par défaut, 5 points', (await pressed('Donnée')) === 'Vitesse max' && (await points()) === 5, `${await pressed('Donnée')} ; ${await points()}`);
await openTab('records');
await wait(500);
const records = await evaluate(`[...document.querySelectorAll('.stats-records__title')].map((e) => e.textContent).join(', ')`);
check('records de la course', records === 'Vitesse max, Distance, Durée', records);
check('trois par record', (await evaluate(`document.querySelector('.stats-records ol')?.children.length`)) === 3);
await shoot('stats-course');

await choose('Période', '30 jours');
await settle({ max: 800 });
check('30 jours : 2 sessions', (await stat('Sessions')) === '2', await stat('Sessions'));
check('période dans l\'adresse', (await search()) === '/statistiques?famille=course&periode=trente', await search());
check('le sous-titre porte le choix', (await evaluate(`document.querySelector('.ui-page-header')?.textContent`))?.includes('À pied · 30 jours'),
  await evaluate(`document.querySelector('.ui-page-header')?.textContent`));
await evaluate('history.back()');
await settle({ max: 1000 });
check('retour arrière : vue d\'ensemble', (await search()) === '/statistiques' && (await stat('Sessions')) === '12', `${await search()} ; ${await stat('Sessions')}`);

await choose('Famille','Entraînement');
await settle({ max: 800 });
check('Fractionné : fond de la famille', (await backdrop()) === 'page-backdrop page-backdrop--fractionne', await backdrop());
check('activités du fractionné', (await chips('Activité')) === 'Toutes, Fractionné à pied, Fractionné vélo, Tests, Muscu', await chips('Activité'));
await choose('Activité','Fractionné vélo');
await settle({ max: 800 });
check('Fractionné vélo : 1 session', (await stat('Sessions')) === '1' && (await search())?.includes('activite='), `${await stat('Sessions')} ; ${await search()}`);

await choose('Famille','Vélo');
await settle({ max: 800 });
check('activités du vélo, sessions ou non', (await chips('Activité')) === 'Toutes, Route, Gravel, VTT', await chips('Activité'));
await choose('Famille','Voile');
await settle({ max: 800 });
const voile = await chips('Activité');
check('activité de base de la voile', voile?.startsWith('Toutes, Voile') && voile.includes('Kite'), voile);
await choose('Activité','Kite');
await settle({ max: 800 });
check('Kite : 1 session', (await stat('Sessions')) === '1', await stat('Sessions'));

// 4. Un point du graphe.
await go('/statistiques?famille=course');
await openTab('graphique');
await wait(500);
const clicked = await evaluate(`(() => {
  const pts = document.querySelectorAll('.recharts-scatter-symbol');
  const last = pts[pts.length - 1];
  if (!last) return false;
  (last.querySelector('path') ?? last).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return true;
})()`);
await wait(500);
const picked = await evaluate(`document.querySelector('.stats-picked .stats-row')?.textContent ?? null`);
check('point cliqué : sa session', clicked && picked?.includes('Ouvrir'), picked);
if (picked) {
  await click('.stats-picked .stats-row', '');
  await settle({ max: 2500 });
  check('« Ouvrir » mène à l\'analyse', (await search())?.startsWith('/course/analyse?session='), await search());
}

// 4b. Les données du graphique.
const fiches = await sessionRecords();
check('fiches en version 5 ou plus, distance en action', fiches.length === 12 && fiches.every((r) => r.summary.calcVersion >= 5 && typeof r.summary.movingDistanceM === 'number'),
  fiches.map((r) => `${r.summary.calcVersion}/${r.summary.movingDistanceM}`).join(' '));
// Par la pastille de la famille, pour que l'affichage soit retenu (la dernière vue retenue est Kite).
await go('/statistiques');
await choose('Famille','À pied');
await settle({ max: 800 });
await openTab('graphique');
const courseChips = await chips('Donnée');
check('données de la course', courseChips === 'Vitesse max, Moyenne en action, Durée, Distance, Dénivelé positif', courseChips);
// Course en km/h depuis les pré-réglages du 21/10.
for (const [chip, label] of [['Moyenne en action', 'km/h'], ['Durée', 'min'], ['Distance', 'km'], ['Dénivelé positif', 'm']]) {
  await click('.stats-chips[aria-label="Donnée"] .ui-tab', chip);
  await wait(500);
  check(`course, ${chip} : 5 points, axe en ${label}`, (await points()) === 5 && (await yLabel()) === label, `${await points()} ; ${await yLabel()}`);
}
await go('/statistiques', 3000);
check('choix retenu après rechargement', (await search()) === '/statistiques?famille=course' && (await pressed('Donnée')) === 'Dénivelé positif',
  `${await search()} ; ${await pressed('Donnée')}`);
await choose('Famille','Voile');
await settle({ max: 800 });
check('voile : pas de D+, la vitesse max à sa place', (await pressed('Donnée')) === 'Vitesse max', await pressed('Donnée'));
const voileChips = await chips('Donnée');
check('données de la voile', voileChips === 'Vitesse max, Moyenne en action, Durée, Distance, % de vol', voileChips);
await choose('Famille','À pied');
await settle({ max: 800 });
check('retour en course : le choix retrouvé', (await pressed('Donnée')) === 'Dénivelé positif', await pressed('Donnée'));
await choose('Famille','Voile');
await settle({ max: 800 });
await click('.stats-chips[aria-label="Donnée"] .ui-tab', '% de vol');
await wait(500);
check('% de vol : le wingfoil seul (kite sans foil), axe en %', (await points()) === 1 && (await yLabel()) === '%', `${await points()} ; ${await yLabel()}`);
await shoot('stats-graphique');
await choose('Famille','Surf');
await settle({ max: 800 });
const surfChips = await chips('Donnée');
check('données du surf (sans foil)', surfChips === 'Vitesse max, Moyenne en action, Durée, Distance, Vagues, Plus longue vague', surfChips);
await click('.stats-chips[aria-label="Donnée"] .ui-tab', 'Vagues');
await wait(500);
check('surf, Vagues : 1 point', (await points()) === 1, String(await points()));
await click('.stats-chips[aria-label="Donnée"] .ui-tab', 'Vitesse max');
await wait(300);

// 5. Famille cachée : Surf, par les réglages de l'appareil.
await go('/statistiques');
await evaluate(`(() => {
  const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  s.hiddenFamilies = ['surf'];
  localStorage.setItem('tracker.sportSettings', JSON.stringify(s));
  // Sans paramètre, la page reprend le dernier affichage (Fractionné vélo) : on repart de la vue d'ensemble.
  localStorage.removeItem('tracker.statistiques');
})()`);
await go('/statistiques');
check('Surf caché : 11 sessions', (await stat('Sessions')) === '11', await stat('Sessions'));
check('Surf absent de la rangée des familles', !(await chips('Famille'))?.includes('Surf'), await chips('Famille'));
await go('/statistiques?famille=surf');
check('Surf par l\'adresse', (await stat('Sessions')) === '1' && (await evaluate(`document.querySelector('.shell-main').innerText.includes('cachée dans Réglages')`)),
  await stat('Sessions'));
await evaluate(`(() => {
  const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  delete s.hiddenFamilies;
  localStorage.setItem('tracker.sportSettings', JSON.stringify(s));
})()`);

// 5b. Réussite des manœuvres : une session de voile importée, puis ouverte dans son analyse.
const voilePath = join(tmpdir(), 'statistiques-voile.gpx');
execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'make-gpx.mjs'), voilePath]);
const voileRaw = readFileSync(voilePath, 'utf8');
const firstTime = Date.parse(voileRaw.match(/<time>([^<]+)<\/time>/)[1]);
const shift = day(30) - firstTime;
// Planche à voile : une session classée (sans `<type>`, elle serait à classer), sans foil.
const voileGpx = voileRaw.replace('<trk><name>Synthétique</name>', '<trk><name>Synthétique</name><type>windsurf</type>').replace(/<time>([^<]+)<\/time>/g, (_, t) => `<time>${new Date(Date.parse(t) + shift).toISOString()}</time>`);
await go('/voile', 3000);
await importGpx(voileGpx, 'voile.gpx');
await waitFor(async () => (await sessionRecords())?.some((r) => Math.abs(r.summary.startMs - (firstTime + shift)) < 2000), { timeout: 8000, label: 'fiche voile' });
await settle({ max: 1500, label: 'import voile' });
const voileRec = (await sessionRecords()).find((r) => Math.abs(r.summary.startMs - (firstTime + shift)) < 2000);
const results = voileRec?.summary.maneuverResults;
check('réussite rangée dès l\'import, sans ouvrir l\'analyse', results && results.tackSuccess + results.tackFail > 0 && results.jibeSuccess + results.jibeFail > 0, JSON.stringify(results));
await go('/statistiques?famille=voile');
await openTab('graphique');
check('réussite proposée sans ouvrir la session', Boolean((await chips('Donnée'))?.includes('réussies')), await chips('Donnée'));
// L'analyse ouverte montre les mêmes virements et n'écrit ni vent ni manœuvres dans la fiche.
await go(`/voile/analyse?session=${encodeURIComponent(voileRec?.gpx ?? '')}`, 8000);
const tacksShown = `Virements réussis ${results?.tackSuccess} / ${(results?.tackSuccess ?? 0) + (results?.tackFail ?? 0)}`;
const analysisText = await evaluate(`document.querySelector('.shell-main').innerText.replace(/\\s+/g, ' ')`);
// Sans casse : les libellés des tuiles s'affichent en capitales.
check('analyse ouverte : les virements du résumé', analysisText.toLowerCase().includes(tacksShown.toLowerCase()), tacksShown);
const reread = (await sessionRecords()).find((r) => r.gpx === voileRec?.gpx)?.summary;
check('analyse ouverte : vent et manœuvres de la fiche inchangés', JSON.stringify([reread?.windDirDeg, reread?.maneuverCount, reread?.maneuverResults])
  === JSON.stringify([voileRec?.summary.windDirDeg, voileRec?.summary.maneuverCount, results]), JSON.stringify(reread?.maneuverResults));
await go('/statistiques?famille=voile');
await click('.stats-chips[aria-label="Donnée"] .ui-tab', '% de manœuvres réussies');
await wait(600);
const shapes = await evaluate(`[...document.querySelectorAll('.recharts-scatter-symbol path')].map((p) => p.getAttribute('d')?.slice(0, 1)).length`);
const note = await evaluate(`document.querySelector('.stats-picked')?.textContent ?? ''`);
check('réussite : deux points (virements, empannages), wing et kite sans vent connu', (await points()) === 2 && !note.includes('triangles') && note.includes('2 sessions sans vent connu'),
  `${await points()} ; ${shapes} ; ${note}`);
const legend = await evaluate(`[...document.querySelectorAll('.stats-legend__item')].map((i) => (i.querySelector('circle') ? '●' : i.querySelector('path') ? '▲' : '?') + ' ' + i.textContent.trim()).join(' · ')`);
check('légende : ● empannage (jibe) · ▲ virement (tack)', legend === '● empannage (jibe) · ▲ virement (tack)', legend);
// Recharts dessine le rond en arc (« A ») et le triangle en lignes seules : un point de chaque.
const symbols = await evaluate(`[...document.querySelectorAll('.recharts-scatter-symbol path')].map((p) => (p.getAttribute('d') ?? '').includes('A') ? 'rond' : 'triangle').sort().join(',')`);
check('graphe : un rond, un triangle', symbols === 'rond,triangle', symbols);
await click('.stats-chips[aria-label="Donnée"] .ui-tab', 'Durée');
await wait(400);
// Lot 16 (fiche 24) : en « Durée », la ligne pleine des heures par semaine s'ajoute au pointillé, avec sa légende seule.
const legendDuree = await evaluate(`[...document.querySelectorAll('.stats-legend__item')].map((i) => i.textContent.trim()).join(' · ')`);
check('légende en Durée : heures par semaine seule', legendDuree === 'heures par semaine', legendDuree);
const lignesDuree = await evaluate(`document.querySelectorAll('.recharts-line-curve').length`);
check('Durée : deux lignes (tendance pointillée, heures par semaine)', lignesDuree === 2, String(lignesDuree));
await click('.stats-chips[aria-label="Donnée"] .ui-tab', '% de manœuvres réussies');
await wait(400);
await shoot('stats-reussite');

// 5c. Onglet « niveau » (lot 146).
const levelLines = () => evaluate(`[...document.querySelectorAll('.stats-level__text')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')`);
const levelHint = () => evaluate(`[...document.querySelectorAll('.stats-level__hint')].map((e) => e.textContent).join(' | ')`);
const setRunner = (profile) => evaluate(`(() => { localStorage.setItem('tracker.runnerProfile', ${JSON.stringify(JSON.stringify({ me: profile }))}); return 'ok'; })()`);
await go('/statistiques?famille=course');
await openTab('niveau');
await wait(400);
check('niveau sans profil : la phrase d\'invite et son lien', (await levelHint()) === 'Renseignez l\'année de naissance et le sexe dans Réglages › Pratiquant pour vous situer.'
  && (await evaluate(`document.querySelector('.stats-level__hint a')?.getAttribute('href')`)) === '/parametres', await levelHint());
for (const [path, name] of [['/statistiques?famille=voile', 'voile'], ['/statistiques?famille=surf', 'surf'], ['/statistiques?famille=fractionne', 'Entraînement'], ['/statistiques?famille=course&activite=a-marche', 'Marche']]) {
  await go(path);
  check(`pas d'onglet « niveau » en ${name}`, !(await tabs())?.includes('niveau'), await tabs());
}
await go('/statistiques?famille=velo');
check('onglets du vélo, avec « niveau »', (await tabs()) === 'général, graphique, régularité, records, niveau, comparer', await tabs());
// Un homme de 40 ans l'année des sessions importées, sans poids d'abord.
const birthYear = new Date(day(3)).getFullYear() - 40;
await setRunner({ sex: 'm', birthYear });
await go('/statistiques?famille=velo');
check('vélo sans poids : « Poids à renseigner »', (await levelLines()) === 'Meilleurs 20 min : Poids à renseigner dans Réglages › Pratiquant', await levelLines());
await setRunner({ sex: 'm', birthYear, weightKg: 70 });
// Une course de 50 min à l'allure de 41 min au 10 km, une sortie à vélo de 30 min à 9 m/s.
const longGpx = (type, daysAgo, speedMs, seconds) => {
  const t0 = day(daysAgo);
  const pts = [];
  for (let k = 0; k <= seconds; k++) pts.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * speedMs) / 80500).toFixed(7)}"><ele>50</ele><time>${new Date(t0 + k * 1000).toISOString()}</time></trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${type} long</name><type>${type}</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
};
await go('/course', 5000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 3000, every: 50 });
console.log('import niveau :', await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify([['course-longue.gpx', longGpx('running', 3, 10000 / 2460, 3000)], ['velo-long.gpx', longGpx('cycling', 4, 9, 1800)]])}) dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`));
await waitFor(async () => {
  const all = await sessionRecords();
  return all.some((r) => r.summary.bests?.d10kmS) && all.some((r) => r.summary.startMs === day(4) && r.summary.bests?.p20minW);
}, { timeout: 15000, label: 'meilleurs efforts' });
// La sortie à vélo du jour 9, résumée sans poids, est refaite une fois le poids connu (à la réouverture de la mémoire).
await go('/statistiques?famille=velo', 3000);
await waitFor(async () => (await sessionRecords()).find((r) => r.summary.startMs === day(9))?.summary.bests?.p20minW, { timeout: 15000, label: 'sortie refaite' });
const refaite = (await sessionRecords()).find((r) => r.summary.startMs === day(9))?.summary;
check('sortie résumée sans poids, refaite avec : puissance et poids retenus', refaite?.calcVersion >= 17 && refaite?.bests?.p20minW > 0 && refaite?.bests?.powerRiderKg === 70, JSON.stringify(refaite?.bests));
await settle({ max: 1500, label: 'résumés' });

await go('/statistiques?famille=course');
const runLines = await levelLines();
console.log('niveau à pied :', runLines);
const [l5, l10, lvo2] = runLines.split(' | ');
// Temps à 10 s près : à 1 Hz, la fenêtre des meilleurs segments s'arrête sur un point de la trace, un peu au-delà
// de la distance (mesuré : 20 min 32 et 41 min 03 pour 20 min 30 et 41 min 00 visés).
const seconds = (m, s) => Number(m) * 60 + Number(s);
const run5 = l5?.match(/^Meilleur 5 km : (\d+) min (\d\d) \(\d\d\/\d\d\) · (\d+) % de la référence de votre âge : niveau local$/);
check('5 km : 20 min 30 à 10 s près, 66 %, niveau local', run5 && Math.abs(seconds(run5[1], run5[2]) - 1230) <= 10 && Number(run5[3]) === 66, l5);
const run10 = l10?.match(/^Meilleur 10 km : (\d+) min (\d\d) \(\d\d\/\d\d\) · (\d+) % de la référence de votre âge : niveau local$/);
check('10 km : 41 min 00 à 10 s près, 67 %, niveau local', run10 && Math.abs(seconds(run10[1], run10[2]) - 2460) <= 10 && Number(run10[3]) === 67, l10);
// Lot 263 : la VO2max du Profil ; course au plat sans ceinture, donc le 10 km ramené au plat (le même), et la FC max manquante dite.
const vo2 = lvo2?.match(/^VO2max estimée : (\d+) ml\/kg\/min · d'après 10 km en \d+ min \d\d ramené au plat le [^;]+ ; .+ · parmi les (\d+) % les plus hauts des Européens de 40 à 49 ans$/);
// Lot 342 : au coût de la course de l'ACSM, VO2max 57,2 (50,3 et rang 84 avec Daniels), au-delà du 95e centile de la
// table européenne (54,9, lot 258f).
check('VO2max : 57, d\'après le 10 km ramené au plat, parmi les 5 % les plus hauts des Européens de 40 à 49 ans', vo2 && Number(vo2[1]) === 57 && Number(vo2[2]) === 5, lvo2);
await shoot('stats-niveau');
await evaluate(`document.querySelectorAll('.stats-level__text')[1]?.closest('button')?.click()`);
await settle({ max: 2500 });
check('la ligne du 10 km ouvre sa session', (await search())?.startsWith('/course/analyse?session='), await search());

await go('/statistiques?famille=velo');
const bikeLine = await levelLines();
console.log('niveau à vélo :', bikeLine);
// Route, 12 kg, et 70 kg à 9 m/s sur le plat : pesanteur et roulement, plus l'air, sur une transmission à 97 %.
const expectedW = ((82 * 9.81 * 0.004 + 0.5 * 1.225 * 0.32 * 81) * 9) / 0.97;
const bike = bikeLine.match(/^Meilleurs 20 min : (\d+) W estimés \(\d\d\/\d\d\) · (\d+,\d) W\/kg au seuil \(× 0,95\) : (.+)$/);
check(`vélo : ${Math.round(expectedW)} W estimés, 2,4 W/kg au seuil, loisir`, bike && Math.abs(Number(bike[1]) - expectedW) <= 2 && bike[2] === '2,4' && bike[3] === 'loisir', bikeLine);

// 6. Téléphone.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go('/statistiques?famille=course');
for (const t of ['graphique', 'régularité', 'records']) await openTab(t);
await settle({ max: 800 });
check('390 px : rien ne déborde (famille)', !(await overflow()));
await shoot('stats-telephone');
await go('/statistiques');
check('390 px : rien ne déborde (ensemble)', !(await overflow()));
/** Fenêtre « Sélection » : tient dans l'écran, sans défiler ni déborder, le choix allumé en vue. */
const selFit = () => evaluate(`(() => {
  const d = document.querySelector('.stats-selection');
  const r = d?.getBoundingClientRect();
  const on = [...document.querySelectorAll('.stats-choices [aria-checked=true]')].map((b) => b.getBoundingClientRect());
  return { defile: d ? d.scrollHeight > d.clientHeight + 1 : null, deborde: d ? d.scrollWidth > d.clientWidth + 1 : null,
    dedans: !!r && r.left >= 0 && r.right <= window.innerWidth && on.every((b) => b.left >= r.left && b.right <= r.right) };
})()`);
await go('/statistiques?famille=voile&periode=annee');
await selOpen();
const fit390 = await selFit();
check('390 × 844 : la fenêtre tient sans défiler', fit390?.defile === false && fit390?.deborde === false && fit390?.dedans, JSON.stringify(fit390));
await shoot('stats-selection');
await selFoot('Annuler');
// 320 px : les gros boutons passent à la ligne, rien ne déborde.
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
await go('/statistiques?famille=surf');
await selOpen();
const fit = await selFit();
check('320 px : rien ne déborde, le choix en vue', !(await overflow()) && fit?.deborde === false && fit?.dedans, JSON.stringify(fit));
await shoot('stats-320');
await selFoot('Annuler');

await go('/accueil');
const tab = (label) => `[...document.querySelectorAll('.shell-tabbar .shell-tab')].find((t) => t.textContent.trim() === ${JSON.stringify(label)})`;
// Case et page attendues, pas lues une fois : sous la charge du poste, l'accueil peut tarder au-delà du plafond de `go` (25/11).
check('barre du bas : case Statistiques', await waitFor(`!!${tab('Statistiques')}`, { timeout: 5000, label: 'case Statistiques' }));
await evaluate(`${tab('Statistiques')}?.click()`);
// La page reprend le dernier affichage : l'adresse peut porter des paramètres.
check('la case ouvre la page, allumée', await waitFor(`location.pathname.startsWith('/statistiques') && Boolean(${tab('Statistiques')}?.classList.contains('active'))`,
  { timeout: 5000, label: 'page Statistiques' }));

// Ce script ne relève que les erreurs de console, pas les avertissements.
const errors = logs.filter((l) => !l.startsWith('warning:'));
console.log(errors.length ? `Console :\n${errors.join('\n')}` : 'Console : aucune erreur');
console.log(failures === 0 ? 'Tout est bon.' : `${failures} échec(s).`);
await close();
process.exit(failures === 0 ? 0 : 1);
