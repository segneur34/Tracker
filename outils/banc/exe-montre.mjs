// Banc de test : la montre Garmin branchée au programme Windows (lot 295), sur une FAUSSE montre.
// Usage : node exe-montre.mjs <Tracker.exe> [<port de débogage>]
// Hors registre (`scripts.mjs`) : le script lance lui-même le programme, en mode d'essai de la coquille (`TRACKER_BANC=1`,
// profil et mémoire en dossier temporaire, jamais ceux du vrai programme), et ne passe pas par `passe.mjs`. La montre est
// un dossier (`TRACKER_BANC_MONTRE=<dossier>`) qui imite `GARMIN\APPS` et `GARMIN\Activity`, garni de FIT fabriqués
// (`src/test/fit.fixture.ts`) ; le branchement se joue en créant `APPS`, le débranchement en le retirant (un dossier
// `GARMIN` sans `APPS` n'est pas une montre). Windows PowerShell n'est jamais lancé, la vraie montre jamais touchée.
// Guet de la coquille à 300 ms (`TRACKER_BANC_MONTRE_RYTHME_MS`). Cinq lancements :
//  A à E, un profil :
//   A. une course native seule : importée sans question, bandeau « 1 session de la montre importée. » et son lien
//      « Voir la bibliothèque », qui mène à la bibliothèque À pied ; registre `montre/vus.json` du profil ;
//   B. trois sessions (marche, randonnée, paddle natifs) : la question « Sessions de la montre » ; « Pas maintenant »
//      n'importe rien et ne marque rien ; rebranchée, la question revient ; « Tout importer » : rangées sous « Marche »
//      (à pied) et en surf, un lien par bibliothèque ;
//   C. deux de plus : « Ignorer celles-ci » n'importe rien, marquées vues, dit ;
//   D. une sortie qu'une session importée couvre à 60 % : pas importée, gardée en attente dans le profil, dit, et aucune
//      trace rangée, vu en E (seul un enregistrement du téléphone la fait ranger, cas J) ; un
//      doublon (même départ qu'une session rangée) : vu sans bruit ;
//   E. la montre n'a jamais été écrite (fichiers, tailles et heures inchangés).
//  F et G, un autre profil, `TRACKER_BANC_MONTRE_PANNE=copie` :
//   F. un dossier `GARMIN` sans `APPS` : rien ; puis branchée, la première copie échoue : « La montre n'a pas pu être
//      lue (montre débranchée pendant la copie). » ; rebranchée : importée ;
//   G. journal de la coquille sans nom de montre ni chemin.
//  H, un troisième profil, sans téléphone : « Synchroniser » à flèche (lot 304) : le bouton et sa flèche, le menu
//   « Téléphone seulement » / « Montre seulement » ; sans montre, « Montre seulement » dit « Aucune montre branchée » (mode
//   USB « MTP ») sans fenêtre du téléphone, et le bouton ouvre la fenêtre du téléphone comme avant ; « Pas maintenant »
//   puis « Montre seulement » : la question revient, « Tout importer » ; le bouton, montre branchée sans téléphone : la
//   montre seule, « Rien de nouveau sur la montre. » ; « Téléphone seulement » : la fenêtre, la montre pas relue.
//  I, un quatrième profil, avec un faux téléphone par le câble (`TRACKER_BANC_TELEPHONE`, comme `exe-synchroniser.mjs`) :
//   la synchronisation lancée seule après l'import (lot 297). I1. montre branchée au lancement, une session : la fenêtre
//   du téléphone s'ouvre seule sur l'écran de départ, rien d'écrit avant « Commencer », puis la session est sur le
//   téléphone ; I2. rebranchée avec une session de plus : « Synchronisation terminée » sans clic ; I3. « Pas
//   maintenant » : aucune fenêtre ; I4. « Synchroniser » cliqué pendant la question, puis « Tout importer » : une seule
//   synchronisation (journal : trois recherches du téléphone, dont deux lancées seules).
//  J, un autre profil, faux téléphone par le câble (lot 296, sorties enregistrées par les deux) : J1. un FIT en attente
//   d'une version d'avant : au lancement, sa trace est rangée dans `montre/` de la mémoire et le FIT passe dans
//   `rangees/` du profil, sans rien dire ; J2. une sortie déjà couverte : même bandeau, trace rangée aussitôt ;
//   rebranchée, rien ne revient ; J3. la montre d'abord : importée, puis retirée quand la synchronisation apporte celle
//   du téléphone, sa trace rangée ; `montre/` n'est jamais envoyé au téléphone ; J4. une sortie dont le téléphone n'a
//   pris qu'un bout (20 %) : importée, et la synchronisation qui suit la garde des deux côtés, sans trace rangée ; J5
//   (lot 341). une session de la montre en voile, son vent saisi au poignet, nommée dans Tracker, puis celle du
//   téléphone arrive : nom et vent (« vent saisi montre ») sur celle du téléphone, des deux côtés, l'autre à la corbeille ;
//   J6 (lot 341). téléphone éteint en route : le bandeau dit les 14 min de plus et propose « Prendre celle de la montre » ;
//   confirmé, celle de la montre reçoit le nom, celle du téléphone part à la corbeille, l'analyse s'ouvre ; synchronisée deux
//   fois, elle reste des deux côtés.
// Non joué ici (tests de `watchPlug.test.ts`) : l'import qui attend la fin d'une synchronisation en cours.
import './charge-ts.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from './lib/cdp.mjs';
import { traceDroite } from './lib/traces.mjs';

const { buildFitActivity } = await import('../../src/test/fit.fixture.ts');
const { sessionRecord } = await import('../../src/test/record.fixture.ts');
const { serializeRecord } = await import('../../src/library/record.ts');

const [exe, portArg] = process.argv.slice(2);
if (!exe) {
  console.error('Usage : node exe-montre.mjs <Tracker.exe> [<port>]');
  process.exit(1);
}
const PORT = Number(portArg ?? 9710); // port propre (exe-tous.mjs, SCRIPTS_EXE) : jamais celui d'un autre script ni de Gtracker
const ORIGINE = 'https://tracker.localhost'; // `bureau/origine.ts`
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `);
const disparu = async (pid, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!vivant(pid)) return true; await pause(200); } return !vivant(pid); };

let echecs = 0;
const check = (quoi, ok, detail) => { console.log(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`); if (!ok) echecs++; };

const RACINE = mkdtempSync(join(tmpdir(), 'trk-mo-'));
const dossier = (nom) => { const d = join(RACINE, nom); mkdirSync(d, { recursive: true }); return d; };

// ---------- la fausse montre ----------
const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const JOUR = 86_400_000;
const LAT_PAR_M = 1 / 111_195;
/**
 * Une sortie de `secondes` s à 3 m/s, à 1 Hz, partie à `debutMs`, du sport FIT `sport` (1 course, 11 marche, 17 randonnée,
 * 37 paddle) ; `saisie` : les champs de notre application de montre (`activite`, `vent`, `vagues`).
 */
const fit = (debutMs, sport, secondes = 300, saisie = null) => buildFitActivity({
  points: Array.from({ length: secondes }, (_, s) => ({ timeMs: debutMs + s * 1000, lat: 43.7 + s * 3 * LAT_PAR_M, lon: 3.8, speedMs: 3, hr: 140 })),
  sessionSports: [sport],
  ...(saisie ? { sessionDeveloper: saisie } : {}),
});

function fausseMontre(nom) {
  const racine = dossier(nom);
  const activity = join(racine, 'GARMIN', 'Activity');
  const apps = join(racine, 'GARMIN', 'APPS');
  mkdirSync(activity, { recursive: true });
  return {
    racine,
    poser: (fichier, octets) => writeFileSync(join(activity, fichier), octets),
    brancher: () => mkdirSync(apps, { recursive: true }),
    debrancher: () => rmSync(apps, { recursive: true, force: true }),
    /** Noms, tailles et heures des fichiers de la montre : change si quoi que ce soit y est écrit. */
    empreinte: () => [
      readdirSync(join(racine, 'GARMIN')).sort().join(','),
      ...readdirSync(activity).sort().map((n) => { const s = statSync(join(activity, n)); return `${n}:${s.size}:${s.mtimeMs}`; }),
    ].join('|'),
  };
}

/** Le faux téléphone du câble : un dossier qui joue son `/sdcard`, mémoire vide (comme `exe-synchroniser.mjs`). */
function fauxTelephone(nom) {
  const tel = dossier(nom);
  const racineTel = join(tel, 'Documents', 'Tracker');
  mkdirSync(join(racineTel, 'sessions'), { recursive: true });
  writeFileSync(join(racineTel, 'tracker.json'), `${JSON.stringify({ format: 'tracker-memoire', version: 1 })}\n`);
  return { tel, racineTel };
}

// ---------- le programme ----------
const lances = new Set();
async function lancer(profil, memoire, montre, env = {}) {
  const temp = dossier(`${profil.split(/[\\/]/).pop()}-temp`);
  const complet = {
    ...process.env, TRACKER_BANC: '1', TRACKER_PROFIL: profil, TRACKER_MEMOIRE: memoire, TRACKER_DOCUMENTS: join(profil, 'Documents-essai'),
    TRACKER_BANC_MONTRER: 'transparente', TEMP: temp, TMP: temp, TRACKER_BANC_MONTRE: montre, TRACKER_BANC_MONTRE_RYTHME_MS: '300', ...env,
  };
  for (const cle of Object.keys(complet)) if (cle.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete complet[cle];
  // Les variables de la montre et des téléphones d'essai ne viennent jamais de l'environnement du poste.
  for (const cle of Object.keys(complet)) if (/^TRACKER_BANC_(SANSFIL|TELEPHONE|RACINE_TELEPHONE|MONTRE_PANNE)/.test(cle) && !(cle in env)) delete complet[cle];
  process.env.TRACKER_MEMOIRE = memoire;
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, '--lang=fr-FR', '--force-device-scale-factor=1', '--hide-scrollbars'], { env: complet, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  lances.add(child.pid);
  const journal = [];
  const lire = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) journal.push(l.trim()); };
  child.stdout.on('data', lire);
  child.stderr.on('data', lire);
  let ws = null;
  for (let k = 0; k < 300 && !ws; k++) {
    await pause(100);
    try { ws = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => p.type === 'page')?.webSocketDebuggerUrl ?? null; } catch { /* pas prêt */ }
  }
  if (!ws) { spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true }); throw new Error(`le programme ne répond pas : ${journal.slice(-5).join(' | ')}`); }
  process.env.BANC_WS = ws;
  const b = await connect({ port: PORT, base: ORIGINE, width: 1400, height: 1000 });
  await b.blockNetwork();
  return { child, journal, b };
}
async function fermer(p) {
  try { await p.b.close(); } catch { /* page déjà fermée */ }
  spawnSync('taskkill', ['/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
  if (!(await disparu(p.child.pid, 6000))) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
    await disparu(p.child.pid, 5000);
  }
  await pause(500); // attente fixe voulue : les fichiers du profil à peine relâchés
}

// ---------- lectures ----------
const lireJson = (chemin) => { try { return JSON.parse(readFileSync(chemin, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const fiches = (memoire) => {
  const d = join(memoire, 'sessions');
  return existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.json')).map((n) => lireJson(join(d, n))).filter(Boolean) : [];
};
const vus = (profil) => lireJson(join(profil, 'montre', 'vus.json'))?.montres?.["Montre d'essai"] ?? {};

/** Les phrases des bandeaux de la page. */
const bandeaux = (b) => b.evaluate(`[...document.querySelectorAll('.shell-notice__text')].map((e) => e.textContent)`);
const attendreBandeau = (b, texte, label) => b.waitFor(`[...document.querySelectorAll('.shell-notice__text')].some((e) => e.textContent === ${JSON.stringify(texte)})`, { timeout: 15000, label });
const fermerBandeaux = (b) => b.evaluate(`(() => { for (const x of document.querySelectorAll('.shell-notice button[aria-label="Fermer"]')) x.click(); return 'ok'; })()`);
const boutonsDuBandeau = (b) => b.evaluate(`[...document.querySelectorAll('.shell-notice__actions button')].map((x) => x.textContent.trim()).filter((t) => t !== '')`);
const question = (b) => b.evaluate(`(() => { const d = document.querySelector('[role=dialog][aria-label="Sessions de la montre"]'); return d ? d.textContent : null; })()`);
/** Attend que le guet ait vu la montre partir (ligne de journal de plus), avant de la rebrancher. */
async function debrancher(p, montre) {
  const avant = p.journal.filter((l) => /montre débranchée/.test(l)).length;
  montre.debrancher();
  await p.b.waitFor(() => p.journal.filter((l) => /montre débranchée/.test(l)).length > avant, { timeout: 10000, label: 'débranchée' });
}

try {
  // ================= A à E =================
  {
    const profil = dossier('profil-a');
    const memoire = dossier('profil-a-memoire');
    const montre = fausseMontre('montre-a');
    montre.poser('COURSE.FIT', fit(T0, 1));
    montre.brancher();
    const p = await lancer(profil, memoire, montre.racine);
    const { b } = p;
    try {
      console.log('\n== A. Une course native seule');
      check('A. bandeau « 1 session de la montre importée. »', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau A')), JSON.stringify(await bandeaux(b)));
      check('A. aucune question', (await question(b)) === null);
      const lesFiches = fiches(memoire);
      check('A. une session rangée, en course', lesFiches.length === 1 && lesFiches[0].sport === 'running', JSON.stringify(lesFiches.map((f) => f.sport)));
      check('A. le registre du profil la retient vue', vus(profil)['course.fit|' + statSync(join(montre.racine, 'GARMIN', 'Activity', 'COURSE.FIT')).size] === 'vu', JSON.stringify(vus(profil)));
      check('A. un lien « Voir la bibliothèque »', JSON.stringify(await boutonsDuBandeau(b)) === JSON.stringify(['Voir la bibliothèque']), JSON.stringify(await boutonsDuBandeau(b)));
      await b.clickText('Voir la bibliothèque', '.shell-notice__actions button');
      check('A. le lien mène à la bibliothèque À pied', Boolean(await b.waitFor(`location.pathname === '/course'`, { timeout: 5000, label: '/course' })), await b.evaluate('location.pathname'));
      check('A. le bandeau se ferme', (await bandeaux(b)).length === 0);
      let empreinte = montre.empreinte();

      console.log('\n== B. Trois sessions : la question, « Pas maintenant », puis « Tout importer »');
      await debrancher(p, montre);
      check('B. la montre n\'a pas été écrite', montre.empreinte() === empreinte.replace('APPS,', ''));
      montre.poser('MARCHE.FIT', fit(T0 + JOUR, 11));
      montre.poser('RANDO.FIT', fit(T0 + 2 * JOUR, 17));
      montre.poser('PADDLE.FIT', fit(T0 + 3 * JOUR, 37));
      montre.brancher();
      const texteQuestion = await b.waitFor(() => question(b), { timeout: 15000, label: 'question B' });
      check('B. la question dit 3 sessions et ses trois choix', /^Sessions de la montre.*3 sessions de la montre ne sont pas encore dans Tracker.*Tout importer.*Pas maintenant.*Ignorer celles-ci/.test(texteQuestion ?? ''), texteQuestion);
      check('B. « Pas maintenant »', (await b.clickText('Pas maintenant', '[role=dialog] button')) === 'ok');
      await b.waitFor(async () => (await question(b)) === null, { timeout: 5000, label: 'question fermée' });
      await b.settle({ max: 1500, label: 'après « Pas maintenant »' });
      check('B. rien d\'importé', fiches(memoire).length === 1, String(fiches(memoire).length));
      check('B. rien de marqué', Object.keys(vus(profil)).length === 1, JSON.stringify(vus(profil)));
      check('B. aucun bandeau', (await bandeaux(b)).length === 0, JSON.stringify(await bandeaux(b)));
      await debrancher(p, montre);
      montre.brancher();
      check('B. rebranchée : la question revient', Boolean(await b.waitFor(() => question(b), { timeout: 15000, label: 'question B bis' })));
      check('B. « Tout importer »', (await b.clickText('Tout importer', '[role=dialog] button')) === 'ok');
      check('B. bandeau « 3 sessions de la montre importées. »', Boolean(await attendreBandeau(b, '3 sessions de la montre importées.', 'bandeau B')), JSON.stringify(await bandeaux(b)));
      const parDepart = Object.fromEntries(fiches(memoire).map((f) => [f.summary?.startMs, [f.sport, f.activityId ?? null]]));
      check('B. marche et randonnée à pied sous « Marche », paddle en surf',
        JSON.stringify([parDepart[T0 + JOUR], parDepart[T0 + 2 * JOUR], parDepart[T0 + 3 * JOUR]?.[0]]) === JSON.stringify([['running', 'a-marche'], ['running', 'a-marche'], 'surf']),
        JSON.stringify(parDepart));
      check('B. un lien par bibliothèque', JSON.stringify(await boutonsDuBandeau(b)) === JSON.stringify(['Voir À pied', 'Voir Surf']), JSON.stringify(await boutonsDuBandeau(b)));
      check('B. registre : quatre vues', Object.values(vus(profil)).filter((v) => v === 'vu').length === 4, JSON.stringify(vus(profil)));
      await fermerBandeaux(b);
      empreinte = montre.empreinte();

      console.log('\n== C. « Ignorer celles-ci »');
      await debrancher(p, montre);
      check('C. la montre n\'a pas été écrite', montre.empreinte() === empreinte.replace('APPS,', ''));
      montre.poser('VIEILLE1.FIT', fit(T0 - 30 * JOUR, 1));
      montre.poser('VIEILLE2.FIT', fit(T0 - 31 * JOUR, 1));
      montre.brancher();
      check('C. la question, 2 sessions', /2 sessions de la montre/.test((await b.waitFor(() => question(b), { timeout: 15000, label: 'question C' })) ?? ''));
      check('C. « Ignorer celles-ci »', (await b.clickText('Ignorer celles-ci', '[role=dialog] button')) === 'ok');
      check('C. bandeau « 2 sessions de la montre ignorées. »', Boolean(await attendreBandeau(b, '2 sessions de la montre ignorées.', 'bandeau C')), JSON.stringify(await bandeaux(b)));
      check('C. rien d\'importé', fiches(memoire).length === 4, String(fiches(memoire).length));
      check('C. registre : six vues', Object.values(vus(profil)).filter((v) => v === 'vu').length === 6, JSON.stringify(vus(profil)));
      check('C. aucun lien de bibliothèque', (await boutonsDuBandeau(b)).length === 0, JSON.stringify(await boutonsDuBandeau(b)));
      await fermerBandeaux(b);
      empreinte = montre.empreinte();

      // La course de A est une session importée, pas un enregistrement du téléphone : le FIT attend (lot 296 ; rangé en J).
      console.log('\n== D. Chevauchement et doublon');
      await debrancher(p, montre);
      check('D. la montre n\'a pas été écrite', montre.empreinte() === empreinte.replace('APPS,', ''));
      // Une minute après le départ de la course rangée en A, et couverte par elle à 60 % : la même sortie, vue par un autre appareil.
      montre.poser('CHEVAUCHE.FIT', fit(T0 + 60_000, 1, 400));
      // Même départ que la course de A, autre fichier (plus court) : déjà dans la mémoire.
      montre.poser('DOUBLON.FIT', fit(T0, 1, 120));
      montre.brancher();
      check('D. bandeau « 1 sortie déjà importée dans Tracker, gardée pour plus tard. »',
        Boolean(await attendreBandeau(b, '1 sortie déjà importée dans Tracker, gardée pour plus tard.', 'bandeau D')), JSON.stringify(await bandeaux(b)));
      check('D. aucune question (aucune session nouvelle)', (await question(b)) === null);
      check('D. rien d\'importé', fiches(memoire).length === 4, String(fiches(memoire).length));
      const enAttente = join(profil, 'montre', 'en-attente', 'Montre d_essai');
      check('D. le FIT gardé en attente dans le profil, hors de la mémoire', existsSync(join(enAttente, 'CHEVAUCHE.FIT')), existsSync(enAttente) ? readdirSync(enAttente).join(',') : 'absent');
      const registre = vus(profil);
      check('D. registre : chevauche en attente, doublon vu', Object.entries(registre).some(([k, v]) => k.startsWith('chevauche.fit|') && v === 'attente') && Object.entries(registre).some(([k, v]) => k.startsWith('doublon.fit|') && v === 'vu'), JSON.stringify(registre));
      check('D. un seul bandeau (le doublon ne dit rien)', (await bandeaux(b)).length === 1, JSON.stringify(await bandeaux(b)));
      check('D. lectures vidées (copies traitées)', readdirSync(join(profil, 'montre', 'lectures')).length === 0, readdirSync(join(profil, 'montre', 'lectures')).join(','));
      empreinte = montre.empreinte();

      console.log('\n== E. La montre jamais écrite');
      await debrancher(p, montre);
      montre.brancher();
      // Attente fixe voulue : elle prouve que rien de neuf n'arrive (la montre relue, tout est déjà traité).
      await pause(1500);
      check('E. rebranchée sans rien de neuf : aucun bandeau de plus, aucune question', (await bandeaux(b)).length === 1 && (await question(b)) === null, JSON.stringify(await bandeaux(b)));
      // Après cette attente, le rangement des traces, que personne n'attend, a eu le temps de passer.
      const dansMontre = existsSync(join(memoire, 'montre')) ? readdirSync(join(memoire, 'montre')) : [];
      check('E. le FIT de D attend toujours : aucune trace dans la mémoire, seul le suivi, rien de soldé (lot 296)', JSON.stringify(dansMontre) === JSON.stringify(['suivi.json'])
        && existsSync(join(enAttente, 'CHEVAUCHE.FIT')) && !existsSync(join(profil, 'montre', 'rangees')), dansMontre.join(','));
      check('E. fichiers de la montre inchangés (noms, tailles, heures)', montre.empreinte() === empreinte, `${montre.empreinte()} ≠ ${empreinte}`);
      check('E. console de la page sans erreur', b.logs.length === 0, b.logs.join(' | '));
    } finally {
      await fermer(p);
    }
  }

  // ================= F et G =================
  {
    console.log('\n== F. Sans APPS, puis copie en panne, puis rebranchée');
    const profil = dossier('profil-f');
    const memoire = dossier('profil-f-memoire');
    const montre = fausseMontre('montre-f');
    montre.poser('COURSE.FIT', fit(T0 + 10 * JOUR, 1));
    const p = await lancer(profil, memoire, montre.racine, { TRACKER_BANC_MONTRE_PANNE: 'copie' });
    const { b } = p;
    try {
      await b.settle({ max: 2000, label: 'page ouverte' });
      // Attente fixe voulue : elle prouve qu'un GARMIN sans APPS n'est pas pris pour une montre (premier relevé à 2 s).
      await pause(2500);
      check('F. GARMIN sans APPS : aucun bandeau, aucune copie', (await bandeaux(b)).length === 0 && !existsSync(join(profil, 'montre', 'lectures', 'COURSE.FIT')), JSON.stringify(await bandeaux(b)));
      montre.brancher();
      const panne = 'La montre n\'a pas pu être lue (montre débranchée pendant la copie). Tracker réessaiera au prochain branchement.';
      check('F. la copie en panne est dite en clair', Boolean(await attendreBandeau(b, panne, 'bandeau F')), JSON.stringify(await bandeaux(b)));
      check('F. rien d\'importé, rien de marqué', fiches(memoire).length === 0 && Object.keys(vus(profil)).length === 0, JSON.stringify(vus(profil)));
      await fermerBandeaux(b);
      await debrancher(p, montre);
      montre.brancher();
      check('F. rebranchée : importée', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau F bis')), JSON.stringify(await bandeaux(b)));
      check('F. une session rangée', fiches(memoire).length === 1);
      check('F. console de la page sans erreur', b.logs.length === 0, b.logs.join(' | '));
    } finally {
      await fermer(p);
    }
    console.log('\n== G. Journal de la coquille');
    const chemin = join(profil, 'journal.txt');
    const lignes = existsSync(chemin) ? readFileSync(chemin, 'utf8').split(/\r?\n/).filter((l) => / montre/.test(l)) : [];
    console.log(`  lignes de la montre : ${lignes.map((l) => l.slice(24)).join(' | ')}`);
    check('G. le journal dit le branchement, la panne et la recopie', lignes.some((l) => /montre branchée$/.test(l)) && lignes.some((l) => /lecture en échec \(montre débranchée pendant la copie\)$/.test(l)) && lignes.some((l) => /1 fichier nouveau recopié$/.test(l)), lignes.join(' | '));
    // Le nom de la fausse montre est « Montre d'essai », avec sa capitale : « montre d'essai : un dossier » n'est pas lui.
    const perso = lignes.filter((l) => /[A-Za-z]:[\\/]|trk-mo-|COURSE\.FIT/i.test(l) || l.includes('Montre d\'essai'));
    check('G. ni nom de montre, ni nom de fichier, ni chemin', perso.length === 0, perso.join(' | '));
  }

  // ================= H =================
  {
    console.log('\n== H. « Synchroniser » à flèche (lot 304)');
    const profil = dossier('profil-h');
    const memoire = dossier('profil-h-memoire');
    const montre = fausseMontre('montre-h');
    const p = await lancer(profil, memoire, montre.racine);
    const { b } = p;
    const BOUTON = '.shell-topactions > .shell-topsync-group > button.shell-topsync';
    const FLECHE = '.shell-topsync-group > button.shell-topsync__more';
    const fenetreTel = () => b.evaluate(`document.querySelector('.phone-sync__dialog')?.getAttribute('aria-label') ?? null`);
    const menu = () => b.evaluate(`(() => { const m = document.querySelector('.shell-topsync__menu[role=menu]'); return m ? [...m.querySelectorAll('[role=menuitem]')].map((x) => x.textContent.trim()) : null; })()`);
    const choisir = async (texte) => {
      if ((await menu()) === null) await b.click(FLECHE);
      return b.clickText(texte, '.shell-topsync__menu [role=menuitem]');
    };
    // Sans téléphone, la fenêtre cherche, puis dit « Aucun téléphone relié » ou attend le téléphone, selon ce que le
    // sans-fil du mode d'essai répond : le parcours d'avant le lot, que ce banc ne fige pas.
    const SANS_TELEPHONE = ['Aucun téléphone relié', 'En attente de votre téléphone'];
    const fenetreSansTel = (label) => b.waitFor(async () => { const t = await fenetreTel(); return t !== null && SANS_TELEPHONE.includes(t) ? t : null; }, { timeout: 8000, label });
    const fermerFenetreTel = async () => {
      await b.click('.phone-sync__dialog .ui-dialog__close');
      await b.waitFor(async () => (await fenetreTel()) === null, { timeout: 5000, label: 'fenêtre du téléphone fermée' });
    };
    try {
      await b.waitFor(`Boolean(document.querySelector(${JSON.stringify(BOUTON)}))`, { timeout: 10000, label: 'bouton à flèche' });
      const libelles = await b.evaluate(`[document.querySelector(${JSON.stringify(BOUTON)})?.textContent.trim(), document.querySelector(${JSON.stringify(FLECHE)})?.getAttribute('aria-label')]`);
      check('H. « Synchroniser » et sa petite flèche, à droite', JSON.stringify(libelles) === JSON.stringify(['Synchroniser', 'Choisir quoi synchroniser']), JSON.stringify(libelles));
      check('H. menu fermé au départ', (await menu()) === null);
      await b.click(FLECHE);
      check('H. la flèche ouvre le menu : « Téléphone seulement », « Montre seulement »', JSON.stringify(await menu()) === JSON.stringify(['Téléphone seulement', 'Montre seulement']), JSON.stringify(await menu()));
      await b.click(FLECHE);
      check('H. la flèche le referme', (await menu()) === null);

      console.log('\n== H1. Sans montre');
      const aucune = 'Aucune montre branchée. Si elle est branchée, mettez-la en mode USB « MTP » : dans les réglages de la montre, souvent sous Système, puis Mode USB.';
      check('H1. « Montre seulement »', (await choisir('Montre seulement')) === 'ok');
      check('H1. « Aucune montre branchée » dit en clair, avec le mode USB', Boolean(await attendreBandeau(b, aucune, 'bandeau H1')), JSON.stringify(await bandeaux(b)));
      check('H1. le menu s\'est refermé, aucune fenêtre du téléphone', (await menu()) === null && (await fenetreTel()) === null, String(await fenetreTel()));
      await fermerBandeaux(b);
      check('H1. le bouton, rien de relié : la fenêtre du téléphone, comme avant', (await b.click(BOUTON)) === 'ok');
      const titreRien = await fenetreSansTel('fenêtre du téléphone');
      check('H1. … qui dit qu\'aucun téléphone n\'est là', titreRien !== null, String(await fenetreTel()));
      check('H1. aucun bandeau de la montre', (await bandeaux(b)).length === 0, JSON.stringify(await bandeaux(b)));
      await fermerFenetreTel();

      console.log('\n== H2. « Pas maintenant », puis « Montre seulement »');
      montre.poser('UN.FIT', fit(T0 + 20 * JOUR, 1));
      montre.poser('DEUX.FIT', fit(T0 + 21 * JOUR, 1));
      montre.brancher();
      check('H2. branchée : la question', Boolean(await b.waitFor(() => question(b), { timeout: 15000, label: 'question H2' })));
      check('H2. « Pas maintenant »', (await b.clickText('Pas maintenant', '[role=dialog] button')) === 'ok');
      await b.waitFor(async () => (await question(b)) === null, { timeout: 5000, label: 'question fermée' });
      const empreinte = montre.empreinte();
      check('H2. « Montre seulement »', (await choisir('Montre seulement')) === 'ok');
      const reposee = await b.waitFor(() => question(b), { timeout: 15000, label: 'question H2 bis' });
      check('H2. la question revient, 2 sessions', /2 sessions de la montre/.test(reposee ?? ''), reposee);
      check('H2. « Tout importer »', (await b.clickText('Tout importer', '[role=dialog] button')) === 'ok');
      check('H2. bandeau « 2 sessions de la montre importées. »', Boolean(await attendreBandeau(b, '2 sessions de la montre importées.', 'bandeau H2')), JSON.stringify(await bandeaux(b)));
      check('H2. deux sessions rangées', fiches(memoire).length === 2, String(fiches(memoire).length));
      check('H2. aucune fenêtre du téléphone', (await fenetreTel()) === null, String(await fenetreTel()));
      await fermerBandeaux(b);

      console.log('\n== H3. Le bouton, montre branchée, aucun téléphone relié');
      check('H3. clic sur « Synchroniser »', (await b.click(BOUTON)) === 'ok');
      check('H3. « Rien de nouveau sur la montre. »', Boolean(await attendreBandeau(b, 'Rien de nouveau sur la montre.', 'bandeau H3')), JSON.stringify(await bandeaux(b)));
      // Attente fixe voulue : elle prouve qu'aucune fenêtre du téléphone ne s'ouvre après la montre.
      await pause(1000);
      check('H3. la montre seule : aucune fenêtre « Aucun téléphone relié »', (await fenetreTel()) === null, String(await fenetreTel()));
      check('H3. aucune question, rien d\'importé de plus', (await question(b)) === null && fiches(memoire).length === 2);
      await fermerBandeaux(b);

      console.log('\n== H4. « Téléphone seulement »');
      check('H4. « Téléphone seulement »', (await choisir('Téléphone seulement')) === 'ok');
      const titreTel = await fenetreSansTel('fenêtre du téléphone H4');
      check('H4. la fenêtre du téléphone, la montre pas relue', titreTel !== null && (await bandeaux(b)).length === 0, `${await fenetreTel()} ; ${JSON.stringify(await bandeaux(b))}`);
      await fermerFenetreTel();
      check('H. la montre n\'a jamais été écrite', montre.empreinte() === empreinte, `${montre.empreinte()} ≠ ${empreinte}`);
      const relues = p.journal.filter((l) => /montre relue à la demande$/.test(l)).length;
      check('H. journal : deux relectures demandées (H2, H3), aucune pour « Téléphone seulement »', relues === 2, String(relues));
      check('H. console de la page sans erreur', b.logs.length === 0, b.logs.join(' | '));
    } finally {
      await fermer(p);
    }
  }

  // ================= I =================
  {
    console.log('\n== I. Synchronisation lancée seule après l\'import (lot 297), faux téléphone par le câble');
    const profil = dossier('profil-i');
    const memoire = dossier('profil-i-memoire');
    const montre = fausseMontre('montre-i');
    const { tel, racineTel } = fauxTelephone('telephone-i');
    const gpxTel = () => { const d = join(racineTel, 'sessions'); return existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.gpx')) : []; };
    const entiersTel = () => { const d = join(racineTel, 'sessions'); return gpxTel().every((g) => existsSync(join(d, g.replace(/\.gpx$/, '.json')))); };
    /** Noms, tailles et heures des fichiers du téléphone : change si quoi que ce soit y est écrit. */
    const empreinteTel = () => {
      const sortie = [];
      const voir = (d, prefixe) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          if (e.isDirectory()) voir(join(d, e.name), `${prefixe}${e.name}/`);
          else { const s = statSync(join(d, e.name)); sortie.push(`${prefixe}${e.name}:${s.size}:${s.mtimeMs}`); }
        }
      };
      voir(tel, '');
      return sortie.sort().join('|');
    };
    // Une session de la montre, branchée au lancement : l'import peut finir avant que la fenêtre du téléphone écoute.
    montre.poser('COURSE1.FIT', fit(T0 + 40 * JOUR, 1));
    montre.brancher();
    const telAvant = empreinteTel();
    const p = await lancer(profil, memoire, montre.racine, { TRACKER_BANC_TELEPHONE: tel });
    const { b } = p;
    const BOUTON = '.shell-topactions > .shell-topsync-group > button.shell-topsync';
    const fenetreTel = () => b.evaluate(`document.querySelector('.phone-sync__dialog')?.getAttribute('aria-label') ?? null`);
    const attendreFenetre = (titre, label) => b.waitFor(async () => (await fenetreTel()) === titre, { timeout: 30000, label });
    const fermerFenetreTel = async () => {
      await b.clickText('Fermer', '.phone-sync__dialog .phone-sync__actions button');
      await b.waitFor(async () => (await fenetreTel()) === null, { timeout: 5000, label: 'fenêtre du téléphone fermée' });
    };
    const telARecu = (n, label) => b.waitFor(() => gpxTel().length === n && entiersTel(), { timeout: 15000, label });
    const PREMIERE = "Première synchronisation avec « Téléphone d'essai »";
    const TERMINEE = 'Synchronisation terminée';
    const PLUS_TARD = 'Le téléphone sera mis à jour à la prochaine synchronisation.';
    try {
      console.log('\n== I1. Branchée au lancement : la fenêtre du téléphone s\'ouvre seule, sur l\'écran de départ');
      check('I1. bandeau « 1 session de la montre importée. »', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau I1')), JSON.stringify(await bandeaux(b)));
      check('I1. la fenêtre du téléphone s\'ouvre seule, sans clic, sur l\'écran de départ', Boolean(await attendreFenetre(PREMIERE, 'écran de départ I1')), String(await fenetreTel()));
      check('I1. rien n\'est écrit sur le téléphone avant « Commencer »', empreinteTel() === telAvant && !existsSync(join(memoire, 'synchro')));
      check('I1. « Commencer »', (await b.clickText('Commencer', '.phone-sync__dialog .phone-sync__actions button')) === 'ok');
      check('I1. « Synchronisation terminée »', Boolean(await attendreFenetre(TERMINEE, 'compte rendu I1')), String(await fenetreTel()));
      check('I1. la session de la montre est sur le téléphone', Boolean(await telARecu(1, 'téléphone I1')), gpxTel().join(','));
      check('I1. aucune phrase « mis à jour à la prochaine synchronisation »', !(await bandeaux(b)).includes(PLUS_TARD), JSON.stringify(await bandeaux(b)));
      await fermerFenetreTel();
      await fermerBandeaux(b);

      console.log('\n== I2. Rebranchée avec une session de plus : synchronisée sans clic');
      await debrancher(p, montre);
      montre.poser('COURSE2.FIT', fit(T0 + 41 * JOUR, 1));
      montre.brancher();
      check('I2. bandeau « 1 session de la montre importée. »', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau I2')), JSON.stringify(await bandeaux(b)));
      check('I2. « Synchronisation terminée », sans clic ni écran de départ', Boolean(await attendreFenetre(TERMINEE, 'compte rendu I2')), String(await fenetreTel()));
      check('I2. les deux sessions sont sur le téléphone', Boolean(await telARecu(2, 'téléphone I2')), gpxTel().join(','));
      await fermerFenetreTel();
      await fermerBandeaux(b);

      console.log('\n== I3. « Pas maintenant » : aucune fenêtre du téléphone');
      await debrancher(p, montre);
      montre.poser('COURSE3.FIT', fit(T0 + 42 * JOUR, 1));
      montre.poser('COURSE4.FIT', fit(T0 + 43 * JOUR, 1));
      montre.brancher();
      check('I3. la question, 2 sessions', /2 sessions de la montre/.test((await b.waitFor(() => question(b), { timeout: 15000, label: 'question I3' })) ?? ''));
      check('I3. « Pas maintenant »', (await b.clickText('Pas maintenant', '[role=dialog] button')) === 'ok');
      await b.waitFor(async () => (await question(b)) === null, { timeout: 5000, label: 'question fermée' });
      // Attente fixe voulue : elle prouve qu'aucune fenêtre du téléphone ne s'ouvre après « Pas maintenant ».
      await pause(1500);
      check('I3. aucune fenêtre du téléphone, rien d\'envoyé', (await fenetreTel()) === null && gpxTel().length === 2, `${await fenetreTel()} ; ${gpxTel().join(',')}`);
      check('I3. aucun bandeau', (await bandeaux(b)).length === 0, JSON.stringify(await bandeaux(b)));

      console.log('\n== I4. « Synchroniser » cliqué pendant la question : une seule synchronisation');
      await debrancher(p, montre);
      montre.brancher();
      check('I4. rebranchée : la question revient', Boolean(await b.waitFor(() => question(b), { timeout: 15000, label: 'question I4' })));
      check('I4. clic sur « Synchroniser » pendant la question', (await b.click(BOUTON)) === 'ok');
      check('I4. « Tout importer »', (await b.clickText('Tout importer', '[role=dialog] button')) === 'ok');
      check('I4. bandeau « 2 sessions de la montre importées. »', Boolean(await attendreBandeau(b, '2 sessions de la montre importées.', 'bandeau I4')), JSON.stringify(await bandeaux(b)));
      check('I4. « Synchronisation terminée »', Boolean(await attendreFenetre(TERMINEE, 'compte rendu I4')), String(await fenetreTel()));
      check('I4. les quatre sessions sont sur le téléphone', Boolean(await telARecu(4, 'téléphone I4')), gpxTel().join(','));
      await fermerFenetreTel();
      check('I. console de la page sans erreur', b.logs.length === 0, b.logs.join(' | '));
    } finally {
      await fermer(p);
    }
    const chemin = join(profil, 'journal.txt');
    const journal = existsSync(chemin) ? readFileSync(chemin, 'utf8').split(/\r?\n/) : [];
    const recherches = journal.filter((l) => /page : Synchroniser : recherche du téléphone$/.test(l)).length;
    const seules = journal.filter((l) => /page : Montre : synchronisation avec le téléphone lancée après son import$/.test(l)).length;
    check('I. journal : trois synchronisations (I1, I2, I4), dont deux lancées seules (I1, I2)', recherches === 3 && seules === 2, `${recherches} recherches, ${seules} seules`);
  }

  // ================= J =================
  {
    console.log('\n== J. Sorties enregistrées par les deux : la trace de la montre rangée à côté (lot 296)');
    const profil = dossier('profil-j');
    const memoire = dossier('profil-j-memoire');
    const montre = fausseMontre('montre-j');
    const { tel, racineTel } = fauxTelephone('telephone-j');
    /** Pose dans une mémoire un enregistrement du téléphone de 10 min, parti à `debutMs`, avec sa fiche ; `plus` : d'autres champs. */
    const enregistrement = (racine, debutMs, nom, sport = 'running', secondes = 600, plus = {}) => {
      const d = join(racine, 'sessions');
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, `${nom}.gpx`), traceDroite({ debutMs, secondes, vitesse: 3, type: sport, nom }));
      writeFileSync(join(d, `${nom}.json`), serializeRecord(sessionRecord({ gpx: `${nom}.gpx`, sport, source: 'enregistrement', ...plus },
        { startMs: debutMs, endMs: debutMs + secondes * 1000, pointCount: secondes + 1 })));
    };
    // Trois sorties : la montre part 30 s après le téléphone, pour 500 s.
    const [D1, D2, D3] = [60, 61, 62].map((j) => T0 + j * JOUR);
    const fitDouble = (debutMs) => fit(debutMs + 30_000, 1, 500);
    const nomTrace = (debutMs) => `${debutMs + 30_000}-${debutMs + 30_000 + 499_000}.gpx-montre`;
    enregistrement(memoire, D1, 'tel-1');
    enregistrement(memoire, D2, 'tel-2');
    enregistrement(racineTel, D3, 'tel-3');
    // Un FIT mis en attente par une version d'avant le lot 296.
    const enAttente = join(profil, 'montre', 'en-attente', 'Montre d_essai');
    const rangees = join(profil, 'montre', 'rangees', 'Montre d_essai');
    mkdirSync(enAttente, { recursive: true });
    const ancien = fitDouble(D1);
    writeFileSync(join(enAttente, 'ANCIEN.FIT'), ancien);
    writeFileSync(join(profil, 'montre', 'vus.json'), JSON.stringify({ version: 1, montres: { "Montre d'essai": { [`ancien.fit|${ancien.length}`]: 'attente' } } }));
    montre.poser('ANCIEN.FIT', ancien);
    const traces = () => { const d = join(memoire, 'montre'); return existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.gpx-montre')).sort() : []; };
    const noms = (d) => (existsSync(d) ? readdirSync(d).sort().join(',') : '');
    const etatDuFit = (nom) => Object.entries(vus(profil)).find(([k]) => k.startsWith(`${nom}|`))?.[1];
    const p = await lancer(profil, memoire, montre.racine, { TRACKER_BANC_TELEPHONE: tel });
    const { b } = p;
    const fenetreTel = () => b.evaluate(`document.querySelector('.phone-sync__dialog')?.getAttribute('aria-label') ?? null`);
    try {
      console.log('\n== J1. Un FIT en attente d\'avant : rangé au lancement, sans rien dire');
      await b.waitFor(() => etatDuFit('ancien.fit') === 'vu', { timeout: 15000, label: 'attente soldée J1' });
      check('J1. la trace est dans montre/ de la mémoire', JSON.stringify(traces()) === JSON.stringify([nomTrace(D1)]), traces().join(','));
      check('J1. le FIT est passé d\'en-attente à rangees, octet pour octet', noms(enAttente) === '' && existsSync(join(rangees, 'ANCIEN.FIT')) && readFileSync(join(rangees, 'ANCIEN.FIT')).equals(Buffer.from(ancien)), `${noms(enAttente)} ; ${noms(rangees)}`);
      check('J1. marqué vu', etatDuFit('ancien.fit') === 'vu', JSON.stringify(vus(profil)));
      check('J1. aucun bandeau, aucune session de plus', (await bandeaux(b)).length === 0 && fiches(memoire).length === 2, JSON.stringify(await bandeaux(b)));

      console.log('\n== J2. Une sortie déjà couverte par le téléphone');
      montre.poser('DEUX.FIT', fitDouble(D2));
      montre.brancher();
      check('J2. dite gardée pour comparer', Boolean(await attendreBandeau(b, '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.', 'bandeau J2')), JSON.stringify(await bandeaux(b)));
      await b.waitFor(() => etatDuFit('deux.fit') === 'vu', { timeout: 15000, label: 'attente soldée J2' });
      check('J2. deux traces, deux FIT rangés, plus rien en attente', JSON.stringify(traces()) === JSON.stringify([nomTrace(D1), nomTrace(D2)]) && noms(rangees) === 'ANCIEN.FIT,DEUX.FIT' && noms(enAttente) === '', `${traces().join(',')} ; ${noms(rangees)} ; ${noms(enAttente)}`);
      check('J2. rien d\'importé, aucune fenêtre du téléphone', fiches(memoire).length === 2 && (await fenetreTel()) === null);
      await fermerBandeaux(b);
      const avant = montre.empreinte();
      await debrancher(p, montre);
      montre.brancher();
      // Attente fixe voulue : elle prouve que rien ne revient.
      await pause(1500);
      check('J2. rebranchée : rien de neuf, la montre jamais écrite', (await bandeaux(b)).length === 0 && traces().length === 2 && montre.empreinte() === avant, JSON.stringify(await bandeaux(b)));

      console.log('\n== J3. La montre d\'abord, le téléphone ensuite');
      await debrancher(p, montre);
      montre.poser('TROIS.FIT', fitDouble(D3));
      montre.brancher();
      check('J3. importée, comme avant', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau J3')), JSON.stringify(await bandeaux(b)));
      await b.waitFor(async () => (await fenetreTel()) === "Première synchronisation avec « Téléphone d'essai »", { timeout: 30000, label: 'écran de départ J3' });
      check('J3. pas encore de trace : le téléphone n\'a rien apporté', traces().length === 2, traces().join(','));
      check('J3. « Commencer »', (await b.clickText('Commencer', '.phone-sync__dialog .phone-sync__actions button')) === 'ok');
      await b.waitFor(async () => (await fenetreTel()) === 'Synchronisation terminée', { timeout: 30000, label: 'compte rendu J3' });
      const retiree = '1 session de la montre était déjà enregistrée par le téléphone : retirée, elle reste 30 jours dans la corbeille.';
      check('J3. la session de la montre est retirée, et dit', Boolean(await attendreBandeau(b, retiree, 'bandeau du retrait J3')), JSON.stringify(await bandeaux(b)));
      check('J3. sa trace est rangée', JSON.stringify(traces()) === JSON.stringify([D1, D2, D3].map(nomTrace)), traces().join(','));
      const corbeille = lireJson(join(memoire, 'corbeille', 'corbeille.json'))?.entries ?? [];
      const entree = corbeille.find((e) => e.startMs === D3 + 30_000);
      check('J3. la trace est le GPX de la session mise à la corbeille', entree !== undefined
        && readFileSync(join(memoire, 'corbeille', entree.dir, entree.main), 'utf8') === readFileSync(join(memoire, 'montre', nomTrace(D3)), 'utf8'), JSON.stringify(corbeille.map((e) => e.startMs)));
      check('J3. trois sessions des deux côtés, toutes du téléphone', fiches(memoire).length === 3 && fiches(memoire).every((f) => f.source === 'enregistrement')
        && readdirSync(join(racineTel, 'sessions')).filter((n) => n.endsWith('.gpx')).length === 3, String(fiches(memoire).length));
      check('J3. montre/ n\'est jamais envoyé au téléphone', !existsSync(join(racineTel, 'montre')));

      console.log('\n== J4. Le téléphone n\'a pris qu\'un bout de la sortie : les deux sessions restent');
      await b.click('.phone-sync__dialog .ui-dialog__close');
      await b.waitFor(async () => (await fenetreTel()) === null, { timeout: 5000, label: 'compte rendu J3 fermé' });
      await fermerBandeaux(b);
      await debrancher(p, montre);
      // Partie 400 s après le téléphone, qui s'arrête 200 s plus tard ; la montre continue 800 s.
      const depart = D3 + 400_000;
      montre.poser('QUATRE.FIT', fit(depart, 1, 1000));
      montre.brancher();
      check('J4. importée, sans la dire déjà enregistrée', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau J4')), JSON.stringify(await bandeaux(b)));
      await b.waitFor(async () => (await fenetreTel()) === 'Synchronisation terminée', { timeout: 30000, label: 'compte rendu J4' });
      const gpxDuTel = () => readdirSync(join(racineTel, 'sessions')).filter((n) => n.endsWith('.gpx'));
      check('J4. la synchronisation qui suit la garde, des deux côtés', fiches(memoire).length === 4 && gpxDuTel().length === 4
        && fiches(memoire).filter((f) => f.source === 'import').map((f) => f.summary?.startMs).join(',') === String(depart), `${fiches(memoire).length} ; ${gpxDuTel().length}`);
      check('J4. aucun retrait dit, aucune trace de plus, rien en attente', JSON.stringify(await bandeaux(b)) === JSON.stringify(['1 session de la montre importée.'])
        && traces().length === 3 && noms(enAttente) === '' && etatDuFit('quatre.fit') === 'vu', `${JSON.stringify(await bandeaux(b))} ; ${traces().length} ; ${noms(enAttente)}`);

      console.log('\n== J5. Session de la montre nommée, son vent saisi au poignet, puis celle du téléphone arrive (lot 341)');
      const NOM = 'Sortie nommée sur la montre';
      const D5 = T0 + 63 * JOUR;
      const fermerCompteRendu = async (label) => {
        await b.click('.phone-sync__dialog .ui-dialog__close');
        await b.waitFor(async () => (await fenetreTel()) === null, { timeout: 5000, label });
      };
      const entrer = (adresse) => b.evaluate(`(() => { history.pushState({}, '', ${JSON.stringify(adresse)}); dispatchEvent(new PopStateEvent('popstate')); return 'ok'; })()`);
      const ficheDe = (racine, startMs) => fiches(racine).find((f) => f.summary?.startMs === startMs);
      await fermerCompteRendu('compte rendu J4 fermé');
      await fermerBandeaux(b);
      await debrancher(p, montre);
      montre.poser('CINQ.FIT', fit(D5 + 30_000, 43, 500, [{ name: 'activite', num: 0, value: 9 }, { name: 'vent', num: 1, value: 240 }]));
      montre.brancher();
      check('J5. importée', Boolean(await attendreBandeau(b, '1 session de la montre importée.', 'bandeau J5')), JSON.stringify(await bandeaux(b)));
      await b.waitFor(async () => (await fenetreTel()) === 'Synchronisation terminée', { timeout: 30000, label: 'compte rendu J5' });
      await fermerCompteRendu('compte rendu J5 fermé');
      await fermerBandeaux(b);
      const deLaMontre = ficheDe(memoire, D5 + 30_000);
      check('J5. en wing, son vent dit de la montre', deLaMontre?.sport === 'wingfoil' && deLaMontre.analysis?.windDeg === 240 && deLaMontre.analysis?.windWatchDeg === 240, JSON.stringify(deLaMontre?.analysis));
      // Nommée dans l'analyse, comme l'utilisateur le fait.
      await entrer(`/voile/analyse?session=${encodeURIComponent(deLaMontre?.gpx ?? '')}`);
      const champDuNom = `Boolean(document.querySelector('input[aria-label="Nom de la session"]'))`;
      await b.waitFor(`[...document.querySelectorAll('button')].some((x) => x.textContent.trim() === 'Renommer')`, { timeout: 15000, label: 'Renommer' });
      await b.settle({ max: 4000 });
      await b.clickText('Renommer', 'button');
      await b.waitFor(champDuNom, { timeout: 4000, label: 'champ du nom' });
      await b.evaluate(`(() => { const i = document.querySelector('input[aria-label="Nom de la session"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(NOM)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 'ok'; })()`);
      check('J5. le nom est dans sa fiche', Boolean(await b.waitFor(() => ficheDe(memoire, D5 + 30_000)?.name === NOM, { timeout: 8000, label: 'nom écrit' })), ficheDe(memoire, D5 + 30_000)?.name);
      await entrer('/');
      enregistrement(racineTel, D5, 'tel-5', 'wingfoil');
      check('J5. « Synchroniser »', (await b.click('.shell-topactions > .shell-topsync-group > button.shell-topsync')) === 'ok');
      await b.waitFor(async () => (await fenetreTel()) === 'Synchronisation terminée', { timeout: 30000, label: 'second compte rendu J5' });
      check('J5. la session de la montre est retirée, et dit', Boolean(await attendreBandeau(b, retiree, 'bandeau du retrait J5')), JSON.stringify(await bandeaux(b)));
      const duTelephone = ficheDe(memoire, D5);
      check('J5. nom et vent de la montre sur celle du téléphone', duTelephone?.source === 'enregistrement' && duTelephone.name === NOM
        && duTelephone.analysis?.windDeg === 240 && duTelephone.analysis?.windWatchDeg === 240, JSON.stringify([duTelephone?.name, duTelephone?.analysis]));
      check('J5. celle de la montre n\'est plus dans la mémoire, elle est à la corbeille', ficheDe(memoire, D5 + 30_000) === undefined
        && (lireJson(join(memoire, 'corbeille', 'corbeille.json'))?.entries ?? []).some((e) => e.startMs === D5 + 30_000));
      await b.waitFor(() => ficheDe(racineTel, D5)?.name === NOM && ficheDe(racineTel, D5 + 30_000) === undefined, { timeout: 15000, label: 'téléphone J5' });
      const surLeTel = ficheDe(racineTel, D5);
      check('J5. de même sur le téléphone', surLeTel?.name === NOM && surLeTel.analysis?.windWatchDeg === 240 && ficheDe(racineTel, D5 + 30_000) === undefined, JSON.stringify([surLeTel?.name, surLeTel?.analysis]));
      check('J5. sa trace est rangée', traces().includes(nomTrace(D5)), traces().join(','));
      await fermerCompteRendu('second compte rendu J5 fermé');
      await entrer(`/voile/analyse?session=${encodeURIComponent(duTelephone?.gpx ?? '')}`);
      check('J5. l\'analyse dit « vent saisi montre »', Boolean(await b.waitFor(`document.body.innerText.includes('vent saisi montre')`, { timeout: 15000, label: 'mention J5' })));

      console.log('\n== J6. Téléphone éteint en route, la montre a continué : « Prendre celle de la montre » (lot 341)');
      const D6 = T0 + 64 * JOUR;
      const DEPART = D6 + 30_000;
      const NOM6 = 'Sortie coupée au téléphone';
      const synchroniser = async (label) => {
        const clic = await b.click('.shell-topactions > .shell-topsync-group > button.shell-topsync');
        await b.waitFor(async () => (await fenetreTel()) === 'Synchronisation terminée', { timeout: 30000, label });
        await fermerCompteRendu(`${label} fermé`);
        return clic === 'ok';
      };
      await entrer('/');
      await fermerBandeaux(b);
      // 20 min au téléphone ; la montre part 30 s après lui et tourne 2 000 s : il en couvre 58 %, elle a 829 s de plus.
      enregistrement(racineTel, D6, 'tel-6', 'running', 1200, { name: NOM6 });
      check('J6. « Synchroniser » : la session du téléphone arrive', (await synchroniser('compte rendu J6')) && ficheDe(memoire, D6)?.name === NOM6, ficheDe(memoire, D6)?.name);
      await fermerBandeaux(b);
      await debrancher(p, montre);
      montre.poser('SIX.FIT', fit(DEPART, 1, 2000));
      montre.brancher();
      const deplus = '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer. La montre a 14 min de plus que le téléphone.';
      check('J6. le bandeau dit ce que la montre a de plus', Boolean(await attendreBandeau(b, deplus, 'bandeau J6')), JSON.stringify(await bandeaux(b)));
      check('J6. son bouton', JSON.stringify(await boutonsDuBandeau(b)) === JSON.stringify(['Prendre celle de la montre']), JSON.stringify(await boutonsDuBandeau(b)));
      await b.clickText('Prendre celle de la montre', '.shell-notice__actions button');
      const confirmation = `[...document.querySelectorAll('[role=dialog], [role=alertdialog]')].find((d) => d.textContent.includes('à la place de celle du téléphone'))`;
      await b.waitFor(`Boolean(${confirmation})`, { timeout: 8000, label: 'question J6' });
      const demande = await b.evaluate(`${confirmation}.textContent`);
      check('J6. la question dit les deux durées, ce qui passe et la corbeille', demande.includes('Prendre la session de la montre (33 min) à la place de celle du téléphone (20 min) ? Le nom, les notes, les repères et les séances passent sur elle. Celle du téléphone reste 30 jours dans la corbeille.'), demande);
      check('J6. rien n\'est fait avant « Confirmer »', ficheDe(memoire, D6) !== undefined && ficheDe(memoire, DEPART) === undefined);
      await b.clickText('Confirmer', '[role=dialog] button, [role=alertdialog] button');
      await b.waitFor(() => ficheDe(memoire, DEPART) !== undefined && ficheDe(memoire, D6) === undefined, { timeout: 15000, label: 'échange J6' });
      const prise = ficheDe(memoire, DEPART);
      check('J6. la session de la montre, avec le nom', prise?.source === 'import' && prise.name === NOM6 && prise.hrDevice === 'montre', JSON.stringify([prise?.source, prise?.name, prise?.hrDevice]));
      check('J6. son GPX est la trace rangée', readFileSync(join(memoire, 'sessions', prise?.gpx ?? ''), 'utf8') === readFileSync(join(memoire, 'montre', `${DEPART}-${DEPART + 1_999_000}.gpx-montre`), 'utf8'));
      check('J6. celle du téléphone est à la corbeille', (lireJson(join(memoire, 'corbeille', 'corbeille.json'))?.entries ?? []).some((e) => e.startMs === D6));
      check('J6. son analyse s\'ouvre', Boolean(await b.waitFor(`location.pathname === '/course/analyse' && new URLSearchParams(location.search).get('session') === ${JSON.stringify(prise?.gpx ?? '')}`, { timeout: 8000, label: 'analyse J6' })), await b.evaluate('location.href'));
      check('J6. plus rien à prendre dans les bandeaux', !(await boutonsDuBandeau(b)).includes('Prendre celle de la montre'), JSON.stringify(await bandeaux(b)));
      const departs = (racine) => fiches(racine).map((f) => f.summary?.startMs).sort().join(',');
      for (const fois of ['première', 'seconde']) {
        await synchroniser(`${fois} synchronisation J6`);
        check(`J6. ${fois} synchronisation : elle reste des deux côtés, celle du téléphone partie`, ficheDe(memoire, DEPART) !== undefined && ficheDe(racineTel, DEPART)?.name === NOM6
          && ficheDe(memoire, D6) === undefined && ficheDe(racineTel, D6) === undefined && departs(memoire) === departs(racineTel), `${departs(memoire)} ; ${departs(racineTel)}`);
      }
      check('J6. aucun retrait dit', !(await bandeaux(b)).some((t) => /retirée/.test(t)), JSON.stringify(await bandeaux(b)));
      check('J. console de la page sans erreur', b.logs.length === 0, b.logs.join(' | '));
    } finally {
      await fermer(p);
    }
  }
} catch (e) {
  check(`script interrompu : ${e.stack ?? e.message}`, false);
} finally {
  for (const pid of lances) if (vivant(pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  await pause(800); // attente fixe voulue : les programmes tués relâchent leurs fichiers avant l'effacement
  rmSync(RACINE, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
}

console.log(echecs === 0 ? '\nTout passe.' : `\n${echecs} échec(s).`);
process.exit(echecs === 0 ? 0 : 1);
