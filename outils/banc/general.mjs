// Banc de test : onglet « général » complet et rangée « avancé » (demande du 22/10).
// Usage : node general.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (IGN, Overpass, tuiles bloqués). Dure environ 40 s (lib/cdp.mjs). Le script :
//  1. importe une wing (bords et manœuvres, vent du nord), une course et une sortie à vélo en côte, une session de surf ;
//  2. voile, à 1400×1000 : la première rangée « général · avancé », les chiffres du nouveau général (distance en vol,
//     virements et empannages réussis, top 2 s et 100 m), la mini-boussole et « Régler » ; « avancé » déplie les
//     onglets, « tops » ouvert, « avancé » refermé replie rangée et panneau, rouvert les rend ; la flèche qui cache
//     la barre ne touche à aucun panneau ;
//  3. réglage du vent sur la carte : la flèche tirée à l'est donne 90°, écrit dans le brouillon ; « Inverser »,
//     « Polaire » (dessinée), « Terminé » ;
//  4. course et vélo : chiffres du général, meilleurs segments, profil d'altitude compact ; surf : chiffres réduits ;
//  5. à 390×844 : voile sans débordement, « Régler » ouvre la carte en plein écran avec la boussole, « Terminé » la ferme ;
//  6. une tuile de « général » ouvre puis referme son onglet (lot 234) : voile, surf, course, vélo, et à 390 px brouillon ouvert.
//  7. phrase de fin de sortie (lot 344) : aucune tant que la course est seule ; cinq courses plus anciennes importées,
//     « 7,2 km, votre record » sous le titre, absente de la fenêtre de partage et de la première course rouverte.
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';
import { coursesPassees } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node general.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, mouse, check, finish, logs } = await connect({ port, width: 1400, height: 1000, shotDir });
const overflow = () => evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
/** Libellés d'une rangée d'onglets : 0 la première, 1 la rangée « avancé ». */
const row = (k) => evaluate(`[...(document.querySelectorAll('.an-carte-col .an-tabs > .ui-tabs')[${k}]?.querySelectorAll('.ui-tab') ?? [])].map((t) => t.textContent.trim()).join(' | ')`);
const clickTab = (label) => evaluate(`(() => {
  const t = [...document.querySelectorAll('.an-carte-col .ui-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
  if (!t) return false;
  t.click();
  return true;
})()`);
const advancedOpen = () => evaluate(`document.querySelector('.an-tabs-advanced-toggle')?.getAttribute('aria-expanded') === 'true'`);
const setAdvanced = async (wanted) => {
  if ((await advancedOpen()) !== wanted) await clickTab('avancé');
  await wait(400);
};
const setTab = (label, wanted) => evaluate(`(() => {
  const t = [...document.querySelectorAll('.an-carte-col .ui-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
  if (!t) return 'absent';
  if ((t.getAttribute('aria-pressed') === 'true') !== ${wanted}) t.click();
  return 'ok';
})()`);
const panelOf = (title) => `[...document.querySelectorAll('.an-carte-panels [role=button]')].find((h) => h.textContent.trim().startsWith(${JSON.stringify(title)}))?.closest('.an-carte-panels > *')`;
const panel = async (title) => (await evaluate(`${panelOf(title)}?.innerText.replace(/\\n+/g, ' / ') ?? '(absent)'`));
const panelCount = () => evaluate(`document.querySelectorAll('.an-carte-panels > *').length`);
const clickButton = (scope, text) => evaluate(`(() => {
  const b = [...(${scope})?.querySelectorAll('button') ?? []].find((x) => x.textContent.trim() === ${JSON.stringify(text)});
  if (!b) return false;
  b.click();
  return true;
})()`);
await blockNetwork(BLOCKED_URLS);

// --- Sessions synthétiques ---
const gpxOf = (type, pts) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Banc</name><type>${type}</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
/** Wing : la trace de `make-gpx.mjs` (bords de près et de portant, virements et empannages, vent du nord), en vol partout ; les empannages gardent plus de vitesse que les virements (lot 340 : à égalité, le vent se saisit). */
const wingGpx = (t0) => {
  let lat = 43.5, lon = 3.95, t = 0;
  const R = 6371000;
  const pts = [];
  const step = (heading, speed) => {
    lat += (speed * Math.cos(heading * Math.PI / 180)) / R * 180 / Math.PI;
    lon += (speed * Math.sin(heading * Math.PI / 180)) / (R * Math.cos(lat * Math.PI / 180)) * 180 / Math.PI;
    pts.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><time>${new Date(t0 + t * 1000).toISOString()}</time><extensions><speed>${speed.toFixed(2)}</speed></extensions></trkpt>`);
    t++;
  };
  const leg = (h, s, n) => { for (let i = 0; i < n; i++) step(h + Math.sin(i / 7) * 3, s + Math.sin(i / 5) * 0.5); };
  const turn = (from, to, sMin, sMax, n) => {
    const diff = ((to - from + 540) % 360) - 180;
    for (let i = 1; i <= n; i++) step((from + diff * (i / n) + 360) % 360, sMax - (sMax - sMin) * Math.sin(Math.PI * (i / n)));
  };
  for (let k = 0; k < 6; k++) { leg(45, 7, 150); turn(45, 315, 5, 7, 6); leg(315, 7, 150); turn(315, 45, 5, 7, 6); }
  turn(45, 135, 6, 9, 5);
  for (let k = 0; k < 6; k++) { leg(135, 9, 150); turn(135, 225, 8, 9, 6); leg(225, 9, 150); turn(225, 135, 8, 9, 6); }
  return gpxOf('wingfoil', pts);
};
/** Aller et retour vers l'est, en côte de `grade` à l'aller, à vitesse constante, avec altitude. */
const hillGpx = (type, seconds, speed, grade, t0) => {
  const lat = 43.7;
  const mPerDegLon = (Math.PI / 180) * 6371e3 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  const half = seconds / 2;
  for (let k = 0; k <= seconds; k++) {
    const m = (k <= half ? k : seconds - k) * speed;
    pts.push(`<trkpt lat="${(lat + (k > half ? 0.0002 : 0)).toFixed(7)}" lon="${(3.85 + m / mPerDegLon).toFixed(7)}"><ele>${(50 + grade * m).toFixed(1)}</ele><time>${new Date(t0 + k * 1000).toISOString()}</time><extensions><speed>${speed}</speed></extensions></trkpt>`);
  }
  return gpxOf(type, pts);
};
// Surf : la matinée de `surf.mjs`, phases [durée en s, vitesse en m/s, cap].
const M_PER_DEG_LAT = 111_195;
const surfGpx = (startMs, phases) => {
  let lat = 43.4;
  let lon = 3.6;
  let t = 0;
  const pts = [];
  const push = (speed, heading) => pts.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><time>${new Date(startMs + t * 1000).toISOString()}</time>`
    + `<extensions><speed>${speed}</speed>${speed > 0 ? `<course>${heading}</course>` : ''}</extensions></trkpt>`);
  push(0, 0);
  for (const [s, speed, heading = 0] of phases) {
    for (let k = 0; k < s; k++) {
      lat += (speed * Math.cos((heading * Math.PI) / 180)) / M_PER_DEG_LAT;
      lon += (speed * Math.sin((heading * Math.PI) / 180)) / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
      t += 1;
      push(speed, heading);
    }
  }
  return gpxOf('surf', pts);
};
const MORNING = [
  [60, 0], [60, 1.2], [50, 1], [4, 0.1], [40, 1], [4, 0.1], [26, 1], [90, 0.1],
  [6, 1.6, 180], [12, 5, 200], [100, 1], [60, 0.1],
  [5, 1.5, 180], [6, 6, 160], [2, 6, 250], [2, 6, 120], [10, 6, 160], [40, 1],
  [5, 1.6, 180], [8, 4.5, 190], [80, 1], [30, 0.1],
];
const T_VOILE = Date.UTC(2026, 9, 5, 13, 0, 0);
const T_RUN = Date.UTC(2026, 9, 6, 8, 0, 0);
const T_BIKE = Date.UTC(2026, 9, 6, 14, 0, 0);
const T_SURF = Date.UTC(2026, 9, 7, 7, 0, 0);
const SESSIONS = [
  { key: 'voile', page: 'voile', start: T_VOILE, gpx: wingGpx(T_VOILE) },
  // Course : 40 min à 3 m/s, 3 % à l'aller.
  { key: 'course', page: 'course', start: T_RUN, gpx: hillGpx('running', 2400, 3, 0.03, T_RUN) },
  // Vélo : 50 min à 7 m/s, 2 % à l'aller.
  { key: 'velo', page: 'velo', start: T_BIKE, gpx: hillGpx('cycling', 3000, 7, 0.02, T_BIKE) },
  { key: 'surf', page: 'surf', start: T_SURF, gpx: surfGpx(T_SURF, MORNING) },
];

const paths = {};
for (const s of SESSIONS) {
  await go(`/${s.page}`, 3000);
  console.log(`import ${s.key} :`, await importGpx(s.gpx, `${s.key}.gpx`));
  // L'écriture en mémoire ne touche ni au DOM ni au réseau : la fiche est attendue, puis sa réécriture différée.
  const rec = await waitFor(async () => (await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - s.start) < 2000), { timeout: 6000, label: `fiche ${s.key}` });
  await settle({ max: 2000, label: `import ${s.key}` });
  paths[s.key] = `/${s.page}/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`;
  check(`${s.key} rangée`, Boolean(rec));
}

// --- 2. Voile : général et « avancé » ---
await go(paths.voile, 7000);
check('voile : première rangée « général · avancé »', (await row(0)) === 'général | avancé', await row(0));
check('voile : « avancé » fermé au départ, pas de seconde rangée', !(await advancedOpen()) && (await row(1)) === '', await row(1));
let general = await panel('Général');
console.log('général voile :', general);
for (const label of ['Distance en vol', 'Temps total', 'Temps en vol', 'Ratio de vol', 'Moyenne en vol', 'Top 2 s', 'Virements réussis', 'Empannages réussis', 'Vent', 'Régler']) {
  // Sans casse : les boutons et les titres sont en capitales (typographie de l'accueil, 22/10).
  check(`voile, général : « ${label} »`, general.toLowerCase().includes(label.toLowerCase()), general.slice(0, 200));
}
check('voile, général : plus de « Top 100 m » (dans « tops », 31/10)', !general.toLowerCase().includes('top 100 m'), general.slice(0, 200));
check('voile, général : des manœuvres comptées', /Virements réussis \/ \d+ \/ \d+ \(\d+ %\)/.test(general), general);
check('voile, général : ni distance totale ni saisie du vent', !general.includes('Distance /') && !general.includes('Saisie'), general);
await shoot('general-voile');

await setAdvanced(true);
const adv = await row(1);
check('« avancé » déplie les onglets', adv.startsWith('tops | manœuvres | graphiques') && adv.endsWith('réglages'), adv);
check('« avancé » ouvert ferme « général » (23/10)', (await panel('Général')) === '(absent)');
await setTab('tops', true);
await wait(600);
check('« tops » ouvert', (await panel('Meilleurs segments')) !== '(absent)');
await setAdvanced(false);
check('« avancé » refermé : rangée et panneau repliés, « général » rouvert', (await row(1)) === '' && (await panel('Meilleurs segments')) === '(absent)' && (await panel('Général')) !== '(absent)');
await setAdvanced(true);
check('« avancé » rouvert : « tops » revient', (await panel('Meilleurs segments')) !== '(absent)');
const before = await panelCount();
await evaluate(`document.querySelector('.an-tabs-hide')?.click()`);
await wait(400);
check('flèche : la barre se cache, les panneaux restent', (await evaluate(`Boolean(document.querySelector('.an-tabs-reveal'))`)) && (await panelCount()) === before);
await evaluate(`document.querySelector('.an-tabs-reveal')?.click()`);
await wait(400);
check('« onglets » rend la barre, « avancé » toujours ouvert', (await advancedOpen()) && (await row(1)) !== '');
await setTab('tops', false);
await setAdvanced(false);

// --- 3. Réglage du vent sur la carte ---
check('« Régler » ouvre la boussole sur la carte', (await clickButton(panelOf('Général'), 'Régler')) && (await settle({ max: 1200 }), await evaluate(`Boolean(document.querySelector('.an-map-panel .an-wind__dial'))`)));
const dial = await evaluate(`(() => { const r = document.querySelector('.an-map-panel .an-wind__dial').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })()`);
const windText = () => evaluate(`document.querySelector('.an-map-panel .an-wind__value')?.textContent ?? ''`);
console.log('boussole :', JSON.stringify(dial), await windText());
await shoot('general-vent');
// La poignée elle-même (lot 233) : centre, rayon du cercle et recouvrement avec le bandeau et la barre « Non enregistré ».
const poignee = (zone) => evaluate(`(() => {
  const z = document.querySelector(${JSON.stringify(zone)});
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const h = box(z.querySelector('.an-wind__handle')), c = box(z.querySelector('.an-wind__dial circle'));
  const hx = (h.l + h.r) / 2, hy = (h.t + h.b) / 2, cx = (c.l + c.r) / 2, cy = (c.t + c.b) / 2, R = (c.r - c.l) / 2;
  const bandeau = box(z.querySelector('.an-wind__bar')), save = box(document.querySelector('.ui-savebar'));
  const plein = (b) => b !== null && b.r > b.l && b.b > b.t;
  return { hx, hy, cx, cy, R, dist: Math.hypot(hx - cx, hy - cy), h, bandeau, save, valide: R > 50 && plein(h) && plein(bandeau) };
})()`);
const sePose = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const pleine = (b) => b !== null && b.r > b.l && b.b > b.t;
/** Tire la poignée jusqu'à l'angle donné (degrés), sur le cercle, par trois positions. */
const tirer = async (zone, deg) => {
  const p = await poignee(zone);
  const pt = (d) => [p.cx + p.R * Math.sin((d * Math.PI) / 180), p.cy - p.R * Math.cos((d * Math.PI) / 180)];
  await mouse('mousePressed', p.hx, p.hy);
  await mouse('mouseMoved', ...pt(deg / 2));
  await mouse('mouseMoved', ...pt(deg));
  await wait(200);
  return pt(deg);
};
const p0 = await poignee('.an-map-panel');
check('la poignée est sur le cercle (centre à ± 4 px du rayon)', p0.valide && Math.abs(p0.dist - p0.R) <= 4, JSON.stringify({ dist: p0.dist, R: p0.R }));
const fin = await tirer('.an-map-panel', 90);
check('la flèche suit la poignée avant le lâcher', (await windText()) === 'Vent 90°', await windText());
await mouse('mouseReleased', ...fin);
await settle({ max: 1500 });
general = await panel('Général');
check('lâchée : vent saisi à 90° dans le général', general.includes('Vent 90°') && general.includes('saisi'), general);
check('vent dans le brouillon : « Enregistrer la session »', await evaluate(`document.body.textContent.includes('Enregistrer la session')`));
await clickButton(`document.querySelector('.an-map-panel .an-wind')`, 'Inverser');
await settle({ max: 1200 });
check('« Inverser » : 270°', (await windText()) === 'Vent 270°', await windText());
await clickButton(`document.querySelector('.an-map-panel .an-wind')`, 'Polaire');
await settle({ max: 1200 });
check('« Polaire » : la polaire est dessinée', await evaluate(`Boolean(document.querySelector('.an-map-panel .an-wind__polar .recharts-polar-grid'))`));
await shoot('general-polaire');
await clickButton(`document.querySelector('.an-map-panel .an-wind')`, 'Calculé');
await settle({ max: 1200 });
check('« Calculé » : retour au vent calculé', (await panel('Général')).includes('calculé'), await panel('Général'));
await clickButton(`document.querySelector('.an-map-panel .an-wind')`, 'Terminé');
await wait(500);
check('« Terminé » ferme la boussole', !(await evaluate(`Boolean(document.querySelector('.an-wind'))`)));

// --- 4. Course, vélo, surf ---
const profileShown = () => evaluate(`Boolean((${panelOf('Général')})?.querySelector('.recharts-area'))`);
// Une session neuve s'ouvre sur « général », « avancé » fermé, quel que soit l'état laissé (23/10).
await setAdvanced(true);
await go(paths.course, 8000);
check('session neuve : « général » ouvert, « avancé » fermé', !(await advancedOpen()) && (await panel('Général')) !== '(absent)');
general = await panel('Général');
console.log('général course :', general);
for (const label of ['Distance', 'Temps de parcours', 'Temps en mouvement', 'Moyenne en mouvement', 'Dénivelé', 'Meilleur 1 km']) {
  check(`course, général : « ${label} »`, general.includes(label), general.slice(0, 200));
}
check('course, général : ni moyenne sur le temps total ni altitude min–max', !general.includes('Moyenne sur le temps total') && !general.includes('Altitude /'), general);
check('course : profil d\'altitude compact', await profileShown());
check('course : première rangée « général · avancé »', (await row(0)) === 'général | avancé', await row(0));
await shoot('general-course');
// La même session rouverte après une autre page s'ouvre aussi sur « général » seul, « avancé » fermé (lot 145, 05/11).
await setAdvanced(true);
await go('/statistiques', 2000);
await go(paths.course, 8000);
check('même session rouverte : « général » seul, « avancé » fermé', !(await advancedOpen()) && (await panel('Général')) !== '(absent)');

await go(paths.velo, 8000);
general = await panel('Général');
console.log('général vélo :', general);
for (const label of ['Moyenne en mouvement', 'Dénivelé', 'Meilleures 5 min', 'Meilleur 10 km']) {
  check(`vélo, général : « ${label} »`, general.includes(label), general.slice(0, 200));
}
check('vélo : profil d\'altitude compact', await profileShown());

await go(paths.surf, 6000);
general = await panel('Général');
console.log('général surf :', general);
for (const label of ['Durée de la session', 'Vagues', 'Sur la vague', 'Plus longue vague', 'Vitesse max']) {
  check(`surf, général : « ${label} »`, general.includes(label), general.slice(0, 200));
}
check('surf, général : sans rame, retour au pic ni distance totale', !/Vitesse de rame|Retour au pic|Distance totale/.test(general), general);

// --- 5. Téléphone ---
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go(paths.voile, 7000);
check('390 px : voile sans débordement', (await overflow()) <= 0);
await setAdvanced(true);
check('390 px : « avancé » ouvert, sans débordement', (await overflow()) <= 0);
await shoot('general-voile-390');
await setAdvanced(false);
await clickButton(panelOf('Général'), 'Régler');
await settle({ max: 1200 });
check('390 px : « Régler » ouvre la carte en plein écran avec la boussole', await evaluate(`Boolean(document.querySelector('.an-map-overlay .an-wind__dial'))`));
await shoot('general-vent-390');
const cadre390 = await evaluate(`(() => { const r = document.querySelector('.an-map-overlay .an-wind__dial').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; })()`);
check('390 px : la boussole est entière dans l’écran', cadre390.r > cadre390.l && cadre390.b > cadre390.t && cadre390.l >= 0 && cadre390.r <= 390 && cadre390.t >= 0 && cadre390.b <= 844, JSON.stringify(cadre390));
// Brouillon en attente (poignée tirée), puis poignée à 0° : sous le bandeau et sous la barre « Non enregistré », passée dans la carte agrandie.
const fin0 = await tirer('.an-map-overlay', 90);
await mouse('mouseReleased', ...fin0);
await settle({ max: 1200 });
const fin00 = await tirer('.an-map-overlay', 0);
const p390 = await poignee('.an-map-overlay');
check('390 px : la poignée est sur le cercle', p390.valide && Math.abs(p390.dist - p390.R) <= 4, JSON.stringify({ dist: p390.dist, R: p390.R }));
check('390 px : poignée à 0° sous le bandeau du réglage, sans recouvrement', p390.valide && !sePose(p390.h, p390.bandeau) && p390.h.t >= p390.bandeau.b - 1, JSON.stringify({ h: p390.h, bandeau: p390.bandeau }));
check('390 px : poignée à 0° sans recouvrir la barre « Non enregistré »', pleine(p390.save) && !sePose(p390.h, p390.save), JSON.stringify({ h: p390.h, save: p390.save }));
check('390 px : la barre « Non enregistré » est dans la carte agrandie, une seule à l’écran',
  await evaluate(`document.querySelectorAll('.ui-savebar').length === 1 && Boolean(document.querySelector('.an-map-overlay .an-map-tools__save .ui-savebar'))`));
await mouse('mouseReleased', ...fin00);
await settle({ max: 1200 });
await clickButton(`document.querySelector('.an-map-overlay .an-wind')`, 'Polaire');
await settle({ max: 1200 });
const pol = await evaluate(`(() => { const p = document.querySelector('.an-map-overlay .an-wind__polar')?.getBoundingClientRect(); const t = document.querySelector('.shell-tabbar')?.getBoundingClientRect(); return { polaireBas: p ? p.bottom : null, barreHaut: t ? t.top : null }; })()`);
check('390 px : la polaire est entière au-dessus de la barre de navigation', pol.polaireBas !== null && pol.barreHaut !== null && pol.polaireBas <= pol.barreHaut, JSON.stringify(pol));
await shoot('general-polaire-390');
await clickButton(`document.querySelector('.an-map-overlay .an-wind')`, 'Terminé');
await wait(500);
check('390 px : « Terminé » ferme la carte agrandie', !(await evaluate(`Boolean(document.querySelector('.an-map-overlay'))`)));

// --- 6. Une tuile de « général » ouvre puis referme son onglet (lot 234, repris de Gtracker ; après le dernier relevé de texte) ---
/**
 * Tuile (bouton ou bloc) dont le libellé est `label`, ou `label` suivi d'une parenthèse (« Temps en vol (≥8 nds) »
 * porte son seuil) : balise, classe de lien, nom lu par l'accessibilité.
 */
const tuile = (label) => evaluate(`(() => {
  const voulu = ${JSON.stringify(label)};
  const l = [...document.querySelectorAll('.an-sheet__stat-label')].find((x) => { const s = x.textContent.trim(); return s === voulu || s.startsWith(voulu + ' ('); });
  const s = l?.closest('.an-sheet__stat');
  return s ? { tag: s.tagName, lien: s.classList.contains('an-sheet__stat--link'), aria: s.getAttribute('aria-label'), expanded: s.getAttribute('aria-expanded') } : null;
})()`);
const clickTuile = (label) => evaluate(`(() => {
  const l = [...document.querySelectorAll('.an-sheet__stat-label')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
  const s = l?.closest('button.an-sheet__stat--link');
  if (!s) return false;
  s.click();
  return true;
})()`);
/** Cadre du panneau d'onglet ancré `#an-onglet-<cle>`, ou null ; et ceux des barres collées. */
const cadreOnglet = (cle) => evaluate(`(() => {
  const e = document.getElementById('an-onglet-${cle}');
  if (!e) return null;
  const r = e.getBoundingClientRect();
  const q = (sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && b.height > 0 ? { t: b.top, b: b.bottom } : null; };
  return { top: r.top, bottom: r.bottom, h: innerHeight, save: q('.ui-savebar--dirty'), tabbar: q('.shell-tabbar') };
})()`);
const relie = (t, onglet) => t?.tag === 'BUTTON' && t.lien && new RegExp(`Ouvrir l.onglet ${onglet}$`).test(t.aria ?? '');
const bloc = (t) => t !== null && t.tag === 'DIV' && !t.lien;

await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await go(paths.voile, 7000);
const virements = await tuile('Virements réussis');
check('tuile : voile, « Virements réussis » est un bouton relié aux manœuvres', relie(virements, 'manœuvres'), JSON.stringify(virements));
// Session sur foil : les cinq tuiles du premier bloc ouvrent l'onglet vols.
for (const label of ['Distance en vol', 'Temps total', 'Temps en vol', 'Ratio de vol', 'Moyenne en vol']) {
  const t = await tuile(label);
  check(`tuile : voile sur foil, « ${label} » est un bouton relié aux vols`, relie(t, 'vols'), JSON.stringify(t));
}
check('tuile : avant le toucher, ni panneau manœuvres ni « avancé » déplié', (await cadreOnglet('manoeuvres')) === null && !(await advancedOpen()));
check('tuile : le clic sur « Virements réussis » trouve son bouton', await clickTuile('Virements réussis'));
await settle({ max: 1500 });
const cadreM = await cadreOnglet('manoeuvres');
check('tuile : voile, le panneau #an-onglet-manoeuvres est là', cadreM !== null);
check('tuile : voile, « avancé » est déplié', await advancedOpen());
check('tuile : voile, « général » reste ouvert', (await panel('Général')) !== '(absent)');
check('tuile : voile, le haut du panneau manœuvres est dans la fenêtre', cadreM !== null && cadreM.top >= 0 && cadreM.top < cadreM.h, JSON.stringify(cadreM));
const ouvert = await tuile('Virements réussis');
check('tuile : voile, après le premier toucher aria-expanded="true" et « Fermer l\'onglet manœuvres »', ouvert?.expanded === 'true' && /Fermer l.onglet manœuvres$/.test(ouvert.aria ?? ''), JSON.stringify(ouvert));
// Second toucher : l'onglet se referme, « avancé » et « général » restent, la page ne bouge pas.
const scrollAvant = await evaluate(`Math.round(scrollY)`);
check('tuile : voile, le second toucher trouve son bouton', await clickTuile('Virements réussis'));
await settle({ max: 1500 });
const ferme = await tuile('Virements réussis');
check('tuile : voile, second toucher : plus de #an-onglet-manoeuvres', (await cadreOnglet('manoeuvres')) === null);
check('tuile : voile, second toucher : « avancé » toujours déplié', await advancedOpen());
check('tuile : voile, second toucher : « général » toujours ouvert', (await panel('Général')) !== '(absent)');
check('tuile : voile, second toucher : scrollY inchangé', Math.round(await evaluate(`scrollY`)) === scrollAvant, `${scrollAvant} -> ${await evaluate('scrollY')}`);
check('tuile : voile, second toucher : aria-expanded="false"', ferme?.expanded === 'false', JSON.stringify(ferme));

await go(paths.surf, 6000);
const vagues = await tuile('Vagues');
check('tuile : surf, « Vagues » est un bouton relié', relie(vagues, 'vagues'), JSON.stringify(vagues));
check('tuile : surf, « Durée de la session » reste un bloc', bloc(await tuile('Durée de la session')), JSON.stringify(await tuile('Durée de la session')));
check('tuile : surf, le clic sur « Vagues » trouve son bouton', await clickTuile('Vagues'));
await settle({ max: 1500 });
const cadreV = await cadreOnglet('vagues');
check('tuile : surf, le panneau #an-onglet-vagues est là', cadreV !== null);
check('tuile : surf, le haut du panneau vagues est dans la fenêtre', cadreV !== null && cadreV.top >= 0 && cadreV.top < cadreV.h, JSON.stringify(cadreV));

// Course : le dénivelé ouvre les zones de pente ; distance, temps, moyenne et « Meilleur 1 km » (onglet « tops » caché à pied) restent des blocs.
await go(paths.course, 8000);
const denivele = await tuile('Dénivelé');
check('tuile : course, « Dénivelé » est un bouton relié aux zones de pente', relie(denivele, 'zones de pente'), JSON.stringify(denivele));
for (const label of ['Distance', 'Temps de parcours', 'Moyenne en mouvement', 'Meilleur 1 km']) {
  check(`tuile : course, « ${label} » reste un bloc`, bloc(await tuile(label)), JSON.stringify(await tuile(label)));
}
check('tuile : course, le clic sur « Dénivelé » trouve son bouton', await clickTuile('Dénivelé'));
await settle({ max: 1500 });
check('tuile : course, le panneau #an-onglet-zones est là, « général » gardé', (await cadreOnglet('zones')) !== null && (await panel('Général')) !== '(absent)');
check('tuile : course, second toucher : les zones se referment', (await clickTuile('Dénivelé')) && (await settle({ max: 1500 }), (await cadreOnglet('zones')) === null));

// Vélo : les meilleurs segments ouvrent « tops » (natif à vélo).
await go(paths.velo, 8000);
const cinqMin = await tuile('Meilleures 5 min');
check('tuile : vélo, « Meilleures 5 min » est un bouton relié aux tops', relie(cinqMin, 'tops'), JSON.stringify(cinqMin));
check('tuile : vélo, « Distance » reste un bloc', bloc(await tuile('Distance')), JSON.stringify(await tuile('Distance')));
check('tuile : vélo, le clic sur « Meilleures 5 min » trouve son bouton', await clickTuile('Meilleures 5 min'));
await settle({ max: 1500 });
check('tuile : vélo, le panneau #an-onglet-tops est là', (await cadreOnglet('tops')) !== null);

// Téléphone, brouillon ouvert (vent tiré sur la carte) : la barre « Non enregistré » en haut, la barre du bas.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go(paths.voile, 7000);
await clickButton(panelOf('Général'), 'Régler');
await settle({ max: 1200 });
const finT = await tirer('.an-map-overlay', 90);
await mouse('mouseReleased', ...finT);
await settle({ max: 1200 });
await clickButton(`document.querySelector('.an-map-overlay .an-wind')`, 'Terminé');
await wait(500);
check('tuile : 390 px, le brouillon est ouvert (barre « Non enregistré »)', (await cadreOnglet('manoeuvres')) === null && await evaluate(`document.querySelector('.ui-savebar--dirty')?.getBoundingClientRect().height > 0`));
check('tuile : 390 px, le clic sur « Virements réussis » trouve son bouton', await clickTuile('Virements réussis'));
await settle({ max: 1500 });
await wait(600);
const cadreT = await cadreOnglet('manoeuvres');
console.log('tuile, 390 px :', JSON.stringify(cadreT));
check('tuile : 390 px, le panneau manœuvres est là', cadreT !== null);
check('tuile : 390 px, haut du panneau sous la barre « Non enregistré »', cadreT !== null && cadreT.save !== null && cadreT.top >= cadreT.save.b - 1, JSON.stringify(cadreT));
check('tuile : 390 px, haut du panneau au-dessus de la barre du bas', cadreT !== null && cadreT.tabbar !== null && cadreT.top < cadreT.tabbar.t, JSON.stringify(cadreT));
await shoot('general-tuile-390');

// --- 7. Phrase de fin de sortie (lot 344) : cinq courses plus anciennes, plus courtes et plus rapides ---
const phrase = () => evaluate(`document.querySelector('.an-carte-panels [data-phrase]')?.textContent.trim() ?? null`);
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await go(paths.course, 8000);
check('phrase : rien tant que la course est seule', (await phrase()) === null, await phrase());
await go('/course', 3000);
const passees = coursesPassees();
for (const c of passees) {
  await importGpx(c.gpx, c.nom);
  await waitFor(async () => (await records()).some((r) => Math.abs((r.summary?.startMs ?? 0) - c.debutMs) < 2000), { timeout: 6000, label: c.nom });
}
await settle({ max: 2000 });
await go(paths.course, 8000);
const dite = await waitFor(phrase, { timeout: 5000, label: 'phrase' });
check('phrase : la plus longue des six courses', /^7,[12] km, votre record$/.test(dite ?? ''), dite);
check('phrase : entre le titre et les chiffres de « général », une seule fois',
  await evaluate(`document.querySelectorAll('[data-phrase]').length === 1 && document.querySelector('[data-phrase]').nextElementSibling?.querySelector('.an-sheet__stat-label, .an-sheet__stat') !== null`));
await shoot('general-phrase');
await evaluate(`document.querySelector('.an-sheet__head .ui-more__button')?.click(); 'ok'`);
await evaluate(`[...document.querySelectorAll('.an-sheet__head .ui-more__panel button')].find((x) => x.textContent.trim() === "Partager l'image")?.click(); 'ok'`);
const partage = await waitFor(`document.querySelector('.share-dialog')?.innerText ?? null`, { timeout: 5000, label: 'fenêtre de partage' });
check('phrase : absente des chiffres de l\'image de partage', partage !== null && !/votre record/.test(partage), partage?.slice(0, 200));
const premiere = (await records()).find((r) => Math.abs((r.summary?.startMs ?? 0) - passees[0].debutMs) < 2000);
await go(`/course/analyse?session=${encodeURIComponent(premiere?.gpx ?? '')}`, 8000);
check('phrase : rien sur la première course rouverte, celles d\'après ne comptent pas', (await panel('Général')) !== '(absent)' && (await phrase()) === null, await phrase());

console.log('\n--- console (erreurs, avertissements) ---');
logs.forEach((l) => console.log(l));
await finish('Tout passe.');
