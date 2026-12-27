// L'essai d'écriture d'un dossier au moment où l'utilisateur le désigne (dossier mémoire, dossier des copies de
// sécurité), et le dossier à conseiller quand il est refusé (lots 365 et 366). Node pur, sans Electron.
//
// L'essai fait ce que la mémoire fera : créer le dossier s'il manque (un seul niveau), écrire un fichier, le forcer sur
// le disque, le renommer, le relire, l'effacer, créer et retirer un sous-dossier. Un refus devient une raison en un
// mot (`RaisonRefus`), que la page met en phrase (`platform/folderRefusal.ts`).
//
// Il ne touche à rien de ce qui existait : ses fichiers portent un nom tiré au sort, créés sans jamais ouvrir un
// fichier existant (`wx`), et le nettoyage n'efface que ces noms-là, puis le dossier s'il vient de naître, par `unlink`
// et `rmdir` seulement : jamais de suppression récursive, et un dossier où quelque chose d'autre est apparu reste.
// Leurs noms portent le suffixe d'un fichier neuf (`SUFFIXE_NEUF`) : si le programme est coupé en plein essai, la
// lecture suivante de la mémoire les efface d'elle-même, sans jamais leur donner un nom de fichier ordinaire.

import { randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rmdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { SUFFIXE_NEUF, avecEssais, estSous } from './disque'

/** Pourquoi un dossier est refusé ; la page a une phrase pour chacune. */
export type RaisonRefus =
  /** Sous Program Files ou Windows. */
  | 'systeme'
  /** Le disque est en lecture seule. */
  | 'lectureSeule'
  /** Le disque est plein. */
  | 'plein'
  /** Refusé dans le dossier de l'utilisateur : la protection contre les rançongiciels en est peut-être la cause. */
  | 'protege'
  | 'acces'
  /** Un fichier porte déjà le nom du dossier. */
  | 'nomPris'
  /** Le dossier du programme, ou celui de son profil. */
  | 'programme'
  /** Dans le dossier des copies de sécurité. */
  | 'copies'
  | 'introuvable'

export type ResultatEssai = { ok: true; cree: boolean } | { ok: false; raison: RaisonRefus }

/** Taille du fichier d'essai : un fichier minuscule peut passer sur un disque plein (il tient dans la table de NTFS). */
const TAILLE_ESSAI = 64 * 1024

/** Ce que l'essai demande au disque ; remplacé en partie par les tests (disque plein, lecture seule…). */
export type OperationsEssai = {
  estDossier(chemin: string): Promise<boolean>
  creerDossier(chemin: string): Promise<void>
  /** Crée un fichier neuf (jamais un fichier existant), l'écrit et le force sur le disque. */
  ecrireNeuf(fichier: string, octets: Uint8Array): Promise<void>
  renommer(de: string, vers: string): Promise<void>
  lire(fichier: string): Promise<Uint8Array>
  effacerFichier(fichier: string): Promise<void>
  /** Retire un dossier vide ; lève s'il contient quelque chose. */
  retirerDossierVide(chemin: string): Promise<void>
}

const OPERATIONS: OperationsEssai = {
  estDossier: async (chemin) => (await stat(chemin)).isDirectory(),
  creerDossier: async (chemin) => {
    await mkdir(chemin)
  },
  ecrireNeuf: async (fichier, octets) => {
    const poignee = await open(fichier, 'wx')
    try {
      await poignee.writeFile(octets)
      await poignee.sync()
    } finally {
      await poignee.close()
    }
  },
  renommer: rename,
  lire: (fichier) => readFile(fichier),
  effacerFichier: unlink,
  retirerDossierVide: rmdir,
}

export type OptionsEssai = {
  /** Laisse en place le dossier que l'essai a créé, s'il a réussi ; sinon il est toujours retiré. */
  garder: boolean
  /** Dossiers de l'utilisateur (le sien, Documents) : un refus y est dit « protégé ». */
  personnels?: readonly string[]
  operations?: Partial<OperationsEssai>
}

export type Essayer = (dossier: string, options: OptionsEssai) => Promise<ResultatEssai>

function codeDuDisque(e: unknown): string {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined
  return typeof code === 'string' ? code : ''
}

/**
 * Essaie d'écrire dans `dossier`, créé s'il manque (son parent doit exister). Ne lève pas : un refus rend sa raison. Il
 * ne reste rien de l'essai, sauf le dossier créé quand il a réussi et que `garder` le demande.
 */
export async function essayerEcriture(dossier: string, { garder, personnels = [], operations }: OptionsEssai): Promise<ResultatEssai> {
  const op = { ...OPERATIONS, ...operations }
  const base = path.join(dossier, `essai-ecriture-${randomBytes(6).toString('hex')}`)
  const ecrit = `${base}${SUFFIXE_NEUF}`
  const renomme = `${base}-2${SUFFIXE_NEUF}`
  let cree = false
  let ok = false

  /** Vrai si `chemin` est un dossier ; faux s'il n'existe pas, n'en est pas un ou ne se lit pas. */
  const dossierLa = (chemin: string) => op.estDossier(chemin).catch(() => false)

  async function raisonDe(e: unknown): Promise<RaisonRefus> {
    switch (codeDuDisque(e)) {
      case 'EROFS':
        return 'lectureSeule'
      case 'ENOSPC':
      case 'EDQUOT':
        return 'plein'
      case 'ENOENT':
      case 'ENOTDIR':
        // L'accès contrôlé aux dossiers de Windows peut répondre « introuvable » pour un dossier bien là.
        if (!(await dossierLa(path.dirname(dossier)))) return 'introuvable'
    }
    return personnels.some((personnel) => estSous(dossier, personnel)) ? 'protege' : 'acces'
  }

  /** Le dossier est là, ou vient d'être créé ; rend une raison de refus, `null` si tout va bien. */
  async function exigerDossier(): Promise<RaisonRefus | null> {
    try {
      // Lu d'abord : la racine d'un disque existe, mais Windows refuse qu'on la « crée ».
      return (await op.estDossier(dossier)) ? null : 'nomPris'
    } catch (e) {
      if (codeDuDisque(e) !== 'ENOENT') throw e
    }
    try {
      await avecEssais(() => op.creerDossier(dossier))
      cree = true
      return null
    } catch (e) {
      // Né entre la lecture et la création.
      if (codeDuDisque(e) !== 'EEXIST') throw e
      return (await op.estDossier(dossier)) ? null : 'nomPris'
    }
  }

  async function passe(): Promise<RaisonRefus | null> {
    const octets = randomBytes(TAILLE_ESSAI)
    await avecEssais(() => op.ecrireNeuf(ecrit, octets))
    await avecEssais(() => op.renommer(ecrit, renomme))
    const relu = await avecEssais(() => op.lire(renomme))
    // Une écriture détournée ailleurs ou tronquée par un pilote ne vaut pas une écriture.
    if (!octets.equals(relu)) return raisonDe(null)
    await avecEssais(() => op.effacerFichier(renomme))
    await avecEssais(() => op.creerDossier(base))
    await avecEssais(() => op.retirerDossierVide(base))
    return null
  }

  /** Retire ce que l'essai a laissé : ses deux fichiers et son sous-dossier vide, tous à lui seul. */
  async function nettoyer(): Promise<void> {
    for (const fichier of [ecrit, renomme]) await avecEssais(() => op.effacerFichier(fichier)).catch(() => undefined)
    await avecEssais(() => op.retirerDossierVide(base)).catch(() => undefined)
  }

  /**
   * La passe, reprise une fois si un de ses fichiers a disparu : une lecture de la même mémoire, faite au même moment,
   * efface les fichiers neufs qu'elle croit abandonnés (`lister` de `disque.ts`).
   */
  async function passeReprise(): Promise<RaisonRefus | null> {
    try {
      return await passe()
    } catch (e) {
      if (codeDuDisque(e) !== 'ENOENT' || !(await dossierLa(dossier))) throw e
      await nettoyer()
      return passe()
    }
  }

  try {
    const refus = (await exigerDossier()) ?? (await passeReprise())
    ok = refus === null
    return refus === null ? { ok: true, cree } : { ok: false, raison: refus }
  } catch (e) {
    return { ok: false, raison: await raisonDe(e) }
  } finally {
    if (!ok) await nettoyer()
    if (cree && !(ok && garder)) await avecEssais(() => op.retirerDossierVide(dossier)).catch(() => undefined)
  }
}

/** Valeur d'une variable d'environnement, casse du nom ignorée comme le fait Windows. */
function variable(env: Record<string, string | undefined>, nom: string): string | null {
  const cle = Object.keys(env).find((k) => k.toLowerCase() === nom.toLowerCase())
  const valeur = cle === undefined ? undefined : env[cle]?.trim()
  return valeur && path.isAbsolute(valeur) ? valeur : null
}

/** Dossiers que Windows réserve aux programmes et à lui-même, d'après ses variables. */
const VARIABLES_SYSTEME = ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'SystemRoot', 'windir']

/**
 * Raison de refuser un dossier d'après son seul chemin, sans rien toucher, `null` s'il n'y en a pas : sous Program Files
 * ou Windows (`systeme`, même lancé en administrateur, où l'essai réussirait), dans le dossier du programme (remplacé
 * à chaque mise à jour) ou celui de son profil (`programme`). Le profil est comparé à l'identique : seul lui est en cause.
 */
export function raisonDuChemin(
  chemin: string,
  { env, programme, profil }: { env: Record<string, string | undefined>; programme?: string | null; profil: string },
): RaisonRefus | null {
  if (VARIABLES_SYSTEME.some((nom) => { const d = variable(env, nom); return d !== null && estSous(chemin, d) })) return 'systeme'
  if (programme && estSous(chemin, programme)) return 'programme'
  return path.relative(path.resolve(profil).toLowerCase(), path.resolve(chemin).toLowerCase()) === '' ? 'programme' : null
}

/** Le premier de ces dossiers que `convient` accepte (essai compris, un à la fois), `null` si aucun. */
export async function premierInscriptible(chemins: readonly string[], convient: (chemin: string) => Promise<boolean>): Promise<string | null> {
  for (const chemin of chemins) if (await convient(chemin)) return chemin
  return null
}
