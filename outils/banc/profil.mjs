// Banc de test : la page « Profil » (demandes du 18/10, du 19/10 et du 20/10), une période en un coup d'œil.
// Usage : node profil.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau. Le script écrit lui-même six sessions synthétiques de 20 min, datées en jours
// avant aujourd'hui (deux courses, une sortie à vélo en côte et une de wingfoil récentes, une course et une sortie à
// vélo de l'an passé), les importe par la page Course, et vérifie :
//  1. l'accueil (`/accueil`) : plus de graphe d'activités, ni de ligne « Profil » ; le logo de la barre du haut ouvre le
//     Profil, à la racine (page de base, lot 238) ;
//  2. la période en tête (bouton glissant), « Année » au départ : distance (somme des vitesses × durées, à 5 % près),
//     sport préféré (la course, avec son dessin, qui ouvre sa bibliothèque), D+ de la côte seule, nombre de sessions du graphe ; l'anneau et sa légende (une part par activité, la course à 50 %) ;
//     le graphe d'activités en bas, sans barre de période à lui ;
//  3. les autres périodes règlent toute la page : « 30 jours » (trois sessions), « Depuis le début » (les six, une
//     barre par mois), choix retenu au rechargement par l'ancienne adresse `/profil`, renvoyée à la racine ;
//  4. une ligne de la légende ouvre la bibliothèque filtrée sur son activité ;
//  5. à 390×844 : rien ne déborde, chiffres en une bande de deux sur deux, détail par activité retenu déplié ; barre du bas Profil, Sport, Statistiques, Réglages, la case « Profil » ouvre la page, allumée ;
//     le retour d'Android : accueil, Statistiques, Réglages, Enregistrer → Profil, bibliothèque et Planifier → accueil, rien au-dessus du Profil ;
//     à 320 px, aucune case de la bande ne sort de l'écran (la bande « qui dépasse » de la maquette du 22/10) ;
//  6. cinq activités de plus (huit en tout) : « Autres (3) » dans l'anneau ; le toucher ouvre le détail replié et y
//     déplie ses trois activités, en retrait, dont une ouvre sa bibliothèque ; la ligne « Autres » les replie ;
//  7. la photo (22/10) : au départ le dessin du sport préféré ; toucher la photo ouvre le choix des seize dessins ;
//     un dessin choisi, puis une image importée (réduite à 256 px, en JPEG), tous deux retenus au rechargement ;
//     « Retirer » rend le dessin du sport préféré ;
//  8. le spot préféré (lot 251) : aucun médaillon sans lieu ; un lieu corrigé par « Renommer » le fait paraître, en
//     losange au croisement des quatre cases, sur ordinateur, à 390 et à 320 px.
import { connect } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node profil.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

// --- Protocole (lib/cdp.mjs) ---
const { send, evaluate, go: goRaw, settle, waitFor, wait, records, shoot, logs, close } = await connect({ port, width: 1400, height: 1000, shotDir });
/** Navigation, puis attente du premier rendu de l'application : sous charge, `settle` seul peut rendre la main avant. */
const go = async (path, max) => {
  const ms = await goRaw(path, max);
  await waitFor(`Boolean(document.querySelector('.shell-main'))`, { timeout: 5000, every: 50, label: 'premier rendu' });
  return ms;
};
// Rangée « avancé » des analyses ouverte d'office, onglets posés dans `tracker.sections` rejoués à chaque analyse (`lib/onglets.mjs`, 05/11) ; `general.mjs` éprouve la rangée fermée.
await send('Page.addScriptToEvaluateOnNewDocument', { source: ONGLETS });
// Sortie propre à ce script (« OK » et « : détail » toujours montrés) : gardée telle quelle pour que le relevé reste comparable.
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}${detail ? ` : ${detail}` : ''}`);
};

// --- Sessions synthétiques : 20 min en ligne droite vers l'est, à 1 Hz, à 10 h du jour voulu ---
const day = (daysAgo) => {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  d.setHours(10, 0, 0, 0);
  return d.getTime();
};
/** `climbM` : montée régulière sur toute la session (altitude de 50 m à 50 + climbM). */
const gpxOf = (type, daysAgo, speedMs, climbM = 0) => {
  const t0 = day(daysAgo);
  const points = [];
  for (let k = 0; k <= 1200; k++) {
    const ele = (50 + (climbM * k) / 1200).toFixed(1);
    points.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * speedMs) / 80500).toFixed(7)}"><ele>${ele}</ele><time>${new Date(t0 + k * 1000).toISOString()}</time></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${type} ${daysAgo}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
// Les quatre premières dans l'année en cours, les deux dernières l'an passé : le script n'a de sens qu'après le
// 30 mars (une sortie à 92 jours) et avant que 345 jours ne repassent dans l'année (toujours vrai).
const SESSIONS = [
  // La sortie de wingfoil a elle aussi une altitude qui monte (dérive du GPS sur l'eau) : son D+ ne compte pas (lot 337).
  ['running', 2, 3.4], ['running', 16, 3.0], ['cycling', 9, 6, 200], ['wingfoil', 92, 9, 300],
  ['running', 400, 3.0], ['cycling', 430, 6],
];
const yearOf = (daysAgo) => new Date(day(daysAgo)).getFullYear();
const thisYear = new Date().getFullYear();
const current = SESSIONS.filter(([, d]) => yearOf(d) === thisYear);
const previous = SESSIONS.filter(([, d]) => yearOf(d) === thisYear - 1);
if (current.length !== 4 || previous.length !== 2) {
  console.error(`Dates hors du cadre du script (${current.length} sessions cette année, ${previous.length} l'an passé).`);
  process.exit(1);
}
const kmOf = (list) => list.reduce((n, [, , v]) => n + v * 1200, 0) / 1000;

const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const figures = () => evaluate(`[...document.querySelectorAll('.profile-figure')].map((f) => f.querySelector('.profile-figure__value')?.textContent ?? '')`);
const legend = () => evaluate(`[...document.querySelectorAll('.profile-legend li')].map((li) => li.textContent)`);
const search = () => evaluate('location.pathname + location.search');
const overflow = () => evaluate('document.documentElement.scrollWidth > window.innerWidth');
const pick = (label) => evaluate(`(() => {
  const b = [...document.querySelectorAll('.profile-periods [role=radio]')].find((el) => el.textContent.replace(/\\u00a0/g, ' ').trim() === ${JSON.stringify(label)});
  if (!b) return false;
  b.click();
  return true;
})()`);
const pressed = () => evaluate(`document.querySelector('.profile-periods [role=radio][aria-checked=true]')?.textContent.replace(/\\u00a0/g, ' ').trim() ?? null`);
const favorite = () => text('.profile-figure__name');
const chartCount = () => text('.actchart__head span');
/** Nombre lu à la française : espaces fines de milliers, virgule décimale. */
const parseFr = (s) => Number((s ?? '').replace(/[^\d,]/g, '').replace(',', '.'));

// --- Mise en place ---
await go('/course', 5000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 3000, every: 50 });
console.log('import :', await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  if (!input) return 'absent';
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(SESSIONS.map(([type, d, v, c]) => [`${type}-${d}.gpx`, gpxOf(type, d, v, c)]))}) {
    dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  }
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`));
await waitFor(async () => (await records())?.length === SESSIONS.length, { timeout: 12000, label: 'fiches' });
await settle({ max: 2000, label: 'import' });

// 1. Accueil.
await go('/accueil');
check('accueil : plus de graphe d\'activités', (await evaluate(`!!document.querySelector('.actchart')`)) === false);
// Fond de la page : motif tuilé (`.page-backdrop`) ou image d'une famille qui en a une (`.page-field`, voile et course à pied, lot 261).
const backdrop = () => evaluate(`document.querySelector('.page-backdrop, .page-field')?.getAttribute('class')`);
// Fond des pages hors sport (lot 3 du 23/10) : le motif de la famille du sport préféré de toutes les sessions, la course.
check('accueil : fond de la famille du sport préféré', (await backdrop()) === 'page-field page-field--course', await backdrop());
check('accueil : plus de ligne « Profil » (demande du 19/10)', !(await evaluate(`[...document.querySelectorAll('.home-link')].some((el) => el.textContent.trim() === 'Profil')`)));
const opened = await evaluate(`(() => {
  const a = document.querySelector('.shell-brand');
  if (!a) return false;
  a.click();
  return true;
})()`);
check('barre du haut : le logo, sans lien « Profil »', opened && !(await evaluate(`[...document.querySelectorAll('.shell-toplink')].some((el) => el.textContent.trim() === 'Profil')`)));
await settle({ max: 1500 });
check('le logo ouvre la page, à la racine', (await search()) === '/', await search());
check('barre du haut : aucun lien allumé au Profil', !(await evaluate(`[...document.querySelectorAll('.shell-toplink')].some((a) => a.classList.contains('active'))`)));

// 2. L'année en cours.
check('titre : la bande de bienvenue (lot 277)', (await text('.welcome-title')) === 'Bienvenue', await text('.welcome-title'));
check('périodes en tête, « Année » au départ', (await evaluate(`[...document.querySelectorAll('.profile-periods [role=radio]')].map((b) => b.textContent.replace(/\\u00a0/g, ' ').trim()).join(' | ')`))
  === 'Semaine | 30 jours | 6 mois | Année | Depuis le début' && (await pressed()) === 'Année', await pressed());
check("plus de flèches d'année", (await evaluate(`!!document.querySelector('.profile-year')`)) === false);
check("le graphe n'a plus sa propre barre de période", (await evaluate(`!!document.querySelector('.actchart__periods')`)) === false);
let [count, distance, gain] = await figures();
check('nombre d\'activités de l\'année, en tête de la bande', count === '4', count);
const km = parseFr(distance);
check('distance de l\'année, en km', distance?.endsWith('km') && Math.abs(km - kmOf(current)) / kmOf(current) < 0.05, `${distance} pour ${kmOf(current).toFixed(1)} attendus`);
check('plus de case « Temps »', !(await evaluate(`[...document.querySelectorAll('.profile-figure .ui-eyebrow')].some((e) => e.textContent === 'Temps')`)));
check('sport préféré : la course, avec son dessin', (await favorite()) === 'Course'
  && (await evaluate(`!!document.querySelector('.profile-figure--link svg.profile-figure__art path')`)), await favorite());
const gainM = parseFr(gain);
check('D+ de l\'année : la côte à vélo seule, sans l\'altitude relevée sur l\'eau', gain?.endsWith('m') && gainM > 150 && gainM < 230, gain);
check('nombre de sessions (graphe)', (await chartCount()) === '4 sessions', await chartCount());
const ordre = await evaluate(`[...document.querySelectorAll('.profile > *')].map((el) => (el.getAttribute('class') ?? '').split(' ')[0] || el.tagName).join(' > ')`);
check('ordre : fond, en-tête, niveau, période, chiffres, répartition, graphe, carte des sorties', /^page-field > ui-photo-banner > profile-level > ui-segmented.*profile-figures.*profile-split.*actchart > outings-tile > profile-root$/.test(ordre ?? ''), ordre);
check('Profil : fond de la famille du sport préféré', (await backdrop()) === 'page-field page-field--course', await backdrop());
check('détail par activité replié au départ', (await evaluate(`document.querySelector('.profile-fold')?.getAttribute('aria-expanded')`)) === 'false'
  && (await legend()).length === 0);
await evaluate(`document.querySelector('.profile-fold').click()`);
await wait(300);
let rows = await legend();
check('légende : une ligne par activité, la course en tête à 50 %', rows?.length === 3 && rows[0].endsWith('50 %') && rows[0].includes('40 min')
  && rows.slice(1).every((r) => r.endsWith('25 %')), JSON.stringify(rows));
check('anneau : trois parts', (await evaluate(`document.querySelectorAll('.profile-donut circle').length`)) === 3);
check('centre de l\'anneau : le total', (await text('.profile-donut__center')) === 'Total1 h 20', await text('.profile-donut__center'));
await evaluate(`document.querySelector('.profile-legend li').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
await wait(200);
check('survol d\'une ligne : sa part au centre', (await text('.profile-donut__center'))?.endsWith('40 min50 %'), await text('.profile-donut__center'));
await evaluate(`document.querySelector('.profile-legend li').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))`);
await shoot('profil-ordinateur');

// 3. Les autres périodes règlent toute la page.
const recent = SESSIONS.filter(([, d]) => d <= 29);
check('« 30 jours »', await pick('30 jours'));
await wait(500);
[, distance] = await figures();
check('30 jours : chiffres', Math.abs(parseFr(distance) - kmOf(recent)) / kmOf(recent) < 0.05 && (await favorite()) === 'Course' && (await chartCount()) === '3 sessions',
  `${distance} ; ${await favorite()} ; ${await chartCount()}`);
rows = await legend();
check('30 jours : légende sans le wingfoil', rows?.length === 2, JSON.stringify(rows));
check('30 jours : une barre par jour', (await evaluate(`document.querySelectorAll('.actchart__bar').length`)) === 30);
check('« Depuis le début »', await pick('Depuis le début'));
await wait(500);
[count, distance] = await figures();
check('depuis le début : six activités', count === '6', count);
check('depuis le début : les six sessions', Math.abs(parseFr(distance) - kmOf(SESSIONS)) / kmOf(SESSIONS) < 0.05 && (await text('.profile-donut__center')) === 'Total2 h 00'
  && (await chartCount()) === '6 sessions', `${distance} ; ${await text('.profile-donut__center')} ; ${await chartCount()}`);
check('depuis le début : un mois par barre', (await text('.actchart__head h2')) === 'Depuis le début, par mois'
  && (await evaluate(`document.querySelectorAll('.actchart__bar').length`)) >= 14, await text('.actchart__head h2'));
await go('/profil');
check("l'ancienne adresse /profil renvoie à la racine", (await search()) === '/', await search());
check('choix retenu au rechargement', (await pressed()) === 'Depuis le début', await pressed());
check('« Année » de nouveau', await pick('Année'));
await wait(500);
check("retour à l'année", (await chartCount()) === '4 sessions', await chartCount());

// 4. Le sport préféré, puis une ligne de la légende, ouvrent la bibliothèque de leur activité.
await evaluate(`document.querySelector('.profile-figure--link').click()`);
await settle({ max: 1500 });
check('le sport préféré ouvre sa bibliothèque', (await search())?.startsWith('/course?activite=running'), await search());
await go('/');
await evaluate(`document.querySelector('.profile-legend__row').click()`);
await settle({ max: 1500 });
check('la ligne ouvre la bibliothèque filtrée', (await search())?.startsWith('/course?activite='), await search());

// 5. Téléphone.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go('/');
check('390 px : rien ne déborde', !(await overflow()));
/** Bande des chiffres : deux cases sur deux lignes, aucune hors de l'écran. */
const twoByTwo = () => evaluate(`(() => {
  const f = [...document.querySelectorAll('.profile-figure')].map((el) => el.getBoundingClientRect());
  return f.length === 4 && Math.abs(f[1].top - f[0].top) < 1 && Math.abs(f[3].top - f[2].top) < 1 && f[2].top > f[0].top
    && f.every((r) => r.left >= 0 && r.right <= window.innerWidth);
})()`);
check('390 px : chiffres en deux sur deux, dans l\'écran', await twoByTwo());
const periodsFit = () => evaluate(`(() => { const r = document.querySelector('.profile-periods'); return r.scrollWidth <= r.clientWidth; })()`);
check('390 px : les cinq périodes tiennent sans défiler', await periodsFit());
check('390 px : détail par activité toujours déplié (état retenu)', (await legend()).length === 3);
await shoot('profil-telephone');
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
await go('/');
check('320 px : rien ne déborde, la bande non plus', !(await overflow()) && (await twoByTwo()));
check('320 px : les cinq périodes tiennent sans défiler', await periodsFit());
check('320 px : aucun chiffre plus large que sa case', await evaluate(`[...document.querySelectorAll('.profile-figure__value')].every((v) => v.scrollWidth <= v.clientWidth + 1)`));
await shoot('profil-320');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await go('/accueil');
const tab = `[...document.querySelectorAll('.shell-tabbar .shell-tab')].find((t) => t.textContent.trim() === 'Profil')`;
check('barre du bas : Profil, Sport, Statistiques, Réglages',
  (await evaluate(`[...document.querySelectorAll('.shell-tabbar .shell-tab')].map((t) => t.textContent.trim()).join(' | ')`)) === 'Profil | Sport | Statistiques | Réglages');
await evaluate(`${tab}.click()`);
await settle({ max: 1000 });
check('la case Profil ouvre la page, allumée', (await search()) === '/' && (await evaluate(`${tab}.classList.contains('active')`)), await search());
check('390 px : barre du bas sans débordement', !(await overflow()));
// Retour d'Android (`trackerBack`, lot 238) : l'accueil remonte au Profil, une bibliothèque et Planifier à l'accueil,
// Statistiques, Réglages, Enregistrer et la carte des sorties au Profil ; rien au-dessus du Profil.
const back = () => evaluate(`window.trackerBack ? window.trackerBack() : 'absent'`);
for (const [from, to] of [['/accueil', '/'], ['/voile', '/accueil'], ['/itineraires', '/accueil'], ['/statistiques', '/'], ['/parametres', '/'], ['/enregistrer', '/'], ['/carte', '/']]) {
  await go(from);
  const outcome = await back();
  const arrived = await waitFor(`location.pathname === ${JSON.stringify(to)}`, { timeout: 3000 });
  check(`retour : ${from} mène à ${to}`, outcome === 'page' && arrived === true, `${outcome}, ${await search()}`);
}
await go('/');
check('retour : rien au-dessus du Profil', (await back()) === 'none' && (await search()) === '/', await search());

// 6. « Autres » : cinq activités de plus, 20 min chacune, cette semaine.
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
const EXTRA = [['windsurf', 3, 8], ['kite', 4, 9], ['bateau', 5, 4], ['run-intervals', 6, 3.5], ['surf', 7, 3]];
await go('/course', 4000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 3000, every: 50 });
console.log('import des cinq de plus :', await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  if (!input) return 'absent';
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(EXTRA.map(([type, d, v]) => [`${type}-${d}.gpx`, gpxOf(type, d, v)]))}) {
    dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
  }
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`));
await waitFor(async () => (await records())?.length === SESSIONS.length + EXTRA.length, { timeout: 12000, label: 'fiches' });
await settle({ max: 2000, label: 'import' });
await go('/');
// Détail replié d'abord, pour voir le toucher sur « Autres » l'ouvrir.
if ((await evaluate(`document.querySelector('.profile-fold')?.getAttribute('aria-expanded')`)) === 'true') await evaluate(`document.querySelector('.profile-fold').click()`);
await wait(300);
check('anneau : six parts, la dernière grise', (await evaluate(`document.querySelectorAll('.profile-donut circle').length`)) === 6
  && (await evaluate(`[...document.querySelectorAll('.profile-donut circle')].at(-1).getAttribute('stroke')`)) === '#9aa0a6');
await evaluate(`[...document.querySelectorAll('.profile-donut circle')].at(-1).dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
await wait(400);
check('toucher « Autres » : centre sur son total', (await text('.profile-donut__center')) === 'Autres (3)1 h 0033 %', await text('.profile-donut__center'));
check('toucher « Autres » : le détail s\'ouvre', (await evaluate(`document.querySelector('.profile-fold')?.getAttribute('aria-expanded')`)) === 'true');
const subs = () => evaluate(`[...document.querySelectorAll('.profile-legend__sub')].map((li) => li.textContent)`);
check('… et ses trois activités dépliées, en retrait', (await subs())?.length === 3 && (await subs()).every((r) => r.includes('20 min')), JSON.stringify(await subs()));
await shoot('profil-autres');
await evaluate(`[...document.querySelectorAll('.profile-legend li')].find((li) => li.textContent.startsWith('Autres')).querySelector('button').click()`);
await wait(300);
check('la ligne « Autres » les replie', (await subs())?.length === 0);
await evaluate(`[...document.querySelectorAll('.profile-legend li')].find((li) => li.textContent.startsWith('Autres')).querySelector('button').click()`);
await wait(300);
await evaluate(`document.querySelector('.profile-legend__sub button').click()`);
await settle({ max: 1500 });
check('une activité d\'« Autres » ouvre sa bibliothèque', /^\/(voile|course|fractionne|surf|velo)\?activite=/.test((await search()) ?? ''), await search());

// 7. La photo.
await go('/');
const avatarState = () => evaluate(`(() => {
  const b = document.querySelector('.profile-head__avatar');
  const img = b?.querySelector('img');
  if (img) return 'photo ' + img.naturalWidth + ' ' + img.getAttribute('src').slice(0, 15);
  const disc = b?.querySelector('.profile-avatar__disc');
  return disc ? 'dessin ' + disc.style.background + (disc.querySelector('svg path') ? ' tracé' : '') : 'rien';
})()`);
const before = await avatarState();
check('photo au départ : le dessin du sport préféré, à sa couleur', /^dessin .+ tracé$/.test(before ?? ''), before);
await evaluate(`document.querySelector('.profile-head__avatar').click()`);
await wait(300);
check('toucher la photo ouvre le choix des seize dessins', (await evaluate(`document.querySelectorAll('.avatar-picker__choice').length`)) === 16);
await evaluate(`document.querySelector('.avatar-picker__choice[aria-label="Kitesurf"]').click()`);
await wait(300);
check('un dessin choisi : le choix se ferme, la photo suit', !(await evaluate(`!!document.querySelector('.avatar-picker')`)) && (await avatarState()) === 'dessin var(--voile) tracé', await avatarState());
await go('/');
check('… retenu au rechargement', (await avatarState()) === 'dessin var(--voile) tracé', await avatarState());
await evaluate(`document.querySelector('.profile-head__avatar').click()`);
await wait(300);
check('le dessin choisi est cerclé', (await evaluate(`document.querySelector('.avatar-picker__choice[aria-pressed=true]')?.getAttribute('aria-label')`)) === 'Kitesurf');
console.log('image importée :', await evaluate(`(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = 500;
  const g = canvas.getContext('2d');
  g.fillStyle = '#d11a1a'; g.fillRect(0, 0, 800, 500);
  g.fillStyle = '#ffffff'; g.fillRect(300, 150, 200, 200);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const input = document.querySelector('.avatar-picker input[type=file]');
  if (!input) return 'champ absent';
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'moi.png', { type: 'image/png' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`));
await settle({ max: 1500 });
check('image importée : réduite à 256 px, en JPEG, le choix fermé', (await avatarState()) === 'photo 256 data:image/jpeg' && !(await evaluate(`!!document.querySelector('.avatar-picker')`)), await avatarState());
await go('/');
check('… retenue au rechargement', (await avatarState()) === 'photo 256 data:image/jpeg', await avatarState());
await shoot('profil-photo');
await evaluate(`document.querySelector('.profile-head__avatar').click()`);
await wait(300);
await evaluate(`[...document.querySelectorAll('.avatar-picker button')].find((b) => b.textContent.trim() === 'Retirer').click()`);
await wait(300);
check('« Retirer » rend le dessin du sport préféré', (await avatarState()) === before, await avatarState());

// 8. Spot préféré (lot 251) : sans lieu jusqu'ici (requêtes de lieu coupées), aucun médaillon ; « Renommer » la course
// d'il y a deux jours en « Course · Les Aresquiers » donne un lieu corrigé, repris par les sessions parties du même
// endroit ; le Profil montre alors le médaillon en losange au croisement des quatre cases, la colonne de droite alignée
// à droite, aucun texte de case sous le losange, sur ordinateur (bande en deux sur deux), à 390 et à 320 px.
console.log('\n== 8. Spot préféré');
await go('/');
check('sans lieu : pas de médaillon', !(await evaluate(`!!document.querySelector('.profile-spot')`)));
const spotFile = (await records()).find((r) => r.summary?.startMs === day(2))?.gpx;
await go(`/course/analyse?session=${encodeURIComponent(spotFile ?? '')}`, 4000);
await waitFor(`Boolean(document.querySelector('.an-name-line'))`, { timeout: 4000, label: 'en-tête' });
console.log('Renommer :', await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Renommer'); if (!b) return 'absent'; b.click(); return 'ok'; })()`));
await wait(200);
await evaluate(`(() => { const i = document.querySelector('.an-name-input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Course · Les Aresquiers'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(150);
await evaluate(`document.querySelector('.an-name-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
await waitFor(async () => (await records()).some((r) => r.place?.source === 'user'), { timeout: 3000, label: 'lieu corrigé' });
await settle({ max: 2000, label: 'lieux appris' });
console.log('lieux :', (await records()).map((r) => r.place ? `${r.place.name} (${r.place.source})` : 'aucun').sort().join(' | '));
await go('/');
await evaluate(`[...document.querySelectorAll('.profile-periods button')].find((b) => b.textContent.trim() === 'Année')?.click()`);
await settle({ max: 1000 });
/** Médaillon : texte, couleur du liseré, centre au croisement des cases, colonne de droite à droite, rien dessous. */
const spotState = () => evaluate(`(() => {
  const spot = document.querySelector('.profile-figures .profile-spot');
  if (!spot) return null;
  const f = [...document.querySelectorAll('.profile-figure')].map((el) => el.getBoundingClientRect());
  const s = spot.getBoundingClientRect();
  const cx = s.left + s.width / 2, cy = s.top + s.height / 2;
  const before = getComputedStyle(spot, '::before');
  // Demi-diagonale du losange : côté du carré tourné (boîte moins deux retraits) × √2 / 2.
  const half = (s.width - 2 * parseFloat(before.left)) * Math.SQRT2 / 2;
  const under = [];
  for (const el of document.querySelectorAll('.profile-figure > *')) {
    const range = document.createRange(); range.selectNodeContents(el);
    for (const r of range.getClientRects()) {
      const corners = [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]];
      if (corners.some(([x, y]) => Math.abs(x - cx) + Math.abs(y - cy) < half)) under.push(el.textContent.trim());
    }
  }
  return {
    text: spot.textContent,
    pin: Boolean(spot.querySelector('svg.profile-spot__pin')),
    border: before.borderTopColor,
    crossing: f.length === 4 && Math.abs(cy - f[2].top) < 1.5 && Math.abs(cx - f[1].left) < 1.5,
    twoByTwo: f.length === 4 && Math.abs(f[1].top - f[0].top) < 1 && f[2].top > f[0].top && f.every((r) => r.left >= 0 && r.right <= window.innerWidth),
    right: [1, 3].every((i) => getComputedStyle(document.querySelectorAll('.profile-figure')[i]).textAlign === 'right'),
    under,
  };
})()`);
const courseColor = await evaluate(`(() => { const d = document.createElement('div'); d.style.color = 'var(--course)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()`);
for (const [label, width, height, scale, mobile] of [['ordinateur', 1400, 1000, 1, false], ['390 px', 390, 844, 2, true], ['320 px', 320, 640, 2, true]]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  await go('/');
  const st = await spotState();
  console.log(`${label} :`, JSON.stringify(st));
  check(`${label} : médaillon « Les Aresquiers », épingle et nombre de sessions`, /^Les Aresquiers\d+ sessions?$/.test(st?.text ?? '') && st?.pin === true, st?.text);
  check(`${label} : liseré à la couleur de la famille (course)`, st?.border === courseColor, `${st?.border} / ${courseColor}`);
  check(`${label} : au croisement des quatre cases, bande en deux sur deux`, st?.crossing === true && st?.twoByTwo === true);
  check(`${label} : colonne de droite alignée à droite`, st?.right === true);
  check(`${label} : aucun texte de case sous le losange`, st?.under?.length === 0, JSON.stringify(st?.under));
  check(`${label} : rien ne déborde`, !(await overflow()));
  await shoot(`profil-spot-${width}`);
}

// Charge (TRIMP) : avec une sortie à FC et une FC max, sa carte juste sous « Répartition du temps », le graphe d'activités en dernier (22/12).
await evaluate(`localStorage.setItem('tracker.runnerProfile', ${JSON.stringify(JSON.stringify({ me: { hrMax: 190, hrRest: 50 } }))})`);
await go('/course');
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 3000, every: 50 });
const withHr = gpxOf('running', 1, 3.2).replaceAll('</time></trkpt>',
  '</time><extensions><gpxtpx:TrackPointExtension xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><gpxtpx:hr>150</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>');
await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  dt.items.add(new File([${JSON.stringify(withHr)}], 'running-fc.gpx', { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await waitFor(async () => (await records())?.length === SESSIONS.length + 1, { timeout: 12000, label: 'sortie à FC' });
await settle({ max: 2000, label: 'sortie à FC' });
for (const [label, width, height, scale, mobile] of [['ordinateur', 1400, 1000, 1, false], ['390 px', 390, 844, 2, true]]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  await go('/');
  await waitFor(`Boolean(document.querySelector('.actchart[aria-label^="Charge"]'))`, { timeout: 4000, label: 'charge' });
  const cards = await evaluate(`[...document.querySelectorAll('.profile > .profile-split, .profile > .actchart')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((el) => el.querySelector('h2')?.firstChild?.textContent ?? '?').join(' > ')`);
  check(`${label} : la charge juste sous la répartition, avant le graphe d'activités`, /^Répartition du temps > Charge \(TRIMP\) > (?!Charge)/.test(cards ?? ''), cards);
  check(`${label} : rien ne déborde avec la charge`, !(await overflow()));
  await evaluate(`document.querySelector('.profile-split').scrollIntoView()`);
  await wait(300);
  await shoot(`profil-charge-${width}`);
  // Total de chaque semaine sous les jours, en vue 30 jours seulement (lot 335) ; leur somme est la charge de la période.
  const weekRow = () => evaluate(`(() => {
    const chart = document.querySelector('.actchart[aria-label^="Charge"]');
    const number = (el) => Number(el.textContent.replace(/[^0-9]/g, ''));
    const weeks = [...(chart?.querySelectorAll('.trimpchart__week') ?? [])];
    return { weeks: weeks.length, sum: weeks.reduce((n, w) => n + number(w), 0), total: chart ? number(chart.querySelector('.actchart__head > span')) : null };
  })()`);
  check(`${label} : pas de total par semaine sur l'année`, (await weekRow()).weeks === 0);
  await pick('30 jours');
  await wait(400);
  const row = await weekRow();
  check(`${label} : 30 jours, le total de chaque semaine`, row.weeks >= 5 && row.weeks <= 6 && row.total > 0 && Math.abs(row.sum - row.total) <= 1, JSON.stringify(row));
  check(`${label} : 30 jours, rien ne déborde`, !(await overflow()));
  await shoot(`profil-charge-semaines-${width}`);
  await pick('Année');
  await wait(200);
}

// 10 (22/12). Un message de la mémoire se lit et se ferme au-dessus de la racine. Le canevas ne prend pas le toucher
// (`pointer-events: none`), et `elementFromPoint` l'ignorerait : il le prend le temps de la mesure, qui dit alors ce qui
// est dessiné au-dessus au centre du bouton.
for (const [label, width, height, scale, mobile] of [['ordinateur', 1400, 1000, 1, false], ['390 px', 390, 844, 2, true]]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  // « Mettre à jour » dans Réglages, puis le Profil par le logo, sans rechargement : le compte rendu y est encore.
  await go('/parametres');
  await waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Mettre à jour' && !b.disabled)`, { timeout: 8000, label: 'Mettre à jour' });
  await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Mettre à jour').click()`);
  await waitFor(`Boolean(document.querySelector('.ui-alert--success'))`, { timeout: 30000, label: 'compte rendu' });
  await evaluate(`document.querySelector('.shell-brand').click()`);
  await waitFor(`Boolean(document.querySelector('.profile-notices .ui-alert button')) && Boolean(document.querySelector('.profile-root'))`, { timeout: 8000, label: 'message sur le Profil' });
  await settle({ max: 4000, label: 'racine' });
  const hit = await evaluate(`(() => {
    const button = document.querySelector('.profile-notices .ui-alert button');
    button.scrollIntoView({ block: 'center' });
    const canvas = document.querySelector('.profile-root');
    const r = button.getBoundingClientRect();
    canvas.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    canvas.style.pointerEvents = '';
    return button.contains(top) ? 'le bouton' : top?.getAttribute('class') ?? top?.tagName ?? 'rien';
  })()`);
  check(`${label} : « Fermer » du message au-dessus de la racine`, hit === 'le bouton', hit);
  await shoot(`profil-message-${width}`);
  await evaluate(`document.querySelector('.profile-notices .ui-alert button').click()`);
  await wait(300);
  check(`${label} : message fermé, son bloc vide ne prend plus de place`,
    await evaluate(`(() => { const n = document.querySelector('.profile-notices'); return !n.querySelector('.ui-alert') && (n.childElementCount > 0 || getComputedStyle(n).display === 'none'); })()`));
}

// Ce script ne relève que les erreurs de console, pas les avertissements.
const errors = logs.filter((l) => !l.startsWith('warning:'));
console.log(errors.length ? `Console :\n${errors.join('\n')}` : 'Console : aucune erreur');
console.log(failures === 0 ? 'Tout est bon.' : `${failures} échec(s).`);
await close();
process.exit(failures === 0 ? 0 : 1);
