/**
 * Aides des tests du sans-fil (`bureau/sansFil*.test.ts`), partagées par leurs fichiers, qui tournent côte à côte :
 * chaque test a ses dossiers temporaires, et tout ce qui écoute prend un port choisi par le système.
 *
 * Dans un sous-dossier : ce fichier n'est ni compilé avec la coquille ni emballé dans le programme. Il n'enregistre
 * aucun crochet de vitest (un module partagé n'est chargé qu'une fois par processus de test, les fichiers n'étant pas
 * isolés) : chaque fichier de test branche `preparer` et `nettoyer` lui-même.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { FauxTelephone } from '../fauxTelephone'
import type { Chiffreur, OptionsSansFil } from '../sansFil'
import { ServeurSansFil, stockageDossier } from '../sansFil'

/** Dossier temporaire du test en cours. */
export let tmp: string
/** Secrets du sans-fil, dans le profil du PC d'essai. */
export let secrets: string
/** Dossier qui joue `Documents/Tracker` du téléphone. */
export let telephone: string
/** Dossier temporaire des lectures, côté PC. */
export let lectures: string
/** Serveurs du test en cours, arrêtés par `nettoyer`. */
export const serveurs: ServeurSansFil[] = []

/** Avant chaque test : des dossiers neufs, et un téléphone qui porte un index, une session et un provisoire. */
export async function preparer(): Promise<void> {
  tmp = await mkdtemp(path.join(tmpdir(), 'trk-sansfil-'))
  secrets = path.join(tmp, 'profil', 'sansfil')
  telephone = path.join(tmp, 'telephone', 'Documents', 'Tracker')
  lectures = path.join(tmp, 'profil', 'telephone-lecture')
  await mkdir(path.join(telephone, 'sessions'), { recursive: true })
  await writeFile(path.join(telephone, 'index.json'), '{"sessions":[]}')
  await writeFile(path.join(telephone, 'sessions', 'a.gpx'), '<gpx/>')
  await writeFile(path.join(telephone, 'sessions', 'b.gpx.tracker-new'), 'en cours')
}

/** Après chaque test : les serveurs arrêtés, les dossiers effacés. */
export async function nettoyer(): Promise<void> {
  await Promise.all(serveurs.splice(0).map((s) => s.arreter()))
  await rm(tmp, { recursive: true, force: true })
}

/** Chiffrement d'essai : réversible, mais la clé n'apparaît pas en clair dans le fichier. */
const chiffreur: Chiffreur = {
  disponible: async () => true,
  chiffrer: async (texte) => Buffer.from(`essai:${Buffer.from(texte, 'utf8').toString('base64')}`, 'utf8'),
  dechiffrer: async (octets) => Buffer.from(Buffer.from(octets).toString('utf8').replace(/^essai:/, ''), 'base64').toString('utf8'),
}

/** Un serveur sur la boucle locale, au port choisi par le système, sans découverte ; arrêté par `nettoyer`. */
export function serveur(options: Partial<OptionsSansFil> = {}): ServeurSansFil {
  const s = new ServeurSansFil({
    stockage: stockageDossier(secrets),
    chiffreur,
    adresses: () => [{ adresse: '127.0.0.1', masque: '255.0.0.0' }],
    port: 0,
    portSonde: null,
    nomPc: 'PC de test',
    ...options,
  })
  serveurs.push(s)
  return s
}

/** Un faux téléphone sur le dossier `telephone`. */
export const faux = (options: Partial<ConstructorParameters<typeof FauxTelephone>[0]> = {}) => new FauxTelephone({ dossier: telephone, delaiMs: 5_000, ...options })

export const attendre = (ms: number) => new Promise((fin) => setTimeout(fin, ms))

/** Attend qu'une condition devienne vraie, dix secondes au plus (le poste peut être chargé ; rien n'est perdu si elle vient vite). */
export async function quand(condition: () => boolean | Promise<boolean>): Promise<void> {
  const fin = Date.now() + 10_000
  while (Date.now() < fin) {
    if (await condition()) return
    await attendre(10)
  }
  throw new Error('condition jamais remplie')
}

/**
 * Connexions inconnues que le serveur garde, poignée TLS faite et présentation attendue : l'état qu'un test attend
 * avant de juger le plafond des inconnues, au lieu d'une attente fixe. Lu dans le serveur même, faute d'autre moyen
 * de le voir du dehors.
 */
export const inconnuesDe = (s: ServeurSansFil): number => (s as unknown as { inconnues: Set<unknown> }).inconnues.size

/** Une connexion TLS qui n'a rien d'un téléphone, poignée faite, depuis l'adresse de boucle locale donnée. */
export function connexionBrute(port: number, adresseLocale = '127.0.0.1'): Promise<tls.TLSSocket> {
  return new Promise((resoudre, rejeter) => {
    const socket = tls.connect({ host: '127.0.0.1', port, localAddress: adresseLocale, rejectUnauthorized: false })
    socket.once('error', rejeter)
    socket.once('secureConnect', () => resoudre(socket))
  })
}

/** Vrai si la socket est fermée par l'autre bout dans les `ms` données. */
export function fermeeDans(socket: net.Socket, ms: number): Promise<boolean> {
  if (socket.closed) return Promise.resolve(true)
  return new Promise((resoudre) => {
    const minuteur = setTimeout(() => resoudre(false), ms)
    socket.on('error', () => undefined)
    socket.once('close', () => {
      clearTimeout(minuteur)
      resoudre(true)
    })
    socket.resume()
  })
}

/** Vrai si une connexion TLS ouverte depuis `adresseLocale` est fermée par le serveur dans les `ms` données, poignée faite ou non. */
export function coupeeDans(port: number, adresseLocale: string, ms: number): Promise<boolean> {
  const socket = tls.connect({ host: '127.0.0.1', port, localAddress: adresseLocale, rejectUnauthorized: false })
  return fermeeDans(socket, ms).finally(() => socket.destroy())
}

/** Appaire un faux téléphone au serveur, qui doit être activé. */
export async function appairer(s: ServeurSansFil, f = faux()) {
  const { adresse, port, code } = await s.ouvrirAppairage()
  const liaison = await f.appairer(adresse, port, code)
  return { f, liaison }
}
