// Banc de test : sur ordinateur, les pages prennent toute la largeur de l'écran ; ailleurs, rien ne bouge (lot 356).
// Usage : node largeur.mjs <port> [<dossier des captures>] [--neutre | --ordinateur]
// Sur un profil neuf, sans réseau, environ 2 min. Les pages visitées sont dans `PAGES`, à compléter (lot 357).
// Le script fixe l'heure de la page au lundi 6 juillet 2026 à midi et écrit 26 sessions de 45 min, une par lundi depuis
// le 5 janvier (course, vélo en côte, wingfoil, surf ; FC sauf en surf), avec un lieu : racine à 26 étapes, tour complet.
//
// a) « neutre » : même texte avant et après un changement qui ne vise que l'ordinateur. Téléphone debout (390×844 et
//    360×740) et tourné (834×375), tablette (1180×820), tous au doigt (`pointer: coarse` vérifié), et fenêtre
//    d'ordinateur de 1000×800 à la souris. Pour chaque page et chaque état : hauteur de page, nombre d'éléments
//    visibles, empreinte de leur place et de leur taille au pixel, longueur de la racine, empreinte de son dessin, et
//    quelques repères lisibles. Avec un dossier, le détail élément par élément dans `largeur-<vue>.txt`, à comparer.
//    La version (`.welcome-version`), qui change à chaque programme construit, n'y est pas.
// b) « ordinateur », à verdict : de 1100×800 à 3440×1440, agrandissements de Windows (125 et 150 %) et fenêtre
//    redimensionnée sans rechargement : rien ne déborde, cartes dans l'écran et sans recouvrement, nombre de colonnes,
//    largeur occupée jusqu'aux marges, racine sur aucun cadre (pixels du canevas), dans tous les états de la page.
//    Sautée, en une ligne, sur une version sans disposition ordinateur (aucune règle CSS `DISPOSITION`).
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { connect } from './lib/cdp.mjs';

const options = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [port, shotDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!port) {
  console.error('Usage : node largeur.mjs <port> [<dossier des captures>] [--neutre | --ordinateur]');
  process.exit(1);
}
const PARTIE_NEUTRE = !options.includes('--ordinateur');
const PARTIE_ORDINATEUR = !options.includes('--neutre');

/** La disposition ordinateur dans le CSS (`SCREEN_BREAKPOINTS.desktop`), et l'écran très large (`desktopUltraWide`). */
const DISPOSITION = '(min-width: 1100px) and (pointer: fine)';
const TRES_LARGE = 2200;

const cliquer = (selecteur) => `document.querySelector(${JSON.stringify(selecteur)})?.click()`;

/**
 * Pages à visiter.
 *  - `chemin`, `pret` (expression vraie une fois la page remplie), `page` (son conteneur) ;
 *  - `reperes` : éléments dont la place se lit en clair dans la partie « neutre » ;
 *  - `cartes` : ce qui ne doit ni se recouvrir ni sortir de l'écran ; `colonnes(largeur)` : cartes attendues sur la
 *    rangée la plus remplie ; `rangees` : les seules cartes comptées par colonne ;
 *  - `racine` : la page porte la racine du Profil ;
 *  - `etats` : états essayés après le chargement, `ouvrir` et `fermer` étant des expressions ; `etatsOrdinateur` : ceux
 *    de la seule partie « ordinateur ».
 */
const periode = (rang) => `document.querySelectorAll('.profile-periods [role=radio]')[${rang}].click()`;
const PAGES = [
  {
    nom: 'Profil',
    chemin: '/',
    page: '.profile',
    pret: `Number(document.querySelector('canvas.profile-root')?.dataset.longueur) > 20 && document.querySelectorAll('.profile .actchart').length === 2 && Boolean(document.querySelector('.profile-spot'))`,
    reperes: ['.welcome-banner', '.profile-level', '.profile-periods', '.profile-figures', '.profile-split', '.actchart', '.actchart ~ .actchart'],
    cartes: ['.welcome-banner', '.avatar-picker', '.profile-level', '.profile-periods', '.profile-notices', '.profile-figures', '.profile-split', '.actchart', '.actchart ~ .actchart'],
    rangees: ['.profile-figures', '.profile-split', '.actchart', '.actchart ~ .actchart'],
    colonnes: (largeur) => (largeur >= TRES_LARGE ? 3 : 2),
    racine: true,
    etats: [
      { nom: 'niveau déplié', ouvrir: cliquer('.profile-level__toggle'), fermer: cliquer('.profile-level__toggle') },
      { nom: 'répartition dépliée', ouvrir: cliquer('.profile-split .profile-fold'), fermer: cliquer('.profile-split .profile-fold') },
      { nom: 'totaux dépliés', ouvrir: cliquer('.actchart__fold'), fermer: cliquer('.actchart__fold') },
      { nom: 'choix de la photo', ouvrir: cliquer('.profile-head__avatar'), fermer: cliquer('.profile-head__avatar') },
      {
        nom: 'message',
        ouvrir: `(() => { const d = document.createElement('section'); d.className = 'ui-card banc-carte'; d.style.height = '90px'; document.querySelector('.profile-notices').append(d); })()`,
        fermer: `document.querySelector('.banc-carte')?.remove()`,
      },
    ],
    // Semaine : ni répartition, ni dénivelé, ni spot, ni charge ; 30 jours : le total de chaque semaine sous la charge.
    etatsOrdinateur: [
      { nom: 'période semaine', ouvrir: periode(0), fermer: periode(3) },
      { nom: 'période 30 jours', ouvrir: periode(1), fermer: periode(3) },
      { nom: 'sombre', ouvrir: `document.documentElement.dataset.theme = 'dark'`, fermer: `document.documentElement.dataset.theme = 'light'` },
      { nom: 'économe', ouvrir: `Object.assign(document.documentElement.dataset, { theme: 'dark', eco: '' })`, fermer: `delete document.documentElement.dataset.eco; document.documentElement.dataset.theme = 'light'` },
    ],
  },
];

const { send, evaluate, go, settle, waitFor, wait, records, shoot, logs, close, blockNetwork, check, failures } = await connect({ port, width: 1440, height: 900, shotDir });
await blockNetwork();

// --- Heure de la page et réglages : posés avant tout script, à chaque chargement ---
const MAINTENANT = new Date(2026, 6, 6, 12).getTime();
const semaine = (w) => new Date(2026, 0, 5 + 7 * w, 10).getTime();
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const off = ${MAINTENANT - Date.now()};
  const R = Date;
  class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } }
  window.Date = D;
  try {
    localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { name: 'Alex', hrMax: 190, hrRest: 50, weightKg: 70, heightCm: 178, birthYear: 1990, sex: 'm' } }));
    // Ni rejeu de la racine, ni volet retenu ouvert d'une vue à l'autre.
    const all = JSON.parse(localStorage.getItem('tracker.profil') ?? '{}'); delete all.racine; localStorage.setItem('tracker.profil', JSON.stringify(all));
    const s = JSON.parse(localStorage.getItem('tracker.sections') ?? '{}'); delete s.profil; delete s['accueil.graphe']; localStorage.setItem('tracker.sections', JSON.stringify(s));
  } catch {}
})();` });

// --- Écran ---
const ecran = async ({ l, h, densite = 1, doigt = false }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: l, height: h, deviceScaleFactor: densite, mobile: doigt });
  await send('Emulation.setTouchEmulationEnabled', { enabled: doigt, maxTouchPoints: doigt ? 5 : 1 });
};
/** Ouvre une page à cet écran, une fois ses cartes et ses polices là. */
const ouvrir = async (page) => {
  await go(page.chemin, 5000);
  await waitFor(page.pret, { timeout: 8000, every: 50, label: `${page.nom} remplie` });
  await evaluate('document.fonts.ready.then(() => true)');
  await settle({ max: 2000, label: page.nom });
};
const empreinte = (texte) => createHash('sha1').update(texte).digest('hex').slice(0, 12);

/** Place et taille de chaque élément visible de la page, une ligne chacun ; un dessin SVG compte pour un élément. */
const releve = (page) => evaluate(`(() => {
  const page = document.querySelector(${JSON.stringify(page.page)});
  const o = page.getBoundingClientRect();
  const lignes = [];
  for (const el of page.querySelectorAll('*')) {
    if (el.closest('.welcome-version') || el.parentElement.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
    lignes.push([el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + el.getAttribute('class').split(' ').join('.') : ''),
      Math.round(r.left - o.left), Math.round(r.top - o.top), Math.round(r.width), Math.round(r.height)].join(' '));
  }
  const place = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [r.left - o.left, r.top - o.top, r.width, r.height].map(Math.round).join(',') : '-'; };
  const c = document.querySelector('canvas.profile-root');
  return {
    lignes, hauteur: Math.round(o.height), document: document.documentElement.scrollHeight,
    reperes: ${JSON.stringify(page.reperes)}.map(place).join(' '),
    longueur: c?.dataset.longueur ?? '-', dessin: c ? c.toDataURL() : '',
  };
})()`);

// --- Mise en place ---
const vide = { ...PAGES[0], etats: [], pret: `Boolean(document.querySelector('.profile-figures'))` };
const VUES = [
  { nom: 'téléphone 390×844', l: 390, h: 844, doigt: true },
  { nom: 'téléphone 360×740', l: 360, h: 740, doigt: true },
  { nom: 'téléphone tourné 834×375', l: 834, h: 375, doigt: true },
  { nom: 'tablette 1180×820', l: 1180, h: 820, doigt: true },
  { nom: 'fenêtre 1000×800', l: 1000, h: 800, doigt: false },
];
const dire = async (page, vue, etat) => {
  const r = await releve(page);
  console.log(`${page.nom} · ${vue.nom} · ${etat} : page ${r.hauteur} (document ${r.document}), ${r.lignes.length} éléments, places ${empreinte(r.lignes.join('\n'))}, racine ${r.longueur} px, dessin ${empreinte(r.dessin)}`);
  console.log(`   ${r.reperes}`);
  if (shotDir) writeFileSync(`${shotDir}/largeur-${page.nom}-${vue.l}-${etat.replace(/ /g, '-')}.txt`, `${r.lignes.join('\n')}\n`);
};
if (PARTIE_NEUTRE) {
  console.log('--- Ailleurs que sur ordinateur : même texte avant et après ---');
  for (const vue of [VUES[0], VUES[3]]) {
    await ecran(vue);
    await ouvrir(vide);
    await dire(vide, vue, 'aucune session');
  }
}

/** La disposition ordinateur est-elle dans le CSS de cette version ? */
const disposition = async () => evaluate(`[...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.media?.mediaText === ${JSON.stringify(DISPOSITION)}); } catch { return false; } })`);

/** Boîtes des cartes, débordement, et pixels de la racine à plus de 5 px à l'intérieur d'un cadre. */
const mesure = (page) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(page.page)});
  const o = el.getBoundingClientRect();
  const boites = (liste) => liste.map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r && r.height > 0)
    .map(([s, r]) => ({ s, x: r.left - o.left, y: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }));
  const cartes = boites(${JSON.stringify(page.cartes)});
  const c = document.querySelector('canvas.profile-root');
  let encre = [];
  let total = 0;
  if (c && c.width) {
    const k = c.width / c.offsetWidth;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) total++;
    encre = cartes.filter((b) => !['.welcome-banner', '.avatar-picker', '.profile-notices'].includes(b.s)).map((b) => {
      let n = 0;
      for (let y = Math.ceil((b.y + 5) * k); y < Math.floor((b.b - 5) * k); y++) for (let x = Math.ceil((b.x + 5) * k); x < Math.floor((b.r - 5) * k); x++) if (d[(y * c.width + x) * 4 + 3] > 40) n++;
      return { s: b.s, n };
    }).filter((e) => e.n > 0);
  }
  return {
    cartes, rangees: boites(${JSON.stringify(page.rangees)}), encre, total, longueur: Number(c?.dataset.longueur ?? 0),
    page: Math.round(o.height), largeur: Math.round(o.width), ecran: document.documentElement.clientWidth, vue: innerHeight,
    deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    marge: parseFloat(getComputedStyle(el).paddingLeft),
    fin: matchMedia('(pointer: fine)').matches,
  };
})()`);

/** Contrôles de la partie « ordinateur » sur l'état présent de la page. */
const controler = async (page, titre, largeur) => {
  const m = await mesure(page);
  const etiquette = `${page.nom} · ${titre}`;
  const coupes = m.cartes.flatMap((a, i) => m.cartes.slice(i + 1).filter((b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5).map((b) => `${a.s} et ${b.s}`));
  check(`${etiquette} : rien ne déborde, cartes dans l'écran, sans recouvrement`,
    m.fin && !m.deborde && coupes.length === 0 && m.cartes.every((b) => b.x >= -0.5 && b.r <= m.ecran + 0.5), JSON.stringify({ deborde: m.deborde, coupes, fin: m.fin }));
  // Rangées : les cartes qui commencent à la même hauteur ; chacune va d'une marge à l'autre, sans case vide.
  const rangees = new Map();
  for (const b of m.rangees) rangees.set(Math.round(b.y), [...(rangees.get(Math.round(b.y)) ?? []), b]);
  const lignes = [...rangees.values()];
  const attendu = Math.min(page.colonnes(largeur), m.rangees.length);
  const nombres = lignes.map((l) => l.length).join(' + ');
  check(`${etiquette} : ${attendu} colonne(s)`, Math.max(...lignes.map((l) => l.length)) === attendu, nombres);
  const pleines = lignes.every((l) => {
    const t = [...l].sort((a, b) => a.x - b.x);
    return Math.abs(t[0].x - m.marge) < 1 && Math.abs(t.at(-1).r - (m.ecran - m.marge)) < 1 && t.every((b, i) => i === 0 || Math.abs(b.x - t[i - 1].r - m.marge) < 1.5);
  });
  check(`${etiquette} : chaque rangée va d'une marge à l'autre`, pleines && m.largeur === m.ecran, JSON.stringify(lignes));
  if (page.racine) check(`${etiquette} : la racine est dessinée, sur aucun cadre`, m.longueur > 0 && m.total > 100 &&m.encre.length === 0, JSON.stringify({ longueur: m.longueur, encre: m.encre }));
  return m;
};

const ECRANS = [
  { nom: '1100×800', l: 1100, h: 800 }, { nom: '1366×768', l: 1366, h: 768 }, { nom: '1440×900', l: 1440, h: 900 },
  { nom: '1920×1080', l: 1920, h: 1080 }, { nom: '2560×1440', l: 2560, h: 1440 }, { nom: '3440×1440', l: 3440, h: 1440 },
  { nom: '1920×1080 à 125 %', l: 1536, h: 864, densite: 1.25 }, { nom: '1920×1080 à 150 %', l: 1280, h: 720, densite: 1.5 },
];
let ordinateur = PARTIE_ORDINATEUR;
if (PARTIE_ORDINATEUR) {
  await ecran(ECRANS[2]);
  await ouvrir(vide);
  ordinateur = await disposition();
  if (ordinateur) {
    console.log('--- Ordinateur ---');
    await controler(vide, '1440×900, aucune session', 1440);
    await shoot('largeur-Profil-1440-vide');
  }
}

/** 26 sessions, une par lundi : course, vélo (seul à monter), wingfoil, surf ; FC de 150 sauf en surf. */
const TYPES = [['running', 3.1], ['cycling', 7], ['wingfoil', 8], ['running', 3.3], ['surfing', 2]];
const gpx = (w) => {
  const [type, vitesse] = TYPES[w % TYPES.length];
  const points = [];
  for (let k = 0; k <= 270; k++) {
    const fc = type === 'surfing' ? '' : `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + (w % 20)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`;
    points.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * 10 * vitesse) / 80500).toFixed(7)}"><ele>${(50 + (type === 'cycling' ? k : 0)).toFixed(1)}</ele><time>${new Date(semaine(w) + k * 10_000).toISOString()}</time>${fc}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>${type} ${w}</name><type>${type}</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
const fichiers = Array.from({ length: 26 }, (_, w) => [`seance-${String(w).padStart(2, '0')}.gpx`, gpx(w)]);
await ecran(ECRANS[2]);
await go('/course', 5000);
await waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 5000, every: 50, label: 'champ de fichier' });
await evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  for (const [nom, texte] of ${JSON.stringify(fichiers)}) dt.items.add(new File([texte], nom, { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await waitFor(async () => ((await records())?.length ?? 0) >= fichiers.length, { timeout: 30000, label: 'fiches importées' });
await settle({ max: 3000, label: 'import' });
// Un lieu, le même partout : le losange du spot préféré.
await evaluate(`(async () => {
  const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker')).getDirectoryHandle('sessions');
  for await (const [nom, h] of dir.entries()) {
    if (!nom.endsWith('.json')) continue;
    const fiche = JSON.parse(await (await h.getFile()).text());
    fiche.place = { name: 'Plage du Phare', kind: 'eau', search: 'eau', source: 'user', version: 1, fetchedAt: '2026-01-01T00:00:00.000Z' };
    const w = await h.createWritable();
    await w.write(JSON.stringify(fiche));
    await w.close();
  }
  return 'ok';
})()`);

// --- a) Neutre ---
if (PARTIE_NEUTRE) {
  for (const page of PAGES) for (const vue of VUES) {
    await ecran(vue);
    await ouvrir(page);
    check(`${vue.nom} : écran au ${vue.doigt ? 'doigt' : 'pointeur'}`, (await evaluate(`matchMedia('(pointer: coarse)').matches`)) === vue.doigt);
    await dire(page, vue, 'au chargement');
    for (const etat of page.etats) {
      await evaluate(etat.ouvrir);
      await settle({ max: 1500, label: etat.nom });
      await dire(page, vue, etat.nom);
      await evaluate(etat.fermer);
      await settle({ max: 1500, label: `${etat.nom}, refermé` });
    }
  }
}

// --- b) Ordinateur ---
if (PARTIE_ORDINATEUR && !ordinateur) console.log('Ordinateur : version sans disposition ordinateur, partie sautée.');
if (ordinateur) {
  for (const page of PAGES) {
    const places = new Map();
    for (const e of ECRANS) {
      await ecran(e);
      await ouvrir(page);
      const m = await controler(page, e.nom, e.l);
      places.set(e.nom, JSON.stringify(m.cartes));
      console.log(`      page ${m.page} px pour ${m.vue} px d'écran, racine ${m.longueur} px`);
      await shoot(`largeur-${page.nom}-${e.nom.replace(/[ %×]+/g, '-')}`);
      for (const etat of [...page.etats, ...(page.etatsOrdinateur ?? [])]) {
        await evaluate(etat.ouvrir);
        await settle({ max: 1500, label: etat.nom });
        const ouvert = await controler(page, `${e.nom}, ${etat.nom}`, e.l);
        // Ni un bloc déplié, ni un message, ni la période, ni la barre de défilement qu'ils font paraître. L'économe est à
        // part : sa bande sans photo a une autre hauteur, donc une autre place de la pousse.
        if (page.racine && etat.nom !== 'économe') {
          check(`${page.nom} · ${e.nom}, ${etat.nom} : même longueur de racine qu'au chargement`, Math.abs(ouvert.longueur - m.longueur) <= 1, `${m.longueur} puis ${ouvert.longueur}`);
        }
        if (['1440×900', '2560×1440'].includes(e.nom)) await shoot(`largeur-${page.nom}-${e.l}-${etat.nom.replace(/ /g, '-')}`);
        await evaluate(etat.fermer);
        await settle({ max: 1500, label: `${etat.nom}, refermé` });
      }
    }
    // Fenêtre redimensionnée sans rechargement, une colonne d'abord : la même page qu'au chargement à cette taille.
    await ecran({ l: 1000, h: 800 });
    await ouvrir(page);
    for (const e of [ECRANS[2], ECRANS[4], ECRANS[0], ECRANS[3]]) {
      await ecran(e);
      await wait(200);
      await settle({ max: 2000, label: 'fenêtre redimensionnée' });
      const m = await controler(page, `fenêtre portée à ${e.nom}`, e.l);
      check(`${page.nom} · fenêtre portée à ${e.nom} : comme au chargement`, JSON.stringify(m.cartes) === places.get(e.nom));
    }
    await ecran({ l: 1000, h: 800 });
    await wait(200);
    await settle({ max: 2000, label: 'fenêtre rétrécie' });
    const etroite = await mesure(page);
    check(`${page.nom} · fenêtre ramenée à 1000×800 : une colonne`, new Set(etroite.rangees.map((b) => Math.round(b.x))).size === 1 && etroite.rangees.every((b, i, l) => i === 0 || b.y >= l[i - 1].b));
  }
  // Sans FC max connue : pas de carte de la charge, le graphe d'activités prend la largeur restante.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { name: 'Alex' } }));` });
  const sansCharge = { ...PAGES[0], pret: PAGES[0].pret.replace('length === 2', 'length === 1') };
  for (const e of [ECRANS[2], ECRANS[4]]) {
    await ecran(e);
    await ouvrir(sansCharge);
    await controler(sansCharge, `${e.nom}, sans charge`, e.l);
    await shoot(`largeur-Profil-${e.l}-sans-charge`);
  }
}

const erreurs = logs.filter((l) => !l.startsWith('warning'));
check('aucune erreur de console', erreurs.length === 0, erreurs.join(' | '));
console.log(failures() === 0 ? 'Tout passe.' : `${failures()} échec(s).`);
await close();
process.exit(failures() === 0 ? 0 : 1);
