// Banc de test : altitude de l'IGN des sessions course et vélo (§10, point 84).
// Usage : node altitude.mjs <port> <dossier de travail, chemin Windows> [<dossier des captures>]
// Sur un profil neuf, sans réseau : l'IGN est simulée (lib/ign.mjs, collines de 100 m, lot 337). Le script :
//  1. écrit une course synthétique au nord de Montpellier (3 m/s, 1 Hz, 20 min), altitude GPS plate et
//     bruitée ; l'importe : D+ de la liste au GPS, nul (le bruit ne compte pas) ;
//  2. l'ouvre : une requête à l'IGN, altitude rangée dans la fiche, légende « Source : IGN », D+ des collines à 5 %
//     près (200 m), le même dans le résumé ; recharge : aucune nouvelle requête ;
//  3. passe la session au GPS dans ses réglages, puis revient à l'IGN : D+ et liste suivent ;
//  4. règle un point tous les 20 m dans Réglages : l'altitude est redemandée à la réouverture, même D+.
// Relevé, puis verdicts ; fin par « Tout passe. » ou le nombre d'échecs, code 0 ou 1.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';
import { montee, simulateIgn } from './lib/ign.mjs';
import { ONGLETS } from './lib/onglets.mjs';

const [port, workDir, shotDir] = process.argv.slice(2);
if (!port || !workDir) {
  console.error('Usage : node altitude.mjs <port> <dossier de travail> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importFiles, shoot, onMessage, check, finish, logs } = await connect({ port, width: 1400, height: 1000, shotDir });
const ign = await simulateIgn({ send, onMessage });
await blockNetwork(BLOCKED_URLS.filter((u) => !u.includes('geopf')));
/** Dénivelé positif lu dans un texte (« Dénivelé +200 / -100 m », « D+ 200 m »), en mètres ; NaN s'il n'y en a pas. */
const metersIn = (text) => Number(/\+\s*(\d+)/.exec(text ?? '')?.[1] ?? 'NaN');

const clickButton = (text) => evaluate(`(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
  if (!b) return 'absent'; b.click(); return 'ok';
})()`);
/** Choisit `value` dans la liste qui suit le libellé `label` (texte du `label` ou de la ligne de réglage). */
const chooseIn = (label, value) => evaluate(`(() => {
  const holder = [...document.querySelectorAll('label, .settings-row')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)}) && x.querySelector('select'));
  if (!holder) return 'absent';
  const s = holder.querySelector('select');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)});
  s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok';
})()`);
/** Ouvre l'onglet réglages de l'analyse, s'il ne l'est pas déjà (son état est mémorisé). */
const openSettingsTab = async () => {
  const already = await evaluate(`[...document.querySelectorAll('label')].some((x) => x.textContent.trim().startsWith('Altitude') && x.querySelector('select'))`);
  return already ? 'déjà ouvert' : clickButton('réglages');
};
const readOpfs = (path) => evaluate(`(async () => {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker');
  const parts = ${JSON.stringify(path)}.split('/');
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
  return await (await (await dir.getFileHandle(parts[parts.length - 1])).getFile()).text();
})()`);
const listOpfs = (path) => evaluate(`(async () => {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker');
  for (const p of ${JSON.stringify(path)}.split('/')) dir = await dir.getDirectoryHandle(p);
  const names = []; for await (const [name] of dir.entries()) names.push(name); return names.sort();
})()`);
/** Ligne de la source de l'altitude, sous le graphe d'altitude. */
const sourceLine = () => evaluate(`[...document.querySelectorAll('span')].map((x) => x.textContent).find((t) => /^Altitude (du terrain|du GPS|enregistrée)/.test(t)) ?? '(aucune)'`);
const elevationStat = () => evaluate(`[...document.querySelectorAll('.an-sheet__stat')].map((x) => x.innerText.replace(/\\n/g, ' ')).find((t) => t.startsWith('Dénivelé')) ?? '(aucun)'`);
const listGain = () => evaluate(`document.body.innerText.match(/D\\+ \\d+ m/)?.[0] ?? '(aucun)'`);
const waitSource = async (pattern) => {
  for (let k = 0; k < 60; k++) {
    if (pattern.test(await sourceLine())) return;
    await wait(500);
  }
};

await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
// 1. Course synthétique vers le nord, sur les collines simulées : 3 600 m, une montée, une descente, une montée.
const SPEED = 3;
const t0 = Date.UTC(2026, 9, 7, 8, 0, 0);
const start = [43.655, 3.8];
const fixes = [];
for (let k = 0; k <= 1200; k++) {
  const north = (SPEED * k) / 111_195;
  const noise = 1.5 * Math.sin(k / 7) + Math.sin(k * 1.3);
  fixes.push([start[0] + north, start[1], 150 + noise]);
}
const runPath = join(workDir, 'course-altitude.gpx');
writeFileSync(runPath, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Course altitude</name><type>running</type><trkseg>\n${
  fixes.map(([lat, lon, ele], k) => `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${ele.toFixed(1)}</ele><time>${new Date(t0 + k * 1000).toISOString()}</time></trkpt>`).join('\n')
}\n</trkseg></trk></gpx>\n`);
console.log(`course synthétique : ${fixes.length} points à ${SPEED} m/s`);
await go('/course');
// Onglet « graphiques », où se lit la source de l'altitude, et partie « Onglet analyse » des activités dans Réglages.
await evaluate(`localStorage.setItem('tracker.sections', JSON.stringify({ running: { general: true, graphiques: true }, 'settings-activity-parts': { analyse: true } })); 'ok'`);
await importFiles(runPath, 'input[type=file][accept*=".gpx"][multiple]');
const gpxName = await waitFor(async () => (await listOpfs('sessions'))?.find((n) => n.endsWith('.gpx')), { timeout: 6000, label: 'fiche course' });
await settle({ max: 1500, label: 'import course' });
const recordPath = `sessions/${gpxName.replace(/\.gpx$/, '.json')}`;
const expectedGain = montee(SPEED * 1200);
const near = (m) => Math.abs(m - expectedGain) <= expectedGain * 0.05;
const importedGain = JSON.parse(await readOpfs(recordPath)).summary.elevationGainM;
console.log('rangée :', gpxName, '| liste :', await listGain(), '| D+ du résumé', importedGain?.toFixed(1), '| requêtes IGN', ign.requests());
check('au GPS, plat et bruité : aucun dénivelé', importedGain === 0, importedGain);
check('à l\'import, l\'IGN n\'est pas interrogée', ign.requests() === 0, ign.requests());

// 2. Ouverture : altitude demandée, rangée, puis relue sans requête.
await go(`/course/analyse?session=${encodeURIComponent(gpxName)}`, 1500);
console.log('pendant :', await sourceLine());
await waitSource(/IGN\.$|hors|Réessayez|réseau/);
const terrainStat = await elevationStat();
console.log('après :', await sourceLine(), '| dénivelé', terrainStat, '| requêtes IGN', ign.requests());
check(`à l'IGN : le D+ des collines (${expectedGain} m) à 5 % près`, near(metersIn(terrainStat)), terrainStat);
check('une seule requête, source « IGN » dite sous le graphe', ign.requests() === 1 && /Source : IGN\.$/.test(await sourceLine()), `${ign.requests()} ; ${await sourceLine()}`);
await shoot('altitude-ign');
await waitFor(async () => JSON.parse(await readOpfs(recordPath)).terrainElevation, { timeout: 1500, label: 'altitude rangée' });
const record = JSON.parse(await readOpfs(recordPath));
const terrain = record.terrainElevation;
console.log('fiche :', terrain
  ? `${terrain.source}, ${terrain.resource}, pas ${terrain.stepM} m, ${terrain.t.length} échantillons, ${terrain.z.filter((z) => z === null).length} hors couverture, de ${Math.min(...terrain.z)} à ${Math.max(...terrain.z)} m`
  : 'sans altitude', '| D+ du résumé', record.summary.elevationGainM?.toFixed(1));
check('le résumé de la fiche dit le D+ de l\'analyse', Math.round(record.summary.elevationGainM ?? NaN) === metersIn(terrainStat), `${record.summary.elevationGainM} ; ${terrainStat}`);
await go(`/course/analyse?session=${encodeURIComponent(gpxName)}`, 4000);
console.log('rechargée :', await sourceLine(), '| dénivelé', await elevationStat(), '| requêtes IGN', ign.requests());
check('rechargée : même D+, sans nouvelle requête', (await elevationStat()) === terrainStat && ign.requests() === 1, `${await elevationStat()} ; ${ign.requests()}`);

// 3. Retour au GPS, puis à l'IGN, depuis les réglages de la session.
console.log('onglet réglages :', await openSettingsTab());
await wait(500);
console.log('GPS :', await chooseIn('Altitude', 'gps'));
await settle({ max: 2000 });
await waitFor(async () => JSON.parse(await readOpfs(recordPath)).elevationSource !== undefined, { timeout: 2000, label: 'fiche au GPS' });
console.log('au GPS :', await sourceLine(), '| dénivelé', await elevationStat(), '| fiche', JSON.parse(await readOpfs(recordPath)).elevationSource ?? '(IGN)');
check('au GPS : aucun dénivelé dans l\'analyse', metersIn(await elevationStat()) === 0, await elevationStat());
await go('/course', 3000);
console.log('liste au GPS :', await listGain());
await go(`/course/analyse?session=${encodeURIComponent(gpxName)}`, 3000);
await openSettingsTab();
await wait(500);
console.log('IGN :', await chooseIn('Altitude', 'ign'));
await settle({ max: 2000 });
await waitFor(async () => JSON.parse(await readOpfs(recordPath)).elevationSource === undefined, { timeout: 2000, label: 'fiche IGN' });
console.log('à l\'IGN :', await sourceLine(), '| dénivelé', await elevationStat(), '| fiche', JSON.parse(await readOpfs(recordPath)).elevationSource ?? '(IGN)', '| requêtes IGN', ign.requests());
check('de retour à l\'IGN : le même D+, sans nouvelle requête', (await elevationStat()) === terrainStat && ign.requests() === 1, `${await elevationStat()} ; ${ign.requests()}`);
await go('/course', 3000);
console.log('liste à l\'IGN :', await listGain());
check('la liste suit', metersIn(await listGain()) === metersIn(terrainStat), await listGain());

// 4. Un point tous les 20 m, réglé pour l'activité : redemandée à la réouverture.
await go('/parametres', 2500);
await waitFor(`[...document.querySelectorAll('strong[role=button]')].some((x) => x.textContent.trim() === 'Activités')`, { label: 'panneau Activités' });
console.log('panneau Activités :', await evaluate(`(() => { const t = [...document.querySelectorAll('strong[role=button]')].find((x) => x.textContent.trim() === 'Activités'); if (!t) return 'absent'; if (!document.querySelector('.settings-activities')) t.click(); return 'ok'; })()`));
await wait(500);
// Familles repliées depuis le lot 2 des demandes du 15/10 : toutes ouvertes.
await evaluate(`document.querySelectorAll('.settings-activities__family-toggle[aria-expanded="false"]').forEach((b) => b.click()); 'ok'`);
await wait(300);
console.log('carte Course :', await evaluate(`(() => { const b = [...document.querySelectorAll('.settings-activity__toggle')].find((x) => x.textContent.includes('Course')); if (!b) return 'absent'; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return 'ok'; })()`));
await wait(500);
console.log('20 m :', await chooseIn('Altitude IGN', '20'));
await wait(500);
await go(`/course/analyse?session=${encodeURIComponent(gpxName)}`, 1500);
await waitSource(/IGN\.$|hors|Réessayez|réseau/);
await waitFor(async () => JSON.parse(await readOpfs(recordPath)).terrainElevation?.stepM === 20, { timeout: 1500, label: 'altitude a 20 m rangée' });
const record20 = JSON.parse(await readOpfs(recordPath));
console.log('à 20 m :', await sourceLine(), '| dénivelé', await elevationStat(), '| requêtes IGN', ign.requests(),
  '| fiche', record20.terrainElevation ? `pas ${record20.terrainElevation.stepM} m, ${record20.terrainElevation.t.length} échantillons` : 'sans altitude');
check('un point tous les 20 m : redemandée, D+ des collines à 5 % près', ign.requests() === 2 && near(metersIn(await elevationStat())), `${await elevationStat()} ; ${ign.requests()}`);

console.log(logs.length ? `console :\n${logs.join('\n')}` : 'console : aucune erreur');
await finish();
