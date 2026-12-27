// Coquille Windows de Tracker : l'application de `dist/` dans une fenêtre, servie sous `https://tracker.localhost`
// (voir `origine.ts`), avec la mémoire du navigateur intégré dans le profil de la coquille.
//
// Mode d'essai, pour le banc seulement (`TRACKER_BANC=1`) : fenêtre cachée dont la page fait 1382 × 904 (celle de
// Chrome sans fenêtre), rendu jamais ralenti, port de débogage accepté, aucun accès au réseau réel (les autres hôtes
// sont refusés et journalisés), autorisations et fermetures journalisées sur la sortie, question de fermeture
// répondue seule (`TRACKER_BANC_QUITTER=non` pour rester sur la page). Hors de ce mode, un port de débogage fait quitter.
// Le mode d'essai et toutes les variables ci-dessous ne sont lus qu'hors emballage ou dans un programme qui porte le
// marqueur `trackerEssai` de son package.json (`modeEssai.ts`, posé par `outils/bureau.mjs` pour l'essai et `--exe`) :
// l'installeur (lot 249, `--installeur`) livre un programme sans marqueur, qui les ignore toutes.
//
// Fenêtre cachée et demande de fermeture de Windows : après un rechargement de la page, Chromium ajoute au processus
// une seconde fenêtre cachée sans titre, et la demande de fermeture (`taskkill` sans `/F`) part vers elle et non vers
// celle de l'application, qui reste ouverte. Une fenêtre montrée la reçoit toujours : le banc qui essaie la fermeture
// après un rechargement montre la sienne (`TRACKER_BANC_MONTRER`), transparente pour ne rien afficher sur l'écran.
//
// Variables lues :
//   TRACKER_PROFIL         dossier du profil (mémoire, réglages de la fenêtre) au lieu de `%APPDATA%\Tracker`
//   TRACKER_DIST           dossier de l'application à servir au lieu de celui du programme
//   TRACKER_BANC           mode d'essai (« 1 »)
//   TRACKER_BANC_QUITTER   réponse du mode d'essai à la question de fermeture : « oui » (défaut) ou « non »
//   TRACKER_BANC_MONTRER   fenêtre du mode d'essai montrée sans prendre la main : « 1 », ou « transparente »
//   TRACKER_MEMOIRE, TRACKER_DOCUMENTS, TRACKER_BANC_DOSSIER : en mode d'essai seulement, voir `memoire.ts`
//   TRACKER_BANC_COPIES, TRACKER_BANC_CORBEILLE : en mode d'essai seulement, voir `copieSecurite.ts` ; le mode d'essai
//                          ne touche jamais la vraie corbeille de Windows
//   TRACKER_BANC_TELEPHONE, TRACKER_BANC_TELEPHONE_ETAT, TRACKER_BANC_TELEPHONE_COUPURE,
//   TRACKER_BANC_TELEPHONE_ENREGISTREMENT, TRACKER_BANC_TELEPHONE_LENTEUR_MS, TRACKER_BANC_RACINE_TELEPHONE :
//                          en mode d'essai seulement, voir `telephone.ts` ; sans dossier local ni racine d'essai, le
//                          mode d'essai ne lance jamais le vrai adb
//   TRACKER_BANC_SANSFIL_ACTIF, _PORT, _SONDE, _FENETRE_MS, _PROFIL, _PAREFEU, _AUTORISATION : en mode d'essai
//                          seulement, voir `sansFil.ts` ; le serveur sans fil d'essai n'écoute que sur 127.0.0.1, et
//                          son pare-feu est factice (jamais Windows PowerShell)
//   TRACKER_APK, TRACKER_BANC_APK_DESTINATION, TRACKER_BANC_APPLICATION_REFUS : en mode d'essai seulement, voir
//                          `applicationTelephone.ts` ; le mode d'essai n'ouvre jamais la fenêtre « Enregistrer sous »
//   TRACKER_BANC_MONTRE, _RYTHME_MS, _PANNE : en mode d'essai seulement, voir `montre.ts` ; sans elles, aucune montre et
//                          jamais Windows PowerShell
//
// L'application du téléphone embarquée (`resources\Tracker-<version>.apk`, posée par l'installeur) s'enregistre sur le
// disque ou s'installe par le câble par les canaux `application:*` (`applicationTelephone.ts`), l'installation passant
// dans la même file que les autres commandes au téléphone (lot 249).
//
// Plus de fenêtre blanche (lot 249) : une page tombée est rechargée, au plus trois fois en dix minutes
// (`rechargement.ts`), puis l'utilisateur choisit de relancer Tracker ou de le fermer ; F5 et Ctrl+R rechargent la page
// après avoir vidé ses écritures.
//
// Hors du mode d'essai, le pare-feu de Windows est lu et l'autorisation demandée pour l'exécutable en cours
// (`process.execPath`), par `pareFeu.ts`. Relancé élevé avec `--tracker-pare-feu=poser` (par cette autorisation) ou
// `=retirer` (par le désinstalleur, `inclusNsis` d'`outils/bureau.mjs`), le programme pose ou retire les règles de son propre chemin, puis
// quitte, avant le verrou d'instance unique et sans rien ouvrir, sur un profil jetable.
//
// Le journal daté (`journal.ts`) : `journal.txt` dans le profil, toujours écrit, mode d'essai ou non ; il reçoit tout ce
// que la coquille journalise (états lus du téléphone qui changent, refus) et les étapes que la page y note par le canal
// `coquille:noter`, jamais un nom, un chemin ni une adresse web. En mode d'essai, les lignes de la coquille vont aussi
// sur la sortie, avec leurs détails (`Journaliser`).
//
// Le dossier mémoire (un vrai dossier du disque) est lu et écrit ici, la page y passant par les canaux `memoire:*`
// du pont (`preload.ts`, `memoire.ts`) ; seule la page de la fenêtre principale y a accès (`expediteurAdmis`).
// Le dossier `Documents/Tracker` du téléphone est lu, écrit et mis de côté ici aussi (jamais effacé), par les canaux
// `telephone:*` (`telephone.ts`), servis de la même façon : par le Wi-Fi si un téléphone y est relié (`sansFil.ts`,
// réglé par les canaux `sansfil:*`), sinon par le câble (`adb.ts`, le débogage USB). Les secrets du sans-fil restent
// dans le profil (`sansfil/`), jamais dans la mémoire.

import { BrowserWindow, Menu, app, dialog, ipcMain, net, protocol, safeStorage, screen, session, shell } from 'electron'
import type { MessageBoxOptions, OpenDialogOptions, Rectangle, SaveDialogOptions, WebContents } from 'electron'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { dossierAdb, dossierAdbConseille } from './adb'
import type { EssaiApplication, OptionsApplication } from './applicationTelephone'
import { cheminApk, essaiApplicationDepuisEnvironnement, gestionnairesApplication } from './applicationTelephone'
import type { AttentePage, Depart, QuestionFermeture, RaisonFermeture } from './fermeture'
import { QUESTION_BROUILLON, attendreLaPage, questionEchange } from './fermeture'
import { creerMemoire, gestionnairesMemoire,optionsDepuisEnvironnement } from './memoire'
import { AVIS_MONTRE, DOSSIER_MONTRE, creerMontre, lanceurPowershell, montreDepuisEnvironnement, relevePnputil } from './montre'
import { ADRESSE_ACCUEIL, HOTE, estDeLApplication } from './origine'
import { brancherCanaux, echec, expediteurAdmis, reussite, uneALaFois } from './pont'
import { CSP, reponseA } from './protocole'
import { gardeRechargements } from './rechargement'
import { STATUT_REFUS, entetesSortants, estUnRefus } from './sortant'
import type { DossierDistant } from './telephone'
import type { Journal, Journaliser } from './journal'
import { creerJournal, journaliseur, lireNote, suivreEtats } from './journal'
import { DOSSIER_COPIES, DOSSIER_COPIES_SECOURS, choixCopiesDepuisEnvironnement, corbeilleDepuisEnvironnement, gardeDesRemplaces, gestionnairesCopies, reglageCopies } from './copieSecurite'
import { ErreurDisque } from './disque'
import { DOSSIER_LECTURES, dossierLocal, enSerie, gestionnairesTelephone, telephoneDepuisEnvironnement, viderLectures } from './telephone'
import type { PaquetDeLaCoquille } from './modeEssai'
import { environnementDeLaCoquille, essaiPermis } from './modeEssai'
import type { ContexteEcoute } from './pareFeu'
import { actionElevee, autoriserPareFeuWindows, executerActionElevee, lirePareFeuWindows } from './pareFeu'
import type { Chiffreur } from './sansFil'
import { AVIS_ARRIVEE, AVIS_DEPART, DOSSIER_SANS_FIL, ServeurSansFil, dossierSansFilPuisCable, essaiSansFilDepuisEnvironnement, gestionnairesSansFil, stockageDossier } from './sansFil'

/** Le package.json de la coquille, écrit par l'emballage : version affichée et marqueur du mode d'essai. */
function lirePaquet(): PaquetDeLaCoquille | null {
  try {
    return JSON.parse(readFileSync(path.join(__dirname, 'package.json'), 'utf8')) as PaquetDeLaCoquille
  } catch {
    return null
  }
}
const PAQUET = lirePaquet()

/** Variables d'environnement lues par la coquille : sans aucune `TRACKER_*` dans un programme sans marqueur (`modeEssai.ts`). */
const ENV = environnementDeLaCoquille(process.env, essaiPermis({ emballe: app.isPackaged, paquet: PAQUET }))

const BANC = ENV.TRACKER_BANC === '1'
const QUITTER_EN_ESSAI = (ENV.TRACKER_BANC_QUITTER ?? 'oui') !== 'non'
const MONTRER_EN_ESSAI = ['1', 'transparente'].includes(ENV.TRACKER_BANC_MONTRER ?? '')
const TRANSPARENTE_EN_ESSAI = ENV.TRACKER_BANC_MONTRER === 'transparente'

/** Fond de la fenêtre avant le premier dessin de la page : celui du thème clair (`--bg`), pour éviter un éclair d'une autre couleur. */
const FOND = '#eaeff3'

/** Taille de la fenêtre au premier lancement. */
const TAILLE_DEFAUT = { width: 1400, height: 1000 }

/**
 * Taille de la page, toujours, en mode d'essai : celle que voit Chrome sans fenêtre lancé avec `--window-size=1400,1000`
 * (cadre et barre d'outils retirés), pour que la mise en page des relevés du banc soit la même des deux côtés.
 */
const TAILLE_ESSAI = { width: 1382, height: 904 }

/** Autorisations accordées à la page ; toute autre demande est refusée. */
const AUTORISATIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'fileSystem', 'persistent-storage'])

/** Fichier du profil qui retient taille et position de la fenêtre. */
const FICHIER_FENETRE = 'fenetre.json'

/** Le journal daté, ouvert au premier message : le profil (`TRACKER_PROFIL`) est alors choisi. */
let journalDate: Journal | null = null

/** Le journal daté seul, sans la sortie d'essai : ce qui ne sert qu'à relire le poste après coup. */
const journalSeul: Journal = {
  noter: (message) => {
    journalDate ??= creerJournal({ dossier: app.getPath('userData'), masques: [app.getPath('home')] })
    journalDate.noter(message)
  },
}

/**
 * Journal daté (`journal.txt` du profil, toujours écrit, sans nom ni chemin : `sansDonneesPersonnelles`), et en mode
 * d'essai la sortie, que le banc relève, avec les détails que le fichier ne prend pas (`Journaliser`).
 */
const journal: Journaliser = journaliseur(journalSeul, BANC ? (ligne) => console.log(`[Tracker] ${ligne}`) : null)

// ---------- garde du port de débogage ----------
// Un port de débogage donne la main sur la page et sa mémoire : seul le mode d'essai l'accepte.
const DEBOGAGE = ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk']
const DEBOGAGE_REFUSE = !BANC && DEBOGAGE.some((s) => app.commandLine.hasSwitch(s))

// ---------- version et profil ----------
/** Version de l'application telle qu'elle s'affiche (`1.0.09`), écrite par l'emballage dans le package.json de la coquille. */
const VERSION = PAQUET?.trackerVersion ?? app.getVersion()

app.setName('Tracker')
if (ENV.TRACKER_PROFIL) app.setPath('userData', path.resolve(ENV.TRACKER_PROFIL))

/** Dossier de l'application à servir : à côté du programme une fois emballé, `dist/` du dépôt sinon. */
const DIST = path.resolve(
  ENV.TRACKER_DIST ?? (app.isPackaged ? path.join(process.resourcesPath, 'dist') : path.join(__dirname, '..', '..', 'dist')),
)

// ---------- service des fichiers ----------
async function servir(requete: Request): Promise<Response> {
  const adresse = new URL(requete.url)
  const reponse = reponseA(DIST, adresse.pathname, (chemin) => {
    try {
      return statSync(chemin).isFile()
    } catch {
      return false
    }
  })
  if (reponse.statut !== 200) return new Response(null, { status: reponse.statut })
  const entetes: Record<string, string> = { 'content-type': reponse.type, 'x-content-type-options': 'nosniff' }
  if (reponse.csp) {
    entetes['content-security-policy'] = CSP
    entetes['cache-control'] = 'no-cache'
  }
  try {
    return new Response(await readFile(reponse.fichier), { status: 200, headers: entetes })
  } catch {
    return new Response(null, { status: 404 })
  }
}

function brancherProtocole(): void {
  protocol.handle('https', (requete) => {
    if (new URL(requete.url).host === HOTE) return servir(requete)
    // Mode d'essai : aucun accès au réseau réel. Les requêtes de cette page passent ici et non par le réseau du
    // navigateur : l'interception du protocole de débogage (`Fetch`) ne les voit pas, un script du banc qui compte sur
    // de fausses réponses les verrait partir pour de bon.
    if (BANC) {
      // Le nom d'hôte ne va que sur la sortie du mode d'essai (le banc), jamais au journal : ni adresse (`journal.ts`).
      journal('réseau refusé', `réseau refusé : ${new URL(requete.url).host}`)
      return Response.error()
    }
    return relayer(requete)
  })
}

/**
 * Tout autre hôte (tuiles, recherche de lieux) repart sur le réseau, sans repasser par le gestionnaire du protocole,
 * sous le nom du programme (`sortant.ts`). Un refus servi en statut 200 (OpenStreetMap) est rendu en échec, sans image :
 * la page ne le garde pas et ne l'affiche pas comme une tuile.
 */
async function relayer(requete: Request): Promise<Response> {
  const sansCorps = requete.method === 'GET' || requete.method === 'HEAD'
  const reponse = await net.fetch(requete.url, {
    method: requete.method,
    headers: entetesSortants(requete.headers, VERSION),
    ...(sansCorps ? {} : { body: requete.body, duplex: 'half' }),
    bypassCustomProtocolHandlers: true,
  })
  if (!estUnRefus(reponse.headers)) return reponse
  journal('refus du serveur', `refus du serveur : ${new URL(requete.url).host}`)
  return new Response(null, { status: STATUT_REFUS })
}

// ---------- fenêtre retenue ----------
type Fenetre = { x?: number; y?: number; width: number; height: number; agrandie: boolean }

function cheminFenetre(): string {
  return path.join(app.getPath('userData'), FICHIER_FENETRE)
}

/** Vrai si une part utile de la fenêtre tombe sur un écran branché (un écran débranché ne doit pas la cacher). */
function visible(cadre: Rectangle): boolean {
  return screen.getAllDisplays().some(({ workArea: e }) => {
    const largeur = Math.min(cadre.x + cadre.width, e.x + e.width) - Math.max(cadre.x, e.x)
    const hauteur = Math.min(cadre.y + cadre.height, e.y + e.height) - Math.max(cadre.y, e.y)
    return largeur >= 100 && hauteur >= 50
  })
}

function lireFenetre(): Fenetre {
  const defaut: Fenetre = { ...(BANC ? TAILLE_ESSAI : TAILLE_DEFAUT), agrandie: false }
  if (BANC || !existsSync(cheminFenetre())) return defaut
  try {
    const lu = JSON.parse(readFileSync(cheminFenetre(), 'utf8')) as Partial<Fenetre>
    const { x, y, width, height } = lu
    if (![width, height].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 400)) return defaut
    const fenetre: Fenetre = { width: width as number, height: height as number, agrandie: lu.agrandie === true }
    if (typeof x === 'number' && typeof y === 'number' && visible({ x, y, width: fenetre.width, height: fenetre.height })) {
      fenetre.x = x
      fenetre.y = y
    }
    return fenetre
  } catch {
    return defaut
  }
}

function retenirFenetre(fenetre: BrowserWindow): void {
  if (BANC) return
  const cadre = fenetre.getNormalBounds()
  const retenue: Fenetre = { ...cadre, agrandie: fenetre.isMaximized() }
  try {
    writeFileSync(cheminFenetre(), JSON.stringify(retenue), 'utf8')
  } catch {
    // Profil en lecture seule : la fenêtre reprendra sa taille par défaut, rien de plus.
  }
}

// ---------- sécurité de la page ----------
function verrouiller(contenu: WebContents): void {
  // Aucune navigation hors de l'application : un lien externe part vers le navigateur de Windows.
  contenu.on('will-navigate', (evenement, adresse) => {
    if (estDeLApplication(adresse)) return
    evenement.preventDefault()
    ouvrirAuDehors(adresse)
  })
  contenu.on('will-redirect', (evenement, adresse) => {
    if (!estDeLApplication(adresse)) evenement.preventDefault()
  })
  contenu.setWindowOpenHandler(({ url }) => {
    ouvrirAuDehors(url)
    return { action: 'deny' }
  })
  contenu.on('will-attach-webview', (evenement) => evenement.preventDefault())
}

/** Seule une adresse `https:` hors de l'application est confiée au navigateur de Windows. */
function ouvrirAuDehors(adresse: string): void {
  let url: URL
  try {
    url = new URL(adresse)
  } catch {
    return
  }
  if (url.protocol !== 'https:' || estDeLApplication(adresse)) return
  journal('lien externe ouvert', `lien externe : ${url.href}`)
  if (!BANC) void shell.openExternal(url.href)
}

function gererAutorisations(): void {
  const s = session.defaultSession
  s.setPermissionRequestHandler((_contenu, autorisation, reponse, details) => {
    const accordee = AUTORISATIONS.has(autorisation) && estDeLApplication(details.requestingUrl)
    journal(`autorisation ${autorisation} : ${accordee ? 'accordée' : 'refusée'}`)
    reponse(accordee)
  })
  s.setPermissionCheckHandler((_contenu, autorisation, origine) => AUTORISATIONS.has(autorisation) && estDeLApplication(origine))
  s.setDevicePermissionHandler(() => false)
}

// ---------- raccourcis ----------
// Le menu de Windows est retiré ; on garde le plein écran (F11), le zoom et le rechargement (F5, Ctrl+R) au clavier,
// que le menu portait.
function raccourcis(fenetre: BrowserWindow): void {
  fenetre.webContents.on('before-input-event', (evenement, entree) => {
    if (entree.type !== 'keyDown') return
    const contenu = fenetre.webContents
    if (entree.key === 'F11') fenetre.setFullScreen(!fenetre.isFullScreen())
    else if (entree.key === 'F5' || (entree.control && !entree.alt && entree.key.toLowerCase() === 'r')) rechargerLaPage(fenetre)
    else if (entree.control && (entree.key === '+' || entree.key === '=')) contenu.setZoomLevel(Math.min(contenu.getZoomLevel() + 0.5, 4))
    else if (entree.control && entree.key === '-') contenu.setZoomLevel(Math.max(contenu.getZoomLevel() - 0.5, -3))
    else if (entree.control && entree.key === '0') contenu.setZoomLevel(0)
    else return
    evenement.preventDefault()
  })
}

// ---------- fermeture avec un brouillon ----------
// La page retient la fermeture (`beforeunload`) quand un brouillon n'est pas enregistré ; sans cette question,
// la croix de la fenêtre semblerait ne rien faire. Les textes sont dans `fermeture.ts`.

/** La boîte de dialogue d'une question de fermeture : « Rester » est pris par défaut et par Échap. */
function optionsDeQuestion(question: QuestionFermeture): MessageBoxOptions {
  return {
    type: 'question',
    buttons: [question.partir, question.rester],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: 'Tracker',
    message: question.message,
    detail: question.detail,
  }
}

/** Vrai quand le brouillon vient d'être dit avec l'échange en cours, et le départ accepté : il n'est pas redemandé. */
let brouillonAccepte = false

function questionDeFermeture(fenetre: BrowserWindow): void {
  fenetre.webContents.on('will-prevent-unload', (evenement) => {
    const quitter = brouillonAccepte
      || (BANC ? QUITTER_EN_ESSAI : dialog.showMessageBoxSync(fenetre, optionsDeQuestion(QUESTION_BROUILLON)) === 0)
    brouillonAccepte = false
    journal(`fermeture retenue par la page : ${quitter ? 'quitter' : 'rester'}`)
    if (quitter) evenement.preventDefault()
    // La page reste : une prochaine fermeture videra de nouveau ses écritures.
    else vidageFait = false
  })
}

// ---------- écritures vidées avant de quitter la page ----------
// La page diffère ses écritures (fiche d'une session, réglages, cache) de quelques centaines de millisecondes : avant
// de fermer la fenêtre ou de recharger la page (F5, Ctrl+R, lot 249), la coquille lui demande de les vider
// (`coquille:fermeture`) et attend sa réponse (`coquille:fermeturePrete`), jamais plus de `DELAI_VIDAGE_MS` : une page
// figée ne retient pas la fermeture (lot 232). La question du brouillon (`questionDeFermeture`) vient ensuite.
// La réponse porte aussi ce que la page a en cours, import ou synchronisation (lot 341) : la coquille demande alors
// elle-même avant de partir (`departAccepte`). Pas par `beforeunload` : Chromium ne l'écoute que si l'utilisateur a agi
// sur la page, et une montre branchée lance un échange sans aucun geste. Ni par une boîte qui bloque la coquille : la
// liaison avec le téléphone passe par elle, et l'échange se couperait pendant la question.

/** Vrai une fois les écritures vidées pour une fermeture : la demande de fermeture suivante passe. */
let vidageFait = false

/** Vrai d'une fermeture retenue jusqu'à la réponse (vidage, question) : une seconde demande pendant ce temps est sans effet. */
let fermetureDemandee = false

/** Attente de la page en cours (fermeture ou rechargement), `null` quand rien n'est demandé. */
let vidageCourant: AttentePage | null = null

/** Vrai pendant qu'une question sur l'échange en cours est posée : aucune autre demande de départ ne passe. */
let questionOuverte = false

/** Vrai quand la page peut répondre : fenêtre ouverte et processus de la page en vie. */
function pageVivante(fenetre: BrowserWindow): boolean {
  return !fenetre.isDestroyed() && !fenetre.webContents.isCrashed()
}

/**
 * Demande à la page de vider ses écritures ; rend quand elle a répondu, au plus tard après `DELAI_VIDAGE_MS`
 * (`fermeture.ts`), avec l'échange qu'elle a en cours, `null` s'il n'y en a pas.
 */
function viderLesEcritures(fenetre: BrowserWindow): Promise<RaisonFermeture | null> {
  journal('vidage des écritures demandé à la page')
  brouillonAccepte = false
  const attente = attendreLaPage(() => fenetre.webContents.send('coquille:fermeture'), journal)
  vidageCourant = attente
  // Inscrit le premier : l'attente est levée avant que la suite d'un départ ne la lise.
  void attente.reponse.then(() => {
    vidageCourant = null
  })
  return attente.reponse
}

/** Pose la question de l'échange en cours, sans bloquer la coquille ; vrai si l'utilisateur part quand même. */
async function demanderPourLEchange(fenetre: BrowserWindow, raison: RaisonFermeture, depart: Depart): Promise<boolean> {
  questionOuverte = true
  try {
    const partir = BANC
      ? QUITTER_EN_ESSAI
      : (await dialog.showMessageBox(fenetre, optionsDeQuestion(questionEchange(raison, depart)))).response === 0
    journal(`${depart} pendant un échange (${raison.enCours}${raison.brouillon ? ', brouillon' : ''}) : ${partir ? 'partir' : 'rester'}`)
    return partir
  } finally {
    questionOuverte = false
  }
}

/**
 * Vrai si l'on peut partir, la page ayant répondu `raison` : tout de suite sans échange en cours, sinon selon la réponse
 * de l'utilisateur. L'échange a continué pendant la question : ce que la page a écrit entre-temps est vidé aussi.
 */
async function departAccepte(fenetre: BrowserWindow, raison: RaisonFermeture | null, depart: Depart): Promise<boolean> {
  if (raison === null || fenetre.isDestroyed()) return true
  if (!(await demanderPourLEchange(fenetre, raison, depart))) return false
  if (pageVivante(fenetre)) await viderLesEcritures(fenetre)
  brouillonAccepte = raison.brouillon
  return true
}

/**
 * Retient la première demande de fermeture le temps de vider les écritures de la page (ou d'attendre le vidage déjà
 * demandé par un rechargement) et de poser la question d'un échange en cours, puis ferme ; la réponse n'est prise que
 * de la page de cette fenêtre (`expediteurAdmis`). Une page tombée ferme sans attendre.
 */
function viderAvantFermeture(fenetre: BrowserWindow): void {
  fenetre.webContents.ipc.on('coquille:fermeturePrete', (evenement, raison: unknown) => {
    if (expediteurAdmis(evenement, fenetre.webContents)) vidageCourant?.repondre(raison)
  })
  fenetre.on('close', (evenement) => {
    if (vidageFait) return
    if (fermetureDemandee || questionOuverte) {
      evenement.preventDefault()
      return
    }
    if (!vidageCourant && !pageVivante(fenetre)) return
    evenement.preventDefault()
    fermetureDemandee = true
    void (vidageCourant?.reponse ?? viderLesEcritures(fenetre))
      .then((raison) => departAccepte(fenetre, raison, 'fermeture'))
      .then((partir) => {
        fermetureDemandee = false
        if (fenetre.isDestroyed()) return
        if (partir) {
          vidageFait = true
          fenetre.close()
        } else if (!pageVivante(fenetre)) {
          // Tombée pendant la question : `relancerApresChute` ne recharge rien pendant une fermeture.
          fenetre.webContents.reload()
        }
      })
  })
}

/**
 * Rechargement demandé au clavier (F5, Ctrl+R) : les écritures sont vidées d'abord, la question d'un échange en cours
 * (`departAccepte`) puis celle du brouillon (`will-prevent-unload`) jouent ensuite ; une fermeture demandée pendant le
 * vidage l'emporte, et rien n'est rechargé pendant une fermeture, un vidage déjà en cours ou une question posée. Une page
 * tombée est rechargée sans attendre.
 */
function rechargerLaPage(fenetre: BrowserWindow): void {
  if (vidageCourant || fermetureDemandee || vidageFait || questionOuverte) return
  journal('rechargement demandé au clavier')
  if (!pageVivante(fenetre)) {
    fenetre.webContents.reload()
    return
  }
  void viderLesEcritures(fenetre)
    .then((raison) => (fermetureDemandee ? false : departAccepte(fenetre, raison, 'rechargement')))
    .then((partir) => {
      if (partir && !fermetureDemandee && !fenetre.isDestroyed()) fenetre.webContents.reload()
    })
}

// ---------- chute de la page ----------
// Si le processus de la page tombe (mémoire épuisée, pilote graphique, plantage de Chromium), la fenêtre resterait
// blanche : la page est rechargée sur l'accueil, au plus `RECHARGES_MAX` fois sur `FENETRE_RECHARGES_MS`
// (`rechargement.ts`) ; au-delà, l'utilisateur choisit de relancer le programme ou de le fermer (en mode d'essai, rien
// n'est demandé : la fenêtre reste telle quelle, le journal le dit). Rien n'est rechargé pendant une fermeture, ni
// pendant un vidage (un rechargement au clavier suit déjà). Lot 249, repris de Gtracker.
const TEXTES_CHUTE = {
  question: "Tracker s'est arrêté plusieurs fois",
  detail: 'La page a dû être rechargée trois fois en peu de temps. Relancer Tracker ? Les sessions enregistrées sont gardées.',
  relancer: 'Relancer',
  fermer: 'Fermer',
}

const rechargements = gardeRechargements()

function relancerApresChute(fenetre: BrowserWindow): void {
  fenetre.webContents.on('render-process-gone', (_e, details) => {
    journal(`page arrêtée : ${details.reason}`)
    if (details.reason === 'clean-exit' || vidageCourant || fermetureDemandee || vidageFait || fenetre.isDestroyed()) return
    if (rechargements.autoriser(performance.now())) {
      journal('page rechargée après sa chute')
      fenetre.loadURL(ADRESSE_ACCUEIL).catch(() => journal('rechargement de la page impossible'))
      return
    }
    journal('chutes trop rapprochées : relance proposée')
    if (BANC) return
    void dialog
      .showMessageBox(fenetre, {
        type: 'error',
        buttons: [TEXTES_CHUTE.relancer, TEXTES_CHUTE.fermer],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
        title: 'Tracker',
        message: TEXTES_CHUTE.question,
        detail: TEXTES_CHUTE.detail,
      })
      .then(({ response }) => {
        journal(`relance après les chutes : ${response === 0 ? 'relancer' : 'fermer'}`)
        if (fenetre.isDestroyed()) return
        if (response !== 0) {
          fenetre.close()
          return
        }
        retenirFenetre(fenetre)
        app.relaunch()
        app.exit(0)
      })
  })
}

// ---------- le pont : dossier mémoire ----------
/** Dossier de Windows, ou son repli sous le dossier de l'utilisateur s'il n'est pas défini. */
function dossierWindows(nom: 'documents' | 'home'): string {
  try {
    return app.getPath(nom)
  } catch {
    return nom === 'documents' ? path.join(app.getPath('home'), 'Documents') : app.getPath('home')
  }
}

/**
 * Fenêtre de choix d'un dossier de Windows, ouverte par le processus principal : la page ne voit jamais que la
 * réponse. Une seule à la fois : un appel pendant qu'elle est ouverte reçoit la même réponse.
 */
const choisirParFenetre = uneALaFois(async ({ titre, depart }: { titre: string; depart: string }): Promise<string | null> => {
  const options: OpenDialogOptions = {
    title: titre,
    defaultPath: depart,
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
  }
  const fenetre = fenetrePrincipale
  const { canceled, filePaths } = fenetre ? await dialog.showOpenDialog(fenetre, options) : await dialog.showOpenDialog(options)
  return canceled || filePaths.length === 0 ? null : filePaths[0]
})

/**
 * Ouvre un dossier des copies de sécurité dans l'explorateur de Windows ; en mode d'essai, le journalise seulement.
 * Le chemin a été vérifié par `gestionnairesCopies`.
 */
async function ouvrirDossier(chemin: string): Promise<void> {
  // Sans le chemin : le journal ne garde rien de personnel.
  journal("ouverture d'un dossier des copies de sécurité")
  if (BANC) return
  const erreur = await shell.openPath(chemin)
  if (erreur) throw new ErreurDisque('UNKNOWN', erreur)
}

/** Chiffrement du système (DPAPI sous Windows) pour la clé du certificat du sans-fil. */
const chiffreurSysteme: Chiffreur = {
  disponible: () => safeStorage.isAsyncEncryptionAvailable(),
  chiffrer: (texte) => safeStorage.encryptStringAsync(texte),
  dechiffrer: async (octets) => (await safeStorage.decryptStringAsync(Buffer.from(octets))).result,
}

/** Envoie un avis à la page de la fenêtre principale, si elle est ouverte. */
function avertirPage(canal: string, avis: unknown): void {
  const fenetre = fenetrePrincipale
  if (fenetre && !fenetre.isDestroyed()) fenetre.webContents.send(canal, avis)
}

/**
 * Le serveur sans fil, secrets dans le profil (ou le dossier d'essai), jamais dans la mémoire. Il ne se met à l'écoute
 * que si l'utilisateur l'a activé ; l'arrivée et le départ d'un téléphone sont annoncés à la page (`AVIS_ARRIVEE`,
 * `AVIS_DEPART`). Le pare-feu de Windows est lu et réglé par `pareFeu.ts` hors du mode d'essai seulement.
 */
function creerSansFil(profil: string): ServeurSansFil {
  const essai = essaiSansFilDepuisEnvironnement(ENV, journal)
  const { dossier, actif, ...reglagesEssai } = essai ?? { dossier: null, actif: false }
  // Le vrai pare-feu hors du mode d'essai seulement ; en essai, celui de `reglagesEssai` (factice).
  const pareFeuWindows = essai
    ? {}
    : {
        lirePareFeu: (ecoute: ContexteEcoute) => lirePareFeuWindows({ ...ecoute, exe: process.execPath }),
        autoriserPareFeu: () => autoriserPareFeuWindows(process.execPath),
      }
  const serveur = new ServeurSansFil({
    stockage: stockageDossier(dossier ?? path.join(profil, DOSSIER_SANS_FIL)),
    chiffreur: chiffreurSysteme,
    journal,
    ...pareFeuWindows,
    surArrivee: (avis) => avertirPage(AVIS_ARRIVEE, avis),
    surDepart: (avis) => avertirPage(AVIS_DEPART, avis),
    ...reglagesEssai,
  })
  // Activé dès le lancement (mode d'essai) : comme un sans-fil déjà allumé, sans demande d'autorisation.
  void (actif ? serveur.activer(true, false) : serveur.demarrer()).catch((e: unknown) => journal(`sans-fil : ${e instanceof Error ? e.message : String(e)}`))
  app.on('will-quit', () => void serveur.arreter())
  return serveur
}

/**
 * Le téléphone : par le Wi-Fi s'il y est relié (`dossierSansFilPuisCable`), sinon par le câble. Le câble, en mode
 * d'essai : le dossier local des variables d'essai, ou le vrai téléphone sur une racine d'essai seulement
 * (`telephoneDepuisEnvironnement`) ; sinon le débogage USB, par l'adb trouvé sur le poste, sur `Documents/Tracker`.
 * L'installation de l'application passe par le câble seul (lot 249) : le dossier local d'essai la copie, le débogage
 * USB l'installe hors du mode d'essai ; le mode d'essai n'installe jamais sur le vrai téléphone (`null`).
 */
function creerTelephone(
  profil: string,
  sansFil: ServeurSansFil,
  essaiApplication: EssaiApplication | null,
): { telephone: DossierDistant; installer: OptionsApplication['installer'] } {
  const choix = telephoneDepuisEnvironnement(ENV, dossierAdbConseille(profil), journal)
  const cable = choix.canal === 'local'
    ? dossierLocal(choix.stockage, { ...choix, refusInstallation: essaiApplication?.refus ?? null })
    : dossierAdb({ env: ENV, profil, programme: path.dirname(process.execPath), nomRacine: choix.nomRacine, journal })
  const installe = cable.installer
  const installer = installe && (choix.canal === 'local' || !BANC) ? (apk: string) => installe(apk) : null
  // Chaque changement de l'état lu par la page va au journal daté (pas à la sortie d'essai, que le banc relève).
  return { telephone: suivreEtats(dossierSansFilPuisCable(sansFil.dossierSansFil(), cable), journalSeul.noter), installer }
}

/**
 * La montre Garmin branchée au PC (lot 295) : guettée tant que le programme est ouvert, lue seulement (jamais rien
 * d'écrit sur elle), ses fichiers jamais vus recopiés dans le profil et annoncés à la page (`AVIS_MONTRE`). En mode
 * d'essai, la fausse montre d'un dossier, ou la vraie en lecture seule (`TRACKER_BANC_MONTRE`), sinon aucune : Windows
 * PowerShell n'y est jamais lancé sans elle. Le guet est prévenu de chaque arrivée ou départ d'appareil par la fenêtre
 * principale (`WM_DEVICECHANGE`, `ouvrirFenetre`), avec un relevé de sûreté lent (`RYTHME_MONTRE_MS`).
 */
function creerLaMontre(profil: string): ReturnType<typeof creerMontre> {
  const arret = new AbortController()
  const { source, rythmeMs } = montreDepuisEnvironnement(
    ENV,
    () => ({ lancer: lanceurPowershell(arret.signal), releve: relevePnputil(arret.signal) }),
    journal,
  )
  const montre = creerMontre({
    dossier: path.join(profil, DOSSIER_MONTRE),
    source,
    rythmeMs,
    avertir: (annonce) => avertirPage(AVIS_MONTRE, annonce),
    journal,
  })
  montre.demarrer()
  app.on('will-quit', () => {
    montre.arreter()
    arret.abort()
  })
  return montre
}

/** Dossier proposé par la fenêtre « Enregistrer sous » : Téléchargements, sinon Documents. */
function dossierTelechargements(): string {
  try {
    return app.getPath('downloads')
  } catch {
    return dossierWindows('documents')
  }
}

/** Fenêtre « Enregistrer sous » de Windows pour l'APK, ouverte par le processus principal : la page ne voit que la réponse. */
async function choisirDestinationApk({ titre, nom }: { titre: string; nom: string }): Promise<string | null> {
  const options: SaveDialogOptions = {
    title: titre,
    defaultPath: path.join(dossierTelechargements(), nom),
    filters: [{ name: 'APK', extensions: ['apk'] }],
    properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
  }
  const fenetre = fenetrePrincipale
  const { canceled, filePath } = fenetre ? await dialog.showSaveDialog(fenetre, options) : await dialog.showSaveDialog(options)
  return canceled || !filePath ? null : filePath
}

function brancherPont(): void {
  const profil = app.getPath('userData')
  const optionsMemoire = optionsDepuisEnvironnement(ENV, { profil, documents: dossierWindows('documents'), maison: dossierWindows('home') }, choisirParFenetre, journal)
  // Dossier du programme : une mise à jour le remplace, ni la mémoire ni les copies n'y vont (lot 366).
  const programme = path.dirname(process.execPath)
  const memoire = creerMemoire({ ...optionsMemoire, programme, copies: () => copies.dossier() })
  // Les lectures et les écritures du téléphone passent par un dossier du profil, vidé au démarrage de ce qu'une coupure
  // y aurait laissé.
  const lectures = path.join(profil, DOSSIER_LECTURES)
  void viderLectures(lectures)
  const memoireRetenue = async (): Promise<string | null> => {
    const ouverture = await memoire.ouvrir()
    return ouverture.ok && ouverture.valeur.etat !== 'aucun' ? ouverture.valeur.chemin : null
  }
  // Copies de sécurité de la première synchronisation d'un téléphone : le dossier choisi par l'utilisateur, retenu dans
  // le profil, sinon sous Documents (celui d'essai en mode d'essai).
  const copies = reglageCopies({
    profil,
    defaut: path.join(optionsMemoire.documents, DOSSIER_COPIES),
    memoire: memoireRetenue,
    maison: optionsMemoire.maison,
    env: ENV,
    programme,
  })
  const sansFil = creerSansFil(profil)
  leSansFil = sansFil
  const essaiApplication = essaiApplicationDepuisEnvironnement(ENV, journal)
  const { telephone, installer } = creerTelephone(profil, sansFil, essaiApplication)
  const montre = creerLaMontre(profil)
  laMontre = montre
  // Une seule file pour tout ce qui parle au téléphone : listages, lectures, écritures et installation de l'application.
  const serie = enSerie()
  const apk = cheminApk({
    version: VERSION,
    emballe: app.isPackaged,
    ressources: process.resourcesPath,
    depot: path.join(__dirname, '..', '..'),
    essai: essaiApplication?.apk ?? null,
  })
  brancherCanaux(
    ipcMain,
    (evenement) => expediteurAdmis(evenement, fenetrePrincipale?.webContents ?? null),
    {
      ...gestionnairesMemoire(memoire),
      ...gestionnairesTelephone(telephone, lectures, { memoire: memoireRetenue, serie }),
      ...gestionnairesCopies({
        reglage: copies,
        choisirDossier: choixCopiesDepuisEnvironnement(ENV, choisirParFenetre, journal),
        ouvrirDossier,
        garder: gardeDesRemplaces({ memoire: memoireRetenue, copies: copies.dossier, secours: path.join(profil, DOSSIER_COPIES_SECOURS) }),
        memoire: memoireRetenue,
        jeter: corbeilleDepuisEnvironnement(ENV, (chemin) => shell.trashItem(chemin)),
      }),
      ...gestionnairesApplication({
        version: VERSION,
        apk,
        choisirDestination: essaiApplication?.choisirDestination ?? choisirDestinationApk,
        installer,
        serie,
        journal,
      }),
      ...gestionnairesSansFil(sansFil),
      ...montre.gestionnaires,
      // Une étape de la page (attente, départ, issue d'une synchronisation), au journal daté seulement.
      'coquille:noter': async (argument) => {
        const note = lireNote(argument)
        if (note === null) return echec('UNKNOWN', 'Message mal formé : « texte » doit être un texte non vide.')
        journalSeul.noter(`page : ${note}`)
        return reussite(null)
      },
    },
    journal,
  )
}

// ---------- fenêtre ----------
let fenetrePrincipale: BrowserWindow | null = null
/** La montre de la coquille, posée par `brancherPont` avant l'ouverture de la fenêtre, qui la prévient des branchements. */
let laMontre: ReturnType<typeof creerMontre> | null = null
/** Le serveur sans fil, posé de même : la fin de la page y met fin à l'annonce d'une synchronisation. */
let leSansFil: ServeurSansFil | null = null
/** Message que Windows envoie à toutes les fenêtres de premier niveau à chaque arrivée ou départ d'appareil. */
const WM_DEVICECHANGE = 0x0219

/**
 * Une page rechargée ou tombée emporte sa synchronisation sans pouvoir le dire : le téléphone cesse aussitôt de garder
 * son écran allumé pour elle (lot 369). La page neuve l'annonce de nouveau si elle reprend.
 */
function finirAnnonceAvecLaPage(fenetre: BrowserWindow): void {
  const finir = () => leSansFil?.annoncerSynchro(false)
  fenetre.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) finir()
  })
  fenetre.webContents.on('render-process-gone', finir)
  fenetre.on('closed', finir)
}

function ouvrirFenetre(): void {
  const retenue = lireFenetre()
  const fenetre = new BrowserWindow({
    ...(retenue.x !== undefined ? { x: retenue.x, y: retenue.y } : {}),
    width: retenue.width,
    height: retenue.height,
    useContentSize: BANC,
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: 'Tracker',
    backgroundColor: FOND,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: !BANC,
      additionalArguments: [`--tracker-version=${VERSION}`],
    },
  })
  fenetrePrincipale = fenetre
  // Un appareil branché ou débranché : la montre est regardée aussitôt (signaux regroupés par la montre), sans
  // filtrer le type de l'avis ; le relevé de sûreté rattrape un avis manqué.
  if (process.platform === 'win32') fenetre.hookWindowMessage(WM_DEVICECHANGE, () => laMontre?.signaler())
  raccourcis(fenetre)
  questionDeFermeture(fenetre)
  viderAvantFermeture(fenetre)
  if (!BANC) {
    fenetre.once('ready-to-show', () => {
      if (retenue.agrandie) fenetre.maximize()
      fenetre.show()
    })
    fenetre.on('close', () => retenirFenetre(fenetre))
  }
  if (BANC && MONTRER_EN_ESSAI) {
    fenetre.once('ready-to-show', () => {
      if (TRANSPARENTE_EN_ESSAI) fenetre.setOpacity(0)
      fenetre.showInactive()
    })
  }
  finirAnnonceAvecLaPage(fenetre)
  relancerApresChute(fenetre)
  fenetre.on('close', () => journal('fermeture demandée'))
  fenetre.on('closed', () => {
    journal('fenêtre fermée')
    fenetrePrincipale = null
  })
  void fenetre.loadURL(ADRESSE_ACCUEIL)
}

function demarrer(): void {
  app.on('second-instance', () => {
    const fenetre = fenetrePrincipale
    if (!fenetre) return
    if (fenetre.isMinimized()) fenetre.restore()
    fenetre.focus()
  })

  // Chaque contenu est verrouillé dès sa création, la fenêtre principale comme tout autre ouvert par une voie imprévue.
  app.on('web-contents-created', (_e, contenu) => verrouiller(contenu))

  app.on('window-all-closed', () => app.quit())

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    gererAutorisations()
    brancherProtocole()
    brancherPont()
    // Au journal daté seulement : la version, qui change à chaque livraison, n'entre pas dans les relevés du banc.
    journalSeul.noter(`lancement de Tracker ${VERSION}`)
    journal('prêt', `prêt : ${ADRESSE_ACCUEIL}, application ${DIST}, profil ${app.getPath('userData')}`)
    ouvrirFenetre()
  })
}

const ACTION_ELEVEE = actionElevee(process.argv)

if (DEBOGAGE_REFUSE) {
  // Port de débogage sans le mode d'essai : on quitte avant d'ouvrir quoi que ce soit.
  app.exit(1)
} else if (ACTION_ELEVEE !== null) {
  // Relancé élevé pour le pare-feu : les règles de cet exécutable seulement, puis on quitte avec le code du script.
  // Profil jetable : un programme élevé n'écrit rien dans celui de l'utilisateur.
  app.setPath('userData', path.join(app.getPath('temp'), 'Tracker-pare-feu'))
  void executerActionElevee(ACTION_ELEVEE, process.execPath).then((code) => app.exit(code))
} else if (!app.requestSingleInstanceLock()) {
  // Le verrou est pris dans le dossier du profil : deux profils d'essai peuvent tourner ensemble. Un second
  // lancement sur le même profil réveille la première fenêtre (`second-instance`) et s'arrête.
  app.quit()
} else {
  demarrer()
}
