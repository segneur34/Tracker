// Banc de test : aucun geste ne perd du travail sans demander, et la carte d'une analyse n'est jamais vide.
// Usage : node rien-perdu.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, environ 1 min. `window.confirm` est remplacé dans la page : chaque question est
// notée, et la réponse choisie par le script. Le script vérifie :
//  1. carte d'une analyse agrandie dans une fenêtre étroite (683 px), puis fenêtre élargie (1366 px) : la vue agrandie se
//     ferme, la carte de la page porte la trace, et le retour d'Android quitte la page au lieu de fermer une vue invisible ;
//  2. Échap ferme la carte agrandie ; menu du fond de carte ouvert dessus : le menu d'abord, la carte ensuite ;
//  3. une borne de couleur tapée sans quitter le champ, puis le retour d'Android (`window.trackerBack`) : la question est
//     posée ; refusée, on reste et la valeur est au brouillon ;
//  4. éditeur d'une séance modifiée : retour d'Android, flèche de l'en-tête et lien de la barre demandent ; refusés,
//     l'éditeur garde tout ; sans changement, rien n'est demandé ; « Enregistrer » ramène à la liste, et le retour du
//     navigateur ne ramène pas à l'éditeur ;
//  5. Échap ferme le choix de la photo du Profil ;
//  6. Planifier : un bloc refermé puis rouvert ne rallume pas ses couleurs (revêtement, pente) ;
//  7. Planifier : l'itinéraire en cours retrouvé après un rechargement et après un départ accepté (points, nom, verrou) ;
//     ouvrir un itinéraire rangé demande avant de le remplacer ; « Tout effacer » et « Enregistrer » l'oublient ; un
//     itinéraire rangé puis modifié revient attaché au sien ; un brouillon illisible est ignoré.
// Verdicts par `check` ; fin par « Tout passe. » ou le nombre d'échecs, code 0 ou 1.
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';
import { enveloppeGpx, traceDroite } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node rien-perdu.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, mouse, clickText, click, shoot, check, finish } = await connect({ port, width: 1366, height: 900, shotDir });

await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__questions = []; window.__accepte = false; window.confirm = (m) => { window.__questions.push(m); return window.__accepte; };`,
});
await blockNetwork();

/** Questions posées depuis le dernier appel. */
const questions = () => evaluate(`window.__questions.splice(0)`);
const answer = (accept) => evaluate(`window.__questions.length = 0; window.__accepte = ${accept}; 'ok'`);
const back = () => evaluate(`window.trackerBack ? window.trackerBack() : 'absent'`);
const where = () => evaluate('location.pathname');
const key = async (name) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: name === 'Escape' ? 27 : 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: name === 'Escape' ? 27 : 13 });
  await wait(300);
};
const resize = async (width, height) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await settle({ max: 1500 });
};
/** Texte tapé au clavier dans un champ, son contenu d'abord sélectionné ; le champ garde le focus. */
const typeKeys = async (element, text) => {
  const found = await evaluate(`(() => { const i = ${element}; if (!i) return 'absent'; i.scrollIntoView({ block: 'center' }); i.focus(); i.select(); return 'ok'; })()`);
  await send('Input.insertText', { text });
  await wait(200);
  return found;
};

// --- 1. Carte agrandie, fenêtre élargie ---
await go('/course', 3000);
console.log('import :', await importGpx(traceDroite({ secondes: 600, vitesse: 3, type: 'running', nom: 'Ligne' }), 'ligne.gpx'));
const record = await waitFor(async () => (await records())[0], { timeout: 6000, label: 'fiche' });
const analysis = `/course/analyse?session=${encodeURIComponent(record?.gpx ?? '')}`;
await resize(683, 900);
await go(analysis, 6000);
await waitFor(`document.querySelector('.an-map-row .leaflet-container canvas, .an-map-row .leaflet-overlay-pane path') !== null`, { timeout: 5000, label: 'trace' });
const expanded = () => evaluate(`document.querySelector('.an-map-overlay') !== null`);
/** Pixels dessinés dans les canevas de la carte de la page (la trace, ses flèches), et ses tracés SVG. */
const drawn = () => evaluate(`(() => {
  const row = document.querySelector('.an-map-row .leaflet-container');
  if (!row) return -1;
  let count = row.querySelectorAll('.leaflet-overlay-pane path, .leaflet-marker-pane > *').length;
  for (const c of row.querySelectorAll('canvas')) {
    if (c.width === 0 || c.height === 0) continue;
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count += 1;
  }
  return count;
})()`);
const openMap = async () => {
  await evaluate(`window.scrollTo(0, 0)`);
  const r = await evaluate(`(() => { const b = document.querySelector('.an-map-frame').getBoundingClientRect(); return [b.left + b.width * 0.3, b.top + b.height * 0.3]; })()`);
  await mouse('mousePressed', r[0], r[1]);
  await mouse('mouseReleased', r[0], r[1]);
  await settle({ max: 1500 });
};
check('683 px : la carte de la page porte la trace', (await drawn()) > 0, await drawn());
await openMap();
check('683 px : un toucher ouvre la carte agrandie', await expanded());
await shoot('carte-agrandie-683');
await resize(1366, 900);
check('fenêtre élargie : la vue agrandie est fermée', !(await expanded()));
check('fenêtre élargie : la carte de la page porte la trace', (await drawn()) > 0, await drawn());
await shoot('carte-elargie-1366');
check('fenêtre élargie : le retour quitte la page', (await back()) === 'page');
await settle({ max: 2000 });

// --- 2. Échap ---
await resize(683, 900);
await go(analysis, 6000);
await openMap();
check('carte agrandie ouverte', await expanded());
console.log('menu du fond de carte :', await click('.an-map-overlay .map-base-switch__button'));
await wait(300);
const menuOpen = () => evaluate(`document.querySelector('.an-map-overlay .map-base-switch__menu') !== null`);
check('menu du fond ouvert sur la carte agrandie', await menuOpen());
await key('Escape');
check('Échap, menu du fond ouvert : le menu se ferme, la carte reste', !(await menuOpen()) && (await expanded()));
await key('Escape');
check('Échap ferme la carte agrandie', !(await expanded()));
await resize(1366, 900);

// --- 3. Champ tapé puis retour d'Android ---
await go(analysis, 6000);
console.log('onglet réglages :', await click(`document.querySelector('.an-tabs [data-tab="reglages"][aria-pressed="false"]')`));
const BOUND = `[...document.querySelectorAll('label')].find((l) => l.textContent.includes('Couleur de la trace'))?.querySelectorAll('input')[1]`;
await waitFor(`Boolean(${BOUND})`, { timeout: 3000, label: 'borne de couleur' });
await answer(false);
console.log('saisie :', await typeKeys(BOUND, '33'), '| valeur :', await evaluate(`${BOUND}?.value`));
check('borne tapée : rien au brouillon tant que le champ garde le focus', (await evaluate(`document.querySelector('.ui-savebar--dirty') === null && document.activeElement === ${BOUND}`)) === true);
const held = await back();
const asked = await questions();
check('borne tapée puis retour : la question est posée, on reste', held === 'held' && asked.length === 1 && (await where()) === '/course/analyse', `${held}, ${JSON.stringify(asked)}, ${await where()}`);
await settle({ max: 1000 });
check('la borne tapée est au brouillon', (await evaluate(`document.querySelector('.ui-savebar--dirty') !== null && ${BOUND}?.value === '33'`)) === true);
await clickText('Annuler', '.ui-savebar button');
await wait(300);
check('sans rien de tapé, le retour ne demande rien', (await back()) === 'page' && (await questions()).length === 0);
await settle({ max: 1500 });

// --- 4. Éditeur d'une séance ---
const LIST = '/fractionne/seances';
const EDITOR = '/fractionne/seances/editer';
const NAME = `document.querySelector('input[aria-label="Nom de la séance"]')`;
const openEditor = async () => {
  await clickText('Créer un compteur');
  await waitFor(`Boolean(${NAME})`, { timeout: 3000, label: 'éditeur' });
  await settle({ max: 800 });
};
await go(LIST, 3000);
await openEditor();
check('séance sans changement : le retour ramène à la liste sans question', (await back()) === 'page' && (await questions()).length === 0);
await settle({ max: 1000 });
check('retour de l\'éditeur : la liste', (await where()) === LIST, await where());
await openEditor();
await typeKeys(NAME, 'Pyramide');
await answer(false);
const editorBack = await back();
const editorAsked = await questions();
check('séance modifiée : le retour demande, refusé il reste', editorBack === 'held' && editorAsked.length === 1 && (await where()) === EDITOR, `${editorBack}, ${JSON.stringify(editorAsked)}, ${await where()}`);
console.log('question :', editorAsked.join(' / '));
for (const [what, selector] of [
  ['flèche de l\'en-tête', `document.querySelector('.train-page a[href="${LIST}"]')`],
  ['lien Sport de la barre', `document.querySelector('a[href="/accueil"]')`],
]) {
  if ((await where()) !== EDITOR) { await go(LIST, 3000); await openEditor(); await typeKeys(NAME, 'Pyramide'); await answer(false); }
  const clicked = await click(selector);
  await settle({ max: 800 });
  const q = await questions();
  check(`séance modifiée : ${what} demande, refusé il reste`, clicked === 'ok' && q.length === 1 && (await where()) === EDITOR, `${clicked}, ${JSON.stringify(q)}, ${await where()}`);
}
if ((await where()) !== EDITOR) { await go(LIST, 3000); await openEditor(); await typeKeys(NAME, 'Pyramide'); }
check('la saisie est gardée après les refus', (await evaluate(`${NAME}?.value`)) === 'Pyramide');
await answer(false);
console.log('enregistrer :', await clickText('Enregistrer', '.train-editor button'));
await settle({ max: 1500 });
check('« Enregistrer » : la liste, sans question, la séance dedans', (await where()) === LIST && (await questions()).length === 0
  && (await evaluate(`[...document.querySelectorAll('.train-item__name')].some((n) => n.textContent === 'Pyramide')`)) === true, await where());
await evaluate(`history.back(); 'ok'`);
await wait(600);
check('retour du navigateur après « Enregistrer » : pas l\'éditeur', (await where()) !== EDITOR, await where());

// --- 5. Choix de la photo ---
await go('/', 3000);
console.log('photo :', await evaluate(`(() => { const b = document.querySelector('.profile-avatar__disc, .profile-avatar__photo')?.closest('button'); if (!b) return 'absent'; b.click(); return 'ok'; })()`));
await wait(300);
const picker = () => evaluate(`document.querySelector('.avatar-picker') !== null`);
check('choix de la photo ouvert', await picker());
await key('Escape');
check('Échap ferme le choix de la photo', !(await picker()));

// --- 6. Planifier : un bloc rouvert ne rallume rien ---
const M_PER_DEG = 111_195;
const hill = Array.from({ length: 151 }, (_, k) => {
  const m = k * 20;
  return `<trkpt lat="${(43.62 + m / M_PER_DEG).toFixed(7)}" lon="3.8600000"><ele>${(100 + 150 * Math.sin((Math.PI * m) / 3000)).toFixed(1)}</ele></trkpt>`;
});
const GPX = enveloppeGpx({ nom: 'Colline', type: 'running' }, hill);
const planTab = async (label) => {
  const done = await evaluate(`(() => { const t = [...document.querySelectorAll('.plan-panel .ui-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!t) return 'absent'; t.click(); return 'ok'; })()`);
  await settle({ max: 700 });
  return done;
};
const mapButtons = () => evaluate(`[...document.querySelectorAll('.plan-panel button')].map((b) => b.textContent.trim()).filter((t) => /de la carte$|sur la carte$/.test(t)).join(' | ')`);
const markers = () => evaluate(`document.querySelectorAll('.plan-map .plan-marker').length`);
const nameField = `document.querySelector('.plan-form input')`;
const draftText = () => evaluate(`localStorage.getItem('tracker.itineraireEnCours') ?? 'null'`);
const draftKept = async () => (await draftText()) !== 'null';
const planReady = () => waitFor(`document.querySelector('.plan-map-tools') !== null`, { timeout: 5000, label: 'Planifier' });
const lock = () => evaluate(`document.querySelector('.plan-map-tools button[aria-label$="l\\'itinéraire"]')?.getAttribute('aria-label') ?? 'absent'`);

await go('/itineraires', 3000);
await evaluate(`localStorage.setItem('tracker.planning', JSON.stringify({ activityId: 'running' }));
  localStorage.setItem('tracker.sections', JSON.stringify({ planning: { profil: true, surface: true, trace: true, ranger: true, liste: true } })); 'ok'`);
await go('/itineraires', 3000);
await planReady();
console.log('chargement du GPX :', await importGpx(GPX, 'colline.gpx', '.plan-actions input[type=file]'));
await waitFor(async () => (await markers()) === 2, { timeout: 6000, label: 'itinéraire chargé' });
await settle({ max: 1500 });
console.log('boutons :', await mapButtons());
for (const [title, tab] of [['pente', 'général'], ['revêtement', 'surface']]) {
  // « général » est avant « surface » dans la page : son bouton est le premier.
  const nth = tab === 'général' ? 0 : 1;
  const toggle = () => evaluate(`(() => { const b = [...document.querySelectorAll('.plan-panel button')].filter((x) => /de la carte$|sur la carte$/.test(x.textContent.trim()))[${nth}]; if (!b) return 'absent'; b.click(); return 'ok'; })()`);
  await toggle();
  await settle({ max: 700 });
  check(`${title} sur la carte : un seul bouton allumé`, ((await mapButtons()).match(/Masquer/g) ?? []).length === 1, await mapButtons());
  await planTab(tab);
  await planTab(tab);
  check(`${title} : bloc refermé puis rouvert, couleurs éteintes`, !(await mapButtons()).includes('Masquer'), await mapButtons());
}
await shoot('planifier-blocs');

// --- 7. Planifier : itinéraire en cours gardé ---
await typeKeys(nameField, 'Tour de la colline');
await wait(1300);
check('itinéraire en cours gardé sur l\'appareil', await draftKept());
await go('/itineraires', 3000);
await planReady();
await settle({ max: 1500 });
const restored = async () => ({ points: await markers(), nom: await evaluate(`${nameField}?.value`), verrou: await lock(), distance: await evaluate(`document.querySelector('.plan-stat strong')?.textContent ?? ''`) });
const seen = await restored();
check('rechargement : l\'itinéraire est retrouvé', seen.points === 2 && seen.nom === 'Tour de la colline' && seen.verrou === "Verrouiller l'itinéraire" && /^3/.test(seen.distance), JSON.stringify(seen));
await shoot('planifier-retrouve');
await answer(true);
console.log('départ accepté :', await back(), await questions());
await settle({ max: 1500 });
await evaluate(`(() => { history.pushState({}, '', '/itineraires'); dispatchEvent(new PopStateEvent('popstate')); return 'ok'; })()`);
await planReady();
await settle({ max: 1500 });
check('départ accepté puis retour : l\'itinéraire est encore là', (await restored()).points === 2, JSON.stringify(await restored()));

console.log('enregistrer :', await clickText('Enregistrer', '.plan-form ~ .plan-actions button'));
await waitFor(async () => !(await draftKept()), { timeout: 4000, label: 'brouillon oublié' });
check('« Enregistrer » : plus rien en attente', !(await draftKept()), String(await draftText()).slice(0, 80));
await go('/itineraires', 3000);
await planReady();
await settle({ max: 1000 });
check('après « Enregistrer », Planifier s\'ouvre vide', (await markers()) === 0);

// Un tracé neuf en attente, puis l'itinéraire rangé demandé par son adresse.
await importGpx(GPX.replaceAll('lon="3.86', 'lon="3.96'), 'autre.gpx', '.plan-actions input[type=file]');
await waitFor(async () => (await markers()) === 2, { timeout: 6000, label: 'second itinéraire' });
await typeKeys(nameField, 'Neuf');
await wait(1300);
const OPEN = '/itineraires?itineraire=Tour%20de%20la%20colline';
await go(OPEN, 3000);
await planReady();
const refused = await waitFor(questions, { timeout: 4000, label: 'question' }).then(async (q) => (q.length > 0 ? q : (await wait(1500), questions())));
await settle({ max: 1000 });
check('itinéraire rangé demandé : une question, et refusée le tracé en cours reste', refused.length === 1 && (await restored()).nom === 'Neuf' && (await draftKept()), `${JSON.stringify(refused)}, ${JSON.stringify(await restored())}`);
await evaluate(`(() => { window.__accepte = true; const b = [...document.querySelectorAll('.plan-panel button, .plan-panel a')].find((x) => x.textContent.includes('Tour de la colline')); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
await settle({ max: 1500 });
check('abandon accepté : l\'itinéraire rangé est ouvert, verrouillé, rien en attente',
  (await restored()).nom === 'Tour de la colline' && (await lock()) === "Modifier l'itinéraire" && !(await draftKept()), JSON.stringify(await restored()));

// L'itinéraire rangé modifié : retrouvé, toujours attaché au sien.
await typeKeys(nameField, 'Tour modifié');
await wait(1300);
await go('/itineraires', 3000);
await planReady();
await waitFor(`[...document.querySelectorAll('.plan-panel button')].some((b) => b.textContent.trim() === 'Enregistrer les modifications')`, { timeout: 5000, label: 'itinéraire rattaché' });
check('itinéraire rangé modifié : retrouvé, à enregistrer sous le sien', (await restored()).nom === 'Tour modifié'
  && (await evaluate(`[...document.querySelectorAll('.plan-panel button')].some((b) => b.textContent.trim() === 'Enregistrer les modifications' && !b.disabled)`)) === true, JSON.stringify(await restored()));
console.log('tout effacer :', await clickText('Tout effacer'));
await wait(400);
check('« Tout effacer » : plus rien en attente', !(await draftKept()));
await evaluate(`localStorage.setItem('tracker.itineraireEnCours', '{"version":1,"route":"ancien"}'); 'ok'`);
await go('/itineraires', 3000);
await planReady();
await settle({ max: 1000 });
check('brouillon illisible : Planifier s\'ouvre vide, sans message', (await markers()) === 0 && (await evaluate(`document.querySelector('.plan-page .ui-alert') === null`)) === true);

await finish();
