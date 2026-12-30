// Application Tracker pour montre Garmin : pilote du SDK Connect IQ en ligne de commande, depuis la racine du dépôt.
//
//   node montre/montre.mjs etat                  SDK et sa version, produits du manifeste installés ou non, mémoire
//                                                accordée à une application et version de Connect IQ par modèle
//                                                installé, clé, Java ; code 1 et une phrase par manque
//   node montre/montre.mjs construire [modèle]   compile montre/bin/tracker.prg (monkeyc), signé par la clé ; une
//                                                construction de mise au point, --release pour celle de la montre
//                                                (sans le code annoté debug, la démonstration comprise)
//   node montre/montre.mjs simulateur            lance le simulateur s'il ne tourne pas, attend qu'il réponde sur son
//                                                port, et rend la main
//   node montre/montre.mjs lancer [modèle]       construit, s'assure du simulateur, y joue l'application (monkeydo) et
//                                                imprime sa sortie (ses System.println) ; --secondes N la coupe après
//                                                N secondes (DUREE_LANCER_S par défaut)
//   node montre/montre.mjs capture [modèle]      comme lancer, puis capture la fenêtre du simulateur après N secondes
//                                                (--secondes N, DUREE_CAPTURE_S par défaut ; montre/montre-capture.ps1,
//                                                sous Windows) : l'écran de la montre dans montre/bin/captures/<modèle>.png,
//                                                rogné d'après le simulator.json du modèle, et la fenêtre entière dans
//                                                <modèle>-fenetre.png ; code 1 si la fenêtre manque ou si l'écran capturé
//                                                est d'une seule couleur
//   node montre/montre.mjs essais [modèle]       construit avec les essais (--unit-test), les joue dans le simulateur ;
//                                                code 1 si le résumé manque, n'est pas PASSED ou ne compte aucun essai
//   lancer et capture : --demo <scénario> joue la démonstration (chiffres réalistes, boutons appuyés par le code ;
//                                                SCENARIOS_DEMO ; --ecran vitesse|vent|pumping, l'écran montré),
//                                                --langue fre|eng la langue des textes (fre par
//                                                défaut) ; par un second jungle écrit dans montre/bin ; --release
//                                                joue la construction pour la montre, sans démonstration ; --memoire
//                                                imprime chaque seconde la mémoire employée (annotation memoire)
//   node montre/montre.mjs installer [modèle]    construit pour la montre (-r), puis copie le .prg dans GARMIN\APPS de la montre branchée :
//                                                vue comme un lecteur, sinon en MTP (montre/montre-mtp.ps1) ; sinon
//                                                dit comment le copier à la main
//   node montre/montre.mjs journaux              recopie les fichiers de GARMIN\APPS\LOGS de la montre branchée
//                                                (sorties et journal de plantage) dans montre/bin/journaux
//   node montre/montre.mjs sessions              liste les fichiers d'activité (FIT) de GARMIN\Activity de la montre
//                                                branchée, du plus récent au plus ancien, et recopie les plus récents
//                                                (--nombre N, NOMBRE_SESSIONS par défaut) dans montre/bin/sessions ;
//                                                la montre n'est que lue
//
// Modèle par défaut : le premier produit du manifeste (montre/manifest.xml). Un modèle doit être installé par le SDK
// Manager de Garmin pour être compilé ou simulé.
//
// SDK : `TRACKER_MONTRE_SDK` s'il est donné, sinon le dossier nommé par `%APPDATA%\Garmin\ConnectIQ\current-sdk.cfg`
// (le SDK courant du SDK Manager), sinon le plus récent de `…\ConnectIQ\Sdks\`. Modèles : `…\ConnectIQ\Devices\`, un
// dossier par modèle, avec son compiler.json (mémoire accordée par type d'application, version de Connect IQ).
// Clé du développeur : `TRACKER_MONTRE_CLE` s'il est donné, sinon `gtracker-signing/montre/developer_key.der` sous le
// dossier personnel (faite pour Gtracker, elle signe aussi cette application) ; jamais dans le dépôt, jamais refaite par
// cet outil.
//
// monkeyc et monkeydo sont des `.bat` sous Windows : Node ne les lance que par l'interpréteur de commandes, sur une
// ligne où chaque chemin est entre guillemets (le dépôt peut vivre sous un dossier qui porte une espace). Le code de
// sortie de monkeydo ne fait jamais foi (il vaut 1 même quand tout va bien) : essais et lancement se jugent sur sa
// sortie. Sans dépendance.

import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const MONTRE = dirname(fileURLToPath(import.meta.url))
const MANIFESTE = join(MONTRE, 'manifest.xml')
const JUNGLE = join(MONTRE, 'monkey.jungle')
const BIN = join(MONTRE, 'bin')
const PRG = join(BIN, 'tracker.prg')
// Construction avec les essais, à part : elle n'est jamais celle qu'on installe sur la montre.
const PRG_ESSAIS = join(BIN, 'tracker-essais.prg')
// Second jungle d'une construction pour le simulateur (scénario de démonstration, langue), refait à chaque fois.
const JUNGLE_SIMULATEUR = join(BIN, 'simulateur.jungle')
// Copie des journaux de la montre, vidée à chaque relevé.
const JOURNAUX = join(BIN, 'journaux')
// Captures de l'écran du simulateur, une par modèle, refaites à chaque capture.
const CAPTURES = join(BIN, 'captures')
// Copie des fichiers d'activité de la montre : jamais vidée, un fichier déjà là avec la même taille n'est pas recopié.
// Ces fichiers sont des données réelles : montre/bin est ignoré par git.
const SESSIONS = join(BIN, 'sessions')
/** Nombre de fichiers d'activité recopiés par `sessions` sans `--nombre` : les plus récents. */
export const NOMBRE_SESSIONS = 3
/** Script de la montre en MTP, par l'objet Shell.Application de Windows. */
export const SCRIPT_MTP = join(MONTRE, 'montre-mtp.ps1')
/** Script de la capture de la fenêtre du simulateur, par la fonction PrintWindow de Windows. */
export const SCRIPT_CAPTURE = join(MONTRE, 'montre-capture.ps1')

/** Durée par défaut de `lancer` avant de couper l'application, en secondes. */
export const DUREE_LANCER_S = 15
/**
 * Attente par défaut de `capture` entre le lancement de l'application et la capture, en secondes : le temps que
 * monkeydo envoie le programme au simulateur, que celui-ci change de modèle s'il le faut, et que l'écran soit dessiné.
 */
export const DUREE_CAPTURE_S = 5
/** Marge laissée à monkeydo au-delà de l'attente de la capture, avant qu'il soit coupé de toute façon, en secondes. */
const MARGE_CAPTURE_S = 60
/** Délai du script de capture, en secondes : il tient d'ordinaire en une seconde. */
const DELAI_SCRIPT_CAPTURE_S = 60
/** Durée au-delà de laquelle les essais sont coupés, en secondes : ils tiennent d'ordinaire en quelques secondes. */
const DUREE_ESSAIS_S = 180
/** Le simulateur peut refuser la première connexion : monkeydo est retenté, avec une pause entre deux. */
const ESSAIS_CONNEXION = 3
const PAUSE_CONNEXION_MS = 3000
/** Ports où le simulateur accepte monkeydo : le premier libre de 1234 à 1238. */
export const PORTS_SIMULATEUR = [1234, 1235, 1236, 1237, 1238]
/** Attente du port du simulateur après son lancement, en secondes : il répond quelques secondes après sa fenêtre. */
const ATTENTE_SIMULATEUR_S = 60
/** Délai d'une copie par la montre en MTP, en secondes : la copie du Shell est asynchrone. */
const DELAI_MTP_S = 60

/** Erreur attendue (manque, refus) : son message est dit tel quel, sans trace de Node. */
export class ErreurMontre extends Error {}

// ---------- parties pures, essayées par montre.test.mjs ----------

/** Programmes du SDK, dans son dossier `bin` : des `.bat` et `simulator.exe` sous Windows. */
export function programmesDuSdk(plateforme = process.platform) {
  return plateforme === 'win32'
    ? { monkeyc: 'monkeyc.bat', monkeydo: 'monkeydo.bat', simulator: 'simulator.exe' }
    : { monkeyc: 'monkeyc', monkeydo: 'monkeydo', simulator: 'connectiq' }
}

/** Dossier du SDK courant lu dans `current-sdk.cfg` : la première ligne non vide, sans séparateur final ; null sinon. */
export function lireCurrentSdk(texte) {
  const ligne = String(texte ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (!ligne) return null
  const sansFin = ligne.replace(/[\\/]+$/, '')
  return sansFin.length > 0 ? sansFin : null
}

/** Version « a.b.c » lue dans un nom de dossier du SDK (`connectiq-sdk-win-9.3.0-2026-…`), en nombres ; null sinon. */
export function versionDuSdk(nom) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(nom))
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Le nom de dossier du SDK le plus récent : la plus haute version, puis le nom le plus grand (sa date) ; null sinon. */
export function sdkLePlusRecent(noms) {
  const candidats = noms.filter((n) => versionDuSdk(n) !== null)
  if (candidats.length === 0) return null
  return candidats.reduce((a, b) => {
    const va = versionDuSdk(a)
    const vb = versionDuSdk(b)
    for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return va[i] > vb[i] ? a : b
    return a >= b ? a : b
  })
}

/** Les sous-dossiers d'un dossier, triés ; liste vide si le dossier manque. */
function sousDossiers(dossier) {
  if (!dossier || !existsSync(dossier)) return []
  return readdirSync(dossier, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
}

/** Dossier `Garmin\ConnectIQ` du SDK Manager, ou null hors de Windows (pas d'`APPDATA`). */
export function dossierConnectIq(env = process.env) {
  return env.APPDATA ? join(env.APPDATA, 'Garmin', 'ConnectIQ') : null
}

/**
 * Le SDK à employer : `{ dossier, source }`, ou null si aucun. `source` : « variable » (`TRACKER_MONTRE_SDK`),
 * « courant » (`current-sdk.cfg`) ou « plus récent » (dossier `Sdks`). Un dossier nommé mais absent n'est pas retenu.
 */
export function trouverSdk({ env = process.env, connectIq = dossierConnectIq(env) } = {}) {
  if (env.TRACKER_MONTRE_SDK) {
    return existsSync(env.TRACKER_MONTRE_SDK) ? { dossier: env.TRACKER_MONTRE_SDK, source: 'variable' } : null
  }
  if (!connectIq) return null
  const cfg = join(connectIq, 'current-sdk.cfg')
  if (existsSync(cfg)) {
    const dossier = lireCurrentSdk(readFileSync(cfg, 'utf8'))
    if (dossier && existsSync(dossier)) return { dossier, source: 'courant' }
  }
  const sdks = join(connectIq, 'Sdks')
  const nom = sdkLePlusRecent(sousDossiers(sdks))
  return nom ? { dossier: join(sdks, nom), source: 'plus récent' } : null
}

/** Les modèles de montres installés : les sous-dossiers de `ConnectIQ\Devices`, triés. */
export function listerModeles(connectIq) {
  return connectIq ? sousDossiers(join(connectIq, 'Devices')) : []
}

/** Les produits du manifeste (`<iq:product id="…"/>`), dans leur ordre. */
export function produitsDuManifeste(xml) {
  const sansCommentaires = String(xml).replace(/<!--[\s\S]*?-->/g, '')
  return [...sansCommentaires.matchAll(/<iq:product\s+id\s*=\s*"([^"]+)"/g)].map((m) => m[1])
}

/** Le premier produit du manifeste, ou null. */
export function premierProduit(xml) {
  return produitsDuManifeste(xml)[0] ?? null
}

/** Les produits du manifeste dont le modèle n'est pas installé, dans leur ordre. */
export function produitsNonInstalles(produits, installes) {
  return produits.filter((p) => !installes.includes(p))
}

/** Clé sans casse ni ponctuation : « watch-app », « watchApp » et « WATCH_APP » se valent. */
const normaliser = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')

/** La valeur de la clé `nom` d'un objet, casse et ponctuation indifférentes ; undefined sinon. */
function champ(objet, nom) {
  if (!objet || typeof objet !== 'object') return undefined
  const cle = Object.keys(objet).find((k) => normaliser(k) === normaliser(nom))
  return cle === undefined ? undefined : objet[cle]
}

const entierPositif = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Compare deux versions « a.b.c » nombre par nombre. */
function comparerVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * Ce que dit le compiler.json d'un modèle : `{ memoire, version }`, la mémoire accordée à une application de type
 * `watch-app` en octets, et la version de Connect IQ (la plus haute si plusieurs références du modèle en portent une) ;
 * null pour ce qui manque. Lecture tolérante, le format n'étant pas documenté : `appTypes` en liste d'objets
 * `{ type, memoryLimit }` ou en objet indexé par type ; version en `connectIQVersion` ou dans `partNumbers[]`. Ne
 * lève jamais.
 */
export function lireCompilerJson(texte) {
  let json = null
  try {
    json = JSON.parse(String(texte ?? '').replace(/^\uFEFF/, ''))
  } catch {
    return { memoire: null, version: null }
  }
  return { memoire: memoireWatchApp(json), version: versionConnectIq(json) }
}

function memoireWatchApp(json) {
  const types = champ(json, 'appTypes')
  if (Array.isArray(types)) {
    const entree = types.find((t) => t && typeof t === 'object' && normaliser(t.type ?? t.name ?? t.id ?? '') === 'watchapp')
    return entree ? entierPositif(champ(entree, 'memoryLimit')) : null
  }
  if (types && typeof types === 'object') {
    const v = champ(types, 'watchApp')
    return v && typeof v === 'object' ? entierPositif(champ(v, 'memoryLimit')) : entierPositif(v)
  }
  return null
}

function versionConnectIq(json) {
  const parts = champ(json, 'partNumbers')
  const sources = [json, ...(Array.isArray(parts) ? parts : [])]
  const versions = sources
    .map((s) => champ(s, 'connectIQVersion'))
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).trim())
    .filter((v) => /^\d+(\.\d+)*$/.test(v))
  return versions.length ? versions.reduce((a, b) => (comparerVersions(a, b) >= 0 ? a : b)) : null
}

/** Une mémoire en octets, dite en kilo-octets (« 768 Ko », « 1 024 Ko ») ; « inconnue » sans valeur. */
export function formatMemoire(octets) {
  if (!Number.isFinite(octets) || octets <= 0) return 'inconnue'
  return `${String(Math.round(octets / 1024)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Ko`
}

/** Une ligne sur un modèle installé : mémoire accordée à une application et version de Connect IQ. */
export function decrireModele({ memoire, version }) {
  return `mémoire d'une application ${formatMemoire(memoire)}, Connect IQ ${version ?? 'inconnue'}`
}

/** Chemin de la clé du développeur : `TRACKER_MONTRE_CLE`, sinon sous le dossier personnel. */
export function cheminCle(env = process.env, personnel = homedir()) {
  return env.TRACKER_MONTRE_CLE || join(personnel, 'gtracker-signing', 'montre', 'developer_key.der')
}

/**
 * Un argument pour la ligne de l'interpréteur de commandes : entre guillemets s'il porte une espace ou un caractère que
 * l'interpréteur lirait (`&|<>^()`), tel quel sinon. Refuse un guillemet ou un `%` (lu comme une variable même entre
 * guillemets) et une valeur vide.
 */
export function guillemets(arg) {
  const s = String(arg)
  if (s.length === 0) throw new ErreurMontre('argument vide dans une ligne de commande')
  if (/["%\r\n]/.test(s)) throw new ErreurMontre(`caractère refusé dans une ligne de commande : ${s}`)
  return /[\s&|<>^(),;=]/.test(s) ? `"${s}"` : s
}

/** La ligne complète d'un programme du SDK et de ses arguments, prête pour l'interpréteur de commandes. */
export function ligneCommande(programme, args = []) {
  return [programme, ...args].map(guillemets).join(' ')
}

/**
 * Arguments de monkeyc : un modèle, le projet (un jungle, ou plusieurs lus dans l'ordre, séparés par `;`), la sortie,
 * la clé, les avertissements ; les essais en plus sur demande ; `release` : construction pour la montre (`-r`), qui
 * écarte le code annoté `(:debug)`, la démonstration comprise.
 */
export function argumentsMonkeyc({ appareil, jungle, sortie, cle, essais = false, release = false }) {
  const jungles = Array.isArray(jungle) ? jungle.join(';') : jungle
  return ['-d', appareil, '-f', jungles, '-o', sortie, '-y', cle, '-w', ...(essais ? ['--unit-test'] : []), ...(release ? ['-r'] : [])]
}

/**
 * Scénarios de la démonstration (montre/source/commun/TrackerDemo.mc), chacun gardé par son annotation `scenario_<nom>` :
 * `aucun` (les mesures de la montre, celui de monkey.jungle), `avant` (avant le départ, GPS prêt), `marche` (session en
 * cours), `pause` (session en pause), `fin` (en pause, menu ouvert par le bas droit, sur « Enregistrer »), `perdu`
 * (session en cours, GPS perdu), `inconnu` (session en cours, vent inconnu), `descente` (session en cours, au portant,
 * bâbord amure), `rapide` (session en cours, au près à grande vitesse), `enregistrer` (session en cours, sans pause,
 * puis « Enregistrer » au menu : l'application se ferme), `menu` (session en cours, menu de l'application ouvert),
 * `menupret` (« Prêt », menu ouvert, avec « Quitter »), `saisie` (session en cours, saisie du vent ouverte, boussole
 * simulée au nord), `refus` (session en cours, « Enregistrer » refusé une fois par la montre : l'application reste
 * ouverte, la session en pause), `saisie70` et `saisie200` (saisie ouverte, la montre tournée au 70 ou au 200), `saisie20` (vent du
 * 20, montre au 70), `saisiefixe` (saisie ouverte, sans boussole), `tenue` (saisie ouverte, bouton du milieu à
 * gauche tenu trois secondes : la valeur défile), `apied` (session en cours à pied, vers 1,5 m/s, au près),
 * `ouverture` (la boussole du vent, après la voile validée sur « Sport »), `sansvent` (« Prêt » après « sans vent »),
 * `recherche` (« Prêt » pendant la recherche du GPS), `sport` (l'écran « Sport », premier de l'application, la voile
 * choisie), `sportpied`, `sportvelo`, `sportsurf` et `sportentrainement` (« Sport », la sélection sur cette famille),
 * `pied`, `velo` et `entrainement` (« Prêt » avec cette famille), `retour` (« Prêt » à pied, puis le bas droit :
 * « Sport », « À pied » choisi), `piedmarche` et `velomarche` (session en cours à pied, à vélo : « Général » seul, en
 * km/h), `piedmenu` (session en cours à pied, menu ouvert sur « Retour »), `vagues` (la boussole des vagues, après le
 * surf validé sur « Sport »), `surf` (« Prêt » avec le surf et les vagues du 240), `surfsansvagues` (« Prêt » avec le
 * surf après « sans vagues »), `surfmarche` (session en cours en surf : « Général » seul), `surfmenu` (session en cours
 * en surf, menu ouvert sur « Vagues »), `basdroit` (session de voile en cours, puis le bas droit : la saisie du vent),
 * `surfbasdroit` (session de surf en cours, puis le bas droit : la saisie des vagues) ; `timer`, `timerrepos` et
 * `timerpause` (entraînement en cours, l'écran « Timer » au travail, au repos, timer seul en pause), `timergeneral` (le
 * même, écran « Général »), `pausetotale` (tout en pause), `choixpause` (l'écran de choix de la pause ouvert), `timermenu` (timer en pause, menu),
 * `timersansenreg`, `choixsansenreg` et `timertel` (timer du téléphone sans session ici : personne n'enregistre, le même
 * avec l'écran de choix, le téléphone seul enregistre), `timervitesse` et `timermoyenne` (« Timer » avec des positions : la
 * vitesse au travail, la moyenne de la répétition au repos), `timerjournal` (deux timers et leurs commandes, puis
 * « Enregistrer » : le journal écrit au résumé du fichier FIT, ses mots dans la sortie), `seances` (« Prêt » à
 * l'entraînement, le menu des séances ouvert), `sportactivites` (« Sport » sur les activités reçues du téléphone),
 * `lignetimer`, `listetimers` et `timermuscu` (la ligne « Timer » d'Entraînement choisie, la liste des timers ouverte, l'un
 * d'eux lancé sans session), `pausedemandee` (session en cours, la pause demandée par le haut droit et jamais confirmée ; la
 * sortie dit chaque seconde si la montre enregistre), `nonenregistre` (session que la montre refuse de lancer : le
 * bandeau d'alerte), `relance` (session arrêtée par la montre dans le dos de l'application, relancée d'elle-même, puis une
 * vraie pause, qui le reste ; l'état dans la sortie, chaque seconde), `telabsent` et `telouvrir` (session en cours que le
 * téléphone n'enregistre pas, ou pour laquelle il attend d'être ouvert : le bandeau) ; `avant` est « Prêt » avec la voile et le vent du 240.
 */
export const SCENARIOS_DEMO = ['aucun', 'avant', 'marche', 'pause', 'fin', 'perdu', 'inconnu', 'descente', 'rapide', 'enregistrer', 'menu', 'saisie', 'refus', 'saisie70', 'saisie200', 'saisie20', 'saisiefixe', 'tenue', 'apied', 'ouverture', 'sansvent', 'recherche', 'sport', 'sportpied', 'sportvelo', 'sportsurf', 'sportentrainement', 'pied', 'velo', 'entrainement', 'retour', 'piedmarche', 'velomarche', 'piedmenu', 'menupret', 'surf', 'vagues', 'surfsansvagues', 'surfmarche', 'surfmenu', 'basdroit', 'surfbasdroit', 'timer', 'timerrepos', 'timerpause', 'timergeneral', 'pausetotale', 'choixpause', 'timermenu', 'timersansenreg', 'choixsansenreg', 'timertel', 'timervitesse', 'timermoyenne', 'timerjournal', 'seances', 'sportactivites', 'lignetimer', 'listetimers', 'timermuscu', 'pausedemandee', 'nonenregistre', 'relance', 'telabsent', 'telouvrir']

/**
 * Écrans de données que la démonstration peut montrer, chacun gardé par son annotation `ecran_<nom>` ; `vitesse`, le
 * premier, est celui de monkey.jungle.
 */
export const ECRANS_DEMO = ['vitesse', 'vent', 'pumping']

/**
 * Langues que le simulateur peut montrer sans qu'on le règle à la souris, et le dossier de textes qui remplace les
 * textes anglais (relatif au dossier du projet), null pour garder ceux-ci. Le français est la langue par défaut de
 * l'application (`resources`). L'espagnol n'y est pas : les textes d'un dossier nommé pour une langue
 * (`resources-spa`) restent rangés sous cette langue, même nommés pour l'anglais ; le voir demande de changer la
 * langue du simulateur dans son menu.
 */
export const LANGUES = { fre: 'resources/strings', eng: null }

/**
 * Le second jungle d'une construction pour le simulateur, ou null s'il n'a rien à changer. `demo` et `ecran` : il
 * remplace la liste des annotations exclues de monkey.jungle pour ne garder que les fonctions du scénario et de l'écran
 * voulus (l'écran ne compte qu'avec un scénario). `langue` : le simulateur est en anglais tant qu'on ne le change pas à
 * la souris ; en français, les textes anglais sont remplacés par les français. `memoire` : le relevé de la mémoire
 * (fonction annotée `memoire`) remplace sa jumelle vide (`sansmemoire`). Refuse un scénario, un écran ou une langue
 * inconnus.
 */
export function jungleSimulateur({ demo = 'aucun', langue = 'fre', ecran = 'vitesse', memoire = false } = {}) {
  if (!SCENARIOS_DEMO.includes(demo)) throw new ErreurMontre(`scénario de démonstration inconnu : ${demo} (${SCENARIOS_DEMO.join(', ')})`)
  if (!ECRANS_DEMO.includes(ecran)) throw new ErreurMontre(`écran inconnu : ${ecran} (${ECRANS_DEMO.join(', ')})`)
  if (!Object.hasOwn(LANGUES, langue)) throw new ErreurMontre(`langue inconnue : ${langue} (${Object.keys(LANGUES).join(', ')})`)
  const lignes = []
  if (demo !== 'aucun' || memoire) {
    const exclues = [
      ...SCENARIOS_DEMO.filter((s) => s !== demo).map((s) => `scenario_${s}`),
      ...ECRANS_DEMO.filter((e) => e !== (demo !== 'aucun' ? ecran : 'vitesse')).map((e) => `ecran_${e}`),
      memoire ? 'sansmemoire' : 'memoire',
    ]
    lignes.push(`base.excludeAnnotations = ${exclues.join(';')}`)
  }
  if (LANGUES[langue]) lignes.push(`base.lang.eng = ${LANGUES[langue]}`)
  if (lignes.length === 0) return null
  return `# Écrit par node montre/montre.mjs (démonstration « ${demo} », écran ${ecran}, langue ${langue}${memoire ? ', mémoire relevée' : ''}) ; refait à chaque construction.\n${lignes.join('\n')}\n`
}

/** Arguments de monkeydo : le programme, le modèle, et l'option des essais, `/t` sous Windows (monkeydo.bat), `-t` ailleurs. */
export function argumentsMonkeydo({ prg, appareil, essais = false, plateforme = process.platform }) {
  return [prg, appareil, ...(essais ? [plateforme === 'win32' ? '/t' : '-t'] : [])]
}

/** Le résumé des essais : « PASSED (passed=1, failed=0, errors=0) » ou l'ancienne forme « PASSED (failures=0, errors=0) ». */
const RESUME_ESSAIS = /^(PASSED|FAILED)\s*\(([^)]*)\)/i

/**
 * La sortie des essais de monkeydo, lue ligne à ligne. Le verdict vient du résumé seul : `ok` est vrai si un résumé
 * PASSED est lu, sans raté ni erreur, et si au moins un essai a été joué (`joues` : « Ran N tests », sinon la somme
 * du résumé, sinon les essais nommés ; null si rien ne le dit). `resume` : `{ statut, passes, rates, erreurs }` ou
 * null ; `passes` est null quand l'ancienne forme ne le donne pas. `reussis` et `rates` nomment les essais (tables
 * « nom  PASS|FAIL|ERROR » et « Executing test … » suivies de leur statut), pour l'information seulement.
 */
export function lireSortieEssais(texte) {
  const lignes = String(texte ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
  const verdicts = new Map()
  let enCours = null
  let resume = null
  let ran = null
  for (const ligne of lignes) {
    const execution = /^Executing test\s+(.+?)\.{0,3}$/i.exec(ligne)
    if (execution) {
      enCours = execution[1]
      continue
    }
    const seul = /^(PASS|FAIL|ERROR)$/i.exec(ligne)
    if (seul && enCours) {
      verdicts.set(enCours, seul[1].toUpperCase())
      enCours = null
      continue
    }
    const total = RESUME_ESSAIS.exec(ligne)
    if (total) {
      const champs = Object.fromEntries([...total[2].matchAll(/(\w+)\s*=\s*(\d+)/g)].map((m) => [m[1].toLowerCase(), Number(m[2])]))
      resume = {
        statut: total[1].toUpperCase(),
        passes: champs.passed ?? null,
        rates: champs.failed ?? champs.failures ?? 0,
        erreurs: champs.errors ?? 0,
      }
      continue
    }
    const nombre = /^Ran\s+(\d+)\s+tests?\b/i.exec(ligne)
    if (nombre) {
      ran = Number(nombre[1])
      continue
    }
    const table = /^(\S+)\s+(PASS|FAIL|ERROR)$/i.exec(ligne)
    if (table && !/^(test|status):?$/i.test(table[1])) verdicts.set(table[1], table[2].toUpperCase())
  }
  const reussis = [...verdicts].filter(([, v]) => v === 'PASS').map(([n]) => n)
  const rates = [...verdicts].filter(([, v]) => v !== 'PASS').map(([n]) => n)
  let joues = ran
  if (joues === null && resume?.passes !== null && resume?.passes !== undefined) joues = resume.passes + resume.rates + resume.erreurs
  if (joues === null && verdicts.size > 0) joues = verdicts.size
  const ok = resume !== null && resume.statut === 'PASSED' && resume.rates === 0 && resume.erreurs === 0 && joues !== 0
  return { reussis, rates, resume, joues, ok }
}

/** Vrai dès que la sortie porte le résumé des essais : monkeydo peut alors être coupé. */
export function resumeLu(sortie) {
  return String(sortie)
    .split(/\r?\n/)
    .some((l) => RESUME_ESSAIS.test(l.trim()))
}

/**
 * Le verdict de la commande `essais` : `{ code, phrases }`. Sans résumé ou sans aucun essai joué, c'est un échec : la
 * construction ne porte aucun essai, ou la chaîne s'est arrêtée avant son résumé.
 */
export function verdictEssais(lu, { coupe = false, duree = DUREE_ESSAIS_S } = {}) {
  if (!lu.resume) {
    return {
      code: 1,
      phrases: [
        coupe
          ? `Essais coupés après ${duree} s, sans résumé : le simulateur ou monkeydo est resté bloqué.`
          : "Aucun résumé des essais : l'application construite ne porte aucun essai (annotation test exclue par le jungle, ou construction sans les essais), ou monkeydo s'est arrêté avant son résumé (voir sa sortie ci-dessus).",
      ],
    }
  }
  if (lu.joues === 0) {
    return { code: 1, phrases: ["Aucun essai joué : l'application construite ne porte aucun essai (annotation test exclue par le jungle, ou construction sans les essais)."] }
  }
  const { statut, passes, rates, erreurs } = lu.resume
  const reussis = passes ?? (lu.joues !== null ? lu.joues - rates - erreurs : '?')
  const phrases = [`Essais : ${statut}, ${reussis} réussi(s), ${rates} raté(s), ${erreurs} en erreur.`]
  if (lu.rates.length) phrases.push(`Ratés : ${lu.rates.join(', ')}`)
  return { code: lu.ok ? 0 : 1, phrases }
}

/** Vrai si la sortie de monkeydo dit qu'il n'a pas pu joindre le simulateur. */
export function echecConnexion(sortie) {
  const s = String(sortie)
  if (lireSortieEssais(s).resume) return false
  return /unable to connect|could not connect|failed to connect|error connecting|connection refused|simulator is not running/i.test(s)
}

/** Ce que la sortie de monkeydo dit d'un lancement raté, de façon sûre, avec la phrase à dire. */
const ECHECS_LANCEMENT = [
  [/unable to connect to simulator/i, "monkeydo n'a pas pu joindre le simulateur."],
  [/encountered (an )?app crash/i, "l'application a planté dans le simulateur (voir sa sortie ci-dessus)."],
  [/unhandled exception/i, "l'application a planté dans le simulateur sur une exception non rattrapée (voir sa sortie ci-dessus)."],
]

/** La phrase d'échec d'un lancement lue dans la sortie de monkeydo, ou null : son code de sortie ne compte pas. */
export function echecLancement(sortie) {
  const s = String(sortie ?? '')
  return ECHECS_LANCEMENT.find(([re]) => re.test(s))?.[1] ?? null
}

/** Lecteurs de Windows où chercher une montre : `D:\` à `Z:\` (A et B sont des disquettes, C le système). */
export function lecteursWindows() {
  return 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`)
}

/** Le dossier `GARMIN\APPS` du premier lecteur qui en porte un, ou null. */
export function trouverLecteurGarmin(racines = lecteursWindows(), existe = existsSync) {
  for (const r of racines) {
    const apps = join(r, 'GARMIN', 'APPS')
    if (existe(apps)) return apps
  }
  return null
}

/** Le journal de plantage parmi des noms de fichiers : `CIQ_LOG.YAML`, parfois écrit en `.YML` ; null sinon. */
export function journalDePlantage(noms) {
  return noms.find((n) => /^CIQ_LOG\.YA?ML$/i.test(n)) ?? null
}

/** Arguments de Windows PowerShell pour le script de la montre en MTP. */
export function argumentsMtp({ script = SCRIPT_MTP, action, fichier = null, destination = null, noms = null, secondes = DELAI_MTP_S }) {
  return [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', action,
    ...(fichier ? ['-Fichier', fichier] : []),
    ...(destination ? ['-Destination', destination] : []),
    // La barre verticale ne peut pas faire partie d'un nom de fichier sous Windows : elle sépare les noms.
    ...(noms?.length ? ['-Noms', noms.join('|')] : []),
    '-Secondes', String(secondes),
  ]
}

const STATUTS_MTP = {
  COPIE: 'copie',
  JOURNAUX: 'journaux',
  AUCUN_JOURNAL: 'aucun-journal',
  ACTIVITES: 'activites',
  AUCUNE_ACTIVITE: 'aucune-activite',
  RECOPIE: 'recopie',
  AUCUNE_MONTRE: 'aucune-montre',
  DOSSIER_INTROUVABLE: 'dossier-introuvable',
  DELAI: 'delai',
  ERREUR: 'erreur',
}
/** Statuts de réussite : un code de sortie non nul les change en erreur. */
const REUSSITES_MTP = ['copie', 'journaux', 'aucun-journal', 'activites', 'aucune-activite', 'recopie']

/**
 * Une ligne « ACTIVITE <nom>|<octets>|<date> » du script, sans son mot de tête : `{ nom, octets, date }`, la date
 * (de modification, lue par la montre) en texte ou null ; null si la ligne est illisible.
 */
export function lireActivite(texte) {
  const [nom, octets, date] = String(texte ?? '').split('|').map((p) => p.trim())
  const n = Number(octets)
  if (!nom || !Number.isFinite(n) || n < 0) return null
  return { nom, octets: n, date: date || null }
}

/**
 * La sortie du script de la montre en MTP : `{ statut, montre, fichiers, activites, detail }`. Le statut vient de la
 * ligne « RESULTAT <mot> <détail> » ; sans elle, ou si le code de sortie contredit une réussite, c'est une erreur.
 */
export function lireSortieMtp(texte, code) {
  const lignes = String(texte ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  let montre = null
  const fichiers = []
  const activites = []
  let resultat = null
  for (const l of lignes) {
    if (l.startsWith('MONTRE ')) montre = l.slice(7).trim()
    else if (l.startsWith('FICHIER ')) fichiers.push(l.slice(8).trim())
    else if (l.startsWith('ACTIVITE ')) {
      const a = lireActivite(l.slice(9))
      if (a) activites.push(a)
    } else if (l.startsWith('RESULTAT ')) resultat = /^RESULTAT\s+(\S+)\s*(.*)$/.exec(l)
  }
  if (!resultat) return { statut: 'erreur', montre, fichiers, activites, detail: lignes.at(-1) ?? `aucune sortie (code ${code})` }
  let statut = STATUTS_MTP[resultat[1]] ?? 'erreur'
  if (REUSSITES_MTP.includes(statut) && code !== 0) statut = 'erreur'
  return { statut, montre, fichiers, activites, detail: resultat[2].trim() }
}

/** Vrai pour un fichier d'activité de la montre : un `.fit`, casse indifférente. */
export function estFichierFit(nom) {
  return /\.fit$/i.test(String(nom ?? ''))
}

/** Instant d'une date de modification en texte, pour le tri ; -Infinity sans date lisible. */
function instantDe(date) {
  const ms = date ? Date.parse(date) : NaN
  return Number.isFinite(ms) ? ms : -Infinity
}

/**
 * Les fichiers d'activité, `.fit` seulement, du plus récent au plus ancien : par date de modification (celle de
 * l'enregistrement), puis par nom à rebours, les noms de Garmin (« 2026-11-24-23-07-14.fit », l'heure du départ)
 * se rangeant dans l'ordre du temps ; sans date, après ceux qui en ont une.
 */
export function trierActivites(activites) {
  return activites
    .filter((a) => estFichierFit(a.nom))
    .toSorted((a, b) => instantDe(b.date) - instantDe(a.date) || (a.nom < b.nom ? 1 : a.nom > b.nom ? -1 : 0))
}

/**
 * Le choix de `sessions` : `{ choisies, aCopier }`, les `nombre` plus récents des fichiers d'activité, et parmi eux
 * ceux à recopier ; `presents` (nom → octets) dit ce qui est déjà dans la copie locale : un fichier de même nom et de
 * même taille n'est pas recopié (une session enregistrée ne change plus), un fichier de taille différente (copie
 * interrompue) l'est.
 */
export function choisirSessions(activites, nombre, presents = new Map()) {
  const choisies = trierActivites(activites).slice(0, Math.max(0, nombre))
  return { choisies, aCopier: choisies.filter((a) => presents.get(a.nom) !== a.octets) }
}

/** La phrase à dire pour un résultat du script de la montre en MTP qui n'est pas une réussite. */
export function phraseMtp({ statut, montre, detail }) {
  const ou = montre ? ` sur ${montre}` : ''
  switch (statut) {
    case 'aucune-montre':
      return "Aucune montre trouvée en MTP : aucun appareil de « Ce PC » ne porte de dossier GARMIN (montre débranchée, ou pas encore vue par Windows)."
    case 'dossier-introuvable':
      return `Dossier ${detail || 'attendu'} introuvable${ou}.`
    case 'delai':
      return `Délai dépassé${ou} : ${detail || 'la copie ne s’est pas achevée'}.`
    default:
      return `Échec de la montre en MTP${ou} : ${detail || 'cause inconnue'}.`
  }
}

/** Nom de fichier sûr pour un modèle : lettres, chiffres, tiret et soulignement, comme les dossiers de `Devices`. */
const NOM_DE_MODELE = /^[A-Za-z0-9_-]+$/

/**
 * Les fichiers d'une capture pour un modèle : `{ ecran, fenetre }`, l'écran de la montre (`<modèle>.png`) et la fenêtre
 * entière du simulateur (`<modèle>-fenetre.png`). Refuse un nom de modèle qui sortirait du dossier.
 */
export function cheminsCapture(appareil, dossier = CAPTURES, { demo = 'aucun', langue = 'fre', ecran = 'vitesse', release = false } = {}) {
  if (!NOM_DE_MODELE.test(String(appareil ?? ''))) throw new ErreurMontre(`nom de modèle refusé pour une capture : ${appareil}`)
  if (!SCENARIOS_DEMO.includes(demo)) throw new ErreurMontre(`scénario de démonstration inconnu : ${demo}`)
  if (!ECRANS_DEMO.includes(ecran)) throw new ErreurMontre(`écran inconnu : ${ecran}`)
  if (!Object.hasOwn(LANGUES, langue)) throw new ErreurMontre(`langue inconnue : ${langue}`)
  const autreEcran = demo !== 'aucun' && ecran !== 'vitesse' ? ecran : null
  const nom = [appareil, autreEcran, demo !== 'aucun' ? demo : null, release ? 'release' : null, langue !== 'fre' ? langue : null].filter(Boolean).join('-')
  return { ecran: join(dossier, `${nom}.png`), fenetre: join(dossier, `${nom}-fenetre.png`) }
}

/**
 * Ce que dit le simulator.json d'un modèle pour une capture : `{ zone, image }`. `zone` : l'écran de la montre dans
 * l'image du modèle (`display.location`), `{ x, y, largeur, hauteur }` en pixels, ou null si elle manque ou est fausse ;
 * `image` : le nom du fichier de l'image du modèle (clé `image` de premier niveau), ou null. Ne lève jamais.
 */
export function lireSimulatorJson(texte) {
  let json = null
  try {
    json = JSON.parse(String(texte ?? '').replace(/^﻿/, ''))
  } catch {
    return { zone: null, image: null }
  }
  const nom = champ(json, 'image')
  // Un nom seul, sans séparateur : l'image reste dans le dossier du modèle.
  const image = typeof nom === 'string' && /^[^\\/:]+$/.test(nom.trim()) && nom.trim() !== '..' ? nom.trim() : null
  const lieu = champ(champ(json, 'display'), 'location')
  if (!lieu || typeof lieu !== 'object') return { zone: null, image }
  const [x, y, largeur, hauteur] = ['x', 'y', 'width', 'height'].map((k) => Number(champ(lieu, k)))
  if (![x, y, largeur, hauteur].every(Number.isInteger) || x < 0 || y < 0 || largeur <= 0 || hauteur <= 0) return { zone: null, image }
  return { zone: { x, y, largeur, hauteur }, image }
}

/**
 * Arguments de Windows PowerShell pour le script de capture ; la zone de l'écran, la fenêtre entière et l'image du
 * modèle (pour vérifier que le simulateur le montre bien) sont facultatives.
 */
export function argumentsCapture({ script = SCRIPT_CAPTURE, sortie, fenetre = null, zone = null, modele = null }) {
  return [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Sortie', sortie,
    ...(zone ? ['-Zone', `${zone.x},${zone.y},${zone.largeur},${zone.hauteur}`] : []),
    ...(fenetre ? ['-Fenetre', fenetre] : []),
    ...(modele ? ['-Modele', modele] : []),
  ]
}

const STATUTS_CAPTURE = {
  CAPTURE: 'capture',
  AUCUN_SIMULATEUR: 'aucun-simulateur',
  AUCUNE_FENETRE: 'aucune-fenetre',
  IMAGE_UNIE: 'image-unie',
  AUTRE_MODELE: 'autre-modele',
  ERREUR: 'erreur',
}

/**
 * La sortie du script de capture : `{ statut, fenetre, rognee, raison, modele, image, dessines, total, detail }`.
 * `fenetre` : taille de la fenêtre (« 801x1031 ») ou null ; `rognee` : vrai si l'image est rognée à l'écran de la
 * montre, faux si c'est la fenêtre entière (`raison` dit pourquoi), null si le script ne l'a pas dit ; `modele` :
 * `{ verifie: true, concordance }` (« 234/252 ») ou `{ verifie: false, raison }`, null si le script ne l'a pas dit ;
 * `image`, `dessines`, `total` : taille de l'image jugée, pixels dessinés et pixels regardés, lus dans le détail du
 * résultat. Sans ligne de résultat, ou si le code de sortie contredit une réussite, c'est une erreur.
 */
export function lireSortieCapture(texte, code) {
  const lignes = String(texte ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  let fenetre = null
  let rognee = null
  let raison = null
  let modele = null
  let resultat = null
  for (const l of lignes) {
    if (l.startsWith('FENETRE ')) fenetre = l.slice(8).trim()
    else if (l.startsWith('ROGNEE ')) rognee = true
    else if (l.startsWith('ENTIERE')) {
      rognee = false
      raison = l.slice(7).trim() || null
    } else if (l.startsWith('MODELE ')) {
      const nonVerifie = /^MODELE non verifie\s*:?\s*(.*)$/.exec(l)
      modele = nonVerifie ? { verifie: false, raison: nonVerifie[1].trim() || null } : { verifie: true, concordance: l.slice(7).trim() }
    } else if (l.startsWith('RESULTAT ')) resultat = /^RESULTAT\s+(\S+)\s*(.*)$/.exec(l)
  }
  const base = { fenetre, rognee, raison, modele, image: null, dessines: null, total: null }
  if (!resultat) return { ...base, statut: 'erreur', detail: lignes.at(-1) ?? `aucune sortie (code ${code})` }
  let statut = STATUTS_CAPTURE[resultat[1]] ?? 'erreur'
  if (statut === 'capture' && code !== 0) statut = 'erreur'
  const detail = resultat[2].trim()
  const mesure = /^(\d+x\d+)\s+(\d+)\/(\d+)$/.exec(detail)
  if (mesure) Object.assign(base, { image: mesure[1], dessines: Number(mesure[2]), total: Number(mesure[3]) })
  return { ...base, statut, detail }
}

/** La phrase à dire pour un résultat du script de capture qui n'est pas une réussite. */
export function phraseCapture({ statut, detail, image }, appareil = null) {
  switch (statut) {
    case 'autre-modele':
      return `Capture refusée : le simulateur ne montre pas ${appareil ?? 'le modèle visé'}${detail ? ` (${detail})` : ''}. Il n'a pas encore fini de changer de modèle (allonger --secondes), ou il dessine à une autre échelle que l'image du modèle (mise à l'échelle de Windows).`
    case 'aucun-simulateur':
      return 'Aucun simulateur en marche : le lancer (node montre/montre.mjs simulateur) et réessayer.'
    case 'aucune-fenetre':
      return `Fenêtre du simulateur introuvable${detail ? ` (${detail})` : ''} : il lui faut une session Windows ouverte ; regarder s'il s'est fermé.`
    case 'image-unie':
      return `Capture refusée : l'écran capturé${image ? ` (${image})` : ''} est d'une seule couleur, rien n'y est dessiné. L'application n'est pas encore affichée (allonger --secondes), ou le simulateur ne s'est pas redessiné.`
    default:
      return `Échec de la capture du simulateur : ${detail || 'cause inconnue'}.`
  }
}

/**
 * Commande, modèle et options : `{ commande, appareil, secondes, demo, langue, ecran, release, memoire, nombre }` ;
 * `secondes` est null sans `--secondes`, chaque commande prenant alors sa durée par défaut ; `demo`, `langue`, `ecran`
 * et `nombre` sont null sans `--demo`, `--langue`, `--ecran` ou `--nombre`. Refuse une option inconnue, une durée ou
 * un nombre faux, un scénario, une langue ou un écran inconnus.
 */
export function analyserArguments(argv) {
  const libres = []
  let secondes = null
  let demo = null
  let langue = null
  let ecran = null
  let release = false
  let memoire = false
  let nombre = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--secondes') {
      const n = Number(argv[++i])
      if (!Number.isFinite(n) || n <= 0) throw new ErreurMontre(`--secondes attend un nombre de secondes positif (reçu : ${argv[i] ?? 'rien'})`)
      secondes = n
    } else if (a === '--nombre') {
      const n = Number(argv[++i])
      if (!Number.isInteger(n) || n < 1) throw new ErreurMontre(`--nombre attend un nombre entier de fichiers, 1 ou plus (reçu : ${argv[i] ?? 'rien'})`)
      nombre = n
    } else if (a === '--demo') {
      const nom = argv[++i]
      if (!SCENARIOS_DEMO.includes(nom)) throw new ErreurMontre(`--demo attend un scénario parmi ${SCENARIOS_DEMO.join(', ')} (reçu : ${nom ?? 'rien'})`)
      demo = nom
    } else if (a === '--langue') {
      const nom = argv[++i]
      if (!Object.hasOwn(LANGUES, nom ?? '')) throw new ErreurMontre(`--langue attend ${Object.keys(LANGUES).join(', ')} (reçu : ${nom ?? 'rien'})`)
      langue = nom
    } else if (a === '--ecran') {
      const nom = argv[++i]
      if (!ECRANS_DEMO.includes(nom)) throw new ErreurMontre(`--ecran attend ${ECRANS_DEMO.join(', ')} (reçu : ${nom ?? 'rien'})`)
      ecran = nom
    } else if (a === '--release') release = true
    else if (a === '--memoire') memoire = true
    else if (a.startsWith('--')) throw new ErreurMontre(`option inconnue : ${a}`)
    else libres.push(a)
  }
  if (libres.length > 2) throw new ErreurMontre(`trop d'arguments : ${libres.join(' ')}`)
  return { commande: libres[0] ?? null, appareil: libres[1] ?? null, secondes, demo, langue, ecran, release, memoire, nombre }
}

/**
 * Refuse les options qui ne vont pas avec la commande ; rend les réglages de la construction pour le simulateur
 * (`{ demo, langue, ecran, memoire }`). `--release` vaut pour construire, lancer et capture, sans démonstration ;
 * `--memoire` pour lancer et capture.
 */
export function verifierOptions({ commande, demo, langue, ecran, release, memoire, nombre }) {
  if (nombre !== null && commande !== 'sessions') throw new ErreurMontre('--nombre ne vaut que pour sessions.')
  const simulees = ['lancer', 'capture'].includes(commande)
  if ((demo || langue || ecran) && !simulees) throw new ErreurMontre('--demo, --ecran et --langue ne valent que pour lancer et capture.')
  if (ecran && (!demo || demo === 'aucun')) throw new ErreurMontre("--ecran ne vaut qu'avec un scénario de --demo : c'est la démonstration qui montre l'écran voulu.")
  if (release && !simulees && commande !== 'construire') throw new ErreurMontre('--release ne vaut que pour construire, lancer et capture (installer construit toujours pour la montre).')
  if (release && demo && demo !== 'aucun') throw new ErreurMontre('--release joue la construction pour la montre, qui ne porte pas la démonstration : pas de --demo avec lui.')
  if (memoire && !simulees) throw new ErreurMontre('--memoire ne vaut que pour lancer et capture.')
  return { demo: demo ?? 'aucun', langue: langue ?? 'fre', ecran: ecran ?? 'vitesse', memoire }
}

// ---------- port du simulateur ----------

/** Hôte du simulateur : la machine elle-même. */
const HOTE_SIMULATEUR = '127.0.0.1'

/** Vrai si un programme accepte une connexion TCP sur ce port ; la connexion est refermée aussitôt. */
export function sonderPort(port, { hote = HOTE_SIMULATEUR, delaiMs = 500 } = {}) {
  return new Promise((ok) => {
    const prise = connect({ port, host: hote })
    const fin = (v) => {
      prise.destroy()
      ok(v)
    }
    prise.setTimeout(delaiMs, () => fin(false))
    prise.once('connect', () => fin(true))
    prise.once('error', () => fin(false))
  })
}

/** Les ports qui répondent, dans l'ordre donné. */
export async function portsOuverts(ports = PORTS_SIMULATEUR, sonder = sonderPort) {
  const ouverts = []
  for (const p of ports) if (await sonder(p)) ouverts.push(p)
  return ouverts
}

/** Le premier port qui répond, sondé jusqu'à `totalMs`, une pause de `pauseMs` entre deux tours ; null sinon. */
export async function attendrePort(ports, { totalMs, pauseMs = 500, sonder = sonderPort } = {}) {
  const limite = Date.now() + totalMs
  for (;;) {
    const [port] = await portsOuverts(ports, sonder)
    if (port !== undefined) return port
    if (Date.now() >= limite) return null
    await pause(pauseMs)
  }
}

// ---------- lancement des programmes ----------

/**
 * Lance une ligne par l'interpréteur de commandes (les `.bat` du SDK l'exigent) et relève sa sortie, imprimée au fil
 * de l'eau si `imprimer`. `secondes` : au-delà, l'arbre des processus est coupé (`coupe` vrai). `arreterSi(sortie)` :
 * vrai, l'arbre est coupé aussitôt (`arrete` vrai), sans attendre que le programme rende la main. `signal` (un
 * AbortSignal) : l'arbre est coupé dès qu'il est levé, de même (`arrete` vrai). Rend `{ code, sortie, coupe, arrete }`.
 */
export function executer(ligne, { cwd = MONTRE, secondes = null, imprimer = false, arreterSi = null, signal = null } = {}) {
  return new Promise((ok) => {
    const enfant = spawn(ligne, { cwd, shell: true, windowsHide: true })
    let sortie = ''
    let coupe = false
    let arrete = false
    const surSignal = () => {
      if (arrete || coupe) return
      arrete = true
      arreterArbre(enfant)
    }
    if (signal?.aborted) surSignal()
    else signal?.addEventListener('abort', surSignal, { once: true })
    const relever = (d) => {
      const s = d.toString()
      sortie += s
      if (imprimer) process.stdout.write(s)
      if (arreterSi && !arrete && !coupe && arreterSi(sortie)) {
        arrete = true
        arreterArbre(enfant)
      }
    }
    enfant.stdout.on('data', relever)
    enfant.stderr.on('data', relever)
    const minuterie =
      secondes === null
        ? null
        : setTimeout(() => {
            coupe = true
            arreterArbre(enfant)
          }, secondes * 1000)
    const finir = () => {
      if (minuterie) clearTimeout(minuterie)
      signal?.removeEventListener('abort', surSignal)
    }
    enfant.on('error', (e) => {
      finir()
      ok({ code: 1, sortie: sortie + String(e), coupe, arrete })
    })
    enfant.on('close', (code) => {
      finir()
      ok({ code: code ?? 1, sortie, coupe, arrete })
    })
  })
}

/** Arrête un processus et ses enfants : sous Windows, l'interpréteur de commandes seul laisserait Java tourner. */
function arreterArbre(enfant) {
  if (process.platform === 'win32' && enfant.pid) spawnSync('taskkill', ['/pid', String(enfant.pid), '/T', '/F'], { windowsHide: true })
  else enfant.kill()
}

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms))

/** Lance le script de la montre en MTP et lit sa sortie ; toujours borné dans le temps. */
function executerMtp(options) {
  const secondes = options.secondes ?? DELAI_MTP_S
  const r = spawnSync('powershell', argumentsMtp({ ...options, secondes }), { encoding: 'utf8', windowsHide: true, timeout: (secondes + 60) * 1000 })
  if (r.error) return { statut: 'erreur', montre: null, fichiers: [], detail: String(r.error.message ?? r.error) }
  return lireSortieMtp(`${r.stdout ?? ''}\n${r.stderr ?? ''}`, r.status)
}

/** Lance le script de capture et lit sa sortie ; toujours borné dans le temps. */
function executerCapture(options) {
  const r = spawnSync('powershell', argumentsCapture(options), { encoding: 'utf8', windowsHide: true, timeout: DELAI_SCRIPT_CAPTURE_S * 1000 })
  if (r.error) return lireSortieCapture(String(r.error.message ?? r.error), 1)
  return lireSortieCapture(`${r.stdout ?? ''}\n${r.stderr ?? ''}`, r.status)
}

// ---------- environnement du poste ----------

/** Le SDK, ses programmes et le dossier des modèles, ou une erreur qui dit quoi installer. */
function exigerSdk() {
  const sdk = trouverSdk()
  if (!sdk) throw new ErreurMontre("SDK absent : l'installer par le SDK Manager de Garmin (node montre/montre.mjs etat pour le détail).")
  const programmes = Object.fromEntries(Object.entries(programmesDuSdk()).map(([nom, fichier]) => [nom, join(sdk.dossier, 'bin', fichier)]))
  const manquant = Object.values(programmes).find((p) => !existsSync(p))
  if (manquant) throw new ErreurMontre(`SDK incomplet : ${manquant} manque ; le réinstaller par le SDK Manager.`)
  return { ...sdk, programmes }
}

function produitsDuProjet() {
  return existsSync(MANIFESTE) ? produitsDuManifeste(readFileSync(MANIFESTE, 'utf8')) : []
}

/** Le modèle visé : celui donné, sinon le premier produit du manifeste ; il doit être installé. */
function exigerAppareil(appareil, installes) {
  const choisi = appareil ?? produitsDuProjet()[0]
  if (!choisi) throw new ErreurMontre('aucun produit dans montre/manifest.xml : y ajouter le modèle de la montre.')
  if (!installes.includes(choisi)) {
    throw new ErreurMontre(`modèle ${choisi} non installé : l'ajouter par le SDK Manager de Garmin (Devices), ou viser un modèle installé (${installes.join(', ') || 'aucun'}).`)
  }
  return choisi
}

function exigerCle() {
  const cle = cheminCle()
  if (!existsSync(cle)) throw new ErreurMontre(`clé du développeur introuvable : ${cle} (variable TRACKER_MONTRE_CLE pour un autre chemin).`)
  return cle
}

/** Mémoire et version de Connect IQ d'un modèle installé, lues dans son compiler.json ; inconnues s'il manque. */
function infoModele(connectIq, modele) {
  const fichier = join(connectIq, 'Devices', modele, 'compiler.json')
  if (!existsSync(fichier)) return { memoire: null, version: null }
  try {
    return lireCompilerJson(readFileSync(fichier, 'utf8'))
  } catch {
    return { memoire: null, version: null }
  }
}

/** Java répond-il ? Sa première ligne de version, ou null. */
function versionJava() {
  const r = spawnSync('java', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (r.error || r.status !== 0) return null
  return `${r.stderr ?? ''}${r.stdout ?? ''}`.split(/\r?\n/).find((l) => l.trim()) ?? 'version illisible'
}

/** Le simulateur tourne-t-il ? Sous Windows, son processus est `simulator.exe`. */
function simulateurActif() {
  if (process.platform !== 'win32') return false
  const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq simulator.exe', '/NH'], { encoding: 'utf8', windowsHide: true })
  return /simulator\.exe/i.test(r.stdout ?? '')
}

// ---------- commandes ----------

function etat() {
  const manques = []
  const sdk = trouverSdk()
  if (sdk) {
    const version = versionDuSdk(basename(sdk.dossier))
    console.log(`SDK : ${sdk.dossier} (${sdk.source}), version ${version ? version.join('.') : 'inconnue'}`)
    for (const fichier of Object.values(programmesDuSdk())) {
      if (!existsSync(join(sdk.dossier, 'bin', fichier))) manques.push(`SDK incomplet : bin\\${fichier} manque ; le réinstaller par le SDK Manager.`)
    }
  } else {
    console.log('SDK : introuvable')
    manques.push("SDK absent : l'installer par le SDK Manager de Garmin.")
  }
  const connectIq = dossierConnectIq()
  const modeles = listerModeles(connectIq)
  const produits = produitsDuProjet()
  console.log(`Produits du manifeste (${produits.length}) :`)
  for (const [i, produit] of produits.entries()) {
    const defaut = i === 0 ? ', modèle par défaut' : ''
    console.log(`  ${produit} : ${modeles.includes(produit) ? `installé${defaut}, ${decrireModele(infoModele(connectIq, produit))}` : `non installé${defaut}`}`)
  }
  const autres = modeles.filter((m) => !produits.includes(m))
  if (autres.length) {
    console.log('Autres modèles installés :')
    for (const m of autres) console.log(`  ${m} : ${decrireModele(infoModele(connectIq, m))}`)
  }
  if (modeles.length === 0) manques.push('Aucun modèle de montre installé : en ajouter par le SDK Manager de Garmin (Devices).')
  else if (produits[0] && !modeles.includes(produits[0])) manques.push(`Modèle par défaut ${produits[0]} non installé : l'ajouter par le SDK Manager de Garmin (Devices).`)
  const absents = produitsNonInstalles(produits, modeles)
  if (modeles.length > 0 && absents.length) console.log(`À installer par le SDK Manager pour les construire : ${absents.join(', ')}.`)
  const cle = cheminCle()
  if (existsSync(cle)) console.log(`Clé du développeur : trouvée (${cle})`)
  else manques.push(`Clé du développeur introuvable : ${cle} (variable TRACKER_MONTRE_CLE pour un autre chemin).`)
  const java = versionJava()
  if (java) console.log(`Java : ${java.trim()}`)
  else manques.push('Java ne répond pas : installer un JDK (21 convient) et le mettre dans le PATH.')
  if (manques.length === 0) {
    console.log('Prêt à construire.')
    return 0
  }
  for (const m of manques) console.log(m)
  return 1
}

/**
 * Compile le programme. `pourSimulateur` : `{ demo, langue }`, scénario de la démonstration gardé et langue des
 * textes, par un second jungle écrit dans bin ; `release` : construction pour la montre, sans le code de mise au point
 * ni la démonstration (le second jungle n'y garde que la langue et le relevé de la mémoire).
 */
async function construire(appareil, { essais = false, pourSimulateur = null, release = false } = {}) {
  const sdk = exigerSdk()
  const installes = listerModeles(dossierConnectIq())
  const choisi = exigerAppareil(appareil, installes)
  const cle = exigerCle()
  const absents = produitsNonInstalles(produitsDuProjet(), installes)
  if (absents.length) {
    console.log(`Attention : produits du manifeste non installés (${absents.join(', ')}). Si monkeyc les réclame, les ajouter par le SDK Manager.`)
  }
  mkdirSync(BIN, { recursive: true })
  const sortie = essais ? PRG_ESSAIS : PRG
  const jungles = [JUNGLE]
  const reglages = pourSimulateur && release ? { ...pourSimulateur, demo: 'aucun', ecran: 'vitesse' } : pourSimulateur
  const second = reglages ? jungleSimulateur(reglages) : null
  if (second) {
    writeFileSync(JUNGLE_SIMULATEUR, second, 'utf8')
    jungles.push(JUNGLE_SIMULATEUR)
  }
  const demo = second ? (reglages.demo ?? 'aucun') : 'aucun'
  const precisions = [
    essais ? 'avec les essais' : null,
    demo !== 'aucun' ? `démonstration « ${demo} »` : null,
    second ? `textes ${reglages.langue ?? 'fre'}` : null,
    reglages?.memoire ? 'mémoire relevée chaque seconde' : null,
    release ? 'pour la montre, sans la démonstration' : null,
  ].filter(Boolean)
  console.log(`Construction pour ${choisi}${precisions.length ? `, ${precisions.join(', ')}` : ''}…`)
  const ligne = ligneCommande(sdk.programmes.monkeyc, argumentsMonkeyc({ appareil: choisi, jungle: jungles, sortie, cle, essais, release }))
  const r = await executer(ligne, { imprimer: true })
  if (r.code !== 0 || !existsSync(sortie)) throw new ErreurMontre(`construction ratée (code ${r.code}) : voir les messages de monkeyc ci-dessus.`)
  console.log(`Construit : ${sortie}`)
  return { sdk, appareil: choisi, prg: sortie }
}

async function simulateur() {
  const sdk = exigerSdk()
  const actif = simulateurActif()
  const ouverts = await portsOuverts()
  if (actif && ouverts.length) {
    console.log(`Le simulateur tourne déjà (port ${ouverts[0]}).`)
    return sdk
  }
  if (!actif && ouverts.length) {
    console.log(`Attention : le port ${ouverts.join(', ')} répond alors qu'aucun simulator.exe ne tourne. Un autre programme le tient, ce qui peut bloquer monkeydo : le fermer si l'application ou les essais restent bloqués.`)
  }
  if (actif) console.log('Le simulateur tourne mais ne répond pas encore : attente de son port…')
  else {
    const enfant = spawn(sdk.programmes.simulator, [], { cwd: dirname(sdk.programmes.simulator), detached: true, stdio: 'ignore', windowsHide: false })
    enfant.on('error', () => {})
    enfant.unref()
    console.log('Simulateur lancé : attente de son port…')
  }
  const libres = PORTS_SIMULATEUR.filter((p) => !ouverts.includes(p))
  const port = await attendrePort(libres, { totalMs: ATTENTE_SIMULATEUR_S * 1000 })
  if (port === null) {
    throw new ErreurMontre(`le simulateur ne répond sur aucun port de ${PORTS_SIMULATEUR[0]} à ${PORTS_SIMULATEUR.at(-1)} après ${ATTENTE_SIMULATEUR_S} s : regarder sa fenêtre (il lui faut une session Windows ouverte), puis réessayer.`)
  }
  console.log(`Simulateur prêt (port ${port}).`)
  return sdk
}

/** monkeydo, retenté tant que le simulateur refuse la connexion, sauf si `signal` est levé. */
async function jouer({ sdk, prg, appareil, essais, secondes, arreterSi = null, signal = null }) {
  const ligne = ligneCommande(sdk.programmes.monkeydo, argumentsMonkeydo({ prg, appareil, essais }))
  let r = null
  for (let essai = 1; essai <= ESSAIS_CONNEXION; essai++) {
    r = await executer(ligne, { secondes, imprimer: true, arreterSi, signal })
    if (r.coupe || signal?.aborted || !echecConnexion(r.sortie)) return r
    if (essai < ESSAIS_CONNEXION) {
      console.log(`Simulateur pas encore prêt : nouvel essai dans ${PAUSE_CONNEXION_MS / 1000} s.`)
      await pause(PAUSE_CONNEXION_MS)
    }
  }
  throw new ErreurMontre(`le simulateur ne répond pas après ${ESSAIS_CONNEXION} essais : le lancer à la main (node montre/montre.mjs simulateur) et réessayer.`)
}

async function lancer(appareil, secondes, pourSimulateur = null, release = false) {
  const { sdk, appareil: choisi, prg } = await construire(appareil, { pourSimulateur, release })
  await simulateur()
  console.log(`Application lancée dans le simulateur, coupée après ${secondes} s ; sa sortie :`)
  const r = await jouer({ sdk, prg, appareil: choisi, essais: false, secondes })
  console.log(r.coupe ? `Coupée après ${secondes} s.` : `monkeydo terminé (code ${r.code}, pour information : ce code ne fait pas foi).`)
  const echec = echecLancement(r.sortie)
  if (echec) {
    console.log(`Échec : ${echec}`)
    return 1
  }
  return 0
}

/**
 * L'écran de la montre dans l'image d'un modèle installé et le chemin de cette image, lus dans son simulator.json :
 * `{ zone, image }`, chacun null s'il manque.
 */
function ecranDuModele(modele) {
  const dossier = join(dossierConnectIq() ?? '', 'Devices', modele)
  const fichier = join(dossier, 'simulator.json')
  if (!existsSync(fichier)) return { zone: null, image: null }
  const lu = lireSimulatorJson(readFileSync(fichier, 'utf8'))
  return { zone: lu.zone, image: lu.image ? join(dossier, lu.image) : null }
}

/**
 * Joue l'application, attend `secondes` que son écran soit dessiné, capture la fenêtre du simulateur (rognée à l'écran
 * de la montre quand la zone lue dans simulator.json tient dans la fenêtre), puis coupe monkeydo.
 */
async function capture(appareil, secondes, pourSimulateur = null, release = false) {
  if (process.platform !== 'win32') throw new ErreurMontre('la capture du simulateur ne se fait que sous Windows (fonction PrintWindow).')
  const { sdk, appareil: choisi, prg } = await construire(appareil, { pourSimulateur, release })
  const chemins = cheminsCapture(choisi, CAPTURES, { ...(pourSimulateur ?? {}), release })
  for (const f of Object.values(chemins)) rmSync(f, { force: true })
  await simulateur()
  const { zone, image } = ecranDuModele(choisi)
  console.log(`Application lancée dans le simulateur, capturée après ${secondes} s ; sa sortie :`)
  const arret = new AbortController()
  const jeu = jouer({ sdk, prg, appareil: choisi, essais: false, secondes: secondes + MARGE_CAPTURE_S, signal: arret.signal })
  // Une connexion refusée jusqu'au bout lève dans jouer : l'erreur est dite par principal, après l'attente.
  // Le minuteur est désarmé dès que la course est jouée : resté armé, il retiendrait Node après un échec immédiat.
  let minuteur
  const attente = new Promise((ok) => {
    minuteur = setTimeout(() => ok(null), secondes * 1000)
  })
  const avant = await Promise.race([jeu, attente]).finally(() => clearTimeout(minuteur))
  if (avant && echecLancement(avant.sortie)) {
    console.log(`Échec : ${echecLancement(avant.sortie)}`)
    return 1
  }
  if (avant) console.log(`monkeydo s'est arrêté avant la capture (code ${avant.code}) : capture de ce que le simulateur montre encore.`)
  const lu = executerCapture({ sortie: chemins.ecran, fenetre: chemins.fenetre, zone, modele: image })
  arret.abort()
  const r = await jeu
  const echec = echecLancement(r.sortie)
  if (echec) {
    console.log(`Échec : ${echec}`)
    return 1
  }
  if (lu.statut !== 'capture') {
    console.log(phraseCapture(lu, choisi))
    return 1
  }
  if (lu.modele?.verifie === false) console.log(`Modèle montré non vérifié (${lu.modele.raison ?? 'raison inconnue'}) : regarder la capture de la fenêtre entière.`)
  if (!existsSync(chemins.ecran) || statSync(chemins.ecran).size === 0) {
    console.log(`Échec de la capture du simulateur : ${chemins.ecran} n'est pas écrit ou est vide.`)
    return 1
  }
  if (lu.modele?.verifie) console.log(`Modèle montré vérifié : le tour de l'écran reprend l'image de ${choisi} (${lu.modele.concordance} points).`)
  if (lu.rognee) console.log(`Écran de la montre (${lu.image}) : ${chemins.ecran}`)
  else console.log(`Fenêtre entière du simulateur (${lu.image}), l'écran n'a pas pu être rogné (${lu.raison ?? 'zone inconnue'}) : ${chemins.ecran}`)
  if (existsSync(chemins.fenetre)) console.log(`Fenêtre entière (${lu.fenetre}) : ${chemins.fenetre}`)
  return 0
}

async function essais(appareil) {
  const { sdk, appareil: choisi, prg } = await construire(appareil, { essais: true })
  await simulateur()
  const r = await jouer({ sdk, prg, appareil: choisi, essais: true, secondes: DUREE_ESSAIS_S, arreterSi: resumeLu })
  const { code, phrases } = verdictEssais(lireSortieEssais(r.sortie), { coupe: r.coupe })
  for (const p of phrases) console.log(p)
  return code
}

/** Explication de la copie à la main, quand l'outil n'a pas pu copier lui-même. */
function copieALaMain(prg) {
  console.log("Copier le programme à la main, dans l'Explorateur, vers GARMIN\\APPS de la montre (un appareil de « Ce PC »,")
  console.log(`sans lettre de lecteur), puis la débrancher : ${prg}`)
}

async function installer(appareil) {
  const { prg } = await construire(appareil, { release: true })
  const apps = process.platform === 'win32' ? trouverLecteurGarmin() : null
  if (apps) {
    const cible = join(apps, basename(prg))
    copyFileSync(prg, cible)
    console.log(`Copié : ${cible} (${statSync(cible).size} octets). Débrancher la montre proprement : l'application apparaît dans sa liste.`)
    return 0
  }
  if (process.platform !== 'win32') {
    console.log('Aucune montre vue comme un lecteur ; une montre en MTP ne se lit ici que sous Windows.')
    copieALaMain(prg)
    return 1
  }
  console.log('Aucune montre vue comme un lecteur : recherche en MTP…')
  const lu = executerMtp({ action: 'copier', fichier: prg })
  if (lu.statut === 'copie') {
    console.log(`Copié sur ${lu.montre} : GARMIN\\APPS\\${basename(prg)} (${lu.detail}). Débrancher la montre : l'application apparaît dans sa liste.`)
    return 0
  }
  console.log(phraseMtp(lu))
  copieALaMain(prg)
  return 1
}

/** Dit les journaux recopiés et nomme le journal de plantage s'il y est. */
function direJournaux(noms) {
  if (noms.length === 0) {
    console.log('Aucun journal dans GARMIN\\APPS\\LOGS de la montre.')
    return
  }
  console.log(`Journaux recopiés dans ${JOURNAUX} : ${noms.join(', ')}`)
  const plantage = journalDePlantage(noms)
  if (plantage) console.log(`Journal de plantage : ${join(JOURNAUX, plantage)}`)
}

function journaux() {
  rmSync(JOURNAUX, { recursive: true, force: true })
  mkdirSync(JOURNAUX, { recursive: true })
  const apps = process.platform === 'win32' ? trouverLecteurGarmin() : null
  if (apps) {
    const logs = join(apps, 'LOGS')
    if (!existsSync(logs)) {
      console.log(`${logs} n'existe pas : le créer pour que la montre y écrive ses journaux.`)
      return 1
    }
    const noms = readdirSync(logs, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
    for (const n of noms) copyFileSync(join(logs, n), join(JOURNAUX, n))
    direJournaux(noms)
    return 0
  }
  if (process.platform !== 'win32') throw new ErreurMontre('aucune montre vue comme un lecteur ; une montre en MTP ne se lit ici que sous Windows.')
  console.log('Aucune montre vue comme un lecteur : recherche en MTP…')
  const lu = executerMtp({ action: 'journaux', destination: JOURNAUX })
  if (lu.statut === 'journaux' || lu.statut === 'aucun-journal') {
    direJournaux(lu.fichiers)
    return 0
  }
  if (lu.statut === 'dossier-introuvable' && /LOGS/i.test(lu.detail)) {
    console.log(`GARMIN\\APPS\\LOGS n'existe pas${lu.montre ? ` sur ${lu.montre}` : ''} : le créer pour que la montre y écrive ses journaux.`)
    return 1
  }
  console.log(phraseMtp(lu))
  return 1
}

/** Une ligne de la liste de `sessions` : nom, taille, et ce qui en a été fait. */
function ligneActivite(a, { choisie, copiee }) {
  const etat = !choisie ? '' : copiee ? ' : recopié' : ' : déjà dans la copie'
  return `  ${a.nom} (${formatMemoire(a.octets)})${etat}`
}

/** Les fichiers déjà dans la copie locale : nom → octets. */
function copiesPresentes() {
  return new Map(readdirSync(SESSIONS, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => [e.name, statSync(join(SESSIONS, e.name)).size]))
}

/** Dit la liste triée et le résultat de la copie. */
function direSessions(montre, triees, choisies, copiees) {
  console.log(`${triees.length} fichier${triees.length > 1 ? 's' : ''} d'activité sur ${montre}, du plus récent au plus ancien :`)
  for (const a of triees) console.log(ligneActivite(a, { choisie: choisies.includes(a), copiee: copiees.includes(a.nom) }))
  console.log(`Copie dans ${SESSIONS} (données réelles, hors de git ; la montre n'a été que lue).`)
}

/**
 * `sessions` : liste les fichiers d'activité de la montre et recopie les `nombre` plus récents. Lecture seule sur la
 * montre ; une montre vue comme un lecteur est lue par Node, une montre en MTP par le script.
 */
function sessions(nombre) {
  mkdirSync(SESSIONS, { recursive: true })
  const apps = process.platform === 'win32' ? trouverLecteurGarmin() : null
  if (apps) {
    const dossierActivite = join(dirname(apps), 'Activity')
    if (!existsSync(dossierActivite)) {
      console.log(`${dossierActivite} n'existe pas : la montre n'a encore enregistré aucune activité.`)
      return 1
    }
    const activites = readdirSync(dossierActivite, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const s = statSync(join(dossierActivite, e.name))
        return { nom: e.name, octets: s.size, date: s.mtime.toISOString() }
      })
    const triees = trierActivites(activites)
    if (triees.length === 0) {
      console.log(`Aucun fichier d'activité dans ${dossierActivite}.`)
      return 0
    }
    const { choisies, aCopier } = choisirSessions(activites, nombre, copiesPresentes())
    for (const a of aCopier) copyFileSync(join(dossierActivite, a.nom), join(SESSIONS, a.nom))
    direSessions(dirname(dirname(apps)), triees, choisies, aCopier.map((a) => a.nom))
    return 0
  }
  if (process.platform !== 'win32') throw new ErreurMontre('aucune montre vue comme un lecteur ; une montre en MTP ne se lit ici que sous Windows.')
  console.log('Aucune montre vue comme un lecteur : recherche en MTP…')
  const liste = executerMtp({ action: 'activites' })
  if (liste.statut === 'aucune-activite' || (liste.statut === 'activites' && trierActivites(liste.activites).length === 0)) {
    console.log(`Aucun fichier d'activité dans GARMIN\\Activity${liste.montre ? ` sur ${liste.montre}` : ''}.`)
    return 0
  }
  if (liste.statut === 'dossier-introuvable') {
    console.log(`GARMIN\\Activity introuvable${liste.montre ? ` sur ${liste.montre}` : ''} : la montre n'a encore enregistré aucune activité.`)
    return 1
  }
  if (liste.statut !== 'activites') {
    console.log(phraseMtp(liste))
    return 1
  }
  const triees = trierActivites(liste.activites)
  const { choisies, aCopier } = choisirSessions(liste.activites, nombre, copiesPresentes())
  if (aCopier.length > 0) {
    const copie = executerMtp({ action: 'recopier', destination: SESSIONS, noms: aCopier.map((a) => a.nom) })
    if (copie.statut !== 'recopie') {
      console.log(phraseMtp(copie))
      return 1
    }
  }
  direSessions(liste.montre ?? 'la montre', triees, choisies, aCopier.map((a) => a.nom))
  return 0
}

const USAGE = [
  'Usage : node montre/montre.mjs <commande> [modèle] [--secondes N] [--demo scénario]',
  '  etat          SDK, produits du manifeste, mémoire par modèle, clé et Java',
  '  construire    compile montre/bin/tracker.prg (construction de mise au point ; --release : pour la montre)',
  '  simulateur    lance le simulateur et attend son port',
  `  lancer        joue l'application dans le simulateur (--secondes N, ${DUREE_LANCER_S} par défaut)`,
  `  capture       joue l'application et capture son écran dans montre/bin/captures/<modèle>.png (--secondes N`,
  `                avant la capture, ${DUREE_CAPTURE_S} par défaut)`,
  `  --demo        pour lancer et capture : chiffres de démonstration, scénario ${SCENARIOS_DEMO.join(', ')} ;`,
  '                la capture va dans <modèle>-<scénario>.png',
  `  --ecran       avec --demo : l'écran de données montré, ${ECRANS_DEMO.join(', ')} (vitesse par défaut) ; un autre`,
  '                ajoute -<écran> au nom de la capture, avant le scénario',
  `  --langue      pour lancer et capture : textes en ${Object.keys(LANGUES).join(', ')} (fre par défaut) ; une autre`,
  '                que le français ajoute -<langue> au nom de la capture',
  '  --release     pour construire, lancer et capture : la construction pour la montre, sans démonstration ;',
  '                la capture va dans <modèle>-release.png',
  "  --memoire     pour lancer et capture : imprime chaque seconde la mémoire employée par l'application",
  '  essais        joue les essais (:test) dans le simulateur',
  '  installer     construit pour la montre (sans la démonstration) et copie le programme sur la montre branchée',
  '  journaux      recopie les journaux de la montre dans montre/bin/journaux',
  `  sessions      liste les fichiers d'activité de la montre et recopie les plus récents dans montre/bin/sessions`,
  `                (--nombre N, ${NOMBRE_SESSIONS} par défaut) ; la montre n'est que lue`,
].join('\n')

/** Lance une commande ; rend le code de sortie. Une erreur attendue est dite en une phrase, sans trace. */
export async function principal(argv) {
  try {
    const options = analyserArguments(argv)
    const { commande, appareil, secondes, release, nombre } = options
    const pourSimulateur = verifierOptions(options)
    switch (commande) {
      case 'etat':
        return etat()
      case 'construire':
        await construire(appareil, { release })
        return 0
      case 'simulateur':
        await simulateur()
        return 0
      case 'lancer':
        return await lancer(appareil, secondes ?? DUREE_LANCER_S, pourSimulateur, release)
      case 'capture':
        return await capture(appareil, secondes ?? DUREE_CAPTURE_S, pourSimulateur, release)
      case 'essais':
        return await essais(appareil)
      case 'installer':
        return await installer(appareil)
      case 'journaux':
        return journaux()
      case 'sessions':
        return sessions(nombre ?? NOMBRE_SESSIONS)
      case null:
      case 'aide':
        console.log(USAGE)
        return 0
      default:
        console.log(`Commande inconnue : ${commande}\n${USAGE}`)
        return 1
    }
  } catch (e) {
    if (e instanceof ErreurMontre) {
      console.log(e.message.charAt(0).toUpperCase() + e.message.slice(1))
      return 1
    }
    console.log(`Erreur imprévue : ${e?.message ?? e}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await principal(process.argv.slice(2))
}
