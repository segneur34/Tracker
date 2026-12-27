// Banc de test : « Synchroniser avec le téléphone » (Réglages › Mémoire du programme Windows), de bout en bout, face à
// un faux téléphone (un dossier local qui joue son `/sdcard`). Élément 217, sous-lot 3e ; fenêtre en un geste au lot 242-2.
// Usage : node exe-synchroniser.mjs <Tracker.exe> [<port de débogage>] [<dossier de la coquille>]
//   Le troisième argument sert à lancer une coquille compilée mais pas emballée : <Tracker.exe> est alors l'`electron.exe`
//   de `bureau/node_modules`, et l'application servie se donne par `TRACKER_DIST` (dossier `dist/`).
// Hors registre (`scripts.mjs`) : le script lance lui-même le programme, en mode d'essai de la coquille (`TRACKER_BANC=1`),
// sur des dossiers du dossier temporaire du système : jamais le vrai Documents, jamais le profil du vrai programme,
// jamais un vrai téléphone (en mode d'essai, sans racine d'essai, le vrai adb n'est jamais lancé ; le script retire de
// l'environnement toute variable du téléphone d'essai qu'il ne pose pas lui-même). Les GPX sont synthétiques, leurs
// fiches écrites par le programme lui-même (une préparation les importe) ; le disque se lit par Node : c'est lui qui prouve.
// Cas (un clic, une fenêtre ; une question seulement si une perte est possible) :
//  341. la croix de la fenêtre pendant une synchronisation (des listages lents du téléphone la tiennent :
//     `TRACKER_BANC_TELEPHONE_LENTEUR_MS`, ou le retard du faux téléphone par le Wi-Fi) : la coquille demande, « Rester »
//     (`TRACKER_BANC_QUITTER=non`) garde la fenêtre et la synchronisation ; les conseils montrés pendant l'échange, et,
//     par le Wi-Fi, le téléphone averti de la synchronisation en cours (lot 369) ;
//  a. première synchronisation : un clic, sans écran de départ (lot 368) ; rien n'est remplacé, donc rien n'est gardé
//     sous `Documents\Tracker-copies` ; sept sessions entières de chaque côté, « Synchronisation terminée », le téléphone
//     averti dans son marqueur (`synchro`) ; trois copies « incomplète » d'une version précédente : le compte rendu les
//     dit, « Mettre à la corbeille de Windows » demande d'abord, puis elles seules partent (corbeille factice,
//     `TRACKER_BANC_CORBEILLE`), la copie terminée et le dossier au nom proche restent ;
//     les réglages du téléphone (`reglages/telephone.json`, autres que ceux de l'ordinateur) arrivent avec la
//     synchronisation : le nom du profil passe sans question (lot 361), et le bandeau propose le seuil sans l'imposer (lot 242-3) ; « Prendre ceux de … » ouvre une fenêtre
//     de l'application, « Annuler » n'y change rien ; « Garder les miens » retire le bandeau, qui ne revient pas ;
//  b. une session supprimée sur le téléphone (une sur sept) : un clic, aucune question, dans la corbeille de l'ordinateur ;
//  c. deux autres supprimées sur le téléphone (le quart d'un appareil passé) : le garde-fou pose sa question, rien
//     n'est retiré avant la réponse ; « Tout garder » les remet sur le téléphone, et la question ne revient pas au
//     passage suivant ; deux de nouveau supprimées, « Supprimer des deux côtés » : dans la corbeille de l'ordinateur ;
//  d. listage du téléphone partiel en cours de route (`TRACKER_BANC_TELEPHONE_PANNE=listage`) : « Synchronisation
//     arrêtée », « Recommencer », qui termine la synchronisation coupée et le dit ;
//  e. première synchronisation de deux appareils qui ont la même session, sa fiche différente (nom ici, commentaire là),
//     et dossier des copies impossible (pris par un fichier) : la synchronisation se fait, les deux fiches sont fondues,
//     l'ancienne version de chacune est gardée à l'octet dans le profil, et elles seules (lot 368) ; le compte rendu dit
//     où, « Ouvrir le dossier » ; dans Réglages › Mémoire, « Choisir un autre dossier » (réponse d'essai
//     `TRACKER_BANC_COPIES`, lot 242-3) est retenu dans le profil et montré, avec la copie interrompue qu'il porte ; ni
//     le journal ni la sortie d'essai ne disent son chemin ;
//     e bis (lot 366) : Program Files (variable redirigée) désigné pour les copies dans Réglages › Mémoire est refusé
//     tout de suite, un dossier est conseillé, et « Utiliser ce dossier » le retient ;
//  f. corbeilles jumelles (lot 242-1) : une session supprimée par l'application du téléphone (dans sa corbeille, son
//     index écrit par lui) arrive dans la corbeille de l'ordinateur ; l'index du téléphone n'est pas touché ;
//  g. une session supprimée sur l'ordinateur est déposée dans `Documents/Tracker/corbeille/<dépôt>/` du faux téléphone
//     (`depose.json`, GPX, fiche), plus rien dans `Documents/Tracker-corbeille` ;
//  h. « Restaurer » sur l'ordinateur, puis la synchronisation suivante : « Restauré », la session revient sur le
//     téléphone, sans question ;
//  i. téléphone pas prêt (fichier d'état d'essai, `TRACKER_BANC_TELEPHONE_ETAT_FICHIER`) : câble absent et aucun
//     téléphone relié par le Wi-Fi, « Aucun téléphone relié » (lot 250-6) ; branché qui demande l'autorisation, la
//     fenêtre attend en disant quoi faire ; sans rien écrire, elle part seule quand le téléphone est là ;
//  la barre du haut (lot 257) : « Itinéraires » puis « Synchroniser », plus « Enregistrer » ; b part de ce bouton, sur
//     Statistiques : la fenêtre s'ouvre par-dessus la page où l'on est, une seule ; en c, ce bouton cliqué pendant la
//     question ne double ni la fenêtre ni la synchronisation ;
//  j. le journal daté du programme (`journal.txt` du profil) note les étapes, sans nom de téléphone ni chemin ;
//  en a et en h, une trace de la montre (`montre/`, lot 296) reste sur l'ordinateur et n'arrive jamais sur le téléphone ;
//  à chaque lancement, la console de la page sans erreur ; aucun temporaire laissé d'aucun côté.
// `--sansfil` (lot 250-6, repris de Gtracker) rejoue a, b, c, e, f, g et h avec les mêmes contrôles, mais le téléphone est
// le faux téléphone de la liaison sans câble (`bureau/dist/fauxTelephone.js`, à jour : il écrit et dépose dans sa
// corbeille), relié au programme par le Wi-Fi (127.0.0.1, port fixe `PORT_SANSFIL`, code lu sur la page la première fois,
// jeton ensuite) sur le même dossier `Documents/Tracker` : preuve que le même moteur sert les deux canaux. d (panne du
// listage par le câble), i (états du câble) et j (états du câble au journal) parlent du câble et ne se rejouent pas ;
// les attentes du Wi-Fi (téléphone connu mais pas là, liaison coupée puis reprise) sont jouées par `exe-sansfil.mjs`.
// Port de débogage 9635 par défaut avec l'option.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/cdp.mjs';
import { traceDroite } from './lib/traces.mjs';

const [exe, portArg, appArg] = process.argv.slice(2).filter((a) => a !== '--sansfil');
if (!exe) {
  console.error('Usage : node exe-synchroniser.mjs <Tracker.exe> [<port>] [<dossier de la coquille>] [--sansfil]');
  process.exit(1);
}
/** `--sansfil` : le téléphone est le faux téléphone de la liaison sans câble, au lieu du dossier-téléphone du câble. */
const SANSFIL = process.argv.includes('--sansfil');
// Port propre (exe-tous.mjs, SCRIPTS_EXE) : jamais celui d'un autre script ni de Gtracker ; 9635 avec `--sansfil`.
const PORT = SANSFIL && portArg === undefined ? 9635 : Number(portArg ?? 9630);
/** Port TCP fixe du serveur sans fil en `--sansfil` (déclaré dans `fixes`) : le même téléphone revient par son jeton à chaque lancement. */
const PORT_SANSFIL = PORT + 200;
const { FauxTelephone } = SANSFIL ? createRequire(import.meta.url)(fileURLToPath(new URL('../../bureau/dist/fauxTelephone.js', import.meta.url))) : { FauxTelephone: null };
const ORIGINE = 'https://tracker.localhost'; // `bureau/origine.ts`
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `);
// Compté en vrai temps : `tasklist` prend lui-même 150 à 250 ms, un compte de tours doublait l'attente.
const disparu = async (pid, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!vivant(pid)) return true; await pause(200); } return !vivant(pid); };

let echecs = 0;
const check = (quoi, ok, detail) => { console.log(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`); if (!ok) echecs++; };

const RACINE = mkdtempSync(join(tmpdir(), 'trk-sync-'));
const dossier = (nom) => { const d = join(RACINE, nom); mkdirSync(d, { recursive: true }); return d; };

/** Tous les fichiers sous `racine`, chemins relatifs en `/` (triés). */
const arbre = (racine) => {
  if (!existsSync(racine)) return [];
  const sortie = [];
  const voir = (d, prefixe) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) voir(join(d, e.name), `${prefixe}${e.name}/`); else sortie.push(`${prefixe}${e.name}`);
    }
  };
  voir(racine, '');
  return sortie.sort();
};
/** Arbre avec la taille et l'heure de chaque fichier : change si quoi que ce soit est écrit. */
const empreinte = (racine) => arbre(racine).map((c) => `${c}:${statSync(join(racine, c)).size}:${statSync(join(racine, c)).mtimeMs}`).join('|');
const temporaires = (racine) => arbre(racine).filter((c) => /\.tracker-(tmp|new)$/.test(c));
const gpxDe = (memoire) => (existsSync(join(memoire, 'sessions')) ? readdirSync(join(memoire, 'sessions')).filter((n) => n.endsWith('.gpx')).sort() : []);
const fichesDe = (memoire) => (existsSync(join(memoire, 'sessions')) ? readdirSync(join(memoire, 'sessions')).filter((n) => n.endsWith('.json')).sort() : []);
/** Chaque GPX a sa fiche à côté. */
const entieres = (memoire) => gpxDe(memoire).every((g) => fichesDe(memoire).includes(g.replace(/\.gpx$/, '.json')));

const lances = new Set();
/** Variables du téléphone d'essai : jamais héritées du poste. */
const VARIABLES_TELEPHONE = ['TRACKER_BANC_TELEPHONE', 'TRACKER_BANC_TELEPHONE_ETAT', 'TRACKER_BANC_TELEPHONE_COUPURE', 'TRACKER_BANC_RACINE_TELEPHONE', 'TRACKER_BANC_TELEPHONE_ENREGISTREMENT', 'TRACKER_BANC_TELEPHONE_PANNE', 'TRACKER_BANC_TELEPHONE_ETAT_FICHIER', 'TRACKER_BANC_TELEPHONE_LENTEUR_MS'];
/** Une instance du programme ; `env` s'ajoute à l'environnement d'essai. */
async function lancer(profil, memoire, env = {}) {
  const complet = { ...process.env, TRACKER_BANC: '1', TRACKER_PROFIL: profil, TRACKER_MEMOIRE: memoire, TRACKER_DOCUMENTS: join(profil, 'Documents-essai'), TRACKER_BANC_MONTRER: 'transparente', ...env };
  for (const cle of Object.keys(complet)) if (cle.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete complet[cle];
  for (const cle of VARIABLES_TELEPHONE) if (!(cle in env)) delete complet[cle];
  // Ni le sans-fil d'essai : jamais hérité du poste.
  for (const cle of Object.keys(complet)) if (cle.startsWith('TRACKER_BANC_SANSFIL_') && !(cle in env)) delete complet[cle];
  const args = [...(appArg ? [appArg] : []), `--remote-debugging-port=${PORT}`, '--lang=fr-FR', '--force-device-scale-factor=1', '--hide-scrollbars'];
  const child = spawn(exe, args, { env: complet, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  lances.add(child.pid);
  const journal = [];
  const lire = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) journal.push(l.trim()); };
  child.stdout.on('data', lire);
  child.stderr.on('data', lire);
  let ws = null;
  // Interrogé toutes les 100 ms (30 s au plus) : la page est là en moins d'une seconde d'ordinaire.
  for (let k = 0; k < 300 && !ws; k++) {
    await pause(100);
    try { ws = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => p.type === 'page')?.webSocketDebuggerUrl ?? null; } catch { /* pas prêt */ }
  }
  if (!ws) { spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true }); throw new Error(`le programme ne répond pas : ${journal.slice(-5).join(' | ')}`); }
  process.env.BANC_WS = ws;
  const b = await connect({ port: PORT, base: ORIGINE, width: 1400, height: 1000, vraieConfirmation: true });
  await b.blockNetwork();
  return { child, journal, b };
}
/** Ferme le programme, de force s'il le faut ; attend sa disparition. */
async function fermer(p) {
  try { await p.b.close(); } catch { /* page déjà fermée */ }
  spawnSync('taskkill', ['/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
  if (!(await disparu(p.child.pid, 6000))) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
    await disparu(p.child.pid, 5000);
  }
  await pause(500); // attente fixe voulue : le même profil est souvent rouvert juste après, ses fichiers à peine relâchés
}
/** Le faux téléphone de chaque profil (jeton gardé d'un lancement à l'autre) et sa liaison en cours, en `--sansfil`. */
const fauxParProfil = new Map();
/**
 * Relie le faux téléphone à l'instance (`--sansfil`) : la première fois, par le code lu sur la page (Réglages ›
 * Connexion, « Relier un téléphone ») ; ensuite, par son jeton, sur le port fixe du serveur. `stockage` : le dossier qui
 * joue le `/sdcard` du câble ; le faux téléphone joue son `Documents/Tracker`. `lenteurMs` : retard de chaque listage.
 */
async function relierFaux(b, profil, stockage, lenteurMs) {
  const connu = fauxParProfil.get(profil);
  if (connu) {
    // Le serveur se met à l'écoute juste après le lancement : quelques essais, 500 ms entre deux.
    for (let k = 0; ; k++) {
      try { connu.liaison = await connu.faux.connecter('127.0.0.1', PORT_SANSFIL); break; } catch (e) { if (k >= 20) throw e; await pause(500); }
    }
    return;
  }
  const faux = new FauxTelephone({ dossier: racineDe(stockage), delaiMs: 20000, retarder: (c) => (c.type === 'lister' ? lenteurMs : 0) });
  await b.go('/parametres', 5000);
  await b.waitFor(`[...document.querySelectorAll('[role=button]')].some((x) => x.textContent.trim() === 'Connexion')`, { timeout: 8000, label: 'bloc Connexion' });
  if (!(await b.evaluate(`Boolean(document.querySelector('.wireless-card'))`))) {
    await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Connexion')`);
  }
  await b.waitFor(`document.querySelector('.wireless-card__status')?.textContent.trim() === 'Prêt : Tracker attend votre téléphone.'`, { timeout: 10000, label: 'écoute du sans-fil' });
  check('sans-fil : « Relier un téléphone »', (await b.clickText('Relier un téléphone', '.wireless-card button')) === 'ok');
  await b.waitFor(`/^\\d{6}$/.test(document.querySelector('.wireless-card__code')?.textContent.trim() ?? '')`, { timeout: 8000, label: 'code' });
  const code = await b.evaluate(`document.querySelector('.wireless-card__code').textContent.trim()`);
  const liaison = await faux.appairer('127.0.0.1', PORT_SANSFIL, code);
  await b.waitFor(`/relié en ce moment/.test(document.querySelector('.wireless-card__phones')?.innerText ?? '')`, { timeout: 8000, label: 'téléphone relié' });
  fauxParProfil.set(profil, { faux, liaison });
}
/**
 * Lance, joue `essai`, ferme toujours (même sur erreur). Vérifie la console de la page à la fin. En `--sansfil`, un
 * lancement qui reçoit `TRACKER_BANC_TELEPHONE` joue ce dossier par le faux téléphone du Wi-Fi, que l'on relie d'abord,
 * au lieu de par le câble (absent) ; les autres variables du téléphone d'essai ne lui sont pas données.
 */
async function avecProgramme(profil, memoire, env, quoi, essai) {
  let p = null;
  const sansFil = SANSFIL && Boolean(env.TRACKER_BANC_TELEPHONE);
  try {
    let pour = env;
    if (sansFil) {
      const reste = Object.fromEntries(Object.entries(env).filter(([cle]) => !VARIABLES_TELEPHONE.includes(cle)));
      pour = { ...reste, TRACKER_BANC_SANSFIL_ACTIF: '1', TRACKER_BANC_SANSFIL_PORT: String(PORT_SANSFIL) };
    }
    p = await lancer(profil, memoire, pour);
    if (sansFil) await relierFaux(p.b, profil, env.TRACKER_BANC_TELEPHONE, Number(env.TRACKER_BANC_TELEPHONE_LENTEUR_MS ?? 0));
    await essai(p.b, p);
    check(`${quoi} : console de la page sans erreur`, p.b.logs.length === 0, p.b.logs.join(' | '));
  } catch (e) {
    check(`${quoi} : essai interrompu : ${e.message}`, false);
  } finally {
    if (sansFil) fauxParProfil.get(profil)?.liaison?.fermer?.();
    if (p) await fermer(p);
  }
}

const BOUTON = 'button.phone-sync';
/** « Synchroniser » de la barre du haut, à la place d'« Enregistrer » (lot 257). */
const BOUTON_HAUT = 'button.shell-topsync';
/** Liens et boutons de la barre du haut ; « Synchroniser » est dans son groupe à flèche depuis le lot 304 (la flèche, sans texte, n'en est pas). */
const BARRE_HAUT = '.shell-topactions > a, .shell-topactions > button, .shell-topactions > .shell-topsync-group > button.shell-topsync';
const FENETRE = '.phone-sync__dialog';
/** Réponses qui marquent une étape où la fenêtre s'arrête : compte rendu, attente, question. */
const ARRETS = ['Fermer', 'Annuler', 'Tout garder', 'La garder', 'Les garder', 'Le garder'];
/** Ce que montre la fenêtre : titre, sous-titre, phrases, dossier, lignes (« geste : ce qu'il a touché »), encadrés, boutons. */
const releve = (b) => b.evaluate(`(() => {
  const d = document.querySelector(${JSON.stringify(FENETRE)});
  if (!d) return null;
  const texte = (x) => (x?.textContent ?? '').trim().replace(/\\s+/g, ' ');
  return {
    titre: texte(d.querySelector('.ui-dialog__head strong')),
    sousTitre: d.querySelector('.phone-sync__subtitle') ? texte(d.querySelector('.phone-sync__subtitle')) : null,
    phrases: [...d.querySelectorAll('.phone-sync__body > p')].map(texte),
    etapes: [...d.querySelectorAll('.phone-sync__steps li')].map(texte),
    dossier: d.querySelector('.phone-sync__folder') ? texte(d.querySelector('.phone-sync__folder')) : null,
    lignes: [...d.querySelectorAll('.phone-sync__row summary')].map((s) => texte(s.querySelector('.phone-sync__row-label')) + ' : ' + texte(s.querySelector('.phone-sync__row-text'))),
    notes: [...d.querySelectorAll('.phone-sync__note')].map((n) => ({ texte: texte(n.querySelector(':scope > p')), detail: n.querySelector('.phone-sync__detail p') ? texte(n.querySelector('.phone-sync__detail p')) : null })),
    detail: d.querySelector('.phone-sync__body > .phone-sync__detail p') ? texte(d.querySelector('.phone-sync__body > .phone-sync__detail p')) : null,
    boutons: [...d.querySelectorAll('.phone-sync__actions button')].map(texte),
  };
})()`);
const montrer = (quoi, r) => {
  console.log(`  ${quoi} : ${r?.titre ?? '(fenêtre fermée)'}${r?.sousTitre ? ` — ${r.sousTitre}` : ''}`);
  for (const l of r?.phrases ?? []) console.log(`    | ${l}`);
  if (r?.dossier) console.log(`    [${r.dossier}]`);
  for (const l of r?.lignes ?? []) console.log(`    · ${l}`);
  for (const n of r?.notes ?? []) console.log(`    ! ${n.texte}${n.detail ? ` (${n.detail})` : ''}`);
  console.log(`    boutons : ${(r?.boutons ?? []).join(' / ')}`);
};
/** Ouvre Réglages (la carte Mémoire porte le bouton). */
async function reglages(b) {
  await b.go('/parametres', 5000);
  await b.waitFor(`Boolean(document.querySelector(${JSON.stringify(BOUTON)}))`, { timeout: 10000, label: 'bouton Synchroniser' });
}
/**
 * Marque la rangée de boutons montrée avant un clic : `attendre` ne prend que celle d'après, jamais l'ancienne (un résultat
 * neuf, pas un texte « différent », qui peut rester le même). Entre deux, l'avancement n'a pas de rangée de boutons.
 */
const marquer = (b) => b.evaluate(`(() => { const r = document.querySelector('${FENETRE} .phone-sync__actions'); if (r) r.dataset.bancAncien = '1'; return true; })()`);
/** Attend que la fenêtre s'arrête sur une étape neuve (compte rendu, attente, question), puis la relève. */
async function attendre(b, quoi) {
  await b.waitFor(`[...document.querySelectorAll('${FENETRE} .phone-sync__actions:not([data-banc-ancien]) button')].some((x) => ${JSON.stringify(ARRETS)}.includes(x.textContent.trim()))`, { timeout: 60000, label: quoi });
  await b.settle({ max: 300, label: `${quoi}, relevé` }); // la fenêtre finit de dessiner (l'ancienne attente fixe pour plafond)
  const r = await releve(b);
  montrer(quoi, r);
  return r;
}
/** Clique « Synchroniser avec le téléphone » et attend la première étape où la fenêtre s'arrête. */
async function synchroniser(b, quoi) {
  await marquer(b);
  check(`${quoi} : clic sur « Synchroniser avec le téléphone »`, (await b.click(BOUTON)) === 'ok');
  return attendre(b, quoi);
}
const repondre = async (b, texte, quoi) => {
  await marquer(b);
  check(`${quoi} : clic sur « ${texte} »`, (await b.clickText(texte, `${FENETRE} .phone-sync__actions button`)) === 'ok');
  return attendre(b, quoi);
};
/** Ferme la fenêtre par son bouton « Fermer », ou par sa croix (`croix`). */
const fermerFenetre = async (b, croix = false) => {
  if (croix) await b.click(`${FENETRE} .ui-dialog__close`);
  else await b.clickText('Fermer', `${FENETRE} .phone-sync__actions button`);
  await b.waitFor(`!document.querySelector(${JSON.stringify(FENETRE)})`, { timeout: 2000, label: 'fenêtre refermée' });
};
// ---------- les copies interrompues (lot 368) ----------
const CONFIRMATION = '.ui-confirm';
/** Pose dans `copies` une copie interrompue comme une version précédente en laissait. */
const poserInterrompue = (copies, nom) => {
  mkdirSync(join(copies, nom, 'telephone'), { recursive: true });
  mkdirSync(join(copies, nom, 'ordinateur', 'sessions'), { recursive: true });
  writeFileSync(join(copies, nom, 'ordinateur', 'sessions', 'a.gpx'), '<gpx/>');
};
/** La ligne des copies interrompues dans `zone` (sélecteur), `null` s'il n'y en a pas. */
const ligneInterrompues = (zone) => `[...document.querySelectorAll('${zone} p')].map((x) => x.textContent.trim().replace(/\\s+/g, ' ')).find((t) => /copies? interrompues? occupe/.test(t)) ?? null`;
/** Clique « Mettre à la corbeille de Windows » dans `zone` ; rend la phrase et les boutons de la confirmation. */
async function demanderCorbeille(b, zone) {
  if ((await b.clickText('Mettre à la corbeille de Windows', `${zone} button`)) !== 'ok') return null;
  await b.waitFor(`Boolean(document.querySelector('${CONFIRMATION}'))`, { timeout: 3000, label: 'confirmation' });
  return b.evaluate(`({ phrase: document.querySelector('${CONFIRMATION} p').textContent.trim(), boutons: [...document.querySelectorAll('${CONFIRMATION} .ui-dialog__actions button')].map((x) => x.textContent.trim()).join('/') })`);
}
const repondreConfirmation = async (b, texte) => {
  const issue = await b.clickText(texte, `${CONFIRMATION} .ui-dialog__actions button`);
  await b.waitFor(`!document.querySelector('${CONFIRMATION}')`, { timeout: 3000, label: 'confirmation fermée' });
  return issue;
};
/** Vrai si la fenêtre montre une question (le garde-fou ou la corbeille). */
const question = (r) => (r?.boutons ?? []).some((x) => ['Tout garder', 'La garder', 'Les garder', 'Le garder'].includes(x));
/**
 * Attend la page au repos (le minuteur de 800 ms des réécritures de fiches compris, `recordWrites.ts`) puis les dossiers
 * immobiles (aucun fichier écrit depuis 300 ms : l'écriture passe par le pont, que la page ne voit pas), `plafond` ms au
 * plus : l'ancienne attente fixe des écritures différées, au pire le temps d'avant.
 */
async function ecrituresFinies(b, dossiers, plafond, quoi) {
  const t0 = Date.now();
  await b.settle({ max: plafond, label: quoi });
  let vu = null;
  let depuis = Date.now();
  await b.waitFor(() => {
    let e;
    try { e = dossiers.map(empreinte).join('#'); } catch { depuis = Date.now(); return false; } // un fichier renommé pendant la lecture : il bouge encore
    if (e !== vu) { vu = e; depuis = Date.now(); return false; }
    return Date.now() - depuis >= 300;
  }, { timeout: Math.max(0, plafond - (Date.now() - t0)), every: 100, label: `${quoi}, disque immobile` });
}

// ---------- les sessions ----------
const gpxSynthetique = (jour) => traceDroite({ debutMs: Date.UTC(2026, 9, jour, 8, 0, 0), secondes: 300, vitesse: 4, type: 'wingfoil', nom: `Session ${jour}` });
/** Importe des GPX dans une mémoire par le programme lui-même : GPX et fiches vrais. */
async function preparer(memoire, jours, quoi) {
  const profil = dossier(`prep-${quoi}`);
  await avecProgramme(profil, memoire, {}, `préparation ${quoi}`, async (b) => {
    await b.go('/voile', 5000);
    for (const j of jours) check(`préparation ${quoi} : import de la session du ${j}`, (await b.importGpx(gpxSynthetique(j), `s${j}.gpx`)) === 'ok');
    await b.waitFor(() => gpxDe(memoire).length >= jours.length && fichesDe(memoire).length >= jours.length, { timeout: 20000, label: 'fiches' });
    await ecrituresFinies(b, [memoire], 2000, `préparation ${quoi}`);
  });
  check(`préparation ${quoi} : ${jours.length} sessions entières`, gpxDe(memoire).length === jours.length && entieres(memoire), arbre(memoire).join(' | '));
}
/** Un faux téléphone qui porte les sessions de `source` (sessions/ d'une mémoire préparée). */
function telephone(nom, source) {
  const tel = dossier(nom);
  const racine = join(tel, 'Documents', 'Tracker');
  mkdirSync(join(racine, 'sessions'), { recursive: true });
  writeFileSync(join(racine, 'tracker.json'), `${JSON.stringify({ format: 'tracker-memoire', version: 1 })}\n`);
  for (const n of readdirSync(join(source, 'sessions'))) if (/\.(gpx|json)$/.test(n)) copyFileSync(join(source, 'sessions', n), join(racine, 'sessions', n));
  return tel;
}
const racineDe = (tel) => join(tel, 'Documents', 'Tracker');
/** Supprime une session sur le téléphone, comme son application : GPX et fiche, pour de bon. */
const supprimerSurTelephone = (tel, gpx) => {
  for (const n of [gpx, gpx.replace(/\.gpx$/, '.json')]) rmSync(join(racineDe(tel), 'sessions', n), { force: true });
};
const corbeilleDe = (memoire) => {
  try { return JSON.parse(readFileSync(join(memoire, 'corbeille', 'corbeille.json'), 'utf8')).entries ?? []; } catch { return []; }
};
/**
 * Met une session d'une mémoire à sa corbeille comme l'application de cet appareil, programme fermé : GPX et fiche
 * déplacés dans `corbeille/<instant>-<startMs>/`, puis l'entrée ajoutée à l'index (format de `src/library/trash.ts`).
 */
const mettreALaCorbeille = (memoire, gpx, nom, instant) => {
  const startMs = JSON.parse(readFileSync(join(memoire, 'sessions', gpx.replace(/\.gpx$/, '.json')), 'utf8')).summary.startMs;
  const dir = `${instant}-${startMs}`;
  mkdirSync(join(memoire, 'corbeille', dir), { recursive: true });
  const files = [];
  for (const n of [gpx, gpx.replace(/\.gpx$/, '.json')]) {
    files.push({ name: n, size: statSync(join(memoire, 'sessions', n)).size });
    renameSync(join(memoire, 'sessions', n), join(memoire, 'corbeille', dir, n));
  }
  const entries = [...corbeilleDe(memoire), { dir, kind: 'session', startMs, routeBase: null, createdAt: null, name: nom, deletedAtMs: instant, origin: 'ordinateur', reason: 'supprimee', main: gpx, files }];
  writeFileSync(join(memoire, 'corbeille', 'corbeille.json'), `${JSON.stringify({ format: 'tracker-corbeille', version: 1, entries }, null, 2)}\n`);
  return { dir, startMs };
};
/** Clique « Restaurer » sur la ligne de la corbeille (Réglages › Mémoire) qui porte ce nom. */
const restaurer = (b, nom) => b.evaluate(`(() => {
  const ligne = [...document.querySelectorAll('.trash-zone__row')].find((li) => li.querySelector('.trash-zone__name')?.textContent.trim() === ${JSON.stringify(nom)});
  const bouton = ligne && [...ligne.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Restaurer');
  if (!bouton) return 'absent';
  bouton.click();
  return 'ok';
})()`);

try {
  console.log('\n== Préparation : sessions écrites par le programme');
  const MP = dossier('prep-telephone-memoire');
  await preparer(MP, [1, 2, 3], 'téléphone');
  const MC = dossier('ordinateur-memoire');
  await preparer(MC, [4, 5, 7, 8], 'ordinateur');
  const MX = dossier('prep-sixieme-memoire');
  await preparer(MX, [6], 'sixième');
  const MN = dossier('prep-neuvieme-memoire');
  await preparer(MN, [9], 'neuvième');
  const PC = dossier('ordinateur-profil');
  const tel = telephone('telephone', MP);
  // Une trace de la montre à côté de la session du 4 (lot 296, `src/library/watchTraces.ts`) : sur l'ordinateur seulement.
  const TRACE_MONTRE = join('montre', `${Date.UTC(2026, 9, 4, 8, 0, 0)}-${Date.UTC(2026, 9, 4, 8, 4, 0)}.gpx-montre`);
  const traceMontre = gpxSynthetique(4);
  mkdirSync(join(MC, 'montre'), { recursive: true });
  writeFileSync(join(MC, TRACE_MONTRE), traceMontre);
  /** La trace est restée telle quelle sur l'ordinateur, et `montre/` n'est pas arrivé sur le téléphone. */
  const verifierTraceMontre = (quoi) => check(`${quoi} : la trace de la montre reste sur l’ordinateur, jamais envoyée au téléphone`,
    existsSync(join(MC, TRACE_MONTRE)) && readFileSync(join(MC, TRACE_MONTRE), 'utf8') === traceMontre && !existsSync(join(racineDe(tel), 'montre')), arbre(racineDe(tel)).join(' | '));
  // Les réglages du téléphone, autres que ceux de l'ordinateur (format de `src/library/settingsFile.ts`) : un seuil, qui
  // fait paraître le bandeau, et un nom du profil, qui passe sans question (lot 361).
  mkdirSync(join(racineDe(tel), 'reglages'), { recursive: true });
  writeFileSync(join(racineDe(tel), 'reglages', 'telephone.json'), `${JSON.stringify({
    format: 'tracker-reglages', version: 2, savedAt: Date.UTC(2026, 10, 1), device: { id: 'telephone-essai', name: 'Téléphone' },
    values: { 'tracker.sportSettings': { thresholds: { wingfoil: 7 }, presetsVersion: 5 }, 'tracker.runnerProfile': { me: { name: 'Banc' } } },
  }, null, 2)}\n`);
  const surTel = gpxDe(racineDe(tel));
  console.log(`téléphone factice : ${surTel.join(' ; ')}`);
  const SOUS_TITRE = SANSFIL ? "Téléphone d'essai · par le Wi-Fi" : "Téléphone d'essai · par le câble";
  const marqueurTel = () => { try { return JSON.parse(readFileSync(join(racineDe(tel), 'tracker.json'), 'utf8')); } catch { return null; } };

  // ---------- fermeture pendant un échange (lot 341) ----------
  // Chaque listage du téléphone attend 1,8 s : l'échange, qui en fait plusieurs, dure assez pour y fermer la fenêtre.
  console.log("\n== 341. La croix pendant une synchronisation : la question, « Rester » ne coupe rien");
  const telCroix = telephone('telephone-croix', MP);
  const memoireCroix = dossier('croix-memoire');
  const profilCroix = dossier('croix-profil');
  await avecProgramme(profilCroix, memoireCroix, { TRACKER_BANC_TELEPHONE: telCroix, TRACKER_BANC_QUITTER: 'non', TRACKER_BANC_TELEPHONE_LENTEUR_MS: '1800' }, '341', async (b, p) => {
    await reglages(b);
    /** Paragraphes de la fenêtre pendant l'échange. */
    const pendant = (phrase) => b.waitFor(`[...document.querySelectorAll('${FENETRE} .phone-sync__body > p')].some((x) => x.textContent.trim() === ${JSON.stringify(phrase)})`, { timeout: 20000, label: phrase }).catch(() => false);
    check('341. clic sur « Synchroniser avec le téléphone »', (await b.click(BOUTON)) === 'ok');
    await b.waitFor(`/Comparaison des deux appareils/.test(document.querySelector('${FENETRE}')?.textContent ?? '')`, { timeout: 10000, label: 'comparaison' });
    const LAISSEZ = "Laissez le téléphone sur Tracker, sans le verrouiller : son écran reste allumé jusqu'à la fin.";
    if (SANSFIL) {
      check('369. par le Wi-Fi, la fenêtre dit de laisser le téléphone sur Tracker', Boolean(await pendant(LAISSEZ)));      check('369. le téléphone est averti de la synchronisation en cours', fauxParProfil.get(profilCroix)?.faux.synchro === true, String(fauxParProfil.get(profilCroix)?.faux.synchro));
    }
    spawnSync('taskkill', ['/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
    await b.waitFor(() => p.journal.some((l) => /fermeture pendant un échange \(synchronisation\) : rester/.test(l)), { timeout: 5000, label: 'question de fermeture' }).catch(() => null);
    check('341. la question dit la synchronisation en cours (rester)', p.journal.some((l) => /fermeture pendant un échange \(synchronisation\) : rester/.test(l)), p.journal.slice(-5).join(' | '));
    check('368. la première synchronisation est dite pendant l’échange, rien n’est supprimé', Boolean(await pendant("Première synchronisation : chaque appareil reçoit ce qui lui manque. Rien n'est supprimé.")));
    if (!SANSFIL) check('369. par le câble, rien n’est dit de l’écran du téléphone', !(await b.evaluate(`(document.querySelector('${FENETRE}')?.textContent ?? '').includes(${JSON.stringify(LAISSEZ)})`)));
    const r = await attendre(b, '341. compte rendu');
    check('341. la fenêtre est restée, le programme tourne encore', vivant(p.child.pid));
    check('341. la synchronisation est allée au bout : « Synchronisation terminée », trois sessions reçues', r?.titre === 'Synchronisation terminée' && gpxDe(memoireCroix).length === 3, r?.titre);
    if (SANSFIL) check('369. la fin est annoncée au téléphone', Boolean(await b.waitFor(() => fauxParProfil.get(profilCroix)?.faux.synchro === false, { timeout: 5000, label: 'fin annoncée' }).catch(() => false)));
    await fermerFenetre(b);
    // Plus rien en cours : la fermeture qui suit (`fermer`) ne doit plus rien demander.
    await b.settle({ max: 1500, label: 'mémoire relâchée' });
  });

  // ---------- a, b, c ----------
  console.log('\n== a, b, c. Première synchronisation, une suppression sans question, puis le garde-fou');
  /** La corbeille factice : jamais celle de Windows en mode d'essai (`corbeilleDepuisEnvironnement`, `bureau/copieSecurite.ts`). */
  const CORBEILLE = dossier('corbeille-factice');
  await avecProgramme(PC, MC, { TRACKER_BANC_TELEPHONE: tel, TRACKER_BANC_CORBEILLE: CORBEILLE }, 'a, b, c', async (b) => {
    await reglages(b);
    const libelle = await b.evaluate(`document.querySelector(${JSON.stringify(BOUTON)})?.textContent.trim() ?? null`);
    check('a. le bouton « Synchroniser avec le téléphone » est dans Réglages › Mémoire', libelle === 'Synchroniser avec le téléphone', libelle);
    const barre = await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(BARRE_HAUT)})].map((x) => x.textContent.trim())`);
    check('257. la barre du haut montre « Itinéraires » puis « Synchroniser », plus « Enregistrer »', JSON.stringify(barre) === JSON.stringify(['Itinéraires', 'Synchroniser']), JSON.stringify(barre));
    check('a. « Récupérer les sessions du téléphone » n’existe plus', !(await b.evaluate(`document.body.textContent.includes('Récupérer les sessions du téléphone')`)));
    const copies = join(PC, 'Documents-essai', 'Tracker-copies');
    const interrompues = ['2026-12-27 10-00-00 incomplète', '2026-12-27 10-05-00 incomplète', '2026-12-27 10-05-00 (2) incomplète'];
    for (const nom of interrompues) poserInterrompue(copies, nom);
    // Ce qui n'en est pas une : une copie terminée, et un dossier au nom proche qui porte autre chose.
    poserInterrompue(copies, '2026-12-26 09-00-00');
    poserInterrompue(copies, 'photos incomplète');
    const copiesAvant = readdirSync(copies);
    let r = await synchroniser(b, 'a');
    check(SANSFIL ? 'a. le sous-titre dit le téléphone et le Wi-Fi' : 'a. le sous-titre dit le téléphone et le câble', r?.sousTitre === SOUS_TITRE, r?.sousTitre);
    check('a. un seul clic, sans écran de départ : titre « Synchronisation terminée »', r?.titre === 'Synchronisation terminée', r?.titre);
    check('a. lignes « Reçu du téléphone : 3 sessions » et « Envoyé au téléphone : 4 sessions »',
      (r?.lignes ?? []).includes('Reçu du téléphone : 3 sessions') && (r?.lignes ?? []).includes('Envoyé au téléphone : 4 sessions'), JSON.stringify(r?.lignes));
    check('a. « Première synchronisation : rien n’a été supprimé. », et aucune copie annoncée : rien n’a été remplacé', (r?.phrases ?? []).join('|') === "Première synchronisation : rien n'a été supprimé." && r?.dossier === null, `${JSON.stringify(r?.phrases)} ${r?.dossier}`);
    check('a. plus de « touchez Mettre à jour » : le téléphone se met à jour seul', !JSON.stringify(r).includes('Mettre à jour'), JSON.stringify(r?.phrases));
    check('a. un seul bouton, « Fermer »', r?.boutons?.join('/') === 'Fermer', r?.boutons?.join('/'));
    check('a. rien n’a été gardé : aucun dossier de plus dans celui des copies, ni dans le profil', readdirSync(copies).join('|') === copiesAvant.join('|') && !existsSync(join(PC, 'copies')), readdirSync(copies).join(' | '));

    // Les copies interrompues d'une version précédente, dites par le compte rendu d'une synchronisation réussie.
    const dite = await b.waitFor(ligneInterrompues(FENETRE), { timeout: 5000, label: 'copies interrompues dites' });
    check('a. « 3 copies interrompues occupent moins d’un Mo. Elles ne servent plus. »', dite === "3 copies interrompues occupent moins d'un Mo. Elles ne servent plus.", String(dite));
    let demande = await demanderCorbeille(b, FENETRE);
    check('a. la confirmation dit que ce ne sont que des copies : « Annuler » / « Confirmer »', demande?.boutons === 'Annuler/Confirmer' && /^Mettre ces 3 copies interrompues à la corbeille de Windows \?.*fichiers d'origine ne sont pas touchés/.test(demande?.phrase ?? ''), JSON.stringify(demande));
    check('a. « Annuler »', (await repondreConfirmation(b, 'Annuler')) === 'ok');
    check('a. « Annuler » ne touche à rien, la fenêtre de synchronisation reste', readdirSync(copies).join('|') === copiesAvant.join('|') && (await releve(b))?.titre === 'Synchronisation terminée');
    demande = await demanderCorbeille(b, FENETRE);
    check('a. « Confirmer »', demande !== null && (await repondreConfirmation(b, 'Confirmer')) === 'ok');
    check('a. la ligne disparaît une fois les copies parties', Boolean(await b.waitFor(`(${ligneInterrompues(FENETRE)}) === null`, { timeout: 8000, label: 'copies parties' }).catch(() => false)));
    check('a. les trois copies interrompues, et elles seules, sont à la corbeille (factice)', readdirSync(CORBEILLE).sort().join('|') === [...interrompues].sort().join('|')
      && readdirSync(copies).sort().join('|') === ['2026-12-26 09-00-00', 'photos incomplète'].join('|'), `${readdirSync(CORBEILLE).join(' | ')} ; reste ${readdirSync(copies).join(' | ')}`);
    await ecrituresFinies(b, [MC, tel], 1500, 'a. après la synchronisation');
    check('a. sept sessions entières sur l’ordinateur', gpxDe(MC).length === 7 && entieres(MC), arbre(join(MC, 'sessions')).join(' | '));
    check('a. les réglages du téléphone sont recopiés sur l’ordinateur, sans être pris', existsSync(join(MC, 'reglages', 'telephone.json')));
    check('a. sept sessions entières sur le téléphone', gpxDe(racineDe(tel)).length === 7 && entieres(racineDe(tel)), arbre(racineDe(tel)).join(' | '));
    verifierTraceMontre('a');
    check('a. aucun temporaire d’aucun côté', temporaires(MC).length + temporaires(tel).length === 0, [...temporaires(MC), ...temporaires(tel)].join(','));
    check('a. le téléphone est averti : l’instant de la synchronisation dans son marqueur', typeof marqueurTel()?.synchro === 'number', JSON.stringify(marqueurTel()));
    await fermerFenetre(b);

    // Réglages du téléphone : proposés, jamais imposés (lot 242-3).
    const bandeau = await b.waitFor(`[...document.querySelectorAll('.ui-alert')].find((x) => x.textContent.includes('sont différents de ceux de cet ordinateur'))?.textContent.trim().replace(/\\s+/g, ' ') ?? null`, { timeout: 8000, label: 'bandeau des réglages' });
    check('a. le bandeau propose les réglages du téléphone : « Les réglages de « Téléphone » sont différents de ceux de cet ordinateur. »',
      typeof bandeau === 'string' && bandeau.startsWith('Les réglages de « Téléphone » sont différents de ceux de cet ordinateur.'), String(bandeau));
    const boutonsBandeau = await b.evaluate(`[...([...document.querySelectorAll('.ui-alert')].find((x) => x.textContent.includes('sont différents de ceux de cet ordinateur'))?.querySelectorAll('button') ?? [])].map((x) => x.textContent.trim()).join('/')`);
    check('a. deux réponses : « Garder les miens » / « Prendre ceux de « Téléphone » »', boutonsBandeau === 'Garder les miens/Prendre ceux de « Téléphone »', String(boutonsBandeau));
    check('a. le nom du profil du téléphone est passé sans question (lot 361)', (await b.evaluate(`JSON.parse(localStorage.getItem('tracker.runnerProfile') ?? '{}').me?.name ?? null`)) === 'Banc');
    /** Seuil de wing rangé sur l'ordinateur : le réglage que le bandeau propose. */
    const seuil = () => b.evaluate(`JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}').thresholds?.wingfoil ?? null`);
    const seuilAvant = await seuil();
    check('a. le seuil du téléphone n’est pas pris de lui-même', seuilAvant !== 7, String(seuilAvant));
    check('a. clic sur « Prendre ceux de « Téléphone » »', (await b.clickText('Prendre ceux de « Téléphone »', '.ui-alert button')) === 'ok');
    const confirmation = await b.waitFor(`document.querySelector('.ui-dialog[aria-label^="Prendre les réglages"]') ? [...document.querySelectorAll('.ui-dialog[aria-label^="Prendre les réglages"] button')].map((x) => x.textContent.trim()).join('/') : null`, { timeout: 5000, label: 'fenêtre de confirmation' });
    check('a. une fenêtre de l’application demande confirmation : « Annuler » / « Remplacer » (pas de boîte du navigateur)', confirmation === '×/Annuler/Remplacer', String(confirmation));
    check('a. clic sur « Annuler »', (await b.clickText('Annuler', '.ui-dialog[aria-label^="Prendre les réglages"] button')) === 'ok');
    await b.waitFor(`!document.querySelector('.ui-dialog[aria-label^="Prendre les réglages"]')`, { timeout: 3000, label: 'confirmation fermée' });
    check('a. « Annuler » : rien de pris, le bandeau reste', (await seuil()) === seuilAvant
      && (await b.evaluate(`[...document.querySelectorAll('.ui-alert')].some((x) => x.textContent.includes('sont différents de ceux de cet ordinateur'))`)));
    check('a. clic sur « Garder les miens »', (await b.clickText('Garder les miens', '.ui-alert button')) === 'ok');
    check('a. « Garder les miens » : le bandeau disparaît, les réglages restent les siens',
      Boolean(await b.waitFor(`![...document.querySelectorAll('.ui-alert')].some((x) => x.textContent.includes('sont différents de ceux de cet ordinateur'))`, { timeout: 3000, label: 'bandeau retiré' }))
      && (await seuil()) === seuilAvant);

    // b
    supprimerSurTelephone(tel, surTel[0]);
    // Lot 257 : cette synchronisation part de la barre du haut, sur une autre page que Réglages.
    await b.go('/statistiques', 5000);
    await b.waitFor(`Boolean(document.querySelector(${JSON.stringify(BOUTON_HAUT)}))`, { timeout: 10000, label: 'Synchroniser en haut' });
    const barreStat = await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(BARRE_HAUT)})].map((x) => x.textContent.trim())`);
    check('257. sur Statistiques aussi, « Itinéraires » puis « Synchroniser », plus « Enregistrer »', JSON.stringify(barreStat) === JSON.stringify(['Itinéraires', 'Synchroniser']), JSON.stringify(barreStat));
    check('257. b. clic sur « Synchroniser » dans la barre du haut', (await b.click(BOUTON_HAUT)) === 'ok');
    r = await attendre(b, 'b');
    check('257. b. la fenêtre s’ouvre par-dessus Statistiques, une seule',
      (await b.evaluate(`location.pathname === '/statistiques' && document.querySelectorAll(${JSON.stringify(FENETRE)}).length === 1 && Boolean(document.querySelector('.stats-page'))`)) === true,
      String(await b.evaluate(`location.pathname + ' ; ' + document.querySelectorAll(${JSON.stringify(FENETRE)}).length + ' fenêtre(s)'`)));
    check('b. un clic, aucune question : le compte rendu tout de suite', !question(r) && r?.titre === 'Synchronisation terminée', `${r?.titre} ${r?.boutons?.join('/')}`);
    check('b. ligne « Supprimé : 1 session supprimée sur le téléphone : … corbeille des deux appareils… »',
      (r?.lignes ?? []).includes('Supprimé : 1 session supprimée sur le téléphone : elle est dans la corbeille des deux appareils pour 30 jours'), JSON.stringify(r?.lignes));
    await ecrituresFinies(b, [MC, tel], 1500, 'b. après la synchronisation');
    check('b. six sessions sur l’ordinateur, une dans sa corbeille', gpxDe(MC).length === 6 && corbeilleDe(MC).filter((e) => e.kind === 'session').length === 1, `${gpxDe(MC).length} ; ${JSON.stringify(corbeilleDe(MC).map((e) => e.main))}`);
    await fermerFenetre(b);
    await reglages(b); // le bandeau des réglages se lit dans Réglages, et c repart de son bouton
    check('b. après une synchronisation de plus, le bandeau des réglages ne revient pas', !(await b.evaluate(`[...document.querySelectorAll('.ui-alert')].some((x) => x.textContent.includes('sont différents de ceux de cet ordinateur'))`)));

    // c
    const avantGardeFou = gpxDe(MC);
    supprimerSurTelephone(tel, surTel[1]);
    supprimerSurTelephone(tel, surTel[2]);
    r = await synchroniser(b, 'c');
    check('c. le garde-fou pose sa question : « Beaucoup de suppressions d’un coup »', r?.titre === "Beaucoup de suppressions d'un coup", r?.titre);
    check('c. rangée par appareil : « Sur le téléphone : 2 sessions supprimées »', (r?.lignes ?? []).join('|') === 'Sur le téléphone : 2 sessions supprimées', JSON.stringify(r?.lignes));
    check('c. deux réponses : « Tout garder » / « Supprimer des deux côtés »', r?.boutons?.join('/') === 'Tout garder/Supprimer des deux côtés', r?.boutons?.join('/'));
    check('c. rien n’est retiré de l’ordinateur avant la réponse', gpxDe(MC).join() === avantGardeFou.join() && corbeilleDe(MC).length === 1);
    check('257. c. clic sur « Synchroniser » de la barre du haut pendant la question', (await b.click(BOUTON_HAUT)) === 'ok');
    await b.settle({ max: 300, label: 'c. second clic' });
    const apres = await releve(b);
    check('257. c. toujours une seule fenêtre, la même question, rien de relancé',
      (await b.evaluate(`document.querySelectorAll(${JSON.stringify(FENETRE)}).length`)) === 1 && apres?.titre === r?.titre && apres?.boutons?.join('/') === r?.boutons?.join('/')
        && gpxDe(MC).join() === avantGardeFou.join(), `${apres?.titre} ; ${apres?.boutons?.join('/')}`);
    r = await repondre(b, 'Tout garder', 'c. « Tout garder »');
    check('c. « Tout garder » : ligne « Gardé : 2 sessions gardées : remises là où elles manquaient »', (r?.lignes ?? []).includes('Gardé : 2 sessions gardées : remises là où elles manquaient'), JSON.stringify(r?.lignes));
    await ecrituresFinies(b, [MC, tel], 1500, 'c. après « Tout garder »');
    check('c. les deux sessions sont de nouveau entières sur le téléphone, rien n’est retiré de l’ordinateur', gpxDe(racineDe(tel)).includes(surTel[1]) && gpxDe(racineDe(tel)).includes(surTel[2]) && entieres(racineDe(tel)) && gpxDe(MC).length === 6, arbre(join(racineDe(tel), 'sessions')).join(' | '));
    await fermerFenetre(b);
    r = await synchroniser(b, 'c, passage suivant');
    check('c. au passage suivant, la question ne revient pas : « Tout est à jour »', !question(r) && r?.titre === 'Tout est à jour', `${r?.titre} ${r?.boutons?.join('/')}`);
    await fermerFenetre(b);
    supprimerSurTelephone(tel, surTel[1]);
    supprimerSurTelephone(tel, surTel[2]);
    r = await synchroniser(b, 'c, de nouveau supprimées');
    check('c. la question revient pour ces suppressions neuves', question(r) && r?.titre === "Beaucoup de suppressions d'un coup", r?.titre);
    r = await repondre(b, 'Supprimer des deux côtés', 'c. retraits confirmés');
    check('c. « Synchronisation terminée »', r?.titre === 'Synchronisation terminée', r?.titre);
    check('c. ligne « Supprimé : 2 sessions supprimées sur le téléphone… »', (r?.lignes ?? []).some((l) => l.startsWith('Supprimé : 2 sessions supprimées sur le téléphone')), JSON.stringify(r?.lignes));
    await ecrituresFinies(b, [MC, tel], 1500, 'c. après les retraits');
    check('c. quatre sessions sur l’ordinateur, trois dans sa corbeille', gpxDe(MC).length === 4 && corbeilleDe(MC).filter((e) => e.kind === 'session').length === 3, `${gpxDe(MC).length} ; ${JSON.stringify(corbeilleDe(MC).map((e) => e.main))}`);
    await fermerFenetre(b);
  });

  // ---------- d ----------
  console.log('\n== d. Listage partiel du téléphone en cours de route, puis « Recommencer »');
  for (const n of readdirSync(join(MX, 'sessions'))) if (/\.(gpx|json)$/.test(n)) copyFileSync(join(MX, 'sessions', n), join(MC, 'sessions', n));
  // Par le Wi-Fi, d n'est pas rejoué (panne du listage du câble) : la sixième session est posée sur le téléphone comme d
  // l'y aurait mise, pour que f, g et h comptent les mêmes sessions (le garde-fou compte le quart d'un appareil).
  if (SANSFIL) {
    console.log('(--sansfil : d parle du câble, non rejoué ; la sixième session posée sur le téléphone comme il l\'aurait fait)');
    for (const n of readdirSync(join(MX, 'sessions'))) if (/\.(gpx|json)$/.test(n)) copyFileSync(join(MX, 'sessions', n), join(racineDe(tel), 'sessions', n));
  } else await avecProgramme(PC, MC, { TRACKER_BANC_TELEPHONE: tel, TRACKER_BANC_TELEPHONE_PANNE: 'listage' }, 'd', async (b) => {
    await reglages(b);
    let r = await synchroniser(b, 'd');
    check('d. « Synchronisation arrêtée »', r?.titre === 'Synchronisation arrêtée', r?.titre);
    const arret = (r?.notes ?? []).find((n) => /Ce qui est fait est gardé/.test(n.texte));
    check('d. l’arrêt est dit, ce qui est fait est gardé, le listage incomplet en détail', arret !== undefined && /Listage du téléphone incomplet/.test(arret.detail ?? ''), JSON.stringify(r?.notes));
    check('d. « Recommencer » offert', (r?.boutons ?? []).join('/') === 'Recommencer/Fermer', r?.boutons?.join('/'));
    check('d. le témoin de la synchronisation coupée est resté', existsSync(join(MC, 'synchro', 'en-cours.json')));
    r = await repondre(b, 'Recommencer', 'd. après « Recommencer »');
    check('d. « Synchronisation terminée » à la reprise', r?.titre === 'Synchronisation terminée', r?.titre);
    check('d. la reprise dit avoir terminé la synchronisation coupée', (r?.phrases ?? []).includes("La synchronisation précédente s'était arrêtée en route : elle vient d'être terminée."), JSON.stringify(r?.phrases));
    check('d. le témoin est retiré', !existsSync(join(MC, 'synchro', 'en-cours.json')));
    check('d. la sixième session est entière sur le téléphone', gpxDe(racineDe(tel)).length === 5 && entieres(racineDe(tel)), arbre(racineDe(tel)).join(' | '));
    check('d. aucun temporaire d’aucun côté', temporaires(MC).length + temporaires(tel).length === 0);
  });

  // ---------- f, g, h, i, j ----------
  console.log('\n== f, g, h. Corbeilles jumelles : une suppression de chaque côté, puis « Restaurer » sur l’ordinateur');
  {
    const Z = gpxDe(racineDe(tel))[0];
    const Y = gpxDe(MC)[1];
    const instant = Date.now();
    const SUR_TEL = 'Supprimée sur le téléphone';
    const SUR_PC = 'Supprimée sur l’ordinateur';
    const z = mettreALaCorbeille(racineDe(tel), Z, SUR_TEL, instant - 120_000);
    const y = mettreALaCorbeille(MC, Y, SUR_PC, instant - 60_000);
    const indexTel = join(racineDe(tel), 'corbeille', 'corbeille.json');
    const indexTelAvant = readFileSync(indexTel, 'utf8');
    // Le fichier d'état d'essai : vide, le téléphone répond comme d'ordinaire (cas i).
    const etat = join(RACINE, 'etat-telephone.txt');
    writeFileSync(etat, '');
    console.log(`supprimée sur le téléphone : ${Z} ; sur l'ordinateur : ${Y}`);
    await avecProgramme(PC, MC, { TRACKER_BANC_TELEPHONE: tel, TRACKER_BANC_TELEPHONE_ETAT_FICHIER: etat }, 'f, g, h, i', async (b, p) => {
      await reglages(b);
      let r = await synchroniser(b, 'f, g');
      check('f, g. un clic, aucune question : « Synchronisation terminée »', !question(r) && r?.titre === 'Synchronisation terminée', `${r?.titre} ${r?.boutons?.join('/')}`);
      check('f. ligne « Supprimé : 1 session supprimée sur le téléphone… »', (r?.lignes ?? []).some((l) => l.startsWith('Supprimé : 1 session supprimée sur le téléphone')), JSON.stringify(r?.lignes));
      check('g. ligne « … supprimée sur l’ordinateur, retirée du téléphone : elle est dans la corbeille des deux appareils pour 30 jours »',
        (r?.lignes ?? []).includes("Supprimé : 1 session supprimée sur l'ordinateur, retirée du téléphone : elle est dans la corbeille des deux appareils pour 30 jours"), JSON.stringify(r?.lignes));
      await ecrituresFinies(b, [MC, tel], 1500, 'f, g. après la synchronisation');
      check('f. la session supprimée sur le téléphone est dans la corbeille de l’ordinateur', !gpxDe(MC).includes(Z) && corbeilleDe(MC).some((e) => e.kind === 'session' && e.startMs === z.startMs), JSON.stringify(corbeilleDe(MC).map((e) => e.main)));
      check('f, g. l’index de la corbeille du téléphone n’est pas touché par l’ordinateur', readFileSync(indexTel, 'utf8') === indexTelAvant);
      const corbeilleTel = join(racineDe(tel), 'corbeille');
      const depots = readdirSync(corbeilleTel).filter((n) => n.endsWith(`-${y.startMs}`));
      const depot = depots.length === 1 ? join(corbeilleTel, depots[0]) : null;
      check('g. un dépôt dans Documents/Tracker/corbeille/ du faux téléphone : depose.json, GPX et fiche',
        depot !== null && ['depose.json', Y, Y.replace(/\.gpx$/, '.json')].every((n) => existsSync(join(depot, n))), arbre(corbeilleTel).join(' | '));
      if (depot !== null) {
        const depose = JSON.parse(readFileSync(join(depot, 'depose.json'), 'utf8'));
        check('g. depose.json dit la session, l’ordinateur et ses fichiers', depose.format === 'tracker-depot' && depose.origine === 'ordinateur' && depose.kind === 'session' && depose.startMs === y.startMs && depose.files.length === 2, JSON.stringify(depose));
      }
      check('g. la session n’est plus dans sessions/ du téléphone', !gpxDe(racineDe(tel)).includes(Y));
      check('g. plus rien dans Documents/Tracker-corbeille', !existsSync(join(tel, 'Documents', 'Tracker-corbeille')));
      check('f, g. aucun temporaire d’aucun côté', temporaires(MC).length + temporaires(tel).length === 0, [...temporaires(MC), ...temporaires(tel)].join(','));
      await fermerFenetre(b);

      // h
      // Comme memoire-disque.mjs : la carte Mémoire dépliée (repliée, elle ne montre que sa ligne d'état et la
      // synchronisation), puis la ligne « Corbeille : … » dépliée par la page elle-même.
      const ouverte = `/Emplacement : .*, sur ce PC\\./.test(document.body.innerText)`;
      if (!(await b.evaluate(ouverte))) await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Mémoire')`);
      await b.waitFor(ouverte, { timeout: 8000, label: 'carte Mémoire dépliée' });
      // « Choisir un autre dossier » des copies, puis renoncer (sans `TRACKER_BANC_COPIES`, la fenêtre d'essai renonce).
      const cheminCopies = `document.querySelector('.safety-folder__path')?.textContent.trim() ?? null`;
      const copiesAvant = await b.waitFor(cheminCopies, { timeout: 5000, label: 'dossier des copies dans Réglages' });
      check('h. clic sur « Choisir un autre dossier » des copies de sécurité', (await b.evaluate(`(() => {
        const x = [...document.querySelector('.safety-folder__path').parentElement.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Choisir un autre dossier');
        if (!x) return 'absent'; x.click(); return 'ok';
      })()`)) === 'ok');
      check('h. la fenêtre de choix est demandée à la coquille, sans chemin dans sa sortie', Boolean(await b.waitFor(() => p.journal.some((l) => l.includes('choix du dossier des copies : renoncé')), { timeout: 8000, label: 'choix renoncé' })));
      check('h. renoncé : le même dossier, rien de retenu dans le profil', (await b.evaluate(cheminCopies)) === copiesAvant && !existsSync(join(PC, 'copies.json')));
      // Depuis le lot 268, la corbeille est une section de Réglages à elle, sa liste toujours dépliée : l'ouvrir.
      if (!(await b.evaluate(`Boolean(document.querySelector('.trash-zone'))`))) await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Corbeille')`);
      check('h. la corbeille de l’ordinateur se déplie sur la session supprimée sur l’ordinateur', Boolean(await b.waitFor(`[...document.querySelectorAll('.trash-zone__name')].some((x) => x.textContent.trim() === ${JSON.stringify(SUR_PC)})`, { timeout: 5000, label: 'ligne de la corbeille' })),
        String(await b.evaluate(`document.querySelector('.trash-zone')?.innerText ?? 'pas de corbeille'`)));
      check('h. « Restaurer » sur la session supprimée sur l’ordinateur', (await restaurer(b, SUR_PC)) === 'ok');
      await b.waitFor(`[...document.querySelectorAll('.trash-zone__text')].some((p) => p.textContent.includes('est revenue dans la mémoire'))`, { timeout: 15000, label: 'restauration' });
      await ecrituresFinies(b, [MC], 1500, 'h. après « Restaurer »');
      check('h. la session est revenue sur l’ordinateur, et a quitté sa corbeille', gpxDe(MC).includes(Y) && !corbeilleDe(MC).some((e) => e.startMs === y.startMs), gpxDe(MC).join(' ; '));
      r = await synchroniser(b, 'h');
      check('h. un clic, aucune question : « Synchronisation terminée »', !question(r) && r?.titre === 'Synchronisation terminée', `${r?.titre} ${r?.boutons?.join('/')}`);
      check('h. ligne « Restauré : 1 session sortie de la corbeille : renvoyée au téléphone »', (r?.lignes ?? []).includes('Restauré : 1 session sortie de la corbeille : renvoyée au téléphone'), JSON.stringify(r?.lignes));
      await ecrituresFinies(b, [MC, tel], 1500, 'h. après la synchronisation');
      check('h. la session revient sur le téléphone, entière', gpxDe(racineDe(tel)).includes(Y) && entieres(racineDe(tel)), arbre(join(racineDe(tel), 'sessions')).join(' | '));
      verifierTraceMontre('h');
      check('h. aucun temporaire d’aucun côté', temporaires(MC).length + temporaires(tel).length === 0);
      await fermerFenetre(b);

      // i
      if (SANSFIL) { console.log('(--sansfil : i parle du câble, non rejoué)'); return; }
      console.log('\n== i. Téléphone pas prêt : la fenêtre attend, puis part seule');
      writeFileSync(etat, 'absent');
      // Une session neuve sur l'ordinateur, que le téléphone attend.
      for (const n of readdirSync(join(MN, 'sessions'))) if (/\.(gpx|json)$/.test(n)) copyFileSync(join(MN, 'sessions', n), join(MC, 'sessions', n));
      const avantAttente = empreinte(tel);
      r = await synchroniser(b, 'i. attente');
      // Depuis le lot 250-6 (sans-fil) : câble absent et aucun téléphone relié par le Wi-Fi, la fenêtre dit « Aucun
      // téléphone relié » et mène à la liaison par le code ; elle relève toujours le câble, et part seule à son arrivée.
      check('i. câble absent, aucun téléphone relié par le Wi-Fi : « Aucun téléphone relié », sans rien synchroniser', r?.titre === 'Aucun téléphone relié' && empreinte(tel) === avantAttente, r?.titre);
      check('i. le câble n’y est pas dit comme une chose à faire (ni câble, ni débogage USB)', !/câble|[dD]ébogage/.test(JSON.stringify([r?.phrases, r?.etapes])), JSON.stringify(r?.phrases));
      check('i. « Fermer » et « Relier mon téléphone »', r?.boutons?.join('/') === 'Fermer/Relier mon téléphone', `${JSON.stringify(r?.phrases)} ${r?.boutons?.join('/')}`);
      writeFileSync(etat, 'autorisation');
      check('i. un téléphone branché qui demande l’autorisation est dit, relu sans relancer', Boolean(await b.waitFor(`/demande une autorisation/.test(document.querySelector(${JSON.stringify(FENETRE)})?.textContent ?? '')`, { timeout: 8000, label: 'autorisation dite' })));
      await marquer(b);
      writeFileSync(etat, '');
      r = await attendre(b, 'i. départ seul');
      check('i. le téléphone là, la synchronisation part seule : « Synchronisation terminée »', r?.titre === 'Synchronisation terminée', r?.titre);
      check('i. ligne « Envoyé au téléphone : 1 session »', (r?.lignes ?? []).includes('Envoyé au téléphone : 1 session'), JSON.stringify(r?.lignes));
      await ecrituresFinies(b, [MC, tel], 1500, 'i. après la synchronisation');
      check('i. la session revient sur le téléphone, entière', gpxDe(racineDe(tel)).length === gpxDe(MC).length && entieres(racineDe(tel)), arbre(join(racineDe(tel), 'sessions')).join(' | '));
      await fermerFenetre(b);
    });

    // j
    console.log(SANSFIL ? '\n(--sansfil : j relève les états du câble, non rejoué)' : '\n== j. Journal daté du programme');
    const journal = existsSync(join(PC, 'journal.txt')) ? readFileSync(join(PC, 'journal.txt'), 'utf8') : '';
    if (!SANSFIL) check('j. journal.txt écrit dans le profil du programme', journal.length > 0);
    if (!SANSFIL) check('j. il note les étapes de la fenêtre', ['page : Synchroniser : recherche du téléphone', 'page : Synchroniser : compte rendu', 'page : Synchroniser : question posée', 'page : Synchroniser : attente (téléphone absent)', "page : Synchroniser : fin de l'attente, reprise"].every((l) => journal.includes(l)), journal.split('\n').filter((l) => l.includes('page :')).slice(0, 12).join(' | '));
    if (!SANSFIL) check('j. il note les états lus du téléphone qui changent', journal.includes('état du téléphone : prêt') && journal.includes('état du téléphone : absent'));
    if (!SANSFIL) check('j. ni nom de téléphone ni chemin du poste', !journal.includes("Téléphone d'essai") && !journal.toLowerCase().includes(RACINE.toLowerCase()) && !/[A-Za-z]:\\/.test(journal));
    if (!SANSFIL) check('j. chaque ligne est datée', journal.trim().split('\n').every((l) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} /.test(l)));
  }

  // ---------- e ----------
  console.log('\n== e. Première synchronisation qui remplace des fiches, dossier des copies impossible');
  {
    const P2 = dossier('e-profil');
    const M2 = dossier('e-memoire');
    const tel2 = telephone('e-telephone', MX);
    // La même session des deux côtés : un nom saisi sur l'ordinateur, un commentaire sur le téléphone.
    cpSync(MX, M2, { recursive: true });
    const [fiche] = fichesDe(M2);
    const ficheDe = (memoire) => join(memoire, 'sessions', fiche);
    const saisir = (memoire, patch) => writeFileSync(ficheDe(memoire), `${JSON.stringify({ ...JSON.parse(readFileSync(ficheDe(memoire), 'utf8')), ...patch }, null, 2)}\n`);
    saisir(M2, { name: 'Nommée ici' });
    saisir(racineDe(tel2), { notes: { comment: 'Commentée là' } });
    const documents = dossier('e-documents');
    writeFileSync(join(documents, 'Tracker-copies'), 'un fichier qui prend la place du dossier des copies');
    // La réponse de la fenêtre « Choisir un autre dossier » en mode d'essai (`TRACKER_BANC_COPIES`) : un dossier que porte
    // déjà une copie interrompue.
    const choisi = join(RACINE, 'e-copies-choisies');
    poserInterrompue(choisi, '2026-12-27 11-00-00 incomplète');
    const corbeille = dossier('e-corbeille');
    await avecProgramme(P2, M2, { TRACKER_BANC_TELEPHONE: tel2, TRACKER_DOCUMENTS: documents, TRACKER_BANC_COPIES: choisi, TRACKER_BANC_CORBEILLE: corbeille }, 'e', async (b, p) => {
      await reglages(b);
      await ecrituresFinies(b, [M2, tel2], 1500, 'e. avant la synchronisation');
      const avant = { ordinateur: readFileSync(ficheDe(M2)), telephone: readFileSync(ficheDe(racineDe(tel2))) };
      const r = await synchroniser(b, 'e');
      check('e. la synchronisation se fait, sans écran ni refus : « Synchronisation terminée »', r?.titre === 'Synchronisation terminée' && r?.boutons?.join('/') === 'Fermer', `${r?.titre} ${r?.boutons?.join('/')} ${JSON.stringify(r?.notes)}`);
      const fondue = (memoire) => { const f = JSON.parse(readFileSync(ficheDe(memoire), 'utf8')); return `${f.name} / ${f.notes?.comment}`; };
      check('e. les deux fiches sont fondues : le nom et le commentaire des deux côtés', fondue(M2) === 'Nommée ici / Commentée là' && fondue(racineDe(tel2)) === fondue(M2), `${fondue(M2)} ; ${fondue(racineDe(tel2))}`);
      const secours = join(P2, 'copies');
      const gardes = existsSync(secours) ? readdirSync(secours) : [];
      check('e. un dossier daté dans le profil, jamais dit « incomplète »', gardes.length === 1 && /^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d$/.test(gardes[0]), gardes.join(','));
      const gardees = gardes.length === 1 ? arbre(join(secours, gardes[0])) : [];
      check('e. l’ancienne version de chaque fiche remplacée y est, et rien d’autre', gardees.join('|') === [`ordinateur/sessions/${fiche}`, `telephone/sessions/${fiche}`].join('|'), gardees.join(' | '));
      if (gardees.length === 2) check('e. chacune est gardée à l’octet', ['ordinateur', 'telephone'].every((cote) => readFileSync(join(secours, gardes[0], cote, 'sessions', fiche)).equals(avant[cote])));
      check('e. le fichier qui prend la place du dossier des copies n’est pas touché', statSync(join(documents, 'Tracker-copies')).isFile());
      check('e. le compte rendu : « Anciennes versions des fichiers remplacés : »', (r?.phrases ?? []).includes('Anciennes versions des fichiers remplacés :'), JSON.stringify(r?.phrases));
      check('e. il dit où, avec « Ouvrir le dossier »', r?.dossier === join(secours, gardes[0] ?? '')
        && Boolean(await b.evaluate(`[...document.querySelectorAll('${FENETRE} .phone-sync__body button')].some((x) => x.textContent.trim() === 'Ouvrir le dossier')`)), r?.dossier);
      check('e. clic sur « Ouvrir le dossier »', (await b.clickText('Ouvrir le dossier', `${FENETRE} .phone-sync__body button`)) === 'ok');
      check('e. la coquille ouvre la copie (en mode d’essai, elle le note seulement)', Boolean(await b.waitFor(() => p.journal.some((l) => l.includes("ouverture d'un dossier des copies de sécurité")), { timeout: 5000, label: 'ouverture notée' })));
      await fermerFenetre(b);
      // Réglages › Mémoire : la carte dépliée montre le dossier des copies, qu'on change.
      const ouverte = `/Emplacement : .*, sur ce PC\\./.test(document.body.innerText)`;
      if (!(await b.evaluate(ouverte))) await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Mémoire')`);
      await b.waitFor(ouverte, { timeout: 8000, label: 'carte Mémoire dépliée' });
      const cheminCopies = `document.querySelector('.safety-folder__path')?.textContent.trim() ?? null`;
      const reglage = await b.waitFor(cheminCopies, { timeout: 5000, label: 'dossier des copies dans Réglages' });
      check('e. Réglages › Mémoire montre le dossier des copies sous Documents', reglage === join(documents, 'Tracker-copies'), String(reglage));
      // Marquée : la zone des copies se retrouve d'un relevé à l'autre.
      await b.evaluate(`(() => { document.querySelector('.safety-folder__path').parentElement.id = 'banc-copies'; return true; })()`);
      check('e. clic sur « Choisir un autre dossier »', (await b.clickText('Choisir un autre dossier', '#banc-copies button')) === 'ok');
      check('e. le dossier choisi est montré', Boolean(await b.waitFor(`(${cheminCopies}) === ${JSON.stringify(choisi)}`, { timeout: 8000, label: 'dossier choisi montré' }).catch(() => false)), String(await b.evaluate(cheminCopies)));
      let retenu = null;
      try { retenu = JSON.parse(readFileSync(join(P2, 'copies.json'), 'utf8')).dossier; } catch { /* absent */ }
      check('e. il est retenu dans le profil du programme (copies.json), pas dans la mémoire', retenu === choisi && !arbre(M2).some((c) => c.includes('copies')), String(retenu));
      const dite = await b.waitFor(ligneInterrompues('#banc-copies'), { timeout: 5000, label: 'copie interrompue dite' }).catch(() => null);
      check('e. Réglages dit la copie interrompue qu’il porte', dite === "1 copie interrompue occupe moins d'un Mo. Elle ne sert plus.", String(dite));
      check('e. elle part à la corbeille (factice) sur confirmation', (await demanderCorbeille(b, '#banc-copies')) !== null && (await repondreConfirmation(b, 'Confirmer')) === 'ok'
        && Boolean(await b.waitFor(`(${ligneInterrompues('#banc-copies')}) === null`, { timeout: 8000, label: 'copie partie' }).catch(() => false)) && readdirSync(corbeille).length === 1 && readdirSync(choisi).length === 0);
      check('e. la sortie d’essai de la coquille ne dit pas le chemin choisi', !p.journal.some((l) => l.toLowerCase().includes(choisi.toLowerCase())));
    });
    const journalE = existsSync(join(P2, 'journal.txt')) ? readFileSync(join(P2, 'journal.txt'), 'utf8') : '';
    check('e. le journal daté note le choix sans le chemin', journalE.includes('choix du dossier des copies : un dossier') && !journalE.toLowerCase().includes(RACINE.toLowerCase()), journalE.split('\n').filter((l) => l.includes('copies')).join(' | '));

    // Un dossier où rien ne s'écrit, désigné dans Réglages (lot 366) : Program Files, sa variable redirigée.
    const P3 = dossier('e2-profil');
    const M3 = dossier('e2-memoire');
    const maison3 = dossier('e2-maison');
    const documents3 = join(maison3, 'Documents');
    mkdirSync(documents3);
    writeFileSync(join(documents3, 'Tracker-copies'), 'un fichier qui prend la place du dossier des copies');
    const programmes = dossier('e2-programmes');
    const conseil = join(maison3, 'Tracker-copies');
    // `ProgramW6432` : au lancement d'un programme 64 bits, Windows refait `ProgramFiles` d'après elle.
    await avecProgramme(P3, M3, { TRACKER_DOCUMENTS: documents3, TRACKER_BANC_COPIES: programmes, ProgramW6432: programmes }, 'e bis', async (b) => {
      await reglages(b);
      await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Mémoire')`);
      await b.waitFor(`Boolean(document.querySelector('.safety-folder__path'))`, { timeout: 8000, label: 'dossier des copies dans Réglages' });
      /** Clique un bouton du réglage des copies, par son texte. */
      const cliquer = (quoi) => b.evaluate(`(() => {
        const zone = document.querySelector('.safety-folder__path').parentElement;
        const x = [...zone.querySelectorAll('button')].find((y) => y.textContent.trim() === ${JSON.stringify(quoi)});
        if (!x) return 'absent'; if (x.disabled) return 'désactivé'; x.click(); return 'ok';
      })()`);
      const phrase = `document.querySelector('.safety-folder__path').parentElement.querySelector('p[role=status]')?.textContent.trim() ?? null`;
      check('e bis. clic sur « Choisir un autre dossier »', (await cliquer('Choisir un autre dossier')) === 'ok');
      const dit = await b.waitFor(phrase, { timeout: 8000, label: 'refus du dossier des copies' });
      check('e bis. le refus dit pourquoi et conseille un dossier', dit === `Tracker ne peut rien enregistrer dans ${programmes} : Windows réserve ce dossier aux programmes. Dossier conseillé : ${conseil}.`, String(dit));
      check('e bis. rien de créé, rien de retenu', readdirSync(programmes).length === 0 && !existsSync(conseil) && !existsSync(join(P3, 'copies.json')));
      check('e bis. clic sur « Utiliser ce dossier »', (await cliquer('Utiliser ce dossier')) === 'ok');
      await b.waitFor(`document.querySelector('.safety-folder__path')?.textContent.trim() === ${JSON.stringify(conseil)}`, { timeout: 8000, label: 'dossier conseillé montré' });
      check('e bis. le refus a disparu', (await b.evaluate(phrase)) === null);
      let retenu = null;
      try { retenu = JSON.parse(readFileSync(join(P3, 'copies.json'), 'utf8')).dossier; } catch { /* absent */ }
      check('e bis. le dossier conseillé est retenu dans le profil, sans être créé', retenu === conseil && !existsSync(conseil), String(retenu));
    });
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
