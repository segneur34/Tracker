// Banc de test : l'application du téléphone que le programme Windows emporte (carte « Application du téléphone » de
// Réglages › Connexion, lot 249, d'après le banc du même nom de Gtracker), face à un faux téléphone (un dossier local).
// Usage : node outils/banc/exe-application.mjs <Tracker.exe> [<port de débogage>] [<dossier de la coquille>]
// Hors registre (`scripts.mjs`), joué par `exe-tous.mjs` : le script lance lui-même le programme, en mode d'essai de la
// coquille (`TRACKER_BANC=1`), sur des dossiers du dossier temporaire du système : jamais le vrai Documents, jamais le
// profil du vrai programme, jamais un vrai téléphone (en mode d'essai le vrai adb n'est jamais lancé). Variables d'essai
// de l'application (`bureau/applicationTelephone.ts`) : `TRACKER_APK` (l'APK proposée ; fichier absent : pas
// d'application), `TRACKER_BANC_APK_DESTINATION` (chemin écrit par « Enregistrer l'APK… » à la place de la fenêtre de
// Windows ; vide : l'utilisateur renonce), `TRACKER_BANC_APPLICATION_REFUS` (raison de refus imposée au téléphone
// d'essai) ; l'état du téléphone est relu à chaque geste dans `TRACKER_BANC_TELEPHONE_ETAT_FICHIER`. Une installation
// réussie copie l'APK dans `<TRACKER_BANC_TELEPHONE>/applications-installees/`. Le faux fichier s'appelle
// `Tracker-<version de package.json>.apk`, comme celui que le programme emporte ; le disque se lit par Node : c'est lui
// qui prouve.
// Cas :
//  a. sans APK (fichier d'essai absent) : la carte dit « Ce programme n'a pas l'application du téléphone. », sans aide ni
//     bouton ;
//  b. la carte avec l'APK : titre, « Tracker {version} pour Android, la même version que ce programme. », aide, deux
//     boutons, entre la carte « Téléphone » et les ceintures ; « Enregistrer l'APK… » dit « APK enregistrée : » et le
//     chemin, le fichier écrit est l'APK octet pour octet, sans temporaire ; un fichier déjà là est remplacé ;
//     renoncement (destination vide) : rien n'est écrit, rien n'est dit ;
//  c. « Installer par le câble » : « Application installée sur Téléphone d'essai. », l'APK copiée sur le téléphone
//     factice (octets identiques), rien d'autre n'y change ;
//  d. refus imposés (versionPlusRecente, signature, autre) : « Le téléphone a refusé l'installation : … », en alerte,
//     rien copié ; les deux autres raisons ont leur phrase testée dans `src/platform/phoneApp.test.ts` ;
//  e. chaque état du téléphone (absent, autorisation, horsLigne, adbIntrouvable, occupe, plusieurs) : la phrase, rien
//     copié, « Enregistrer l'APK… » toujours offert ;
//  f. dans tous les cas, la console de la page sans erreur ;
//  g. enregistrement en cours sur le téléphone (`TRACKER_BANC_TELEPHONE_ENREGISTREMENT=1`) : « Un enregistrement est
//     en cours sur le téléphone : installez après l'avoir fini. », en alerte, rien copié ; « Enregistrer l'APK… » marche.
// Six lancements : la coquille lit à son démarrage l'APK, le refus et la réponse de la fenêtre « Enregistrer sous »
// (variables d'environnement, qui ne changent pas dans un programme lancé).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/cdp.mjs';

const [exe, portArg, appArg] = process.argv.slice(2); // appArg : coquille compilée mais pas emballée (voir memoire-disque.mjs)
if (!exe) {
  console.error('Usage : node outils/banc/exe-application.mjs <Tracker.exe> [<port>]');
  process.exit(1);
}
const PORT = Number(portArg ?? 9690);
const ORIGINE = 'https://tracker.localhost'; // `bureau/origine.ts`
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `);
const disparu = async (pid, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!vivant(pid)) return true; await pause(200); } return !vivant(pid); };

let echecs = 0;
let controles = 0;
const check = (quoi, ok, detail) => { controles++; console.log(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`); if (!ok) echecs++; };

const DEPOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERSION = JSON.parse(readFileSync(join(DEPOT, 'package.json'), 'utf8')).version;
const NOM_APK = `Tracker-${VERSION}.apk`;
const NOM_TEL = "Téléphone d'essai"; // `NOM_TELEPHONE_ESSAI`, `bureau/telephone.ts`

const RACINE = mkdtempSync(join(tmpdir(), 'trk-app-'));
const dossier = (nom) => { const d = join(RACINE, nom); mkdirSync(d, { recursive: true }); return d; };
/** Tous les fichiers sous `racine`, chemins relatifs en `/` (triés) ; `null` si le dossier n'existe pas. */
const arbre = (racine) => {
  if (!existsSync(racine)) return null;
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
const empreinte = (racine) => (arbre(racine) ?? []).map((c) => (c.endsWith('/') ? c : `${c}:${statSync(join(racine, c)).size}:${statSync(join(racine, c)).mtimeMs}`)).join('|');

// Le faux APK : des octets quelconques (300 Kio), nommé comme celui du programme.
const DOSSIER_APK = dossier('apk');
const APK = join(DOSSIER_APK, NOM_APK);
const OCTETS = randomBytes(300 * 1024);
writeFileSync(APK, OCTETS);
const APK_ABSENTE = join(DOSSIER_APK, 'absente', NOM_APK);
const memeOctets = (fichier) => existsSync(fichier) && readFileSync(fichier).equals(OCTETS);

const lances = new Set();
/** Une instance du programme ; `env` s'ajoute à l'environnement d'essai. */
async function lancer(profil, memoire, env = {}) {
  const temp = dossier(`${profil.split(/[\\/]/).pop()}-temp`);
  const complet = { ...process.env, TRACKER_BANC: '1', TRACKER_PROFIL: profil, TRACKER_MEMOIRE: memoire, TRACKER_DOCUMENTS: join(profil, 'Documents-essai'), TRACKER_BANC_MONTRER: 'transparente', TEMP: temp, TMP: temp, ...env };
  for (const cle of Object.keys(complet)) if (cle.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete complet[cle];
  // Les variables d'essai du téléphone, du sans-fil et de l'application ne viennent jamais de l'environnement du poste.
  for (const cle of Object.keys(complet)) if ((/^TRACKER_BANC_(SANSFIL|TELEPHONE|RACINE_TELEPHONE|APK|APPLICATION)/.test(cle) || cle === 'TRACKER_APK') && !(cle in env)) delete complet[cle];
  const child = spawn(exe, [...(appArg ? [appArg] : []), `--remote-debugging-port=${PORT}`, '--lang=fr-FR', '--force-device-scale-factor=1', '--hide-scrollbars'], { env: complet, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
/** Ferme le programme comme la croix (sans brouillon), sinon de force ; attend sa disparition. */
async function fermer(p) {
  try { await p.b.close(); } catch { /* page déjà fermée */ }
  spawnSync('taskkill', ['/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
  if (!(await disparu(p.child.pid, 6000))) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.child.pid)], { stdio: 'ignore', windowsHide: true });
    await disparu(p.child.pid, 5000);
  }
  await pause(500); // attente fixe voulue : les fichiers du profil à peine relâchés
}
/**
 * Un lancement : les cas `[quoi, essai]` joués l'un après l'autre dans la même instance, chacun suivi du contrôle de la
 * console sur les messages parus depuis son début. `essai(b, p)` lit dans `p.journal` les lignes de la coquille parues
 * depuis le début du cas. Une erreur arrête le lancement ; il est toujours fermé.
 */
async function lancement(profil, memoire, env, cas) {
  let p = null;
  let quoi = cas[0][0];
  try {
    p = await lancer(profil, memoire, env);
    let messages = 0;
    let lignes = 0;
    for (const [nom, essai] of cas) {
      quoi = nom;
      const depuis = lignes;
      const programme = p;
      await essai(p.b, { child: p.child, b: p.b, get journal() { return programme.journal.slice(depuis); } });
      const neufs = p.b.logs.slice(messages);
      check(`${nom} : console de la page sans erreur`, neufs.length === 0, neufs.join(' | '));
      messages = p.b.logs.length;
      lignes = p.journal.length;
    }
  } catch (e) {
    check(`${quoi} : essai interrompu : ${e.stack ?? e.message}`, false);
  } finally {
    if (p) await fermer(p);
  }
}
/** Mémoire du PC prête d'avance (marqueur seul) : la page n'a pas à la choisir. */
const MARQUEUR = `${JSON.stringify({ format: 'tracker-memoire', version: 1 })}\n`;
const fabriquerMemoire = (nom) => { const m = dossier(`${nom}-memoire`); writeFileSync(join(m, 'tracker.json'), MARQUEUR); return m; };
/** Le téléphone factice : un stockage qui joue le `/sdcard`, sa mémoire Tracker marquée. */
const fabriquerTelephone = (nom) => { const s = dossier(`${nom}-tel`); mkdirSync(join(s, 'Documents', 'Tracker'), { recursive: true }); writeFileSync(join(s, 'Documents', 'Tracker', 'tracker.json'), MARQUEUR); return s; };
const installees = (tel) => arbre(join(tel, 'applications-installees')) ?? [];

// ---------- la carte de Réglages › Connexion ----------
/** Réglages › Connexion ouverte, carte de l'application présente et son état lu. */
async function ouvrirCarte(b) {
  await b.go('/parametres', 5000);
  await b.waitFor(`[...document.querySelectorAll('[role=button]')].some((x) => x.textContent.trim() === 'Connexion')`, { timeout: 8000, label: 'bloc Connexion' });
  if (!(await b.evaluate(`Boolean(document.querySelector('.phone-app'))`))) {
    await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Connexion')`);
  }
  await b.waitFor(`document.querySelector('.phone-app')?.dataset.application === 'oui' || document.querySelector('.phone-app')?.dataset.application === 'non'`, { timeout: 8000, label: 'carte « Application du téléphone » lue' });
  await b.settle({ max: 1500 });
}
/** Ce que la carte dit : titre, phrases (hors résultat), boutons, dernier résultat et son genre. */
const carte = (b) => b.evaluate(`(() => {
  const c = document.querySelector('.phone-app');
  if (!c) return null;
  const issue = c.querySelector('.phone-app__outcome');
  return {
    titre: c.querySelector('.ui-eyebrow')?.textContent.trim() ?? null,
    phrases: [...c.querySelectorAll('p:not(.ui-eyebrow):not(.phone-app__outcome)')].map((p) => p.textContent.trim()),
    boutons: [...c.querySelectorAll('button')].map((x) => x.textContent.trim()),
    resultat: issue?.textContent.trim() ?? null,
    genre: issue?.dataset.issue ?? null,
    texte: c.innerText,
  };
})()`);
const TITRE = 'Application du téléphone';
const PHRASE_VERSION = `Tracker ${VERSION} pour Android, la même version que ce programme.`;
const PHRASE_SANS = "Ce programme n'a pas l'application du téléphone.";
const PHRASE_AIDE = "Enregistrez le fichier, copiez-le sur le téléphone et ouvrez-le : Android demandera d'autoriser cette source. Par le câble, le débogage USB du téléphone doit être activé (voir « Par câble », plus haut).";
const BOUTONS = ["Enregistrer l'APK…", 'Installer par le câble'];
const boutonsLibres = (b) => b.evaluate(`[...document.querySelectorAll('.phone-app button')].length === 2 && [...document.querySelectorAll('.phone-app button')].every((x) => !x.disabled)`);
/**
 * Clique un bouton de la carte et attend son résultat, rendu. Le résultat déjà montré est marqué avant le clic : un
 * geste le retire puis en monte un neuf, attendu même si son texte est le même (fichier remplacé). `renoncement` : le
 * programme ; attend que la coquille note le renoncement puis que les boutons soient rendus, et rend le résultat montré
 * (`null` s'il n'y en a pas).
 */
async function cliquerCarte(b, bouton, { renoncement = null } = {}) {
  await b.evaluate(`(() => { document.querySelector('.phone-app__outcome')?.setAttribute('data-banc-vu', ''); return true; })()`);
  check(`clic « ${bouton} »`, (await b.clickText(bouton, '.phone-app button')) === 'ok');
  if (renoncement) {
    await b.waitFor(() => renoncement.journal.some((l) => /renoncé/.test(l)), { timeout: 15000, label: 'renoncement noté par la coquille' });
    await b.waitFor(() => boutonsLibres(b), { timeout: 5000, label: 'boutons rendus' });
    return (await carte(b))?.resultat ?? null;
  }
  await b.waitFor(`Boolean(document.querySelector('.phone-app__outcome:not([data-banc-vu])'))`, { timeout: 15000, label: `résultat de « ${bouton} »` });
  return (await carte(b)).resultat;
}

// ---------- les cas ----------
/** a. Sans APK : la carte le dit, aucun bouton ni aide. */
async function casSansApk(b) {
  await ouvrirCarte(b);
  const c = await carte(b);
  console.log(`  carte : ${JSON.stringify(c.texte)}`);
  check(`a. le titre est « ${TITRE} »`, c.titre === TITRE, c.titre);
  check(`a. la carte dit « ${PHRASE_SANS} », seule`, c.phrases.length === 1 && c.phrases[0] === PHRASE_SANS, JSON.stringify(c.phrases));
  check('a. aucun bouton (ni « Enregistrer l\'APK… », ni « Installer par le câble ») et pas d\'aide', c.boutons.length === 0, JSON.stringify(c.boutons));
}

/** b et c. La carte avec l'APK : textes, place, enregistrer, remplacer, états du téléphone, installer. */
const casCarte = ({ tel, sortie, destination, etatFichier, avantDocs }) => async (b, p) => {
  await ouvrirCarte(b);
  const c = await carte(b);
  console.log(`  carte : ${JSON.stringify(c.texte)}`);
  check(`b. le titre est « ${TITRE} »`, c.titre === TITRE, c.titre);
  check(`b. la carte dit « ${PHRASE_VERSION} » puis l'aide`, JSON.stringify(c.phrases) === JSON.stringify([PHRASE_VERSION, PHRASE_AIDE]), JSON.stringify(c.phrases));
  check('b. les deux boutons : « Enregistrer l\'APK… » et « Installer par le câble »', JSON.stringify(c.boutons) === JSON.stringify(BOUTONS), JSON.stringify(c.boutons));
  check('b. aucun résultat affiché avant un geste', c.resultat === null, c.resultat);
  const place = await b.evaluate(`(() => {
    const tel = document.querySelector('.wireless-card');
    const app = document.querySelector('.phone-app');
    const ceintures = [...document.querySelectorAll('p.ui-eyebrow')].find((x) => x.textContent.trim() === 'Ceintures et montres');
    if (!tel || !app || !ceintures) return [Boolean(tel), Boolean(app), Boolean(ceintures)].join(',');
    const apres = (x, y) => Boolean(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    return apres(tel, app) && apres(app, ceintures) ? 'ok' : 'désordre';
  })()`);
  check('b. le bloc Connexion : « Téléphone », « Application du téléphone », puis « Ceintures et montres »', place === 'ok', place);

  // Enregistrer : le fichier est écrit, octet pour octet.
  let r = await cliquerCarte(b, BOUTONS[0]);
  console.log(`  enregistrement : ${r}`);
  check(`b. « APK enregistrée : » suivie du chemin choisi (${destination})`, r === `APK enregistrée : ${destination}`, r);
  check('b. le résultat est un succès (pas en alerte)', (await carte(b)).genre === 'ok');
  check('b. le fichier écrit est l\'APK, octet pour octet', memeOctets(destination), existsSync(destination) ? String(statSync(destination).size) : 'absent');
  check('b. rien d\'autre dans le dossier de destination (aucun temporaire)', JSON.stringify(arbre(sortie)) === JSON.stringify(['Mon-application.apk']), JSON.stringify(arbre(sortie)));
  check('b. l\'APK du programme n\'a pas bougé', memeOctets(APK));
  check('b. le journal de la coquille note l\'enregistrement', p.journal.some((l) => /APK enregistrée|enregistrement de .*\.apk/i.test(l)), p.journal.slice(-4).join(' | '));
  // Un fichier déjà là, autre, est remplacé.
  writeFileSync(destination, 'ancien contenu');
  r = await cliquerCarte(b, BOUTONS[0]);
  check('b. un fichier déjà là est remplacé par l\'APK (octets identiques)', r === `APK enregistrée : ${destination}` && memeOctets(destination), r);
  check('b. toujours aucun temporaire à côté', JSON.stringify(arbre(sortie)) === JSON.stringify(['Mon-application.apk']), JSON.stringify(arbre(sortie)));

  // e. Chaque état du téléphone, relu à chaque geste dans le fichier d'état.
  for (const [etat, phrase] of ETATS) {
    writeFileSync(etatFichier, etat);
    r = await cliquerCarte(b, BOUTONS[1]);
    console.log(`  ${etat} : ${r}`);
    check(`e. ${etat} : « ${phrase} »`, r === phrase, r);
    check(`e. ${etat} : en alerte`, (await carte(b)).genre === 'echec');
    check(`e. ${etat} : rien n'est copié sur le téléphone`, installees(tel).length === 0, installees(tel).join(','));
    check(`e. ${etat} : « Enregistrer l'APK… » reste offert`, (await carte(b)).boutons.includes(BOUTONS[0]));
  }

  // c. Installer par le câble : copie sur le téléphone factice.
  writeFileSync(etatFichier, '');
  r = await cliquerCarte(b, BOUTONS[1]);
  console.log(`  installation : ${r}`);
  check(`c. « Application installée sur ${NOM_TEL}. »`, r === `Application installée sur ${NOM_TEL}.`, r);
  check('c. le résultat est un succès', (await carte(b)).genre === 'ok');
  check(`c. l'APK est copiée dans applications-installees/ du téléphone, sous son nom (${NOM_APK}), octets identiques`, JSON.stringify(installees(tel)) === JSON.stringify([NOM_APK]) && memeOctets(join(tel, 'applications-installees', NOM_APK)), JSON.stringify(installees(tel)));
  check('c. rien d\'autre n\'a changé sur le téléphone factice (Documents/Tracker : fichiers, tailles et dates)', empreinte(join(tel, 'Documents')) === avantDocs, `${avantDocs} / ${empreinte(join(tel, 'Documents'))}`);
  check('c. le journal de la coquille note la demande d\'installation', p.journal.some((l) => /installation de l'application demandée/.test(l)), p.journal.slice(-4).join(' | '));
};

/** b, renoncement : « Enregistrer l'APK… » sans destination ; `tel`, `sortie` ne doivent pas bouger. */
const casRenoncement = ({ tel, sortie }) => async (b, p) => {
  await ouvrirCarte(b);
  const avant = [empreinte(tel), empreinte(DOSSIER_APK), empreinte(sortie)].join('#');
  const r = await cliquerCarte(b, BOUTONS[0], { renoncement: p });
  check('b. renoncement (destination vide) : aucun résultat affiché', r === null, r);
  check('b. renoncement : rien n\'est écrit (téléphone factice, dossier de l\'APK, dossier de sortie)', [empreinte(tel), empreinte(DOSSIER_APK), empreinte(sortie)].join('#') === avant);
  check('b. renoncement : les deux boutons sont de nouveau disponibles', await boutonsLibres(b));
  check('b. renoncement : le journal de la coquille dit « renoncé »', p.journal.some((l) => /renoncé/.test(l)), p.journal.slice(-3).join(' | '));
};

/** d. Un refus imposé à l'installation (`TRACKER_BANC_APPLICATION_REFUS` du lancement) : la phrase, en alerte, rien copié. */
const casRefus = (raison, fin, tel) => async (b) => {
  await ouvrirCarte(b);
  const r = await cliquerCarte(b, BOUTONS[1]);
  console.log(`  ${raison} : ${r}`);
  check(`d. ${raison} : « Le téléphone a refusé l'installation : ${fin}. »`, r === `Le téléphone a refusé l'installation : ${fin}.`, r);
  check(`d. ${raison} : le résultat est en alerte (pas en succès)`, await b.evaluate(`document.querySelector('.phone-app__outcome')?.classList.contains('ui-danger-text') === true`));
  check(`d. ${raison} : rien n'est copié sur le téléphone`, installees(tel).length === 0, installees(tel).join(','));
};

/** g. Un enregistrement en cours sur le téléphone : rien n'est installé, l'APK s'enregistre toujours. */
const casEnregistrement = ({ tel, destination }) => async (b) => {
  await ouvrirCarte(b);
  const avant = empreinte(tel);
  let r = await cliquerCarte(b, BOUTONS[1]);
  console.log(`  enregistrement en cours : ${r}`);
  check(`g. « ${PHRASE_ENREGISTREMENT} »`, r === PHRASE_ENREGISTREMENT, r);
  check('g. le résultat est en alerte', (await carte(b)).genre === 'echec');
  check('g. rien n\'est copié ni écrit sur le téléphone', installees(tel).length === 0 && empreinte(tel) === avant, installees(tel).join(','));
  r = await cliquerCarte(b, BOUTONS[0]);
  check('g. « Enregistrer l\'APK… » marche pendant l\'enregistrement', r === `APK enregistrée : ${destination}` && memeOctets(destination), r);
};
const PHRASE_ENREGISTREMENT = "Un enregistrement est en cours sur le téléphone : installez après l'avoir fini.";

// Phrases de `describePhoneAppInstall` (`src/platform/phoneApp.ts`). Le refus « autre » montre le message reçu : celui
// du téléphone d'essai (`bureau/telephone.ts`).
const ETATS = [
  ['absent', 'Aucun téléphone branché par câble.'],
  ['autorisation', "Acceptez cet ordinateur sur l'écran du téléphone, puis réessayez."],
  ['horsLigne', 'Le téléphone ne répond pas : débranchez-le et rebranchez-le.'],
  ['adbIntrouvable', "L'outil du débogage USB n'est pas sur cet ordinateur : enregistrez l'APK et copiez-la sur le téléphone."],
  ['occupe', 'Un autre programme tient la liaison avec le téléphone : fermez-le et réessayez.'],
  ['plusieurs', "Plusieurs appareils sont branchés : n'en laissez qu'un, puis réessayez."],
];
const REFUS = [
  ['versionPlusRecente', 'une version plus récente y est déjà'],
  ['signature', "l'application installée n'a pas la même signature"],
  ['autre', "Refus d'essai : autre"],
];

// ---------- plan des lancements ----------
try {
  console.log('\n== a. Sans APK : la carte le dit, aucun bouton');
  {
    const tel = fabriquerTelephone('a');
    await lancement(dossier('a-profil'), fabriquerMemoire('a'), { TRACKER_APK: APK_ABSENTE, TRACKER_BANC_TELEPHONE: tel }, [['a', casSansApk]]);
    check('a. rien n\'est copié sur le téléphone factice', installees(tel).length === 0, installees(tel).join(','));
  }

  console.log('\n== b, c, e. La carte avec l\'APK : enregistrer, remplacer, états du téléphone, installer par le câble');
  const telB = fabriquerTelephone('b');
  const sortie = dossier('b-sortie');
  const destination = join(sortie, 'Mon-application.apk');
  const etatFichier = join(dossier('b-etat'), 'etat.txt');
  writeFileSync(etatFichier, '');
  const avantDocs = empreinte(join(telB, 'Documents'));
  await lancement(dossier('b-profil'), fabriquerMemoire('b'), { TRACKER_APK: APK, TRACKER_BANC_TELEPHONE: telB, TRACKER_BANC_TELEPHONE_ETAT_FICHIER: etatFichier, TRACKER_BANC_APK_DESTINATION: destination }, [
    ['b, c, e', casCarte({ tel: telB, sortie, destination, etatFichier, avantDocs })],
  ]);
  check('b. le faux APK de départ reste intact après le programme', memeOctets(APK));

  console.log('\n== b, renoncement ; d. installation refusée par le téléphone');
  for (const [k, [raison, fin]] of REFUS.entries()) {
    const tel = fabriquerTelephone(`d-${raison}`);
    const cas = [[`d. ${raison}`, casRefus(raison, fin, tel)]];
    const env = { TRACKER_APK: APK, TRACKER_BANC_TELEPHONE: tel, TRACKER_BANC_APPLICATION_REFUS: raison };
    if (k === 0) {
      env.TRACKER_BANC_APK_DESTINATION = '';
      cas.unshift(['b, renoncement', casRenoncement({ tel, sortie: dossier('d-sortie') })]);
    }
    await lancement(dossier(`d-${raison}-profil`), fabriquerMemoire(`d-${raison}`), env, cas);
  }

  console.log('\n== g. Enregistrement en cours sur le téléphone : rien n\'est installé');
  {
    const tel = fabriquerTelephone('g');
    const destination = join(dossier('g-sortie'), 'Mon-application.apk');
    await lancement(dossier('g-profil'), fabriquerMemoire('g'), { TRACKER_APK: APK, TRACKER_BANC_TELEPHONE: tel, TRACKER_BANC_TELEPHONE_ENREGISTREMENT: '1', TRACKER_BANC_APK_DESTINATION: destination }, [
      ['g', casEnregistrement({ tel, destination })],
    ]);
  }
} catch (e) {
  check(`script interrompu : ${e.stack ?? e.message}`, false);
} finally {
  // Un programme resté ouvert par une erreur : seuls ceux que ce script a lancés sont tués.
  for (const pid of lances) if (vivant(pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  await pause(800);
  rmSync(RACINE, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
}

console.log(echecs === 0 ? `\nTout passe (${controles} contrôles).` : `\n${echecs} échec(s) sur ${controles} contrôles.`);
process.exit(echecs === 0 ? 0 : 1);
