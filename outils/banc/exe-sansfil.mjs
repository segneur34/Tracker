// Banc de test : la liaison sans câble du programme Windows, face à un faux téléphone (`bureau/fauxTelephone.ts`).
// Lot 250-6, porté de Gtracker (f72f238, `outils/banc/exe-sansfil.mjs`) et récrit sur la fenêtre « Synchroniser » de
// Tracker (lot 242) et sur sa carte « Téléphone » (Réglages › Connexion).
// Usage : node exe-sansfil.mjs <Tracker.exe> [<port de débogage>]
// Hors registre (`scripts.mjs`) : le script lance lui-même le programme, en mode d'essai de la coquille
// (`TRACKER_BANC=1`), sur des dossiers du dossier temporaire du système : jamais le vrai Documents, jamais le profil du
// vrai programme, jamais un vrai téléphone. En mode d'essai le serveur du sans-fil n'écoute que sur 127.0.0.1, sur un
// port libre choisi par le système, que la page affiche avec le code (`TRACKER_BANC_SANSFIL_*`, `bureau/sansFil.ts`) :
// aucun port fixe, d'où rien dans `fixes` d'`exe-tous.mjs`. Le faux téléphone est celui de `bureau/dist/fauxTelephone.js`
// (la coquille compilée avec le programme : à refaire avec lui, `npm run exe`) ; il joue un téléphone à jour (il écrit
// et dépose dans sa corbeille), sur un dossier du disque qui joue son `Documents/Tracker`. Le code se lit sur la page,
// comme le ferait l'utilisateur ; le disque se lit par Node : c'est lui qui prouve.
// `BANC_CAS=4,8` ne joue que ces cas (1 à 8) ; sans lui, tous. Le bouton « Synchroniser avec le téléphone » et la ligne
// « <nom> relié » sont dans Réglages › Mémoire, la carte « Téléphone » dans Réglages › Connexion : tout se joue sur
// /parametres. La fenêtre se lit par ses pièces (`releve`, comme `exe-synchroniser.mjs`).
// Cas (un programme par cas, sauf mention) :
//  1. principal : sans-fil éteint (phrase d'état, phrase de Windows sous la case, ni « Relier » ni secret) ; bloc
//     Connexion « Téléphone », « Application du téléphone » (lot 249), puis « Ceintures et montres » (« Sur l'application Android seulement. ») ; paragraphe
//     replié « Par câble (avancé) » ; la case allume (« Prêt : Tracker attend votre téléphone. », secrets dans le
//     profil) ; fenêtre de liaison (adresse, code de 6 chiffres, décompte qui baisse) ; trois codes faux : la fenêtre se
//     ferme, la page dit d'où ils venaient, le bon code est refusé ; nouvelle fenêtre, un code faux puis le bon : « Téléphone
//     <nom> relié. », « <nom> relié » à côté du bouton, rien n'est rangé à l'arrivée ; première synchronisation par le
//     Wi-Fi (écran de départ, rien avant « Commencer », copie de sécurité entière des deux côtés, identifiant et
//     `synchro` posés dans `tracker.json` du faux téléphone, une session de plus de 2 Mio en trois blocs, aucun
//     provisoire) ; aucun secret dans la mémoire ni dans la page ; la liaison fermée par le téléphone (départ annoncé),
//     il revient par son jeton, une seconde synchronisation sans écran de départ ; « Retirer » : liaison fermée, jeton
//     refusé ;
//  2. fenêtre de liaison expirée (`TRACKER_BANC_SANSFIL_FENETRE_MS` court) : bon code refusé, rien de rangé ; la fenêtre
//     neuve appaire, « Synchroniser » reçoit les deux sessions ;
//  3. coupure en pleine lecture (le faux téléphone coupe au milieu du gros fichier) : la fenêtre attend (« Annuler »
//     seul), rien n'est rangé à moitié, le téléphone revient par son jeton et la synchronisation repart seule et finit ;
//     puis liaison coupée quatre fois de suite : trois reprises seules, puis l'arrêt dit (« Recommencer ») ;
//  4. dans les deux sens, après la première synchronisation : second clic « Tout est à jour » ; itinéraires modifiés de
//     chaque côté ; une session et un itinéraire supprimés sur le téléphone (corbeille de l'ordinateur) ; une session
//     supprimée sur l'ordinateur (par sa ligne) : le garde-fou demande, « Supprimer des deux côtés » la dépose dans
//     `corbeille/<dépôt>/` du faux téléphone (`depose.json`, GPX, fiche) ; un itinéraire supprimé sur l'ordinateur ;
//     « Tout garder » remet une autre session ;
//  5. coupure en pleine écriture vers le téléphone (au troisième bloc écrit, puis à l'écriture d'un itinéraire qui
//     existe déjà) : chaque fichier du téléphone reste entier, aucun provisoire, la fenêtre attend et repart seule ;
//  6. téléphone qui enregistre : rien n'est écrit d'aucun côté, la phrase le dit, « Réessayer » ; l'enregistrement fini,
//     « Réessayer » passe par l'écran de départ et synchronise ;
//  7. pare-feu de Windows (factice en mode d'essai, jamais PowerShell : le journal le dit ;
//     `TRACKER_BANC_SANSFIL_PAREFEU=ouvert|bloque|irreparable`, `TRACKER_BANC_SANSFIL_AUTORISATION=accordee|refusee|echec`) :
//     7a par défaut, rien (joué dans le programme de la préparation) ; 7b bloqué puis accordé ; 7c refusé ; 7d en échec ;
//     7e non réparable ; 7f allumé par la case sur un pare-feu bloqué : la demande part avant l'écoute ;
//  8. (outil du câble imposé introuvable) aucun téléphone relié : « Aucun téléphone relié », « Relier mon téléphone »
//     ouvre Réglages › Connexion et la fenêtre du code d'elle-même ; le téléphone s'appaire puis s'en va : départ annoncé
//     en moins de 4 s ; « Synchroniser » attend (sous-titre « relié pour la dernière fois à … », les trois choses à faire,
//     ni câble ni outil de Google) et ne renonce pas ; le téléphone revient : la fenêtre part seule jusqu'à l'écran de
//     départ ; `journal.txt` du profil : arrivées, départs, étapes de la page, sans nom ni chemin.
// Ce qui n'est pas joué ici : l'application d'avant l'échange SPAKE2 (le faux téléphone de Tracker ne la joue pas : test
// `bureau/sansFil.test.ts`), la page en anglais (Tracker n'a qu'une langue). Le moteur de synchronisation par le Wi-Fi est
// aussi rejoué cas par cas par `exe-synchroniser.mjs --sansfil`.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/cdp.mjs';
import { traceDroite } from './lib/traces.mjs';

const [exe, portArg] = process.argv.slice(2);
if (!exe) {
  console.error('Usage : node exe-sansfil.mjs <Tracker.exe> [<port>]');
  process.exit(1);
}
const PORT = Number(portArg ?? 9660); // port propre (exe-tous.mjs, SCRIPTS_EXE) : jamais celui d'un autre script ni de Gtracker
const ORIGINE = 'https://tracker.localhost'; // `bureau/origine.ts`
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** `BANC_CAS=4,5` (facultatif) ne joue que ces cas (1 à 8) ; sans lui, tous. */
const CAS = process.env.BANC_CAS ? process.env.BANC_CAS.split(',').map((c) => c.trim()) : null;
const veut = (cas) => CAS === null || CAS.includes(cas);
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `);
// Compté en vrai temps : `tasklist` prend lui-même 150 à 250 ms, un compte de tours doublait l'attente.
const disparu = async (pid, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!vivant(pid)) return true; await pause(200); } return !vivant(pid); };

let echecs = 0;
const check = (quoi, ok, detail) => { console.log(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${!ok && detail !== undefined ? ` (${detail})` : ''}`); if (!ok) echecs++; };

// Le faux téléphone : la coquille compilée (CommonJS) du dépôt.
const require = createRequire(import.meta.url);
const { FauxTelephone } = require(fileURLToPath(new URL('../../bureau/dist/fauxTelephone.js', import.meta.url)));

const RACINE = mkdtempSync(join(tmpdir(), 'trk-sf-'));
const dossier = (nom) => { const d = join(RACINE, nom); mkdirSync(d, { recursive: true }); return d; };

/** Tous les fichiers et dossiers sous `racine`, chemins relatifs en `/` (dossiers finis par `/`), triés ; `null` sans dossier. */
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
/** Arbre avec la taille et l'heure de chaque fichier : change si quoi que ce soit est écrit ; `garder` filtre les chemins. */
const empreinte = (racine, garder = () => true) => (arbre(racine) ?? []).filter(garder).map((c) => (c.endsWith('/') ? c : `${c}:${statSync(join(racine, c)).size}:${statSync(join(racine, c)).mtimeMs}`)).join('|');
const temporaires = (racine) => (arbre(racine) ?? []).filter((c) => /\.tracker-(tmp|new)$/.test(c));
const sessionsDe = (memoire) => (existsSync(join(memoire, 'sessions')) ? readdirSync(join(memoire, 'sessions')).sort() : []);
const gpxsDe = (memoire) => sessionsDe(memoire).filter((n) => n.endsWith('.gpx'));
const fichesDe = (memoire) => sessionsDe(memoire).filter((n) => n.endsWith('.json'));
/** Fichiers sous `racine` dont le contenu porte l'une des `marques` (chaînes ou tampons). */
const contenant = (racine, marques) => (arbre(racine) ?? []).filter((c) => !c.endsWith('/')).filter((c) => { const o = readFileSync(join(racine, c)); return marques.some((m) => o.includes(m)); });
const lireJson = (chemin) => { try { return JSON.parse(readFileSync(chemin, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

const lances = new Set();
/** Une instance du programme ; `env` s'ajoute à l'environnement d'essai. */
async function lancer(profil, memoire, env = {}) {
  const temp = dossier(`${profil.split(/[\\/]/).pop()}-temp`);
  const complet = { ...process.env, TRACKER_BANC: '1', TRACKER_PROFIL: profil, TRACKER_MEMOIRE: memoire, TRACKER_DOCUMENTS: join(profil, 'Documents-essai'), TRACKER_BANC_MONTRER: 'transparente', TEMP: temp, TMP: temp, ...env };
  for (const cle of Object.keys(complet)) if (cle.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete complet[cle];
  // Les variables du sans-fil et du téléphone d'essai ne viennent jamais de l'environnement du poste.
  for (const cle of Object.keys(complet)) if (/^TRACKER_BANC_(SANSFIL|TELEPHONE|RACINE_TELEPHONE)/.test(cle) && !(cle in env)) delete complet[cle];
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, '--lang=fr-FR', '--force-device-scale-factor=1', '--hide-scrollbars'], { env: complet, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
  const b = await connect({ port: PORT, base: ORIGINE, width: 1400, height: 1000 });
  await b.blockNetwork();
  return { child, journal, b, temp };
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
 * Lance, joue `essai`, ferme toujours (même sur erreur). Vérifie la console de la page à la fin, une fois par nom de
 * `quoi` (un nom, ou plusieurs quand des essais partagent le programme).
 */
async function avecProgramme(profil, memoire, env, quoi, essai) {
  let p = null;
  const temps = { debut: Date.now(), pret: null, fin: null };
  try {
    p = await lancer(profil, memoire, env);
    temps.pret = Date.now();
    await essai(p.b, p);
    temps.fin = Date.now();
    for (const q of [quoi].flat()) check(`${q} : console de la page sans erreur`, p.b.logs.length === 0, p.b.logs.join(' | '));
    const sansFil = p.journal.filter((l) => /sans-fil|téléphone|appairage|fenêtre|autorisation|pare-feu/i.test(l));
    console.log(`  journal de la coquille (sans-fil) : ${sansFil.join(' | ') || '(rien)'}`);
  } catch (e) {
    check(`${[quoi].flat().join(' et ')} : essai interrompu : ${e.stack ?? e.message}`, false);
  } finally {
    if (p) await fermer(p);
    // Sur stderr, comme les diagnostics de `lib/cdp.mjs` (`BANC_DIAG=0` les coupe) : où part le temps de chaque lancement.
    const s = (de, a) => (de && a ? `${((a - de) / 1000).toFixed(1)} s` : '—');
    if (process.env.BANC_DIAG !== '0') console.error(`[banc] lancement « ${[quoi].flat().join(', ')} » : démarrage ${s(temps.debut, temps.pret)}, essai ${s(temps.pret, temps.fin)}, fermeture ${s(temps.fin, Date.now())}`);
  }
}

// ---------- les sessions ----------
const SESSIONS = [
  { jour: 1, heure: 7, secondes: 300 },
  { jour: 2, heure: 8, secondes: 300 },
  // Plus de 2 Mio de GPX : trois blocs de 1 Mio sur la liaison.
  { jour: 3, heure: 9, secondes: 20000 },
];
const QUATRIEME = { jour: 4, heure: 10, secondes: 300 };
/** Une seconde grosse session, pour les quatre coupures du cas 3. */
const CINQUIEME = { jour: 5, heure: 11, secondes: 20000 };
const debutDe = (s) => Date.UTC(2026, 9, s.jour, s.heure, 0, 0);
/** GPX et fiche de chaque session, écrits par le programme dans une mémoire neuve (heure de départ → noms et chemins). */
let MODELES = new Map();
const nomFichier = (s) => MODELES.get(debutDe(s))?.nom ?? `(session du ${s.jour} absente de la préparation)`;
const MARQUE = 'TELEPHONE-MARQUE-A-NE-PAS-COPIER';

/** Pose une session sur un dossier mémoire : le GPX et sa fiche, comme l'application les range. */
function poserSession(racine, s) {
  const sessions = join(racine, 'sessions');
  mkdirSync(sessions, { recursive: true });
  const modele = MODELES.get(debutDe(s));
  const d = new Date(Date.UTC(2026, 9, s.jour, 12, 0, 0));
  for (const [source, cible] of [[modele.gpx, modele.nom], [modele.fiche, modele.nom.replace(/\.gpx$/, '.json')]]) {
    const f = join(sessions, cible);
    copyFileSync(source, f);
    utimesSync(f, d, d);
  }
}
const marqueur = () => `${JSON.stringify({ format: 'tracker-memoire', version: 1 })}\n`;
/** Dossier qui joue `Documents/Tracker` du téléphone : son marqueur, ses sessions et un fichier de la racine à ne pas copier. */
function fabriquerTelephone(nom, sessions) {
  const racine = dossier(nom);
  writeFileSync(join(racine, 'tracker.json'), marqueur());
  writeFileSync(join(racine, 'notes-perso.txt'), MARQUE);
  for (const s of sessions) poserSession(racine, s);
  return racine;
}
/** Mémoire de l'ordinateur prête d'avance : son marqueur et ses sessions. */
function fabriquerMemoirePc(nom, sessions) {
  const racine = dossier(nom);
  writeFileSync(join(racine, 'tracker.json'), marqueur());
  for (const s of sessions) poserSession(racine, s);
  return racine;
}
const octetsDe = (racine, nom) => readFileSync(join(racine, 'sessions', nom));
const retirerSession = (racine, s) => { for (const ext of ['gpx', 'json']) { const f = join(racine, 'sessions', nomFichier(s).replace(/\.gpx$/, `.${ext}`)); if (existsSync(f)) rmSync(f); } };
/** Les sessions `attendues` sont sur l'ordinateur, entières, octet pour octet comme sur le téléphone ; rien de la marque. */
function verifierRangees(quoi, memoire, telephone, attendues) {
  const gpx = gpxsDe(memoire);
  check(`${quoi} : ${attendues.length} GPX dans sessions/ de la mémoire du PC`, gpx.length === attendues.length, gpx.join(' | '));
  for (const s of attendues) {
    const nom = nomFichier(s);
    const ici = join(memoire, 'sessions', nom);
    const memes = existsSync(ici) && existsSync(join(telephone, 'sessions', nom)) && octetsDe(memoire, nom).equals(octetsDe(telephone, nom));
    check(`${quoi} : « ${nom} » rangée octet pour octet`, memes, existsSync(ici) ? `${statSync(ici).size} octets` : 'absente');
  }
  check(`${quoi} : chaque GPX a sa fiche (aucune moitié de session)`, gpx.every((g) => fichesDe(memoire).includes(g.replace(/\.gpx$/, '.json'))) && fichesDe(memoire).length === gpx.length, sessionsDe(memoire).join(' | '));
  check(`${quoi} : aucun temporaire (.tracker-tmp, .tracker-new) dans la mémoire`, temporaires(memoire).length === 0, temporaires(memoire).join(','));
  check(`${quoi} : rien du téléphone hors de sessions/ et itineraires/ n'est copié (notes-perso.txt)`, contenant(memoire, [MARQUE]).length === 0, contenant(memoire, [MARQUE]).join(','));
}
/** Les deux côtés portent les mêmes sessions `attendues`, entières, sans provisoire. */
function memesSessions(quoi, memoire, tel, attendues) {
  const noms = attendues.map(nomFichier).sort();
  check(`${quoi} : le téléphone porte ${attendues.length} sessions`, JSON.stringify(gpxsDe(tel)) === JSON.stringify(noms), gpxsDe(tel).join(' | '));
  check(`${quoi} : sur le téléphone, chaque GPX a sa fiche (aucune moitié de session)`, fichesDe(tel).join('|') === noms.map((n) => n.replace(/\.gpx$/, '.json')).join('|'), sessionsDe(tel).join(' | '));
  check(`${quoi} : aucun temporaire sur le téléphone`, temporaires(tel).length === 0, temporaires(tel).join(','));
  verifierRangees(quoi, memoire, tel, attendues);
}

// ---------- les itinéraires ----------
/** Un itinéraire (fiche au format de `planning/routeRecord.ts`, et son GPX) dans `racine/itineraires`, à une date connue. */
function poserItineraire(racine, nom, creation, { note = null, maj = null, jour = 5 } = {}) {
  mkdirSync(join(racine, 'itineraires'), { recursive: true });
  // `noteBanc` : champ inconnu, gardé à la réécriture, qui fait varier le contenu d'une version à l'autre.
  const fiche = { format: 'tracker-itineraire', version: 3, name: nom, activityId: null, createdAt: creation, updatedAt: maj ?? creation, waypoints: [{ lat: 43.5, lon: 3.9 }, { lat: 43.51, lon: 3.92 }], legs: [{ mode: 'straight', points: [[43.5, 3.9], [43.51, 3.92]] }], ...(note ? { noteBanc: note } : {}) };
  const date = new Date(Date.UTC(2026, 8, jour, 12, 0, 0));
  for (const [ext, contenu] of [['json', `${JSON.stringify(fiche)}\n`], ['gpx', `<gpx version="1.1" creator="banc"><rte><name>${nom}</name>${note ? `<desc>${note}</desc>` : ''}</rte></gpx>\n`]]) {
    const f = join(racine, 'itineraires', `${nom}.${ext}`);
    writeFileSync(f, contenu);
    utimesSync(f, date, date);
  }
}
const retirerItineraire = (racine, nom) => { for (const ext of ['json', 'gpx']) { const f = join(racine, 'itineraires', `${nom}.${ext}`); if (existsSync(f)) rmSync(f); } };
const itinerairesDe = (racine) => (existsSync(join(racine, 'itineraires')) ? readdirSync(join(racine, 'itineraires')).sort() : []);
const fichiersItineraires = (noms) => noms.flatMap((n) => [`${n}.json`, `${n}.gpx`]).sort();
/** Date de création (identité) d'un itinéraire d'essai : distincte pour chacun. */
const CREATIONS = new Map();
const creationDe = (nom) => { if (!CREATIONS.has(nom)) CREATIONS.set(nom, `2026-09-${String(CREATIONS.size + 1).padStart(2, '0')}T08:00:00.000Z`); return CREATIONS.get(nom); };
const poserIti = (racine, nom, options) => poserItineraire(racine, nom, creationDe(nom), options);
/** Les deux côtés portent les itinéraires `noms` (fiche et GPX), identiques à l'octet. */
function memesItineraires(quoi, memoire, tel, noms) {
  const attendus = fichiersItineraires(noms);
  check(`${quoi} : l'ordinateur porte ${noms.length} itinéraires (fiche et GPX)`, JSON.stringify(itinerairesDe(memoire)) === JSON.stringify(attendus), itinerairesDe(memoire).join(' | '));
  check(`${quoi} : le téléphone porte les mêmes`, JSON.stringify(itinerairesDe(tel)) === JSON.stringify(attendus), itinerairesDe(tel).join(' | '));
  const differents = attendus.filter((n) => existsSync(join(memoire, 'itineraires', n)) && existsSync(join(tel, 'itineraires', n)) && !readFileSync(join(memoire, 'itineraires', n)).equals(readFileSync(join(tel, 'itineraires', n))));
  check(`${quoi} : fiches et GPX identiques des deux côtés, octet pour octet`, differents.length === 0, differents.join(','));
  check(`${quoi} : aucun temporaire (ordinateur, téléphone)`, temporaires(memoire).length === 0 && temporaires(tel).length === 0, `${temporaires(memoire)} ${temporaires(tel)}`);
}
/** Corbeille de l'ordinateur sur le disque. */
const corbeilleDe = (memoire) => {
  const d = join(memoire, 'corbeille');
  const index = lireJson(join(d, 'corbeille.json'));
  return { dir: d, index, entries: index?.entries ?? [] };
};
/** Dépôts de l'ordinateur dans la corbeille du téléphone : `corbeille/<dossier>/` qui tient `depose.json`. */
const depotsDe = (tel) => {
  const d = join(tel, 'corbeille');
  if (!existsSync(d)) return [];
  return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(d, e.name, 'depose.json')))
    .map((e) => ({ dir: e.name, fichiers: readdirSync(join(d, e.name)).sort(), depose: lireJson(join(d, e.name, 'depose.json')) }));
};
/** Ce qui diffère entre deux empreintes (chemins ajoutés, retirés ou changés). */
const ecart = (a, b) => { const x = new Set(a.split('|')); const y = new Set(b.split('|')); return [...[...x].filter((e) => !y.has(e)).map((e) => `- ${e}`), ...[...y].filter((e) => !x.has(e)).map((e) => `+ ${e}`)].join(' ; '); };
/** Le marqueur du téléphone est récrit à chaque synchronisation (`synchro`, qui l'avertit) : hors de lui, rien ne doit changer. */
const horsMarqueur = (c) => c !== 'tracker.json';
const marqueurDe = (racine) => lireJson(join(racine, 'tracker.json'));
const copiesDe = (profil) => { const d = join(profil, 'Documents-essai', 'Tracker-copies'); return existsSync(d) ? readdirSync(d) : []; };

// ---------- la page : la carte « Téléphone » ----------
/** Réglages ouverts, bloc Connexion déplié, carte « Téléphone » présente. */
async function ouvrirConnexion(b) {
  await b.go('/parametres', 5000);
  await b.waitFor(`[...document.querySelectorAll('[role=button]')].some((x) => x.textContent.trim() === 'Connexion')`, { timeout: 8000, label: 'bloc Connexion' });
  if (!(await b.evaluate(`Boolean(document.querySelector('.wireless-card'))`))) {
    await b.click(`[...document.querySelectorAll('[role=button]')].find((x) => x.textContent.trim() === 'Connexion')`);
  }
  await b.waitFor(`Boolean(document.querySelector('.wireless-card')) && Boolean(document.querySelector('button.phone-sync'))`, { timeout: 8000, label: 'carte Téléphone et bouton Synchroniser' });
  await b.waitFor(`document.querySelector('.wireless-card')?.dataset.sansfil !== 'lecture'`, { timeout: 8000, label: 'état du sans-fil lu' });
}
/** Ce que la carte dit : case, phrases, pare-feu, adresse, code, décompte, téléphones, boutons, câble. */
const carte = (b) => b.evaluate(`(() => {
  const c = document.querySelector('.wireless-card');
  if (!c) return null;
  const tx = (s) => c.querySelector(s)?.textContent.trim() ?? null;
  const cable = c.querySelector('details.wireless-card__cable');
  return {
    titre: tx('.ui-eyebrow'),
    coche: c.querySelector('.wireless-card__toggle')?.checked ?? null,
    caseTexte: c.querySelector('.wireless-card__toggle')?.closest('label')?.textContent.trim() ?? null,
    statut: tx('.wireless-card__status'),
    aide: tx('.wireless-card__hint'),
    pareFeu: tx('.wireless-card__firewall'),
    pareFeuPhrases: [...c.querySelectorAll('.wireless-card__firewall p')].map((x) => x.textContent.trim()),
    autoriser: c.querySelector('.wireless-card__authorize')?.textContent.trim() ?? null,
    avertissement: tx('.wireless-card__warning'),
    erreur: tx('.wireless-card__error'),
    adresse: tx('.wireless-card__address'),
    code: tx('.wireless-card__code'),
    decompte: tx('.wireless-card__countdown'),
    resultat: tx('.wireless-card__result'),
    codesFaux: tx('.wireless-card__wrong-codes'),
    texte: (cable ? [...c.childNodes].filter((n) => n !== cable).map((n) => n.textContent).join(' ') : c.textContent).replace(/\\s+/g, ' ').trim(),
    telephones: [...c.querySelectorAll('.wireless-card__phones li')].map((li) => li.innerText.replace(/\\n+/g, ' / ')),
    boutons: [...c.querySelectorAll('button')].map((x) => x.textContent.trim()),
    cable: cable ? { resume: cable.querySelector('summary').textContent.trim(), ouvert: cable.open, texte: cable.textContent.replace(/\\s+/g, ' ').trim() } : null,
  };
})()`);
const secondes = (decompte) => { const m = /^(\d+):(\d\d)$/.exec(decompte ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
/** Adresse et port lus sur la page (« 127.0.0.1:12345 »). */
const adresseDe = (c) => { const m = /^(\d+\.\d+\.\d+\.\d+):(\d+)$/.exec(c?.adresse ?? ''); return m ? { hote: m[1], port: Number(m[2]) } : null; };
/** Un appairage ou une liaison du faux téléphone : `{ liaison }` ou `{ refus, erreur }`. */
const tenter = async (fn) => { try { return { liaison: await fn() }; } catch (e) { return { refus: e?.raison ?? null, erreur: e?.message ?? String(e) }; } };
const PRET = 'Prêt : Tracker attend votre téléphone.';
const ecoute = (b) => b.waitFor(`document.querySelector('.wireless-card__status')?.textContent.trim() === ${JSON.stringify(PRET)}`, { timeout: 8000, label: 'écoute' });
const codeAffiche = (b, label = 'code') => b.waitFor(`/^\\d{6}$/.test(document.querySelector('.wireless-card__code')?.textContent.trim() ?? '')`, { timeout: 8000, label });
/** « Relier un téléphone » ; rend la carte une fois le code affiché. */
async function ouvrirFenetreLiaison(b, quoi) {
  check(`${quoi} : « Relier un téléphone »`, (await b.clickText('Relier un téléphone', '.wireless-card button')) === 'ok');
  await codeAffiche(b);
  return carte(b);
}
const telephoneRelieDansLaCarte = (b, label = 'téléphone relié') => b.waitFor(`/relié en ce moment/.test(document.querySelector('.wireless-card__phones')?.innerText ?? '')`, { timeout: 8000, label });
/** Ce que dit la ligne à côté du bouton « Synchroniser avec le téléphone » ; `null` quand aucun téléphone n'est relié. */
const relie = (b) => b.evaluate(`document.querySelector('.phone-sync__linked')?.textContent.trim() ?? null`);
const NOM_FAUX = "Téléphone d'essai";
const LIGNE_RELIE = `${NOM_FAUX} relié`;
const attendreRelie = async (b, quoi, timeout = 20000) => {
  await b.waitFor(`document.querySelector('.phone-sync__linked')?.textContent.trim() === ${JSON.stringify(LIGNE_RELIE)}`, { timeout, label: quoi });
  return relie(b);
};
const attendreNonRelie = (b, quoi, timeout = 10000) => b.waitFor(`document.querySelector('.phone-sync__linked') === null`, { timeout, label: quoi });
/** Carte ouverte, sans-fil à l'écoute ; « Relier un téléphone », code lu sur la page, le faux téléphone s'appaire. */
async function relier(b, faux, quoi) {
  await ouvrirConnexion(b);
  await ecoute(b);
  const c = await ouvrirFenetreLiaison(b, quoi);
  const ad = adresseDe(c);
  const r = await tenter(() => faux.appairer(ad.hote, ad.port, c.code));
  check(`${quoi} : le téléphone s'appaire avec le code lu sur la page`, Boolean(r.liaison), JSON.stringify(r));
  await telephoneRelieDansLaCarte(b);
  await attendreRelie(b, `${quoi}, nom relié`);
  return { ad, liaison: r.liaison };
}
/** La liaison est finie (fermée par le téléphone ou coupée) : attend que la carte ne la dise plus en cours. */
const attendreLiaisonFinie = (b) => b.waitFor(`/relié en ce moment/.test(document.querySelector('.wireless-card__phones')?.innerText ?? '') === false`, { timeout: 10000, label: 'liaison finie côté PC' });

// ---------- la page : la fenêtre « Synchroniser » ----------
const BOUTON = 'button.phone-sync';
const FENETRE = '.phone-sync__dialog';
/** Réponses qui marquent une étape où la fenêtre s'arrête : compte rendu, écran de départ, attente, question, aucun téléphone. */
const ARRETS = ['Fermer', 'Commencer', 'Annuler', 'Tout garder', 'La garder', 'Les garder', 'Le garder'];
/** Ce que montre la fenêtre : titre, sous-titre, phrases, étapes, dossier, lignes (et leurs noms), encadrés, boutons. */
const releve = (b) => b.evaluate(`(() => {
  const d = document.querySelector(${JSON.stringify(FENETRE)});
  if (!d) return null;
  const texte = (x) => (x?.textContent ?? '').trim().replace(/\\s+/g, ' ');
  const rangs = [...d.querySelectorAll('.phone-sync__row')].map((r) => ({ label: texte(r.querySelector('.phone-sync__row-label')), texte: texte(r.querySelector('.phone-sync__row-text')), noms: [...r.querySelectorAll('.phone-sync__names li')].map(texte) }));
  return {
    titre: texte(d.querySelector('.ui-dialog__head strong')),
    sousTitre: d.querySelector('.phone-sync__subtitle') ? texte(d.querySelector('.phone-sync__subtitle')) : null,
    phrases: [...d.querySelectorAll('.phone-sync__body > p')].map(texte),
    etapes: [...d.querySelectorAll('.phone-sync__steps li')].map(texte),
    dossier: d.querySelector('.phone-sync__folder') ? texte(d.querySelector('.phone-sync__folder')) : null,
    rangs,
    lignes: rangs.map((r) => r.label + ' : ' + r.texte),
    notes: [...d.querySelectorAll('.phone-sync__note')].map((n) => texte(n.querySelector(':scope > p'))),
    aides: [...d.querySelectorAll('p.phone-sync__hint')].map(texte),
    boutons: [...d.querySelectorAll('.phone-sync__actions button')].map(texte),
    boutonsCorps: [...d.querySelectorAll('.phone-sync__body button')].map(texte),
    tout: texte(d),
  };
})()`);
const montrer = (quoi, r) => {
  console.log(`  ${quoi} : ${r?.titre ?? '(fenêtre fermée)'}${r?.sousTitre ? ` — ${r.sousTitre}` : ''}`);
  for (const l of r?.phrases ?? []) console.log(`    | ${l}`);
  for (const l of r?.etapes ?? []) console.log(`    - ${l}`);
  if (r?.dossier) console.log(`    [${r.dossier}]`);
  for (const l of r?.lignes ?? []) console.log(`    · ${l}`);
  for (const n of r?.notes ?? []) console.log(`    ! ${n}`);
  console.log(`    boutons : ${(r?.boutons ?? []).join(' / ')}`);
};
/** Marque la rangée de boutons montrée : `attendre` ne prend que celle d'après (un résultat neuf, jamais l'ancien). */
const marquer = (b) => b.evaluate(`(() => { const r = document.querySelector('${FENETRE} .phone-sync__actions'); if (r) r.dataset.bancAncien = '1'; return true; })()`);
/** Attend que la fenêtre s'arrête sur une étape neuve, puis la relève. */
async function attendre(b, quoi, timeout = 60000) {
  await b.waitFor(`[...document.querySelectorAll('${FENETRE} .phone-sync__actions:not([data-banc-ancien]) button')].some((x) => ${JSON.stringify(ARRETS)}.includes(x.textContent.trim()))`, { timeout, label: quoi });
  await b.settle({ max: 300, label: `${quoi}, relevé` });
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
/** Une première synchronisation : l'écran de départ (`depart` le contrôle), puis « Commencer » ; rend l'écran et le compte rendu. */
async function synchroniserPremiere(b, quoi, depart = () => undefined) {
  const ecran = await synchroniser(b, quoi);
  check(`${quoi} : l'écran de départ d'abord (« Commencer »)`, (ecran?.boutons ?? []).includes('Commencer'), JSON.stringify(ecran?.boutons));
  depart(ecran);
  const compte = await repondre(b, 'Commencer', `${quoi}, compte rendu`);
  return { ecran, compte };
}
const fermerFenetre = async (b) => {
  await b.clickText('Fermer', `${FENETRE} .phone-sync__actions button`);
  await b.waitFor(`!document.querySelector(${JSON.stringify(FENETRE)})`, { timeout: 3000, label: 'fenêtre refermée' });
};
const aLigne = (r, ligne) => (r?.lignes ?? []).includes(ligne);
const rangDe = (r, label) => (r?.rangs ?? []).find((x) => x.label === label);
/** La fenêtre qui attend après une liaison tombée en route. */
const COUPEE = /^Le téléphone n'est plus relié : la synchronisation s'est arrêtée en route\. Ce qui est fait est gardé\. Elle reprend toute seule dès qu'il revient : écran allumé, Tracker affiché/;
const attenteCoupee = (r) => r?.titre === 'En attente de votre téléphone' && (r?.phrases ?? []).some((l) => COUPEE.test(l)) && JSON.stringify(r?.boutons) === JSON.stringify(['Annuler']);
/** Ce que la fenêtre ne dit plus par le Wi-Fi : le câble comme une chose à faire, l'outil de Google, le débogage USB. */
const CABLE = /câble USB|[dD]ébogage USB|Platform-Tools|outil gratuit de Google|adbIntrouvable|branchez/;
/** Page au repos puis dossiers immobiles 300 ms (l'écriture passe par le pont, que la page ne voit pas), `plafond` ms au plus. */
async function ecrituresFinies(b, dossiers, plafond, quoi) {
  const t0 = Date.now();
  await b.settle({ max: plafond, label: quoi });
  let vu = null;
  let depuis = Date.now();
  await b.waitFor(() => {
    let e;
    try { e = dossiers.map((d) => empreinte(d)).join('#'); } catch { depuis = Date.now(); return false; }
    if (e !== vu) { vu = e; depuis = Date.now(); return false; }
    return Date.now() - depuis >= 300;
  }, { timeout: Math.max(0, plafond - (Date.now() - t0)), every: 100, label: `${quoi}, disque immobile` });
}

// ---------- le pare-feu (cas 7) ----------
const sansPowershell = (quoi, p) => check(`${quoi} : aucun PowerShell lancé (journal de la coquille)`, !p.journal.some((l) => /powershell/i.test(l)), p.journal.join(' | '));
const autorisations = (p) => p.journal.filter((l) => /autorisation d'essai/.test(l));
/** Phrase dite avant la demande d'autorisation de Windows (`AUTHORIZATION_NOTICE`, `src/library/wirelessPhone.ts`). */
const ALLUMAGE = "Windows va vous demander d'autoriser Tracker sur le réseau, y compris les réseaux publics comme le partage de connexion : acceptez.";
/** 7a. par défaut : rien, et jamais de demande (sans-fil allumé dès le lancement ; joué dans le programme de la préparation). */
async function essai7a(b, p) {
  await ouvrirConnexion(b);
  await ecoute(b);
  await b.settle({ max: 1500, label: '7a' });
  const c = await carte(b);
  check("7a. par défaut (pare-feu d'essai ouvert) : ni message, ni bouton « Autoriser Tracker »", c.pareFeu === null && c.autoriser === null, JSON.stringify(c.pareFeu));
  check("7a. la coquille dit « pare-feu ouvert, autorisation accordee » dans son journal d'essai", p.journal.some((l) => /sans-fil d'essai : .*, pare-feu ouvert, autorisation accordee$/.test(l)), p.journal.join(' | '));
  check("7a. aucune demande d'autorisation", autorisations(p).length === 0, autorisations(p).join(' | '));
  sansPowershell('7a', p);
}

/** La préparation a son programme ; le cas 7a y est joué ensuite (sans-fil allumé dès le lancement), ce qui économise un lancement. */
async function fabriquerModeles() {
  const profil = dossier('prep-profil');
  const memoire = dossier('prep-memoire');
  const toutes = [...SESSIONS, QUATRIEME, CINQUIEME];
  const avec7a = veut('7');
  await avecProgramme(profil, memoire, avec7a ? { TRACKER_BANC_SANSFIL_ACTIF: '1' } : {}, avec7a ? ['préparation', '7a'] : 'préparation', async (b, p) => {
    await b.go('/voile', 5000);
    for (const [k, s] of toutes.entries()) {
      const gpx = traceDroite({ debutMs: debutDe(s), secondes: s.secondes, vitesse: 4, type: 'wingfoil', nom: 'wingfoil' });
      check(`préparation : import de la session ${k + 1}`, (await b.importGpx(gpx, `modele-${k + 1}.gpx`)) === 'ok');
      await b.waitFor(() => gpxsDe(memoire).length >= k + 1 && fichesDe(memoire).length >= k + 1, { timeout: 30000, label: `GPX et fiche ${k + 1}` });
    }
    await ecrituresFinies(b, [memoire], 3000, 'préparation');
    if (avec7a) {
      console.log('\n== 7a. Pare-feu par défaut (dans le programme de la préparation)');
      await essai7a(b, p);
    }
  });
  check(`préparation : ${toutes.length} sessions entières sortent du programme`, gpxsDe(memoire).length === toutes.length && fichesDe(memoire).length === toutes.length, `${gpxsDe(memoire).length} GPX, ${fichesDe(memoire).length} fiches`);
  MODELES = new Map(gpxsDe(memoire).map((nom) => {
    const fiche = join(memoire, 'sessions', nom.replace(/\.gpx$/, '.json'));
    return [lireJson(fiche)?.summary?.startMs, { nom, gpx: join(memoire, 'sessions', nom), fiche }];
  }));
  for (const s of [SESSIONS[2], CINQUIEME]) check(`préparation : la session du ${s.jour} dépasse 2 Mio (au moins trois blocs)`, MODELES.has(debutDe(s)) && statSync(MODELES.get(debutDe(s)).gpx).size > 2 * 1024 * 1024, MODELES.has(debutDe(s)) ? String(statSync(MODELES.get(debutDe(s)).gpx).size) : 'absente');
}

try {
  console.log('\n== Préparation : cinq sessions (dont deux de plus de 2 Mio) écrites par le programme');
  await fabriquerModeles();

  // ---------- 1. principal ----------
  console.log('\n== 1. Principal : allumage, fenêtre, codes faux, appairage, première synchronisation, secrets, retour par le jeton, Retirer');
  if (veut('1')) {
    const profil = dossier('p1-profil');
    const memoire = dossier('p1-memoire');
    const tel = fabriquerTelephone('p1-tel', SESSIONS);
    const secretsProfil = () => arbre(join(profil, 'sansfil')) ?? [];
    await avecProgramme(profil, memoire, {}, '1', async (b, p) => {
      await ouvrirConnexion(b);
      let c = await carte(b);
      console.log(`  carte, éteinte : ${JSON.stringify(c.texte)}`);
      check('1a. la carte « Téléphone » est là, case « Relier le téléphone sans câble » décochée', c.titre === 'Téléphone' && c.coche === false && c.caseTexte === 'Relier le téléphone sans câble', JSON.stringify({ titre: c.titre, coche: c.coche, caseTexte: c.caseTexte }));
      const connexion = await b.evaluate(`(() => {
        const corps = document.querySelector('.wireless-card')?.closest('.settings-block__body');
        if (!corps) return null;
        return { titres: [...corps.querySelectorAll('.ui-eyebrow')].map((x) => x.textContent.trim()), texte: corps.innerText };
      })()`);
      check("1a. le bloc Connexion : « Téléphone », « Application du téléphone » (lot 249), puis « Ceintures et montres » et « Sur l'application Android seulement. »", JSON.stringify(connexion?.titres) === JSON.stringify(['Téléphone', 'Application du téléphone', 'Ceintures et montres']) && /Sur l'application Android seulement\./.test(connexion?.texte ?? ''), JSON.stringify(connexion?.titres));
      check('1a. le paragraphe replié « Par câble (avancé) » est là, fermé, et ne dit le débogage USB que dedans', c.cable !== null && c.cable.resume === 'Par câble (avancé)' && c.cable.ouvert === false && /Débogage USB/.test(c.cable.texte) && !/Débogage USB/.test(c.texte), JSON.stringify(c.cable));
      check('1a. la phrase d\'état dit que le sans-fil est éteint', c.statut === 'Le sans-fil est éteint : le téléphone ne peut pas se présenter à cet ordinateur.', c.statut);
      check('1a. sous la case, la phrase prévient que Windows va demander l\'autorisation, réseaux publics compris', c.aide === ALLUMAGE, c.aide);
      check('1a. la carte dit comment relier et synchroniser (un code, le même réseau, « Synchroniser » en haut de l’écran, lot 257)', c.texte.includes("Reliez votre téléphone une fois, par un code. Ensuite, ouvrez Tracker sur le téléphone, sur le même réseau que cet ordinateur (la même box Wi-Fi, ou un partage de connexion), puis cliquez sur « Synchroniser », en haut de l'écran, à côté d'« Itinéraires »."), c.texte);
      check('1a. ni message de pare-feu ni « Autoriser Tracker » (pare-feu d\'essai ouvert)', c.pareFeu === null && c.autoriser === null && !c.boutons.includes('Autoriser Tracker'), JSON.stringify(c.pareFeu));
      check('1a. ni « Relier un téléphone » ni liste tant que le sans-fil est éteint', !c.boutons.includes('Relier un téléphone') && c.telephones.length === 0 && !/Téléphones reliés/.test(c.texte), c.boutons.join('/'));
      check('1a. aucun secret dans le profil tant que rien n\'est allumé', secretsProfil().length === 0, secretsProfil().join(','));
      check('1a. à côté du bouton « Synchroniser avec le téléphone », rien ne dit « relié »', (await relie(b)) === null);

      // -- allumer
      check('1b. clic sur la case « Relier le téléphone sans câble »', (await b.click('.wireless-card__toggle')) === 'ok');
      await ecoute(b);
      c = await carte(b);
      console.log(`  carte, allumée : ${JSON.stringify(c.texte)}`);
      check('1b. la case est cochée, « Prêt : Tracker attend votre téléphone. »', c.coche === true && c.statut === PRET, `${c.coche} ${c.statut}`);
      check('1b. la phrase de Windows sous la case a disparu (le sans-fil est allumé)', c.aide === null && !c.texte.includes(ALLUMAGE), c.aide);
      check('1b. pare-feu d\'essai ouvert : aucun message de Windows ni « Autoriser Tracker »', c.pareFeu === null && c.autoriser === null);
      check('1b. « Téléphones reliés » : « Aucun téléphone relié pour l\'instant. »', /Téléphones reliés/.test(c.texte) && /Aucun téléphone relié pour l'instant\./.test(c.texte), c.texte);
      check('1b. « Relier un téléphone » est offert', c.boutons.includes('Relier un téléphone'), c.boutons.join('/'));
      await b.waitFor(() => ['certificat.pem', 'cle.bin', 'reglages.json'].every((f) => secretsProfil().includes(f)), { timeout: 8000, label: 'secrets du profil' });
      check('1b. le profil porte le dossier de secrets du sans-fil (certificat.pem, cle.bin, reglages.json)', ['certificat.pem', 'cle.bin', 'reglages.json'].every((f) => secretsProfil().includes(f)), secretsProfil().join(','));

      // -- première fenêtre : trois codes faux
      c = await ouvrirFenetreLiaison(b, '1c');
      console.log(`  fenêtre : adresse ${c.adresse}, code ${c.code}, temps restant ${c.decompte}`);
      let ad = adresseDe(c);
      check('1c. l\'adresse est celle du PC et le port, « 127.0.0.1:<port> »', ad !== null && ad.hote === '127.0.0.1' && ad.port > 1023, c.adresse);
      check('1c. le code est de 6 chiffres', /^\d{6}$/.test(c.code ?? ''), c.code);
      check('1c. le temps restant est de 2 minutes au plus et plus d\'1 min 30', secondes(c.decompte) !== null && secondes(c.decompte) <= 120 && secondes(c.decompte) >= 90, c.decompte);
      check('1c. la phrase dit d\'ouvrir Tracker sur le téléphone, Réglages › Connexion, et de taper le code', c.texte.includes('Sur le téléphone, ouvrez Tracker, puis Réglages › Connexion, et tapez le code.'), c.texte);
      const avantDecompte = secondes(c.decompte);
      await b.waitFor(`(() => { const m = /^(\\d+):(\\d\\d)$/.exec(document.querySelector('.wireless-card__countdown')?.textContent.trim() ?? ''); return m !== null && Number(m[1]) * 60 + Number(m[2]) < ${avantDecompte}; })()`, { timeout: 2500, label: 'décompte qui baisse' });
      c = await carte(b);
      check('1c. le décompte baisse', secondes(c.decompte) !== null && secondes(c.decompte) < avantDecompte, `${avantDecompte} puis ${c.decompte}`);
      const mauvais = c.code === '000000' ? '000001' : '000000';
      const essais = [];
      for (let k = 1; k <= 3; k++) essais.push(await tenter(() => new FauxTelephone({ dossier: tel, nom: `Intrus ${k}`, delaiMs: 5000 }).appairer(ad.hote, ad.port, mauvais)));
      console.log(`  trois codes faux : ${JSON.stringify(essais.map((e) => e.refus ?? e.erreur))}`);
      check('1d. chacun des trois codes faux est refusé (raison « code »)', essais.every((e) => e.refus === 'code'), JSON.stringify(essais.map((e) => e.refus ?? e.erreur)));
      await b.waitFor(`/La fenêtre s'est fermée sans téléphone relié/.test(document.querySelector('.wireless-card__result')?.textContent ?? '')`, { timeout: 8000, label: 'fenêtre fermée' });
      await b.waitFor(`/3 codes faux reçus/.test(document.querySelector('.wireless-card__wrong-codes')?.textContent ?? '')`, { timeout: 8000, label: 'origine des codes faux' });
      c = await carte(b);
      check('1d. la page dit d\'où venaient les codes faux : « 3 codes faux reçus, le dernier de l\'appareil 127.0.0.1. »', c.codesFaux === "3 codes faux reçus, le dernier de l'appareil 127.0.0.1.", c.codesFaux);
      check('1d. la page dit que la fenêtre s\'est fermée sans téléphone relié, et quoi faire', c.resultat === "La fenêtre s'est fermée sans téléphone relié. Cliquez de nouveau sur « Relier un téléphone » et vérifiez le code tapé.", c.resultat);
      check('1d. le code n\'est plus affiché', c.code === null, c.code);
      const tardif = await tenter(() => new FauxTelephone({ dossier: tel, nom: 'Trop tard', delaiMs: 5000 }).appairer(ad.hote, ad.port, '123456'));
      check('1d. un téléphone qui se présente après la fermeture est refusé (raison « fenetre »)', tardif.refus === 'fenetre', JSON.stringify(tardif));
      check('1d. aucun téléphone relié, rien rangé', (await carte(b)).telephones.length === 0 && gpxsDe(memoire).length === 0);

      // -- seconde fenêtre : un code faux, puis le bon
      c = await ouvrirFenetreLiaison(b, '1e. nouvelle fenêtre');
      ad = adresseDe(c);
      const code = c.code;
      const un = await tenter(() => new FauxTelephone({ dossier: tel, nom: 'Intrus 4', delaiMs: 5000 }).appairer(ad.hote, ad.port, code === '000000' ? '000001' : '000000'));
      check('1e. un code faux est refusé (raison « code »), la fenêtre reste ouverte', un.refus === 'code' && (await carte(b)).code === code, JSON.stringify(un));
      await b.waitFor(`/Code faux reçu de l'appareil/.test(document.querySelector('.wireless-card__wrong-codes')?.textContent ?? '')`, { timeout: 8000, label: 'origine du code faux' });
      c = await carte(b);
      check('1e. la page dit d\'où venait le code faux : « Code faux reçu de l\'appareil 127.0.0.1. »', c.codesFaux === "Code faux reçu de l'appareil 127.0.0.1.", c.codesFaux);
      let faux = new FauxTelephone({ dossier: tel, delaiMs: 15000 });
      const bon = await tenter(() => faux.appairer(ad.hote, ad.port, code));
      check('1e. le bon code appaire le téléphone d\'essai', Boolean(bon.liaison), JSON.stringify(bon));
      const jetonHex = faux.memoire?.jeton ?? null;
      check('1e. le téléphone garde un jeton de 256 bits (64 caractères hexadécimaux)', /^[0-9a-f]{64}$/.test(jetonHex ?? ''), jetonHex ?? '(aucun)');
      await b.waitFor(`/Téléphone .* relié\\./.test(document.querySelector('.wireless-card__result')?.textContent ?? '')`, { timeout: 8000, label: 'téléphone relié' });
      c = await carte(b);
      console.log(`  après l'appairage : ${JSON.stringify(c.resultat)} ; téléphones ${JSON.stringify(c.telephones)}`);
      check('1e. la page dit « Téléphone Téléphone d\'essai relié. »', c.resultat === "Téléphone Téléphone d'essai relié.", c.resultat);
      check('1e. la liste porte « Téléphone d\'essai », relié en ce moment', c.telephones.length === 1 && /Téléphone d'essai/.test(c.telephones[0]) && /relié en ce moment/.test(c.telephones[0]), JSON.stringify(c.telephones));

      // -- arrivée : « <nom> relié » à côté du bouton, rien ne se copie seul
      const n1 = await attendreRelie(b, 'téléphone relié à côté du bouton');
      check(`1f. à côté du bouton « Synchroniser avec le téléphone », la ligne dit « ${LIGNE_RELIE} »`, n1 === LIGNE_RELIE, n1);
      const avantTel = empreinte(tel);
      await b.wait(2000); // attente fixe voulue : elle prouve que rien ne se lance à l'arrivée
      check('1f. l\'arrivée ne range rien : sessions/ vide, ni synchro/, ni copie de sécurité, ni fenêtre, téléphone intact', sessionsDe(memoire).length === 0 && !existsSync(join(memoire, 'synchro')) && copiesDe(profil).length === 0 && (await releve(b)) === null && empreinte(tel) === avantTel, (arbre(memoire) ?? []).join(','));

      // -- première synchronisation par le Wi-Fi
      const dossierCopies = join(profil, 'Documents-essai', 'Tracker-copies');
      const marqueurAvant = readFileSync(join(tel, 'tracker.json'), 'utf8');
      const { compte: f1 } = await synchroniserPremiere(b, '1f', (d) => {
        check(`1f. l'écran de départ : « Première synchronisation avec « ${NOM_FAUX} » », sous-titre « ${NOM_FAUX} · par le Wi-Fi »`, d?.titre === `Première synchronisation avec « ${NOM_FAUX} »` && d?.sousTitre === `${NOM_FAUX} · par le Wi-Fi`, JSON.stringify([d?.titre, d?.sousTitre]));
        check('1f. l\'écran de départ dit que chaque appareil reçoit ce qui lui manque, et montre le dossier de la copie de sécurité', (d?.phrases ?? []).includes('Chaque appareil va recevoir ce qui lui manque. Rien ne sera supprimé.') && (d?.phrases ?? []).includes('Avant de commencer, Tracker copie les deux mémoires par sécurité dans :') && (d?.dossier ?? '').toLowerCase() === dossierCopies.toLowerCase(), JSON.stringify([d?.phrases, d?.dossier]));
        check('1f. rien n\'est fait avant « Commencer » : ni copie, ni identifiant sur le téléphone, ni session', copiesDe(profil).length === 0 && !('id' in (marqueurDe(tel) ?? {})) && sessionsDe(memoire).length === 0 && empreinte(tel) === avantTel);
      });
      check('1f. titre « Synchronisation terminée », sous-titre « Téléphone d\'essai · par le Wi-Fi »', f1?.titre === 'Synchronisation terminée' && f1?.sousTitre === `${NOM_FAUX} · par le Wi-Fi`, JSON.stringify([f1?.titre, f1?.sousTitre]));
      check('1f. ligne « Reçu du téléphone : 3 sessions », avec leurs trois noms', aLigne(f1, 'Reçu du téléphone : 3 sessions') && rangDe(f1, 'Reçu du téléphone')?.noms.length === 3, JSON.stringify(f1?.rangs));
      check('1f. « Première synchronisation : rien n\'a été supprimé. » et « Copie de sécurité : »', (f1?.phrases ?? []).includes("Première synchronisation : rien n'a été supprimé.") && (f1?.phrases ?? []).includes('Copie de sécurité :'), JSON.stringify(f1?.phrases));
      check('1f. « Ouvrir le dossier » sous le dossier, et « Fermer » seul en bas', JSON.stringify(f1?.boutonsCorps) === JSON.stringify(['Ouvrir le dossier']) && JSON.stringify(f1?.boutons) === JSON.stringify(['Fermer']), JSON.stringify([f1?.boutonsCorps, f1?.boutons]));
      check('1f. rien ne parle du câble ni de l\'outil de Google', !CABLE.test(f1?.tout ?? ''), f1?.tout);
      await ecrituresFinies(b, [memoire, tel], 3000, '1f. après la synchronisation');
      verifierRangees('1f', memoire, tel, SESSIONS);
      const copies = copiesDe(profil);
      check('1f. une seule copie de sécurité sous Documents/Tracker-copies, avec ordinateur/ et telephone/', copies.length === 1 && existsSync(join(dossierCopies, copies[0], 'ordinateur')) && existsSync(join(dossierCopies, copies[0], 'telephone')), copies.join(','));
      if (copies.length === 1) {
        const copieTel = join(dossierCopies, copies[0], 'telephone');
        check('1f. la copie du téléphone est entière : ses trois sessions, son marqueur d\'avant, son fichier de la racine', gpxsDe(copieTel).length === 3 && fichesDe(copieTel).length === 3 && readFileSync(join(copieTel, 'tracker.json'), 'utf8') === marqueurAvant && existsSync(join(copieTel, 'notes-perso.txt')), (arbre(copieTel) ?? []).join(' | '));
        check('1f. la grosse session est dans la copie, octet pour octet', existsSync(join(copieTel, 'sessions', nomFichier(SESSIONS[2]))) && readFileSync(join(copieTel, 'sessions', nomFichier(SESSIONS[2]))).equals(octetsDe(tel, nomFichier(SESSIONS[2]))));
        check('1f. la copie ne porte aucun temporaire', temporaires(join(dossierCopies, copies[0])).length === 0);
      }
      const m1 = marqueurDe(tel);
      check('1f. identifiant et instant de la synchronisation posés dans tracker.json du faux téléphone, format et version gardés', typeof m1?.id === 'string' && m1.id !== '' && typeof m1?.synchro === 'number' && m1.format === 'tracker-memoire' && m1.version === 1, JSON.stringify(m1));
      check('1f. la base de la paire est sur l\'ordinateur, sans témoin d\'interruption', existsSync(join(memoire, 'synchro', `${m1?.id}.json`)) && !existsSync(join(memoire, 'synchro', 'en-cours.json')), (arbre(join(memoire, 'synchro')) ?? []).join(','));
      check('1f. aucun provisoire sur le téléphone, rien à la corbeille de l\'ordinateur', temporaires(tel).length === 0 && corbeilleDe(memoire).entries.length === 0, temporaires(tel).join(','));
      await fermerFenetre(b);

      // -- secrets : le jeton n'est ni dans la mémoire, ni dans la page, ni en clair dans le profil
      const jetonOctets = Buffer.from(jetonHex ?? '', 'hex');
      const condense = createHash('sha256').update(jetonOctets).digest();
      console.log(`  secrets du profil : ${secretsProfil().join(', ')}`);
      check('1g. aucun fichier de la mémoire ne porte le jeton (ni en hexadécimal, ni en octets)', contenant(memoire, [jetonHex, jetonOctets]).length === 0, contenant(memoire, [jetonHex, jetonOctets]).join(','));
      check('1g. la mémoire ne porte ni dossier « sansfil », ni certificat, ni clé, ni registre de téléphones', !(arbre(memoire) ?? []).some((f) => /sansfil|certificat\.pem|cle\.bin|telephones\.json/i.test(f)), (arbre(memoire) ?? []).join(','));
      check('1g. ni clé ni certificat PEM dans un fichier de la mémoire', contenant(memoire, ['-----BEGIN']).length === 0, contenant(memoire, ['-----BEGIN']).join(','));
      check('1g. le profil garde le registre des téléphones', secretsProfil().includes('telephones.json'), secretsProfil().join(','));
      const dansProfil = contenant(join(profil, 'sansfil'), [jetonHex, jetonOctets]);
      check('1g. le jeton n\'est en clair dans aucun fichier du profil (le PC n\'en garde que le condensé)', dansProfil.length === 0, dansProfil.join(','));
      const hachage = contenant(join(profil, 'sansfil'), [condense.toString('hex'), condense.toString('base64'), condense]);
      check('1g. le condensé SHA-256 du jeton est dans le registre du profil', hachage.includes('telephones.json'), hachage.join(','));
      const dansPage = await b.evaluate(`JSON.stringify([document.documentElement.innerHTML, JSON.stringify(localStorage)]).includes(${JSON.stringify(jetonHex)})`);
      check('1g. le jeton n\'est jamais dans la page (HTML, stockage de la page)', dansPage === false);

      // -- le même téléphone se représente par son jeton ; seconde synchronisation
      const cote = faux.memoire;
      bon.liaison.fermer();
      await attendreLiaisonFinie(b);
      c = await carte(b);
      check('1h. la liste ne dit plus « relié en ce moment » : « vu pour la dernière fois le … »', c.telephones.length === 1 && /vu pour la dernière fois le/.test(c.telephones[0]), JSON.stringify(c.telephones));
      await attendreNonRelie(b, 'départ annoncé à côté du bouton');
      check('1h. le départ est annoncé : la ligne à côté du bouton ne dit plus « relié »', (await relie(b)) === null);
      faux = new FauxTelephone({ dossier: tel, memoire: cote, delaiMs: 15000 });
      const retour = await tenter(() => faux.connecter(ad.hote, ad.port));
      check('1h. le téléphone se présente par son jeton, sans code', Boolean(retour.liaison), JSON.stringify(retour));
      check(`1h. la ligne redit « ${LIGNE_RELIE} »`, (await attendreRelie(b, 'seconde arrivée')) === LIGNE_RELIE);
      c = await carte(b);
      check('1h. la liste redit « relié en ce moment », un seul téléphone (pas de doublon)', c.telephones.length === 1 && /relié en ce moment/.test(c.telephones[0]), JSON.stringify(c.telephones));
      poserSession(tel, QUATRIEME);
      const f2 = await synchroniser(b, '1i, par le jeton');
      check('1i. sans écran de départ : « Synchronisation terminée », ligne « Reçu du téléphone : 1 session », un seul nom', f2?.titre === 'Synchronisation terminée' && aLigne(f2, 'Reçu du téléphone : 1 session') && rangDe(f2, 'Reçu du téléphone')?.noms.length === 1, JSON.stringify([f2?.titre, f2?.rangs]));
      check('1i. ni « Première synchronisation », ni seconde copie de sécurité', !(f2?.phrases ?? []).some((l) => /Première synchronisation|Copie de sécurité/.test(l)) && copiesDe(profil).length === 1, JSON.stringify(f2?.phrases));
      await ecrituresFinies(b, [memoire, tel], 3000, '1i. après la synchronisation');
      verifierRangees('1i', memoire, tel, [...SESSIONS, QUATRIEME]);
      await fermerFenetre(b);

      // -- retirer le téléphone
      const rangeesAvantRetrait = empreinte(join(memoire, 'sessions'));
      const retirer = `.wireless-card__phones button[aria-label="Retirer le téléphone ${NOM_FAUX}"]`;
      check('1j. un bouton « Retirer » (« Retirer le téléphone Téléphone d\'essai ») est offert', (await b.evaluate(`Boolean(document.querySelector(${JSON.stringify(retirer)}))`)) === true);
      check('1j. clic « Retirer »', (await b.click(retirer)) === 'ok');
      await b.waitFor(`/Aucun téléphone relié pour l'instant\\./.test(document.querySelector('.wireless-card')?.innerText ?? '')`, { timeout: 8000, label: 'liste vide' });
      const fermeeRetrait = await Promise.race([retour.liaison.fermee, pause(8000).then(() => null)]);
      console.log(`  liaison après « Retirer » : ${JSON.stringify(fermeeRetrait)}`);
      check('1j. la liaison en cours est fermée par le PC', typeof fermeeRetrait === 'string', String(fermeeRetrait));
      const refuse = await tenter(() => new FauxTelephone({ dossier: tel, memoire: cote, delaiMs: 5000 }).connecter(ad.hote, ad.port));
      check('1j. le téléphone retiré est refusé (raison « jeton »)', refuse.refus === 'jeton', JSON.stringify(refuse));
      await attendreNonRelie(b, 'plus de téléphone relié après le retrait');
      check('1j. plus de « relié » à côté du bouton, le disque n\'a pas changé', (await relie(b)) === null && empreinte(join(memoire, 'sessions')) === rangeesAvantRetrait);
      const registre = readFileSync(join(profil, 'sansfil', 'telephones.json'), 'utf8');
      check('1j. le registre du profil ne garde plus le condensé du jeton', !registre.includes(condense.toString('hex')) && !registre.includes(condense.toString('base64')), registre.slice(0, 200));
      sansPowershell('1', p);
    });
  }

  // ---------- 2. fenêtre expirée ----------
  console.log('\n== 2. Fenêtre de liaison expirée (4 s)');
  if (veut('2')) {
    const profil = dossier('p2-profil');
    const memoire = dossier('p2-memoire');
    const tel = fabriquerTelephone('p2-tel', SESSIONS.slice(0, 2));
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1', TRACKER_BANC_SANSFIL_FENETRE_MS: '4000' }, '2', async (b) => {
      await ouvrirConnexion(b);
      await ecoute(b);
      let c = await carte(b);
      check('2a. sans-fil allumé dès le lancement (case cochée)', c.coche === true);
      c = await ouvrirFenetreLiaison(b, '2a');
      const ad = adresseDe(c);
      const code = c.code;
      console.log(`  fenêtre : adresse ${c.adresse}, code ${code}, temps restant ${c.decompte}`);
      check('2a. le temps restant est de 4 s au plus', secondes(c.decompte) !== null && secondes(c.decompte) <= 4, c.decompte);
      await b.waitFor(`/La fenêtre s'est fermée sans téléphone relié/.test(document.querySelector('.wireless-card__result')?.textContent ?? '')`, { timeout: 10000, label: 'échéance' });
      c = await carte(b);
      check('2b. la page dit que la fenêtre s\'est fermée sans téléphone relié', /Cliquez de nouveau sur « Relier un téléphone »/.test(c.resultat ?? ''), c.resultat);
      check('2b. le code a disparu de la page', c.code === null);
      const r = await tenter(() => new FauxTelephone({ dossier: tel, delaiMs: 5000 }).appairer(ad.hote, ad.port, code));
      check('2c. le bon code, après l\'échéance, est refusé (raison « fenetre »)', r.refus === 'fenetre', JSON.stringify(r));
      c = await carte(b);
      check('2c. aucun téléphone relié', c.telephones.length === 0 && /Aucun téléphone relié pour l'instant\./.test(c.texte), JSON.stringify(c.telephones));
      check('2c. rien n\'est rangé sur le PC', sessionsDe(memoire).length === 0, sessionsDe(memoire).join(','));
      const registre = join(profil, 'sansfil', 'telephones.json');
      check('2c. le registre du profil ne porte aucun téléphone', !existsSync(registre) || !/"id"/.test(readFileSync(registre, 'utf8')), existsSync(registre) ? readFileSync(registre, 'utf8') : '');
      // Une fenêtre neuve accepte de nouveau (l'échéance ne bloque rien).
      const c2 = await ouvrirFenetreLiaison(b, '2d. nouvelle fenêtre');
      const ad2 = adresseDe(c2);
      const r2 = await tenter(() => new FauxTelephone({ dossier: tel, delaiMs: 15000 }).appairer(ad2.hote, ad2.port, c2.code));
      check('2d. dans la fenêtre neuve, le bon code appaire', Boolean(r2.liaison), JSON.stringify(r2));
      check(`2d. à l'arrivée la ligne dit « ${LIGNE_RELIE} », rien n'est rangé`, (await attendreRelie(b, 'arrivée')) === LIGNE_RELIE && sessionsDe(memoire).length === 0);
      const { compte: f } = await synchroniserPremiere(b, '2d');
      check('2d. « Synchroniser » : ligne « Reçu du téléphone : 2 sessions »', aLigne(f, 'Reçu du téléphone : 2 sessions'), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '2d. après la synchronisation');
      verifierRangees('2d', memoire, tel, SESSIONS.slice(0, 2));
      await fermerFenetre(b);
      r2.liaison?.fermer?.();
    });
  }

  // ---------- 3. coupure en pleine lecture, puis quatre de suite ----------
  console.log('\n== 3. Liaison coupée en pleine lecture (au milieu d\'un gros fichier), reprise seule ; puis quatre coupures de suite');
  if (veut('3')) {
    const profil = dossier('p3-profil');
    const memoire = dossier('p3-memoire');
    const tel = fabriquerTelephone('p3-tel', SESSIONS.slice(0, 2));
    const temps = [];
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1' }, '3', async (b, p) => {
      const premier = new FauxTelephone({ dossier: tel, delaiMs: 15000 });
      const { ad, liaison } = await relier(b, premier, '3a');
      // La première synchronisation sans coupure : la paire existe, la suivante ne refait pas de copie de sécurité.
      const { compte: f0 } = await synchroniserPremiere(b, '3a, première synchronisation');
      check('3a. « Reçu du téléphone : 2 sessions »', aLigne(f0, 'Reçu du téléphone : 2 sessions'), JSON.stringify(f0?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '3a. après la synchronisation');
      await fermerFenetre(b);
      liaison.fermer();
      await attendreLiaisonFinie(b);

      // -- le gros fichier arrive sur le téléphone ; le téléphone qui revient coupe au milieu de sa lecture
      poserSession(tel, SESSIONS[2]);
      const avantTel = empreinte(tel, horsMarqueur);
      const coupeur = new FauxTelephone({ dossier: tel, memoire: premier.memoire, coupureApresBlocs: 2, delaiMs: 15000 });
      const lien = await tenter(() => coupeur.connecter(ad.hote, ad.port));
      check('3b. le téléphone qui coupe se présente par son jeton', Boolean(lien.liaison), JSON.stringify(lien));
      await attendreRelie(b, '3b, arrivée');
      let f = await synchroniser(b, '3b, coupure');
      check('3b. la fenêtre attend : « Le téléphone n\'est plus relié : la synchronisation s\'est arrêtée en route. Ce qui est fait est gardé. Elle reprend toute seule dès qu\'il revient : écran allumé, Tracker affiché… », « Annuler » seul', attenteCoupee(f), JSON.stringify(f));
      check('3b. la coupure est tombée en pleine lecture (deux blocs envoyés, le troisième jamais)', coupeur.blocsEnvoyes === 2, String(coupeur.blocsEnvoyes));
      const rangees = gpxsDe(memoire);
      check('3c. le gros fichier n\'est pas rangé (ni entier, ni à moitié)', !rangees.includes(nomFichier(SESSIONS[2])), rangees.join(','));
      check('3c. pas plus de fiches que de GPX (aucune moitié de session)', fichesDe(memoire).length === rangees.length, `${fichesDe(memoire).length} fiches, ${rangees.length} GPX`);
      check('3c. aucun temporaire dans la mémoire ni dans le profil', temporaires(memoire).length === 0 && temporaires(profil).length === 0, `${temporaires(memoire)} ${temporaires(profil)}`);
      const dansTemp = (arbre(p.temp) ?? []).filter((x) => !x.endsWith('/'));
      temps.push(...dansTemp);
      check('3c. aucun fichier de session ni temporaire dans le dossier temporaire du programme', !dansTemp.some((x) => /\.tracker-|\.gpx$/i.test(x)), dansTemp.join(','));
      check("3c. rien n'est écrit sur le téléphone hors de son marqueur (fichiers, tailles, dates)", empreinte(tel, horsMarqueur) === avantTel, ecart(avantTel, empreinte(tel, horsMarqueur)));
      // -- la liaison suivante, sans coupure : la fenêtre repart seule et finit
      await marquer(b);
      const complet = new FauxTelephone({ dossier: tel, memoire: premier.memoire, delaiMs: 15000 });
      const retour = await tenter(() => complet.connecter(ad.hote, ad.port));
      check('3d. le téléphone se représente par son jeton', Boolean(retour.liaison), JSON.stringify(retour));
      f = await attendre(b, '3d, reprise seule');
      check('3d. la reprise s\'est faite seule : « Synchronisation terminée », « Reçu du téléphone : 1 session », « Fermer » seul', f?.titre === 'Synchronisation terminée' && aLigne(f, 'Reçu du téléphone : 1 session') && JSON.stringify(f?.boutons) === JSON.stringify(['Fermer']), JSON.stringify([f?.titre, f?.lignes, f?.boutons]));
      check('3d. la coupure n\'est plus dite comme un arrêt', !/n'est plus relié|Synchronisation arrêtée/.test(f?.tout ?? ''), JSON.stringify(f?.phrases));
      await ecrituresFinies(b, [memoire, tel], 3000, '3d. après la reprise');
      verifierRangees('3d', memoire, tel, SESSIONS);
      await fermerFenetre(b);
      retour.liaison?.fermer?.();
      await attendreLiaisonFinie(b);

      // -- quatre coupures de suite : trois reprises seules, puis l'arrêt se dit
      poserSession(tel, CINQUIEME);
      const avantTel2 = empreinte(tel, horsMarqueur);
      const coupeurN = () => new FauxTelephone({ dossier: tel, memoire: premier.memoire, coupureApresBlocs: 1, delaiMs: 15000 });
      const l1 = await tenter(() => coupeurN().connecter(ad.hote, ad.port));
      check('3e. coupure 1 : le téléphone se présente par son jeton', Boolean(l1.liaison), JSON.stringify(l1));
      await attendreRelie(b, '3e, arrivée');
      f = await synchroniser(b, '3e, coupure 1');
      check('3e. coupure 1 : la fenêtre attend (« Annuler » seul)', attenteCoupee(f), JSON.stringify(f));
      for (let k = 2; k <= 3; k++) {
        await marquer(b);
        const lk = await tenter(() => coupeurN().connecter(ad.hote, ad.port));
        check(`3e. coupure ${k} : le téléphone revient par son jeton`, Boolean(lk.liaison), JSON.stringify(lk));
        f = await attendre(b, `3e, coupure ${k}`);
        check(`3e. coupure ${k} : la reprise s'est faite seule, puis la fenêtre attend de nouveau (« Annuler » seul)`, attenteCoupee(f), JSON.stringify(f));
      }
      await marquer(b);
      const l4 = await tenter(() => coupeurN().connecter(ad.hote, ad.port));
      check('3f. quatrième liaison : le téléphone revient par son jeton', Boolean(l4.liaison), JSON.stringify(l4));
      f = await attendre(b, '3f, après la quatrième coupure');
      check('3f. « Synchronisation arrêtée » et l\'encadré « Le téléphone n\'est plus relié : la synchronisation s\'est arrêtée en route. Ce qui est fait est gardé. »', f?.titre === 'Synchronisation arrêtée' && (f?.notes ?? []).includes("Le téléphone n'est plus relié : la synchronisation s'est arrêtée en route. Ce qui est fait est gardé."), JSON.stringify([f?.titre, f?.notes]));
      check('3f. boutons « Recommencer » puis « Fermer » (jamais « Réessayer »)', JSON.stringify(f?.boutons) === JSON.stringify(['Recommencer', 'Fermer']), JSON.stringify(f?.boutons));
      check("3f. rien n'est rangé à moitié : aucun temporaire, autant de fiches que de GPX, la cinquième absente, rien d'écrit sur le téléphone hors de son marqueur", temporaires(memoire).length === 0 && fichesDe(memoire).length === gpxsDe(memoire).length && !gpxsDe(memoire).includes(nomFichier(CINQUIEME)) && empreinte(tel, horsMarqueur) === avantTel2, `${gpxsDe(memoire).length} GPX, ${fichesDe(memoire).length} fiches ; ${ecart(avantTel2, empreinte(tel, horsMarqueur))}`);
      f = await repondre(b, 'Recommencer', '3g. « Recommencer »');
      check('3g. le téléphone parti, la fenêtre l\'attend (« Annuler » seul)', f?.titre === 'En attente de votre téléphone' && JSON.stringify(f?.boutons) === JSON.stringify(['Annuler']), JSON.stringify([f?.titre, f?.boutons]));
      await marquer(b);
      const fin = await tenter(() => new FauxTelephone({ dossier: tel, memoire: premier.memoire, delaiMs: 15000 }).connecter(ad.hote, ad.port));
      check('3g. un téléphone qui ne coupe pas revient par son jeton', Boolean(fin.liaison), JSON.stringify(fin));
      f = await attendre(b, '3g, reprise complète');
      check('3g. « Synchronisation terminée », « Reçu du téléphone : 1 session », « Fermer » seul', f?.titre === 'Synchronisation terminée' && aLigne(f, 'Reçu du téléphone : 1 session') && JSON.stringify(f?.boutons) === JSON.stringify(['Fermer']), JSON.stringify([f?.titre, f?.lignes, f?.boutons]));
      await ecrituresFinies(b, [memoire, tel], 3000, '3g. après la synchronisation');
      verifierRangees('3g', memoire, tel, [...SESSIONS, CINQUIEME]);
      await fermerFenetre(b);
      fin.liaison?.fermer?.();
    });
    console.log(`  dossier temporaire du programme : ${temps.join(', ') || '(vide)'}`);
  }

  // ---------- 4. dans les deux sens ----------
  console.log('\n== 4. Dans les deux sens : première synchronisation, second clic, itinéraires, suppressions de chaque côté');
  if (veut('4')) {
    const profil = dossier('p4-profil');
    // Le gros fichier est sur l'ordinateur : il part vers le téléphone en trois blocs.
    const memoire = fabriquerMemoirePc('p4-memoire', [SESSIONS[2], QUATRIEME]);
    const tel = fabriquerTelephone('p4-tel', [SESSIONS[0], SESSIONS[1]]);
    const COMMUNS = ['Itin commun 1', 'Itin commun 2', 'Itin commun 3', 'Itin commun 4'];
    for (const n of COMMUNS) { poserIti(tel, n); poserIti(memoire, n); }
    poserIti(tel, 'Itin telephone');
    poserIti(memoire, 'Itin ordinateur');
    const TOUTES = [...SESSIONS, QUATRIEME];
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1' }, '4', async (b) => {
      const faux = new FauxTelephone({ dossier: tel, delaiMs: 15000 });
      const { liaison } = await relier(b, faux, '4a');
      let { compte: f } = await synchroniserPremiere(b, '4b, première synchronisation');
      check('4b. « Reçu du téléphone : 2 sessions, 1 itinéraire » et « Envoyé au téléphone : 2 sessions, 1 itinéraire », avec leurs noms', aLigne(f, 'Reçu du téléphone : 2 sessions, 1 itinéraire') && rangDe(f, 'Reçu du téléphone')?.noms.includes('Itin telephone') && aLigne(f, 'Envoyé au téléphone : 2 sessions, 1 itinéraire') && rangDe(f, 'Envoyé au téléphone')?.noms.includes('Itin ordinateur'), JSON.stringify(f?.rangs));
      check('4b. aucune autre ligne, aucun encadré', (f?.lignes ?? []).length === 2 && (f?.notes ?? []).length === 0, JSON.stringify([f?.lignes, f?.notes]));
      await ecrituresFinies(b, [memoire, tel], 3000, '4b. après la synchronisation');
      memesSessions('4b', memoire, tel, TOUTES);
      memesItineraires('4b', memoire, tel, [...COMMUNS, 'Itin telephone', 'Itin ordinateur']);
      check('4b. la session de plus de 2 Mio est sur le téléphone, octet pour octet', existsSync(join(tel, 'sessions', nomFichier(SESSIONS[2]))) && octetsDe(tel, nomFichier(SESSIONS[2])).equals(octetsDe(memoire, nomFichier(SESSIONS[2]))));
      check('4b. une copie de sécurité, identifiant posé sur le téléphone, rien à la corbeille', copiesDe(profil).length === 1 && typeof marqueurDe(tel)?.id === 'string' && corbeilleDe(memoire).entries.length === 0);
      await fermerFenetre(b);

      // -- second clic : rien à faire
      const avantPc = empreinte(join(memoire, 'sessions'));
      const avantTelS = empreinte(join(tel, 'sessions'));
      f = await synchroniser(b, '4c, second clic');
      check('4c. « Tout est à jour » et « Rien à échanger : les deux appareils ont les mêmes sessions et les mêmes itinéraires. »', f?.titre === 'Tout est à jour' && JSON.stringify(f?.phrases) === JSON.stringify(['Rien à échanger : les deux appareils ont les mêmes sessions et les mêmes itinéraires.']) && (f?.lignes ?? []).length === 0, JSON.stringify([f?.titre, f?.phrases, f?.lignes]));
      check('4c. rien n\'a changé des deux côtés, pas de seconde copie', empreinte(join(memoire, 'sessions')) === avantPc && empreinte(join(tel, 'sessions')) === avantTelS && copiesDe(profil).length === 1);
      await fermerFenetre(b);

      // -- itinéraires modifiés : un de chaque côté
      poserIti(memoire, COMMUNS[0], { note: 'v2-ordinateur', maj: '2026-09-10T10:00:00.000Z', jour: 20 });
      poserIti(tel, 'Itin telephone', { note: 'v2-telephone', maj: '2026-09-11T10:00:00.000Z', jour: 21 });
      f = await synchroniser(b, '4d, itinéraires modifiés');
      check('4d. ligne « Modifié : 2 itinéraires, recopiés sur l\'autre appareil » (leurs deux noms)', aLigne(f, "Modifié : 2 itinéraires, recopiés sur l'autre appareil") && JSON.stringify([...(rangDe(f, 'Modifié')?.noms ?? [])].sort()) === JSON.stringify([COMMUNS[0], 'Itin telephone'].sort()), JSON.stringify(f?.rangs));
      await ecrituresFinies(b, [memoire, tel], 3000, '4d. après la synchronisation');
      memesItineraires('4d', memoire, tel, [...COMMUNS, 'Itin telephone', 'Itin ordinateur']);
      check('4d. la fiche du téléphone est celle de l\'ordinateur (v2-ordinateur) et inversement (v2-telephone)', lireJson(join(tel, 'itineraires', `${COMMUNS[0]}.json`))?.noteBanc === 'v2-ordinateur' && lireJson(join(memoire, 'itineraires', 'Itin telephone.json'))?.noteBanc === 'v2-telephone');
      await fermerFenetre(b);

      // -- supprimé sur le téléphone : une session, puis un itinéraire (corbeille de l'ordinateur)
      retirerSession(tel, SESSIONS[0]);
      f = await synchroniser(b, '4e, session supprimée sur le téléphone');
      check('4e. un clic, aucune question : « Supprimé : 1 session supprimée sur le téléphone : elle est dans la corbeille des deux appareils pour 30 jours »', aLigne(f, 'Supprimé : 1 session supprimée sur le téléphone : elle est dans la corbeille des deux appareils pour 30 jours'), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '4e. après la synchronisation');
      memesSessions('4e', memoire, tel, TOUTES.filter((s) => s !== SESSIONS[0]));
      let cb = corbeilleDe(memoire);
      check('4e. la corbeille de l\'ordinateur tient la session, GPX octet pour octet', cb.entries.length === 1 && cb.entries[0].kind === 'session' && cb.entries[0].main === nomFichier(SESSIONS[0]) && readFileSync(join(cb.dir, cb.entries[0].dir, cb.entries[0].main)).equals(readFileSync(MODELES.get(debutDe(SESSIONS[0])).gpx)), JSON.stringify(cb.entries));
      await fermerFenetre(b);
      retirerItineraire(tel, COMMUNS[1]);
      f = await synchroniser(b, '4f, itinéraire supprimé sur le téléphone');
      check('4f. ligne « Supprimé : 1 itinéraire supprimé sur le téléphone : il est dans la corbeille des deux appareils pour 30 jours » (son nom)', aLigne(f, 'Supprimé : 1 itinéraire supprimé sur le téléphone : il est dans la corbeille des deux appareils pour 30 jours') && rangDe(f, 'Supprimé')?.noms.join() === COMMUNS[1], JSON.stringify(f?.rangs));
      await ecrituresFinies(b, [memoire, tel], 3000, '4f. après la synchronisation');
      memesItineraires('4f', memoire, tel, [COMMUNS[0], COMMUNS[2], COMMUNS[3], 'Itin telephone', 'Itin ordinateur']);
      cb = corbeilleDe(memoire);
      check('4f. la corbeille de l\'ordinateur tient aussi l\'itinéraire (deux entrées)', cb.entries.length === 2 && cb.entries.some((e) => e.kind === 'itineraire' && e.routeBase === COMMUNS[1]), JSON.stringify(cb.entries.map((e) => [e.kind, e.origin, e.routeBase ?? e.main])));
      await fermerFenetre(b);

      // -- supprimé sur l'ordinateur, par sa ligne : le garde-fou demande, puis le dépôt dans la corbeille du téléphone
      const avantSuppression = gpxsDe(memoire);
      await b.go('/voile', 5000);
      await b.waitFor(`document.querySelectorAll('.lib-row').length === ${avantSuppression.length}`, { timeout: 8000, label: `${avantSuppression.length} lignes de la bibliothèque` });
      const supprimer = async (quoi) => {
        const r = await b.evaluate(`(() => { const li = document.querySelector('.lib-row'); if (!li) return 'ligne absente'; const x = [...li.querySelectorAll('button')].find((y) => y.textContent.trim() === 'Supprimer'); if (!x) return 'bouton absent'; x.click(); return 'ok'; })()`);
        check(`${quoi} : « Supprimer » de la première ligne`, r === 'ok', r);
        await b.waitFor(`[...document.querySelectorAll('.lib-row button')].some((x) => x.textContent.trim() === 'Mettre à la corbeille (30 jours)')`, { timeout: 4000, label: 'confirmation' });
        check(`${quoi} : « Mettre à la corbeille (30 jours) »`, (await b.clickText('Mettre à la corbeille (30 jours)')) === 'ok');
      };
      await supprimer('4g');
      await b.waitFor(() => gpxsDe(memoire).length === avantSuppression.length - 1 && corbeilleDe(memoire).entries.length === 3, { timeout: 10000, label: 'session mise à la corbeille' });
      const partie = avantSuppression.find((n) => !gpxsDe(memoire).includes(n));
      console.log(`  supprimée sur l'ordinateur : ${partie}`);
      check('4g. avant la synchronisation, le téléphone porte encore la session supprimée sur l\'ordinateur', existsSync(join(tel, 'sessions', partie)));
      await ouvrirConnexion(b);
      // Une suppression sur trois sessions dépasse le quart : le garde-fou demande avant de retirer du téléphone.
      f = await synchroniser(b, '4g, session supprimée sur l\'ordinateur');
      check('4g. le garde-fou pose sa question : « Une suppression à confirmer », ligne « Sur l\'ordinateur : 1 session supprimée » (son nom), rien n\'est retiré du téléphone', f?.titre === 'Une suppression à confirmer' && aLigne(f, "Sur l'ordinateur : 1 session supprimée") && rangDe(f, "Sur l'ordinateur")?.noms.length === 1 && existsSync(join(tel, 'sessions', partie)), JSON.stringify([f?.titre, f?.rangs]));
      check('4g. la question et ses deux réponses, « Tout garder » et « Supprimer des deux côtés »', (f?.phrases ?? []).includes("Faut-il la supprimer aussi de l'autre appareil ? Rien n'est perdu : tout reste 30 jours dans la corbeille des deux appareils.") && JSON.stringify(f?.boutons) === JSON.stringify(['Tout garder', 'Supprimer des deux côtés']), JSON.stringify([f?.phrases, f?.boutons]));
      f = await repondre(b, 'Supprimer des deux côtés', '4g. après « Supprimer des deux côtés »');
      check('4g. ligne « Supprimé : 1 session supprimée sur l\'ordinateur, retirée du téléphone : elle est dans la corbeille des deux appareils pour 30 jours »', aLigne(f, "Supprimé : 1 session supprimée sur l'ordinateur, retirée du téléphone : elle est dans la corbeille des deux appareils pour 30 jours"), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '4g. après la synchronisation');
      check('4g. le téléphone n\'a plus la session dans sessions/', !existsSync(join(tel, 'sessions', partie)) && !existsSync(join(tel, 'sessions', partie.replace(/\.gpx$/, '.json'))));
      const depot = depotsDe(tel).find((d) => d.fichiers.includes(partie));
      console.log(`  corbeille du faux téléphone : ${(arbre(join(tel, 'corbeille')) ?? []).join(' ; ')}`);
      check('4g. un dépôt dans corbeille/ du faux téléphone : depose.json, le GPX et la fiche', depot !== undefined && JSON.stringify(depot.fichiers) === JSON.stringify(['depose.json', partie, partie.replace(/\.gpx$/, '.json')].sort()), JSON.stringify(depotsDe(tel)));
      if (depot) check('4g. depose.json dit la session, l\'ordinateur et ses deux fichiers (format tracker-depot)', depot.depose?.format === 'tracker-depot' && depot.depose?.origine === 'ordinateur' && depot.depose?.kind === 'session' && depot.depose?.files?.length === 2, JSON.stringify(depot.depose));
      if (depot) check('4g. le GPX déposé est celui de l\'ordinateur, octet pour octet', readFileSync(join(tel, 'corbeille', depot.dir, partie)).equals(readFileSync(MODELES.get([...MODELES.keys()].find((k) => MODELES.get(k).nom === partie)).gpx)));
      memesSessions('4g', memoire, tel, TOUTES.filter((s) => s !== SESSIONS[0] && nomFichier(s) !== partie));
      check('4g. la corbeille de l\'ordinateur garde ses trois entrées', corbeilleDe(memoire).entries.length === 3, JSON.stringify(corbeilleDe(memoire).entries.map((e) => [e.kind, e.origin])));
      await fermerFenetre(b);

      // -- un itinéraire retiré de l'ordinateur (par Node, sans corbeille)
      retirerItineraire(memoire, 'Itin ordinateur');
      const octetsTel = readFileSync(join(tel, 'itineraires', 'Itin ordinateur.gpx'));
      f = await synchroniser(b, '4h, itinéraire supprimé sur l\'ordinateur');
      check('4h. ligne « Supprimé : 1 itinéraire supprimé sur l\'ordinateur, retiré du téléphone : il est dans la corbeille des deux appareils pour 30 jours »', aLigne(f, "Supprimé : 1 itinéraire supprimé sur l'ordinateur, retiré du téléphone : il est dans la corbeille des deux appareils pour 30 jours"), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '4h. après la synchronisation');
      memesItineraires('4h', memoire, tel, [COMMUNS[0], COMMUNS[2], COMMUNS[3], 'Itin telephone']);
      const depotIti = depotsDe(tel).find((d) => d.fichiers.includes('Itin ordinateur.gpx'));
      check('4h. l\'itinéraire est déposé dans corbeille/ du faux téléphone (depose.json, fiche, GPX octet pour octet)', depotIti !== undefined && depotIti.fichiers.includes('Itin ordinateur.json') && readFileSync(join(tel, 'corbeille', depotIti.dir, 'Itin ordinateur.gpx')).equals(octetsTel), JSON.stringify(depotsDe(tel).map((d) => d.fichiers)));
      cb = corbeilleDe(memoire);
      check('4h. l\'ordinateur l\'avait retiré sans corbeille : la copie du téléphone y est rangée avant son retrait (GPX octet pour octet)', cb.entries.some((e) => e.kind === 'itineraire' && e.routeBase === 'Itin ordinateur' && existsSync(join(cb.dir, e.dir, 'Itin ordinateur.gpx')) && readFileSync(join(cb.dir, e.dir, 'Itin ordinateur.gpx')).equals(octetsTel)), JSON.stringify(cb.entries.map((e) => [e.kind, e.origin, e.routeBase ?? e.main])));
      check('4h. toujours une seule copie de sécurité, aucun provisoire', copiesDe(profil).length === 1 && temporaires(tel).length === 0 && temporaires(memoire).length === 0);
      await fermerFenetre(b);

      // -- « Tout garder » : la session supprimée sur l'ordinateur revient et reste sur le téléphone
      const avantGarder = gpxsDe(memoire);
      await b.go('/voile', 5000);
      await b.waitFor(`document.querySelectorAll('.lib-row').length === ${avantGarder.length}`, { timeout: 8000, label: `${avantGarder.length} lignes de la bibliothèque` });
      await supprimer('4i');
      await b.waitFor(() => gpxsDe(memoire).length === avantGarder.length - 1, { timeout: 10000, label: 'session mise à la corbeille' });
      const gardee = avantGarder.find((n) => !gpxsDe(memoire).includes(n));
      await ouvrirConnexion(b);
      f = await synchroniser(b, '4i, session supprimée sur l\'ordinateur');
      check('4i. le garde-fou pose sa question (« Une suppression à confirmer », « Sur l\'ordinateur : 1 session supprimée »)', f?.titre === 'Une suppression à confirmer' && aLigne(f, "Sur l'ordinateur : 1 session supprimée"), JSON.stringify([f?.titre, f?.lignes]));
      f = await repondre(b, 'Tout garder', '4i. après « Tout garder »');
      check('4i. « Gardé : 1 session gardée : remise là où elle manquait », sans « Supprimé »', aLigne(f, 'Gardé : 1 session gardée : remise là où elle manquait') && rangDe(f, 'Supprimé') === undefined && f?.titre === 'Synchronisation terminée', JSON.stringify([f?.titre, f?.lignes]));
      await ecrituresFinies(b, [memoire, tel], 3000, '4i. après la synchronisation');
      check('4i. la session est revenue sur l\'ordinateur (sortie de la corbeille) et reste sur le téléphone', gpxsDe(memoire).includes(gardee) && existsSync(join(tel, 'sessions', gardee)), gpxsDe(memoire).join(','));
      memesSessions('4i', memoire, tel, TOUTES.filter((s) => s !== SESSIONS[0] && nomFichier(s) !== partie));
      await fermerFenetre(b);
      liaison.fermer();
    });
  }

  // ---------- 5. coupure en pleine écriture ----------
  console.log('\n== 5. Liaison coupée en pleine écriture vers le téléphone, deux fois, puis reprise seule');
  if (veut('5')) {
    const profil = dossier('p5-profil');
    const memoire = fabriquerMemoirePc('p5-memoire', [QUATRIEME]);
    const tel = fabriquerTelephone('p5-tel', [SESSIONS[0], SESSIONS[1]]);
    for (const n of ['Itin alpha', 'Itin bravo']) { poserIti(tel, n); poserIti(memoire, n); }
    const TOUTES = [SESSIONS[0], SESSIONS[1], SESSIONS[2], QUATRIEME];
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1' }, '5', async (b) => {
      const faux = new FauxTelephone({ dossier: tel, delaiMs: 15000 });
      const { ad, liaison } = await relier(b, faux, '5a');
      let { compte: f } = await synchroniserPremiere(b, '5a, première synchronisation');
      check('5a. « Reçu du téléphone : 2 sessions » et « Envoyé au téléphone : 1 session »', aLigne(f, 'Reçu du téléphone : 2 sessions') && aLigne(f, 'Envoyé au téléphone : 1 session'), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '5a. après la synchronisation');
      memesSessions('5a', memoire, tel, [SESSIONS[0], SESSIONS[1], QUATRIEME]);
      await fermerFenetre(b);
      liaison.fermer();
      await attendreLiaisonFinie(b);

      // L'ordinateur reçoit la grosse session et une nouvelle version d'un itinéraire : deux écritures, dont un remplacement.
      poserSession(memoire, SESSIONS[2]);
      poserIti(memoire, 'Itin alpha', { note: 'v2-ordinateur', maj: '2026-09-10T10:00:00.000Z', jour: 20 });
      const avant = new Map();
      for (const c of arbre(tel) ?? []) if (!c.endsWith('/')) avant.set(c, readFileSync(join(tel, c)));
      /** Chaque fichier du téléphone est entier : son état d'avant, ou ce que l'ordinateur y envoie ; jamais un morceau. */
      const entiers = (quoi) => {
        const mauvais = [];
        for (const c of arbre(tel) ?? []) {
          if (c.endsWith('/')) continue;
          const octets = readFileSync(join(tel, c));
          const pc = existsSync(join(memoire, c)) ? readFileSync(join(memoire, c)) : null;
          const ancien = avant.get(c) ?? null;
          // Le marqueur du téléphone change à chaque synchronisation : entier, il se lit comme un marqueur.
          if (c === 'tracker.json') { if (lireJson(join(tel, c))?.format !== 'tracker-memoire') mauvais.push(c); continue; }
          if (!((ancien && octets.equals(ancien)) || (pc && octets.equals(pc)))) mauvais.push(c);
        }
        check(`${quoi} : chaque fichier du téléphone est entier (son état d'avant ou la version de l'ordinateur)`, mauvais.length === 0, mauvais.join(','));
        check(`${quoi} : aucun provisoire (.tracker-new, .tracker-tmp) sur le téléphone ni sur l'ordinateur`, temporaires(tel).length === 0 && temporaires(memoire).length === 0, `${temporaires(tel)} ${temporaires(memoire)}`);
        check(`${quoi} : tout GPX de session du téléphone a sa fiche (une session visible est entière)`, gpxsDe(tel).every((g) => fichesDe(tel).includes(g.replace(/\.gpx$/, '.json'))), sessionsDe(tel).join(' | '));
      };

      // -- première coupure : au quatrième bloc écrit (les trois premiers passent)
      const ordre1 = [];
      const coupeur1 = new FauxTelephone({ dossier: tel, memoire: faux.memoire, coupureApresEcritures: 3, delaiMs: 15000, falsifier: (cmd) => { if (cmd.type === 'ecrire') ordre1.push(`${cmd.chemin}@${cmd.debut}`); return undefined; } });
      const l1 = await tenter(() => coupeur1.connecter(ad.hote, ad.port));
      check('5b. le téléphone se représente par son jeton', Boolean(l1.liaison), JSON.stringify(l1));
      await attendreRelie(b, '5b, arrivée');
      f = await synchroniser(b, '5b, coupure');
      console.log(`  blocs reçus par le téléphone : ${ordre1.join(' ; ')}`);
      check('5b. la fenêtre attend le retour du téléphone, « Annuler » seul', attenteCoupee(f), JSON.stringify(f));
      check('5b. la coupure est tombée au quatrième bloc à écrire (trois écrits)', coupeur1.blocsEcrits === 3 && ordre1.length === 4, `${coupeur1.blocsEcrits} bloc(s) écrit(s) ; ${ordre1.join(' ; ')}`);
      await ecrituresFinies(b, [memoire, tel], 2000, '5b. après la coupure');
      entiers('5b');
      await attendreLiaisonFinie(b);

      // -- seconde coupure : à l'écriture d'un itinéraire qui existe déjà sur le téléphone (son original doit rester)
      const ordre2 = [];
      let coupe = null;
      let lien2 = null;
      const coupeur2 = new FauxTelephone({ dossier: tel, memoire: faux.memoire, delaiMs: 15000, falsifier: (cmd) => {
        if (cmd.type === 'ecrire') ordre2.push(`${cmd.chemin}@${cmd.debut}`);
        if (cmd.type === 'ecrire' && cmd.debut === 0 && coupe === null && cmd.chemin.startsWith('itineraires/') && existsSync(join(tel, ...cmd.chemin.split('/')))) { coupe = cmd.chemin; lien2?.fermer(); }
        return undefined;
      } });
      const avantCoupe2 = new Map();
      for (const c of arbre(tel) ?? []) if (!c.endsWith('/')) avantCoupe2.set(c, readFileSync(join(tel, c)));
      await marquer(b);
      const retour2 = await tenter(() => coupeur2.connecter(ad.hote, ad.port));
      lien2 = retour2.liaison;
      check('5c. le téléphone se représente par son jeton', Boolean(lien2), JSON.stringify(retour2));
      f = await attendre(b, '5c, de nouveau en attente');
      console.log(`  blocs reçus : ${ordre2.join(' ; ')} ; coupée sur : ${coupe}`);
      check('5c. la coupure est tombée à l\'écriture d\'un itinéraire qui existait sur le téléphone', coupe !== null, ordre2.join(' ; '));
      check('5c. la fenêtre est repartie seule, puis attend de nouveau, « Annuler » seul', attenteCoupee(f), JSON.stringify(f));
      await ecrituresFinies(b, [memoire, tel], 2000, '5c. après la coupure');
      entiers('5c');
      if (coupe !== null) check(`5c. l'original de « ${coupe} » est intact (mêmes octets qu'avant la coupure)`, existsSync(join(tel, ...coupe.split('/'))) && readFileSync(join(tel, ...coupe.split('/'))).equals(avantCoupe2.get(coupe)), coupe);
      await attendreLiaisonFinie(b);

      // -- reprise sans coupure : elle finit seule
      await marquer(b);
      const retourFin = await tenter(() => new FauxTelephone({ dossier: tel, memoire: faux.memoire, delaiMs: 15000 }).connecter(ad.hote, ad.port));
      check('5d. le téléphone se représente par son jeton', Boolean(retourFin.liaison), JSON.stringify(retourFin));
      f = await attendre(b, '5d, reprise seule');
      check('5d. la reprise finit seule : « Synchronisation terminée », la coupure n\'est plus dite, « Fermer » seul', f?.titre === 'Synchronisation terminée' && !/n'est plus relié|Synchronisation arrêtée/.test(f?.tout ?? '') && JSON.stringify(f?.boutons) === JSON.stringify(['Fermer']), JSON.stringify(f));
      check('5d. le compte rendu garde ce qui s\'est fait en trois passes : « Envoyé au téléphone : 1 session » et « Modifié : 1 itinéraire, recopié sur l\'autre appareil »', aLigne(f, 'Envoyé au téléphone : 1 session') && aLigne(f, "Modifié : 1 itinéraire, recopié sur l'autre appareil"), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '5d. après la synchronisation');
      memesSessions('5d', memoire, tel, TOUTES);
      memesItineraires('5d', memoire, tel, ['Itin alpha', 'Itin bravo']);
      check('5d. la nouvelle version de l\'itinéraire est sur le téléphone (v2-ordinateur), la grosse session aussi, entière', lireJson(join(tel, 'itineraires', 'Itin alpha.json'))?.noteBanc === 'v2-ordinateur' && statSync(join(tel, 'sessions', nomFichier(SESSIONS[2]))).size > 2 * 1024 * 1024);
      check('5d. rien à la corbeille, une seule copie de sécurité', corbeilleDe(memoire).entries.length === 0 && copiesDe(profil).length === 1, `${corbeilleDe(memoire).entries.length} / ${copiesDe(profil).join(',')}`);
      await fermerFenetre(b);
      retourFin.liaison?.fermer?.();
    });
  }

  // ---------- 6. téléphone qui enregistre ----------
  console.log('\n== 6. Téléphone qui enregistre une session : rien n\'est écrit');
  if (veut('6')) {
    const profil = dossier('p6-profil');
    const memoire = fabriquerMemoirePc('p6-memoire', [QUATRIEME]);
    const tel = fabriquerTelephone('p6-tel', [SESSIONS[0], SESSIONS[1]]);
    poserIti(tel, 'Itin telephone');
    poserIti(memoire, 'Itin ordinateur');
    const avantTel = empreinte(tel);
    const PHRASE_ENREGISTRE = "Le téléphone enregistre une session : rien n'a été fait, ni sur le téléphone ni sur l'ordinateur. Arrêtez l'enregistrement, puis cliquez sur « Réessayer ».";
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1' }, '6', async (b) => {
      const faux = new FauxTelephone({ dossier: tel, enregistre: true, delaiMs: 15000 });
      const { liaison } = await relier(b, faux, '6a');
      let f = await synchroniser(b, '6a, le téléphone enregistre');
      check(`6a. « Synchronisation impossible » : « ${PHRASE_ENREGISTRE} »`, f?.titre === 'Synchronisation impossible' && (f?.phrases ?? []).includes(PHRASE_ENREGISTRE), JSON.stringify([f?.titre, f?.phrases]));
      check('6a. boutons « Réessayer » et « Fermer », ni écran de départ ni copie de sécurité', JSON.stringify(f?.boutons) === JSON.stringify(['Réessayer', 'Fermer']) && copiesDe(profil).length === 0, JSON.stringify(f?.boutons));
      await ecrituresFinies(b, [memoire, tel], 2000, '6a. après le refus');
      check('6a. le téléphone n\'a pas été modifié (fichiers, tailles, dates), aucun bloc écrit, aucun provisoire', empreinte(tel) === avantTel && faux.blocsEcrits === 0 && temporaires(tel).length === 0, `${faux.blocsEcrits} bloc(s)`);
      check('6a. rien n\'est rangé sur l\'ordinateur', gpxsDe(memoire).length === 1 && itinerairesDe(memoire).join() === fichiersItineraires(['Itin ordinateur']).join() && !existsSync(join(memoire, 'synchro')), (arbre(memoire) ?? []).join(','));
      // -- l'enregistrement fini : « Réessayer » passe par l'écran de départ et synchronise
      faux.enregistre = false;
      f = await repondre(b, 'Réessayer', '6b. « Réessayer »');
      check('6b. l\'écran de départ de la première synchronisation', (f?.boutons ?? []).includes('Commencer'), JSON.stringify([f?.titre, f?.boutons]));
      f = await repondre(b, 'Commencer', '6b. compte rendu');
      check('6b. plus de phrase d\'enregistrement', !(f?.phrases ?? []).includes(PHRASE_ENREGISTRE) && !/enregistre/.test(f?.tout ?? ''), JSON.stringify(f?.phrases));
      check('6b. le téléphone a été écrit : « Envoyé au téléphone : 1 session, 1 itinéraire », et « Reçu du téléphone : 2 sessions, 1 itinéraire »', aLigne(f, 'Envoyé au téléphone : 1 session, 1 itinéraire') && aLigne(f, 'Reçu du téléphone : 2 sessions, 1 itinéraire'), JSON.stringify(f?.lignes));
      await ecrituresFinies(b, [memoire, tel], 3000, '6b. après la synchronisation');
      memesSessions('6b', memoire, tel, [SESSIONS[0], SESSIONS[1], QUATRIEME]);
      memesItineraires('6b', memoire, tel, ['Itin telephone', 'Itin ordinateur']);
      check('6b. identifiant posé sur le téléphone', typeof marqueurDe(tel)?.id === 'string', JSON.stringify(marqueurDe(tel)));
      await fermerFenetre(b);
      liaison.fermer();
    });
  }

  // ---------- 7. pare-feu de Windows ----------
  console.log('\n== 7. Pare-feu de Windows vu et autorisé par le programme (pare-feu et autorisation factices, jamais PowerShell)');
  if (veut('7')) {
    const BLOQUE = 'Windows ne laisse pas passer votre téléphone sur ce réseau.';
    const ADMIN = "Un réglage de l'administrateur de cet ordinateur empêche de l'autoriser ici.";
    const REFUS = "Windows n'a pas donné l'autorisation : le téléphone ne pourra pas se présenter sur ce réseau.";
    const messageVu = (b) => b.waitFor(`Boolean(document.querySelector('.wireless-card__firewall'))`, { timeout: 8000, label: 'message du pare-feu' });
    const messageParti = (b) => b.waitFor(`!document.querySelector('.wireless-card__firewall')`, { timeout: 8000, label: 'message du pare-feu disparu' });
    /** Un programme, sans-fil allumé dès le lancement, carte ouverte et à l'écoute. */
    const cas = async (nom, env, quoi, essai) => avecProgramme(dossier(`${nom}-profil`), dossier(`${nom}-memoire`), { TRACKER_BANC_SANSFIL_ACTIF: '1', ...env }, quoi, async (b, p) => { await ouvrirConnexion(b); await ecoute(b); await essai(b, p); });

    // 7b. bloqué, autorisation accordée : message et bouton ; le clic les fait disparaître
    await cas('p7b', { TRACKER_BANC_SANSFIL_PAREFEU: 'bloque' }, '7b', async (b, p) => {
      await messageVu(b);
      let c = await carte(b);
      console.log(`  carte, pare-feu bloqué : ${JSON.stringify(c.pareFeu)}`);
      check('7b. la phrase dit que Windows ne laisse pas passer le téléphone', c.pareFeuPhrases[0] === BLOQUE, JSON.stringify(c.pareFeuPhrases));
      check('7b. le bouton « Autoriser Tracker » est offert, avec la phrase de Windows', c.autoriser === 'Autoriser Tracker' && c.pareFeu.includes(ALLUMAGE), JSON.stringify(c.pareFeu));
      check('7b. la carte écoute toujours (« Prêt : Tracker attend votre téléphone. »)', c.statut === PRET, c.statut);
      check('7b. aucune demande avant le clic', autorisations(p).length === 0, autorisations(p).join(' | '));
      check('7b. clic « Autoriser Tracker »', (await b.click('.wireless-card__authorize')) === 'ok');
      await messageParti(b);
      await b.waitFor(() => autorisations(p).length > 0, { timeout: 5000, label: 'journal de l\'autorisation' });
      c = await carte(b);
      check('7b. accordée : le message et le bouton ont disparu, rien d\'autre ne s\'affiche', c.pareFeu === null && c.autoriser === null && c.erreur === null, JSON.stringify({ pareFeu: c.pareFeu, erreur: c.erreur }));
      check('7b. le journal dit « autorisation d\'essai : accordee » (une seule demande)', autorisations(p).length === 1 && autorisations(p)[0].includes("autorisation d'essai : accordee"), autorisations(p).join(' | '));
      check('7b. « Relier un téléphone » reste offert', c.boutons.includes('Relier un téléphone'), c.boutons.join('/'));
      await b.wait(5500); // attente fixe voulue : la carte se relit toutes les 5 s, la relecture ne doit rien ramener
      check('7b. après une relecture, toujours rien (le pare-feu relu est ouvert)', (await carte(b)).pareFeu === null);
      sansPowershell('7b', p);
    });

    // 7c. bloqué, autorisation refusée : phrase de refus, bouton gardé
    await cas('p7c', { TRACKER_BANC_SANSFIL_PAREFEU: 'bloque', TRACKER_BANC_SANSFIL_AUTORISATION: 'refusee' }, '7c', async (b, p) => {
      await messageVu(b);
      check('7c. clic « Autoriser Tracker »', (await b.click('.wireless-card__authorize')) === 'ok');
      await b.waitFor(`/Windows n'a pas donné l'autorisation/.test(document.querySelector('.wireless-card__firewall')?.textContent ?? '')`, { timeout: 8000, label: 'phrase de refus' });
      const c = await carte(b);
      console.log(`  après refus : ${JSON.stringify(c.pareFeuPhrases)} ; boutons ${c.boutons.join(' / ')}`);
      check('7c. la phrase du blocage est toujours là, suivie de la phrase de refus', c.pareFeuPhrases[0] === BLOQUE && c.avertissement === REFUS, JSON.stringify(c.pareFeuPhrases));
      check('7c. le bouton « Autoriser Tracker » est gardé', c.autoriser === 'Autoriser Tracker', String(c.autoriser));
      check('7c. le journal dit « autorisation d\'essai : refusee »', autorisations(p).length === 1 && autorisations(p)[0].includes("autorisation d'essai : refusee"), autorisations(p).join(' | '));
      sansPowershell('7c', p);
    });

    // 7d. bloqué, autorisation en échec : la raison est dite, bouton gardé
    await cas('p7d', { TRACKER_BANC_SANSFIL_PAREFEU: 'bloque', TRACKER_BANC_SANSFIL_AUTORISATION: 'echec' }, '7d', async (b, p) => {
      await messageVu(b);
      check('7d. clic « Autoriser Tracker »', (await b.click('.wireless-card__authorize')) === 'ok');
      await b.waitFor(`/L'autorisation n'a pas pu être ajoutée/.test(document.querySelector('.wireless-card__firewall')?.textContent ?? '')`, { timeout: 8000, label: 'phrase d\'échec' });
      const c = await carte(b);
      console.log(`  après échec : ${JSON.stringify(c.pareFeuPhrases)}`);
      check('7d. la phrase d\'échec porte la raison', c.avertissement === "L'autorisation n'a pas pu être ajoutée : échec de l'autorisation d'essai.", JSON.stringify(c.pareFeuPhrases));
      check('7d. le bouton « Autoriser Tracker » est gardé', c.autoriser === 'Autoriser Tracker', String(c.autoriser));
      sansPowershell('7d', p);
    });

    // 7e. non réparable : la phrase et celle de l'administrateur, sans bouton
    await cas('p7e', { TRACKER_BANC_SANSFIL_PAREFEU: 'irreparable' }, '7e', async (b, p) => {
      await messageVu(b);
      const c = await carte(b);
      console.log(`  pare-feu non réparable : ${JSON.stringify(c.pareFeuPhrases)} ; boutons ${c.boutons.join(' / ')}`);
      check('7e. la phrase du blocage est suivie de celle de l\'administrateur', c.pareFeuPhrases[0] === `${BLOQUE} ${ADMIN}`, JSON.stringify(c.pareFeuPhrases));
      check('7e. aucun bouton « Autoriser Tracker » ni phrase de Windows', c.autoriser === null && !c.boutons.includes('Autoriser Tracker') && !c.texte.includes(ALLUMAGE), c.boutons.join('/'));
      check('7e. aucune demande d\'autorisation', autorisations(p).length === 0, autorisations(p).join(' | '));
      sansPowershell('7e', p);
    });

    // 7f. allumé depuis la page, pare-feu bloqué : la phrase d'allumage, la demande part avant l'écoute, puis rien ne s'affiche
    await avecProgramme(dossier('p7f-profil'), dossier('p7f-memoire'), { TRACKER_BANC_SANSFIL_PAREFEU: 'bloque' }, '7f', async (b, p) => {
      await ouvrirConnexion(b);
      let c = await carte(b);
      check('7f. éteint : la phrase de Windows sous la case', c.aide === ALLUMAGE && c.coche === false, c.aide);
      check('7f. éteint : ni message de pare-feu, ni demande', c.pareFeu === null && autorisations(p).length === 0, autorisations(p).join(' | '));
      check('7f. clic sur la case « Relier le téléphone sans câble »', (await b.click('.wireless-card__toggle')) === 'ok');
      await ecoute(b);
      await b.waitFor(() => autorisations(p).length > 0, { timeout: 5000, label: 'journal de l\'autorisation' });
      await b.settle({ max: 1500, label: '7f' });
      c = await carte(b);
      check('7f. la demande est partie à l\'allumage (journal « autorisation d\'essai : accordee »)', autorisations(p).length === 1 && autorisations(p)[0].includes("autorisation d'essai : accordee"), autorisations(p).join(' | '));
      const iDemande = p.journal.findIndex((l) => /autorisation d'essai/.test(l));
      const iEcoute = p.journal.findIndex((l) => /sans-fil à l'écoute/.test(l));
      check('7f. la demande part avant la mise à l\'écoute (ordre du journal de la coquille)', iDemande >= 0 && iEcoute > iDemande, `${iDemande} / ${iEcoute}`);
      check('7f. accordée : allumé et à l\'écoute, sans message de pare-feu ni bouton', c.coche === true && c.pareFeu === null && c.autoriser === null && c.erreur === null, JSON.stringify({ coche: c.coche, pareFeu: c.pareFeu, erreur: c.erreur }));
      check('7f. allumé : la phrase de Windows a disparu', !c.texte.includes(ALLUMAGE), c.texte);
      sansPowershell('7f', p);
    });
  }

  // ---------- 8. aucun téléphone relié, départ annoncé, attente, départ seul, journal ----------
  console.log('\n== 8. Aucun téléphone relié, « Relier mon téléphone », départ annoncé, attente puis départ seul à l\'arrivée, journal du programme');
  if (veut('8')) {
    const profil = dossier('p8-profil');
    const memoire = fabriquerMemoirePc('p8-memoire', [QUATRIEME]);
    const tel = fabriquerTelephone('p8-tel', [SESSIONS[0]]);
    // L'outil du câble est imposé « introuvable » : la fenêtre ne doit jamais en parler comme d'une chose à faire.
    await avecProgramme(profil, memoire, { TRACKER_BANC_SANSFIL_ACTIF: '1', TRACKER_BANC_TELEPHONE_ETAT: 'adbIntrouvable' }, '8', async (b, p) => {
      await b.go('/parametres', 5000);
      await b.waitFor(`Boolean(document.querySelector(${JSON.stringify(BOUTON)}))`, { timeout: 10000, label: 'bouton Synchroniser' });
      check('8a. avant tout : aucun téléphone relié, rien ne dit « relié » à côté du bouton', (await relie(b)) === null);
      let f = await synchroniser(b, '8a, aucun téléphone relié');
      check('8a. « Aucun téléphone relié » : « Cet ordinateur ne connaît encore aucun téléphone. Cela se fait une fois, en tapant un code sur le téléphone. »', f?.titre === 'Aucun téléphone relié' && (f?.phrases ?? []).includes('Cet ordinateur ne connaît encore aucun téléphone. Cela se fait une fois, en tapant un code sur le téléphone.'), JSON.stringify([f?.titre, f?.phrases]));
      check('8a. boutons « Fermer » et « Relier mon téléphone »', JSON.stringify(f?.boutons) === JSON.stringify(['Fermer', 'Relier mon téléphone']), JSON.stringify(f?.boutons));
      check('8a. ni câble, ni débogage USB, ni outil de Google (l\'outil du câble est pourtant imposé introuvable)', !CABLE.test(f?.tout ?? '') && !/câble/.test(f?.tout ?? ''), f?.tout);
      check('8a. clic « Relier mon téléphone »', (await b.clickText('Relier mon téléphone', `${FENETRE} .phone-sync__actions button`)) === 'ok');
      await b.waitFor(`/^\\d{6}$/.test(document.querySelector('.wireless-card__code')?.textContent.trim() ?? '')`, { timeout: 15000, label: 'fenêtre du code ouverte d\'elle-même' });
      const href = await b.evaluate('location.pathname + location.search');
      check('8a. la fenêtre se ferme, Réglages › Connexion s\'ouvre (?bloc=relier) et la fenêtre du code est ouverte d\'elle-même', (await releve(b)) === null && href === '/parametres?bloc=relier', href);
      let c = await carte(b);
      console.log(`  Réglages › Connexion : adresse ${c.adresse}, code ${c.code}, câble : ${JSON.stringify(c.cable?.resume)}`);
      check('8a. le paragraphe « Par câble (avancé) » est replié ; l\'outil de Google n\'est dit que dedans', c.cable !== null && c.cable.resume === 'Par câble (avancé)' && c.cable.ouvert === false && /Platform-Tools/.test(c.cable.texte) && !/Platform-Tools|Débogage USB/.test(c.texte), JSON.stringify(c.cable));

      // -- relier : la ligne dit « nom relié »
      const ad = adresseDe(c);
      const faux = new FauxTelephone({ dossier: tel, delaiMs: 15000 });
      const r = await tenter(() => faux.appairer(ad.hote, ad.port, c.code));
      check('8b. le téléphone s\'appaire avec le code lu sur la page', Boolean(r.liaison), JSON.stringify(r));
      const lie = await attendreRelie(b, 'nom relié à côté du bouton');
      check(`8b. à côté du bouton, « ${LIGNE_RELIE} », et rien ne se lance (aucune fenêtre)`, lie === LIGNE_RELIE && (await releve(b)) === null, lie);

      // -- le téléphone s'en va : la page le sait par un avis, sans relevé
      const t0 = Date.now();
      r.liaison.fermer();
      await attendreNonRelie(b, 'départ annoncé');
      const delai = Date.now() - t0;
      console.log(`  départ annoncé en ${delai} ms`);
      check('8c. le départ est annoncé : plus de « relié » à côté du bouton, en moins de 4 s (un avis du programme, pas un relevé)', delai < 4000, `${delai} ms`);
      check('8c. le journal de la coquille dit « téléphone parti (raison) »', p.journal.some((l) => /téléphone parti \((ferme|coupure|silence|retire|eteint)\)/.test(l)), p.journal.filter((l) => /parti/.test(l)).join(' | '));

      // -- « Synchroniser » sans téléphone là : la fenêtre attend, avec ce qu'il faut faire sur le téléphone
      f = await synchroniser(b, '8d, attente du téléphone');
      check('8d. « En attente de votre téléphone », sous-titre « Téléphone d\'essai · relié pour la dernière fois à <heure> »', f?.titre === 'En attente de votre téléphone' && new RegExp(`^${NOM_FAUX} · relié pour la dernière fois (à \\d+ h \\d\\d|hier|le )`).test(f?.sousTitre ?? ''), JSON.stringify([f?.titre, f?.sousTitre]));
      check('8d. « Sur le téléphone : », les trois choses à faire, puis « La synchronisation démarre toute seule dès qu\'il est là. »', (f?.phrases ?? []).includes('Sur le téléphone :') && JSON.stringify(f?.etapes) === JSON.stringify(["allumez l'écran et déverrouillez-le ;", 'affichez Tracker ;', 'restez sur le même réseau que cet ordinateur (la même box Wi-Fi, ou un partage de connexion entre les deux).']) && (f?.phrases ?? []).includes("La synchronisation démarre toute seule dès qu'il est là."), JSON.stringify([f?.phrases, f?.etapes]));
      check('8d. « Annuler » seul ; ni câble, ni débogage USB, ni outil de Google', JSON.stringify(f?.boutons) === JSON.stringify(['Annuler']) && !CABLE.test(f?.tout ?? ''), f?.tout);
      await b.wait(4500); // attente fixe voulue : plus d'un relevé de 3 s, la fenêtre ne doit pas renoncer
      const f2 = await releve(b);
      check('8d. plus d\'un relevé plus tard, la fenêtre attend toujours (même titre, même bouton)', f2?.titre === 'En attente de votre téléphone' && JSON.stringify(f2?.boutons) === JSON.stringify(['Annuler']), JSON.stringify([f2?.titre, f2?.boutons]));

      // -- le téléphone revient : la synchronisation part seule, jusqu'à l'écran de départ
      await marquer(b);
      const retour = await tenter(() => new FauxTelephone({ dossier: tel, memoire: faux.memoire, delaiMs: 15000 }).connecter(ad.hote, ad.port));
      check('8e. le téléphone revient par son jeton', Boolean(retour.liaison), JSON.stringify(retour));
      const depart = await attendre(b, '8e, départ seul');
      check(`8e. sans rien cliquer, la fenêtre est passée à « Première synchronisation avec « ${NOM_FAUX} » »`, depart?.titre === `Première synchronisation avec « ${NOM_FAUX} »` && (depart?.boutons ?? []).includes('Commencer'), JSON.stringify([depart?.titre, depart?.boutons]));
      check(`8e. la ligne redit « ${LIGNE_RELIE} »`, (await relie(b)) === LIGNE_RELIE);
      f = await repondre(b, 'Commencer', '8e. compte rendu');
      check('8e. « Reçu du téléphone : 1 session » et « Envoyé au téléphone : 1 session »', f?.titre === 'Synchronisation terminée' && aLigne(f, 'Reçu du téléphone : 1 session') && aLigne(f, 'Envoyé au téléphone : 1 session'), JSON.stringify([f?.titre, f?.lignes]));
      await ecrituresFinies(b, [memoire, tel], 3000, '8e. après la synchronisation');
      memesSessions('8e', memoire, tel, [SESSIONS[0], QUATRIEME]);
      check('8e. « Ouvrir le dossier » : la coquille en prend note (rien ne s\'ouvre en essai)', (await b.clickText('Ouvrir le dossier', `${FENETRE} .phone-sync__body button`)) === 'ok');
      await b.waitFor(() => p.journal.some((l) => /ouverture d'un dossier des copies de sécurité/.test(l)), { timeout: 5000, label: 'ouverture du dossier des copies' });
      await fermerFenetre(b);
      retour.liaison?.fermer?.();
    });

    // -- le journal du programme
    const chemin = join(profil, 'journal.txt');
    check('8f. « journal.txt » est écrit dans le profil du programme', existsSync(chemin), chemin);
    const lignes = existsSync(chemin) ? readFileSync(chemin, 'utf8').split(/\r?\n/).filter((l) => l !== '') : [];
    console.log(`  journal.txt : ${lignes.length} lignes`);
    check('8f. une ligne par événement, datée « AAAA-MM-JJ HH:MM:SS.mmm … »', lignes.length >= 10 && lignes.every((l) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} \S/.test(l)), `${lignes.length} lignes : ${lignes.filter((l) => !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} \S/.test(l)).slice(0, 3).join(' | ')}`);
    const dans = (motif) => lignes.some((l) => motif.test(l));
    check('8f. l\'arrivée du téléphone appairé, son départ, puis son retour par jeton sont au journal', dans(/ téléphone arrivé, appairé$/) && dans(/ téléphone parti \((ferme|coupure|silence|retire|eteint)\)/) && dans(/ téléphone arrivé$/), lignes.filter((l) => /téléphone (arrivé|parti)/.test(l)).join(' | '));
    check('8f. les étapes de la page y sont (attente, reprise, écran de départ, copie de sécurité, échange par le Wi-Fi, compte rendu)', dans(/ page : Synchroniser : attente \(téléphone absent\)$/) && dans(/ page : Synchroniser : fin de l'attente, reprise$/) && dans(/ page : Synchroniser : écran de départ de la première synchronisation$/) && dans(/ page : Synchroniser : copie de sécurité$/) && dans(/ page : Synchroniser : échange avec le téléphone \(Wi-Fi\)$/) && dans(/ page : Synchroniser : compte rendu$/), lignes.filter((l) => /page :/.test(l)).join(' | '));
    const perso = lignes.filter((l) => /[A-Za-z]:[\\/]|\\\\|trk-sf-|https?:|file:/i.test(l) || l.includes(NOM_FAUX) || l.toLowerCase().includes(RACINE.toLowerCase()));
    check('8f. aucun nom de téléphone, aucun chemin du disque, aucune adresse web dans le journal', perso.length === 0, perso.join(' | '));
    check('8f. la page n\'y note aucun nom de session (étapes seulement)', !lignes.some((l) => / page : .*(wingfoil|\.gpx|Itin )/i.test(l)), lignes.filter((l) => /page :/.test(l)).join(' | '));
  }
} catch (e) {
  check(`script interrompu : ${e.stack ?? e.message}`, false);
} finally {
  // Un programme resté ouvert par une erreur : seuls ceux que ce script a lancés sont tués, par leur numéro.
  for (const pid of lances) if (vivant(pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  await pause(800); // attente fixe voulue : les programmes tués relâchent leurs fichiers avant l'effacement
  rmSync(RACINE, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
}

console.log(echecs === 0 ? '\nTout passe.' : `\n${echecs} échec(s).`);
process.exit(echecs === 0 ? 0 : 1);
