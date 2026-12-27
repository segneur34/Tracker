// Copie de sécurité faite avant la première synchronisation d'un téléphone : le dossier mémoire de l'ordinateur et
// le dossier `Documents/Tracker` du téléphone, ENTIERS (toute profondeur, provisoires compris), copiés côte à côte sous
// `<dossier des copies>\<AAAA-MM-JJ HH-MM-SS>\` (`ordinateur\` et `telephone\`). Rien n'est effacé ni écrasé :
// un dossier du même nom (deux copies dans la même seconde) en fait un autre, suivi de « (2) ». Une copie qui échoue
// en route garde ce qu'elle a déjà copié, sous un nom qui le dit (« incomplète »), et l'erreur remonte : la
// synchronisation n'a alors pas lieu. Le dossier des copies n'est jamais dans la mémoire, ni ne la contient. Sans
// Electron.
//
// Le dossier des copies est `<Documents>\Tracker-copies` tant que l'utilisateur n'en a pas choisi un autre (lot 242-3,
// d'après Gtracker) ; son choix est retenu dans le profil du programme (`copies.json`), jamais dans la mémoire, et il
// ne vient que de la fenêtre de choix d'un dossier de Windows, ouverte par le processus principal : la page ne donne
// jamais de chemin à retenir. Un dossier dans la mémoire, ou qui la contient, est refusé au choix comme à la copie. Un
// dossier où l'écriture échoue, essayée au choix sans rien y laisser (`essaiEcriture.ts`, lot 366), est refusé de même,
// avec un dossier conseillé que la page peut faire retenir sans en donner le chemin.

import { cp, lstat, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ErreurDisque, codeDe, estSous, segmentCopiable } from './disque'
import type { Essayer, RaisonRefus } from './essaiEcriture'
import { essayerEcriture, premierInscriptible, raisonDuChemin } from './essaiEcriture'
import type { Gestionnaire } from './pont'
import { enReponse } from './pont'
import type { DossierDistant } from './telephone'

/** Dossier des copies par défaut, sous Documents. */
export const DOSSIER_COPIES = 'Tracker-copies'

/** Fichier du profil qui retient le dossier des copies choisi. */
export const FICHIER_COPIES = 'copies.json'

/** Longueur maximale d'un chemin retenu ou reçu de la page, en caractères. */
const CHEMIN_MAX = 1000

/** Sous-dossier de la copie du dossier mémoire de l'ordinateur. */
export const COPIE_ORDINATEUR = 'ordinateur'

/** Sous-dossier de la copie du dossier du téléphone. */
export const COPIE_TELEPHONE = 'telephone'

const deux = (n: number): string => String(n).padStart(2, '0')

/** Nom du dossier d'une copie : date et heure locales, « 2026-11-21 14-03-12 ». */
export function nomCopie(date: Date): string {
  return `${date.getFullYear()}-${deux(date.getMonth() + 1)}-${deux(date.getDate())} ${deux(date.getHours())}-${deux(date.getMinutes())}-${deux(date.getSeconds())}`
}

/** Vrai si l'un des deux dossiers est dans l'autre (ou si c'est le même). */
export function seRecouvrent(a: string, b: string): boolean {
  return estSous(a, b) || estSous(b, a)
}

/** Crée un dossier neuf de ce nom, ou suivi de « (2) », « (3) »… s'il existe déjà ; rend son chemin. */
async function dossierNeuf(parent: string, nom: string): Promise<string> {
  await mkdir(parent, { recursive: true })
  for (let rang = 1; rang < 100; rang++) {
    const chemin = path.join(parent, rang === 1 ? nom : `${nom} (${rang})`)
    try {
      await mkdir(chemin)
      return chemin
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e
    }
  }
  throw new ErreurDisque('UNKNOWN', `Trop de copies de sécurité du même nom dans « ${parent} ».`)
}

export type OptionsCopie = {
  /** Dossier mémoire de l'ordinateur, chemin absolu. */
  memoire: string
  /** Le téléphone, lu par son canal (son listage, puis chaque fichier). */
  telephone: DossierDistant
  /** Dossier qui reçoit les copies. */
  copies: string
  maintenant?: Date
}

/** Un fichier d'un dossier, par chemin relatif séparé par `/`, et ce qui n'est ni fichier ni dossier (lien…). */
type Inventaire = { fichiers: Map<string, number>; autres: string[] }

/** Tout ce que porte un dossier du disque, à toute profondeur, sans suivre un lien. */
async function inventaire(dossier: string, prefixe = '', vu: Inventaire = { fichiers: new Map(), autres: [] }): Promise<Inventaire> {
  for (const entree of await readdir(dossier, { withFileTypes: true })) {
    const chemin = prefixe + entree.name
    const s = await lstat(path.join(dossier, entree.name))
    if (s.isDirectory()) await inventaire(path.join(dossier, entree.name), `${chemin}/`, vu)
    else if (s.isFile()) vu.fichiers.set(chemin, s.size)
    else vu.autres.push(chemin)
  }
  return vu
}

/** « a, b, c et 4 autres » : de quoi nommer les fichiers en cause sans noyer le message. */
function nommer(chemins: readonly string[]): string {
  const montres = chemins.slice(0, 5).map((c) => `« ${c.slice(0, 120)} »`).join(', ')
  return chemins.length > 5 ? `${montres} et ${chemins.length - 5} autre${chemins.length - 5 > 1 ? 's' : ''}` : montres
}

/** Ce que la copie `copie` ne tient pas à la même taille que `attendu` (manquant, autre taille), et ce qu'elle a de trop. */
function ecarts(attendu: ReadonlyMap<string, number>, copie: ReadonlyMap<string, number>): string[] {
  const manquants = [...attendu].filter(([chemin, taille]) => copie.get(chemin) !== taille).map(([chemin]) => chemin)
  const deTrop = [...copie.keys()].filter((chemin) => !attendu.has(chemin))
  return [...manquants, ...deTrop]
}

/**
 * Fait la copie de sécurité des deux dossiers ENTIERS, à toute profondeur, provisoires compris, et rend le chemin de
 * son dossier. Elle ne se dit faite que si chaque fichier est copié : un fichier qui ne peut pas l'être (nom que Windows
 * refuse, lien, lecture ratée, taille différente) la fait échouer en le nommant, et la synchronisation n'a pas lieu. À
 * la fin, les deux copies sont relues, compte et tailles, contre les listages.
 */
export async function copieSecurite({ memoire, telephone, copies, maintenant = new Date() }: OptionsCopie): Promise<string> {
  if (seRecouvrent(copies, memoire)) {
    throw new ErreurDisque('UNKNOWN', 'Les copies de sécurité seraient rangées dans la mémoire : refusé.')
  }
  // Avant de créer quoi que ce soit : tout ce qui est à copier, de chaque côté, et ce qui ne se copierait pas.
  const ordinateur = await inventaire(memoire)
  if (ordinateur.autres.length > 0) {
    throw new ErreurDisque('UNKNOWN', `Copie de sécurité impossible : ${nommer(ordinateur.autres)} dans la mémoire de l'ordinateur ne ${ordinateur.autres.length > 1 ? 'sont' : 'est'} pas un fichier ordinaire.`)
  }
  const duTelephone = await telephone.listerTout()
  const refuses = duTelephone.filter((f) => !f.ordinaire || !f.chemin.split('/').every(segmentCopiable)).map((f) => f.chemin)
  if (refuses.length > 0) {
    throw new ErreurDisque('UNKNOWN', `Copie de sécurité impossible : ${nommer(refuses)} du téléphone ne ${refuses.length > 1 ? 'peuvent' : 'peut'} pas être copié${refuses.length > 1 ? 's' : ''} sur cet ordinateur.`)
  }
  const dossier = await dossierNeuf(copies, nomCopie(maintenant))
  try {
    const versOrdinateur = path.join(dossier, COPIE_ORDINATEUR)
    await cp(memoire, versOrdinateur, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false })
    const versTelephone = path.join(dossier, COPIE_TELEPHONE)
    await mkdir(versTelephone, { recursive: true })
    for (const fichier of duTelephone) {
      const local = path.join(versTelephone, ...fichier.chemin.split('/'))
      await mkdir(path.dirname(local), { recursive: true })
      try {
        await telephone.lireBrut(fichier, local)
      } catch (e) {
        throw new ErreurDisque('UNKNOWN', `Copie de sécurité impossible : « ${fichier.chemin} » du téléphone ne se lit pas (${e instanceof Error ? e.message : String(e)}).`)
      }
    }
    // Relue à la fin : chaque fichier listé est là, à la même taille, et rien d'autre.
    const manque = [
      ...ecarts(ordinateur.fichiers, (await inventaire(versOrdinateur)).fichiers).map((c) => `ordinateur/${c}`),
      ...ecarts(new Map(duTelephone.map((f) => [f.chemin, f.taille])), (await inventaire(versTelephone)).fichiers).map((c) => `téléphone/${c}`),
    ]
    if (manque.length > 0) throw new ErreurDisque('UNKNOWN', `Copie de sécurité incomplète : ${nommer(manque)}.`)
    return dossier
  } catch (e) {
    await rename(dossier, `${dossier} incomplète`).catch(() => undefined)
    if (e instanceof ErreurDisque) throw e
    throw new ErreurDisque(codeDe(e), `Copie de sécurité impossible : ${e instanceof Error ? e.message : String(e)}`)
  }
}

/**
 * Vrai si `chemin` est une copie de sécurité encore là : un dossier sous `copies` (jamais ailleurs), qui porte ses deux
 * sous-dossiers `ordinateur` et `telephone` et n'est pas vide. Une copie dite « incomplète » n'en est pas une.
 */
export async function copieValable(chemin: string, copies: string): Promise<boolean> {
  if (chemin.length > 1000 || !path.isAbsolute(chemin) || /incomplète$/.test(chemin)) return false
  const relatif = path.relative(path.resolve(copies), path.resolve(chemin))
  if (relatif === '' || relatif.startsWith('..') || path.isAbsolute(relatif)) return false
  try {
    const noms = await readdir(chemin)
    return noms.includes(COPIE_ORDINATEUR) && noms.includes(COPIE_TELEPHONE) && (await fichiersDeCopie(chemin)) > 0
  } catch {
    return false
  }
}

/** Nombre de fichiers d'une copie (ses deux sous-dossiers), pour les tests et le compte rendu. */
export async function fichiersDeCopie(dossier: string): Promise<number> {
  let nombre = 0
  for (const entree of await readdir(dossier, { withFileTypes: true })) {
    nombre += entree.isDirectory() ? await fichiersDeCopie(path.join(dossier, entree.name)) : 1
  }
  return nombre
}

// ---------- le dossier des copies, choisi par l'utilisateur ----------

/**
 * Issue d'un choix du dossier des copies : retenu (`choisi`), fenêtre fermée sans choix (`annule`), refusé parce
 * qu'il est dans la mémoire ou la contient (`memoire`), ou parce que rien ne s'y écrit (`refuse`) ; `dossier` est le
 * dossier des copies après le choix. `refuse` dit le chemin refusé, sa raison, un dossier conseillé (`conseil`) quand
 * le dossier actuel ne convient pas non plus, et sinon ce dossier actuel (`garde`).
 */
export type ChoixCopies =
  | { issue: 'choisi' | 'annule' | 'memoire'; dossier: string }
  | { issue: 'refuse'; dossier: string; chemin: string; raison: RaisonRefus; conseil: string | null; garde: string | null }

export type ReglageCopies = {
  /** Le dossier des copies : celui retenu, sinon celui par défaut. */
  dossier(): Promise<string>
  /** Retient `chemin` (absolu) s'il n'est ni dans la mémoire retenue ni ne la contient, et si l'écriture y marche. */
  retenir(chemin: string): Promise<ChoixCopies>
  /** Retient le dossier conseillé par le dernier refus ; lève s'il n'y en a pas. */
  retenirConseil(): Promise<ChoixCopies>
  /**
   * Vrai si `chemin` est un dossier existant sous l'un des dossiers des copies de ce lancement (celui par défaut,
   * ceux lus ou retenus depuis), ou l'un d'eux.
   */
  ouvrable(chemin: unknown): Promise<boolean>
}

/** Chemin lu dans `copies.json`, `null` s'il manque ou ne convient pas. */
function cheminRetenu(texte: string): string | null {
  try {
    const lu = (JSON.parse(texte) as { dossier?: unknown }).dossier
    return typeof lu === 'string' && lu.length <= CHEMIN_MAX && path.isAbsolute(lu) ? path.resolve(lu) : null
  } catch {
    return null
  }
}

export type OptionsReglageCopies = {
  profil: string
  defaut: string
  /** Le dossier mémoire retenu (`null` s'il n'y en a pas), qu'un dossier choisi ne doit pas recouvrir. */
  memoire?: () => Promise<string | null>
  /** Dossier de l'utilisateur : `<maison>\Tracker-copies` y est conseillé en dernier recours. */
  maison?: string
  /** Variables d'environnement, pour reconnaître Program Files et Windows. */
  env?: Record<string, string | undefined>
  /** Dossier du programme installé, remplacé à chaque mise à jour. */
  programme?: string
  /** Essai d'écriture d'un dossier ; `essayerEcriture` par défaut, remplacé par les tests. */
  essayer?: Essayer
}

/** Le dossier des copies de ce programme : `copies.json` du profil, sinon `defaut`. */
export function reglageCopies({
  profil, defaut, memoire, maison, env = {}, programme, essayer = essayerEcriture,
}: OptionsReglageCopies): ReglageCopies {
  const fichier = path.join(profil, FICHIER_COPIES)
  const connus = new Set<string>([path.resolve(defaut)])
  /** Dossier conseillé par le dernier refus. */
  let conseil: string | null = null
  const personnels = [path.dirname(path.resolve(defaut)), ...(maison ? [maison] : [])]

  /** Pourquoi rien ne s'écrirait dans `chemin`, `null` si tout va bien ; l'essai n'y laisse rien, dossier créé compris. */
  async function refusDe(chemin: string): Promise<RaisonRefus | null> {
    const raison = raisonDuChemin(chemin, { env, programme, profil })
    if (raison !== null) return raison
    const essai = await essayer(chemin, { garder: false, personnels })
    return essai.ok ? null : essai.raison
  }

  async function dossier(): Promise<string> {
    let retenu: string | null = null
    try {
      retenu = cheminRetenu(await readFile(fichier, 'utf8'))
    } catch {
      // Rien de retenu : le dossier par défaut.
    }
    const choisi = retenu ?? path.resolve(defaut)
    connus.add(choisi)
    return choisi
  }

  async function retenir(chemin: string): Promise<ChoixCopies> {
    const absolu = path.resolve(chemin)
    const enMemoire = memoire ? await memoire() : null
    const dansLaMemoire = (d: string) => enMemoire !== null && seRecouvrent(d, enMemoire)
    conseil = null
    if (dansLaMemoire(absolu)) return { issue: 'memoire', dossier: await dossier() }
    const raison = await refusDe(absolu)
    if (raison !== null) {
      const actuel = await dossier()
      const candidats = [actuel, path.resolve(defaut), ...(maison ? [path.join(maison, DOSSIER_COPIES)] : [])]
      const bon = await premierInscriptible(
        candidats.filter((d, i) => d.toLowerCase() !== absolu.toLowerCase() && candidats.indexOf(d) === i),
        async (d) => !dansLaMemoire(d) && (await refusDe(d)) === null,
      )
      // Le dossier actuel convient : rien à conseiller, les copies y restent.
      const garde = bon === actuel ? actuel : null
      conseil = garde === null ? bon : null
      return { issue: 'refuse', dossier: actuel, chemin: absolu, raison, conseil, garde }
    }
    await mkdir(profil, { recursive: true })
    const provisoire = `${fichier}.tracker-tmp`
    await writeFile(provisoire, JSON.stringify({ dossier: absolu }), 'utf8')
    await rename(provisoire, fichier)
    connus.add(absolu)
    return { issue: 'choisi', dossier: absolu }
  }

  return {
    dossier,
    retenir,

    async retenirConseil() {
      if (conseil === null) throw new ErreurDisque('NOT_FOUND', 'Aucun dossier conseillé.')
      return retenir(conseil)
    },

    async ouvrable(chemin) {
      if (typeof chemin !== 'string' || chemin.length > CHEMIN_MAX || !path.isAbsolute(chemin)) return false
      await dossier()
      if (![...connus].some((connu) => estSous(chemin, connu))) return false
      try {
        return (await stat(chemin)).isDirectory()
      } catch {
        return false
      }
    },
  }
}

// ---------- les canaux de la page ----------

/** Canaux du dossier des copies, sous le préfixe `telephone:` ; le pont de la page (`preload.ts`) porte les mêmes noms. */
export const CANAUX_COPIES = ['dossierCopies', 'choisirDossierCopies', 'ouvrirCopie'] as const

/** Titre de la fenêtre de choix quand la page n'en passe pas. */
export const TITRE_CHOIX_COPIES = 'Dossier des copies de sécurité'

export type OptionsGestionnairesCopies = {
  reglage: ReglageCopies
  /** Fenêtre de choix d'un dossier de Windows ; `null` si l'utilisateur renonce. */
  choisirDossier: (demande: { titre: string; depart: string }) => Promise<string | null>
  /** Ouvre un dossier dans l'explorateur de Windows ; lève avec la phrase de Windows s'il ne s'ouvre pas. */
  ouvrirDossier: (chemin: string) => Promise<void>
}

/** Champs d'un message reçu de la page, `{}` s'il n'est pas un objet. */
function champs(argument: unknown): Record<string, unknown> {
  return typeof argument === 'object' && argument !== null && !Array.isArray(argument) ? (argument as Record<string, unknown>) : {}
}

/**
 * Gestionnaires des canaux du dossier des copies, à brancher par `brancherCanaux` :
 * - `telephone:dossierCopies()` rend le chemin du dossier des copies ;
 * - `telephone:choisirDossierCopies({ titre? })` ouvre la fenêtre de choix d'un dossier, partie du dossier actuel, et
 *   rend un `ChoixCopies` ; `{ conseil: true }` retient le dossier conseillé par le dernier refus, sans fenêtre ;
 * - `telephone:ouvrirCopie({ chemin })` ouvre dans l'explorateur un dossier des copies ou une copie (`ouvrable`) ;
 *   tout autre chemin est refusé (`PERMISSION`).
 */
export function gestionnairesCopies({ reglage, choisirDossier, ouvrirDossier }: OptionsGestionnairesCopies): Record<string, Gestionnaire> {
  return {
    'telephone:dossierCopies': () => enReponse(() => reglage.dossier()),

    'telephone:choisirDossierCopies': (argument) =>
      enReponse(async (): Promise<ChoixCopies> => {
        const { titre, conseil } = champs(argument)
        if (conseil === true) return reglage.retenirConseil()
        const actuel = await reglage.dossier()
        const choisi = await choisirDossier({
          titre: typeof titre === 'string' && titre.trim() !== '' ? titre.slice(0, 200) : TITRE_CHOIX_COPIES,
          depart: actuel,
        })
        return choisi === null ? { issue: 'annule', dossier: actuel } : reglage.retenir(choisi)
      }),

    'telephone:ouvrirCopie': (argument) =>
      enReponse(async (): Promise<null> => {
        const chemin = champs(argument).chemin
        if (!(await reglage.ouvrable(chemin))) {
          throw new ErreurDisque('PERMISSION', "Seuls le dossier des copies de sécurité et ses copies s'ouvrent ici.")
        }
        await ouvrirDossier(path.resolve(chemin as string))
        return null
      }),
  }
}

// ---------- mode d'essai ----------

/**
 * Le choix du dossier des copies : hors du mode d'essai (`TRACKER_BANC=1`), `choisirParFenetre` ; en mode d'essai,
 * jamais de fenêtre : la réponse est `TRACKER_BANC_COPIES` (renoncé s'il est vide) ; le journal dit seulement s'il y
 * en a une, jamais le chemin.
 */
export function choixCopiesDepuisEnvironnement(
  env: Record<string, string | undefined>,
  choisirParFenetre: OptionsGestionnairesCopies['choisirDossier'],
  journal: (message: string) => void = () => undefined,
): OptionsGestionnairesCopies['choisirDossier'] {
  if (env.TRACKER_BANC !== '1') return choisirParFenetre
  return async () => {
    const reponse = env.TRACKER_BANC_COPIES?.trim() ? path.resolve(env.TRACKER_BANC_COPIES) : null
    journal(`choix du dossier des copies : ${reponse ? 'un dossier' : 'renoncé'}`)
    return reponse
  }
}
