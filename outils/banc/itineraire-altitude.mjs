// Banc de test : l'altitude d'un GPX entré par la page Itinéraires, demandée à l'IGN en l'ouvrant dans Planifier (lot 337).
// Usage : node itineraire-altitude.mjs <port> <dossier de travail, chemin Windows>
// Sur un profil neuf, sans réseau : l'IGN est simulée (lib/ign.mjs, collines de 100 m). Le script :
//  1. écrit deux itinéraires sans heure (3 600 m vers le nord, altitude plate et bruitée) et importe le premier par la page
//     Itinéraires : l'IGN n'est pas interrogée ;
//  2. l'ouvre dans Planifier : une requête, « Altitude IGN. », D+ des collines à 5 % près ; rien d'écrit dans la fiche ;
//     « Partir » possible, « Enregistrer les modifications » aussi ; quitter ne pose aucune question ;
//  3. le rouvre et l'enregistre : la fiche garde la source de l'altitude ; rouvert encore : même D+, sans requête, et plus
//     rien à enregistrer ;
//  4. service coupé : le second s'ouvre, « l'IGN n'a pas répondu », « Partir » possible, rien à enregistrer ; service
//     revenu : la réouverture redemande l'altitude.
// Verdicts ; fin par « Tout passe. » ou le nombre d'échecs, code 0 ou 1.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';
import { montee, simulateIgn } from './lib/ign.mjs';

const [port, workDir] = process.argv.slice(2);
if (!port || !workDir) {
  console.error('Usage : node itineraire-altitude.mjs <port> <dossier de travail>');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go, settle, waitFor, blockNetwork, importFiles, clickText, onMessage, check, finish, logs } = await connect({ port, width: 1400, height: 1000 });
const ign = await simulateIgn({ send, onMessage });
await blockNetwork(BLOCKED_URLS.filter((u) => !u.includes('geopf')));

// --- Itinéraires synthétiques : un point tous les 5 m ---
const LENGTH_M = 3600;
const gpxOf = (name, lon) => {
  const pts = [];
  for (let x = 0; x <= LENGTH_M; x += 5) {
    const ele = 150 + 1.5 * Math.sin(x / 35) + Math.sin(x * 0.26);
    pts.push(`<trkpt lat="${(43.655 + x / 111_195).toFixed(7)}" lon="${lon}"><ele>${ele.toFixed(1)}</ele></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><type>running</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
};

/** Fiches des itinéraires rangés : `[base, fiche]`. */
const routes = () => evaluate(`(async () => { try {
  const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('itineraires');
  const out = [];
  for await (const [name, handle] of dir.entries()) if (name.endsWith('.json')) out.push([name.slice(0, -5), JSON.parse(await (await handle.getFile()).text())]);
  return out;
} catch { return []; } })()`);
const importRoute = async (name, lon) => {
  const path = join(workDir, `${name.toLowerCase()}.gpx`);
  writeFileSync(path, gpxOf(name, lon));
  const before = (await routes()).map(([base]) => base);
  await go('/itineraires/liste', 2500);
  await waitFor(`Boolean(document.querySelector('input[type=file][accept=".gpx"]'))`, { timeout: 8000, label: 'import possible' });
  await importFiles(path, 'input[type=file][accept=".gpx"]');
  return waitFor(async () => (await routes()).find(([base]) => !before.includes(base))?.[0], { timeout: 8000, label: `${name} rangé` });
};
const recordOf = async (base) => (await routes()).find(([b]) => b === base)?.[1];
const pageHas = (text) => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
/** Ouvre un itinéraire dans Planifier et attend le texte de la source de son altitude. */
const open = async (base, text) => {
  await go(`/itineraires?itineraire=${encodeURIComponent(base)}`, 3000);
  await waitFor(() => pageHas(text), { timeout: 8000, label: text });
  await settle({ max: 800 });
};
const gain = async () => Number((await evaluate(`[...document.querySelectorAll('.plan-stat')].find((x) => x.querySelector('span')?.textContent === 'D+')?.querySelector('strong')?.textContent ?? ''`)).replace(/\D/g, ''));
/** 'actif', 'grisé' ou 'absent'. */
const buttonState = (text) => evaluate(`(() => {
  const b = [...document.querySelectorAll('.plan-actions button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)});
  return !b ? 'absent' : b.disabled ? 'grisé' : 'actif';
})()`);
const SAVE = 'Enregistrer les modifications';
const expected = montee(LENGTH_M);
const near = (m) => Math.abs(m - expected) <= expected * 0.05;

// 1. Import par la page Itinéraires. Les onglets « général » et « enregistrer » de Planifier sont ouverts d'office.
await go('/accueil', 2500);
await evaluate(`localStorage.setItem('tracker.sections', JSON.stringify({ planning: { profil: true, ranger: true } })); 'ok'`);
const first = await importRoute('Collines', '3.8000000');
check('importé par la page Itinéraires, sans demande à l\'IGN', Boolean(first) && ign.requests() === 0, `${first} ; ${ign.requests()}`);

// 2. Ouvert dans Planifier.
await open(first, 'Altitude IGN.');
const opened = await gain();
console.log('ouvert : D+', opened, 'm | requêtes IGN', ign.requests());
check('ouvert : altitude de l\'IGN, une requête', (await pageHas('Altitude IGN.')) && ign.requests() === 1, ign.requests());
check(`D+ des collines (${expected} m) à 5 % près`, near(opened), opened);
check('rien d\'écrit dans la fiche sans « Enregistrer »', (await recordOf(first)).importedElevation === undefined, (await recordOf(first)).importedElevation);
check('« Partir » possible : pas compté comme modifié', (await buttonState('Partir')) === 'actif', await buttonState('Partir'));
check('« Enregistrer les modifications » possible', (await buttonState(SAVE)) === 'actif', await buttonState(SAVE));
await evaluate(`document.querySelector('.shell-brand')?.click(); 'ok'`);
await settle({ max: 1500 });
check('quitter ne pose aucune question', (await evaluate('location.pathname')) === '/' && !(await pageHas('Itinéraire pas enregistré')), await evaluate('location.pathname'));

// 3. Rouvert, enregistré, rouvert.
await open(first, 'Altitude IGN.');
check('pas enregistré : redemandée à la réouverture', ign.requests() === 2, ign.requests());
check(SAVE, (await clickText(SAVE)) === 'ok');
await waitFor(async () => (await recordOf(first))?.importedElevation === 'ign', { timeout: 5000, label: 'source rangée' });
check('la fiche garde la source de l\'altitude', (await recordOf(first)).importedElevation === 'ign', (await recordOf(first)).importedElevation);
await open(first, 'Altitude IGN.');
const again = await gain();
console.log('enregistré, rouvert : D+', again, 'm | requêtes IGN', ign.requests());
check('rouvert : altitude gardée, sans requête', ign.requests() === 2 && near(again), `${again} ; ${ign.requests()}`);
check('rouvert : plus rien à enregistrer', (await buttonState(SAVE)) === 'grisé' && (await buttonState('Partir')) === 'actif', `${await buttonState(SAVE)} ; ${await buttonState('Partir')}`);

// 4. Service coupé, puis revenu.
const second = await importRoute('Panne', '3.8100000');
ign.mode = 'panne';
await open(second, "l'IGN n'a pas répondu");
console.log('service coupé : D+', await gain(), 'm');
check('service coupé : dit, altitude du GPS gardée', (await pageHas("l'IGN n'a pas répondu")) && (await gain()) < 20, await gain());
check('service coupé : « Partir » possible, rien à enregistrer', (await buttonState('Partir')) === 'actif' && (await buttonState(SAVE)) === 'grisé', `${await buttonState('Partir')} ; ${await buttonState(SAVE)}`);
ign.mode = 'ok';
await open(second, 'Altitude IGN.');
check('service revenu : redemandée à la réouverture', near(await gain()), await gain());

console.log(logs.length ? `console :\n${logs.join('\n')}` : 'console : aucune erreur');
await finish();
