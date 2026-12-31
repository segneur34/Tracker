// Banc de test : aucun geste ne perd du travail sans demander, et la carte d'une analyse n'est jamais vide.
// Usage : node rien-perdu.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, environ 2 min. `window.confirm` est remplacé dans la page : chaque question est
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
//  7. Planifier : l'itinéraire en cours retrouvé après un rechargement (points, nom, verrou) ; en quittant (retour
//     d'Android, lien, retour du navigateur), la fenêtre « Itinéraire pas enregistré » : fermée on reste, « Garder pour
//     plus tard » le garde, « Supprimer » l'oublie ; ouvrir un itinéraire rangé demande avant de le remplacer ;
//     « Enregistrer » l'oublie ; un itinéraire rangé puis modifié revient attaché au sien ; un brouillon illisible est
//     ignoré ;
//  8. la corbeille de la carte et « Tout effacer » : carte vide sans question, l'itinéraire rangé quitté sans être
//     modifié, « Précédent » rend le tout ; les boutons de la carte tiennent à 360 px de large, téléphone tourné compris ;
//  9. pendant un enregistrement ralenti exprès : « Nouvel itinéraire », ouvrir un autre, charger un GPX et « Précédent »
//     après la corbeille ne rattachent jamais un tracé à la fiche d'un autre, et un nom tapé entre-temps reste.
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
const lock = () => evaluate(`document.querySelector('.plan-map-tools button:is([aria-label^="Verrouiller"], [aria-label^="Modifier"])')?.getAttribute('aria-label') ?? 'absent'`);
/** Fenêtre « Itinéraire pas enregistré » : son texte et ses boutons ; `null` si elle est fermée. */
const LEAVE = '.ui-dialog[aria-label="Itinéraire pas enregistré"]';
const leaveWindow = () => evaluate(`(() => { const d = document.querySelector(${JSON.stringify(LEAVE)}); return d ? { texte: d.querySelector('p')?.textContent ?? '', boutons: [...d.querySelectorAll('.ui-dialog__actions button')].map((b) => b.textContent.trim()).join('/') } : null; })()`);
const leaveBy = async (label) => {
  const done = await clickText(label, `${LEAVE} button`);
  await settle({ max: 1500 });
  return done;
};
const TRASH = `document.querySelector('.plan-map-tools button[aria-label="Effacer l\\'itinéraire"]')`;
const undoOnMap = async () => {
  await clickText('Précédent', '.plan-map-tools button');
  await settle({ max: 1000 });
};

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

// Les trois sortes de départ, et les trois issues de la fenêtre pour chacune. Planifier est ouvert par un lien de
// l'accueil : le retour du navigateur a une page où aller, et une marque posée sur la page dit si elle a été rechargée.
await answer(false);
const keptDraft = await draftText();
const openFromHome = async () => {
  await go('/accueil', 3000);
  await evaluate(`window.__meme = true; 'ok'`);
  await click(`document.querySelector('main a[href="/itineraires"]')`);
  await planReady();
  await settle({ max: 1500 });
};
const DEPARTURES = [
  { quoi: 'retour d\'Android', part: back, vers: '/accueil' },
  { quoi: 'lien de la barre', part: () => click(`document.querySelector('.shell-topbar a[href="/statistiques"]')`), vers: '/statistiques' },
  { quoi: 'retour du navigateur', part: () => evaluate(`history.back(); 'ok'`), vers: '/accueil' },
];
for (const { quoi, part, vers } of DEPARTURES) {
  const leave = async () => {
    await part();
    return waitFor(leaveWindow, { timeout: 2000, label: 'fenêtre de départ' });
  };
  await evaluate(`localStorage.setItem('tracker.itineraireEnCours', ${JSON.stringify(keptDraft)}); 'ok'`);
  await openFromHome();
  const asks = await leave();
  check(`${quoi} : la fenêtre à deux boutons, on reste derrière`, asks?.boutons === 'Garder pour plus tard/Supprimer' && (await where()) === '/itineraires', JSON.stringify(asks));
  if (quoi === 'retour d\'Android') {
    await shoot('planifier-depart');
    check('retour d\'Android, fenêtre ouverte : il la ferme', (await back()) === 'layer');
  } else if (quoi === 'lien de la barre') await click(`${LEAVE} .ui-dialog__close`);
  else await key('Escape');
  await wait(300);
  check(`${quoi} : fermée, on reste avec l'itinéraire`, (await leaveWindow()) === null && (await where()) === '/itineraires' && (await markers()) === 2 && (await draftKept()), await where());
  await leave();
  await leaveBy('Garder pour plus tard');
  check(`${quoi} : « Garder pour plus tard » part sans recharger, itinéraire gardé`, (await where()) === vers && (await draftKept())
    && (await evaluate('window.__meme')) === true, await where());
  await openFromHome();
  check(`${quoi} : gardé, il est retrouvé`, (await restored()).points === 2 && (await restored()).nom === 'Tour de la colline', JSON.stringify(await restored()));
  await leave();
  await leaveBy('Supprimer');
  check(`${quoi} : « Supprimer » part sans recharger, itinéraire oublié`, (await where()) === vers && !(await draftKept())
    && (await evaluate('window.__meme')) === true, `${await where()}, ${String(await draftText()).slice(0, 60)}`);
  await wait(1000);
  await openFromHome();
  check(`${quoi} : supprimé, Planifier s'ouvre vide`, (await markers()) === 0 && !(await draftKept()));
}
check('aucune question du navigateur en quittant Planifier', (await questions()).length === 0);

// Corbeille de la carte, sur un tracé neuf ; recharger la page ne demande rien.
check('carte vide : la corbeille est grisée', (await evaluate(`${TRASH}?.disabled`)) === true);
await evaluate(`localStorage.setItem('tracker.itineraireEnCours', ${JSON.stringify(keptDraft)}); 'ok'`);
await openFromHome();
check('fermer ou recharger la page ne demande rien', (await evaluate(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`)) === false);
await click(TRASH);
await settle({ max: 1000 });
check('corbeille : carte vide, sans question, plus rien en attente', (await markers()) === 0 && (await questions()).length === 0 && (await leaveWindow()) === null && !(await draftKept()));
await undoOnMap();
await wait(1300);
check('corbeille puis « Précédent » : le tracé est rendu et de nouveau gardé', (await restored()).points === 2 && (await restored()).nom === 'Tour de la colline' && (await draftKept()), JSON.stringify(await restored()));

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
// Parti par « Supprimer », le rangé reste tel qu'enregistré, et la fenêtre le dit.
await back();
const savedAsk = await waitFor(leaveWindow, { timeout: 2000, label: 'fenêtre de départ' });
check('itinéraire rangé modifié : la fenêtre dit que l\'enregistré ne change pas', /enregistré reste tel qu'il était/.test(savedAsk?.texte ?? ''), savedAsk?.texte);
await leaveBy('Supprimer');
check('itinéraire rangé modifié : « Supprimer » oublie les modifications', !(await draftKept()) && (await where()) === '/accueil');
const SAVED = '/itineraires?itineraire=Tour%20de%20la%20colline';
const openSaved = async () => {
  await go(SAVED, 3000);
  await waitFor(async () => (await markers()) === 2, { timeout: 5000, label: 'itinéraire rangé ouvert' });
  await settle({ max: 1000 });
};
await openSaved();
check('l\'itinéraire rangé est tel qu\'il était enregistré', (await restored()).nom === 'Tour de la colline', JSON.stringify(await restored()));

// Corbeille et « Tout effacer » sur un itinéraire rangé : la carte repart sur un neuf, le rangé reste, « Précédent » le rend.
const title = () => evaluate(`[...document.querySelectorAll('.plan-block__head')].map((h) => h.textContent).find((t) => /nregistr/.test(t)) ?? ''`);
for (const [quoi, erase] of [['corbeille', () => click(TRASH)], ['« Tout effacer »', () => clickText('Tout effacer')]]) {
  await erase();
  await settle({ max: 1000 });
  const blank = await restored();
  check(`${quoi} sur un itinéraire rangé : un neuf, vide et modifiable, rien en attente`, blank.points === 0 && blank.nom === '' && blank.verrou === "Verrouiller l'itinéraire"
    && (await title()).startsWith("Enregistrer l'itinéraire") && !(await draftKept()) && (await questions()).length === 0, `${JSON.stringify(blank)}, ${await title()}`);
  check(`${quoi} : l'itinéraire rangé est toujours dans la liste`, (await evaluate(`[...document.querySelectorAll('.plan-panel button, .plan-panel a')].some((x) => x.textContent.includes('Tour de la colline'))`)) === true);
  await undoOnMap();
  const back2 = await restored();
  check(`${quoi} puis « Précédent » : l'itinéraire rangé est rendu, rattaché et sans modification`, back2.points === 2 && back2.nom === 'Tour de la colline'
    && back2.verrou === "Modifier l'itinéraire" && (await title()).startsWith('Itinéraire enregistré') && !(await draftKept()), `${JSON.stringify(back2)}, ${await title()}`);
}

// Un geste fait pendant un enregistrement : l'écriture de chaque fichier attend 1,5 s, le temps de le faire.
const slowWrites = () => evaluate(`(() => {
  if (window.__lent) return 'déjà';
  window.__lent = true;
  const write = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) { await new Promise((ok) => setTimeout(ok, 1500)); return write.apply(this, args); };
  return 'ok';
})()`);
const savingNow = () => evaluate(`[...document.querySelectorAll('.plan-panel button')].some((b) => b.textContent.trim() === 'Enregistrement…')`);
const listed = (nom) => evaluate(`[...document.querySelectorAll('.plan-panel button, .plan-panel a')].some((x) => x.textContent.includes(${JSON.stringify(nom)}))`);
const openListed = (nom) => evaluate(`(() => { const b = [...document.querySelectorAll('.plan-panel button, .plan-panel a')].find((x) => x.textContent.includes(${JSON.stringify(nom)})); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
const loadOther = (lon) => importGpx(GPX.replaceAll('lon="3.86', `lon="${lon}`), 'autre.gpx', '.plan-actions input[type=file]');
/** Un tracé neuf nommé, son enregistrement lancé, puis `gesture` pendant l'écriture. Rend vrai si elle durait encore. */
const whileSaving = async (nom, lon, gesture) => {
  await loadOther(lon);
  await waitFor(async () => (await markers()) === 2 && (await restored()).nom !== 'Tour de la colline', { timeout: 6000, label: `tracé ${nom}` });
  await typeKeys(nameField, nom);
  await clickText('Enregistrer', '.plan-form ~ .plan-actions button');
  const before = await waitFor(savingNow, { timeout: 2000, label: 'enregistrement en cours' });
  await gesture();
  await waitFor(async () => !(await savingNow()), { timeout: 15000, label: 'enregistrement fini' });
  await settle({ max: 1500 });
  return Boolean(before);
};
await go('/itineraires', 3000);
await planReady();
// Après le chargement, qui remet la réponse à « non ».
await answer(true);
console.log('écriture ralentie :', await slowWrites());
let during = await whileSaving('Lent un', '3.90', () => clickText('Nouvel itinéraire'));
check('« Nouvel itinéraire » pendant l\'enregistrement : carte vide et neuve, l\'autre rangé',
  during && (await markers()) === 0 && (await title()).startsWith("Enregistrer l'itinéraire") && (await listed('Lent un')), `${during}, ${await markers()}, ${await title()}`);
during = await whileSaving('Lent deux', '3.91', () => openListed('Lent un'));
let now = await restored();
check('ouvrir un autre pendant l\'enregistrement : l\'autre est ouvert, sans modification, les deux rangés',
  during && now.nom === 'Lent un' && now.verrou === "Modifier l'itinéraire" && (await title()).startsWith('Itinéraire enregistré') && (await listed('Lent deux')) && !(await draftKept()), `${JSON.stringify(now)}, ${await title()}`);
during = await whileSaving('Lent trois', '3.92', () => loadOther('3.93'));
await waitFor(async () => (await markers()) === 2, { timeout: 5000, label: 'GPX chargé après' });
check('charger un GPX pendant l\'enregistrement : un tracé neuf, l\'autre rangé',
  during && (await title()).startsWith("Enregistrer l'itinéraire") && (await listed('Lent trois')), `${await title()}`);
during = await whileSaving('Lent quatre', '3.94', () => typeKeys(nameField, 'Tapé pendant'));
check('nom tapé pendant l\'enregistrement : il reste, à enregistrer', during && (await restored()).nom === 'Tapé pendant' && (await draftKept()), JSON.stringify(await restored()));

// Rouvrir l'itinéraire que l'on range : sa version neuve, jamais l'ancienne.
await openListed('Lent un');
await waitFor(async () => (await restored()).nom === 'Lent un', { timeout: 5000, label: 'Lent un ouvert' });
await typeKeys(nameField, 'Lent un bis');
await clickText('Enregistrer les modifications', '.plan-form ~ .plan-actions button');
during = Boolean(await waitFor(savingNow, { timeout: 2000, label: 'enregistrement en cours' }));
const reopened = await openListed('Lent un');
await waitFor(async () => !(await savingNow()), { timeout: 15000, label: 'enregistrement fini' });
await settle({ max: 1500 });
now = await restored();
check('rouvrir l\'itinéraire en cours d\'enregistrement : sa version neuve', during && reopened === 'ok' && now.nom === 'Lent un bis' && now.verrou === "Modifier l'itinéraire" && !(await draftKept()), `${during}, ${reopened}, ${JSON.stringify(now)}`);

// « Précédent » rend l'itinéraire effacé pendant qu'un tracé fait depuis s'enregistre : chacun garde sa fiche.
await openListed('Lent un bis');
await waitFor(async () => (await restored()).nom === 'Lent un bis', { timeout: 5000, label: 'Lent un bis ouvert' });
await click(TRASH);
await settle({ max: 1000 });
const rect = await evaluate(`(() => { const b = document.querySelector('.plan-map').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()`);
for (const part of [0.4, 0.6]) {
  await mouse('mousePressed', rect[0] + rect[2] * part, rect[1] + rect[3] * 0.6);
  await mouse('mouseReleased', rect[0] + rect[2] * part, rect[1] + rect[3] * 0.6);
  await wait(700);
}
await settle({ max: 3000 });
console.log('points posés :', await markers());
await typeKeys(nameField, 'Lent cinq');
await waitFor(`[...document.querySelectorAll('.plan-form ~ .plan-actions button')].some((b) => b.textContent.trim() === 'Enregistrer' && !b.disabled)`, { timeout: 8000, label: 'Enregistrer actif' });
await clickText('Enregistrer', '.plan-form ~ .plan-actions button');
during = Boolean(await waitFor(savingNow, { timeout: 2000, label: 'enregistrement en cours' }));
for (let k = 0; k < 6 && (await restored()).nom !== 'Lent un bis'; k += 1) {
  await clickText('Précédent', '.plan-map-tools button');
  await wait(120);
}
during = during && (await savingNow());
await waitFor(async () => !(await savingNow()), { timeout: 15000, label: 'enregistrement fini' });
await settle({ max: 1500 });
now = await restored();
check('« Précédent » pendant l\'enregistrement : l\'itinéraire effacé est rendu, rattaché au sien, l\'autre rangé',
  during && now.nom === 'Lent un bis' && (await title()).startsWith('Itinéraire enregistré') && (await listed('Lent cinq')) && !(await draftKept()), `${during}, ${JSON.stringify(now)}, ${await title()}`);
await answer(false);

// Boutons de la carte sur un petit téléphone, droit puis tourné.
/** Rectangles de la corbeille, de « Ma position », de la carte et de ses boutons de zoom ; débordement de la page ; couleur de la corbeille. */
const toolsLayout = () => evaluate(`(() => {
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const trash = ${TRASH};
  const mine = [...document.querySelectorAll('.plan-map-tools button')].find((b) => b.textContent.trim() === 'Ma position');
  const red = document.createElement('i');
  red.style.color = 'var(--recording)';
  trash.parentElement.append(red);
  const expected = getComputedStyle(red).color;
  red.remove();
  return { trash: box(trash), mine: box(mine), map: box(document.querySelector('.plan-map')), zoom: box(document.querySelector('.plan-map .leaflet-control-zoom')),
    overflow: document.documentElement.scrollWidth > innerWidth, red: getComputedStyle(trash).backgroundColor === expected };
})()`);
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
for (const [nom, size] of [
  ['360 × 740', { width: 360, height: 740 }],
  ['740 × 360', { width: 740, height: 360, screenOrientation: { type: 'landscapePrimary', angle: 90 } }],
]) {
  await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: true });
  await openSaved();
  await evaluate(`document.querySelector('.plan-map').scrollIntoView({ block: 'center' }); 'ok'`);
  await wait(300);
  const l = await toolsLayout();
  const row = Math.abs((l.trash.t + l.trash.b) / 2 - (l.mine.t + l.mine.b) / 2) <= 1;
  check(`${nom} : corbeille rouge à gauche de « Ma position », dans la carte, sans toucher au zoom ni déborder`,
    row && l.red && l.trash.r <= l.mine.l && l.trash.l > l.zoom.r && l.mine.r <= l.map.r && l.trash.t >= l.map.t && !l.overflow, JSON.stringify(l));
  await shoot(`planifier-corbeille-${size.width}`);
  await back();
  await settle({ max: 800 });
}
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await resize(1366, 900);

await evaluate(`localStorage.setItem('tracker.itineraireEnCours', '{"version":1,"route":"ancien"}'); 'ok'`);
await go('/itineraires', 3000);
await planReady();
await settle({ max: 1000 });
check('brouillon illisible : Planifier s\'ouvre vide, sans message', (await markers()) === 0 && (await evaluate(`document.querySelector('.plan-page .ui-alert') === null`)) === true);

await finish();
