// Banc de test : test de VO2max de l'Entraînement (lot 263b), demi-Cooper (6 min) ou Cooper (12 min).
// Usage : node test-vo2.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau ; environ 1 min 30, moins avec `TEMPS=10` (horloge de la page accélérée). Le script vérifie :
//  1. la liste des tests sous les séances de « Fractionné et tests » (tuile « VO2 max »), la page du protocole (déroulé,
//     bips, réglages, pas de graphique) ; l'échauffement réglé à 3 min, retenu ; la durée de l'effort, 6 min par défaut ;
//  2. « Lancer » : Enregistrer ouvert prêt (Entraînement › Tests › VO2 max), la carte du test avec sa durée (6 ou 12 min) ;
//  3. rejeu ×10 d'une course synthétique plate avec FC (échauffement de 3 min à 9 km/h, 6 min à 15 km/h, marche) :
//     la carte suit « Échauffement », « Effort · minute n sur 6 », « Test fini » ; la suite des signaux « [test] » est
//     celle de `stepFitnessTest` rejoué dans la page (début, départ, 5 minutes, fin de l'effort) ; les « [bips] » sont ceux
//     de leurs motifs ; l'arrêt range le test dans la fiche et ouvre l'analyse ;
//  4. l'onglet « test » : VO2 max 52,5 (1500 m en 6 min, 3,5 × 15 km/h), la distance, rien de vallonné ; la ligne de la
//     bibliothèque ; la ligne « Niveau » du Profil, dépliée : « d'après le test demi-Cooper du … , 15xx m en 6 min » ;
//  5. à 390 × 844 et à 320 px : les pages sans débordement.
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { connect } from './lib/cdp.mjs';
import { join } from 'node:path';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node test-vo2.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go, settle, waitFor, wait, vwait, blockNetwork, importFiles, shoot, close, logs, onMessage } = await connect({ port, width: 1400, height: 1000, shotDir });
/** Heure de la page (accélérée par `TEMPS`, lib/horloge.mjs), en ms. */
const pageNow = () => evaluate('Date.now()');
const sounds = [];
onMessage((msg) => {
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = msg.params.args.map((a) => a.value ?? a.description).join(' ');
    if (msg.params.type === 'debug' && /^\[(bips|compteur|test)\]/.test(text)) sounds.push(text);
  }
  if (msg.method === 'Page.javascriptDialogOpening') console.log(`  (dialogue accepté : ${msg.params.message.slice(0, 90)})`);
});
const clickText = (text, selector = 'button') => evaluate(`(() => {
  const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
  const b = all.find((x) => x.textContent.trim() === ${JSON.stringify(text)}) ?? all.find((x) => x.textContent.includes(${JSON.stringify(text)}));
  if (!b) return 'absent'; if (b.disabled) return 'désactivé'; b.click(); return 'ok';
})()`);
const overflow = () => evaluate('document.documentElement.scrollWidth - window.innerWidth');
// Sélecteur passé par JSON.stringify : un libellé à apostrophe (« Durée de l'effort ») ne casse pas la chaîne.
const segmented = (label) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(`.ui-segmented[aria-label=${JSON.stringify(label)}] [role=radio][aria-checked=true]`)}); return r ? r.textContent : '(absent)'; })()`);
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ` : ${detail}` : ''}`);
};

await blockNetwork(['https://*']);

// --- 1. Liste, protocole ---
await go('/fractionne');
console.log('tuile Fractionné et tests :', await clickText('Fractionné et tests', '.train-tile'));
await wait(800);
const tests = await evaluate(`[...document.querySelectorAll('.train-hub[aria-label="Tests"] .ui-subtitle')].map((n) => n.textContent).join(', ')`);
check('liste des tests : VO2 max après FC max', tests === 'FC max, VO2 max, FC repos, FC de nuit', tests);
console.log('VO2 max :', await clickText('VO2 max', '.train-tile'));
await wait(1200);
check('page du protocole', (await evaluate('location.pathname')) === '/fractionne/tests/vo2max', await evaluate('location.pathname'));
const page = await evaluate('document.querySelector(".ui-page").innerText');
check('déroulé : échauffement de 8 min, effort de 6 ou 12 min', /Échauffement, 8 min/.test(page) && /Effort, 6 min \(demi-Cooper\) ou 12 min \(Cooper\)/.test(page), page.slice(0, 300));
check('les bips : long au départ, court à chaque minute, fin', /1 long\s*départ de l'effort/.test(page) && /1 court\s*chaque minute d'effort/.test(page)
  && /court, long, long double\s*fin de l'effort/.test(page), '');
check('terrain plat, ceinture facultative ; consignes de sécurité fermées', /Piste ou route plate/.test(page) && /Ceinture cardio facultative/.test(page) && !/Effort maximal/.test(page), '');
console.log('« ! » :', await evaluate(`(() => { const b = document.querySelector('button.safety__button[aria-label="Consignes de sécurité"]'); if (!b) return 'absent'; b.click(); return 'ok'; })()`));
await wait(200);
check('« ! » : les consignes se déplient, en bref', /Effort maximal/.test(await evaluate('document.querySelector(".ui-page").innerText')), '');
check('pas de graphique', !(await evaluate(`!!document.querySelector('.fit-plan')`)), '');
await shoot('vo2-protocole');
const pick = (label, value) => evaluate(`(() => {
  const l = [...document.querySelectorAll('.fit-settings__row')].find((r) => r.textContent.includes(${JSON.stringify(label)}));
  const s = l?.querySelector('select'); if (!s) return 'absent';
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(String(value))});
  s.dispatchEvent(new Event('change', { bubbles: true })); return s.value;
})()`);
const storedTests = () => evaluate(`JSON.stringify(JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}').fitnessTests ?? null)`);
console.log('effort 12 min :', await pick("Durée de l'effort", 720));
await wait(300);
check('effort de 12 min retenu', (await storedTests()) === '{"vo2max":{"effortS":720}}', await storedTests());
console.log('effort 6 min :', await pick("Durée de l'effort", 360));
await wait(300);
check('6 min, la valeur par défaut, pas écrite', (await storedTests()) === '{}', await storedTests());
console.log('échauffement 3 min :', await pick('Échauffement', 180));
await wait(300);
check('échauffement retenu dans les réglages', (await storedTests()) === '{"vo2max":{"warmupS":180}}', await storedTests());
await go('/fractionne/tests/vo2max');
check('après rechargement, 3 min', /Échauffement, 3 min/.test(await evaluate('document.querySelector(".ui-page").innerText')), '');

// --- 2. « Lancer » ---
console.log('lancer :', await clickText('Lancer'));
await wait(1200);
check('Enregistrer, activité et test demandés', (await evaluate('location.pathname + location.search')) === '/enregistrer?activite=run-test&test=vo2max',
  await evaluate('location.pathname + location.search'));
check('Entraînement › Tests › VO2 max', (await segmented('Famille')) === 'Entraînement' && (await segmented('Type')) === 'Tests' && (await segmented('Test')) === 'VO2 max',
  `${await segmented('Famille')} / ${await segmented('Type')} / ${await segmented('Test')}`);
const cardText = () => evaluate(`[...document.querySelectorAll('.ivl-live')].map((n) => n.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
check('carte du test au repos : 6 min, demi-Cooper', (await segmented("Durée de l'effort")) === '6 min'
  && /Échauffement 3 min, FC de 130 à 155 bpm Puis 6 min à fond \(demi-Cooper\)/.test(await cardText()), await cardText());
console.log('12 min sur la carte :', await clickText('12 min', `.ui-segmented[aria-label="Durée de l'effort"] [role=radio]`));
await wait(300);
check('la carte change la durée, retenue', /Puis 12 min à fond \(Cooper\)/.test(await cardText()) && (await storedTests()) === '{"vo2max":{"warmupS":180,"effortS":720}}',
  await storedTests());
console.log('6 min sur la carte :', await clickText('6 min', `.ui-segmented[aria-label="Durée de l'effort"] [role=radio]`));
await wait(300);
check('lien vers le protocole', (await evaluate(`[...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/fractionne/tests/vo2max')`)) === true);
await shoot('vo2-enregistrer');

// --- 3. Rejeu ---
// Échauffement de 3 min à 2,5 m/s, FC 140 (zones 2 à 3 : 130 à 155 à 35 ans) ; effort à 4,17 m/s (15 km/h) pendant 6 min,
// FC qui monte à 180 ; puis 1 min de marche. Plat : pas d'altitude.
const T0 = (await pageNow()) - 3 * 3600_000;
const LAT = 43.7;
const M_PER_DEG_LON = (Math.PI / 180) * 6371e3 * Math.cos((LAT * Math.PI) / 180);
const speedAt = (t) => (t < 180 ? 2.5 : t < 540 ? 15 / 3.6 : 1.2);
const hrAt = (t) => (t < 60 ? 80 + t : t < 180 ? 140 : t < 540 ? 140 + ((180 - 140) * (t - 180)) / 360 : 180 - (t - 540) / 2);
let meters = 0;
const pts = [];
for (let t = 0; t <= 600; t++) {
  const v = Number(speedAt(t).toFixed(2));
  if (t > 0) meters += v;
  pts.push(`<trkpt lat="${LAT}" lon="${(3.85 + meters / M_PER_DEG_LON).toFixed(7)}"><time>${new Date(T0 + t * 1000).toISOString()}</time>`
    + `<extensions><speed>${v}</speed><gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(hrAt(t))}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`);
}
const replayPath = join(tmpdir(), 'banc-test-vo2.gpx');
writeFileSync(replayPath, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" `
  + `xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Rejeu</name><type>run-test</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`);
// « Arrêter » se tient : appui, attente, puis relâcher.
const holdStop = async () => {
  const down = await evaluate(`(() => { const b = [...document.querySelectorAll('button.ui-btn--danger')].find((x) => x.textContent.includes('Arrêter') && !x.disabled); if (!b) return 'absent'; window.__stopButton = b; b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); return 'ok'; })()`);
  if (down !== 'ok') return down;
  await vwait(2300);
  return evaluate(`(() => { const b = window.__stopButton; b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' })); b.click(); return 'ok'; })()`);
};
await go('/enregistrer?activite=run-test&test=vo2max');
await evaluate(`[...document.querySelectorAll('input[type=radio]')][1].click(); 'ok'`);
await wait(300);
await importFiles(replayPath, 'input[type=file][accept*=".gpx"]');
await wait(800);
await evaluate(`(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '600')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '10'); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
sounds.length = 0;
console.log('démarrer :', await clickText('Démarrer'));
const phasesSeen = new Set();
const started = await pageNow();
let effortSeen = false;
// Une lecture par seconde de la page, 75 s de la page au plus.
while ((await pageNow()) - started < 75_000) {
  await vwait(1000);
  const text = await cardText();
  const phase = /Échauffement|Effort · minute \d+ sur 6|Test fini/.exec(text)?.[0];
  if (phase) phasesSeen.add(phase.replace(/minute \d+/, 'minute'));
  if (/Échauffement/.test(text) && !(await evaluate(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Partir maintenant')`))) {
    check('« Partir maintenant » pendant l’échauffement', false, text);
  }
  if (!effortSeen && /Effort · minute 3 sur 6/.test(text)) {
    effortSeen = true;
    check('carte pendant l’effort : décompte, distance, vitesse, FC', /\d+:\d\d/.test(text) && /\d+ m · 15[.,]0 km\/h · FC \d+ bpm/.test(text), text);
    await shoot('vo2-direct');
  }
  if (/Test fini/.test(text)) break;
}
check('la carte passe par toutes les phases', ['Échauffement', 'Effort · minute sur 6', 'Test fini'].every((p) => phasesSeen.has(p)), [...phasesSeen].join(', '));
console.log('arrêter :', await holdStop());
await vwait(2500);
const logged = sounds.filter((x) => x.startsWith('[test]')).map((x) => { const m = /^\[test\] (\w+) à (\d+)/.exec(x); return [m[1], Number(m[2])]; });
// Le calcul pur rejoué dans la page, sur les positions du fichier telles que l'enregistreur les reçoit (arrondies).
const pure = await evaluate(`(async () => {
  const { parseGpx } = await import('/src/core/gpxParser.ts');
  const { fixesFromRawPoints, roundFix } = await import('/src/recording/session.ts');
  const ft = await import('/src/recording/fitnessTest.ts');
  const { TEST_SIGNAL_TONES } = await import('/src/recording/signalTones.ts');
  const { getSportProfile } = await import('/src/core/sportProfiles.ts');
  const fixes = fixesFromRawPoints(parseGpx(${JSON.stringify(readFileSync(replayPath, 'utf8'))}).rawPoints).map(roundFix);
  const protocol = ft.FITNESS_TESTS.vo2max;
  let state = ft.startFitnessTest(ft.resolveFitnessTestParams(protocol, ft.sanitizeFitnessTestSettings({ warmupS: 180 }, protocol),
    { athlete: { hrMax: null, hrRest: null }, age: null, zoneModel: getSportProfile('run-test').heartRate.zoneModel, offsetBpm: 0 }));
  const out = [];
  for (const f of fixes) {
    const step = ft.stepFitnessTest(state, { timeMs: f.timeMs, speedMs: f.speedMs, hrBpm: f.heartRateBpm });
    state = step.state;
    if (step.signal) out.push([step.signal, f.timeMs]);
  }
  return { out, tones: out.reduce((n, [s]) => n + TEST_SIGNAL_TONES[s].length, 0), endReason: state.test.endReason };
})()`);
console.log('signaux (s) :', (pure?.out ?? []).map(([s, t]) => `${s} ${Math.round((t - T0) / 1000)}`).join(', '));
check('signaux du direct = calcul pur rejoué', JSON.stringify(logged) === JSON.stringify(pure?.out),
  `${logged.length} contre ${pure?.out.length} : ${logged.map(([x]) => x).join(' ')}`);
const effortSignals = (pure?.out ?? []).filter(([s]) => ['depart', 'minute', 'finEffort'].includes(s)).map(([s, t]) => `${s} ${Math.round((t - T0) / 1000)}`);
check('départ à 180 s, 5 minutes, fin à 540 s', effortSignals.join(', ') === 'depart 180, minute 240, minute 300, minute 360, minute 420, minute 480, finEffort 540',
  effortSignals.join(', '));
const bips = sounds.filter((x) => /^\[bips\] (court|bref|long|final) /.test(x)).length;
check('un bip par son des motifs', bips === pure?.tones, `${bips} bips pour ${pure?.tones} sons`);
await waitFor(`location.pathname.endsWith('/analyse')`, { timeout: 8000, label: 'analyse' });
await settle({ max: 5000, label: 'analyse' });
const recs = await evaluate(`(async () => {
  const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions');
  const list = [];
  for await (const [name, h] of dir.entries()) if (name.endsWith('.json')) list.push(JSON.parse(await (await h.getFile()).text()));
  return list;
})()`);
const tested = recs?.find((r) => r.sport === 'run-test');
check('fiche : record.test rangé, effort de 6 min fini', tested?.test?.protocol === 'vo2max' && tested.test.endReason === 'auto' && tested.test.settings?.effortS === 360
  && tested.test.effortStartMs === T0 + 180_000 && tested.test.effortEndMs === T0 + 540_000,
  JSON.stringify(tested ? { protocol: tested.test?.protocol, endReason: tested.test?.endReason, start: tested.test?.effortStartMs, end: tested.test?.effortEndMs } : null));
check('résumé : VO2 max et distance de l’effort', tested?.summary?.test?.vo2 >= 52.4 && tested.summary.test.vo2 <= 52.6
  && Math.abs(tested.summary.test.effortM - 1500) <= 2, JSON.stringify(tested?.summary?.test));

// --- 4. Onglet « test », bibliothèque, Profil ---
const analysePath = await evaluate('location.pathname + location.search');
const panel = `[...document.querySelectorAll('.an-carte-panels > *')].find((n) => /^test vo2 max/i.test(n.innerText))`;
const panelText = (await evaluate(`${panel}?.innerText.replace(/\\s+/g, ' ')`)) ?? '';
check('onglet « test » : VO2 max 52,5, distance en 6 min, VMA 15 km/h', /VO2 max 52[.,][4-6]/.test(panelText) && /Distance en 6 min 1[45]\d\d m/.test(panelText)
  && /VMA 15[.,]0 km\/h/.test(panelText) && /Fin : effort mené jusqu'au bout/.test(panelText) && !/Terrain vallonné/.test(panelText), panelText.slice(0, 400));
check('deux courbes, échauffement et effort tracés', (await evaluate(`${panel}?.querySelectorAll('svg.recharts-surface').length`)) === 2
  && (await evaluate(`${panel}?.querySelectorAll('.recharts-reference-area').length`)) >= 4, String(await evaluate(`${panel}?.querySelectorAll('.recharts-reference-area').length`)));
check('pas de « Retenir cette FC max »', !(await evaluate(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Retenir cette FC max'))`)), '');
await shoot('vo2-onglet');
await go('/fractionne', 3000);
const row = (await evaluate(`[...document.querySelectorAll('.lib-row__stats')].map((n) => n.innerText).find((t) => t.includes('VO2 max'))`)) ?? '';
check('ligne de la bibliothèque : VO2 max et distance en 6 min', /VO2 max 5[23] · 1[45]\d\d m en 6 min/.test(row), row);
await evaluate(`(() => { localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { birthYear: 1995, sex: 'm', weightKg: 70 } })); return 'ok'; })()`);
await go('/', 4000);
await waitFor(`Boolean(document.querySelector('.profile-level__toggle'))`, { timeout: 8000, label: 'ligne Niveau' });
await evaluate(`document.querySelector('.profile-level__toggle').click(); 'ok'`);
await settle({ max: 1500, label: 'Niveau déplié' });
const level = (await evaluate(`document.querySelector('.profile-level')?.innerText.replace(/\\s+/g, ' ')`)) ?? '';
check('ligne « Niveau » : VO2max d’après le test demi-Cooper', /VO2max estimée 5[23] d'après le test demi-Cooper du .+, 1[45]\d\d m en 6 min/.test(level), level.slice(0, 400));
await shoot('vo2-profil');

// --- 5. Téléphone ---
for (const [w, h] of [[390, 844], [320, 640]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  for (const path of ['/fractionne/seances', '/fractionne/tests/vo2max', '/enregistrer?activite=run-test&test=vo2max', analysePath]) {
    await go(path, 2000);
    check(`${w} px : ${path} sans débordement`, (await overflow()) <= 0, `${await overflow()} px`);
  }
  await go('/fractionne/tests/vo2max', 2000);
  await shoot(`vo2-protocole-${w}`);
}

console.log(logs.length ? `console :\n${[...new Set(logs)].join('\n')}` : 'console : aucune erreur');
console.log(failures === 0 ? 'tout passe' : `${failures} échec(s)`);
await close();
