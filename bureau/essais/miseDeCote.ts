/**
 * Table de cas de la mise de côté d'un fichier dans la corbeille du téléphone, jouée contre les deux téléphones
 * d'essai : le dossier local du câble (`dossierLocal`, bureau/telephone.ts) et le faux téléphone du sans-fil
 * (`FauxTelephone`). Une règle que l'un tiendrait et pas l'autre laisserait passer un défaut dans les essais de l'autre.
 */
import { mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect } from 'vitest'
import type { DossierDistant } from '../telephone'
import { DEPOT_TELEPHONE, FICHIER_DEPOT } from '../telephone'

/** Un dépôt nommé comme le programme Windows les nomme (`trashDirName`). */
const DEPOT = '1795647914477-1795000000000'
const NOM = 'cote.gpx'
const CONTENU = 'mis de côté'
const PROVISOIRE = `${NOM}.tracker-tmp`
/** Dates à la seconde : le câble n'en lit pas plus. */
const DATE = new Date('2026-11-18T19:47:33Z')
const AUTRE_DATE = new Date('2026-11-18T19:48:00Z')

interface CasMiseDeCote {
  nom: string
  /** Ce qui bouge sur le téléphone entre le listage et la mise de côté ; `sessions` et `depot` sont des chemins absolus. */
  avant?: (sessions: string, depot: string) => Promise<void>
  /** Le dépôt n'a pas reçu sa fiche. */
  sansFiche?: boolean
  /** Refus attendu ; sans lui, la mise de côté réussit. */
  refus?: { code?: string; message: RegExp }
  /** Noms attendus ensuite à côté du fichier, et dans le dépôt (sa fiche mise à part). */
  sessions: string[]
  depot: string[]
  /** Dépôt attendu d'un téléphone qui efface le remplacement interrompu au lieu de l'emporter ; `depot` sinon. */
  depotSiEfface?: string[]
}

export const CAS_MISE_DE_COTE: CasMiseDeCote[] = [
  { nom: 'un fichier tel que listé part sous son nom', sessions: [], depot: [NOM] },
  {
    nom: 'un remplacement interrompu laissé à côté ne reste pas : seul, il rendrait son nom au fichier retiré',
    avant: (sessions) => writeFile(path.join(sessions, PROVISOIRE), 'interrompu'),
    sessions: [],
    depot: [NOM, PROVISOIRE],
    depotSiEfface: [NOM],
  },
  {
    nom: 'un dossier à la place du remplacement interrompu',
    avant: async (sessions) => {
      await mkdir(path.join(sessions, PROVISOIRE))
    },
    refus: { code: 'PERMISSION', message: /fichier/ },
    sessions: [NOM, PROVISOIRE],
    depot: [],
  },
  {
    nom: 'un fichier d’une autre taille',
    avant: async (sessions) => {
      await writeFile(path.join(sessions, NOM), 'plus long que ce qui a été listé')
      await utimes(path.join(sessions, NOM), DATE, DATE)
    },
    refus: { message: /a changé/ },
    sessions: [NOM],
    depot: [],
  },
  {
    nom: 'un fichier de même taille, à une autre date',
    avant: (sessions) => utimes(path.join(sessions, NOM), AUTRE_DATE, AUTRE_DATE),
    refus: { message: /a changé/ },
    sessions: [NOM],
    depot: [],
  },
  {
    nom: 'un dossier à la place du fichier',
    avant: async (sessions) => {
      await rm(path.join(sessions, NOM))
      await mkdir(path.join(sessions, NOM))
    },
    refus: { code: 'PERMISSION', message: /n'est pas un fichier/ },
    sessions: [NOM],
    depot: [],
  },
  {
    nom: 'une place déjà prise dans le dépôt',
    avant: (_sessions, depot) => writeFile(path.join(depot, NOM), 'autre'),
    refus: { message: /déjà pris/ },
    sessions: [NOM],
    depot: [NOM],
  },
  { nom: 'un dépôt sans sa fiche', sansFiche: true, refus: { code: 'PERMISSION', message: /depose\.json/ }, sessions: [NOM], depot: [] },
  { nom: 'un fichier déjà parti : sans effet', avant: (sessions) => rm(path.join(sessions, NOM)), sessions: [], depot: [] },
]

const nomsDe = async (dossier: string): Promise<string[]> => (await readdir(dossier).catch(() => [])).filter((n) => n !== FICHIER_DEPOT).sort()

/**
 * Joue un cas contre `dossier`, dont la mémoire est au chemin `racine` ; `local` est un chemin libre où préparer un envoi.
 * `efface` : ce téléphone efface un remplacement interrompu au lieu de l'emporter dans le dépôt.
 */
export async function jouerMiseDeCote(cas: CasMiseDeCote, dossier: DossierDistant, racine: string, local: string, efface: boolean): Promise<void> {
  const sessions = path.join(racine, 'sessions')
  const depot = path.join(racine, DEPOT_TELEPHONE, DEPOT)
  const depart = await nomsDe(sessions)
  await writeFile(path.join(sessions, NOM), CONTENU)
  await utimes(path.join(sessions, NOM), DATE, DATE)
  const fichier = (await dossier.lister()).find((f) => f.chemin === `sessions/${NOM}`)
  if (!fichier) throw new Error(`${NOM} non listé`)
  if (!cas.sansFiche) {
    await writeFile(local, '{}')
    await dossier.ecrire(`${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, local, 2)
  }
  await cas.avant?.(sessions, depot)
  const essai = dossier.mettreDeCote(fichier, `${DEPOT_TELEPHONE}/${DEPOT}/${NOM}`)
  if (cas.refus) {
    const { code, message } = cas.refus
    await expect(essai).rejects.toMatchObject({ message: expect.stringMatching(message), ...(code ? { code } : {}) })
  } else {
    await essai
  }
  const autres = new Set(depart)
  expect((await nomsDe(sessions)).filter((n) => !autres.has(n))).toEqual(cas.sessions)
  const attendu = efface ? (cas.depotSiEfface ?? cas.depot) : cas.depot
  expect(await nomsDe(depot)).toEqual(attendu)
  if (!cas.refus && attendu.includes(NOM)) expect(await readFile(path.join(depot, NOM), 'utf8')).toBe(CONTENU)
}
