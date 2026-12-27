// Banc de test : la fenêtre guidée du premier lancement du programme Windows (lot 367), de bout en bout.
// Usage : node exe-premier-lancement.mjs <Tracker.exe> [<port de débogage>] [<dossier de la coquille>]
//   Le troisième argument lance une coquille compilée mais pas emballée, comme `exe-synchroniser.mjs` : <Tracker.exe> est
//   alors l'`electron.exe` de `bureau/node_modules`, et l'application servie se donne par `TRACKER_DIST` (dossier `dist/`).
// Hors registre (`scripts.mjs`) : le script lance lui-même le programme, en mode d'essai de la coquille (`TRACKER_BANC=1`),
// sur des dossiers du dossier temporaire du système : jamais le vrai Documents, jamais le profil du vrai programme, jamais
// un vrai téléphone (celui de la liaison sans câble est `bureau/dist/fauxTelephone.js`) ni le vrai pare-feu. Une mémoire
// de téléphone est d'abord préparée par le programme (GPX synthétiques, fiches vraies) ; puis les cas se jouent côte à
// côte, chacun son programme et ses ports (débogage : le port donné + 1 à + 7 ; sans-fil : + 201 à + 207).
// `BANC_CAS=a,e` ne joue que ces cas ; `BANC_CAPTURES=<dossier>` y range une image de chaque écran.
// Cas :
//  a. parcours complet : rien sur le disque avant le clic, dossier créé, sans-fil allumé par « Relier mon téléphone », code
//     lu, faux téléphone relié, rien d'échangé avant « Synchroniser », avancement en sorties, nombres de la fin égaux au
//     disque, « Voir mes sorties » ; puis relance : rien ne s'ouvre, pas de « Reprendre l'installation ». La première
//     fenêtre se relève aussi à 360 × 480 et en sombre, sans débordement ;
//  b. Program Files (sa variable détournée) choisi : refusé en mots simples, rien de créé, un dossier qui marche adopté d'un
//     bouton ; l'application du téléphone enregistrée dans un fichier ; « Plus tard » au téléphone, puis « Reprendre
//     l'installation » rouvre au téléphone ;
//  c. un dossier déjà rempli, avec les réglages d'un autre appareil : le bon compte, rien d'écrit avant le clic, la page se
//     recharge et la fenêtre reprend à l'étape du téléphone ;
//  d. « Plus tard » au dossier : la carte Mémoire est dessous, la fenêtre revient au lancement suivant ; un clic à côté ne
//     la ferme pas, Échap si ; le dossier choisi par la carte, elle ne revient plus ;
//  e. pare-feu qui bloque, « Autoriser Tracker » et son refus dit, code faux dit, code expiré et « Nouveau code » ; téléphone relié puis
//     « Plus tard » : « Reprendre l'installation » rouvre à la synchronisation ;
//  f. liaison coupée par le téléphone en route : « Le téléphone ne répond plus », les sorties déjà arrivées comptées, puis
//     la reprise seule au retour du téléphone, jusqu'à « Tout est prêt » ;
//  g. PC déjà servi, dossier retenu introuvable, réglage du programme illisible : la fenêtre ne s'ouvre jamais.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/cdp.mjs';
import { traceDroite } from './lib/traces.mjs';

const [exe, portArg, appArg] = process.argv.slice(2);
if (!exe) {
  console.error('Usage : node exe-premier-lancement.mjs <Tracker.exe> [<port>] [<dossier de la coquille>]');
  process.exit(1);
}
const PORT = Number(portArg ?? 9720); // port propre (exe-tous.mjs, SCRIPTS_EXE), les suivants pour les cas joués côte à côte
const ORIGINE = 'https://tracker.localhost'; // `bureau/origine.ts`
const CAS = process.env.BANC_CAS ? process.env.BANC_CAS.split(',').map((c) => c.trim()) : null;
const CAPTURES = process.env.BANC_CAPTURES || null;
if (CAPTURES) mkdirSync(CAPTURES, { recursive: true });
const { FauxTelephone } = createRequire(import.meta.url)(fileURLToPath(new URL('../../bureau/dist/fauxTelephone.js', import.meta.url)));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `);
const disparu = async (pid, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!vivant(pid)) return true; await pause(200); } return !vivant(pid); };

let echecs = 0;
const RACINE = mkdtempSync(join(tmpdir(), 'trk-pl-'));
const dossier = (...noms) => { const d = join(RACINE, ...noms); mkdirSync(d, { recursive: true }); return d; };

/** Tous les fichiers et dossiers sous `racine`, chemins relatifs en `/`, triés ; vide sans dossier. */
const arbre = (racine) => {
  if (!existsSync(racine)) return [];
  const sortie = [];
  const voir = (d, prefixe) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { sortie.push(`${prefixe}${e.name}/`); voir(join(d, e.name), `${prefixe}${e.name}/`); } else sortie.push(`${prefixe}${e.name}`);
    }
  };
  voir(racine, '');
  return sortie.sort();
};
/** Arbre avec la taille et l'heure de chaque fichier : change si quoi que ce soit est écrit. */
const empreinte = (racine) => arbre(racine).map((c) => (c.endsWith('/') ? c : `${c}:${statSync(join(racine, c)).size}:${statSync(join(racine, c)).mtimeMs}`)).join('|');
const fichiersDe = (memoire, sous, ext) => (existsSync(join(memoire, sous)) ? readdirSync(join(memoire, sous)).filter((n) => n.endsWith(ext)).sort() : []);
const gpxDe = (memoire) => fichiersDe(memoire, 'sessions', '.gpx');
const fichesDe = (memoire) => fichiersDe(memoire, 'sessions', '.json');
const lireJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

/** Le déroulé d'un cas : ses contrôles gardés pour sortir d'un bloc, ses ports. */
const nouveauCas = (nom, rang) => {
  const lignes = [];
  return {
    nom, port: PORT + rang, sansFil: PORT + 200 + rang, lignes,
    dit: (texte) => lignes.push(texte),
    check: (quoi, ok, detail) => { lignes.push(`${ok ? 'ok   ' : 'ÉCHEC'} ${nom}. ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`); if (!ok) echecs++; },
  };
};

const lances = new Set();
/** Une instance du programme sur le port du cas ; `env` s'ajoute à l'environnement d'essai. */
async function lancer(cas, profil, env = {}) {
  const complet = { ...process.env, TRACKER_BANC: '1', TRACKER_PROFIL: profil, TRACKER_BANC_MONTRER: 'transparente', TRACKER_BANC_SANSFIL_PORT: String(cas.sansFil), ...env };
  // Rien du téléphone, du sans-fil, de la mémoire ni de l'application du téléphone ne vient de l'environnement du poste.
  for (const cle of Object.keys(complet)) {
    if (cle.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete complet[cle];
    if (/^TRACKER_(BANC_(SANSFIL|TELEPHONE|RACINE_TELEPHONE|DOSSIER|COPIES|APK|APPLICATION|MONTRE$|MONTRE_)|MEMOIRE|DOCUMENTS|APK)/.test(cle) && !(cle in env) && cle !== 'TRACKER_BANC_SANSFIL_PORT') delete complet[cle];
  }
  const child = spawn(exe, [...(appArg ? [appArg] : []), `--remote-debugging-port=${cas.port}`, '--lang=fr-FR', '--force-device-scale-factor=1', '--hide-scrollbars'], { env: complet, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  lances.add(child.pid);
  const journal = [];
  const lire = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) journal.push(l.trim()); };
  child.stdout.on('data', lire);
  child.stderr.on('data', lire);
  let ws = null;
  for (let k = 0; k < 300 && !ws; k++) {
    await pause(100);
    try { ws = (await (await fetch(`http://127.0.0.1:${cas.port}/json/list`)).json()).find((p) => p.type === 'page')?.webSocketDebuggerUrl ?? null; } catch { /* pas prêt */ }
  }
  if (!ws) { spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true }); throw new Error(`le programme ne répond pas : ${journal.slice(-5).join(' | ')}`); }
  // Lue par `connect` avant toute attente : les cas joués côte à côte ne se prennent pas leur page.
  process.env.BANC_WS = ws;
  const b = await connect({ port: cas.port, base: ORIGINE, width: 1200, height: 860, shotDir: CAPTURES ?? undefined });
  await b.blockNetwork();
  return { child, journal, b };
}
/** Ferme le programme comme la croix, sinon de force ; attend sa disparition. */
async function fermer(p) {
  try { await p.b.close(); } catch { /* page déjà fermée */ }
  spawnSync('taskkill', ['/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
  if (!(await disparu(p.child.pid, 6000))) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
    await disparu(p.child.pid, 5000);
  }
  await pause(500); // attente fixe voulue : le même profil est souvent rouvert juste après, ses fichiers à peine relâchés
}
/** Lance, joue `essai`, ferme toujours ; une erreur de console de la page est un échec. */
async function avecProgramme(cas, profil, env, essai) {
  let p = null;
  try {
    p = await lancer(cas, profil, env);
    await essai(p.b, p);
    const erreurs = p.b.logs.filter((l) => /^(EXCEPTION|error)/.test(l) && !/Failed to (fetch|load resource)|ERR_BLOCKED/.test(l));
    cas.check('aucune erreur dans la console de la page', erreurs.length === 0, erreurs.slice(0, 3).join(' | '));
  } catch (e) {
    cas.check(`essai interrompu : ${e.message}`, false);
  } finally {
    if (p) await fermer(p);
  }
}

const F = '.first-run';
/** Attend l'écran `ecran` (`data-ecran`, `FirstRunFrame`), puis rend le titre, le texte et les boutons de la fenêtre. */
async function ecran(cas, b, nom, timeout = 12000) {
  await b.waitFor(`Boolean(document.querySelector('${F} [data-ecran="${nom}"]'))`, { timeout, label: `${cas.nom}, écran ${nom}` });
  const r = await b.evaluate(`(() => {
    const f = document.querySelector('${F}');
    if (!f) return null;
    return {
      ecran: f.querySelector('[data-ecran]').dataset.ecran,
      titre: f.querySelector('.ui-dialog__head strong').textContent.trim(),
      texte: f.innerText.replace(/\\s+/g, ' '),
      boutons: [...f.querySelectorAll('button:not(.ui-dialog__close)')].map((x) => x.textContent.trim()),
      etapes: [...f.querySelectorAll('.first-run__steps li')].map((x) => x.textContent.trim()).join(' / '),
      actif: document.activeElement?.textContent.trim() ?? null,
    };
  })()`);
  cas.check(`écran « ${nom} »`, r?.ecran === nom, JSON.stringify(r ?? (await b.evaluate(`document.body.innerText.slice(0, 300)`))));
  return r ?? { ecran: null, titre: '', texte: '', boutons: [], etapes: '', actif: null };
}
const cliquer = async (cas, b, texte) => cas.check(`clic « ${texte} »`, (await b.clickText(texte, `${F} button`)) === 'ok');
const ouverte = (b) => b.evaluate(`Boolean(document.querySelector('${F}'))`);
const capture = async (b, nom) => {
  if (!CAPTURES) return;
  await b.settle({ max: 600, label: nom });
  await b.shoot(nom);
};
/** Rien ne dépasse : la fenêtre tient dans la page, et son contenu dans sa largeur. */
const debordement = (b) => b.evaluate(`(() => {
  const f = document.querySelector('${F}');
  const r = f.getBoundingClientRect();
  const larges = [...f.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > r.right + 1).map((x) => x.className || x.tagName);
  return f.scrollWidth <= f.clientWidth && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && larges.length === 0
    ? 'ok' : JSON.stringify({ l: [f.scrollWidth, f.clientWidth], r: [r.left, r.top, r.right, r.bottom], larges });
})()`);
/** Taille de la fenêtre du programme, et thème du système. */
const taille = (b, width, height) => b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const sombre = (b, oui) => b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: oui ? 'dark' : 'light' }] });

/** Le code montré : six chiffres, lus sans l'espace du milieu. */
const lireCode = (b) => b.waitFor(`(() => { const c = document.querySelector('.first-run__code')?.textContent.trim() ?? ''; return /^\\d{6}$/.test(c) ? c : null; })()`, { timeout: 8000, label: 'code' });

const ouvrirReglages = async (b) => {
  await b.click(`[...document.querySelectorAll('a')].find((x) => x.getAttribute('href') === '/parametres')`);
  await b.waitFor(`[...document.querySelectorAll('[role=button]')].some((x) => x.textContent.trim() === 'Mémoire')`, { timeout: 8000, label: 'carte Mémoire' });
};
const REPRENDRE = "Reprendre l'installation";
const boutonReprendre = `[...document.querySelectorAll('button')].some((x) => x.textContent.trim() === ${JSON.stringify(REPRENDRE)})`;
/** « Reprendre l'installation » depuis Réglages, carte repliée. */
const reprendre = async (cas, b) => {
  await ouvrirReglages(b);
  await b.waitFor(boutonReprendre, { timeout: 8000, label: REPRENDRE });
  cas.check(`clic « ${REPRENDRE} » dans Réglages`, (await b.clickText(REPRENDRE)) === 'ok');
};

// ---------- les mémoires ----------
const NB = 9;
const MARQUEUR = `${JSON.stringify({ format: 'tracker-memoire', version: 1 })}\n`;
const poserSessions = (memoire, n) => {
  mkdirSync(join(memoire, 'sessions'), { recursive: true });
  for (let k = 1; k <= n; k++) {
    writeFileSync(join(memoire, 'sessions', `2026-10-${String(k).padStart(2, '0')}_08-00-00_Sortie.gpx`), traceDroite({ debutMs: Date.UTC(2026, 9, k, 8, 0, 0), secondes: 300, vitesse: 4, type: 'wingfoil', nom: `Sortie ${k}` }));
  }
  writeFileSync(join(memoire, 'tracker.json'), MARQUEUR);
};
const SOURCE = dossier('source');
/** Un faux téléphone : les sessions préparées (GPX et fiches) et deux itinéraires dans son `Documents/Tracker`. */
const nouveauTelephone = (cas, options = {}) => {
  const memoire = dossier(cas.nom, 'telephone');
  cpSync(join(SOURCE, 'sessions'), join(memoire, 'sessions'), { recursive: true });
  writeFileSync(join(memoire, 'tracker.json'), MARQUEUR);
  mkdirSync(join(memoire, 'itineraires'), { recursive: true });
  // Deux dates de création : c'est elle qui fait l'identité d'un itinéraire.
  for (const [nom, date] of [['Tour du lac', '2026-10-05T08:00:00.000Z'], ['Montée', '2026-10-06T08:00:00.000Z']]) {
    writeFileSync(join(memoire, 'itineraires', `${nom}.json`), `${JSON.stringify({ format: 'tracker-itineraire', version: 3, name: nom, activityId: null, createdAt: date, updatedAt: date, waypoints: [{ lat: 43.5, lon: 3.9 }, { lat: 43.51, lon: 3.92 }], legs: [{ mode: 'straight', points: [[43.5, 3.9], [43.51, 3.92]] }] })}\n`);
    writeFileSync(join(memoire, 'itineraires', `${nom}.gpx`), `<gpx version="1.1" creator="banc"><rte><name>${nom}</name></rte></gpx>\n`);
  }
  return { memoire, faux: new FauxTelephone({ dossier: memoire, nom: 'Redmi', delaiMs: 20000, ...options }) };
};

// ---------- les cas ----------
async function casA(cas) {
  const profil = dossier('a', 'profil');
  const documents = dossier('a', 'documents');
  const memoire = join(documents, 'Tracker');
  // Téléphone un peu lent : l'avancement a le temps d'être lu.
  const { memoire: tel, faux } = nouveauTelephone(cas, { retarder: (c) => (c.type === 'lire' ? 60 : 0) });
  let liaison = null;
  await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents }, async (b) => {
    await sombre(b, false);
    const un = await ecran(cas, b, 'proposed');
    cas.check('titre, dossier proposé et étapes', un.titre === 'Bienvenue dans Tracker' && un.texte.includes(memoire) && un.etapes === 'Dossier / Téléphone / Synchronisation', JSON.stringify(un));
    cas.check('« Plus tard », « Choisir un autre endroit », « Utiliser ce dossier »', un.boutons.join('/') === 'Plus tard/Choisir un autre endroit/Utiliser ce dossier', un.boutons.join('/'));
    cas.check('le bouton principal a le clavier', un.actif === 'Utiliser ce dossier', un.actif);
    cas.check('rien sur le disque avant le clic', arbre(documents).length === 0 && !existsSync(join(profil, 'coquille.json')), arbre(documents).join(','));
    await capture(b, '1-dossier-clair');
    await sombre(b, true);
    await capture(b, '1-dossier-sombre');
    await sombre(b, false);
    await taille(b, 360, 480);
    await b.settle({ max: 800 });
    cas.check('360 × 480 : rien ne déborde (dossier)', (await debordement(b)) === 'ok', await debordement(b));
    await capture(b, '1-dossier-360x480');
    await taille(b, 1200, 860);
    await cliquer(cas, b, 'Utiliser ce dossier');

    const deux = await ecran(cas, b, 'telephone');
    cas.check('étape du dossier faite, celle du téléphone en cours', deux.titre === 'Reliez votre téléphone' && /^Dossier ✓ \/ Téléphone \/ Sync/.test(deux.etapes), deux.etapes);
    cas.check('Windows est annoncé, sans-fil éteint', deux.texte.includes("Windows va vous demander d'autoriser Tracker sur le réseau : acceptez."), deux.texte);
    cas.check('sans autre dossier que le proposé, son chemin n\'est pas redit ; sans application embarquée, pas de bloc', !deux.texte.includes('Vos sorties seront gardées') && !deux.texte.includes("n'est pas encore sur le téléphone"), deux.texte);
    cas.check('le dossier est créé et retenu', existsSync(join(memoire, 'tracker.json')) && lireJson(join(profil, 'coquille.json'))?.dossier === memoire, arbre(documents).join(','));
    await capture(b, '4-telephone');
    await cliquer(cas, b, 'Relier mon téléphone');
    const trois = await ecran(cas, b, 'code');
    const code = await lireCode(b);
    cas.check('le code, où le taper, le temps qui reste et l\'adresse', Boolean(code) && trois.titre === 'Tapez ce code sur le téléphone' && /Encore (1 min \d\d|\d+ s|2 min 00)\. Si le téléphone demande une adresse : 127\.0\.0\.1:\d+/.test(trois.texte), trois.texte);
    await capture(b, '5-code');
    await taille(b, 360, 480);
    await b.settle({ max: 800 });
    cas.check('360 × 480 : rien ne déborde (code)', (await debordement(b)) === 'ok', await debordement(b));
    await capture(b, '5-code-360x480');
    await taille(b, 1200, 860);
    const avantTel = empreinte(tel);
    liaison = await faux.appairer('127.0.0.1', cas.sansFil, code);

    const quatre = await ecran(cas, b, 'pret');
    await b.waitFor(`document.querySelector('${F}')?.innerText.includes('Rien ne sera supprimé.')`, { timeout: 4000, label: 'rien supprimé' });
    const texte4 = await b.evaluate(`document.querySelector('${F}').innerText.replace(/\\s+/g, ' ')`);
    cas.check('le téléphone est nommé, ce qui va se passer est dit', quatre.titre === 'Redmi est relié' && texte4.includes('Le PC va recevoir les sorties, les itinéraires et le profil du téléphone. Rien ne sera supprimé.'), `${quatre.titre} | ${texte4}`);
    await capture(b, '6-pret');
    await b.wait(1500); // attente fixe voulue : le contrôle qui suit prouve une absence (la synchronisation attend son clic)
    cas.check('rien d\'échangé avant « Synchroniser »', empreinte(tel) === avantTel && gpxDe(memoire).length === 0 && !existsSync(join(memoire, 'synchro')), arbre(memoire).join(','));
    await cliquer(cas, b, 'Synchroniser');
    const compte = await b.waitFor(`(/Sortie [3-9] sur ${NB}/.exec(document.querySelector('${F}')?.innerText ?? '') ?? [null])[0]`, { timeout: 20000, every: 30, label: 'avancement' });
    cas.check('l\'avancement compte les sorties', Boolean(compte), String(compte));
    if (CAPTURES) await b.shoot('7-en-cours');
    const cinq = await ecran(cas, b, 'fini', 60000);
    await b.waitFor(`document.querySelectorAll('.first-run__got > div').length >= 2 && !document.querySelector('.first-run__got').innerText.includes('…')`, { timeout: 8000, label: 'tuiles' });
    const tuiles = await b.evaluate(`[...document.querySelectorAll('.first-run__got > div')].map((x) => x.innerText.replace(/\\s+/g, ' ').trim()).join(' / ')`);
    cas.check('« Tout est prêt », trois étapes faites', cinq.titre === 'Tout est prêt' && cinq.etapes === 'Dossier ✓ / Téléphone ✓ / Synchronisation ✓', cinq.etapes);
    cas.check('les nombres sont ceux du disque', gpxDe(memoire).length === NB && fichiersDe(memoire, 'itineraires', '.json').length === 2 && tuiles.startsWith(`${NB} sorties / 2 itinéraires`), `${tuiles} ; ${gpxDe(memoire).length} GPX`);
    cas.check('chaque sortie a sa fiche', fichesDe(memoire).length === NB, fichesDe(memoire).join(','));
    await capture(b, '9-fini');
    await cliquer(cas, b, 'Voir mes sorties');
    await b.waitFor(`location.pathname === '/recentes'`, { timeout: 5000, label: 'activités récentes' });
    cas.check('« Voir mes sorties » mène aux activités récentes, fenêtre fermée', (await b.evaluate('location.pathname')) === '/recentes' && !(await ouverte(b)));
  });
  liaison?.fermer();
  await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents }, async (b) => {
    await b.waitFor(`document.body.innerText.length > 50`, { timeout: 8000 });
    await b.wait(1500); // attente fixe voulue : prouve une absence
    cas.check('relancé : la fenêtre ne s\'ouvre pas', !(await ouverte(b)));
    await ouvrirReglages(b);
    await b.wait(1000); // attente fixe voulue : prouve une absence
    cas.check(`relancé : pas de « ${REPRENDRE} »`, !(await b.evaluate(boutonReprendre)));
  });
}

async function casB(cas) {
  const profil = dossier('b', 'profil');
  const documents = dossier('b', 'documents');
  const programmes = dossier('b', 'Program Files');
  const memoire = join(documents, 'Tracker');
  const apk = join(dossier('b', 'apk'), `Tracker-${lireJson(fileURLToPath(new URL('../../package.json', import.meta.url))).version}.apk`);
  writeFileSync(apk, Buffer.alloc(200 * 1024, 7));
  const copie = join(dossier('b', 'copie'), 'Tracker.apk');
  // `ProgramW6432` : au lancement d'un programme 64 bits, Windows refait `ProgramFiles` d'après elle.
  const env = { TRACKER_DOCUMENTS: documents, TRACKER_BANC_DOSSIER: programmes, ProgramW6432: programmes, TRACKER_APK: apk, TRACKER_BANC_APK_DESTINATION: copie };
  await avecProgramme(cas, profil, env, async (b) => {
    await ecran(cas, b, 'proposed');
    await cliquer(cas, b, 'Choisir un autre endroit');
    const refus = await ecran(cas, b, 'refused');
    cas.check('refus en mots simples, le dossier choisi nommé', refus.titre === 'Ce dossier ne convient pas' && refus.texte.includes(`Windows ne laisse pas Tracker écrire dans « ${programmes} ». Rien n'y a été créé.`), refus.texte);
    cas.check('un dossier qui marche est proposé', refus.texte.includes(`Celui-ci marche, Tracker vient de l'essayer : ${memoire}`), refus.texte);
    cas.check('rien de créé ni de retenu', arbre(programmes).length === 0 && arbre(documents).length === 0 && !existsSync(join(profil, 'coquille.json')));
    await capture(b, '2-refus');
    await cliquer(cas, b, 'Utiliser ce dossier');
    await ecran(cas, b, 'telephone');
    cas.check('le dossier conseillé est adopté', lireJson(join(profil, 'coquille.json'))?.dossier === memoire, JSON.stringify(lireJson(join(profil, 'coquille.json'))));
    await b.waitFor(`Boolean(document.querySelector('.first-run__app'))`, { timeout: 5000, label: 'application du téléphone' });
    await b.evaluate(`(() => { document.querySelector('.first-run__app').open = true; return true; })()`);
    await cliquer(cas, b, "Enregistrer l'application…");
    const enregistre = await b.waitFor(`document.querySelector('.first-run__app [role=status]')?.textContent ?? null`, { timeout: 5000, label: 'enregistrée' });
    cas.check('l\'application du téléphone s\'enregistre dans un fichier', enregistre === `Fichier enregistré : ${copie}` && existsSync(copie), String(enregistre));
    await capture(b, '4-telephone-application');
    await cliquer(cas, b, 'Plus tard');
    cas.check('« Plus tard » ferme la fenêtre', !(await ouverte(b)));
    await reprendre(cas, b);
    const repris = await ecran(cas, b, 'telephone');
    cas.check('l\'installation reprend au téléphone', repris.titre === 'Reliez votre téléphone', repris.titre);
  });
}

async function casC(cas) {
  const profil = dossier('c', 'profil');
  const documents = dossier('c', 'documents');
  const rempli = join(dossier('c', 'cle'), 'Tracker');
  cpSync(join(SOURCE, 'sessions'), join(rempli, 'sessions'), { recursive: true });
  writeFileSync(join(rempli, 'sessions', 'vide.gpx'), '');
  writeFileSync(join(rempli, 'tracker.json'), MARQUEUR);
  mkdirSync(join(rempli, 'reglages'));
  writeFileSync(join(rempli, 'reglages', 'lea.json'), JSON.stringify({
    format: 'tracker-reglages', version: 2, savedAt: Date.UTC(2026, 10, 1), device: { id: 'appareil-de-lea', name: 'Léa' },
    values: { 'tracker.runnerProfile': { name: 'Léa', weightKg: 60 } },
  }));
  const avant = empreinte(rempli);
  await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents, TRACKER_BANC_DOSSIER: join(rempli, '..') }, async (b) => {
    await ecran(cas, b, 'proposed');
    await cliquer(cas, b, 'Choisir un autre endroit');
    const plein = await ecran(cas, b, 'filled');
    cas.check('dossier rempli : son chemin et le bon compte (GPX vide écarté)', plein.titre === 'Ce dossier contient déjà vos sorties' && plein.texte.includes(rempli) && plein.texte.includes(`Tracker y a trouvé ${NB} sorties.`), plein.texte);
    cas.check('rien d\'écrit avant le clic', empreinte(rempli) === avant && !existsSync(join(profil, 'coquille.json')));
    await capture(b, '3-deja-rempli');
    await b.evaluate('(() => { window.__avant = 1; return true; })()');
    await cliquer(cas, b, 'Utiliser ce dossier');
    await b.waitFor(`window.__avant === undefined && document.readyState === 'complete'`, { timeout: 15000, label: 'page rechargée' });
    cas.check('les réglages du dossier rechargent la page', (await b.evaluate('window.__avant')) === undefined);
    const apres = await ecran(cas, b, 'telephone');
    cas.check('la fenêtre reprend à l\'étape du téléphone', apres.titre === 'Reliez votre téléphone', apres.titre);
    cas.check('les sorties du dossier sont intactes', gpxDe(rempli).length === NB + 1, gpxDe(rempli).join(','));
    await cliquer(cas, b, 'Plus tard');
    await b.go('/', 5000);
    await b.wait(1000); // attente fixe voulue : prouve une absence
    cas.check('page rechargée de nouveau : elle ne revient pas seule', !(await ouverte(b)));
  });
}

async function casD(cas) {
  const profil = dossier('d', 'profil');
  const documents = dossier('d', 'documents');
  const env = { TRACKER_DOCUMENTS: documents };
  const echap = async (b) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); };
  await avecProgramme(cas, profil, env, async (b) => {
    await ecran(cas, b, 'proposed');
    await b.click('.ui-dialog__backdrop');
    await b.wait(500); // attente fixe voulue : prouve une absence
    cas.check('un clic à côté ne la ferme pas', await ouverte(b));
    await cliquer(cas, b, 'Plus tard');
    await b.waitFor(`/Dossier proposé/.test(document.body.innerText)`, { timeout: 5000, label: 'carte Mémoire' });
    cas.check('« Plus tard » : la carte Mémoire est dessous, avec le dossier proposé', !(await ouverte(b)) && (await b.evaluate(`document.body.innerText.includes('Dossier proposé')`)));
    await ouvrirReglages(b);
    await b.waitFor(boutonReprendre, { timeout: 5000 });
    cas.check(`« ${REPRENDRE} » est dans Réglages, sans dossier aussi`, await b.evaluate(boutonReprendre));
    cas.check('rien sur le disque', arbre(documents).length === 0);
  });
  await avecProgramme(cas, profil, env, async (b) => {
    await ecran(cas, b, 'proposed');
    cas.check('relancé, toujours sans dossier : elle revient', await ouverte(b));
    await echap(b);
    await b.waitFor(`!document.querySelector('${F}')`, { timeout: 3000 });
    cas.check('Échap la ferme', !(await ouverte(b)));
    cas.check('le dossier choisi par la carte', (await b.clickText('Utiliser ce dossier')) === 'ok');
    await b.waitFor(() => existsSync(join(documents, 'Tracker', 'tracker.json')), { timeout: 8000, label: 'dossier adopté' });
    await b.wait(1000); // attente fixe voulue : prouve une absence
    cas.check('elle ne revient pas d\'elle-même', !(await ouverte(b)));
  });
}

async function casE(cas) {
  const profil = dossier('e', 'profil');
  const documents = dossier('e', 'documents');
  const { faux } = nouveauTelephone(cas);
  let liaison = null;
  await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents, TRACKER_BANC_SANSFIL_PAREFEU: 'bloque', TRACKER_BANC_SANSFIL_AUTORISATION: 'refusee', TRACKER_BANC_SANSFIL_FENETRE_MS: '6000' }, async (b) => {
    await ecran(cas, b, 'proposed');
    await cliquer(cas, b, 'Utiliser ce dossier');
    await ecran(cas, b, 'telephone');
    await cliquer(cas, b, 'Relier mon téléphone');
    await ecran(cas, b, 'code');
    const code = await lireCode(b);
    const bloque = await b.waitFor(`/Windows ne laisse pas passer votre téléphone sur ce réseau/.test(document.querySelector('${F}').innerText)`, { timeout: 4000 });
    cas.check('pare-feu qui bloque : dit, avec « Autoriser Tracker »', Boolean(bloque));
    await capture(b, '5-code-pare-feu');
    await cliquer(cas, b, 'Autoriser Tracker');
    const refuse = await b.waitFor(`/Windows n'a pas donné l'autorisation/.test(document.querySelector('${F} .first-run__alert')?.innerText ?? '')`, { timeout: 4000, label: 'autorisation refusée' });
    cas.check('autorisation refusée : dit, le code reste à l\'écran', Boolean(refuse) && (await b.evaluate(`Boolean(document.querySelector('.first-run__code'))`)));
    const faussaire = new FauxTelephone({ dossier: dossier('e', 'autre'), nom: 'Autre', delaiMs: 5000 });
    await faussaire.appairer('127.0.0.1', cas.sansFil, code === '111111' ? '222222' : '111111').then((l) => l.fermer(), () => undefined);
    const faute = await b.waitFor(`/Code faux reçu/.test(document.querySelector('${F}').innerText)`, { timeout: 4000 });
    cas.check('code faux : dit', Boolean(faute));
    const expire = await ecran(cas, b, 'code-expire', 12000);
    cas.check('code expiré : « Nouveau code »', expire.titre === "Ce code n'est plus valable" && expire.boutons.join('/') === 'Autoriser Tracker/Plus tard/Nouveau code', `${expire.titre} ${expire.boutons.join('/')}`);
    await capture(b, '5-code-expire');
    await cliquer(cas, b, 'Nouveau code');
    await ecran(cas, b, 'code');
    liaison = await faux.appairer('127.0.0.1', cas.sansFil, await lireCode(b));
    await ecran(cas, b, 'pret');
    await cliquer(cas, b, 'Plus tard');
    await reprendre(cas, b);
    const repris = await ecran(cas, b, 'pret');
    await b.waitFor(`document.querySelector('${F} .ui-dialog__head strong')?.textContent === 'Redmi est relié'`, { timeout: 3000 });
    cas.check('téléphone relié : l\'installation reprend à la synchronisation, sans rien lancer', (await b.evaluate(`document.querySelector('${F} .ui-dialog__head strong').textContent`)) === 'Redmi est relié' && gpxDe(join(documents, 'Tracker')).length === 0, repris.titre);
  });
  liaison?.fermer();
}

async function casF(cas) {
  const profil = dossier('f', 'profil');
  const documents = dossier('f', 'documents');
  const memoire = join(documents, 'Tracker');
  const { faux } = nouveauTelephone(cas, { retarder: (c) => (c.type === 'lire' ? 150 : 0) });
  let liaison = null;
  await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents }, async (b) => {
    await ecran(cas, b, 'proposed');
    await cliquer(cas, b, 'Utiliser ce dossier');
    await ecran(cas, b, 'telephone');
    await cliquer(cas, b, 'Relier mon téléphone');
    await ecran(cas, b, 'code');
    liaison = await faux.appairer('127.0.0.1', cas.sansFil, await lireCode(b));
    await ecran(cas, b, 'pret');
    await cliquer(cas, b, 'Synchroniser');
    await b.waitFor(`/Sortie [4-9] sur ${NB}/.test(document.querySelector('${F}')?.innerText ?? '')`, { timeout: 20000, every: 30, label: 'en route' });
    // Comme le téléphone qu'on verrouille : il ferme la liaison lui-même.
    liaison.fermer();
    const coupe = await ecran(cas, b, 'coupe', 15000);
    await b.waitFor(`/\\d sorties? sur ${NB}/.test(document.querySelector('${F}')?.innerText ?? '')`, { timeout: 4000 });
    const texte = await b.evaluate(`document.querySelector('${F}').innerText.replace(/\\s+/g, ' ')`);
    const arrivees = Number(/(\d+) sorties? sur \d+/.exec(texte)?.[1]);
    cas.check('téléphone parti : quoi faire, et ce qui est gardé', coupe.titre === 'Le téléphone ne répond plus' && texte.includes("Rallumez l'écran du téléphone sur Tracker.") && texte.includes('La suite repart toute seule.'), texte);
    cas.check('les sorties comptées sont celles arrivées sur le disque', arrivees >= 3 && arrivees === gpxDe(memoire).length, `${arrivees} ; ${gpxDe(memoire).length} GPX`);
    cas.check('seul bouton : « Annuler »', coupe.boutons.join('/') === 'Annuler', coupe.boutons.join('/'));
    await capture(b, '8-coupe');
    liaison = await faux.connecter('127.0.0.1', cas.sansFil);
    const suite = await b.waitFor(`(/Sortie (\\d+) sur ${NB}/.exec(document.querySelector('${F}')?.innerText ?? '') ?? [null, null])[1]`, { timeout: 15000, every: 30, label: 'reprise' });
    cas.check('la reprise part seule, et compte à la suite', Number(suite) > arrivees, `${suite} après ${arrivees}`);
    await ecran(cas, b, 'fini', 60000);
    cas.check('tout est arrivé', gpxDe(memoire).length === NB && fichesDe(memoire).length === NB, `${gpxDe(memoire).length} GPX, ${fichesDe(memoire).length} fiches`);
  });
  liaison?.fermer();
}

async function casG(cas) {
  const servi = dossier('g', 'memoire');
  cpSync(join(SOURCE, 'sessions'), join(servi, 'sessions'), { recursive: true });
  writeFileSync(join(servi, 'tracker.json'), MARQUEUR);
  const absent = async (quoi, coquille, motif) => {
    const profil = dossier('g', `profil-${quoi}`);
    if (coquille === null) mkdirSync(join(profil, 'coquille.json')); // un dossier à sa place : la lecture échoue
    else writeFileSync(join(profil, 'coquille.json'), JSON.stringify({ dossier: coquille }));
    const documents = dossier('g', `documents-${quoi}`);
    await avecProgramme(cas, profil, { TRACKER_DOCUMENTS: documents }, async (b) => {
      const vu = await b.waitFor(`${motif}.test(document.body.innerText)`, { timeout: 10000, label: quoi });
      cas.check(`${quoi} : l'état de la mémoire est dit`, Boolean(vu), await b.evaluate('document.body.innerText.slice(0, 300)'));
      await b.wait(1500); // attente fixe voulue : prouve une absence
      cas.check(`${quoi} : la fenêtre ne s'ouvre pas`, !(await ouverte(b)));
      await ouvrirReglages(b);
      await b.wait(800); // attente fixe voulue : prouve une absence
      cas.check(`${quoi} : pas de « ${REPRENDRE} », rien de rangé pour elle`, !(await b.evaluate(boutonReprendre)) && (await b.evaluate(`localStorage.getItem('tracker.premierLancement')`)) === null);
      cas.check(`${quoi} : rien de créé dans Documents`, arbre(documents).length === 0, arbre(documents).join(','));
    });
  };
  await absent('servi', servi, '/activités?|sorties?|sessions?/i');
  await absent('introuvable', join(RACINE, 'g', 'parti', 'Tracker'), '/est introuvable/');
  await absent('illisible', null, '/ne se lit pas/');
}

try {
  // Une mémoire de téléphone, fiches écrites par le programme lui-même à l'ouverture.
  const prep = nouveauCas('préparation', 0);
  poserSessions(SOURCE, NB);
  await avecProgramme(prep, dossier('prep-profil'), { TRACKER_MEMOIRE: SOURCE, TRACKER_DOCUMENTS: dossier('prep-documents') }, async (b) => {
    await b.waitFor(() => fichesDe(SOURCE).length >= NB, { timeout: 20000, label: 'fiches' });
    await b.settle({ max: 2000 });
    prep.check('un PC dont la mémoire est donnée n\'ouvre pas la fenêtre', !(await ouverte(b)));
  });
  prep.check(`${NB} sorties avec leur fiche`, gpxDe(SOURCE).length === NB && fichesDe(SOURCE).length === NB, arbre(SOURCE).join(' | '));
  console.log(prep.lignes.join('\n'));

  const joues = Object.entries({ a: casA, b: casB, c: casC, d: casD, e: casE, f: casF, g: casG });
  await Promise.all(joues.filter(([nom]) => CAS === null || CAS.includes(nom)).map(async ([nom, jouer]) => {
    const cas = nouveauCas(nom, joues.findIndex(([n]) => n === nom) + 1);
    const t0 = Date.now();
    await jouer(cas).catch((e) => cas.check(`cas interrompu : ${e.stack ?? e.message}`, false));
    console.log(`\n${cas.lignes.join('\n')}`);
    process.stderr.write(`[banc] cas ${nom} : ${Math.round((Date.now() - t0) / 1000)} s\n`);
  }));
} catch (e) {
  echecs++;
  console.log(`ÉCHEC script interrompu : ${e.stack ?? e.message}`);
} finally {
  for (const pid of lances) if (vivant(pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  await pause(800); // attente fixe voulue : les programmes tués relâchent leurs fichiers avant l'effacement
  rmSync(RACINE, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
}

console.log(echecs === 0 ? '\nTout passe.' : `\n${echecs} échec(s).`);
process.exit(echecs === 0 ? 0 : 1);
