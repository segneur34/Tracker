// Copie de sécurité de la première synchronisation d'un téléphone (lot 368) : l'ancienne version de chaque fichier que
// la synchronisation remplace, d'un côté ou de l'autre, gardée juste avant sous
// `<dossier des copies>\<AAAA-MM-JJ HH-MM-SS>\` (`ordinateur\` et `telephone\`), et rien d'autre : sur un ordinateur
// neuf, il n'y a rien à garder. Rien n'est effacé ni écrasé. C'est la page qui sait ce qu'elle remplace
// (`src/hooks/sessionLibrary/sync.ts`) et qui passe les octets ; elle ne passe jamais où les ranger. Le dossier des
// copies n'est jamais dans la mémoire, ni ne la contient. Sans Electron.
//
// Le dossier des copies est `<Documents>\Tracker-copies` tant que l'utilisateur n'en a pas choisi un autre (lot 242-3,
// d'après Gtracker) ; son choix est retenu dans le profil du programme (`copies.json`), jamais dans la mémoire, et il
// ne vient que de la fenêtre de choix d'un dossier de Windows, ouverte par le processus principal : la page ne donne
// jamais de chemin à retenir. Un dossier dans la mémoire, ou qui la contient, est refusé au choix comme à la copie. Un
// dossier où l'écriture échoue, essayée au choix sans rien y laisser (`essaiEcriture.ts`, lot 366), est refusé de même,
// avec un dossier conseillé que la page peut faire retenir sans en donner le chemin.

import { lstat, mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ErreurDisque, avecEssais, estSous } from './disque'
import type { Essayer, RaisonRefus } from './essaiEcriture'
import { essayerEcriture, premierInscriptible, raisonDuChemin } from './essaiEcriture'
import { estOctets } from './memoire'
import type { Gestionnaire } from './pont'
import { enReponse } from './pont'
import { DEPOT_TELEPHONE, TAILLE_ECRITURE_MAX, cheminEcrivable } from './telephone'

/** Dossier des copies par défaut, sous Documents. */
export const DOSSIER_COPIES = 'Tracker-copies'

/** Dossier de rechange des copies, dans le profil du programme, quand rien ne s'écrit dans celui de l'utilisateur. */
export const DOSSIER_COPIES_SECOURS = 'copies'

/** Fichier du profil qui retient le dossier des copies choisi. */
export const FICHIER_COPIES = 'copies.json'

/** Longueur maximale d'un chemin retenu ou reçu de la page, en caractères. */
const CHEMIN_MAX = 1000

/** Sous-dossier des fichiers gardés de la mémoire de l'ordinateur. */
export const COPIE_ORDINATEUR = 'ordinateur'

/** Sous-dossier des fichiers gardés de la mémoire du téléphone. */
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

// ---------- l'ancienne version d'un fichier, gardée juste avant son remplacement ----------

/** Mémoire où le fichier va être remplacé : le nom de son sous-dossier dans la copie. */
export type CoteCopie = typeof COPIE_ORDINATEUR | typeof COPIE_TELEPHONE

/** Un fichier sur le point d'être remplacé : son chemin dans la mémoire, et les octets qu'il porte encore. */
export type FichierRemplace = { cote: CoteCopie; chemin: string; octets: Uint8Array }

/** Vrai pour un fichier dont une ancienne version se garde : écrivable par la synchronisation, ni marqueur ni corbeille. */
export function cheminGardable(chemin: unknown): chemin is string {
  return cheminEcrivable(chemin) && chemin !== 'tracker.json' && !chemin.startsWith(`${DEPOT_TELEPHONE}/`)
}

/** Range `octets` dans un fichier neuf, forcé sur le disque puis relu ; un fichier à moitié écrit est retiré. */
async function ecrireNeufRelu(absolu: string, octets: Uint8Array): Promise<void> {
  const poignee = await open(absolu, 'wx')
  try {
    try {
      await poignee.writeFile(octets)
      await poignee.sync()
    } finally {
      await poignee.close()
    }
    if (!(await readFile(absolu)).equals(octets)) throw new ErreurDisque('UNKNOWN', 'Ancienne version mal relue.')
  } catch (e) {
    await avecEssais(() => unlink(absolu)).catch(() => undefined)
    throw e
  }
}

/** Range le fichier sous le dossier d'une copie, sans jamais écraser : la même version n'y est qu'une fois, une autre prend « (2) ». */
async function rangerVersion(dossier: string, { cote, chemin, octets }: FichierRemplace): Promise<void> {
  const absolu = path.join(dossier, cote, ...chemin.split('/'))
  const { dir, name, ext } = path.parse(absolu)
  await mkdir(dir, { recursive: true })
  for (let rang = 1; rang < 100; rang++) {
    const essai = rang === 1 ? absolu : path.join(dir, `${name} (${rang})${ext}`)
    try {
      await ecrireNeufRelu(essai, octets)
      return
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e
    }
    if ((await readFile(essai)).equals(octets)) return
  }
  throw new ErreurDisque('UNKNOWN', `Trop de versions gardées de « ${chemin} ».`)
}

export type OptionsGarde = {
  /** Dossier mémoire de l'ordinateur, `null` s'il n'y en a pas : rien n'est alors gardé. */
  memoire: () => Promise<string | null>
  /** Dossier qui reçoit les copies. */
  copies: () => Promise<string>
  /** Dossier de rechange, dans le profil, quand celui des copies ne convient pas. */
  secours: string
  maintenant?: () => Date
}

/**
 * Garde l'ancienne version d'un fichier avant son remplacement, sous `<copies>\<date>\ordinateur|telephone\…`, et rend
 * le dossier de la copie. Ce dossier ne naît qu'au premier fichier gardé, et sert pendant tout le lancement : une
 * synchronisation reprise après une coupure continue le même. Le dossier des copies où rien ne s'écrit, ou qui
 * recouvre la mémoire, laisse la place à `secours` ; si lui non plus ne convient pas, lève : la page le note.
 */
export function gardeDesRemplaces({ memoire, copies, secours, maintenant = () => new Date() }: OptionsGarde): (fichier: FichierRemplace) => Promise<string> {
  /** Le dossier de ce lancement, par dossier des copies. */
  const ouverts = new Map<string, string>()

  async function ranger(parent: string, enMemoire: string, fichier: FichierRemplace): Promise<string> {
    if (seRecouvrent(parent, enMemoire)) throw new ErreurDisque('UNKNOWN', 'Les copies de sécurité seraient rangées dans la mémoire : refusé.')
    let dossier = ouverts.get(parent)
    if (dossier === undefined) {
      const essai = await essayerEcriture(parent, { garder: true })
      if (!essai.ok) throw new ErreurDisque('PERMISSION', `Rien ne s'écrit dans le dossier des copies (${essai.raison}).`)
      dossier = await dossierNeuf(parent, nomCopie(maintenant()))
      ouverts.set(parent, dossier)
    }
    await rangerVersion(dossier, fichier)
    return dossier
  }

  return async (fichier) => {
    if (!cheminGardable(fichier.chemin)) throw new ErreurDisque('PERMISSION', `Rien à garder pour « ${String(fichier.chemin).slice(0, 200)} ».`)
    const enMemoire = await memoire()
    if (enMemoire === null) throw new ErreurDisque('UNKNOWN', 'Aucun dossier mémoire retenu : rien à garder.')
    try {
      return await ranger(path.resolve(await copies()), enMemoire, fichier)
    } catch {
      return ranger(path.resolve(secours), enMemoire, fichier)
    }
  }
}

// ---------- les copies interrompues des versions précédentes ----------

// Jusqu'au lot 368, la copie entière des deux mémoires, coupée en route, laissait un dossier « … incomplète ». Plus rien
// n'en crée ; ceux qui restent se mettent à la corbeille de Windows, à la demande de l'utilisateur seulement.

/** Nom d'une copie interrompue : celui d'une copie (`nomCopie`, « (2) » compris), suivi d'« incomplète ». */
const NOM_INTERROMPUE = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}( \(\d+\))? incomplète$/

/** Vrai dossier, jamais un lien ni une jonction. */
async function vraiDossier(chemin: string): Promise<boolean> {
  const s = await lstat(chemin)
  return s.isDirectory() && !s.isSymbolicLink()
}

/**
 * Vrai pour une copie interrompue, reconnue strictement : un vrai dossier à ce nom, qui ne porte que les vrais
 * sous-dossiers `ordinateur` et `telephone` (l'un au moins), et qui n'a rien à voir avec la mémoire retenue. Tout doute rend faux.
 */
async function estInterrompue(chemin: string, memoire: string | null): Promise<boolean> {
  try {
    if (!NOM_INTERROMPUE.test(path.basename(chemin)) || (memoire !== null && seRecouvrent(chemin, memoire))) return false
    if (!(await vraiDossier(chemin))) return false
    const noms = await readdir(chemin)
    if (noms.length === 0) return false
    for (const nom of noms) {
      if ((nom !== COPIE_ORDINATEUR && nom !== COPIE_TELEPHONE) || !(await vraiDossier(path.join(chemin, nom)))) return false
    }
    return true
  } catch {
    return false
  }
}

/** Les copies interrompues posées directement dans ces dossiers des copies ; un dossier absent n'en porte aucune. */
async function interrompuesDe(copies: readonly string[], memoire: string | null): Promise<string[]> {
  const trouvees = new Set<string>()
  for (const parent of copies) {
    for (const nom of await readdir(parent).catch((): string[] => [])) {
      const chemin = path.join(path.resolve(parent), nom)
      if (await estInterrompue(chemin, memoire)) trouvees.add(chemin)
    }
  }
  return [...trouvees]
}

/** Octets des fichiers d'un dossier, à toute profondeur, sans suivre un lien ; ce qui ne se lit pas ne compte pas. */
async function poids(dossier: string): Promise<number> {
  let octets = 0
  for (const entree of await readdir(dossier, { withFileTypes: true }).catch(() => [])) {
    const chemin = path.join(dossier, entree.name)
    if (entree.isDirectory()) octets += await poids(chemin)
    else if (entree.isFile()) octets += (await lstat(chemin).catch(() => null))?.size ?? 0
  }
  return octets
}

/** Combien de copies interrompues portent ces dossiers des copies, et ce qu'elles occupent. */
export async function copiesInterrompues(copies: readonly string[], memoire: string | null): Promise<{ nombre: number; octets: number }> {
  const chemins = await interrompuesDe(copies, memoire)
  let octets = 0
  for (const chemin of chemins) octets += await poids(chemin)
  return { nombre: chemins.length, octets }
}

/**
 * Met à la corbeille de Windows (`jeter`) les copies interrompues de ces dossiers, chacune reconnue de nouveau juste
 * avant ; rend combien sont parties. Une qui ne part pas n'arrête pas les autres ; l'erreur est levée à la fin.
 */
export async function jeterCopiesInterrompues(copies: readonly string[], memoire: string | null, jeter: (chemin: string) => Promise<void>): Promise<number> {
  let nombre = 0
  let restees = 0
  for (const chemin of await interrompuesDe(copies, memoire)) {
    if (!(await estInterrompue(chemin, memoire))) continue
    try {
      await jeter(chemin)
      nombre++
    } catch {
      restees++
    }
  }
  if (restees > 0) {
    throw new ErreurDisque('UNKNOWN', `Windows n'a pas pu mettre à la corbeille ${restees === 1 ? 'une des copies' : `${restees} copies`} : fermez les programmes qui les utilisent, puis réessayez.`)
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
  /** Le dossier des copies et celui par défaut, où des copies ont pu être faites avant un changement. */
  lieux(): Promise<string[]>
  /** Retient `chemin` (absolu) s'il n'est ni dans la mémoire retenue ni ne la contient, et si l'écriture y marche. */
  retenir(chemin: string): Promise<ChoixCopies>
  /** Retient le dossier conseillé par le dernier refus ; lève s'il n'y en a pas. */
  retenirConseil(): Promise<ChoixCopies>
  /**
   * Vrai si `chemin` est un dossier existant sous l'un des dossiers des copies de ce lancement (celui par défaut,
   * celui de rechange du profil, ceux lus ou retenus depuis), ou l'un d'eux.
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
  const connus = new Set<string>([path.resolve(defaut), path.resolve(profil, DOSSIER_COPIES_SECOURS)])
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

    async lieux() {
      return [...new Set([await dossier(), path.resolve(defaut)])]
    },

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
export const CANAUX_COPIES = [
  'dossierCopies', 'choisirDossierCopies', 'ouvrirCopie', 'garderRemplace', 'copiesInterrompues', 'jeterCopiesInterrompues',
] as const

/** Titre de la fenêtre de choix quand la page n'en passe pas. */
export const TITRE_CHOIX_COPIES = 'Dossier des copies de sécurité'

export type OptionsGestionnairesCopies = {
  reglage: ReglageCopies
  /** Fenêtre de choix d'un dossier de Windows ; `null` si l'utilisateur renonce. */
  choisirDossier: (demande: { titre: string; depart: string }) => Promise<string | null>
  /** Ouvre un dossier dans l'explorateur de Windows ; lève avec la phrase de Windows s'il ne s'ouvre pas. */
  ouvrirDossier: (chemin: string) => Promise<void>
  /** Garde l'ancienne version d'un fichier remplacé (`gardeDesRemplaces`). */
  garder: (fichier: FichierRemplace) => Promise<string>
  /** Le dossier mémoire retenu, `null` s'il n'y en a pas. */
  memoire: () => Promise<string | null>
  /** Met un dossier à la corbeille de Windows, d'où il se récupère ; lève s'il ne peut pas y aller. */
  jeter: (chemin: string) => Promise<void>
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
 *   tout autre chemin est refusé (`PERMISSION`) ;
 * - `telephone:garderRemplace({ cote, chemin, octets })` garde l'ancienne version d'un fichier avant son remplacement
 *   (`cheminGardable`, `cote` `ordinateur` ou `telephone`), et rend le dossier de la copie ;
 * - `telephone:copiesInterrompues()` rend `{ nombre, octets }` des copies interrompues d'une version précédente ;
 * - `telephone:jeterCopiesInterrompues()` les met à la corbeille de Windows et rend combien ; la page n'en désigne aucune.
 */
export function gestionnairesCopies({ reglage, choisirDossier, ouvrirDossier, garder, memoire, jeter }: OptionsGestionnairesCopies): Record<string, Gestionnaire> {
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

    'telephone:garderRemplace': (argument) =>
      enReponse(async (): Promise<string> => {
        const { cote, chemin, octets } = champs(argument)
        if (cote !== COPIE_ORDINATEUR && cote !== COPIE_TELEPHONE) throw new ErreurDisque('UNKNOWN', 'Message mal formé : « cote » doit être « ordinateur » ou « telephone ».')
        if (typeof chemin !== 'string') throw new ErreurDisque('UNKNOWN', 'Message mal formé : « chemin » doit être un texte.')
        if (!estOctets(octets) || octets.byteLength > TAILLE_ECRITURE_MAX) throw new ErreurDisque('UNKNOWN', 'Message mal formé : « octets » doit être un Uint8Array.')
        return garder({ cote, chemin, octets })
      }),

    'telephone:copiesInterrompues': () => enReponse(async () => copiesInterrompues(await reglage.lieux(), await memoire())),

    'telephone:jeterCopiesInterrompues': () => enReponse(async () => jeterCopiesInterrompues(await reglage.lieux(), await memoire(), jeter)),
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

/**
 * La corbeille de Windows : hors du mode d'essai, `corbeille` ; en mode d'essai, jamais la vraie : le dossier est
 * déplacé dans `TRACKER_BANC_CORBEILLE`, et refusé sans cette variable.
 */
export function corbeilleDepuisEnvironnement(
  env: Record<string, string | undefined>,
  corbeille: OptionsGestionnairesCopies['jeter'],
): OptionsGestionnairesCopies['jeter'] {
  if (env.TRACKER_BANC !== '1') return corbeille
  return async (chemin) => {
    const essai = env.TRACKER_BANC_CORBEILLE?.trim()
    if (!essai) throw new ErreurDisque('PERMISSION', "Pas de corbeille en mode d'essai.")
    await mkdir(path.resolve(essai), { recursive: true })
    await rename(chemin, path.join(path.resolve(essai), path.basename(chemin)))
  }
}
