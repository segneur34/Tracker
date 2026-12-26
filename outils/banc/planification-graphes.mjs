// Banc de test : onglet « graphiques » de la planification, « Afficher » et « +carte » (lot 293).
// Usage : node planification-graphes.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (IGN, BRouter, Overpass et tuiles bloqués : l'altitude reste celle du GPX), en Course,
// environ 1 min. Le script :
//  1. charge un GPX synthétique (6 km, une colline, avec altitude, sans heure) comme itinéraire, onglets « général »,
//     « graphiques » et « tracé » ouverts ; « graphiques » juste après « général » ;
//  2. ordinateur (1400×1000) : deux graphes (Altitude, Vitesse prévue), lecture au survol (altitude et pente, vitesse,
//     distance et temps écoulé estimé), repère sur la carte ; repli d'un graphe ; « Superposés » : un seul graphe et la
//     rangée des replis ; double-clic qui zoome, « Tout voir » ; « Afficher » : violet sur la carte, cadré, un second clic
//     l'éteint ; « Voir sur la carte » de la pente, éteint par « Afficher » (une seule surbrillance) ; « Afficher » du
//     profil de « général » ;
//  3. téléphone (390×844, au doigt) : « +carte » sur chaque graphe ; il ouvre la carte en plein écran et les deux
//     graphes dessous, « Afficher » sous la carte, seulement le × sur la carte (ni « Ma position » ni « Précédent ») ; un
//     toucher sur la carte agrandie ne pose aucun point ; double toucher qui zoome ; le retour d'Android
//     (`window.trackerBack`) ferme le plein écran, retire le violet et garde le zoom ; pas de débordement ;
//  4. téléphone tourné (834×375) : « +carte », graphes à droite de la carte, retour ; pas de débordement.
//  5. temps estimé d'après mes sorties (lot 344) : dans Réglages, option grisée sans sortie (« 0 sortie sur 5 »), proposée
//     avec cinq courses importées, choisie ; le temps du même itinéraire suit cette vitesse.
// Verdicts par `check` ; fin par « Tout passe. » ou le nombre d'échecs, code 0 ou 1.
import { connect } from './lib/cdp.mjs';
import { coursesPassees, enveloppeGpx } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node planification-graphes.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go: goRaw, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, check, finish } = await connect({ port, width: 1400, height: 1000, shotDir });
const go = async (path, max) => {
  await goRaw(path, max);
  await waitFor(`Boolean(document.querySelector('.shell-main'))`, { timeout: 5000, every: 50, label: 'premier rendu' });
};

// --- GPX : 6 km vers le nord-est, une colline (100 → 300 → 150 m), un point tous les 20 m, sans heure ---
const R = 6_371_000;
const RAD = Math.PI / 180;
const points = [];
for (let k = 0; k <= 300; k++) {
  const m = k * 20;
  const lat = 43.62 + ((m * Math.SQRT1_2) / R) / RAD;
  const lon = 3.86 + ((m * Math.SQRT1_2) / (R * Math.cos(43.62 * RAD))) / RAD;
  const ele = m < 3000 ? 100 + 200 * Math.sin((Math.PI / 2) * (m / 3000)) : 300 - 150 * Math.sin((Math.PI / 2) * ((m - 3000) / 3000));
  points.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${ele.toFixed(1)}</ele></trkpt>`);
}
const GPX = enveloppeGpx({ nom: 'Colline', type: 'running' }, points);

// --- Sélecteurs ---
/** Bloc de la planification dont le titre commence ainsi. */
const BLOCK = (title) => `([...document.querySelectorAll('.plan-panel .plan-block__head')].find((h) => h.textContent.trim().startsWith(${JSON.stringify(title)}))?.parentElement ?? null)`;
/** Le n-ième graphe d'un bloc, ou du plein écran (`title` = null). */
const CHART = (title, nth) => `((${title === null ? `document.querySelector('.an-map-overlay__charts')` : BLOCK(title)})?.querySelectorAll('.zoom-chart')[${nth}] ?? null)`;
const chartCount = (title) => evaluate(`(${title === null ? `document.querySelector('.an-map-overlay__charts')` : BLOCK(title)})?.querySelectorAll('.zoom-chart').length ?? -1`);
const folds = (title) => evaluate(`[...((${BLOCK(title)})?.querySelectorAll('[data-chart-fold]') ?? [])].map((b) => b.textContent.trim() + (b.getAttribute('aria-expanded') === 'true' ? '' : ' (replié)')).join(' | ')`);
const clickFold = (title, label) => evaluate(`(() => { const b = [...((${BLOCK(title)})?.querySelectorAll('[data-chart-fold]') ?? [])].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
const readouts = (title) => evaluate(`[...((${BLOCK(title)})?.querySelectorAll('[data-chart-readout]') ?? [])].map((r) => r.textContent.trim()).join(' | ')`);
const clickIn = (scope, text) => evaluate(`(() => { const b = [...((${scope})?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return 'absent'; b.click(); return 'ok'; })()`);
const chartButtons = (title, nth) => evaluate(`(() => { const c = ${CHART(title, nth)}; return c ? [...c.querySelectorAll('.zoom-chart__map, .zoom-chart__actions button')].map((b) => b.textContent.trim()).join(' | ') : '(absent)'; })()`);
const clickChartButton = (title, nth, label) => evaluate(`(() => {
  const c = ${CHART(title, nth)};
  const b = c ? [...c.querySelectorAll('.zoom-chart__map, .zoom-chart__actions button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}) : null;
  if (!b) return 'absent'; b.click(); return 'ok';
})()`);
/** Tronçon violet dans une carte (`.plan-map` ou `.an-map-overlay`) : nombre de traits et part de la carte couverte. */
const violet = (where) => evaluate(`(() => {
  const root = document.querySelector(${JSON.stringify(where)});
  const map = root?.querySelector('.leaflet-container');
  const paths = root ? [...root.querySelectorAll('path[stroke="#7b1fa2"]')] : [];
  if (!map || paths.length === 0) return { count: 0, cover: 0 };
  const m = map.getBoundingClientRect();
  const boxes = paths.map((p) => p.getBoundingClientRect());
  const left = Math.min(...boxes.map((b) => b.left)), right = Math.max(...boxes.map((b) => b.right));
  const top = Math.min(...boxes.map((b) => b.top)), bottom = Math.max(...boxes.map((b) => b.bottom));
  return { count: paths.length, cover: Math.round(100 * Math.max((right - left) / m.width, (bottom - top) / m.height)) / 100 };
})()`);
const hoverMarker = () => evaluate(`document.querySelectorAll('.plan-map path[stroke="#1b1f24"]').length`);
const markerCount = () => evaluate(`document.querySelectorAll('.plan-map .plan-marker').length`);
const overflow = () => evaluate(`document.documentElement.scrollWidth > window.innerWidth + 1`);

// --- Gestes ---
const mouseEv = (type, x, y, clickCount = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount });
const plotPoint = (title, nth, fx) => evaluate(`(async () => {
  const c = ${CHART(title, nth)};
  if (!c) return null;
  c.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 300));
  const grid = c.querySelector('.recharts-cartesian-grid') ?? c;
  const r = grid.getBoundingClientRect();
  return { x: r.left + r.width * ${fx}, y: r.top + r.height / 2 };
})()`);
const hover = async (title, nth, fx) => {
  const p = await plotPoint(title, nth, fx);
  if (!p) return 'absent';
  for (let k = 0; k < 4; k++) { await mouseEv('mouseMoved', p.x + k * 6, p.y); await wait(60); }
  await wait(300);
  return 'ok';
};
const doubleClick = async (title, nth, fx) => {
  const p = await plotPoint(title, nth, fx);
  if (!p) return 'absent';
  await mouseEv('mouseMoved', p.x, p.y);
  await mouseEv('mousePressed', p.x, p.y, 1);
  await mouseEv('mouseReleased', p.x, p.y, 1);
  await mouseEv('mousePressed', p.x, p.y, 2);
  await mouseEv('mouseReleased', p.x, p.y, 2);
  await settle({ max: 800 });
  return 'ok';
};
const doubleTap = async (title, nth, fx) => {
  const p = await plotPoint(title, nth, fx);
  if (!p) return 'absent';
  const t0 = Date.now() / 1000;
  for (const [type, dt] of [['touchStart', 0], ['touchEnd', 0.04], ['touchStart', 0.13], ['touchEnd', 0.17]]) {
    await send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x: p.x, y: p.y }] : [], timestamp: t0 + dt });
  }
  await settle({ max: 900 });
  return 'ok';
};
const tap = async (x, y) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(500);
};
const back = () => evaluate(`window.trackerBack ? window.trackerBack() : 'absent'`);

// --- 1. Itinéraire chargé ---
await blockNetwork();
await go('/itineraires', 3000);
await evaluate(`localStorage.setItem('tracker.planning', JSON.stringify({ activityId: 'running' }));
  localStorage.setItem('tracker.sections', JSON.stringify({ planning: { profil: true, graphes: true, trace: true } })); 'ok'`);
await go('/itineraires', 3000);
console.log('chargement du GPX :', await importGpx(GPX, 'colline.gpx', '.plan-actions input[type=file]'));
await waitFor(async () => (await chartCount('Graphiques')) === 2, { timeout: 10_000, label: 'deux graphes' });
await settle({ max: 1500 });

const tabs = await evaluate(`[...document.querySelectorAll('.plan-panel .ui-tab')].map((t) => t.textContent.trim()).join(' | ')`);
console.log('onglets :', tabs);
check('« graphiques » juste après « général »', /^général \| graphiques \| surface/.test(tabs));

// --- 2. Ordinateur ---
check('deux graphes, Séparés', (await chartCount('Graphiques')) === 2);
console.log('replis :', await folds('Graphiques'));
check('replis Altitude et Vitesse prévue', (await folds('Graphiques')) === 'ALTITUDE | VITESSE PRÉVUE' || (await folds('Graphiques')) === 'Altitude | Vitesse prévue');
check('Séparés et Superposés dans la tête du bloc', (await evaluate(`[...((${BLOCK('Graphiques')})?.querySelectorAll('.plan-block__head button') ?? [])].map((b) => b.textContent.trim()).join(' | ')`)).includes('Superposés'));
check('« Voir sur la carte » sous l\'altitude', (await evaluate(`[...((${BLOCK('Graphiques')})?.querySelectorAll('button') ?? [])].some((b) => b.textContent.trim() === 'Voir sur la carte')`)) === true);
await shoot('planif-graphes-ordinateur');

console.log('survol :', await hover('Graphiques', 0, 0.5));
const read = await readouts('Graphiques');
check('lecture de l\'altitude et de la pente', /\d+ m, pente -?\d+ %/.test(read), read);
check('lecture de la vitesse prévue', /\d+[,.]?\d* km\/h|\d+:\d\d \/km|min\/km/.test(read), read);
check('distance et temps écoulé estimé', /km · ≈ (\d+ min|\d+ h \d\d)/.test(read), read);
check('repère du survol sur la carte', (await hoverMarker()) >= 1);
await mouseEv('mouseMoved', 5, 5);

console.log('repli de la vitesse :', await clickFold('Graphiques', 'Vitesse prévue'));
await settle({ max: 600 });
check('un graphe replié : un seul tracé', (await chartCount('Graphiques')) === 1);
console.log('  replis :', await folds('Graphiques'));
await clickFold('Graphiques', 'Vitesse prévue');
await settle({ max: 600 });
check('déplié de nouveau : deux graphes', (await chartCount('Graphiques')) === 2);

console.log('Superposés :', await clickIn(BLOCK('Graphiques'), 'Superposés'));
await settle({ max: 800 });
check('Superposés : un seul graphe', (await chartCount('Graphiques')) === 1);
check('Superposés : rangée des deux replis', (await evaluate(`(${BLOCK('Graphiques')})?.querySelectorAll('.an-chip-row [data-chart-fold]').length ?? 0`)) === 2);
await hover('Graphiques', 0, 0.4);
const overlayRead = await readouts('Graphiques');
check('Superposés : altitude et vitesse lues ensemble', /m, pente/.test(overlayRead) && /km\/h|\/km/.test(overlayRead), overlayRead);
await mouseEv('mouseMoved', 5, 5);
await clickIn(BLOCK('Graphiques'), 'Séparés');
await settle({ max: 800 });

check('« Afficher » sur chaque graphe, non zoomé', (await chartButtons('Graphiques', 0)).includes('Afficher') && (await chartButtons('Graphiques', 1)).includes('Afficher'));
console.log('double-clic :', await doubleClick('Graphiques', 0, 0.3));
check('zoomé : « Tout voir »', (await chartButtons('Graphiques', 0)).includes('Tout voir'), await chartButtons('Graphiques', 0));
console.log('Afficher :', await clickChartButton('Graphiques', 0, 'Afficher'));
await settle({ max: 1500 });
const v1 = await violet('.plan-map');
check('« Afficher » : tronçon violet cadré sur la carte', v1.count >= 1 && v1.cover > 0.45, JSON.stringify(v1));
console.log('Afficher, second clic :', await clickChartButton('Graphiques', 0, 'Afficher'));
await settle({ max: 800 });
check('second clic : violet éteint', (await violet('.plan-map')).count === 0);

console.log('pente sur la carte :', await clickIn(BLOCK('Graphiques'), 'Voir sur la carte'));
await settle({ max: 800 });
check('pente allumée', (await evaluate(`[...((${BLOCK('Graphiques')})?.querySelectorAll('button') ?? [])].some((b) => b.textContent.trim() === 'Masquer de la carte')`)) === true);
await clickChartButton('Graphiques', 0, 'Afficher');
await settle({ max: 1200 });
check('« Afficher » éteint la pente : une seule surbrillance', (await violet('.plan-map')).count >= 1
  && (await evaluate(`[...((${BLOCK('Graphiques')})?.querySelectorAll('button') ?? [])].some((b) => b.textContent.trim() === 'Voir sur la carte')`)) === true);
console.log('pente sur la carte, violet allumé :', await clickIn(BLOCK('Graphiques'), 'Voir sur la carte'));
await settle({ max: 800 });
check('« Voir sur la carte » éteint le violet : une seule surbrillance, dans l\'autre sens', (await violet('.plan-map')).count === 0
  && (await evaluate(`[...((${BLOCK('Graphiques')})?.querySelectorAll('button') ?? [])].some((b) => b.textContent.trim() === 'Masquer de la carte')`)) === true);
check('le zoom du graphe reste', (await chartButtons('Graphiques', 0)).includes('Tout voir'), await chartButtons('Graphiques', 0));
await clickIn(BLOCK('Graphiques'), 'Masquer de la carte');
await settle({ max: 600 });
console.log('Tout voir :', await clickChartButton('Graphiques', 0, 'Tout voir'));
await settle({ max: 800 });
check('« Tout voir » : plus de zoom', !(await chartButtons('Graphiques', 0)).includes('Tout voir'));

check('profil de « général » : « Afficher »', (await chartButtons('Général', 0)).includes('Afficher'), await chartButtons('Général', 0));
await clickChartButton('Général', 0, 'Afficher');
await settle({ max: 1200 });
check('profil : tronçon violet (tout le tracé)', (await violet('.plan-map')).count >= 1);
await clickChartButton('Général', 0, 'Afficher');
await settle({ max: 800 });
check('profil : second clic, violet éteint', (await violet('.plan-map')).count === 0);
check('ordinateur : pas de plein écran', (await evaluate(`document.querySelector('.an-map-overlay') === null`)) === true);

// --- 3. Téléphone ---
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await settle({ max: 1500 });
check('390 px : pas de débordement', (await overflow()) === false);
check('390 px : « +carte » sur chaque graphe', (await chartButtons('Graphiques', 0)) === '+carte' && (await chartButtons('Graphiques', 1)) === '+carte',
  `${await chartButtons('Graphiques', 0)} / ${await chartButtons('Graphiques', 1)}`);
await shoot('planif-graphes-390');
const before = await markerCount();
console.log('+carte :', await clickChartButton('Graphiques', 1, '+carte'));
await settle({ max: 1800 });
const ov = await evaluate(`(() => { const o = document.querySelector('.an-map-overlay'); return o ? JSON.stringify({ charts: o.querySelectorAll('.an-map-overlay__charts .zoom-chart').length, map: Boolean(o.querySelector('.leaflet-container')), boutons: [...o.querySelectorAll(':scope > button, .an-map-overlay__map button')].map((b) => b.textContent.trim()).join(' ') }) : 'null'; })()`);
console.log('  plein écran :', ov);
const ovo = JSON.parse(ov);
check('390 px : carte en plein écran et deux graphes dessous', ovo !== null && ovo.map && ovo.charts === 2);
check('390 px : seulement le × sur la carte agrandie', ovo !== null && ovo.boutons.trim() === '×');
check('390 px : « Afficher » sous la carte agrandie', (await chartButtons(null, 0)).includes('Afficher'), await chartButtons(null, 0));
check('390 px : pas de violet sans zoom', (await violet('.an-map-overlay')).count === 0);
await shoot('planif-plein-390');
const box = await evaluate(`(() => { const r = document.querySelector('.an-map-overlay .leaflet-container')?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
if (box) await tap(box[0], box[1]);
check('390 px : un toucher sur la carte agrandie ne pose aucun point', (await markerCount()) === before && (await evaluate(`document.querySelector('.an-map-overlay') !== null`)) === true);
console.log('double toucher sous la carte :', await doubleTap(null, 0, 0.5));
check('390 px : zoomé sous la carte', (await chartButtons(null, 0)).includes('Tout voir'), await chartButtons(null, 0));
await clickChartButton(null, 0, 'Afficher');
await settle({ max: 1200 });
check('390 px : « Afficher » allume le violet', (await violet('.an-map-overlay')).count >= 1);
console.log('retour d\'Android :', await back());
await settle({ max: 1000 });
check('390 px : le retour ferme le plein écran', (await evaluate(`document.querySelector('.an-map-overlay') === null`)) === true);
check('390 px : violet retiré', (await violet('.plan-map')).count === 0);
check('390 px : zoom gardé', (await chartButtons('Graphiques', 0)).includes('Tout voir'), await chartButtons('Graphiques', 0));
await clickChartButton('Graphiques', 0, 'Tout voir');
await settle({ max: 600 });

// --- 4. Téléphone tourné ---
await send('Emulation.setDeviceMetricsOverride', { width: 834, height: 375, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await settle({ max: 1500 });
check('834×375 : pas de débordement', (await overflow()) === false);
console.log('+carte :', await clickChartButton('Graphiques', 0, '+carte'));
await settle({ max: 1800 });
const side = await evaluate(`(() => {
  const m = document.querySelector('.an-map-overlay__map')?.getBoundingClientRect();
  const c = document.querySelector('.an-map-overlay__charts')?.getBoundingClientRect();
  return m && c ? c.left >= m.right - 2 : null;
})()`);
check('834×375 : graphes à droite de la carte', side === true, String(side));
await shoot('planif-plein-834');
console.log('retour d\'Android :', await back());
await settle({ max: 800 });
check('834×375 : le retour ferme le plein écran', (await evaluate(`document.querySelector('.an-map-overlay') === null`)) === true);

await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.clearDeviceMetricsOverride');

// --- 5. Temps estimé d'après mes sorties (lot 344) ---
/** Temps estimé montré par « général », en minutes. */
const minutes = async () => {
  const text = await waitFor(`[...document.querySelectorAll('.plan-stat strong')].find((s) => s.textContent.startsWith('≈'))?.textContent ?? null`,{ timeout: 8000, label: 'temps estimé' });
  const m = /≈ (?:(\d+) h )?(\d+)/.exec(text ?? '');
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
};
const MENU = `[...document.querySelectorAll('.settings-activity__body select')].find((s) => [...s.options].some((o) => o.value === 'debutant'))`;
/** Réglages, carte Course ouverte sur sa partie « Planification » : l'option « D'après mes sorties ». */
const optionSorties = async () => {
  await go('/parametres', 3000);
  await evaluate(`(async () => {
    const pause = () => new Promise((r) => setTimeout(r, 300));
    if (!document.querySelector('.settings-activities')) [...document.querySelectorAll('strong[role=button]')].find((x) => x.textContent.trim() === 'Activités')?.click();
    await pause();
    document.querySelectorAll('.settings-activities__family-toggle[aria-expanded="false"]').forEach((b) => b.click());
    await pause();
    const carte = [...document.querySelectorAll('.settings-activity__toggle')].find((x) => x.querySelector('.settings-activity__name')?.textContent.trim() === 'Course');
    if (carte?.getAttribute('aria-expanded') === 'false') carte.click();
    await pause();
    [...document.querySelectorAll('.settings-part__toggle')].find((b) => b.textContent.trim() === 'Planification' && b.getAttribute('aria-expanded') === 'false')?.click();
    await pause();
    return 'ok';
  })()`);
  return evaluate(`(() => { const o = [...(${MENU}?.options ?? [])].find((x) => x.value === 'sorties'); return o ? { texte: o.textContent, grisee: o.disabled } : null; })()`);
};
await go('/itineraires', 4000);
const avant = await minutes();
const vide = await optionSorties();
check('Réglages, sans sortie : « D\'après mes sorties » grisée, avec sa raison', vide?.grisee === true && vide.texte === "D'après mes sorties · 0 sortie sur 5", JSON.stringify(vide));
await go('/course', 3000);
for (const c of coursesPassees()) {
  await importGpx(c.gpx, c.nom);
  await waitFor(async () => (await records()).some((r) => Math.abs((r.summary?.startMs ?? 0) - c.debutMs) < 2000), { timeout: 6000, label: c.nom });
}
await settle({ max: 2000 });
const pleine = await optionSorties();
console.log('option :', pleine?.texte);
// 2 400 m et 48 m de D+ à 3,3 m/s : 14,3 km/h en km-effort, un peu moins une fois le dénivelé lissé.
const kmh = Number((/· (\d+(?:,\d+)?) km\/h/.exec(pleine?.texte ?? '')?.[1] ?? '0').replace(',', '.'));
check('Réglages, cinq sorties : proposée, à leur vitesse', pleine?.grisee === false && kmh >= 13.5 && kmh <= 14.5, JSON.stringify(pleine));
await evaluate(`(() => { const s = ${MENU}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'sorties'); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
await wait(500);
check('Réglages : le choix est rangé', await evaluate(`JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}').paceLevels?.running === 'sorties'`));
await go('/itineraires', 4000);
const apres = await minutes();
console.log(`temps estimé : ${avant} min au niveau moyen, ${apres} min d'après les sorties`);
check('Planifier : le même itinéraire à cette vitesse au lieu de 10 km/h', avant !== null && apres !== null && Math.abs(apres - (avant * 10) / kmh) <= 1.5, `${avant} puis ${apres}`);
await finish();
