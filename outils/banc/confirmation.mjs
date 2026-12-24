// Banc de test : fenêtre de confirmation commune (lot 332), à la place de celle du navigateur.
// Usage : node confirmation.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, serveur de développement (`window.trackerBack`). Le script :
//  1. compteur lancé sans enregistrement : question, focus sur « Annuler », page dessous inerte ; Annuler, ×, fond, Échap
//     et retour d'Android ne lancent rien ; double appui : une fenêtre ; « Confirmer » deux fois : une séance ;
//  2. activité supprimée dans Réglages : gardée sur « Annuler », supprimée sur « Confirmer », bouton rouge ;
//  3. séance modifiée puis quittée par un lien, par le retour d'Android et par celui du navigateur.
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node confirmation.mjs <port> [<dossier des captures>]');
  process.exit(1);
}
const { send, evaluate, go, waitFor, wait, blockNetwork, shoot, click, clickText, check, finish, logs, onMessage } =
  await connect({ port, shotDir, vraieConfirmation: true });
let natives = 0;
onMessage((msg) => { if (msg.method === 'Page.javascriptDialogOpening') natives += 1; });
await blockNetwork(BLOCKED_URLS);
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

const windows = () => evaluate(`document.querySelectorAll('.ui-confirm').length`);
const opened = () => waitFor(`document.querySelectorAll('.ui-confirm').length === 1`, { timeout: 2000, every: 30 });
const closed = () => waitFor(`document.querySelectorAll('.ui-confirm').length === 0`, { timeout: 2000, every: 30 });
const text = () => evaluate(`document.querySelector('.ui-confirm p')?.textContent`);
const answer = (label) => clickText(label, '.ui-confirm button');
const back = () => evaluate(`window.trackerBack()`);
const path = () => evaluate(`location.pathname`);
const escape = async () => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
};

// 1. Compteur sans enregistrement.
await go('/enregistrer');
await waitFor(`Boolean(document.querySelector('.ui-segmented button'))`, { timeout: 8000 });
await clickText('Entraînement');
await waitFor(`Boolean(document.querySelector('.ivl-launch'))`, { timeout: 4000 });
const running = () => evaluate(`Boolean(document.querySelector('.ivl-live'))`);
const launch = () => click('.ivl-launch');
const refusals = [
  ['Annuler', () => answer('Annuler')],
  ['×', () => click('.ui-confirm .ui-dialog__close')],
  ['fond', () => click('.ui-dialog__backdrop')],
  ['Échap', escape],
  ['retour d\'Android', back],
];
for (const [name, refuse] of refusals) {
  await launch();
  const shown = await opened();
  if (name === 'Annuler') {
    check('compteur : la question, mot pour mot', (await text()) === "L'enregistrement n'est pas lancé : rien ne sera enregistré. Êtes-vous sûr de vouloir lancer le compteur sans lui ?", await text());
    check('focus sur « Annuler », page dessous inerte', await evaluate(`document.activeElement?.textContent === 'Annuler' && document.getElementById('root').inert === true`));
    check('rien ne déborde', await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`));
    await shoot('confirmation-compteur');
  }
  await refuse();
  check(`compteur, ${name} : fermée, rien lancé`, Boolean(shown) && Boolean(await closed()) && !(await running()));
}
check('page rendue au doigt, focus revenu', await evaluate(`document.getElementById('root').inert === false`));
await evaluate(`(() => { const b = document.querySelector('.ivl-launch'); b.click(); b.click(); })()`);
await opened();
check('double appui : une seule fenêtre', (await windows()) === 1);
await evaluate(`(() => { const b = document.querySelectorAll('.ui-confirm .ui-dialog__actions button')[1]; b.click(); b.click(); })()`);
await closed();
check('« Confirmer » : la séance part', Boolean(await waitFor(`Boolean(document.querySelector('.ivl-live'))`, { timeout: 3000 })));
await wait(300);
check('aucune seconde question', (await windows()) === 0);
// Séance en cours (lot 333) : l'anneau, un point par répétition, la suite ; travail puis repos.
const ring = () => evaluate(`({ nom: document.querySelector('.ivl-ring__name')?.textContent, points: document.querySelectorAll('.ivl-ring__dots > span').length,
  faits: document.querySelectorAll('.ivl-ring__dots > .is-done').length, reps: document.querySelector('.ivl-ring__reps')?.textContent,
  suite: document.querySelector('.ivl-ring__next strong')?.textContent, arret: document.querySelector('.ivl .ui-btn--hold')?.textContent })`);
const shows = async (what, expected) => {
  const seen = await ring();
  check(`compteur en cours, ${what}`, JSON.stringify(seen) === JSON.stringify({ ...expected, arret: 'Arrêter le timer' }), JSON.stringify(seen));
};
await waitFor(`document.querySelector('.ivl-ring__name')?.textContent === 'Travail'`, { timeout: 6000 });
await shows('travail', { nom: 'Travail', points: 10, faits: 0, reps: 'Répétition 1 sur 10', suite: 'Repos · 1:00' });
await evaluate(`document.querySelector('.ivl').scrollIntoView({ block: 'center' })`);
await shoot('compteur-travail');
await clickText('Passer');
await wait(400);
await shows('repos', { nom: 'Repos', points: 10, faits: 1, reps: '1 répétition faite sur 10', suite: 'Travail 2 · 1:00' });
await evaluate(`document.documentElement.dataset.theme = 'dark'`);
await wait(300);
await shoot('compteur-repos-sombre');
await evaluate(`document.documentElement.dataset.theme = 'light'`);
for (const width of [320, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(200);
  check(`compteur en cours, ${width} px : rien ne déborde`, await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`));
  if (width === 320) await shoot('compteur-repos-320');
}

// 1 bis. Écran quitté sans changer de page (« ?minuterie ») : la question part avec lui.
await evaluate(`localStorage.removeItem('tracker.intervalRun')`);
await go('/enregistrer?minuterie');
await evaluate(`(() => { history.pushState(history.state, '', '/enregistrer'); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); })()`);
await waitFor(`Boolean(document.querySelector('.ui-segmented button'))`, { timeout: 5000 });
await clickText('Entraînement');
await wait(200);
await clickText('Tests');
await waitFor(`Boolean(document.querySelector('.rec-action-btn:not(:disabled)'))`, { timeout: 3000 });
await click('.rec-action-btn');
check('test sans ceinture : la question', Boolean(await opened()) && (await text())?.startsWith('Aucune ceinture cardio connectée.'), await text());
await evaluate(`history.back()`);
check('écran quitté : la question part, rien enregistré', Boolean(await closed()) && await evaluate(`location.search.includes('minuterie') && !document.body.innerText.includes('Enregistrement…')`));

// 2. Suppression d'une activité.
await go('/fractionne/seances');
await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('tracker.sections') ?? '{}'); s.settings = { ...s.settings, activites: true }; localStorage.setItem('tracker.sections', JSON.stringify(s)); })()`);
await go('/parametres');
const FAMILY = `[...document.querySelectorAll('.settings-activities__family-toggle')].find((b) => b.textContent.includes('Vélo'))`;
await waitFor(`Boolean(${FAMILY})`, { timeout: 5000 });
await click(FAMILY);
const CARD = `[...document.querySelectorAll('.settings-activity')].find((c) => c.textContent.includes('Gravel'))`;
await waitFor(`Boolean(${CARD})`, { timeout: 3000 });
await click(`(${CARD}).querySelector('.settings-activity__toggle')`);
const REMOVE = `[...(${CARD}?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === 'Supprimer')`;
await waitFor(`Boolean(${REMOVE})`, { timeout: 3000 });
await click(REMOVE);
await opened();
check('activité : question et bouton rouge', (await text())?.startsWith("Supprimer l'activité « Gravel » ?") && await evaluate(`Boolean(document.querySelector('.ui-confirm .ui-btn--danger'))`), await text());
await shoot('confirmation-suppression');
await answer('Annuler');
await closed();
check('activité, « Annuler » : toujours là', await evaluate(`Boolean(${CARD})`));
await click(REMOVE);
await opened();
await answer('Confirmer');
check('activité, « Confirmer » : supprimée', Boolean(await waitFor(`!(${CARD})`, { timeout: 3000 })));

// 3. Brouillon quitté.
const EDIT = '/fractionne/seances/editer';
const edit = async () => {
  await go('/fractionne/seances');
  await evaluate(`(() => { history.pushState(history.state, '', '${EDIT}'); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); })()`);
  await waitFor(`Boolean(document.querySelector('.train-editor__name input'))`, { timeout: 5000 });
  await evaluate(`(() => {
    const i = document.querySelector('.train-editor__name input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Essai');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await wait(200);
};
const LINK = `document.querySelector('a[href="/parametres"]')`;
const departures = [
  ['lien', () => click(LINK), '/parametres'],
  ['retour d\'Android', back, '/fractionne/seances'],
  ['retour du navigateur', () => evaluate(`history.back()`), '/fractionne/seances'],
];
for (const [name, depart, target] of departures) {
  await edit();
  await depart();
  check(`séance modifiée, ${name} : la question`, Boolean(await opened()) && (await text())?.includes('changements non enregistrés'), await text());
  await answer('Annuler');
  await closed();
  await wait(200);
  check(`${name}, « Annuler » : on reste, le nom tapé aussi`, (await path()) === EDIT && await evaluate(`document.querySelector('.train-editor__name input')?.value === 'Essai'`), await path());
  await depart();
  await opened();
  check(`${name}, retour d'Android sur la fenêtre : elle seule se ferme`, (await back()) === 'layer' && Boolean(await closed()) && (await path()) === EDIT);
  await depart();
  await opened();
  await answer('Confirmer');
  check(`${name}, « Confirmer » : on part, une page`, Boolean(await waitFor(`location.pathname === '${target}'`, { timeout: 3000 })), await path());
  await wait(300);
  check(`${name} : ni seconde question ni second départ`, (await windows()) === 0 && (await path()) === target, await path());
}
check('jamais la fenêtre du navigateur', natives === 0, natives);
console.log('--- console (erreurs, avertissements) ---');
logs.forEach((l) => console.log(l));
await finish();
