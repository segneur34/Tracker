// Banc de test : interrupteur « Montre » sur la carte d'une analyse (lot 296, étape 3), à verdict.
// Usage : node montre-comparaison.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Dure environ 1 min 30. Le script :
//  1. range par import cinq sorties (deux à pied, une à vélo, une en fractionné, une course importée d'ailleurs) ; quatre deviennent des
//     enregistrements du téléphone dans leur fiche, et quatre traces de montre sont posées dans `montre/` : FC trop
//     basse pendant 6 min, trace qui dérive pendant 2 min, position du téléphone qui saute de 38 m pendant 1 min ;
//  2. sans trace de la montre, ou pour une session importée : ni interrupteur ni lecture, seulement un listage ;
//  3. éteint : rien n'est lu ; allumé : légende, chiffres « montre », « au poignet », deux courbes et leur lecture ;
//  4. écarts : flèches qui s'arrêtent aux deux bouts, violet sur la carte, « Afficher » d'un graphe qui remplace l'écart,
//     « Tout voir » ;
//  5. éteint : page revenue à l'identique (texte et structure), session non modifiée, aucun fichier écrit ;
//  6. autre session pendant la lecture : rien de la première ne se montre ; trace disparue ou d'une autre origine : dit ;
//  7. à 390×844 : pas d'interrupteur ; vélo et fractionné : allumé, chiffres et courbes.
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';
import { SCOPE, graphGestures } from './lib/graphes.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node montre-comparaison.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const banc = await connect({ port, width: 1440, height: 1560, shotDir });
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, click, clickText, check, finish, logs } = banc;
const { hover } = graphGestures(banc);
await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
// Mouchard de la mémoire : dossier `montre/` ouvert, traces lues, et tout fichier ouvert en écriture.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const vu = { montre: 0, lues: 0, ecrits: [] };
  window.__montre = vu;
  const dossier = FileSystemDirectoryHandle.prototype;
  const fichier = FileSystemFileHandle.prototype;
  const { getDirectoryHandle } = dossier;
  dossier.getDirectoryHandle = function (nom, options) { if (nom === 'montre') vu.montre++; return getDirectoryHandle.call(this, nom, options); };
  const { getFile, createWritable } = fichier;
  // Le listage ouvre chaque fichier pour sa taille : seul son contenu demandé compte comme une lecture.
  fichier.getFile = async function () {
    const file = await getFile.call(this);
    if (this.name.endsWith('.gpx-montre')) for (const m of ['text', 'arrayBuffer', 'stream']) file[m] = (...a) => { vu.lues++; return Blob.prototype[m].apply(file, a); };
    return file;
  };
  fichier.createWritable = function (options) { vu.ecrits.push(this.name); return createWritable.call(this, options); };
})();` });
await blockNetwork();

// --- Sorties synthétiques ---
const LAT0 = 43.7;
const LON0 = 3.85;
const M_LAT = 111_195;
const M_LON = M_LAT * Math.cos((LAT0 * Math.PI) / 180);
/** Boucle ondulée parcourue à `vitesse` : position en mètres (est, nord) et normale, à l'instant `t`. */
const parcours = (vitesse) => (t) => {
  const rayon = 900;
  const angle = (vitesse * t) / rayon;
  const r = rayon + 60 * Math.sin(5 * angle);
  return { e: r * Math.sin(angle), n: r * (1 - Math.cos(angle)), ne: Math.sin(angle), nn: -Math.cos(angle) };
};
/** Écart sur le côté : pris et rendu en `rampe` secondes. */
const cote = (m, a, b, rampe) => (t) => m * Math.max(0, Math.min(1, (t - a) / rampe, (b - t) / rampe));
const rampe = cote;
const cardiaque = (t) => 146 + 8 * Math.sin(t / 140);

/** GPX d'un appareil : `montre` en écrit un comme Tracker d'après un FIT (secondes rondes, pas de cap). */
const gpx = ({ type, t0, de = 0, a, vitesse, decale = () => 0, fc, montre = false, poignetM = null, createur = 'Tracker' }) => {
  const lieu = parcours(vitesse);
  const points = [];
  for (let t = de; t <= a; t++) {
    const p = lieu(t);
    const d = decale(t);
    const hr = Math.round(fc(t));
    const cap = montre ? '' : '<gpxtpx:course>90</gpxtpx:course>';
    points.push(`<trkpt lat="${(LAT0 + (p.n + d * p.nn) / M_LAT).toFixed(7)}" lon="${(LON0 + (p.e + d * p.ne) / M_LON).toFixed(7)}"><ele>50</ele>`
      + `<time>${new Date(t0 + t * 1000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr>`
      + `<gpxtpx:speed>${vitesse}</gpxtpx:speed>${cap}</gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  const poignet = poignetM === null ? '' : `<extensions><tracker:watchDistanceM xmlns:tracker="https://github.com/segneur34/Tracker/session">${poignetM}</tracker:watchDistanceM></extensions>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="${createur}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2">`
    + `<trk><name>Banc</name><type>${type}</type>${poignet}<trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
const jour = (j) => Date.UTC(2026, 10, j, 8, 0, 0);
const saut = (t) => (t >= 1980 && t < 2040 ? 38 : 0);
const derive = cote(30, 1290, 1410, 25);
const fcBasse = (t) => cardiaque(t) - rampe(38, 500, 860, 15)(t);
const SORTIES = [
  { cle: 'comparee', page: 'course', t0: jour(3), type: 'running', vitesse: 2.8, a: 2400, decale: saut, telephone: true,
    montre: { de: -35, a: 2410, decale: derive, fc: fcBasse, poignetM: 7060 } },
  { cle: 'seule', page: 'course', t0: jour(4), type: 'running', vitesse: 2.8, a: 900, telephone: true, montre: null },
  { cle: 'importee', page: 'course', t0: jour(5), type: 'running', vitesse: 2.8, a: 900, telephone: false, montre: { a: 900, fc: cardiaque } },
  { cle: 'velo', page: 'velo', t0: jour(6), type: 'cycling', vitesse: 7, a: 1500, telephone: true, montre: { a: 1500, fc: fcBasse } },
  { cle: 'fractionne', page: 'fractionne', t0: jour(7), type: 'running', vitesse: 3, a: 1200, telephone: true, sport: 'fractionne', montre: { a: 1200, fc: cardiaque, poignetM: 3600 } },
];

const ecrire = (chemin, texte) => evaluate(`(async () => {
  let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker');
  const parts = ${JSON.stringify(chemin)}.split('/');
  const nom = parts.pop();
  for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
  const w = await (await d.getFileHandle(nom, { create: true })).createWritable();
  await w.write(${JSON.stringify(texte)});
  await w.close();
  return 'ok';
})()`);
const nomTrace = ({ t0, montre }) => `montre/${t0 + (montre.de ?? 0) * 1000}-${t0 + montre.a * 1000}.gpx-montre`;
const traceMontre = (s, plus = {}) => gpx({ type: s.type, t0: s.t0, vitesse: s.vitesse, montre: true, ...s.montre, ...plus });

const pages = {};
for (const s of SORTIES) {
  await go(`/${s.page}`, 3000);
  console.log(`import ${s.cle} :`, await importGpx(gpx({ ...s, fc: cardiaque }), `${s.cle}.gpx`));
  const fiche = await waitFor(async () => (await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - s.t0) < 2000), { timeout: 8000, label: `fiche ${s.cle}` });
  await settle({ max: 2000, label: `import ${s.cle}` });
  s.fiche = fiche;
  pages[s.cle] = `/${s.page}/analyse?session=${encodeURIComponent(fiche?.gpx ?? '')}`;
}
// Les écritures différées de l'application passées : les fiches changent de source, les traces sont posées, la page est relue.
await wait(2500);
for (const s of SORTIES) {
  if (s.telephone) {
    const fiche = (await records()).find((r) => r.gpx === s.fiche.gpx);
    await ecrire(`sessions/${s.fiche.gpx.replace(/\.gpx$/, '.json')}`, JSON.stringify({ ...fiche, source: 'enregistrement' }));
  }
  if (s.montre) await ecrire(nomTrace(s), traceMontre(s));
}

// --- Lectures de la page ---
const interrupteur = '.watch-tool--switch';
const present = () => evaluate(`Boolean(document.querySelector('${interrupteur}'))`);
const allume = () => evaluate(`document.querySelector('${interrupteur}')?.getAttribute('aria-checked') ?? 'absent'`);
const bande = () => evaluate(`document.querySelector('.watch-band')?.innerText.replace(/\\n+/g, ' / ') ?? null`);
const vu = () => evaluate('window.__montre');
const texte = () => evaluate(`document.querySelector('.an-page').innerText`);
/** Structure de la page sans les identifiants de React ni l'état des tuiles et du cadrage de la carte. */
const structure = () => evaluate(`(() => { const c = document.querySelector('.an-carte-col').cloneNode(true); return c.outerHTML.replace(/(recharts|_r_|«r|:r)[\\w:-]*/g, '').replace(/clip-path="[^"]*"/g, ''); })()`);
const violets = () => evaluate(`document.querySelectorAll('.leaflet-montre-ecart-pane path').length`);
const surbrillances = () => evaluate(`document.querySelectorAll('.leaflet-overlay-pane path[stroke="#7b1fa2"]').length`);
const notes = () => evaluate(`Object.fromEntries([...document.querySelectorAll('.an-sheet__stat')].map((t) => [t.querySelector('.an-sheet__stat-label').textContent.trim(), [...t.querySelectorAll('.an-sheet__stat-note')].map((n) => n.textContent).join(' / ')]))`);
const lectures = () => evaluate(`[...(${SCOPE('Graphiques')})?.querySelectorAll('[data-chart-readout]') ?? []].map((r) => r.innerText.replace(/\\s+/g, ' ').trim())`);
const courbes = (nth) => evaluate(`(${SCOPE('Graphiques')})?.querySelectorAll('.zoom-chart')[${nth}]?.querySelectorAll('.recharts-line-curve').length ?? 0`);
const bandes = (nth) => evaluate(`(${SCOPE('Graphiques')})?.querySelectorAll('.zoom-chart')[${nth}]?.querySelectorAll('.recharts-reference-area-rect[fill="var(--chart-shown)"]').length ?? 0`);
const basculer = async (attendu) => {
  await click(interrupteur);
  await waitFor(async () => (await allume()) === attendu, { timeout: 3000 });
  if (attendu === 'true') await waitFor(`!/Lecture/.test(document.querySelector('.watch-band')?.innerText ?? 'Lecture')`, { timeout: 10000, label: 'montre lue' });
  await settle({ max: 2000 });
};
const fleche = async (sens) => {
  await click(`.watch-band [aria-label="Écart ${sens}"]`);
  await settle({ max: 1500 });
  return bande();
};
const ouvrir = async (cle, onglets = {}) => {
  await evaluate(`localStorage.setItem('tracker.sections', JSON.stringify({ running: ${JSON.stringify(onglets)}, cycling: ${JSON.stringify(onglets)}, intervals: ${JSON.stringify(onglets)} }))`);
  await go(pages[cle], 7000);
  // Le listage du dossier ne touche ni au DOM ni au réseau quand il ne trouve rien.
  await waitFor('window.__montre.montre > 0', { timeout: 1500 });
  await wait(400);
};
const GRAPHES = { general: true, graphiques: true };

// --- 2. Sans trace, ou session importée ---
await ouvrir('seule', GRAPHES);
check('sans trace de la montre : pas d’interrupteur', !(await present()));
check('sans trace : un listage, aucune lecture', (await vu()).lues === 0 && (await vu()).montre >= 1 && (await vu()).montre <= 2, JSON.stringify(await vu()));
await ouvrir('importee', GRAPHES);
check('session importée, même recouverte : pas d’interrupteur, dossier pas même listé', !(await present()) && (await vu()).montre === 0, JSON.stringify(await vu()));

// --- 3. Éteint, puis allumé ---
await ouvrir('comparee', GRAPHES);
check('interrupteur présent, éteint', (await allume()) === 'false', await allume());
check('éteint : aucune trace lue, un seul listage (deux en développement, React monte deux fois)', (await vu()).lues === 0 && (await vu()).montre <= 2, JSON.stringify(await vu()));
check('éteint : ni bande, ni chiffre de la montre', (await bande()) === null && Object.values(await notes()).every((n) => n === ''));
await shoot('1-eteint-clair');
await settle({ max: 1500 });
const texteAvant = await texte();
const structureAvant = await structure();
const ecritsAvant = (await vu()).ecrits.length;

await basculer('true');
check('allumé : la montre lue une fois', (await vu()).lues === 1, JSON.stringify(await vu()));
const synthese = await bande();
console.log('bande :', synthese);
check('synthèse : distance d’accord, cœur trop bas, trois endroits', /^D'accord sur la distance, pas sur le cœur : la montre lit trop bas pendant \d+ min\. \/ 3 endroits à regarder/.test(synthese ?? ''), synthese);
const legende = await evaluate(`document.querySelector('.an-map-legend')?.innerText.replace(/\\s+/g, ' ').trim()`);
check('légende : téléphone et montre à la place de la vitesse', legende === 'téléphone montre', legende);
const lignes = await notes();
console.log('général :', JSON.stringify(lignes));
check('distance : « montre » et « au poignet »', /^montre \d+,\d\d \/ au poignet 7,06 km$/.test(lignes.Distance ?? ''), lignes.Distance);
check('temps de la montre', /^montre \d+ min$/.test(lignes['Temps de parcours'] ?? ''), lignes['Temps de parcours']);
check('cœur : ceinture, puis montre, plus basse', /^ceinture \/ montre 1[34]\d$/.test(lignes['FC moyenne'] ?? ''), lignes['FC moyenne']);
check('dénivelé : rien de la montre', lignes['Dénivelé'] === '', lignes['Dénivelé']);
const [vitesse, altitude, coeur] = await lectures();
console.log('lectures :', JSON.stringify([vitesse, altitude, coeur]));
check('vitesse : en moyenne, téléphone, montre, écart', /^en moyenne ?téléphone \S+ ?montre \S+ ?écart \S+ ?\S+$/.test(vitesse ?? ''), vitesse);
check('cœur : ceinture, montre, écart', /^en moyenne ?ceinture 1\d\d ?montre 1\d\d ?écart −\d+ ?bpm$/.test(coeur ?? ''), coeur);
check('deux courbes de vitesse et de cœur, une d’altitude', (await courbes(0)) === 2 && (await courbes(2)) === 2, `${await courbes(0)} ${await courbes(2)}`);
const traits = await evaluate(`[...(${SCOPE('Graphiques')}).querySelectorAll('.zoom-chart')].map((g) => [...g.querySelectorAll('.recharts-line-curve')].map((l) => l.getAttribute('stroke').replace(/.*compare-|\\)/g, '')).join())`);
check('la montre sous le téléphone', traits[0] === 'watch,phone' && traits[2] === 'watch,phone', JSON.stringify(traits));
check('écarts en violet : deux sur la vitesse, un sur le cœur', (await bandes(0)) === 2 && (await bandes(2)) === 1, `${await bandes(0)} ${await bandes(2)}`);
check('« Superposés » absent, graphes séparés', !(await texte()).toLowerCase().includes('superposés'));
await shoot('2-allume-clair');
await hover('Graphiques', 0, 0.5);
const survolee = (await lectures())[0];
console.log('survol :', survolee);
check('survol : la distance à la place de « en moyenne », et le point de la montre sur la carte', /^\d+,\d+ (km|NM)/.test(survolee ?? '') && (await evaluate(`Boolean(document.querySelector('.an-map-row path[fill="#d95f00"]'))`)), survolee);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 300, button: 'none' });
await evaluate('window.scrollTo(0, 0)');

// --- 4. Écarts ---
check('au repos : flèche précédente au bout', (await evaluate(`document.querySelector('[aria-label="Écart précédent"]').getAttribute('aria-disabled')`)) === 'true');
const premier = await fleche('suivant');
console.log('écart 1 :', premier);
check('écart 1 : le cœur, croire la ceinture', /^1 sur 3 · 8:\d\d · Le cœur, pendant \d min.*Croire la ceinture/.test(premier ?? ''), premier);
check('écart 1 : violet sur la carte, « Tout voir » posé', (await violets()) === 1 && (await clickable('Tout voir')), String(await violets()));
const deuxieme = await fleche('suivant');
console.log('écart 2 :', deuxieme);
check('écart 2 : la trace, impossible à dire', /^2 sur 3 · 21:\d\d · La trace.*Impossible à dire/.test(deuxieme ?? ''), deuxieme);
await shoot('3-ecart-clair');
await evaluate(`localStorage.setItem('tracker.theme', JSON.stringify({ choice: 'sombre', eco: false }))`);
const troisieme = await fleche('suivant');
console.log('écart 3 :', troisieme);
check('écart 3 : la trace, croire la montre', /^3 sur 3 · 3[23]:\d\d · La trace.*Croire la montre/.test(troisieme ?? ''), troisieme);
check('dernier écart : la flèche s’arrête', (await fleche('suivant')) === troisieme);
await fleche('précédent');
check('une seule surbrillance : « Afficher » d’un graphe retire l’écart', await (async () => {
  await evaluate(`[...(${SCOPE('Graphiques')}).querySelectorAll('.zoom-chart__map')][0].click()`);
  await settle({ max: 1500 });
  return (await violets()) === 0 && (await surbrillances()) === 1 && /endroits à regarder/.test(await bande());
})(), `${await violets()} ${await surbrillances()} ${await bande()}`);
await fleche('suivant');
check('et l’inverse : un écart retire le tronçon', (await violets()) === 1 && (await surbrillances()) === 0, `${await violets()} ${await surbrillances()}`);
await clickText('Tout voir', '.watch-tool--all');
await settle({ max: 1500 });
check('« Tout voir » : écart retiré, graphes entiers, clavier gardé sur l’interrupteur', (await violets()) === 0 && !(await clickable('Tout voir')) && /endroits à regarder/.test(await bande())
  && (await evaluate(`document.activeElement?.getAttribute('role')`)) === 'switch', await bande());

// --- 5. Éteint ---
await fleche('suivant');
await basculer('false');
const texteApres = await texte();
check('éteint : même texte qu’avant l’allumage', texteApres === texteAvant, `${texteAvant.length} et ${texteApres.length} caractères`);
check('éteint : même structure des panneaux', (await structure()) === structureAvant);
check('session non modifiée', !/non enregistré/i.test(texteApres));
check('aucun fichier écrit depuis l’ouverture', (await vu()).ecrits.length === ecritsAvant, JSON.stringify((await vu()).ecrits));
await basculer('true');
check('rallumé : rien n’est relu', (await vu()).lues === 1, JSON.stringify(await vu()));
// Changer de fond redessine la montre seule (liseré) : son volet la tient sous le téléphone, quel que soit l'ordre.
const volets = () => evaluate(`['trace-dessous', 'trace'].map((n) => { const v = document.querySelector('.leaflet-' + n + '-pane'); return v ? v.querySelectorAll('canvas').length + ':' + v.style.zIndex : 'absent'; }).join(' ')`);
for (const fond of ['Satellite', 'Plan']) {
  await click('.map-base-switch__button');
  await clickText(fond, '.map-base-switch__choice');
  await settle({ max: 1500 });
  check(`fond ${fond} : la montre reste sous le téléphone`, (await volets()) === '1:388 1:390', await volets());
}

// --- Thème sombre ---
await ouvrir('comparee', GRAPHES);
check('rouverte : éteint', (await allume()) === 'false');
await basculer('true');
await fleche('suivant');
await fleche('suivant');
await shoot('4-ecart-sombre');
await clickText('Tout voir', '.watch-tool--all');
await settle({ max: 1500 });
await shoot('5-allume-sombre');
await evaluate(`localStorage.removeItem('tracker.theme')`);

// --- 6. Autre session pendant la lecture ; trace disparue, trace d'ailleurs ---
await ouvrir('comparee', GRAPHES);
await click(interrupteur);
await evaluate(`(() => { history.pushState({}, '', ${JSON.stringify(pages.seule)}); dispatchEvent(new PopStateEvent('popstate')); })()`);
await wait(2500);
check('autre session pendant la lecture : rien de la première', !(await present()) && (await bande()) === null && Object.values(await notes()).every((n) => n === ''), await bande());

const comparee = SORTIES[0];
await ouvrir('comparee', GRAPHES);
await evaluate(`(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('montre'); await d.removeEntry(${JSON.stringify(nomTrace(comparee).split('/')[1])}); })()`);
await basculer('true');
check('trace disparue : dit dans la bande, page inchangée', /n'est plus dans la mémoire/.test(await bande()) && Object.values(await notes()).every((n) => n === ''), await bande());
await ecrire(nomTrace(comparee), traceMontre(comparee, { createur: 'StravaGPX' }));
await basculer('false');
await basculer('true');
check('trace d’une autre origine : dit, pas comparée', /ne vient pas sûrement d'une montre/.test(await bande()), await bande());
await ecrire(nomTrace(comparee), traceMontre(comparee));

// --- 7. Vélo, fractionné, téléphone ---
for (const cle of ['velo', 'fractionne']) {
  await ouvrir(cle, GRAPHES);
  await basculer('true');
  const dit = await notes();
  console.log(`${cle} :`, await bande(), JSON.stringify(dit));
  check(`${cle} : chiffres de la montre et deux courbes`, /^montre /.test(dit.Distance ?? '') && (await courbes(0)) === 2, dit.Distance);
  await shoot(`6-${cle}-clair`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await ouvrir('comparee', GRAPHES);
check('à 390×844 : pas d’interrupteur, rien de lu ni de listé', !(await present()) && (await vu()).montre === 0, JSON.stringify(await vu()));

console.log('console :', logs.length === 0 ? 'rien' : logs.join(' ; '));
check('aucune erreur de console', logs.length === 0, logs.join(' ; '));
await finish();

/** Un bouton de la carte de ce texte existe. */
function clickable(text) {
  return evaluate(`[...document.querySelectorAll('.an-map-tool')].some((b) => b.textContent.trim() === ${JSON.stringify(text)})`);
}
