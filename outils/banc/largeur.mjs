// Banc de test : sur ordinateur, les pages prennent toute la largeur de l'écran ; ailleurs, rien ne bouge (lots 356, 357).
// Usage : node largeur.mjs <port> [<dossier des captures>] [--neutre | --ordinateur] [--pages Profil,Sport]
// Sur un profil neuf, sans réseau, de 2 à 4 min les deux parties selon la charge du poste, les pages jouées dans `ONGLETS` onglets à la fois et le texte
// rendu dans l'ordre. Les pages visitées sont dans `PAGES`, à compléter.
// Le script fixe l'heure de la page au lundi 6 juillet 2026 à midi et écrit 26 sessions de 45 min, une par lundi depuis
// le 5 janvier (course, vélo en côte, wingfoil, surf ; FC sauf en surf), avec un lieu : racine à 26 étapes, tour complet ;
// une session à classer, des noms longs, une note, et sept itinéraires planifiés.
//
// a) « neutre » : même texte avant et après un changement qui ne vise que l'ordinateur. Téléphone debout (390×844 et
//    360×740) et tourné (834×375), tablette (1180×820), tous au doigt (`pointer: coarse` vérifié), et fenêtre
//    d'ordinateur de 1000×800 à la souris. Pour chaque page et chaque état : hauteur de page, nombre d'éléments
//    visibles, empreinte de leur place et de leur taille au pixel, longueur de la racine, empreinte de son dessin, et
//    quelques repères lisibles. Avec un dossier, le détail élément par élément dans `largeur-<vue>.txt`, à comparer.
//    La version (`.welcome-version`), qui change à chaque programme construit, n'y est pas.
// b) « ordinateur », à verdict : de 1100×800 à 3440×1440, agrandissements de Windows (125 et 150 %) et fenêtre
//    redimensionnée sans rechargement : rien ne déborde, cartes dans l'écran et sans recouvrement, nombre de colonnes,
//    largeur occupée jusqu'aux marges, racine sur aucun cadre (pixels du canevas), vignettes d'une seule taille, boutons
//    d'une liste sur une rangée, page Sport entière sans défiler dès 1366×768, dans tous les états de la page.
//    Sautée, en une ligne, sur une version sans disposition ordinateur (aucune règle CSS `DISPOSITION`), et pour les pages
//    du lot 357 sur une version d'avant lui.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { connect } from './lib/cdp.mjs';

const args = process.argv.slice(2);
const choixPages = args.includes('--pages') ? args.splice(args.indexOf('--pages'), 2)[1].split(',') : null;
const options = args.filter((a) => a.startsWith('--'));
const [port, shotDir] = args.filter((a) => !a.startsWith('--'));
if (!port) {
  console.error('Usage : node largeur.mjs <port> [<dossier des captures>] [--neutre | --ordinateur] [--pages Profil,Sport]');
  process.exit(1);
}
const PARTIE_NEUTRE = !options.includes('--ordinateur');
const PARTIE_ORDINATEUR = !options.includes('--neutre');
/**
 * Onglets menés de front, chacun dans un contexte isolé, avec sa fenêtre et sa mémoire : dans une même fenêtre, seul
 * l'onglet de devant est dessiné (ni image, ni `ResizeObserver` dans les autres).
 */
const ONGLETS = 6;

/** La disposition ordinateur dans le CSS (`SCREEN_BREAKPOINTS.desktop`), et l'écran très large (`desktopUltraWide`). */
const DISPOSITION = '(min-width: 1100px) and (pointer: fine)';
const TRES_LARGE = 2200;
/** Taille d'une vignette de ligne sur ordinateur, bord non compris (`TrackPreviewFrame.css`). */
const VIGNETTE = '280×110';

const cliquer = (selecteur) => `document.querySelector(${JSON.stringify(selecteur)})?.click()`;
/** Bouton `texte` de la première ligne de la liste `liste`. */
const bouton = (liste, texte) => `[...document.querySelectorAll('${liste} .lib-row__actions button')].find((b) => b.textContent.trim() === '${texte}')?.click()`;
const themes = [
  { nom: 'sombre', ouvrir: `document.documentElement.dataset.theme = 'dark'`, fermer: `document.documentElement.dataset.theme = 'light'` },
  { nom: 'économe', ouvrir: `Object.assign(document.documentElement.dataset, { theme: 'dark', eco: '' })`, fermer: `delete document.documentElement.dataset.eco; document.documentElement.dataset.theme = 'light'` },
];
/** Une carte de message posée après `apres`, comme celles de la mémoire et des autorisations. */
const message = (apres) => ({
  nom: 'message',
  ouvrir: `(() => { const d = document.createElement('section'); d.className = 'ui-card banc-carte'; d.style.height = '90px'; document.querySelector('${apres}').after(d); })()`,
  fermer: `document.querySelector('.banc-carte')?.remove()`,
});
/** États d'une ligne : renommage, question de suppression. */
const etatsLigne = (liste) => [
  { nom: 'renommage', ouvrir: bouton(liste, 'Renommer'), fermer: bouton(liste, 'Annuler') },
  { nom: 'suppression', ouvrir: bouton(liste, 'Supprimer'), fermer: bouton(liste, 'Annuler') },
];
const tri = { nom: 'tri ouvert', ouvrir: cliquer('.lib-toolbar__sort'), fermer: cliquer('.lib-toolbar__sort') };

/** Listes (lot 357) : deux lignes par rangée au moins, puis autant qu'il en tient de 560 px (marges de 20, écart de 12). */
const lignesParRangee = (ecran) => Math.max(2, Math.floor((ecran - 40 + 12) / (560 + 12)));
const liste = (page) => ({
  page: '.lib-page',
  reperes: ['.lib-banner', '.lib-toolbar', '.lib-row', '.lib-row ~ .lib-row'],
  colonnes: (_largeur, { ecran }) => lignesParRangee(ecran),
  ecart: 12,
  rangeeOuverte: true,
  lot357: true,
  etats: [],
  ...page,
});

/**
 * Tuiles de la page Sport, boutons d'itinéraires compris quand ils prennent une case : toutes sur une rangée sur un écran
 * très large, sinon sans rangée dépareillée.
 */
const tuilesParRangee = (largeur, { rangees }) => {
  const n = rangees.filter((b) => b.s.startsWith('.home-family')).length;
  return largeur >= TRES_LARGE ? n + 1 : [0, 2, 3, 4, 4, 3, 3][n];
};
/** `n` tuiles au plus, les dernières retirées : des familles cachées dans Réglages (six en tout, sans la carte des sorties, au Profil depuis le 27/12). */
const tuiles = (n) => ({
  nom: `${n} tuile${n > 1 ? 's' : ''}`,
  ouvrir: `(() => { const nav = document.querySelector('.home-families'); window.__tuiles = [...nav.children]; while (nav.children.length > ${n}) nav.lastElementChild.remove(); })()`,
  fermer: `document.querySelector('.home-families').append(...window.__tuiles)`,
});

/**
 * Pages à visiter.
 *  - `chemin`, `pret` (expression vraie une fois la page remplie), `page` (son conteneur) ;
 *  - `reperes` : éléments dont la place se lit en clair dans la partie « neutre » ;
 *  - `cartes` : ce qui ne doit ni se recouvrir ni sortir de l'écran ; `colonnes(largeur, mesure)` : cartes attendues sur la
 *    rangée la plus remplie ; `rangees` : les seules cartes comptées par colonne ; `ecart` : entre deux cartes, la marge de
 *    la page par défaut ; `rangeeOuverte` : la dernière rangée peut rester incomplète ;
 *  - `racine` : la page porte la racine du Profil ; `entiere` : elle tient dans l'écran dès 1366×768 ;
 *  - `lot357` : sans disposition ordinateur avant ce lot ;
 *  - `etats` : états essayés après le chargement, `ouvrir` et `fermer` étant des expressions ; `etatsOrdinateur` : ceux
 *    de la seule partie « ordinateur ».
 */
const periode = (rang) => `document.querySelectorAll('.profile-periods [role=radio]')[${rang}].click()`;
const TOUTES = [
  {
    nom: 'Profil',
    chemin: '/',
    page: '.profile',
    pret: `Number(document.querySelector('canvas.profile-root')?.dataset.longueur) > 20 && document.querySelectorAll('.profile .actchart').length === 2 && Boolean(document.querySelector('.profile-spot')) && !document.querySelector('.profile > p.ui-hint')`,
    reperes: ['.welcome-banner', '.profile-level', '.profile-periods', '.profile-figures', '.profile-split', '.actchart', '.actchart ~ .actchart', '.outings-tile'],
    cartes: ['.welcome-banner', '.avatar-picker', '.profile-level', '.profile-periods', '.profile-notices', '.profile-figures', '.profile-split', '.actchart', '.outings-tile'],
    rangees: ['.profile-figures', '.profile-split', '.actchart'],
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
      ...themes,
    ],
  },
  {
    nom: 'Sport',
    chemin: '/accueil',
    page: '.home',
    pret: `Boolean(document.querySelector('.recent-activities .lib-row')) && Boolean(document.querySelector('.tutorial-card')) && /\\(7\\)/.test(document.querySelector('.home-actions').textContent)`,
    reperes: ['.recent-activities', '.lib-row__preview', '.tutorial-card', '.home-family', '.home-family ~ .home-family', '.home-family:last-child', '.home-action', '.home-action ~ .home-action'],
    cartes: ['.recent-activities', '.tutorial-card', '.home-family', '.home-actions', '.banc-carte'],
    rangees: ['.home-family', '.home-actions'],
    colonnes: tuilesParRangee,
    ecart: 16,
    entiere: true,
    lot357: true,
    etats: [...etatsLigne('.recent-activities'), message('.recent-activities')],
    // La leçon en dernier : fermée, elle ne revient qu'au chargement suivant.
    etatsOrdinateur: [
      ...[1, 2, 3, 4, 5].map(tuiles), ...themes,
      { nom: 'leçon fermée', ouvrir: cliquer('.tutorial-card__close'), fermer: '0' },
    ],
  },
  liste({
    nom: 'À pied',
    chemin: '/course',
    pret: `document.querySelectorAll('.lib-page > .lib-list > .lib-row').length === 11`,
    cartes: ['.lib-banner', '.lib-bar', '.lib-page > .ui-card', '.lib-page > .lib-list > .lib-row'],
    rangees: ['.lib-page > .lib-list > .lib-row'],
    etats: [
      tri, ...etatsLigne('.lib-page > .lib-list'), message('.lib-banner'),
      { nom: 'une seule sortie', ouvrir: `window.__lignes = [...document.querySelectorAll('.lib-page > .lib-list > .lib-row')].slice(1); window.__lignes.forEach((l) => l.remove())`, fermer: `document.querySelector('.lib-page > .lib-list').append(...window.__lignes)` },
    ],
    etatsOrdinateur: themes,
  }),
  liste({
    nom: 'À pied planifiées',
    chemin: '/course?vue=planifiees',
    pret: `document.querySelectorAll('.lib-page > .lib-list > .lib-row').length === 5`,
    cartes: ['.lib-banner', '.lib-bar', '.lib-page > .lib-list > .lib-row'],
    rangees: ['.lib-page > .lib-list > .lib-row'],
  }),
  liste({
    nom: 'Surf',
    chemin: '/surf',
    pret: `document.querySelectorAll('.lib-page > .lib-list > .lib-row').length === 5`,
    cartes: ['.lib-banner', '.lib-bar', '.lib-page > .ui-card', '.lib-page > .lib-list > .lib-row'],
    rangees: ['.lib-page > .lib-list > .lib-row'],
    etats: [tri],
  }),
  liste({
    nom: 'Entraînement',
    chemin: '/fractionne',
    pret: `document.querySelectorAll('.train-tile').length === 2 && document.querySelectorAll('.lib-page > .ui-card').length === 2`,
    cartes: ['.lib-banner', '.lib-bar', '.train-tile', '.lib-page > .ui-card'],
    rangees: ['.train-tile'],
    colonnes: () => 2,
    etats: [tri],
  }),
  liste({
    nom: 'Itinéraires planifiés',
    chemin: '/itineraires/liste',
    page: '.ui-page',
    pret: `document.querySelectorAll('.lib-row').length === 7`,
    reperes: ['.ui-page-header', '.ui-field', '.ui-tabs', '.lib-row', '.lib-row ~ .lib-row'],
    cartes: ['.ui-page-header', '.routes-bar', '.lib-row'],
    rangees: ['.lib-row'],
    etats: [{ nom: 'menu ouvert', ouvrir: `document.querySelector('.lib-row .ui-more__button').click()`, fermer: `document.querySelector('.lib-row .ui-more__button').click()` }],
  }),
  liste({
    nom: 'Activités récentes',
    chemin: '/recentes',
    pret: `document.querySelectorAll('.recent-activities .lib-row').length === 10`,
    cartes: ['.lib-banner', '.recent-activities .lib-row'],
    rangees: ['.recent-activities .lib-row'],
    etats: etatsLigne('.recent-activities'),
  }),
];
const PAGES = choixPages ? TOUTES.filter((p) => choixPages.includes(p.nom)) : TOUTES;
const PROFIL = TOUTES[0];

// --- Heure de la page et réglages : posés avant tout script, à chaque chargement ---
const MAINTENANT = new Date(2026, 6, 6, 12).getTime();
const semaine = (w) => new Date(2026, 0, 5 + 7 * w, 10).getTime();
const DEPART = `(() => {
  const off = ${MAINTENANT - Date.now()};
  const R = Date;
  class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } }
  window.Date = D;
  try {
    localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { name: 'Alex', hrMax: 190, hrRest: 50, weightKg: 70, heightCm: 178, birthYear: 1990, sex: 'm' } }));
    // Ni rejeu de la racine, ni volet retenu ouvert, ni leçon fermée d'une vue à l'autre ; rien n'en passe entre onglets.
    const tues = ['tracker.profil', 'tracker.sections', 'tracker.tutoriels'];
    for (const cle of tues) localStorage.removeItem(cle);
    const ecrire = Storage.prototype.setItem;
    Storage.prototype.setItem = function (cle, valeur) { if (!tues.includes(cle)) ecrire.call(this, cle, valeur); };
  } catch {}
})();`;

const empreinte = (texte) => createHash('sha1').update(texte).digest('hex').slice(0, 12);
let echecs = 0;

/** Un onglet : son écran, l'ouverture d'une page, et ses lignes de texte gardées jusqu'à leur tour (`journal`). */
const ouvrirOnglet = async () => {
  const o = await connect({ port, width: 1440, height: 900, shotDir, isolated: true, ignorerWorkers: true });
  await o.blockNetwork();
  await o.send('Page.addScriptToEvaluateOnNewDocument', { source: DEPART });
  o.journal = [];
  o.dit = (ligne) => o.journal.push(ligne);
  o.verifier = (quoi, ok, detail) => {
    o.dit(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`);
    if (!ok) echecs++;
  };
  o.ecran = async ({ l, h, densite = 1, doigt = false }) => {
    await o.send('Emulation.setDeviceMetricsOverride', { width: l, height: h, deviceScaleFactor: densite, mobile: doigt });
    await o.send('Emulation.setTouchEmulationEnabled', { enabled: doigt, maxTouchPoints: doigt ? 5 : 1 });
  };
  /** Ouvre une page à cet écran, une fois ses cartes et ses polices là. */
  o.ouvrir = async (page) => {
    await o.go(page.chemin, 5000);
    if (!await o.waitFor(page.pret, { timeout: 30000, every: 50, label: `${page.nom} remplie` })) o.verifier(`${page.nom} remplie`, false);
    await o.evaluate('document.fonts.ready.then(() => true)');
    await o.settle({ max: 2000, label: page.nom });
  };
  return o;
};

/** Joue les tâches dans `ONGLETS` onglets et rend leur texte dans l'ordre donné. */
const jouer = async (taches) => {
  const textes = taches.map(() => null);
  let suivante = 0;
  let rendue = 0;
  await Promise.all(onglets.map(async (o) => {
    while (suivante < taches.length) {
      const i = suivante++;
      o.journal = [];
      await taches[i](o);
      textes[i] = o.journal;
      while (rendue < taches.length && textes[rendue]) for (const ligne of textes[rendue++]) console.log(ligne);
    }
  }));
};

/** Place et taille de chaque élément visible de la page, une ligne chacun ; un dessin SVG compte pour un élément. */
const releve = (o, page) => o.evaluate(`(() => {
  const page = document.querySelector(${JSON.stringify(page.page)});
  const o = page.getBoundingClientRect();
  const lignes = [];
  for (const el of page.querySelectorAll('*')) {
    if (el.closest('.welcome-version') || el.parentElement.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
    // Le cadre d'une vignette, pas son image, qui peut venir après le relevé.
    if (el.parentElement.closest('.lib-row__preview')) continue;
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
const vide = { ...PROFIL, etats: [], pret: `Boolean(document.querySelector('.profile-figures'))` };
const sportVide = { ...TOUTES[1], etats: [], pret: `Boolean(document.querySelector('.tutorial-card')) && /\\(0\\)/.test(document.querySelector('.home-actions').textContent)` };
const VUES = [
  { nom: 'téléphone 390×844', l: 390, h: 844, doigt: true },
  { nom: 'téléphone 360×740', l: 360, h: 740, doigt: true },
  { nom: 'téléphone tourné 834×375', l: 834, h: 375, doigt: true },
  { nom: 'tablette 1180×820', l: 1180, h: 820, doigt: true },
  { nom: 'fenêtre 1000×800', l: 1000, h: 800, doigt: false },
];
const dire = async (o, page, vue, etat) => {
  const r = await releve(o, page);
  o.dit(`${page.nom} · ${vue.nom} · ${etat} : page ${r.hauteur} (document ${r.document}), ${r.lignes.length} éléments, places ${empreinte(r.lignes.join('\n'))}${page.racine ? `, racine ${r.longueur} px, dessin ${empreinte(r.dessin)}` : ''}`);
  o.dit(`   ${r.reperes}`);
  if (shotDir) writeFileSync(`${shotDir}/largeur-${page.nom}-${vue.l}-${etat.replace(/ /g, '-')}.txt`, `${r.lignes.join('\n')}\n`);
};

const onglets = await Promise.all(Array.from({ length: ONGLETS }, ouvrirOnglet));
const [premier] = onglets;
if (PARTIE_NEUTRE) {
  console.log('--- Ailleurs que sur ordinateur : même texte avant et après ---');
  await jouer([vide, sportVide].flatMap((page) => [VUES[0], VUES[3]].map((vue) => async (o) => {
    await o.ecran(vue);
    await o.ouvrir(page);
    await dire(o, page, vue, 'aucune session');
  })));
}

/** La disposition ordinateur est-elle dans le CSS de cette version ? */
const disposition = async (o) => o.evaluate(`[...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.media?.mediaText === ${JSON.stringify(DISPOSITION)}); } catch { return false; } })`);

/** Boîtes des cartes, débordement, et pixels de la racine à plus de 5 px à l'intérieur d'un cadre. */
const mesure = (o, page) => o.evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(page.page)});
  const o = el.getBoundingClientRect();
  const boites = (liste) => liste.flatMap((s) => [...document.querySelectorAll(s)].map((e, i) => [i ? s + ' n° ' + (i + 1) : s, e.getBoundingClientRect()])).filter(([, r]) => r.height > 0)
    .map(([s, r]) => ({ s, x: r.left - o.left, y: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }));
  const cartes = boites(${JSON.stringify(page.cartes)});
  const c = document.querySelector('canvas.profile-root');
  let encre = [];
  let total = 0;
  if (c && c.width) {
    // La tuile de la carte des sorties cache les radicelles qui pendent dessous, tant qu'elle est au-dessus du canevas et opaque.
    const tuile = document.querySelector('.outings-tile');
    const style = tuile && getComputedStyle(tuile);
    const dessus = style && Number(style.zIndex) > Number(getComputedStyle(c).zIndex) && style.backgroundColor.startsWith('rgb(') ? ['.outings-tile'] : [];
    const k = c.width / c.offsetWidth;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) total++;
    encre = cartes.filter((b) => !['.welcome-banner', '.avatar-picker', '.profile-notices', ...dessus].includes(b.s)).map((b) => {
      let n = 0;
      for (let y = Math.ceil((b.y + 5) * k); y < Math.floor((b.b - 5) * k); y++) for (let x = Math.ceil((b.x + 5) * k); x < Math.floor((b.r - 5) * k); x++) if (d[(y * c.width + x) * 4 + 3] > 40) n++;
      return { s: b.s, n };
    }).filter((e) => e.n > 0);
  }
  const barre = document.querySelector('.lib-bar, .routes-bar');
  return {
    cartes, rangees: boites(${JSON.stringify(page.rangees)}), encre, total, longueur: Number(c?.dataset.longueur ?? 0),
    page: Math.round(o.height), document: document.documentElement.scrollHeight,
    largeur: Math.round(o.width), ecran: document.documentElement.clientWidth, vue: innerHeight,
    deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    // Texte ou bouton coupé par sa ligne, sa tuile ou sa barre.
    coupes: [...document.querySelectorAll('.lib-row, .lib-row__actions, .home-family, .home-family__name, .home-action, .lib-bar, .routes-bar, .tutorial-card')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
    vignettes: [...new Set([...document.querySelectorAll('.lib-row__preview')].map((e) => e.clientWidth + '×' + e.clientHeight))],
    barre: barre ? Math.round(barre.getBoundingClientRect().height) : 0,
    marge: parseFloat(getComputedStyle(el).paddingLeft),
    fin: matchMedia('(pointer: fine)').matches,
  };
})()`);

/** Contrôles de la partie « ordinateur » sur l'état présent de la page. */
const controler = async (o, page, titre, largeur, colonnes = page.colonnes) => {
  const m = await mesure(o, page);
  const etiquette = `${page.nom} · ${titre}`;
  const recouvrements = m.cartes.flatMap((a, i) => m.cartes.slice(i + 1).filter((b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5).map((b) => `${a.s} et ${b.s}`));
  o.verifier(`${etiquette} : rien ne déborde, cartes dans l'écran, sans recouvrement`,
    m.fin && !m.deborde && m.coupes.length === 0 && recouvrements.length === 0 && m.cartes.every((b) => b.x >= -0.5 && b.r <= m.ecran + 0.5), JSON.stringify({ deborde: m.deborde, coupes: m.coupes, recouvrements, fin: m.fin }));
  // Rangées : les cartes qui commencent à la même hauteur ; chacune va d'une marge à l'autre, sans case vide.
  const rangees = new Map();
  for (const b of m.rangees) rangees.set(Math.round(b.y), [...(rangees.get(Math.round(b.y)) ?? []), b]);
  const lignes = [...rangees.values()];
  const prevues = colonnes(largeur, m);
  const attendu = Math.min(prevues, m.rangees.length);
  const nombres = lignes.map((l) => l.length).join(' + ');
  o.verifier(`${etiquette} : ${attendu} colonne(s)`, Math.max(...lignes.map((l) => l.length)) === attendu, nombres);
  const ecart = page.ecart ?? m.marge;
  const pleines = lignes.every((l, rang) => {
    const t = [...l].sort((a, b) => a.x - b.x);
    const ouverte = page.rangeeOuverte && rang === lignes.length - 1 && l.length < prevues;
    return Math.abs(t[0].x - m.marge) < 1 && (ouverte || Math.abs(t.at(-1).r - (m.ecran - m.marge)) < 1) && t.every((b, i) => i === 0 || Math.abs(b.x - t[i - 1].r - ecart) < 1.5)
      && (!page.lot357 || t.every((b) => Math.abs(b.b - t[0].b) < 1));
  });
  o.verifier(`${etiquette} : chaque rangée va d'une marge à l'autre`, pleines && m.largeur === m.ecran, JSON.stringify(lignes));
  if (page.racine) o.verifier(`${etiquette} : la racine est dessinée, sur aucun cadre`, m.longueur > 0 && m.total > 100 && m.encre.length === 0, JSON.stringify({ longueur: m.longueur, encre: m.encre }));
  if (m.vignettes.length > 0) o.verifier(`${etiquette} : vignettes de ${VIGNETTE}`, m.vignettes.join() === VIGNETTE, m.vignettes.join(', '));
  // Itinéraires : cinq onglets, un tri et deux boutons à libellé ne tiennent pas sous 1200 px ; les onglets passent à la ligne. De même les deux tris dépliés d'une bibliothèque (lot 372).
  if (m.barre > 0 && !(largeur < 1200 && (page.chemin === '/itineraires/liste' || etiquette.endsWith('tri ouvert')))) o.verifier(`${etiquette} : boutons sur une rangée`, m.barre <= 50, `${m.barre} px`);
  return m;
};

const ECRANS = [
  { nom: '1100×800', l: 1100, h: 800 }, { nom: '1366×768', l: 1366, h: 768 }, { nom: '1440×900', l: 1440, h: 900 },
  { nom: '1920×1080', l: 1920, h: 1080 }, { nom: '2560×1440', l: 2560, h: 1440 }, { nom: '3440×1440', l: 3440, h: 1440 },
  { nom: '1920×1080 à 125 %', l: 1536, h: 864, densite: 1.25 }, { nom: '1920×1080 à 150 %', l: 1280, h: 720, densite: 1.5 },
];
let ordinateur = PARTIE_ORDINATEUR;
let lot357 = false;
if (PARTIE_ORDINATEUR) {
  await premier.ecran(ECRANS[2]);
  await premier.ouvrir(sportVide);
  lot357 = await premier.evaluate(`Boolean(document.querySelector('.home-tiles'))`);
  await premier.ouvrir(vide);
  ordinateur = await disposition(premier);
  if (ordinateur) {
    console.log('--- Ordinateur ---');
    await jouer([vide, ...(lot357 ? [sportVide] : [])].map((page) => async (o) => {
      await o.ecran(ECRANS[2]);
      await o.ouvrir(page);
      await controler(o, page, '1440×900, aucune session', 1440);
      await o.shoot(`largeur-${page.nom}-1440-vide`);
    }));
  }
}

/** 26 sessions, une par lundi : course, vélo (seul à monter), wingfoil, surf ; FC de 150 sauf en surf. Une de plus, sans type. */
const TYPES = [['running', 3.1], ['cycling', 7], ['wingfoil', 8], ['running', 3.3], ['surfing', 2]];
const gpx = (w) => {
  const [type, vitesse] = w < 26 ? TYPES[w % TYPES.length] : ['', 3];
  const debut = w < 26 ? semaine(w) : semaine(25) + 24 * 3600e3;
  const points = [];
  for (let k = 0; k <= 270; k++) {
    const fc = type === 'surfing' ? '' : `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + (w % 20)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`;
    points.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * 10 * vitesse) / 80500).toFixed(7)}"><ele>${(50 + (type === 'cycling' ? k : 0)).toFixed(1)}</ele><time>${new Date(debut + k * 10_000).toISOString()}</time>${fc}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>${type} ${w}</name>${type ? `<type>${type}</type>` : ''}<trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};
const fichiers = Array.from({ length: 27 }, (_, w) => [`seance-${String(w).padStart(2, '0')}.gpx`, gpx(w)]);
const importer = async (o) => {
await o.ecran(ECRANS[2]);
await o.go('/course', 5000);
await o.waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 30000, every: 50, label: 'champ de fichier' });
await o.evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".gpx"]');
  const dt = new DataTransfer();
  for (const [nom, texte] of ${JSON.stringify(fichiers)}) dt.items.add(new File([texte], nom, { type: 'application/gpx+xml' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
if (!await o.waitFor(async () => ((await o.records())?.length ?? 0) >= fichiers.length, { timeout: 60000, label: 'fiches importées' })) throw new Error('fiches non importées');
await o.settle({ max: 3000, label: 'import' });
};

const NOM_LONG = 'Grande boucle du dimanche par la crête, le col des Vents et le retour au bord du canal avec tout le groupe';
/** Itinéraires : nom et activité, un par jour. */
const ITINERAIRES = [
  ['Boucle du lac', 'running'], [NOM_LONG, 'running'], ['Tour de la colline', 'running'], ['Sentier des douaniers', 'running'], ['Balade du soir', 'a-marche'],
  ['Col des Vents', 'cycling'], ['Tracé libre', null],
];
const itineraires = ITINERAIRES.map(([name, activityId], i) => {
  const at = new Date(2026, 1, 3 + i, 10).toISOString();
  return [`it-${i}.json`, JSON.stringify({
    format: 'tracker-itineraire', version: 3, name, activityId, createdAt: at, updatedAt: at,
    waypoints: [{ lat: 43.6, lon: 3.8 }, { lat: 43.61, lon: 3.81 + i / 100 }],
    legs: [{ mode: 'straight', points: [[43.6, 3.8], [43.61, 3.81 + i / 100]] }],
  })];
});
// Un lieu, le même partout : le losange du spot préféré. Des noms longs, une note, des sorties à la marche, en gravel et en VTT.
const remplir = async (o) => {
await importer(o);
await o.evaluate(`(async () => {
  const racine = await (await navigator.storage.getDirectory()).getDirectoryHandle('Tracker');
  const dir = await racine.getDirectoryHandle('sessions');
  const ecrire = async (h, texte) => { const w = await h.createWritable(); await w.write(texte); await w.close(); };
  for await (const [nom, h] of dir.entries()) {
    if (!nom.endsWith('.json')) continue;
    const fiche = JSON.parse(await (await h.getFile()).text());
    if (fiche.sport !== null) fiche.place = { name: 'Plage du Phare', kind: 'eau', search: 'eau', source: 'user', version: 1, fetchedAt: '2026-01-01T00:00:00.000Z' };
    const w = Math.round((fiche.summary.startMs - ${semaine(0)}) / (7 * 24 * 3600e3));
    if (fiche.sport !== null && (w === 25 || w === 10)) fiche.name = ${JSON.stringify(NOM_LONG)};
    if (w === 20) fiche.notes = { ...fiche.notes, comment: 'Vent de face au retour, jambes lourdes, à refaire dans l’autre sens un jour sans vent' };
    if (fiche.sport === 'running' && w % 10 === 3) fiche.activityId = 'a-marche';
    if (w === 6) fiche.activityId = 'a-gravel';
    if (w === 11) fiche.activityId = 'a-vtt';
    await ecrire(h, JSON.stringify(fiche));
  }
  const parcours = await racine.getDirectoryHandle('itineraires', { create: true });
  for (const [nom, texte] of ${JSON.stringify(itineraires)}) await ecrire(await parcours.getFileHandle(nom, { create: true }), texte);
  return 'ok';
})()`);
};
await Promise.all(onglets.map(remplir));

// --- a) Neutre ---
if (PARTIE_NEUTRE) {
  await jouer(PAGES.flatMap((page) => VUES.map((vue) => async (o) => {
    await o.ecran(vue);
    await o.ouvrir(page);
    o.verifier(`${vue.nom} : écran au ${vue.doigt ? 'doigt' : 'pointeur'}`, (await o.evaluate(`matchMedia('(pointer: coarse)').matches`)) === vue.doigt);
    await dire(o, page, vue, 'au chargement');
    for (const etat of page.etats) {
      await o.evaluate(etat.ouvrir);
      await o.settle({ max: 1500, label: etat.nom });
      await dire(o, page, vue, etat.nom);
      await o.evaluate(etat.fermer);
      await o.settle({ max: 1500, label: `${etat.nom}, refermé` });
    }
  })));
}

// --- b) Ordinateur ---
if (PARTIE_ORDINATEUR && !ordinateur) console.log('Ordinateur : version sans disposition ordinateur, partie sautée.');
if (ordinateur) {
  if (!lot357) console.log("Ordinateur : version d'avant le lot 357, seul le Profil est joué.");
  const pages = PAGES.filter((p) => lot357 || !p.lot357);
  const places = new Map();
  await jouer(pages.flatMap((page) => ECRANS.map((e) => async (o) => {
    await o.ecran(e);
    await o.ouvrir(page);
    const m = await controler(o, page, e.nom, e.l);
    places.set(`${page.nom} ${e.nom}`, JSON.stringify(m.cartes));
    o.dit(`      page ${m.page} px pour ${m.vue} px d'écran${page.racine ? `, racine ${m.longueur} px` : ''}`);
    if (page.entiere && e.l >= 1366) o.verifier(`${page.nom} · ${e.nom} : page entière sans défiler`, m.document <= m.vue, `${m.document} px`);
    await o.shoot(`largeur-${page.nom}-${e.nom.replace(/[ %×]+/g, '-')}`);
    for (const etat of [...page.etats, ...(page.etatsOrdinateur ?? [])]) {
      await o.evaluate(etat.ouvrir);
      await o.settle({ max: 1500, label: etat.nom });
      const ouvert = await controler(o, page, `${e.nom}, ${etat.nom}`, e.l, etat.colonnes);
      // Ni un bloc déplié, ni un message, ni la période, ni la barre de défilement qu'ils font paraître. L'économe est à
      // part : sa bande sans photo a une autre hauteur, donc une autre place de la pousse.
      if (page.racine && etat.nom !== 'économe') {
        o.verifier(`${page.nom} · ${e.nom}, ${etat.nom} : même longueur de racine qu'au chargement`, Math.abs(ouvert.longueur - m.longueur) <= 1, `${m.longueur} puis ${ouvert.longueur}`);
      }
      if (['1440×900', '2560×1440'].includes(e.nom)) await o.shoot(`largeur-${page.nom}-${e.l}-${etat.nom.replace(/ /g, '-')}`);
      await o.evaluate(etat.fermer);
      await o.settle({ max: 1500, label: `${etat.nom}, refermé` });
    }
  })));
  // Fenêtre redimensionnée sans rechargement, une colonne d'abord : la même page qu'au chargement à cette taille.
  await jouer(pages.map((page) => async (o) => {
    await o.ecran({ l: 1000, h: 800 });
    await o.ouvrir(page);
    for (const e of [ECRANS[2], ECRANS[4], ECRANS[0], ECRANS[3]]) {
      await o.ecran(e);
      await o.wait(200);
      await o.settle({ max: 2000, label: 'fenêtre redimensionnée' });
      const m = await controler(o, page, `fenêtre portée à ${e.nom}`, e.l);
      o.verifier(`${page.nom} · fenêtre portée à ${e.nom} : comme au chargement`, JSON.stringify(m.cartes) === places.get(`${page.nom} ${e.nom}`),
        `${JSON.stringify(m.cartes)} au lieu de ${places.get(`${page.nom} ${e.nom}`)}`);
    }
    await o.ecran({ l: 1000, h: 800 });
    await o.wait(200);
    await o.settle({ max: 2000, label: 'fenêtre rétrécie' });
    const etroite = await mesure(o, page);
    // Les tuiles d'Entraînement, étroites, tiennent déjà à deux sous 1100 px.
    if (page.nom !== 'Entraînement') o.verifier(`${page.nom} · fenêtre ramenée à 1000×800 : une colonne`, new Set(etroite.rangees.map((b) => Math.round(b.x))).size === 1 && etroite.rangees.every((b, i, l) => i === 0 || b.y >= l[i - 1].b));
  }));
  // Sans FC max connue : pas de carte de la charge, le graphe d'activités prend la largeur restante.
  if (PAGES.includes(PROFIL)) {
    for (const o of onglets) await o.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: { name: 'Alex' } }));` });
    const sansCharge = { ...PROFIL, pret: PROFIL.pret.replace('length === 2', 'length === 1') };
    await jouer([ECRANS[2], ECRANS[4]].map((e) => async (o) => {
      await o.ecran(e);
      await o.ouvrir(sansCharge);
      await controler(o, sansCharge, `${e.nom}, sans charge`, e.l);
      await o.shoot(`largeur-Profil-${e.l}-sans-charge`);
    }));
  }
}

const erreurs = onglets.flatMap((o) => o.logs).filter((l) => !l.startsWith('warning'));
console.log(erreurs.length === 0 ? 'ok    aucune erreur de console' : `ÉCHEC aucune erreur de console (${erreurs.join(' | ')})`);
if (erreurs.length > 0) echecs++;
console.log(echecs === 0 ? 'Tout passe.' : `${echecs} échec(s).`);
for (const o of onglets) await o.close();
process.exit(echecs === 0 ? 0 : 1);
