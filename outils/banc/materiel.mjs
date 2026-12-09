// Banc de test : onglet « matériel et notes » dans toutes les activités (lot 2 des demandes du 14/10, seconde série).
// Usage : node materiel.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Dure environ 1 min 30. Le script :
//  1. ouvre dans Réglages les cartes Voile, Course, Route et Surf, partie Matériel : la ligne « Matériel » n'est
//     pas en Voile ; intitulés « Chaussures » et « Sac » rangés pour Course ;
//  2. importe une course : onglet « matériel et notes » juste avant « réglages », champs sous les intitulés de
//     Course, saisie du matériel, des conditions et de l'appréciation, partie « notes » dans la barre,
//     « Enregistrer la session », fiche relue, rechargement ;
//  3. la même chose pour une sortie à vélo et une session de surf, sous les intitulés par défaut ;
//  4. à 390×844 : pas de débordement ;
//  5. Statistiques, matériel croisé (lot 146) : une liste de matériel à trois groupes pour Course, trois courses
//     équipées par l'onglet « matériel et notes » ; une ligne par groupe porté (pas celle du groupe jamais porté),
//     croisement en ET (Trail : 2 sessions, Trail et 5 L : 1), adresse `materiel=groupe:piece,…`, résumé de
//     « Sélection », retour arrière d'un cran, ancienne adresse à une pièce relue dans son groupe.
//  6. liste refaite (lot 240) : deux courses équipées sous une ancienne liste (« foil  700 », « Prototype »), puis
//     la liste refaite sous d'autres identifiants (« Foil 700 ») ; une seule ligne « Foil » dans l'analyse, la course
//     comptée par le filtre de Statistiques, « Prototype (hors liste) » proposé et relu dans l'adresse, et un choix
//     sur la ligne puis « Enregistrer la session » ne laisse qu'un choix « Foil » dans la fiche.
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node materiel.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, clickText, check, finish, logs } = await connect({ port, width: 1400, height: 1000, shotDir });
/** Saisit un texte dans un champ ou une zone de texte, puis le quitte (`focusout`, l'`onBlur` de React). */
const setText = (input, value) => evaluate(`(() => {
  const i = ${input};
  if (!i) return 'absent';
  const proto = i instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, ${JSON.stringify(value)});
  i.dispatchEvent(new Event('input', { bubbles: true }));
  i.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  return i.value;
})()`);
const overflow = () => evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
const openTab = (label) => evaluate(`(() => { const t = [...document.querySelectorAll('.an-carte-col .ui-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!t) return 'absent'; if (t.getAttribute('aria-pressed') !== 'true' && t.getAttribute('aria-selected') !== 'true') t.click(); return 'ok'; })()`);
const tabLabels = () => evaluate(`[...document.querySelectorAll('.an-carte-col .ui-tab')].map((t) => t.textContent.trim()).join(' | ')`);
const saveBar = () => evaluate(`document.body.innerText.match(/Non enregistr[^\\n]*/)?.[0] ?? '(aucune)'`);
/** Champ du matériel de l'onglet, par son intitulé. */
const gearInput = (label) => `[...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)})?.querySelector('input[type=text]')`;
const gearLabels = () => evaluate(`[...document.querySelectorAll('label')].filter((l) => l.querySelector('input[type=text]') && l.querySelector('span')).map((l) => l.querySelector('span').textContent.trim()).join(', ')`);
const conditionsArea = `document.querySelector('textarea[aria-label="Conditions"]')`;
// Rangée « avancé » des analyses ouverte d'office, onglets posés dans `tracker.sections` rejoués à chaque analyse (`lib/onglets.mjs`, 05/11) ; `general.mjs` éprouve la rangée fermée.
await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
await blockNetwork(['*://data.geopf.fr/*', '*://overpass-api.de/*', '*://*.openstreetmap.org/*', '*://brouter.de/*']);

/** Trace droite à `speedMs` constante, `type` lu par l'import. */
const lineGpx = (type, speedMs, t0) => {
  const lat = 43.7;
  const mPerDegLon = (Math.PI / 180) * 6371e3 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  for (let k = 0; k <= 900; k++) {
    const m = k * speedMs;
    pts.push(`<trkpt lat="${lat}" lon="${(3.85 + m / mPerDegLon).toFixed(7)}"><ele>${(50 + 0.02 * m).toFixed(1)}</ele><time>${new Date(t0 + k * 1000).toISOString()}</time><extensions><speed>${speedMs}</speed></extensions></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Ligne</name><type>${type}</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
};

// --- 1. Réglages ---
await go('/parametres', 4000);
await evaluate(`(() => {
  localStorage.setItem('tracker.sections', JSON.stringify({
    settings: { activites: true },
    'settings-activities': { wingfoil: true, running: true, cycling: true, surf: true },
    'settings-families': { voile: true, course: true, velo: true, fractionne: true, surf: true },
    'settings-activity-parts': { analyse: true, materiel: true },
  }));
  return 'ok';
})()`);
await go('/parametres', 3000);
const nameSelector = '.settings-activity__name';
const rows = await evaluate(`[...document.querySelectorAll('.settings-activity')].filter((c) => [...c.querySelectorAll('.settings-row__label')].some((l) => l.textContent.trim() === 'Matériel')).map((c) => c.querySelector(${JSON.stringify(nameSelector)})?.textContent).join(', ')`);
console.log('cartes ouvertes :', await evaluate(`[...document.querySelectorAll('.settings-activity__toggle[aria-expanded="true"] .settings-activity__name')].map((i) => i.textContent).join(', ')`));
console.log('cartes avec « Matériel » :', rows);
check('pas de ligne « Matériel » en Voile, une en Course', !rows.split(', ').includes('Voile') && rows.split(', ').includes('Course'));
const courseCard = `[...document.querySelectorAll('.settings-activity')].find((c) => c.querySelector(${JSON.stringify(nameSelector)})?.textContent === 'Course')`;
console.log('intitulé 1 :', await setText(`${courseCard}?.querySelector('input[aria-label="Intitulé du matériel 1"]')`, ' Chaussures '));
await wait(300);
console.log('intitulé 2 :', await setText(`${courseCard}?.querySelector('input[aria-label="Intitulé du matériel 2"]')`, 'Sac'));
await wait(500);
const stored = await evaluate(`JSON.stringify(JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}').gearLabels)`);
console.log('rangés :', stored);
check('intitulés de Course rangés, rognés', stored === JSON.stringify({ running: ['Chaussures', 'Sac'] }));
await shoot('materiel-reglages');

/** La barre d'onglets de l'analyse n'est montée qu'une fois la session relue (OPFS), ce que `settle` ne voit pas. */
const tabsReady = async () => { await waitFor(`document.querySelectorAll('.an-carte-col .ui-tab').length > 0`, { timeout: 10000, label: 'onglets' }); await settle({ max: 1000, label: 'onglets' }); };

/** Importe, ouvre l'onglet, saisit, enregistre, relit ; rend l'adresse de l'analyse. */
const scenario = async ({ page, type, startIso, labels, values }) => {
  const start = Date.parse(startIso);
  await go(`/${page}`, 3000);
  console.log(`\nimport ${page} :`, await importGpx(lineGpx(type, 2.8, start), `${page}.gpx`));
  await waitFor(async () => (await records())?.find((r) => r.summary?.startMs === start), { timeout: 4000, label: 'fiche' });
  await settle({ max: 2000, label: 'import' });
  const rec = (await records()).find((r) => r.summary?.startMs === start);
  const path = `/${page}/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`;
  await go(path, 6000);
  await tabsReady();
  const tabs = await tabLabels();
  console.log('onglets :', tabs);
  check('« matériel et notes » juste avant « réglages »', / matériel et notes \| réglages$/.test(tabs));
  console.log('ouvrir :', await openTab('matériel et notes'));
  await settle({ max: 800, label: 'onglet matériel' });
  const shown = await gearLabels();
  console.log('champs :', shown);
  check(`intitulés ${labels.join(', ')}`, shown === labels.join(', '));
  check('ni vent ni plan d\'eau', !(await evaluate(`document.body.innerText.includes("Plan d'eau")`)));
  console.log('matériel :', await setText(gearInput(labels[0]), values[0]), '/', await setText(gearInput(labels[1]), values[1]));
  console.log('conditions :', await setText(conditionsArea, values[2]));
  console.log('appréciation :', await evaluate(`(() => { const b = document.querySelector('button[aria-label="Bien"]'); if (!b) return 'absent'; b.click(); return 'ok'; })()`));
  await wait(500);
  const bar = await saveBar();
  console.log('barre :', bar);
  check('partie « notes » à enregistrer', /notes/.test(bar));
  console.log('Enregistrer la session :', await clickText('Enregistrer la session'));
  await waitFor(async () => { const all = await records(); return Array.isArray(all) && all.find((r) => r.summary?.startMs === start)?.notes?.gear1 === values[0]; }, { timeout: 1500, label: 'fiche écrite' });
  await settle({ max: 1500, label: 'enregistrement' });
  const notes = (await records()).find((r) => r.summary?.startMs === start)?.notes;
  console.log('fiche :', JSON.stringify({ gear1: notes?.gear1, gear2: notes?.gear2, conditions: notes?.conditions, rating: notes?.rating }));
  check('fiche écrite', notes?.gear1 === values[0] && notes?.gear2 === values[1] && notes?.conditions === values[2] && notes?.rating === 4);
  await go(path, 6000);
  await tabsReady();
  await openTab('matériel et notes'); await settle({ max: 800, label: 'onglet matériel' });
  const again = await evaluate(`[${gearInput(labels[0])}?.value, ${gearInput(labels[1])}?.value, ${conditionsArea}?.value].join(' / ')`);
  console.log('après rechargement :', again);
  check('relu après rechargement', again === values.join(' / '));
  check('rien à enregistrer', (await saveBar()) === '(aucune)');
  await shoot(`materiel-${page}`);
  return path;
};

// --- 2. et 3. Course, vélo, surf ---
const runPath = await scenario({ page: 'course', type: 'running', startIso: '2026-10-01T08:00:00Z', labels: ['Chaussures', 'Sac'], values: ['Pegasus 41', 'Gilet 5 L', 'Chaud, boue'] });
await scenario({ page: 'velo', type: 'cycling', startIso: '2026-10-02T08:00:00Z', labels: ['Matériel 1', 'Matériel 2'], values: ['Gravel', 'Sacoches', 'Vent de face'] });
const surfPath = await scenario({ page: 'surf', type: 'surf', startIso: '2026-10-03T08:00:00Z', labels: ['Matériel 1', 'Matériel 2'], values: ['Planche 6 pieds 2', 'Combinaison 4/3', 'Houle 1 m'] });

// --- 4. Téléphone ---
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
for (const path of [runPath, surfPath]) {
  await go(path, 5000);
  await tabsReady();
  await openTab('matériel et notes'); await settle({ max: 800, label: 'onglet matériel' });
  const o = await overflow();
  check(`à 390 px, ${path.split('/')[1]} : débordement ${o}`, o === 0);
}
await shoot('materiel-telephone');

// --- 5. Statistiques : matériel croisé (lot 146) ---
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await go('/accueil', 3000);
await evaluate(`(() => {
  const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  s.gearGroups = { ...s.gearGroups, running: [
    { id: 'g-ch', name: 'Chaussures', items: [{ id: 'c-trail', name: 'Trail' }, { id: 'c-route', name: 'Route' }] },
    { id: 'g-sac', name: 'Sac', items: [{ id: 's-5', name: '5 L' }, { id: 's-10', name: '10 L' }] },
    { id: 'g-montre', name: 'Montre', items: [{ id: 'm-1', name: 'Jamais portée' }] },
  ] };
  localStorage.setItem('tracker.sportSettings', JSON.stringify(s));
  return 'ok';
})()`);
/** Importe une course, choisit une pièce par groupe dans l'onglet « matériel et notes », enregistre. */
const equipped = async (startIso, shoe, bag) => {
  const start = Date.parse(startIso);
  const day = startIso.slice(0, 10);
  await go('/course', 3000);
  console.log(`\nimport course ${day} :`, await importGpx(lineGpx('running', 2.8, start), `course-${day}.gpx`));
  await waitFor(async () => (await records())?.find((r) => r.summary?.startMs === start), { timeout: 4000, label: 'fiche' });
  await settle({ max: 2000, label: 'import' });
  const rec = (await records()).find((r) => r.summary?.startMs === start);
  await go(`/course/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`, 6000);
  await tabsReady();
  await openTab('matériel et notes'); await settle({ max: 800, label: 'onglet matériel' });
  for (const [group, item] of [['g-ch', shoe], ['g-sac', bag]]) {
    await evaluate(`document.querySelector('[data-testid="gear-picker-${group}"]')?.click()`);
    await wait(300);
    console.log(`  ${group} → ${item} :`, await clickText(item, '[data-testid="gear-sheet"] button'));
    await wait(300);
  }
  console.log('  Enregistrer la session :', await clickText('Enregistrer la session'));
  await waitFor(async () => (await records()).find((r) => r.summary?.startMs === start)?.notes?.gear?.length === 2, { timeout: 2000, label: 'matériel écrit' });
  await settle({ max: 1500, label: 'enregistrement' });
  const gear = (await records()).find((r) => r.summary?.startMs === start)?.notes?.gear ?? [];
  check(`course du ${day} : ${shoe} et ${bag} dans la fiche`, gear.map((g) => g.itemName).join(' + ') === `${shoe} + ${bag}`, JSON.stringify(gear));
};
await equipped('2026-10-05T08:00:00Z', 'Trail', '5 L');
await equipped('2026-10-06T08:00:00Z', 'Trail', '10 L');
await equipped('2026-10-07T08:00:00Z', 'Route', '5 L');

const statSessions = () => evaluate(`[...document.querySelectorAll('.an-sheet__stat')].find((el) => el.querySelector('.an-sheet__stat-label')?.textContent === 'Sessions')?.querySelector('.an-sheet__stat-value')?.textContent ?? null`);
// Fenêtre « Sélection » (lot 251) : le matériel s'y choisit, rien ne change avant « Valider ».
const selShown = () => evaluate(`!!document.querySelector('.stats-selection')`);
const selOpen = async () => {
  if (await selShown()) return true;
  await evaluate(`document.querySelector('.stats-choice__open')?.click()`);
  return waitFor(`!!document.querySelector('.stats-selection')`, { timeout: 3000, every: 50, label: 'fenêtre Sélection' });
};
/** Ferme la fenêtre par « Annuler » ou « Valider ». */
const selFoot = async (text) => {
  const r = await clickText(text, '.stats-selection__foot .ui-btn');
  await waitFor(`!document.querySelector('.stats-selection')`, { timeout: 3000, every: 50, label: 'fenêtre fermée' });
  return r;
};
/** Lit dans la fenêtre, ouverte pour l'occasion puis refermée sans rien changer. */
const inSel = async (expr) => {
  const was = await selShown();
  await selOpen();
  const value = await evaluate(expr);
  if (!was) await selFoot('Annuler');
  return value;
};
/** Lignes du filtre « Matériel » de la fenêtre : « Groupe : Tous, pièce… », le choix entre crochets. */
const GEAR_ROWS = `[...document.querySelectorAll('.stats-selection .stats-gear')].map((r) => r.querySelector('.stats-gear__label')?.textContent + ' : ' + [...r.querySelectorAll('[role=radio]')].map((b) => (b.getAttribute('aria-checked') === 'true' ? '[' + b.textContent + ']' : b.textContent)).join(', ')).join(' | ')`;
const gearRows = () => inSel(GEAR_ROWS);
/** Partie « Matériel » de la fenêtre montrée. */
const GEAR_PART = `[...document.querySelectorAll('.stats-selection .ui-eyebrow')].some((e) => e.textContent === 'Matériel')`;
const clickIn = (selector, text) => evaluate(`(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.trim() === ${JSON.stringify(text)});
  if (!b) return 'absent'; b.click(); return 'ok';
})()`);
/** Choisit une pièce dans la fenêtre, puis « Valider ». */
const pickGear = async (group, item) => {
  await selOpen();
  const r = await clickIn(`[role=radiogroup][aria-label="Matériel : ${group}"] [role=radio]`, item);
  await selFoot('Valider');
  return r;
};
/** Lignes du matériel posées sur la page, sous « Sélection » (demande du 08/12), même forme que `GEAR_ROWS`. */
const PAGE_ROWS = GEAR_ROWS.replace('.stats-selection .stats-gear', '.stats-choice__gear .stats-gear');
/** Phrases d'aide de la fenêtre (partie « Matériel » sans activité ou sans liste). */
const SEL_HINTS = `[...document.querySelectorAll('.stats-selection .ui-hint')].map((e) => e.textContent).join(' | ')`;
const choiceText = () => evaluate(`document.querySelector('.stats-choice__open')?.textContent ?? ''`);
const address = () => evaluate('location.pathname + location.search');
await go('/statistiques?famille=course&activite=running', 4000);
check('pas de fenêtre au départ, la partie Matériel dedans', !(await selShown()) && (await inSel(GEAR_PART)) === true);
console.log('\nlignes du matériel :', await gearRows());
check('Course : 4 sessions, une ligne par groupe porté (pas « Montre »)', (await statSessions()) === '4'
  && (await gearRows()) === 'Chaussures : [Tous], Trail, Route | Sac : [Tous], 5 L, 10 L', `${await statSessions()} ; ${await gearRows()}`);
check('page : les mêmes lignes de matériel, hors de la fenêtre', (await evaluate(PAGE_ROWS)) === 'Chaussures : [Tous], Trail, Route | Sac : [Tous], 5 L, 10 L', await evaluate(PAGE_ROWS));
console.log('Route sur la page :', await clickIn('.stats-choice__gear [role=radiogroup][aria-label="Matériel : Chaussures"] [role=radio]', 'Route'));
await settle({ max: 800, label: 'Route' });
await shoot('stats-materiel-page');
check('page : Route choisi en un toucher, sans fenêtre', !(await selShown()) && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-route'
  && (await evaluate(PAGE_ROWS)).startsWith('Chaussures : Tous, Trail, [Route]'), `${await address()} ; ${await evaluate(PAGE_ROWS)}`);
await evaluate('history.back()');
await settle({ max: 1000, label: 'retour' });
console.log('Trail :', await pickGear('Chaussures', 'Trail'));
await settle({ max: 800, label: 'Trail' });
check('Trail : 2 sessions, adresse à une pièce', (await statSessions()) === '2' && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-trail',
  `${await statSessions()} ; ${await address()}`);
console.log('5 L :', await pickGear('Sac', '5 L'));
await settle({ max: 800, label: '5 L' });
console.log('sélection :', await choiceText());
check('Trail et 5 L : 1 session, croisée dans l\'adresse et le résumé', (await statSessions()) === '1'
  && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-trail%2Cg-sac%3As-5'
  && (await choiceText()).includes('Course · Chaussures Trail · Sac 5 L'), `${await statSessions()} ; ${await address()} ; ${await choiceText()}`);
await shoot('materiel-statistiques');
await evaluate('history.back()');
await settle({ max: 1000, label: 'retour' });
check('retour arrière : Trail seul, 2 sessions', (await statSessions()) === '2' && (await gearRows()) === 'Chaussures : Tous, [Trail], Route | Sac : [Tous], 5 L, 10 L',
  `${await statSessions()} ; ${await gearRows()}`);
await go('/statistiques?famille=course&activite=running&materiel=s-10', 4000);
check('ancienne adresse à une pièce : 10 L, rangée dans Sac', (await statSessions()) === '1' && (await gearRows()) === 'Chaussures : [Tous], Trail, Route | Sac : Tous, 5 L, [10 L]',
  `${await statSessions()} ; ${await gearRows()}`);

// Sans liste de matériel (Voile) ou sur « Toutes » les activités : la partie « Matériel » reste, avec une phrase
// qui dit comment l'obtenir (DECISIONS §10) ; rien sur la page.
await go('/statistiques?famille=voile&activite=wingfoil', 4000);
check('Voile, sans liste : partie Matériel avec sa phrase, rien sur la page', (await inSel(GEAR_PART)) === true
  && (await inSel(SEL_HINTS)).includes('Créer liste matériel') && (await evaluate(PAGE_ROWS)) === '', await inSel(SEL_HINTS));
await go('/statistiques?famille=course', 4000);
check('« Toutes » les activités : partie Matériel avec sa phrase, rien sur la page', (await inSel(GEAR_PART)) === true
  && (await inSel(SEL_HINTS)).includes('Choisissez une activité') && (await evaluate(PAGE_ROWS)) === '', await inSel(SEL_HINTS));
// Brouillon : changer d'activité remet le matériel à « Tous » ; « Annuler » ne change rien, le filtre reste dit dans le bouton.
await go('/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-trail', 4000);
check('filtre posé : dit dans le bouton', (await choiceText()).includes('Chaussures Trail'), await choiceText());
await selOpen();
await clickIn('.stats-choices[aria-label="Activité"] [role=radio]', 'Toutes');
await wait(200);
const withoutAct = await evaluate(SEL_HINTS);
await clickIn('.stats-choices[aria-label="Activité"] [role=radio]', 'Course');
await wait(200);
check('brouillon : une autre activité remet le matériel à « Tous », adresse inchangée', withoutAct.includes('Choisissez une activité')
  && (await evaluate(GEAR_ROWS)).startsWith('Chaussures : [Tous]')
  && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-trail', `${await evaluate(GEAR_ROWS)} ; ${await address()}`);
await selFoot('Annuler');
check('« Annuler » : le filtre gardé', (await statSessions()) === '2' && (await choiceText()).includes('Chaussures Trail'), `${await statSessions()} ; ${await choiceText()}`);
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
await go('/statistiques?famille=course&activite=running&materiel=g-ch%3Ac-trail', 4000);
await selOpen();
check('320 px : rien ne déborde, fenêtre comprise', await evaluate(`(() => {
  const d = document.querySelector('.stats-selection');
  return document.documentElement.scrollWidth <= window.innerWidth && !!d && d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= window.innerWidth;
})()`));
await shoot('materiel-selection-320');
await selFoot('Annuler');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

// --- 6. Liste refaite (lot 240, d'après Gtracker) : matériel rapproché par son nom ---
// Deux courses équipées sous une ancienne liste (« foil » / « foil  700 », « Prototype »), puis la liste refaite :
// autres identifiants, « Foil » / « Foil 700 ». Une seule ligne « Foil » dans l'analyse, la pièce retrouvée par son
// nom ; la pièce disparue montrée « (hors liste) » dans Statistiques ; un choix sur la ligne ne laisse qu'un choix.
const setRunningGear = (groups) => evaluate(`(() => {
  const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  s.gearGroups = { ...s.gearGroups, running: ${JSON.stringify(groups)} };
  localStorage.setItem('tracker.sportSettings', JSON.stringify(s));
  return 'ok';
})()`);
const keptGroups = [
  { id: 'g-ch', name: 'Chaussures', items: [{ id: 'c-trail', name: 'Trail' }, { id: 'c-route', name: 'Route' }] },
  { id: 'g-sac', name: 'Sac', items: [{ id: 's-5', name: '5 L' }, { id: 's-10', name: '10 L' }] },
  { id: 'g-montre', name: 'Montre', items: [{ id: 'm-1', name: 'Jamais portée' }] },
];
await go('/accueil', 3000);
await setRunningGear([...keptGroups, { id: 'old-foil', name: 'foil', items: [{ id: 'old-700', name: 'foil  700' }, { id: 'old-proto', name: 'Prototype' }] }]);
/** Importe une course, choisit `item` dans le groupe `group`, enregistre ; rend l'adresse de l'analyse. */
const equipOne = async (startIso, group, item) => {
  const start = Date.parse(startIso);
  const day = startIso.slice(0, 10);
  await go('/course', 3000);
  console.log(`\nimport course ${day} :`, await importGpx(lineGpx('running', 2.8, start), `course-${day}.gpx`));
  await waitFor(async () => (await records())?.find((r) => r.summary?.startMs === start), { timeout: 4000, label: 'fiche' });
  await settle({ max: 2000, label: 'import' });
  const rec = (await records()).find((r) => r.summary?.startMs === start);
  const path = `/course/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`;
  await go(path, 6000);
  await tabsReady();
  await openTab('matériel et notes'); await settle({ max: 800, label: 'onglet matériel' });
  await evaluate(`document.querySelector('[data-testid="gear-picker-${group}"]')?.click()`);
  await wait(300);
  console.log(`  ${group} → ${item} :`, await clickText(item, '[data-testid="gear-sheet"] button'));
  await wait(300);
  console.log('  Enregistrer la session :', await clickText('Enregistrer la session'));
  await waitFor(async () => (await records()).find((r) => r.summary?.startMs === start)?.notes?.gear?.length === 1, { timeout: 2000, label: 'matériel écrit' });
  await settle({ max: 1500, label: 'enregistrement' });
  return { path, start };
};
const foil700 = await equipOne('2026-10-10T08:00:00Z', 'old-foil', 'foil  700');
const proto = await equipOne('2026-10-11T08:00:00Z', 'old-foil', 'Prototype');
const fiche = async (start) => (await records()).find((r) => r.summary?.startMs === start)?.notes?.gear ?? [];
check('ancienne liste : « foil  700 » et « Prototype » dans les fiches', (await fiche(foil700.start))[0]?.itemId === 'old-700' && (await fiche(proto.start))[0]?.itemId === 'old-proto',
  JSON.stringify([await fiche(foil700.start), await fiche(proto.start)]));
await setRunningGear([...keptGroups, { id: 'g-foil', name: 'Foil', items: [{ id: 'f-700', name: 'Foil 700' }, { id: 'f-900', name: 'Foil 900' }] }]);
/** Lignes du matériel de l'onglet : « groupe : pièce », dans l'ordre. */
const pickerLines = () => evaluate(`[...document.querySelectorAll('[data-testid^="gear-picker-"]')].map((b) => b.getAttribute('aria-label')).join(' | ')`);
const openNotes = async (path) => { await go(path, 6000); await tabsReady(); await openTab('matériel et notes'); await settle({ max: 800, label: 'onglet matériel' }); };
await openNotes(foil700.path);
console.log('\nlignes, liste refaite :', await pickerLines());
check('liste refaite : une seule ligne « Foil », « foil  700 » retrouvé sous « Foil 700 »',
  (await pickerLines()) === 'Chaussures : aucun | Sac : aucun | Montre : aucun | Foil : Foil 700'
  && (await evaluate(`document.querySelector('[data-testid="gear-picker-old-foil"]')`)) === null, await pickerLines());
await shoot('materiel-liste-refaite');
await openNotes(proto.path);
check('pièce disparue : montrée sous son nom, sur la ligne « Foil »', (await pickerLines()) === 'Chaussures : aucun | Sac : aucun | Montre : aucun | Foil : Prototype', await pickerLines());
// Statistiques : la session de l'ancienne liste comptée par son nom, la pièce disparue « (hors liste) ».
await go('/statistiques?famille=course&activite=running', 4000);
console.log('lignes du matériel :', await gearRows());
check('Statistiques : ligne « Foil » avec la pièce hors liste', (await gearRows()).includes('Foil : [Tous], Foil 700, Foil 900, Prototype (hors liste)'), await gearRows());
console.log('Foil 700 :', await pickGear('Foil', 'Foil 700'));
await settle({ max: 800, label: 'Foil 700' });
check('Foil 700 : la course de l\'ancienne liste comptée', (await statSessions()) === '1' && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-foil%3Af-700',
  `${await statSessions()} ; ${await address()}`);
console.log('Prototype :', await pickGear('Foil', 'Prototype (hors liste)'));
await settle({ max: 800, label: 'Prototype' });
check('Prototype (hors liste) : 1 session, clé du nom dans l\'adresse, résumé', (await statSessions()) === '1'
  && (await address()) === '/statistiques?famille=course&activite=running&materiel=g-foil%3Anom%253Aprototype'
  && (await choiceText()).includes('Foil Prototype (hors liste)'), `${await statSessions()} ; ${await address()} ; ${await choiceText()}`);
await go(await address(), 4000);
check('adresse « (hors liste) » relue après rechargement', (await statSessions()) === '1' && (await choiceText()).includes('Prototype (hors liste)'),
  `${await statSessions()} ; ${await choiceText()}`);
// Un choix sur la ligne remplace celui de l'ancienne liste : un seul choix pour « Foil » dans la fiche.
await openNotes(foil700.path);
await evaluate(`document.querySelector('[data-testid="gear-picker-g-foil"]')?.click()`);
await wait(300);
console.log('\nFoil → Foil 900 :', await clickText('Foil 900', '[data-testid="gear-sheet"] button'));
await wait(300);
console.log('Enregistrer la session :', await clickText('Enregistrer la session'));
await waitFor(async () => (await fiche(foil700.start))[0]?.itemId === 'f-900', { timeout: 2000, label: 'matériel écrit' });
await settle({ max: 1500, label: 'enregistrement' });
const rechoisi = await fiche(foil700.start);
check('un seul choix « Foil » dans la fiche, celui de la liste refaite', rechoisi.length === 1 && rechoisi[0].groupId === 'g-foil' && rechoisi[0].itemName === 'Foil 900', JSON.stringify(rechoisi));
await openNotes(foil700.path);
check('relu : une ligne « Foil », Foil 900', (await pickerLines()) === 'Chaussures : aucun | Sac : aucun | Montre : aucun | Foil : Foil 900', await pickerLines());

console.log('\n--- console (erreurs, avertissements) ---');
logs.forEach((l) => console.log(l));
await finish('\nTout passe.', { ko: (n) => `\n${n} échec(s).` });
