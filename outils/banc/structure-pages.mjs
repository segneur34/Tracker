// Banc de test : structure entière de Planifier, du surf et des analyses à pied, à vélo et en fractionné (lot 317).
// Usage : node structure-pages.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, environ 8 min ; un relevé de neutralité (`--avant HEAD`), à verdict seulement pour ses
// préparations (sessions rangées, carte prête, onglets ouverts, console muette). Il sert au découpage d'une page en
// composants : le HTML de la page doit rester le même, au caractère près. `STRUCTURE=planifier,surf` (noms de `PAGES`
// ci-dessous) n'en joue qu'une partie.
//  1. pages : Planifier en Course (vide, puis un GPX avec altitude), en Voile (balises) ; un surf, un surf foil ; une course,
//     un vélo, un fractionné, avec FC et cadence ; tous onglets ouverts, à 1 400 px puis à 390 px ;
//  2. tour commun (`tourDePage`) : survol de chaque graphe, chaque « ? » ouvert, « Superposés » (gardé onglet fermé puis
//     rouvert), « Afficher » ou « +carte » et la carte agrandie, « Voir sur la carte », chaque graphe replié puis rouvert, chaque
//     onglet fermé puis rouvert ;
//  3. Planifier en plus : lieu cherché et ajouté, point touché, inséré, monté, retiré, verrou, tronçon en échec et « Réessayer »,
//     boucle et « Autre retour », revêtement, « Tout effacer » puis « Précédent », itinéraire rangé puis rouvert, menu « … » ;
//     balise dépliée et éditeur des bips, gardés onglet fermé puis rouvert.
// Relevé : la page de départ de chaque tour en entier, une balise HTML par ligne (une ligne longue est coupée, suivie de son
// empreinte), puis pour chaque étape son empreinte et les seules lignes ajoutées (+) ou retirées (−). Neutralisés : numéros
// d'identifiants de React et de Recharts (renumérotés dans l'ordre de la page, donc deux dégradés de même nom se
// verraient), tuiles de la carte, adresse du serveur. Un canevas est relevé par l'empreinte de son dessin, une saisie par sa valeur.
// L'heure de la page part du 15/12/2026 à 10 h, à Paris. BRouter et la recherche de lieux répondent par des réponses
// fabriquées dans la page (`REPONSES`).
import { connect, BASE } from './lib/cdp.mjs';
import { ONGLETS } from './lib/onglets.mjs';
import { enveloppeGpx } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node structure-pages.mjs <port> [<dossier des captures>]');
  process.exit(1);
}
const PAGES = ['planifier', 'surf', 'terre'];
const voulues = (process.env.STRUCTURE ?? PAGES.join()).split(',');
const inconnues = voulues.filter((p) => !PAGES.includes(p));
if (inconnues.length > 0) {
  console.error(`STRUCTURE inconnue : ${inconnues.join(', ')} (attendu : ${PAGES.join(', ')})`);
  process.exit(1);
}
// `ignorerWorkers` : le calcul de fond d'une analyse retiendrait sinon chaque `settle` jusqu'à son plafond (LISEZMOI, « Piège, `settle` et les workers »).
const banc = await connect({ port, width: 1400, height: 1000, shotDir, ignorerWorkers: true });
const { send, evaluate, go: goBrut, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, mouse, clickText, check, finish, logs } = banc;
const go = async (chemin, max) => {
  await goBrut(chemin, max);
  await waitFor(`Boolean(document.querySelector('.shell-main'))`, { timeout: 5000, every: 50, label: 'premier rendu' });
};

// --- Page : heure fixe, réponses de BRouter et de la recherche de lieux ---
const HORLOGE = `(() => {
  const Vraie = Date;
  let depart = Number(sessionStorage.getItem('bancDepart')) || 0;
  if (!depart) { depart = Vraie.now(); try { sessionStorage.setItem('bancDepart', String(depart)); } catch { /* about:blank */ } }
  const ecart = Vraie.UTC(2026, 11, 15, 9) - depart;
  window.Date = class extends Vraie {
    constructor(...a) { if (a.length > 0) super(...a); else super(Vraie.now() + ecart); }
    static now() { return Vraie.now() + ecart; }
  };
})()`;
/**
 * BRouter : un arc de 24 points entre les deux points demandés, à gauche du sens de marche (le retour d'une boucle passe donc de
 * l'autre côté de l'aller), une colline, piste en gravier puis route goudronnée ; un point au nord de 44° n'a pas de chemin.
 * Recherche : trois lieux, le deuxième sans précision, le troisième au nord de 44°.
 */
const REPONSES = `(() => {
  const suivant = window.fetch;
  const json = (o, status = 200) => Promise.resolve(new Response(typeof o === 'string' ? o : JSON.stringify(o), { status }));
  window.fetch = function (input, init) {
    const url = decodeURIComponent(typeof input === 'string' ? input : input.url ?? String(input));
    if (url.startsWith('https://photon.komoot.io/')) {
      const lieu = (name, city, lon, lat) => ({ properties: { name, city, country: city && 'France' }, geometry: { coordinates: [lon, lat] } });
      return json({ features: [lieu('Pic du banc', 'Clapiers', 3.8841, 43.6602), lieu('Refuge du banc', null, 3.8902, 43.6413), lieu('Col sans chemin', 'Millau', 3.08, 44.1)] });
    }
    if (!url.startsWith('https://brouter.de/')) return suivant.apply(this, arguments);
    if (url.includes('/profile')) return json({ profileid: 'custom_banc' });
    const [a, b] = /lonlats=([^&]*)/.exec(url)[1].split('|').map((p) => p.split(',').map(Number));
    if (a[1] > 44 || b[1] > 44) return json('target island detected for section 0', 400);
    const arc = 0.12 + 0.05 * Number(/alternativeidx=(\\d)/.exec(url)?.[1] ?? 0);
    const N = 24;
    const points = Array.from({ length: N + 1 }, (_, k) => {
      const f = k / N;
      const cote = arc * Math.sin(Math.PI * f);
      const lon = a[0] + (b[0] - a[0]) * f - (b[1] - a[1]) * cote * 1.38;
      const lat = a[1] + (b[1] - a[1]) * f + ((b[0] - a[0]) * cote) / 1.38;
      return [Number(lon.toFixed(6)), Number(lat.toFixed(6)), Math.round(100 + 60 * Math.sin(Math.PI * f))];
    });
    const ligne = (p, tags) => [String(Math.round(p[0] * 1e6)), String(Math.round(p[1] * 1e6)), tags];
    const messages = [['Longitude', 'Latitude', 'WayTags'], ligne(points[N / 2], 'highway=track surface=gravel'), ligne(points[N], 'highway=residential surface=asphalt')];
    return json({ features: [{ properties: { messages }, geometry: { type: 'LineString', coordinates: points } }] });
  };
})()`;
for (const source of [HORLOGE, REPONSES, ONGLETS]) await send('Page.addScriptToEvaluateOnNewDocument', { source });
await send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Paris' });
await blockNetwork();

// --- Relevé de la structure ---
/** Empreinte courte d'un texte (deux fois 32 bits, FNV-1a), la même dans la page et dans Node. */
const EMPREINTE = `(t) => { let a = 0x811c9dc5, b = 0x1000193; for (let k = 0; k < t.length; k++) { const c = t.charCodeAt(k); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); }`;
const empreinte = new Function(`return ${EMPREINTE}`)();
const HTML = `(() => {
  const empreinte = ${EMPREINTE};
  const dessins = [...document.body.querySelectorAll('canvas')].map((c) => { try { return c.width + 'x' + c.height + ' ' + empreinte(c.toDataURL()); } catch { return 'illisible'; } });
  const saisies = [...document.body.querySelectorAll('input, select, textarea')].map((c) => (c.type === 'checkbox' || c.type === 'radio' ? String(c.checked) : c.value));
  const corps = document.body.cloneNode(true);
  corps.querySelectorAll('canvas').forEach((c, k) => c.setAttribute('data-dessin', dessins[k]));
  corps.querySelectorAll('input, select, textarea').forEach((c, k) => c.setAttribute('data-valeur', saisies[k]));
  corps.querySelectorAll('script, style, noscript, .leaflet-tile-container').forEach((e) => e.remove());
  return corps.outerHTML;
})()`;
const LONGUEUR = 220;
/** Lignes de la page : une balise par ligne, identifiants renumérotés dans l'ordre où ils paraissent. */
const photo = async () => {
  let html = (await evaluate(HTML)) ?? '(page illisible)';
  for (const [motif, nom] of [[/_r_[0-9a-z]+_|«r[0-9a-z]+»/g, 'REACT'], [/recharts-?\d+(?=-clip|\b)/g, 'RECHARTS']]) {
    const vus = new Map();
    html = html.replace(motif, (id) => { if (!vus.has(id)) vus.set(id, `${nom}${vus.size + 1}`); return vus.get(id); });
  }
  html = html.split(BASE).join('HOTE').replace(/blob:[^"')]+/g, 'BLOB').replace(/\/@fs\/[^"')]*\//g, '/@fs/');
  return html.replace(/></g, '>\n<').split('\n');
};
const courte = (ligne) => (ligne.length <= LONGUEUR ? ligne : `${ligne.slice(0, LONGUEUR)}… ${ligne.length} ${empreinte(ligne)}`);
/** Lignes de `b` absentes de `a` et l'inverse, chacune autant de fois qu'elle manque. */
const ecarts = (a, b) => {
  const compte = new Map();
  for (const l of a) compte.set(l, (compte.get(l) ?? 0) + 1);
  const plus = [];
  for (const l of b) { const n = compte.get(l) ?? 0; if (n > 0) compte.set(l, n - 1); else plus.push(l); }
  const moins = [];
  for (const l of a) { const n = compte.get(l) ?? 0; if (n > 0) { compte.set(l, n - 1); moins.push(l); } }
  return { plus, moins };
};
const LIGNES_MAX = 60;
let reference = [];
let numero = 0;
/** Page de départ d'un tour, relevée en entier : elle devient la référence. */
const depart = async (nom) => {
  reference = await photo();
  console.log(`\n===== ${nom} : ${reference.length} lignes, ${empreinte(reference.join('\n'))} =====`);
  console.log(reference.map(courte).join('\n'));
  await shoot(`${++numero}-${nom.replace(/[^a-z0-9]+/gi, '-')}`);
};
/** Relevé d'une étape : l'empreinte de la page et ses écarts à la référence ; `suite` en fait la référence des étapes suivantes. */
const etape = async (nom, { suite = false } = {}) => {
  const lignes = await photo();
  const { plus, moins } = ecarts(reference, lignes);
  const meme = lignes.length === reference.length && plus.length === 0 && lignes.every((l, k) => l === reference[k]);
  console.log(`--- ${nom} : ${meme ? 'comme au départ' : `${lignes.length} lignes, ${empreinte(lignes.join('\n'))}, +${plus.length} −${moins.length}`}`);
  if (!meme) {
    for (const [signe, liste] of [['−', moins], ['+', plus]]) {
      if (liste.length > 0) console.log(liste.slice(0, LIGNES_MAX).map((l) => `${signe} ${courte(l)}`).join('\n'));
      if (liste.length > LIGNES_MAX) console.log(`${signe} … ${liste.length - LIGNES_MAX} lignes de plus, ${empreinte(liste.join('\n'))}`);
    }
  }
  if (suite) reference = lignes;
};
const calme = (max = 1500) => settle({ max });

// --- Gestes ---
const nombre = (selecteur) => evaluate(`document.querySelectorAll(${JSON.stringify(selecteur)}).length`);
/** Clique le n-ième élément du sélecteur, gardé au besoin par son texte ; rend son texte, sinon « absent ». */
const cliquer = async (selecteur, n = 0, texte = null) => {
  const dit = await evaluate(`(() => {
    const b = [...document.querySelectorAll(${JSON.stringify(selecteur)})].filter((x) => ${texte === null ? 'true' : `x.textContent.trim() === ${JSON.stringify(texte)}`})[${n}];
    if (!b) return 'absent';
    if (b.disabled) return 'désactivé';
    b.click();
    return b.getAttribute('aria-label') ?? (b.textContent.trim() || 'ok');
  })()`);
  await calme();
  return dit;
};
const sourisAuRepos = async () => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3, button: 'none' }); await calme(500); };
/** Haut de page : le même défilement pour tous les relevés d'une étape à l'autre. */
const enHaut = async () => { await evaluate('window.scrollTo(0, 0)'); await calme(500); };
const survoler = async (n, fx) => {
  const p = await evaluate(`(async () => {
    const c = document.querySelectorAll('.zoom-chart')[${n}];
    if (!c) return null;
    c.scrollIntoView({ block: 'center' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = (c.querySelector('.recharts-cartesian-grid') ?? c).getBoundingClientRect();
    return { x: Math.round(r.left + r.width * ${fx}), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!p) return;
  for (let k = 0; k < 3; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x - 4 + 2 * k, y: p.y, button: 'none' }); await wait(60); }
  await calme(800);
};
const ONGLETS_PAGE = '.plan-panel > .ui-tabs [data-tab], .an-tabs [data-tab]';
const ouvrirTout = async () => {
  for (let tour = 0; tour < 3; tour++) {
    const fermes = await evaluate(`(() => { const f = [...document.querySelectorAll(${JSON.stringify(ONGLETS_PAGE)})].filter((b) => b.getAttribute('aria-pressed') !== 'true'); f.forEach((b) => b.click()); return f.length; })()`);
    await calme(2500);
    if (fermes === 0) return;
  }
};
/** Onglet fermé puis rouvert : la page doit garder ce que l'onglet montrait. */
const refermerOnglet = async (cle, nom) => {
  await cliquer(`[data-tab="${cle}"]`);
  await cliquer(`[data-tab="${cle}"]`);
  await enHaut();
  await etape(`${nom}, onglet « ${cle} » fermé puis rouvert`);
};
const retourAndroid = async () => { await evaluate(`window.trackerBack ? String(window.trackerBack()) : 'absent'`); await calme(1500); };

/** Tour commun d'une page aux onglets tous ouverts. */
const tourDePage = async (nom) => {
  await ouvrirTout();
  await enHaut();
  check(`${nom} : tous les onglets ouverts`, (await nombre(ONGLETS_PAGE)) > 0 && (await evaluate(`[...document.querySelectorAll(${JSON.stringify(ONGLETS_PAGE)})].every((b) => b.getAttribute('aria-pressed') === 'true')`)));
  await depart(nom);

  const graphes = await nombre('.zoom-chart');
  for (let n = 0; n < graphes; n++) {
    await survoler(n, 0.5);
    await etape(`survol du graphe ${n + 1}`);
  }
  await sourisAuRepos();
  await enHaut();
  await etape('souris au repos');

  const aides = await nombre('.shell-main button.ui-help');
  for (let n = 0; n < aides; n++) {
    const dit = await cliquer('.shell-main button.ui-help', n);
    await etape(`« ? » ${n + 1} (${dit})`);
    await cliquer('.shell-main button.ui-help', n);
  }
  await etape('« ? » refermés');

  // Bouton glissant : `SegmentedControl` pose des boutons radio.
  if ((await cliquer('.shell-main button', 0, 'Superposés')) !== 'absent') {
    await etape('superposés');
    if (graphes > 0) { await survoler(0, 0.4); await etape('superposés, survol'); await sourisAuRepos(); await enHaut(); }
    const cle = await evaluate(`document.querySelector('[data-tab="graphes"], [data-tab="graphiques"]')?.dataset.tab ?? null`);
    if (cle) await refermerOnglet(cle, 'superposés');
    await cliquer('.shell-main button', 0, 'Séparés');
    await etape('séparés de nouveau');
  }

  const cartes = await nombre('.zoom-chart__map');
  for (let n = 0; n < cartes; n++) {
    const dit = await cliquer('.zoom-chart__map', n);
    await calme(1500);
    await etape(`graphe ${n + 1}, « ${dit} »`);
    if (await nombre('.an-map-overlay')) await retourAndroid();
    else await cliquer('.zoom-chart__map', n);
    await enHaut();
  }
  // La carte garde le cadrage du dernier tronçon montré : la suite se compare à elle.
  await etape('tronçons retirés', { suite: true });

  const voir = await evaluate(`[...document.querySelectorAll('.shell-main button')].filter((b) => /^Voir sur la carte$/.test(b.textContent.trim())).length`);
  for (let n = 0; n < voir; n++) {
    await cliquer('.shell-main button', n, 'Voir sur la carte');
    await etape(`« Voir sur la carte » ${n + 1}`);
    for (let k = 0; k < 4 && (await cliquer('.shell-main button', 0, 'Masquer de la carte')) !== 'absent'; k++);
  }
  if (voir > 0) await etape('couleurs de la carte rendues');

  const replis = await nombre('[data-chart-fold]:not(:disabled)');
  for (let n = 0; n < replis; n++) {
    const dit = await cliquer('[data-chart-fold]:not(:disabled)', n);
    await etape(`repli ${n + 1} (${dit})`);
    await cliquer('[data-chart-fold]:not(:disabled)', n);
  }
  if (replis > 0) await etape('replis rouverts');

  const cles = await evaluate(`[...document.querySelectorAll(${JSON.stringify(ONGLETS_PAGE)})].map((b) => b.dataset.tab)`);
  for (const cle of cles) {
    await cliquer(`[data-tab="${cle}"]`);
    await enHaut();
    await etape(`onglet « ${cle} » fermé`);
    await cliquer(`[data-tab="${cle}"]`);
    await enHaut();
    await etape(`onglet « ${cle} » rouvert`);
  }
};

const TAILLES = [
  { nom: '1400 px', width: 1400, height: 1000, mobile: false },
  { nom: '390 px', width: 390, height: 844, mobile: true },
];
const taille = async ({ width, height, mobile }) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await calme(1500); };

// --- Planifier ---
/** 6 km vers le nord-est, une colline (100 → 300 → 150 m), un point tous les 20 m, sans heure. */
const colline = () => {
  const mLat = 111_195;
  const points = Array.from({ length: 301 }, (_, k) => {
    const m = k * 20;
    const lat = 43.62 + (m * Math.SQRT1_2) / mLat;
    const lon = 3.86 + (m * Math.SQRT1_2) / (mLat * Math.cos((43.62 * Math.PI) / 180));
    const ele = m < 3000 ? 100 + 200 * Math.sin((Math.PI / 2) * (m / 3000)) : 300 - 150 * Math.sin((Math.PI / 2) * ((m - 3000) / 3000));
    return `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${ele.toFixed(1)}</ele></trkpt>`;
  });
  return enveloppeGpx({ nom: 'Colline', type: 'running' }, points);
};
const poserPrefs = (activityId) => evaluate(`(() => {
  localStorage.setItem('tracker.planning', JSON.stringify({ activityId: ${JSON.stringify(activityId)}, view: { lat: 43.6409, lon: 3.8862, zoom: 13 } }));
  localStorage.setItem('tracker.sections', JSON.stringify({ planning: Object.fromEntries(['profil', 'graphes', 'surface', 'parcours', 'traceBalises', 'trace', 'points', 'ranger', 'liste'].map((k) => [k, true])) }));
  return 'ok';
})()`);
const carte = () => evaluate(`(() => { const r = document.querySelector('.plan-map .leaflet-container').getBoundingClientRect(); return { x: r.left, y: r.top, l: r.width, h: r.height }; })()`);
const clicSouris = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await wait(350); await calme(2000); };
/** Touche la carte, ramenée au milieu de l'écran : au téléphone, son bas passe sinon sous la barre du bas. */
const toucherCarte = async (fx, fy) => { await evaluate(`document.querySelector('.plan-map').scrollIntoView({ block: 'center' })`); await calme(500); const c = await carte(); await clicSouris(Math.round(c.x + c.l * fx), Math.round(c.y + c.h * fy)); };
/** Milieu à l'écran du n-ième tracé touchable de la carte (trait invisible et large). */
const toucherTrace = async (n) => {
  await evaluate(`document.querySelector('.plan-map').scrollIntoView({ block: 'center' })`);
  await calme(500);
  const p = await evaluate(`(() => {
    const t = [...document.querySelectorAll('.plan-map path.leaflet-interactive[stroke-opacity="0"]')][${n}];
    if (!t) return null;
    const q = t.getPointAtLength(t.getTotalLength() / 2);
    const m = t.getScreenCTM();
    return { x: Math.round(q.x * m.a + m.e), y: Math.round(q.y * m.d + m.f) };
  })()`);
  if (!p) return 'absent';
  await clicSouris(p.x, p.y);
  return 'ok';
};
/** Écrit dans un champ comme une saisie (React ne voit pas une valeur posée en direct). */
const ecrire = async (selecteur, texte) => {
  await evaluate(`(() => { const c = document.querySelector(${JSON.stringify(selecteur)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(c, ${JSON.stringify(texte)}); c.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await calme();
};
const carteDePlan = () => waitFor(`document.querySelector('.plan-map .leaflet-container') !== null && document.querySelector('.plan-map-tools') !== null`, { timeout: 6000, label: 'carte de planification' });
const finDuCalcul = () => waitFor(`!/Calcul du (tracé|retour)…/.test(document.querySelector('.plan-map-col').textContent)`, { timeout: 8000, label: 'fin du calcul' }).then(() => calme(2000));
const chercher = async () => { await ecrire('.plan-search input', 'banc'); await cliquer('.plan-search button'); await waitFor(`document.querySelectorAll('.plan-results li').length === 3`, { timeout: 4000, label: 'lieux trouvés' }); };
/** Une étape de Planifier : le geste, la fin du calcul, le relevé ; un bouton absent ou grisé est un échec (la suite ne prouverait rien). */
const rappeler = async (nom, geste, options) => {
  const dit = await geste();
  await finDuCalcul();
  await enHaut();
  if (dit === 'absent' || dit === 'désactivé') check(nom, false, dit);
  await etape(typeof dit === 'string' && dit !== 'ok' ? `${nom} (${dit})` : nom, options);
};

const planifierCourse = async (t) => {
  await poserPrefs('running');
  await go('/itineraires', 4000);
  check(`Planifier vide, ${t.nom} : carte prête`, Boolean(await carteDePlan()));
  await tourDePage(`Planifier vide, ${t.nom}`);

  console.log('GPX :', await importGpx(colline(), 'colline.gpx', '.plan-actions input[type=file]'));
  check(`Planifier, ${t.nom} : GPX chargé`, Boolean(await waitFor(`document.querySelectorAll('.plan-panel .zoom-chart').length === 3`, { timeout: 10_000, label: 'trois graphes' })));
  await calme(2500);
  await tourDePage(`Planifier, Course, GPX chargé, ${t.nom}`);

  // Points : le bandeau, l'insertion, l'ordre, le retrait, l'annulation.
  const suite = { suite: true };
  await rappeler('tracé touché : point inséré', () => toucherTrace(0), suite);
  await rappeler('second point inséré', () => toucherTrace(1), suite);
  await rappeler('point de la liste touché', () => cliquer('.plan-point__main', 1), suite);
  await rappeler('tronçon en ligne droite', () => cliquer('.plan-overlay .plan-modes__straight'), suite);
  await rappeler('tronçon par les chemins', () => cliquer('.plan-overlay .plan-modes__straight'), suite);
  await rappeler('bandeau fermé', () => cliquer('.plan-overlay__close'), suite);
  await rappeler('un revêtement choisi', () => cliquer('.surface-bar__row'), suite);
  await rappeler('revêtement sur la carte', async () => { await evaluate(`[...document.querySelectorAll('.plan-panel button')].filter((b) => b.textContent.trim() === 'Voir sur la carte').at(-1)?.click()`); return 'ok'; }, suite);
  await rappeler('point descendu', () => cliquer('.plan-point__actions button[aria-label^="Descendre"]', 1), suite);
  await rappeler('point retiré', () => cliquer('.plan-point__actions button', 0, 'Retirer'), suite);
  await rappeler('Précédent, sur la carte', () => cliquer('.plan-map-tools button[aria-label^="Précédent"]'), suite);
  await rappeler('départ touché', () => cliquer('.plan-point__main', 0), suite);
  await rappeler('boucler ici', () => cliquer('.plan-overlay button', 0, 'Boucler ici'), suite);
  await rappeler('Inverser', () => cliquer('.plan-actions button', 0, 'Inverser'), suite);
  await rappeler('verrouillé', () => cliquer('.plan-map-tools button[aria-label^="Verrouiller"]'), suite);
  await rappeler('verrouillé, carte touchée', () => toucherCarte(0.2, 0.8), suite);
  await rappeler('déverrouillé', () => cliquer('.plan-map-tools button[aria-label^="Modifier"]'), suite);

  // Itinéraire rangé, effacé puis rendu, quitté puis rouvert.
  await rappeler('nom tapé', async () => { await ecrire('.plan-form input', 'Boucle du banc'); return 'ok'; }, suite);
  await cliquer('.plan-actions button', 0, 'Enregistrer');
  await waitFor(`/Enregistré dans/.test(document.querySelector('.plan-panel').textContent)`, { timeout: 6000, label: 'itinéraire rangé' });
  await rappeler('enregistré', async () => 'ok', suite);
  await rappeler('menu « … »', () => cliquer('.ui-page-header .ui-more__button'));
  await cliquer('.ui-page-header .ui-more__button');
  await rappeler('tout effacé', () => cliquer('.plan-map-tools button[aria-label="Effacer l\'itinéraire"]'), suite);
  await rappeler('Précédent : rendu, rattaché au sien', () => cliquer('.plan-map-tools button[aria-label^="Précédent"]'), suite);
  await rappeler('Nouvel itinéraire', () => clickText('Nouvel itinéraire'), suite);

  // Recherche, tronçons calculés, boucle, échec.
  await rappeler('lieu cherché : trois réponses', async () => { await chercher(); return 'ok'; }, suite);
  await rappeler('réponses fermées par la carte', () => toucherCarte(0.2, 0.8), suite);
  await chercher();
  await rappeler('premier lieu choisi', () => cliquer('.plan-results button', 0), suite);
  await rappeler('lieu ajouté', () => cliquer('.plan-overlay button', 0, 'Ajouter ce point'), suite);
  await chercher();
  await rappeler('second lieu choisi', () => cliquer('.plan-results button', 1), suite);
  await rappeler('second lieu ajouté : tronçon calculé', () => cliquer('.plan-overlay button', 0, 'Ajouter ce point'), suite);
  await rappeler('Boucle allumée : retour calculé', () => cliquer('.plan-modes__loop'), suite);
  await rappeler('Autre retour', () => cliquer('.plan-loop-status button'), suite);
  await rappeler('Boucle éteinte', () => cliquer('.plan-modes__loop'), suite);
  await rappeler('Ligne droite pour tout', () => cliquer('.plan-modes .plan-modes__straight'), suite);
  await rappeler('Sentier de nouveau', () => cliquer('.plan-modes [role=checkbox], .plan-modes .ui-tab', 0), suite);
  await chercher();
  await cliquer('.plan-results button', 2);
  await rappeler('lieu sans chemin ajouté : tronçon en échec', () => cliquer('.plan-overlay button', 0, 'Ajouter ce point'), suite);
  await rappeler('Réessayer', () => cliquer('.plan-error button'), suite);
  await rappeler('point en échec touché', () => cliquer('.plan-point__main', 2), suite);
  await rappeler('Tout effacer', () => cliquer('.plan-actions button', 0, 'Tout effacer'), suite);

  // Itinéraire rangé rouvert de la liste, son point, son retour.
  await rappeler('itinéraire rangé rouvert', async () => { await evaluate(`[...document.querySelectorAll('.plan-panel li button, .plan-panel [role=button]')].find((b) => b.textContent.includes('Boucle du banc'))?.click()`); await calme(2500); return 'ok'; }, suite);
  await rappeler('quitté', () => clickText('Nouvel itinéraire'), suite);
};

const planifierVoile = async (t) => {
  await poserPrefs('wingfoil');
  await go('/itineraires', 4000);
  check(`Planifier en voile, ${t.nom} : carte prête`, Boolean(await carteDePlan()) && Boolean(await waitFor(`document.querySelector('[data-tab="traceBalises"]') !== null`, { timeout: 3000 })));
  for (const [x, y] of [[0.25, 0.7], [0.45, 0.35], [0.6, 0.75]]) { await enHaut(); await toucherCarte(x, y); }
  check(`Planifier en voile, ${t.nom} : trois balises`, (await nombre('.plan-map .plan-marker')) === 3);
  await tourDePage(`Planifier, Voile, trois balises, ${t.nom}`);
  const suite = { suite: true };
  await rappeler('balise dépliée', () => cliquer('.plan-mark__main', 1), suite);
  await refermerOnglet('traceBalises', 'balise dépliée');
  await rappeler('balise descendue, encore dépliée', () => cliquer('.plan-mark__actions button', 0, 'Descendre'), suite);
  await rappeler('balise touchée sur la carte', async () => { const p = await evaluate(`(() => { const r = document.querySelectorAll('.plan-map .plan-marker')[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); await clicSouris(...p); return 'ok'; }, suite);
  await rappeler('Boucler ici', () => cliquer('.plan-overlay button', 0, 'Boucler ici'), suite);
  await rappeler('balise 2 dépliée puis retirée', async () => { await cliquer('.plan-mark__main', 1); return cliquer('.plan-mark__actions button', 0, 'Retirer'); }, suite);
  await rappeler('bips du parcours : éditeur ouvert', () => cliquer('.plan-beeps__head button'), suite);
  await refermerOnglet('parcours', 'éditeur des bips');
  await rappeler('Précédent, dans le bloc', () => cliquer('.plan-actions--course button', 0, 'Précédent'), suite);
  await rappeler('Tout effacer', () => cliquer('.plan-actions--course button', 0, 'Tout effacer'), suite);
};

// --- Sessions synthétiques, avec FC et cadence ---
const M_LAT = 111_195;
/** Point toutes les secondes ; `etat(k)` : vitesse (m/s), cap (degrés), altitude, FC, `cad`. */
const session = ({ type, nom, t0, secondes, lat0, lon0, etat }) => {
  let lat = lat0;
  let lon = lon0;
  const points = [];
  for (let k = 0; k <= secondes; k++) {
    const { v, cap = 90, ele = null, fc, cad = null } = etat(k);
    if (k > 0) {
      lat += (v * Math.cos((cap * Math.PI) / 180)) / M_LAT;
      lon += (v * Math.sin((cap * Math.PI) / 180)) / (M_LAT * Math.cos((lat0 * Math.PI) / 180));
    }
    points.push(`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">${ele === null ? '' : `<ele>${ele.toFixed(1)}</ele>`}<time>${new Date(t0 + k * 1000).toISOString()}</time>`
      + `<extensions><speed>${v.toFixed(2)}</speed>${v > 0 ? `<course>${Math.round((cap + 360) % 360)}</course>` : ''}<gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(fc)}</gpxtpx:hr>${cad === null ? '' : `<gpxtpx:cad>${cad}</gpxtpx:cad>`}</gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2"><trk><name>${nom}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
/** Phases `[secondes, vitesse, cap]` mises bout à bout : l'état à chaque seconde. */
const phases = (liste) => {
  const etats = [{ v: 0, cap: 0 }, ...liste.flatMap(([s, v, cap = 0]) => Array.from({ length: s }, () => ({ v, cap })))];
  return { secondes: etats.length - 1, etat: (k) => ({ ...etats[k], fc: 118 + 25 * Math.sin(k / 90) + (etats[k].v > 3 ? 12 : 0) }) };
};
/** Trois vagues vers la plage, au sud ; la dernière prise en remontant. */
const MATINEE = phases([
  [60, 0], [150, 1.1], [90, 0.1], [6, 1.6, 180], [12, 5, 200], [100, 1], [60, 0.1], [5, 1.5, 180], [6, 6, 160], [2, 6, 250], [2, 6, 120], [10, 6, 160], [40, 1],
  [5, 1.6, 180], [8, 4.5, 190], [80, 1], [30, 0.1],
]);
/** Un vol de trois vagues reliées en pompant, puis un vol court. */
const FOIL = phases([
  [60, 1], [30, 0.1], [5, 2, 180], [15, 6.5, 200], [20, 4, 20], [15, 6.5, 190], [20, 4, 10], [10, 6.5, 200], [40, 0.8], [30, 0.1], [5, 2, 180], [12, 6.5, 200], [30, 0.8],
]);
const cote = (m) => 60 + 40 * Math.sin(m / 380) + 0.01 * m;
const effort = (k) => (k < 600 || k >= 600 + 6 * 120 ? 2.7 : (k - 600) % 120 < 60 ? 4.6 : 1.6);
const jour = (j) => Date.UTC(2026, 9, j, 7, 0, 0);
const SESSIONS = [
  { cle: 'surf', page: 'surf', groupe: 'surf', t0: jour(10), nom: 'Matinée', type: 'surf', lat0: 43.4, lon0: 3.6, ...MATINEE },
  { cle: 'surf foil', page: 'surf', groupe: 'surf', t0: jour(9), nom: 'Foil', type: 'surf', lat0: 43.4, lon0: 3.6, foil: true, ...FOIL },
  { cle: 'course', page: 'course', groupe: 'terre', t0: jour(3), nom: 'Course', type: 'running', lat0: 43.7, lon0: 3.85, secondes: 2100,
    etat: (k) => ({ v: k < 1000 ? 2.7 : 3.4, cap: 90 + 60 * Math.sin(k / 300), ele: cote(3 * k), fc: 138 + 14 * Math.sin(k / 200), cad: k < 1000 ? 80 : 87 }) },
  { cle: 'vélo', page: 'velo', groupe: 'terre', t0: jour(4), nom: 'Vélo', type: 'cycling', lat0: 43.7, lon0: 3.85, secondes: 2100,
    etat: (k) => ({ v: 6.5 + 1.5 * Math.sin(k / 150), cap: 90 + 50 * Math.sin(k / 400), ele: cote(6.5 * k), fc: 128 + 18 * Math.sin(k / 170), cad: 84 }) },
  { cle: 'fractionné', page: 'fractionne', groupe: 'terre', t0: jour(5), nom: 'Fractionné', type: 'run-intervals', lat0: 43.7, lon0: 3.85, secondes: 1620,
    etat: (k) => ({ v: effort(k), cap: 90, ele: 50, fc: 140 + (effort(k) > 4 ? 22 : 0) + 3 * Math.sin(k / 40), cad: effort(k) > 4 ? 94 : 80 }) },
];

const analyses = async (groupe) => {
  const listees = SESSIONS.filter((s) => s.groupe === groupe);
  for (const s of listees) {
    await go(`/${s.page}`, 4000);
    const dit = await importGpx(session(s), `${s.cle}.gpx`);
    const fiche = await waitFor(async () => (await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - s.t0) < 2000), { timeout: 8000, label: `fiche ${s.cle}` });
    check(`${s.cle} rangée (${dit})`, Boolean(fiche));
    await settle({ max: 2500, label: `import ${s.cle}` });
    s.chemin = `/${s.page}/analyse?session=${encodeURIComponent(fiche?.gpx ?? '')}`;
  }
  // Les écritures différées de l'application passées, avant de quitter la dernière page d'import.
  await wait(1500);
  for (const s of listees) {
    for (const t of TAILLES) {
      await taille(t);
      await go(s.chemin, 6000);
      await waitFor(`document.querySelector('.an-tabs [data-tab]') !== null`, { timeout: 6000, label: `analyse ${s.cle}` });
      await ouvrirTout();
      // Foil : la case de la session, onglet réglages ; gardée en brouillon, elle se recoche à chaque ouverture.
      if (s.foil) {
        await evaluate(`(() => { const c = [...document.querySelectorAll('.an-carte-panels label')].find((l) => l.textContent.includes('Foil'))?.querySelector('input[type=checkbox]'); if (c && !c.checked) c.click(); return 'ok'; })()`);
        await calme(2500);
      }
      await tourDePage(`${s.cle}, ${t.nom}`);
    }
  }
};

if (voulues.includes('planifier')) {
  await go('/itineraires', 5000);
  for (const t of TAILLES) { await taille(t); await planifierCourse(t); await planifierVoile(t); }
}
if (voulues.includes('surf')) { await taille(TAILLES[0]); await analyses('surf'); }
if (voulues.includes('terre')) { await taille(TAILLES[0]); await analyses('terre'); }

check('aucune erreur de console', logs.length === 0, logs.join(' ; '));
await finish();
