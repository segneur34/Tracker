// Banc de test : « Remise à zéro » de Réglages › Mémoire (lot 252), à verdict.
// Usage : node remise-zero.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, dans la mémoire du navigateur. Dure environ 40 s. Le script :
//  1. importe une course, pose des réglages (seuil de Course, tailles de panneaux), un profil, un fichier posé à la
//     main à la racine du dossier (`a-moi.txt`) et le fichier de réglages d'un autre appareil (« Léa »), plus récent
//     que ceux de cet appareil ;
//  2. ouvre la carte Mémoire puis « Remise à zéro », repliée au départ : deux boutons, « Réglages d'usine » et
//     « Tout supprimer » ; un appui court ne fait rien et rappelle « Maintenir 1 s pour … » ;
//  3. « Réglages d'usine » tenu une seconde : fenêtre de l'application (jamais `window.confirm`), « Annuler » ne fait
//     rien ; puis « Confirmer » : l'application se recharge sur le Profil, le seuil et les tailles de panneaux sont
//     effacés, la session, le profil et le fichier posé à la main restent, et les réglages de Léa, plus récents, ne
//     sont pas repris d'office (piège de `settingsSavedAt`) ;
//  4. « Tout supprimer » tenu une seconde : la fenêtre compte « 1 session et sa fiche » ; « Confirmer » : rechargement,
//     plus de session ni de fiche, plus de fichier de Léa, profil et réglages effacés ; le fichier posé à la main reste.
// Un appui est simulé par des `pointerdown` / `pointerup` posés sur le bouton, comme dans `jeter-analyse.mjs`.
import { connect } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node remise-zero.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, onMessage, check, finish, shoot } = await connect({ port, width: 1400, height: 1000, shotDir, carteProfil: true });
await blockNetwork(['*://data.geopf.fr/*', '*://overpass-api.de/*', '*://*.openstreetmap.org/*', '*://brouter.de/*']);
// Sans boîte du navigateur, Chrome sans fenêtre ne donne jamais le focus à la page (`reglages.mjs`).
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
/** Boîtes du navigateur : la remise à zéro n'en ouvre aucune. */
const dialogs = [];
onMessage((msg) => { if (msg.method === 'Page.javascriptDialogOpening') dialogs.push(msg.params.message.slice(0, 60)); });

const step = (title) => console.log(`\n== ${title}`);
/** Lance `action` qui recharge la page, attend le nouveau document puis une page prête. */
const reloaded = async (action, max) => {
  const before = await evaluate(`window.__banc?.doc ?? null`);
  const res = await action();
  await waitFor(`window.__banc?.doc !== ${JSON.stringify(before)}`, { timeout: max, label: 'rechargement' });
  await settle({ max });
  return res;
};
const opfs = (body) => evaluate(`(async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker'); ${body} })()`);
const writeFile = (path, text) => opfs(`let d = root; const parts = ${JSON.stringify(path)}.split('/'); const name = parts.pop(); for (const p of parts) d = await d.getDirectoryHandle(p, { create: true }); const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(${JSON.stringify(text)}); await w.close(); return 'ok';`);
const hasFile = (path) => opfs(`try { let d = root; const parts = ${JSON.stringify(path)}.split('/'); const name = parts.pop(); for (const p of parts) d = await d.getDirectoryHandle(p); await d.getFileHandle(name); return true; } catch { return false; }`);
const listDir = (path) => opfs(`try { const d = ${path === '' ? 'root' : `await root.getDirectoryHandle(${JSON.stringify(path)})`}; const names = []; for await (const [n] of d.entries()) names.push(n); return names.sort().join(', ') || '(vide)'; } catch { return '(pas de dossier)'; }`);
const stored = (key) => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}) ?? 'null')`);
const setStored = (key, value) => evaluate(`(() => { localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(value))}); return 'ok'; })()`);
const clickRole = (text) => evaluate(`(() => { const b = [...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
const resetButton = (label) => `[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} || x.textContent.includes('pour ' + ${JSON.stringify(label === 'Tout supprimer' ? 'tout supprimer' : "revenir aux réglages d'usine")}))`;
/** Appui de `ms` sur le bouton `label`, relâché puis cliqué comme le fait le navigateur. */
const press = async (label, ms) => {
  const down = await evaluate(`(() => { const b = ${resetButton(label)}; if (!b) return 'absent'; if (b.disabled) return 'grisé'; window.__appui = b; b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', pointerId: 7 })); return 'ok'; })()`);
  if (down !== 'ok') return down;
  await wait(ms);
  return evaluate(`(() => { const b = window.__appui; b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse', pointerId: 7 })); b.click(); return 'ok'; })()`);
};
const buttonText = (label) => evaluate(`${resetButton(label)}?.textContent.trim() ?? '(absent)'`);
const dialog = () => evaluate(`(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText.replace(/\\s+/g, ' ').trim() : null; })()`);
const clickInDialog = (text) => evaluate(`(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
const banner = () => evaluate(`(() => { const a = [...document.querySelectorAll('.ui-alert')].find((x) => /sont différents de ceux de/.test(x.innerText)); return a ? 'proposés' : '(aucun)'; })()`);
/** Ouvre Réglages, la carte Mémoire puis la zone « Remise à zéro ». */
const openResetZone = async () => {
  await go('/parametres', 4000);
  console.log('carte Mémoire :', await clickRole('Mémoire'));
  await waitFor(`[...document.querySelectorAll('[role=button]')].some((x) => x.textContent.trim() === 'Remise à zéro')`, { timeout: 2000, label: 'zone de remise à zéro' });
  console.log('Remise à zéro :', await clickRole('Remise à zéro'));
  await waitFor(() => evaluate(`Boolean(${resetButton('Tout supprimer')})`), { timeout: 2000, label: 'boutons' });
};

// --- Une course, des réglages, un profil, un fichier à la main, Léa ---
const START = Date.UTC(2026, 9, 1, 8, 0, 0);
const lineGpx = () => {
  const lat = 43.7;
  const mPerDegLon = (Math.PI / 180) * 6371e3 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  for (let k = 0; k <= 600; k++) {
    const m = k * 2.8;
    pts.push(`<trkpt lat="${lat}" lon="${(3.85 + m / mPerDegLon).toFixed(7)}"><ele>50</ele><time>${new Date(START + k * 1000).toISOString()}</time></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Ligne</name><type>running</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
};

step('1. Mise en place');
await go('/course', 4000);
console.log('import :', await importGpx(lineGpx(), 'course.gpx'));
const rec = await waitFor(async () => (await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - START) < 2000), { timeout: 8000, label: 'fiche' });
await settle({ max: 2000, label: 'import' });
check('session rangée', Boolean(rec));
const settings = (await stored('tracker.sportSettings')) ?? {};
// `presetsVersion` : sans elle, les seuils seraient effacés une fois au lancement (pré-réglages changés, point 168).
console.log('réglages posés :', await setStored('tracker.sportSettings', { ...settings, thresholds: { ...(settings.thresholds ?? {}), running: 2.5 }, presetsVersion: 3 }),
  await setStored('tracker.panelSizes', { 'banc-panneau': 321 }), await setStored('tracker.runnerProfile', { me: { weightKg: 71 } }));
console.log('fichier à la main :', await writeFile('a-moi.txt', 'à garder'));
const lea = {
  format: 'tracker-reglages', version: 2, savedAt: Date.now() + 3_600_000, device: { id: 'appareil-de-lea', name: 'Léa' },
  // Du matériel et une séance, qui passent d'ordinaire sans question (lot 361) : « Réglages d'usine » ne doit pas les ramener.
  values: {
    'tracker.sportSettings': {
      thresholds: { running: 9 }, presetsVersion: 3, gearGroups: { running: [{ id: 'g1', name: 'Chaussures', items: [{ id: 'i1', name: 'Route' }] }] },
      timerPresets: [{ id: 'banc-1', name: 'Gainage', workout: { reps: 4, workS: 40, restS: 20 } }],
    },
  },
};
console.log('fichier de Léa :', await writeFile('reglages/lea.json', JSON.stringify(lea, null, 2)));

step('2. La zone, repliée, et un appui court');
await openResetZone();
check('réglages posés : seuil de Course à 2,5', (await stored('tracker.sportSettings'))?.thresholds?.running === 2.5, JSON.stringify((await stored('tracker.sportSettings'))?.thresholds));
check('réglages posés : tailles de panneaux', (await stored('tracker.panelSizes'))?.['banc-panneau'] === 321, JSON.stringify(await stored('tracker.panelSizes')));
console.log('reglages/ :', await listDir('reglages'));
console.log('boutons :', await buttonText("Réglages d'usine"), '|', await buttonText('Tout supprimer'));
console.log('appui court :', await press('Tout supprimer', 150));
await wait(300);
check('appui court : aucune fenêtre', (await dialog()) === null, await dialog());
check('appui court : rappel du geste', (await buttonText('Tout supprimer')) === 'Maintenir 1 s pour tout supprimer', await buttonText('Tout supprimer'));
await shoot('remise-zero-zone');
await wait(3200); // le rappel s'efface

step("3. Réglages d'usine");
console.log('appui long :', await press("Réglages d'usine", 1300));
let asked = await waitFor(() => dialog(), { timeout: 3000, label: 'confirmation' });
console.log('fenêtre :', asked);
check("réglages d'usine : la fenêtre de l'application s'ouvre", Boolean(asked) && asked.includes("Revenir aux réglages d'usine ?"), asked);
console.log('Annuler :', await clickInDialog('Annuler'));
await wait(400);
check('Annuler ferme la fenêtre, rien ne change', (await dialog()) === null && (await stored('tracker.sportSettings'))?.thresholds?.running === 2.5);
console.log('appui long :', await press("Réglages d'usine", 1300));
await waitFor(() => dialog(), { timeout: 3000, label: 'confirmation 2' });
console.log('Confirmer :', await reloaded(() => clickInDialog('Confirmer'), 8000));
console.log('adresse :', await evaluate('location.pathname'));
check("réglages d'usine : retour au Profil", (await evaluate('location.pathname')) === '/');
const factory = await stored('tracker.sportSettings');
console.log('réglages des activités :', JSON.stringify(factory));
check("réglages d'usine : seuil de Course effacé", factory?.thresholds?.running === undefined, JSON.stringify(factory?.thresholds));
check("réglages d'usine : réglages de Léa pas repris d'office", factory?.thresholds?.running !== 9);
check("réglages d'usine : ni le matériel ni la séance de Léa ne reviennent (lot 361)", !factory?.gearGroups?.running && !factory?.timerPresets, JSON.stringify(factory));
check("réglages d'usine : tailles de panneaux effacées", (await stored('tracker.panelSizes')) === null);
check("réglages d'usine : instant des réglages posé", typeof (await stored('tracker.settingsSavedAt')) === 'number');
check("réglages d'usine : profil gardé", (await stored('tracker.runnerProfile'))?.me?.weightKg === 71);
check("réglages d'usine : session gardée", Boolean((await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - START) < 2000)));
check("réglages d'usine : fichier posé à la main gardé", await hasFile('a-moi.txt'));
console.log('reglages/ :', await listDir('reglages'));
check("réglages d'usine : fichier de Léa gardé", await hasFile('reglages/lea.json'));
await openResetZone();
console.log('bandeau des réglages de Léa :', await banner());
console.log('seuil de Course après Réglages :', (await stored('tracker.sportSettings'))?.thresholds?.running ?? '(défaut)');

step('4. Tout supprimer');
console.log('appui long :', await press('Tout supprimer', 1300));
asked = await waitFor(() => dialog(), { timeout: 4000, label: 'confirmation' });
console.log('fenêtre :', asked);
check('tout supprimer : la fenêtre compte la session', Boolean(asked) && asked.includes('Tout supprimer ?') && asked.includes('1 session et sa fiche'), asked);
await shoot('remise-zero-tout');
console.log('Confirmer :', await reloaded(() => clickInDialog('Confirmer'), 12000));
console.log('adresse :', await evaluate('location.pathname'));
const left = await records();
check('tout supprimer : plus aucune fiche', Array.isArray(left) ? left.length === 0 : left === null, JSON.stringify(left?.length));
console.log('racine du dossier :', await listDir(''));
console.log('sessions/ :', await listDir('sessions'));
console.log('reglages/ :', await listDir('reglages'));
check('tout supprimer : fichier de Léa effacé', !(await hasFile('reglages/lea.json')));
check('tout supprimer : fichier posé à la main gardé', await hasFile('a-moi.txt'));
check('tout supprimer : profil effacé', (await stored('tracker.runnerProfile')) === null);
check('tout supprimer : réglages effacés', (await stored('tracker.panelSizes')) === null && (await stored('tracker.sportSettings'))?.thresholds?.running === undefined);
const keys = await evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('tracker.')).sort().join(', ')`);
console.log('clés de l\'appareil après le rechargement :', keys);
check('aucune boîte du navigateur', dialogs.length === 0, dialogs.join(' | '));

await finish('Tout passe.');
