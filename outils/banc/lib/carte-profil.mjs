// Banc de test : ce que partagent `carte-profil.mjs` et `carte-profil-etats.mjs` (élément 381). Un contexte neuf, des tuiles
// fausses, 24 sorties synthétiques d'un même endroit inventé, en pleine mer (course, vélo, wingfoil, marche ; FC, donc la
// charge), écrites dans la mémoire du navigateur, puis l'application qui calcule sa carte elle-même, après 20 s de calme.
//
// Les attentes suivent la page (`pose` : ses places ne bougent plus), jamais une durée fixe : `settle` irait chaque fois à
// son plafond, le Profil ayant toujours un minuteur ou une requête en route.
import { BASE, connect, diag } from './cdp.mjs';
import { BLOCKED_EXCEPT_TILES, fakeTiles } from './tuiles.mjs';

const LIEU = { lat: 45.2, lon: -8 };
const M_LAT = 111_195;
const M_LON = M_LAT * Math.cos((LIEU.lat * Math.PI) / 180);
const KINDS = [
  ['running', 3, (i) => [[0, 0], [-900 - 40 * i, 500], [-1200, 1500], [-200, 1700 + 30 * i], [0, 0]]],
  ['cycling', 7, (i) => [[0, 0], [-1500, 300], [-1600 - 50 * i, 1900], [600, 2100], [300, 700], [0, 0]]],
  ['wingfoil', 8, (i) => [[200, -200], [1500, -900], [400, -1300 - 60 * i], [1900, -1900], [700, -2400], [200, -200]]],
  ['running', 1.4, (i) => [[0, 0], [500, 300], [900 + 30 * i, 900], [0, 0]]],
];
const gpx = (i) => {
  const [type, speed, path] = KINDS[i % KINDS.length];
  const corners = path(i % 5);
  const startMs = Date.now() - (i + 1) * 5 * 86_400_000;
  const points = [];
  let t = 0;
  for (let k = 1; k < corners.length; k++) {
    const [e0, n0] = corners[k - 1];
    const [e1, n1] = corners[k];
    const steps = Math.max(1, Math.round(Math.hypot(e1 - e0, n1 - n0) / (speed * 5)));
    for (let j = k === 1 ? 0 : 1; j <= steps; j++, t += 5) {
      points.push(`<trkpt lat="${(LIEU.lat + (n0 + ((n1 - n0) * j) / steps) / M_LAT).toFixed(6)}" lon="${(LIEU.lon + (e0 + ((e1 - e0) * j) / steps) / M_LON).toFixed(6)}"><ele>${(20 + 10 * Math.sin(t / 200)).toFixed(1)}</ele><time>${new Date(startMs + t * 1000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${135 + (i % 20)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>${type} ${i}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};

/**
 * Posé dans chaque document : GPX lus, images de carte dessinées, et l'heure de la page (ms depuis son ouverture) du calme
 * de 20 s commencé, de la première lecture d'un GPX et de la carte écrite ; profil complet, pour la charge et sans pop-up, à l'objectif de la racine
 * assez bas pour que ces sorties la fassent pousser le long des cadres.
 */
const SONDE = `(() => {
  const heure = performance.now.bind(performance);
  const quand = window.__quand = { calme: null, lecture: null, ecrite: null };
  window.__gpxLus = 0;
  const text = Blob.prototype.text;
  Blob.prototype.text = function () { if (this.name?.endsWith('.gpx')) { window.__gpxLus++; quand.lecture ??= heure(); } return text.call(this); };
  const minuteur = window.setTimeout;
  window.setTimeout = function (fn, ms, ...reste) { if (ms === 20000) quand.calme = heure(); return minuteur.call(window, fn, ms, ...reste); };
  const poser = Storage.prototype.setItem;
  Storage.prototype.setItem = function (cle, valeur) { if (cle === 'tracker.carteProfil') quand.ecrite ??= heure(); return poser.call(this, cle, valeur); };
  // Une image de carte par remplissage gris du fond (le gris de Leaflet, sous les tuiles).
  window.__cartes = 0;
  const fillRect = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function (...a) { if (this.fillStyle === '#dddddd') window.__cartes++; return fillRect.apply(this, a); };
  try {
    if (!localStorage.getItem('tracker.runnerProfile')) localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { name: 'Alex', hrMax: 190, hrRest: 50, weightKg: 70, heightCm: 178, birthYear: 1990, sex: 'm', rootWeeklyGoalMin: 15 } }));
  } catch {}
})()`;

/** Profil rempli : graphes, racine dessinée (20 px à la graine), plus d'invitation. */
const PRET = `document.querySelectorAll('.profile .actchart').length === 2 && Number(document.querySelector('canvas.profile-root')?.dataset.longueur) > 0 && !document.querySelector('.profile > p.ui-hint')`;
export const IMAGE = `(() => { const i = document.querySelector('.outings-tile--map img'); return Boolean(i?.complete && i.naturalWidth); })()`;

/** Attend que places, racine et image ne bougent plus depuis `calme` ms ; rend la durée, ou -1 au plafond. */
const POSE = (calme, max) => `new Promise((resolve) => {
  const depart = performance.now();
  let depuis = depart;
  let avant = '';
  const etat = () => {
    const place = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top + scrollY, r.width, r.height].map(Math.round); };
    const c = document.querySelector('canvas.profile-root');
    return JSON.stringify([innerWidth, innerHeight, document.documentElement.scrollHeight, c?.width, c?.dataset.longueur, document.querySelector('.outings-tile img')?.src,
      [...document.querySelectorAll('.outings-tile, .outings-tile__name, .welcome-banner, .profile-level, .profile-periods, .profile-figures, .profile-split, .profile .actchart')].map(place)]);
  };
  const image = () => {
    const t = performance.now();
    const maintenant = etat();
    if (maintenant !== avant) { avant = maintenant; depuis = t; }
    if (t - depuis >= ${calme}) return resolve(Math.round(t - depart));
    if (t - depart >= ${max}) return resolve(-1);
    requestAnimationFrame(image);
  };
  requestAnimationFrame(image);
})`;

export const proche = (a, z, marge = 1) => Math.abs(a - z) <= marge;

/** Largeur attendue de la carte debout (`ProfilePage.css`), `null` si elle est en bas. */
const largeurCarte = (l, h) => (l >= 1360 && h >= 600 ? Math.min(Math.max(300, l - 1060), Math.min(0.264 * l, 600)) : null);

/** Ouvre l'onglet, écrit les sorties et ouvre le Profil : la carte n'y est pas encore calculée. */
export const ouvrirBanc = async (port, shotDir) => {
  const b = await connect({ port, width: 1440, height: 900, shotDir, isolated: true, ignorerWorkers: true, carteProfil: true });
  const { send, evaluate, waitFor, check } = b;
  const tuiles = await fakeTiles(b);
  await b.blockNetwork(BLOCKED_EXCEPT_TILES);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SONDE });

  const pose = async (calme = 250) => {
    if ((await evaluate(POSE(calme, 6000))) === -1) diag('pose : la page bouge encore après 6 s');
  };
  /** Charge une page et attend `pret` dans le nouveau document. */
  const charger = async (path, pret, label) => {
    const avant = await evaluate(`window.__banc?.doc ?? null`);
    await send('Page.navigate', { url: `${BASE}${path}` });
    const ok = await waitFor(`Boolean(window.__banc) && window.__banc.doc !== ${JSON.stringify(avant)} && Boolean(${pret})`, { timeout: 30_000, every: 50, label });
    // `waitFor` rend la main à son plafond sans rien dire : l'échec se compte ici.
    if (!ok) check(`${path} ouverte : ${label}`, false, 'pas prêt en 30 s');
    if (!ok) diag(`${label} : pas prêt ${await evaluate(`JSON.stringify({ url: location.pathname, graphes: document.querySelectorAll('.profile .actchart').length, racine: document.querySelector('canvas.profile-root')?.dataset.longueur, invitation: document.querySelector('.profile > p.ui-hint')?.textContent, image: document.querySelector('.outings-tile img')?.src })`)}`);
  };
  const accueil = () => charger('/accueil', `document.readyState === 'complete' && document.getElementById('root')?.childElementCount > 0`, 'Sport');
  /** Profil rempli, l'image de la carte montrée (sauf `image: false`), et immobile ; un échec est compté s'il ou elle n'arrive pas. */
  const ouvrir = async ({ image = true } = {}) => {
    await charger('/', image ? `${PRET} && ${IMAGE}` : PRET, image ? 'Profil et sa carte' : 'Profil');
    await pose();
  };
  const ecran = async (l, h, { doigt = false, densite = 1 } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width: l, height: h, deviceScaleFactor: densite, mobile: doigt });
    await send('Emulation.setTouchEmulationEnabled', { enabled: doigt, maxTouchPoints: doigt ? 5 : 1 });
    await waitFor(`innerHeight === ${h}`, { every: 30 });
    await pose();
  };

  const sessions = (body) => evaluate(`(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker', { create: true })).getDirectoryHandle('sessions', { create: true });
    ${body}
    return 'ok';
  })()`);
  /** Document gardé : fichiers et familles de chaque cadre, et jours jusqu'au prochain calcul. */
  const carte = () => evaluate(`(() => {
    const doc = JSON.parse(localStorage.getItem('tracker.carteProfil'));
    if (!doc?.frames) return null;
    const of = (f) => ({ files: f.tracks.map((t) => t.file), families: f.tracks.map((t) => t.family) });
    return { debout: of(doc.frames.debout), couchee: of(doc.frames.couchee), jours: (doc.nextAtMs - Date.now()) / 86400000, octets: JSON.stringify(doc).length };
  })()`);
  /** Places de la tuile et des cadres, en pixels de l'écran, page en haut. */
  const lire = () => evaluate(`(() => {
    scrollTo(0, 0);
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const tile = document.querySelector('.outings-tile');
    const cards = [...document.querySelectorAll('.profile-level, .profile-periods, .profile-figures, .profile-split, .profile .actchart')].map((e) => ({ s: e.className, ...box(e) }));
    const img = tile.querySelector('img');
    const all = [{ s: 'tuile', ...box(tile) }, ...cards];
    const c = document.querySelector('canvas.profile-root');
    let encre = 0;
    if (c?.width) {
      const k = c.width / c.offsetWidth;
      const o = document.querySelector('.profile').getBoundingClientRect();
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (const e of cards) for (let y = Math.ceil((e.y - o.top + 5) * k); y < (e.b - o.top - 5) * k; y++) for (let x = Math.ceil((e.x - o.left + 5) * k); x < (e.r - o.left - 5) * k; x++) if (d[(y * c.width + x) * 4 + 3] > 40) encre++;
    }
    return {
      vraie: tile.classList.contains('outings-tile--map'), debout: document.querySelector('.profile').classList.contains('profile--map'),
      tuile: box(tile), bande: box(document.querySelector('.welcome-banner')), nom: box(tile.querySelector('.outings-tile__name')),
      mention: tile.querySelector('.lib-row__preview-credit') ? box(tile.querySelector('.lib-row__preview-credit')) : null,
      texteMention: tile.querySelector('.lib-row__preview-credit')?.textContent ?? null,
      image: img ? { src: img.src, w: img.naturalWidth, h: img.naturalHeight, finie: img.complete } : null, cadres: cards, encre,
      chevauche: all.flatMap((a, i) => all.slice(i + 1).filter((z) => a.x < z.r - 0.5 && z.x < a.r - 0.5 && a.y < z.b - 0.5 && z.y < a.b - 0.5).map((z) => a.s + ' et ' + z.s)),
      coupes: [...document.querySelectorAll('.profile-legend__name, .profile-periods button')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
      deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth, page: document.documentElement.scrollHeight,
      ecran: document.documentElement.clientWidth, haut: innerHeight, cartes: window.__cartes, gpx: window.__gpxLus, quand: window.__quand,
      longueur: Number(c?.dataset.longueur ?? 0),
    };
  })()`);

  /** L'image de la vraie carte est là, chargée : ni cadre vide, ni le dessin d'avant le calcul. */
  const controlerImage = (titre, m) =>
    check(`${titre} : image de la carte présente et chargée`, m.vraie && m.image !== null && m.image.finie && m.image.w > 0 && m.image.src.startsWith('blob:'), JSON.stringify([m.vraie, m.image]));

  /** Contrôles communs à une taille d'ordinateur. */
  const controler = async (titre, l, h) => {
    const m = await lire();
    const attendue = largeurCarte(l, h);
    controlerImage(titre, m);
    check(`${titre} : rien ne déborde, ne se recouvre ni n'est coupé, racine sur aucun cadre`, !m.deborde && m.chevauche.length === 0 && m.coupes.length === 0 && m.encre === 0, JSON.stringify([m.deborde, m.chevauche, m.coupes, m.encre]));
    if (attendue === null) {
      check(`${titre} : carte en bas, d'une marge à l'autre, 200 px`, m.vraie && !m.debout && proche(m.tuile.h, 200) && proche(m.tuile.x, 20) && proche(m.tuile.r, m.ecran - 20) && m.cadres.every((c) => c.b <= m.tuile.y), JSON.stringify(m.tuile));
    } else {
      check(`${titre} : carte debout de ${Math.round(attendue)} px, de sous la bande au bas de l'écran, les cadres à droite`, m.debout && proche(m.tuile.w, attendue) && proche(m.tuile.x, 20)
        && proche(m.tuile.y, m.bande.b + 20) && proche(m.tuile.b, m.haut - 24) && m.cadres.every((c) => c.x >= m.tuile.r + 19) && proche(m.bande.x, 0) && proche(m.bande.r, m.ecran), JSON.stringify([m.tuile, m.bande]));
    }
    check(`${titre} : étiquette et mention côte à côte`, m.texteMention === '© OpenStreetMap' && m.nom.r <= m.mention.x && m.mention.r <= m.tuile.r, JSON.stringify([m.nom, m.mention]));
    return m;
  };

  const fichiers = Array.from({ length: 24 }, (_, i) => [`sortie-${String(i).padStart(2, '0')}.gpx`, gpx(i)]);
  await accueil();
  await sessions(`await Promise.all(${JSON.stringify(fichiers)}.map(async ([name, text]) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); }));`);
  await accueil();
  await waitFor(async () => (await b.records()).length === fichiers.length, { timeout: 60_000, every: 200, label: 'fiches' });
  await ouvrir({ image: false });
  /** Attend la carte calculée par l'application, et la rend. */
  const calculee = () => waitFor(carte, { timeout: 90_000, every: 200, label: 'carte calculée' });
  return { ...b, tuiles, pose, accueil, ouvrir, ecran, sessions, carte, calculee, lire, controler, controlerImage };
};

/** Erreurs et avertissements de la console, puis la fin ; les tuiles coupées exprès, hors ligne, s'y plaignent. */
export const terminer = async (b) => {
  console.log('--- console (erreurs, avertissements) ---');
  [...new Set(b.logs)].filter((l) => !/Failed to (fetch|load)/.test(l)).slice(0, 10).forEach((l) => console.log(l));
  await b.finish();
};
