import { randomBytes } from 'node:crypto'
import dgram from 'node:dgram'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import tls from 'node:tls'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enHex } from './appairage'
import { fabriquerCertificat } from './certificat'
import { copieSecurite } from './copieSecurite'
import { estTemporaire } from './disque'
import { CAS_MISE_DE_COTE, jouerMiseDeCote } from './essais/miseDeCote'
import { appairer, faux, lectures, nettoyer, preparer, quand, secrets, serveur, telephone, tmp } from './essais/sansFil'
import { FauxTelephone, RefusPc, sonder } from './fauxTelephone'
import type { Reponse } from './pont'
import type { AvisArrivee, AvisDepart } from './sansFil'
import { FICHIER_CLE, FICHIER_REGLAGES, FICHIER_TELEPHONES, Liaison, NOM_PC_ESSAI, classerDepart, dossierSansFilPuisCable, essaiSansFilDepuisEnvironnement } from './sansFil'
import type { ReponseSonde } from './sonde'
import { TAILLE_NONCE_SONDE, decoderReponse, encoderQuestion, identifiantDeSonde } from './sonde'
import { DEPOT_TELEPHONE, FICHIER_DEPOT, MESSAGE_ENREGISTREMENT, dossierLocal, gestionnairesTelephone } from './telephone'
import type { Commande, Message } from './trames'
import { TAILLE_BLOC } from './trames'

// Le serveur sans fil, sa découverte, la lecture et l'écriture d'un téléphone ; les inconnus et les intrus sont dans
// `sansFil.intrus.test.ts`, le pare-feu, les canaux et le mode d'essai dans `sansFil.pareFeu.test.ts`. Aides
// communes : `essais/sansFil.ts`.

beforeEach(preparer)
afterEach(nettoyer)

/** Rang du prochain témoin de `questionner`, qui prend chaque fois une adresse neuve. */
let temoins = 0

/**
 * Envoie `n` questions de découverte depuis `adresseLocale` (celles que rend `question`, une question du format
 * sinon), et rend les réponses reçues, octets bruts compris. Puis une question témoin part d'une autre adresse de boucle
 * locale, neuve, dont le plafond est entier : le serveur traite les questions une à une, dans leur ordre d'arrivée, et
 * répond aussitôt, si bien que sa réponse au témoin vient après toutes celles qu'il a faites aux `n` questions. Une
 * courte marge les laisse encore arriver.
 */
async function questionner(
  portSonde: number,
  adresseLocale: string,
  n: number,
  question: () => Uint8Array = () => encoderQuestion(randomBytes(TAILLE_NONCE_SONDE)),
): Promise<(ReponseSonde & { octets: Buffer })[]> {
  const socket = dgram.createSocket('udp4')
  const temoin = dgram.createSocket('udp4')
  const recues: (ReponseSonde & { octets: Buffer })[] = []
  socket.on('message', (paquet) => {
    const reponse = decoderReponse(paquet)
    if (reponse) recues.push({ ...reponse, octets: paquet })
  })
  const temoinRepondu = new Promise<boolean>((fin) => {
    const minuteur = setTimeout(() => fin(false), 5_000)
    temoin.once('message', () => {
      clearTimeout(minuteur)
      fin(true)
    })
  })
  try {
    await new Promise<void>((fin) => socket.bind(0, adresseLocale, () => fin()))
    await new Promise<void>((fin) => temoin.bind(0, `127.0.0.${200 + (temoins++ % 50)}`, () => fin()))
    const envoi = (s: dgram.Socket, octets: Uint8Array) => new Promise<void>((fin, echec) => s.send(octets, portSonde, '127.0.0.1', (e) => (e ? echec(e) : fin())))
    for (let k = 0; k < n; k++) await envoi(socket, question())
    await envoi(temoin, encoderQuestion(randomBytes(TAILLE_NONCE_SONDE)))
    if (!(await temoinRepondu)) throw new Error('question témoin sans réponse')
    await new Promise((fin) => setTimeout(fin, 50))
    return recues
  } finally {
    socket.close()
    temoin.close()
  }
}

/** Une question de découverte à l'octet de version 1, celui d'un format qui portait l'identifiant du PC en clair. */
const questionVersion1 = (): Uint8Array => Buffer.concat([Buffer.from('TRKR', 'ascii'), Buffer.from([1, 1]), randomBytes(TAILLE_NONCE_SONDE)])

describe('serveur sans fil', () => {
  it('reste éteint, sans rien écrire ni écouter, tant que le sans-fil n’est pas activé', async () => {
    const s = serveur({ portSonde: 0, hoteSonde: '127.0.0.1' })
    await s.demarrer()
    expect(await s.etat()).toMatchObject({ actif: false, ecoute: false, port: null, appairage: null, relies: [] })
    expect(s.portDecouverte()).toBeNull()
    await expect(s.ouvrirAppairage()).rejects.toThrow(/éteint/)
    await expect(readdir(secrets)).rejects.toThrow()
  })

  it('activé, écoute, retient le choix, et reprend au lancement suivant avec le même certificat', async () => {
    const s = serveur()
    const etat = await s.activer(true)
    // Sans relevé du pare-feu, l'auto-connexion réussie ne dit rien : « inconnu ».
    expect(etat).toMatchObject({ actif: true, ecoute: true, adresses: ['127.0.0.1'], pareFeu: 'inconnu', pareFeuReparable: false, erreur: null })
    expect(etat.port).toBeGreaterThan(0)
    const { f } = await appairer(s)
    await s.arreter()
    // La clé n'est jamais en clair dans le profil.
    expect((await readFile(path.join(secrets, FICHIER_CLE), 'utf8')).includes('PRIVATE KEY')).toBe(false)
    expect(JSON.parse(await readFile(path.join(secrets, FICHIER_REGLAGES), 'utf8'))).toMatchObject({ version: 1, actif: true })

    const relance = serveur()
    await relance.demarrer()
    const port = (await relance.etat()).port as number
    expect(port).toBeGreaterThan(0)
    const liaison = await f.connecter('127.0.0.1', port)
    await quand(async () => (await relance.etat()).relies.length === 1)
    liaison.fermer()

    await relance.activer(false)
    expect(await relance.etat()).toMatchObject({ actif: false, ecoute: false })
    expect(JSON.parse(await readFile(path.join(secrets, FICHIER_REGLAGES), 'utf8'))).toMatchObject({ actif: false })
    await expect(f.connecter('127.0.0.1', port)).rejects.toThrow()
  })

  it('appaire un téléphone par le code, l’inscrit, l’annonce, puis le lit comme le câble', async () => {
    const avis: AvisArrivee[] = []
    const s = serveur({ surArrivee: (a) => avis.push(a) })
    await s.activer(true)
    const ouvert = await s.ouvrirAppairage()
    expect(ouvert).toMatchObject({ adresse: '127.0.0.1', port: (await s.etat()).port })
    expect(ouvert.code).toMatch(/^\d{6}$/)
    expect(ouvert.restantMs).toBeGreaterThan(100_000)
    expect((await s.etat()).appairage).toMatchObject({ code: ouvert.code })
    const f = faux()
    await f.appairer(ouvert.adresse, ouvert.port, ouvert.code)
    expect(f.memoire).toMatchObject({ nomPc: 'PC de test', adresse: '127.0.0.1' })
    await quand(() => avis.length === 1)
    const telephones = await s.telephones()
    // L'appairage compte comme une liaison : l'heure est écrite dans le registre du profil.
    expect(telephones).toEqual([expect.objectContaining({ nom: "Téléphone d'essai", relie: true, vuLe: telephones[0].ajouteLe })])
    expect(JSON.parse(await readFile(path.join(secrets, FICHIER_TELEPHONES), 'utf8')).telephones[0].vuLe).toBe(telephones[0].ajouteLe)
    expect(avis).toEqual([{ id: telephones[0].id, nom: "Téléphone d'essai", nouveau: true }])
    // La fenêtre se ferme après un appairage réussi ; le registre ne garde que le hachage du jeton.
    expect((await s.etat()).appairage).toBeNull()
    const registre = await readFile(path.join(secrets, FICHIER_TELEPHONES), 'utf8')
    expect(registre).not.toContain(f.memoire!.jeton)

    const dossier = s.dossierSansFil()
    expect(await dossier.etat()).toEqual({ etat: 'pret', nom: "Téléphone d'essai", canal: 'sansFil', ecriture: true, itineraires: true, enregistrement: false })
    const canaux = gestionnairesTelephone(dossier, lectures)
    const liste = (await canaux['telephone:lister'](undefined)) as Reponse<{ chemin: string; taille: number }[]>
    expect(liste.ok && liste.valeur.map((x) => [x.chemin, x.taille])).toEqual([['index.json', 15], ['sessions/a.gpx', 6]])
    const octets = (await canaux['telephone:lireOctets']({ chemin: 'sessions/a.gpx' })) as Reponse<Uint8Array>
    expect(octets.ok && Buffer.from(octets.valeur).toString()).toBe('<gpx/>')

    // Au retour, le téléphone se présente par son jeton.
    await quand(async () => (await s.telephones()).length === 1)
    const retour = await f.connecter()
    await quand(() => avis.length === 2)
    expect(avis[1]).toMatchObject({ nouveau: false })
    expect((await s.telephones())[0].vuLe).not.toBeNull()
    retour.fermer()
    await quand(async () => (await dossier.etat()).etat === 'absent')
  })

  it('refuse un appairage hors fenêtre, après expiration, et sur un mauvais code', async () => {
    let decalage = 0
    const s = serveur({ horloge: () => Date.now() + decalage })
    await s.activer(true)
    const port = (await s.etat()).port as number
    await expect(faux().appairer('127.0.0.1', port, '123456')).rejects.toMatchObject({ raison: 'fenetre' })

    const { code } = await s.ouvrirAppairage()
    decalage = 121_000
    await expect(faux().appairer('127.0.0.1', port, code)).rejects.toMatchObject({ raison: 'fenetre' })
    expect(await s.etat()).toMatchObject({ appairage: null, codesFaux: null })

    decalage = 0
    const ouvert = await s.ouvrirAppairage()
    const faux1 = ouvert.code === '000000' ? '000001' : '000000'
    await expect(faux().appairer('127.0.0.1', port, faux1)).rejects.toBeInstanceOf(RefusPc)
    // Le PC dit d'où vient chaque code faux, pour que l'utilisateur voie s'il vient d'un autre appareil que le sien.
    expect((await s.etat()).codesFaux).toEqual({ nombre: 1, adresse: '127.0.0.1' })
    await expect(faux().appairer('127.0.0.1', port, faux1)).rejects.toMatchObject({ raison: 'code' })
    await expect(faux().appairer('127.0.0.1', port, faux1)).rejects.toMatchObject({ raison: 'code' })
    // Trois échecs ferment la fenêtre : même le bon code ne passe plus, et l'origine reste dite.
    await expect(faux().appairer('127.0.0.1', port, ouvert.code)).rejects.toMatchObject({ raison: 'fenetre' })
    expect(await s.etat()).toMatchObject({ appairage: null, codesFaux: { nombre: 3, adresse: '127.0.0.1' } })
    expect(await s.telephones()).toEqual([])
    // Une fenêtre neuve repart sans code faux.
    await s.ouvrirAppairage()
    expect((await s.etat()).codesFaux).toBeNull()
  })

  it('refuse un jeton révoqué et coupe la liaison du téléphone retiré', async () => {
    const s = serveur()
    await s.activer(true)
    const { f, liaison } = await appairer(s)
    const [{ id }] = await s.telephones()
    expect(await s.retirer(id)).toBe(true)
    expect(await liaison.fermee).toBeTruthy()
    expect(await s.retirer(id)).toBe(false)
    await expect(f.connecter()).rejects.toMatchObject({ raison: 'jeton' })
    expect((await s.etat()).relies).toEqual([])
  })

  it('lit un gros fichier par blocs, à l’octet près', async () => {
    const gros = randomBytes(2 * TAILLE_BLOC + 12_345)
    await writeFile(path.join(telephone, 'sessions', 'capteurs.bin'), gros)
    const s = serveur()
    await s.activer(true)
    const { f } = await appairer(s)
    const canaux = gestionnairesTelephone(s.dossierSansFil(), lectures)
    await canaux['telephone:lister'](undefined)
    const lu = (await canaux['telephone:lireOctets']({ chemin: 'sessions/capteurs.bin' })) as Reponse<Uint8Array>
    expect(lu.ok).toBe(true)
    expect(lu.ok && Buffer.from(lu.valeur).equals(gros)).toBe(true)
    expect(f.blocsEnvoyes).toBe(3)
    expect(await readdir(lectures)).toEqual([])
  })

  it('refuse un fichier qui a changé de taille entre le listage et sa lecture, au lieu de le lire coupé (lot 309)', async () => {
    const fiche = path.join(telephone, 'sessions', 'a.json')
    await writeFile(fiche, '{"nom":"ancien"}')
    const s = serveur()
    await s.activer(true)
    await appairer(s)
    const dossier = s.dossierSansFil()
    const canaux = gestionnairesTelephone(dossier, lectures)
    const lireFiche = () => canaux['telephone:lireOctets']({ chemin: 'sessions/a.json' })
    await canaux['telephone:lister'](undefined)
    await writeFile(fiche, '{"nom":"nouveau","notes":"ajoutées sur le téléphone"}')
    expect(await lireFiche()).toMatchObject({ ok: false, message: expect.stringMatching(/a changé de taille/) })
    await writeFile(fiche, '{}')
    expect(await lireFiche()).toMatchObject({ ok: false, message: expect.stringMatching(/a changé de taille/) })
    expect(await readdir(lectures)).toEqual([])
    // Listé de nouveau, il se lit entier : la liaison n'a pas souffert du refus.
    await canaux['telephone:lister'](undefined)
    const lu = (await lireFiche()) as Reponse<Uint8Array>
    expect(lu.ok && Buffer.from(lu.valeur).toString('utf8')).toBe('{}')
    // La copie de sécurité passe par la même lecture.
    const brut = (await dossier.listerTout()).find((x) => x.chemin === 'sessions/a.json')
    if (!brut) throw new Error('a.json non listé')
    await writeFile(fiche, '{"nom":"encore"}')
    const local = path.join(tmp, 'brut')
    await expect(dossier.lireBrut(brut, local)).rejects.toThrow(/a changé de taille/)
    expect(existsSync(local)).toBe(false)
  })

  it('lit un fichier d’un nombre entier de blocs, et un fichier vide', async () => {
    const plein = randomBytes(TAILLE_BLOC)
    await writeFile(path.join(telephone, 'sessions', 'plein.bin'), plein)
    await writeFile(path.join(telephone, 'sessions', 'vide.json'), '')
    const s = serveur()
    await s.activer(true)
    const { f } = await appairer(s)
    const canaux = gestionnairesTelephone(s.dossierSansFil(), lectures)
    await canaux['telephone:lister'](undefined)
    const lu = (await canaux['telephone:lireOctets']({ chemin: 'sessions/plein.bin' })) as Reponse<Uint8Array>
    expect(lu.ok && Buffer.from(lu.valeur).equals(plein)).toBe(true)
    expect(f.blocsEnvoyes).toBe(1)
    const vide = (await canaux['telephone:lireOctets']({ chemin: 'sessions/vide.json' })) as Reponse<Uint8Array>
    expect(vide.ok && vide.valeur.length).toBe(0)
  })

  it('une coupure en pleine lecture échoue sans rien laisser dans le dossier temporaire', async () => {
    await writeFile(path.join(telephone, 'sessions', 'capteurs.bin'), randomBytes(3 * TAILLE_BLOC))
    const s = serveur()
    await s.activer(true)
    await appairer(s, faux({ coupureApresBlocs: 1 }))
    const dossier = s.dossierSansFil()
    const canaux = gestionnairesTelephone(dossier, lectures)
    await canaux['telephone:lister'](undefined)
    const lu = await canaux['telephone:lireOctets']({ chemin: 'sessions/capteurs.bin' })
    expect(lu).toMatchObject({ ok: false, code: 'UNKNOWN' })
    expect(await readdir(lectures)).toEqual([])
    await quand(async () => (await dossier.etat()).etat === 'absent')
  })

  it('un téléphone muet est lâché après le délai d’une commande', async () => {
    const s = serveur({ delais: { commande: 200 } })
    await s.activer(true)
    const { liaison } = await appairer(s)
    // Le faux téléphone ne répond plus : il n'écoute plus ses messages.
    liaison.liaison.servir(() => undefined)
    await expect(s.dossierSansFil().lister()).rejects.toThrow(/délai/)
    await quand(async () => (await s.etat()).relies.length === 0)
  })

  it('ne lâche pas un téléphone lent pendant une commande plus longue que le délai d’un ping', async () => {
    // Délais réels courts (TLS et sockets s'accordent mal aux minuteries factices) : un ping toutes les 20 ms,
    // 250 ms pour y répondre (marge pour un poste chargé), et le téléphone met 600 ms à répondre à `lister`. Le ping
    // de fond ne part pas pendant la commande : seul son délai à elle (5 s) jugerait un téléphone muet.
    const departs: AvisDepart[] = []
    const s = serveur({ surDepart: (a) => departs.push(a), delais: { intervallePing: 20, ping: 250, commande: 5_000 } })
    await s.activer(true)
    await appairer(s, faux({ retarder: (c) => (c.type === 'lister' ? 600 : 0) }))
    const fichiers = await s.dossierSansFil().lister()
    expect(fichiers.map((f) => f.chemin)).toContain('sessions/a.gpx')
    expect(departs).toEqual([])
    expect((await s.etat()).relies).toHaveLength(1)
  })

  it('annonce le départ d’un téléphone avec sa raison et son heure, le garde pour la liste, l’oublie à son retour', async () => {
    const departs: AvisDepart[] = []
    const s = serveur({ surDepart: (a) => departs.push(a), delais: { commande: 200 } })
    await s.activer(true)
    const { f, liaison } = await appairer(s)
    const [{ id }] = await s.telephones()
    expect((await s.telephones())[0]).toMatchObject({ relie: true, partiLe: null, raisonDepart: null })

    // Tracker quitte l'écran du téléphone : le téléphone ferme la liaison.
    const avant = Date.now()
    liaison.fermer()
    await quand(() => departs.length === 1)
    expect(departs[0]).toMatchObject({ id, nom: "Téléphone d'essai", raison: 'ferme' })
    expect(departs[0].heure).toBeGreaterThanOrEqual(avant)
    expect((await s.telephones())[0]).toMatchObject({ relie: false, partiLe: departs[0].heure, raisonDepart: 'ferme' })

    // De retour, puis remplacé par une liaison plus récente du même téléphone : ce n'est pas un départ.
    const retour = await f.connecter()
    await quand(async () => (await s.telephones())[0].relie)
    expect((await s.telephones())[0]).toMatchObject({ partiLe: null, raisonDepart: null })
    const plusRecente = await f.connecter()
    await quand(async () => retour.liaison.fermee)
    expect(departs).toHaveLength(1)
    expect((await s.etat()).relies).toHaveLength(1)

    // Muet : lâché après le délai d'une commande.
    plusRecente.liaison.servir(() => undefined)
    await expect(s.dossierSansFil().lister()).rejects.toThrow(/délai/)
    await quand(() => departs.length === 2)
    expect(departs[1]).toMatchObject({ id, raison: 'silence' })
    expect((await s.telephones())[0]).toMatchObject({ relie: false, raisonDepart: 'silence' })

    // Sans-fil éteint, puis téléphone retiré.
    await s.activer(false)
    await s.activer(true)
    const encore = await f.connecter('127.0.0.1', (await s.etat()).port as number)
    await quand(async () => (await s.telephones())[0].relie)
    await s.activer(false)
    await quand(() => departs.length === 3)
    expect(departs[2]).toMatchObject({ raison: 'eteint' })
    await quand(() => encore.liaison.fermee)
    await s.activer(true)
    await f.connecter('127.0.0.1', (await s.etat()).port as number)
    await quand(async () => (await s.telephones())[0].relie)
    expect(await s.retirer(id)).toBe(true)
    await quand(() => departs.length === 4)
    expect(departs[3]).toMatchObject({ raison: 'retire' })
    expect(await s.telephones()).toEqual([])
  })

  it('classe la raison d’une fermeture', () => {
    expect(classerDepart("l'autre bout a fermé la liaison.")).toBe('ferme')
    expect(classerDepart('le téléphone ne répond plus.')).toBe('silence')
    expect(classerDepart('délai dépassé.')).toBe('silence')
    expect(classerDepart('téléphone retiré.')).toBe('retire')
    expect(classerDepart('sans-fil éteint.')).toBe('eteint')
    expect(classerDepart('remplacée par une liaison plus récente du même téléphone.')).toBe('remplace')
    expect(classerDepart('read ECONNRESET')).toBe('coupure')
    expect(classerDepart('liaison fermée.')).toBe('coupure')
  })

  it('prend le port suivant quand le premier est pris', async () => {
    const occupant = net.createServer()
    await new Promise<void>((fin) => occupant.listen({ host: '127.0.0.1', port: 0 }, () => fin()))
    const pris = (occupant.address() as net.AddressInfo).port
    try {
      const s = serveur({ port: pris })
      const etat = await s.activer(true)
      expect(etat.port).toBeGreaterThan(pris)
      expect(etat.port).toBeLessThan(pris + 10)
    } finally {
      await new Promise((fin) => occupant.close(fin))
    }
  })

  it('n’écoute nulle part sans adresse privée, et le dit', async () => {
    const s = serveur({ adresses: () => [] })
    expect(await s.activer(true)).toMatchObject({ actif: true, ecoute: false, port: null, erreur: expect.stringMatching(/réseau local/) })
    await expect(s.ouvrirAppairage()).rejects.toThrow(/réseau local/)
  })

  it('répond à la découverte par son port et l’identifiant de sonde, sans donner ni son identifiant ni son nom', async () => {
    const s = serveur({ portSonde: 0, hoteSonde: '127.0.0.1' })
    await s.activer(true)
    const portSonde = s.portDecouverte() as number
    expect(portSonde).toBeGreaterThan(0)
    const trouve = await sonder('127.0.0.1', portSonde, 2_000)
    expect(trouve).toMatchObject({ adresse: '127.0.0.1', port: (await s.etat()).port })
    const { f } = await appairer(s)
    // Le nom du PC ne part qu'au téléphone reconnu.
    expect(f.memoire?.nomPc).toBe('PC de test')
    // L'identifiant ne part que sous HMAC du nonce, que seul le téléphone appairé sait vérifier.
    expect(trouve?.identifiantSonde).not.toBe(f.memoire?.identifiantPc)
    const appaire = await sonder('127.0.0.1', portSonde, 2_000, randomBytes, f.memoire?.identifiantPc)
    expect(appaire).toMatchObject({ adresse: '127.0.0.1', port: (await s.etat()).port })
    expect(await sonder('127.0.0.1', portSonde, 500, randomBytes, '00'.repeat(16))).toBeNull()
  })

  it('répond trois fois par seconde au plus à une même adresse, sans priver les autres', async () => {
    const fige = Date.now()
    const s = serveur({ portSonde: 0, hoteSonde: '127.0.0.1', horloge: () => fige })
    await s.activer(true)
    const portSonde = s.portDecouverte() as number
    expect(await questionner(portSonde, '127.0.0.1', 6)).toHaveLength(3)
    expect(await questionner(portSonde, '127.0.0.2', 2)).toHaveLength(2)
    expect(await questionner(portSonde, '127.0.0.1', 1)).toHaveLength(0)
  })

  it('ne répond pas à une question de version 1, sans rien prendre au plafond de son adresse, et le note une fois par adresse', async () => {
    const fige = Date.now()
    const lignes: { message: string; essai?: string }[] = []
    const s = serveur({ portSonde: 0, hoteSonde: '127.0.0.1', horloge: () => fige, journal: (message, essai) => lignes.push({ message, essai }) })
    await s.activer(true)
    const portSonde = s.portDecouverte() as number
    const { f } = await appairer(s)
    const identifiantPc = f.memoire?.identifiantPc as string
    expect(await questionner(portSonde, '127.0.0.1', 5, questionVersion1)).toHaveLength(0)
    expect(await questionner(portSonde, '127.0.0.2', 2, questionVersion1)).toHaveLength(0)
    // Écartées avant le décompte : les trois réponses de la seconde restent à l'adresse.
    const recues = await questionner(portSonde, '127.0.0.1', 3)
    expect(recues).toHaveLength(3)
    for (const r of recues) {
      // Jamais l'identifiant du PC en clair : sa trace sous HMAC du nonce de la question, et rien après.
      expect(r.octets.toString('hex')).not.toContain(identifiantPc)
      expect(Buffer.from(r.identifiant).toString('hex')).toBe(Buffer.from(identifiantDeSonde(Buffer.from(identifiantPc, 'hex'), r.nonce)).toString('hex'))
      expect(r.octets[4]).toBe(2)
    }
    const notees = lignes.filter((l) => l.message.includes('autre version'))
    expect(notees.map((l) => l.essai)).toEqual([
      "découverte : question d'une autre version de l'application du téléphone, sans réponse (127.0.0.1)",
      "découverte : question d'une autre version de l'application du téléphone, sans réponse (127.0.0.2)",
    ])
    // L'adresse ne va qu'au texte du mode d'essai, pas au journal daté.
    for (const l of notees) expect(l.message).not.toMatch(/127\.0\.0/)
  })
})

describe('le Wi-Fi d’abord, sinon le câble', () => {
  it('lit et écrit le câble tant qu’aucun téléphone n’est relié, puis le Wi-Fi, sans jamais passer de l’un à l’autre', async () => {
    const s = serveur()
    await s.activer(true)
    // Le câble : un autre dossier, qui joue le téléphone branché.
    const stockageCable = path.join(tmp, 'cable')
    const racineCable = path.join(stockageCable, 'Documents', 'Tracker')
    await mkdir(path.join(racineCable, 'sessions'), { recursive: true })
    await writeFile(path.join(racineCable, 'cable.json'), '{}')
    await writeFile(path.join(racineCable, 'sessions', 'x.gpx'), '<gpx/>')
    const dossier = dossierSansFilPuisCable(s.dossierSansFil(), dossierLocal(stockageCable))
    expect(await dossier.etat()).toMatchObject({ etat: 'pret', canal: 'cable', ecriture: true })
    const parCable = await dossier.lister()
    expect(parCable.map((x) => x.chemin)).toEqual(['cable.json', 'sessions/x.gpx'])
    expect(await dossier.enregistrement()).toBe(false)
    const local = path.join(tmp, 'envoi')
    await writeFile(local, 'x')
    expect(await dossier.ecrire('sessions/b.gpx', local, 1)).toMatchObject({ chemin: 'sessions/b.gpx', taille: 1 })
    // Retrait par le câble : la fiche du dépôt d'abord, puis le fichier, dans la corbeille du téléphone branché.
    expect(await dossier.listerCorbeille()).toEqual([])
    await dossier.ecrire(`${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, local, 1)
    await dossier.mettreDeCote(parCable[1], `${DEPOT_TELEPHONE}/${DEPOT}/x.gpx`)
    expect(existsSync(path.join(racineCable, DEPOT_TELEPHONE, DEPOT, 'x.gpx'))).toBe(true)
    expect(await dossier.listerCorbeille()).toEqual([DEPOT])

    // Un téléphone relié par le Wi-Fi : lectures, écritures et retraits vont à lui, le câble n'est pas touché.
    const { liaison } = await appairer(s)
    expect(await dossier.etat()).toMatchObject({ etat: 'pret', canal: 'sansFil', ecriture: true, itineraires: true, enregistrement: false })
    const parWifi = await dossier.lister()
    expect(parWifi.map((x) => x.chemin)).toEqual(['index.json', 'sessions/a.gpx'])
    expect(await dossier.enregistrement()).toBe(false)
    expect(await dossier.ecrire('sessions/c.gpx', local, 1)).toMatchObject({ chemin: 'sessions/c.gpx', taille: 1 })
    expect(await dossier.listerCorbeille()).toEqual([])
    await dossier.ecrire(`${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, local, 1)
    await dossier.mettreDeCote(parWifi[1], `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx`)
    expect(existsSync(path.join(telephone, 'sessions', 'c.gpx'))).toBe(true)
    expect(existsSync(path.join(telephone, 'sessions', 'a.gpx'))).toBe(false)
    expect(existsSync(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'a.gpx'))).toBe(true)
    expect(existsSync(path.join(racineCable, 'sessions', 'c.gpx'))).toBe(false)
    // La copie de sécurité suit le même canal : tout le dossier du téléphone relié, rien du câble.
    const copies = path.join(tmp, 'copies')
    const memoire = path.join(tmp, 'memoire')
    await mkdir(memoire, { recursive: true })
    const copie = await copieSecurite({ memoire, telephone: dossier, copies })
    const copiees = (await readdir(copie, { recursive: true })).map((n) => String(n).replaceAll('\\', '/'))
    expect(copiees).toEqual(expect.arrayContaining([expect.stringMatching(/sessions\/c\.gpx$/), expect.stringMatching(new RegExp(`${DEPOT_TELEPHONE}/${DEPOT}/a\\.gpx$`))]))
    expect(copiees.some((n) => n.endsWith('cable.json'))).toBe(false)

    liaison.fermer()
    await quand(async () => (await dossier.etat()).canal === 'cable')
    expect(await dossierSansFilPuisCable(s.dossierSansFil(), dossierLocal(null)).etat()).toEqual({ etat: 'absent' })
  })
})

/** Le dossier sans fil d'un serveur activé, relié à un faux téléphone, listé par les canaux de la page. */
async function relieEtListe(options: Partial<ConstructorParameters<typeof FauxTelephone>[0]> = {}) {
  const s = serveur()
  await s.activer(true)
  const { f, liaison } = await appairer(s, faux(options))
  const dossier = s.dossierSansFil()
  const canaux = gestionnairesTelephone(dossier, lectures)
  const liste = (await canaux['telephone:lister'](undefined)) as Reponse<{ chemin: string }[]>
  if (!liste.ok) throw new Error('listage manqué')
  return { s, f, liaison, dossier, canaux, chemins: liste.valeur.map((x) => x.chemin) }
}

/** Un dépôt de la corbeille du téléphone, nommé comme le programme Windows les nomme (`trashDirName`). */
const DEPOT = '1764000000000-Sortie du matin'

/** Provisoires présents dans `sessions/` du téléphone. */
const provisoires = async () => (await readdir(path.join(telephone, 'sessions'))).filter(estTemporaire)

const texte = (s: string) => new TextEncoder().encode(s)

/** Un fichier local à envoyer. */
async function aEnvoyer(contenu: string): Promise<string> {
  const local = path.join(tmp, 'envoi')
  await writeFile(local, contenu)
  return local
}

describe('écriture sans fil', () => {
  it('écrit un fichier neuf, en remplace un, en met un à la corbeille du téléphone, sans laisser de provisoire', async () => {
    const { dossier, canaux } = await relieEtListe()
    expect(await dossier.etat()).toEqual({ etat: 'pret', nom: "Téléphone d'essai", canal: 'sansFil', ecriture: true, itineraires: true, enregistrement: false })
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'sessions/neuf.gpx', octets: texte('<gpx>neuf</gpx>') })).toMatchObject({
      ok: true,
      valeur: { chemin: 'sessions/neuf.gpx', taille: 15 },
    })
    expect(await readFile(path.join(telephone, 'sessions', 'neuf.gpx'), 'utf8')).toBe('<gpx>neuf</gpx>')
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'sessions/a.gpx', octets: texte('<gpx>remplacé</gpx>') })).toMatchObject({ ok: true })
    expect(await readFile(path.join(telephone, 'sessions', 'a.gpx'), 'utf8')).toBe('<gpx>remplacé</gpx>')
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'itineraires/r.json', octets: texte('{}') })).toMatchObject({ ok: true })
    // Le retrait : la fiche du dépôt d'abord, puis le déplacement, sous le même nom.
    expect(await canaux['telephone:listerCorbeille']({ dossier: DEPOT_TELEPHONE })).toEqual({ ok: true, valeur: [] })
    expect(await canaux['telephone:ecrireOctets']({ chemin: `${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, octets: texte('{}') })).toMatchObject({ ok: true })
    expect(await canaux['telephone:mettreDeCote']({ chemin: 'sessions/neuf.gpx', vers: `${DEPOT_TELEPHONE}/${DEPOT}/neuf.gpx` })).toEqual({ ok: true, valeur: null })
    expect(existsSync(path.join(telephone, 'sessions', 'neuf.gpx'))).toBe(false)
    expect(await readFile(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'neuf.gpx'), 'utf8')).toBe('<gpx>neuf</gpx>')
    expect(await canaux['telephone:listerCorbeille']({ dossier: DEPOT_TELEPHONE })).toEqual({ ok: true, valeur: [DEPOT] })
    expect(await provisoires()).toEqual([])
    expect(await readdir(lectures)).toEqual([])
    const relu = (await canaux['telephone:lister'](undefined)) as Reponse<{ chemin: string; taille: number }[]>
    expect(relu.ok && relu.valeur.map((x) => [x.chemin, x.taille])).toEqual([
      ['index.json', 15],
      ['itineraires/r.json', 2],
      ['sessions/a.gpx', 20],
    ])
  })

  it('termine au listage les échanges interrompus, comme le téléphone', async () => {
    await writeFile(path.join(telephone, 'sessions', 'c.gpx.tracker-tmp'), 'complet')
    await writeFile(path.join(telephone, 'sessions', 'a.gpx.tracker-tmp'), 'à moitié')
    await mkdir(path.join(telephone, 'reglages'))
    await writeFile(path.join(telephone, 'reglages', 'pc.json'), '{}')
    const { chemins } = await relieEtListe()
    expect(chemins).toEqual(['index.json', 'reglages/pc.json', 'sessions/a.gpx', 'sessions/c.gpx'])
    expect(await readFile(path.join(telephone, 'sessions', 'a.gpx'), 'utf8')).toBe('<gpx/>')
    expect(await readFile(path.join(telephone, 'sessions', 'c.gpx'), 'utf8')).toBe('complet')
    expect(await provisoires()).toEqual([])
  })

  it('écrit un gros fichier par blocs, à l’octet près, et un fichier vide', async () => {
    const gros = randomBytes(2 * TAILLE_BLOC + 12_345)
    const { f, canaux } = await relieEtListe()
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'sessions/capteurs.bin', octets: gros })).toMatchObject({ ok: true, valeur: { taille: gros.length } })
    expect((await readFile(path.join(telephone, 'sessions', 'capteurs.bin'))).equals(gros)).toBe(true)
    expect(f.blocsEcrits).toBe(3)
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'reglages/vide.json', octets: new Uint8Array(0) })).toMatchObject({ ok: true, valeur: { taille: 0 } })
    expect(await readFile(path.join(telephone, 'reglages', 'vide.json'), 'utf8')).toBe('')
    expect(f.blocsEcrits).toBe(4)
    expect(await provisoires()).toEqual([])
  })

  it('refuse un chemin hors de la liste blanche, une taille fausse et un dépôt sans fiche sans rien envoyer', async () => {
    const { f, dossier } = await relieEtListe()
    const local = await aEnvoyer('x')
    const a = { chemin: 'sessions/a.gpx', taille: 6, dateMs: 0 }
    const avant = f.commandesRecues
    await expect(dossier.ecrire('index.json', local, 1)).rejects.toMatchObject({ code: 'PERMISSION' })
    await expect(dossier.ecrire('sessions/../x.gpx', local, 1)).rejects.toMatchObject({ code: 'PERMISSION' })
    await expect(dossier.ecrire(`${DEPOT_TELEPHONE}/corbeille.json`, local, 1)).rejects.toMatchObject({ code: 'PERMISSION' })
    await expect(dossier.mettreDeCote({ ...a, chemin: 'reglages/pc.json' }, `${DEPOT_TELEPHONE}/${DEPOT}/pc.json`)).rejects.toMatchObject({ code: 'PERMISSION' })
    await expect(dossier.mettreDeCote(a, `${DEPOT_TELEPHONE}/${DEPOT}/autre.gpx`)).rejects.toMatchObject({ code: 'PERMISSION' })
    await expect(dossier.mettreDeCote(a, `${DEPOT_TELEPHONE}/pas-un-depot/a.gpx`)).rejects.toMatchObject({ code: 'PERMISSION' })
    // Un dépôt bien nommé mais dont la fiche n'a pas été écrite par ce dossier : refusé avant le téléphone.
    await expect(dossier.mettreDeCote(a, `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx`)).rejects.toMatchObject({ code: 'PERMISSION', message: expect.stringMatching(/depose\.json/) })
    await expect(dossier.ecrire('sessions/x.gpx', local, 5)).rejects.toThrow(/annoncés/)
    expect(f.commandesRecues).toBe(avant)
    expect(existsSync(path.join(telephone, 'sessions', 'x.gpx'))).toBe(false)
    expect(existsSync(path.join(telephone, 'sessions', 'a.gpx'))).toBe(true)
  })

  it('ne met à la corbeille ni un fichier changé depuis le listage, ni par-dessus une place prise, ni une fiche par-dessus une autre', async () => {
    const { dossier, canaux } = await relieEtListe()
    const local = await aEnvoyer('{}')
    await dossier.ecrire(`${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, local, 2)
    // Une seconde fiche dans le même dépôt : refusée par le téléphone, la première intacte.
    await expect(dossier.ecrire(`${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, await aEnvoyer('[]'), 2)).rejects.toThrow(/déjà pris/)
    expect(await readFile(path.join(telephone, DEPOT_TELEPHONE, DEPOT, FICHIER_DEPOT), 'utf8')).toBe('{}')
    // Changé depuis le listage : refusé, l'original intact.
    const liste = (await canaux['telephone:lister'](undefined)) as Reponse<{ chemin: string; taille: number; dateMs: number }[]>
    const a = liste.ok ? liste.valeur.find((x) => x.chemin === 'sessions/a.gpx') : undefined
    if (!a) throw new Error('a.gpx non listé')
    await expect(dossier.mettreDeCote({ ...a, taille: a.taille + 1 }, `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx`)).rejects.toThrow(/a changé/)
    // Place prise : refusée.
    await writeFile(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'a.gpx'), 'autre')
    await expect(dossier.mettreDeCote(a, `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx`)).rejects.toThrow(/déjà pris/)
    expect(await readFile(path.join(telephone, 'sessions', 'a.gpx'), 'utf8')).toBe('<gpx/>')
    expect(await readFile(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'a.gpx'), 'utf8')).toBe('autre')
    // Un fichier qui n'est plus là : sans effet.
    await dossier.mettreDeCote({ chemin: 'sessions/parti.gpx', taille: 1, dateMs: 0 }, `${DEPOT_TELEPHONE}/${DEPOT}/parti.gpx`)
  })

  it.each(CAS_MISE_DE_COTE)('mise de côté, comme par le câble : $nom', async (cas) => {
    const { dossier } = await relieEtListe()
    await jouerMiseDeCote(cas, dossier, telephone, path.join(tmp, 'envoi'), true)
  })

  it('liste tout le dossier, provisoires et corbeille compris, et relit un fichier brut du dernier listage complet', async () => {
    await mkdir(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'profond'), { recursive: true })
    await writeFile(path.join(telephone, DEPOT_TELEPHONE, DEPOT, 'profond', 'z.gpx'), 'zz')
    await writeFile(path.join(telephone, 'sessions', 'c.gpx.tracker-tmp'), 'complet')
    const { dossier } = await relieEtListe()
    const tout = await dossier.listerTout()
    // Remis en ordre comme pour `lister` : le remplacement interrompu reprend son nom, la création interrompue part.
    expect(tout.map((f) => [f.chemin, f.ordinaire])).toEqual([
      [`${DEPOT_TELEPHONE}/${DEPOT}/profond/z.gpx`, true],
      ['index.json', true],
      ['sessions/a.gpx', true],
      ['sessions/c.gpx', true],
    ])
    const local = path.join(tmp, 'brut')
    await dossier.lireBrut(tout[0], local)
    expect(await readFile(local, 'utf8')).toBe('zz')
    await expect(dossier.lireBrut({ chemin: 'sessions/inconnu.gpx', taille: 1, dateMs: 0 }, local)).rejects.toThrow(/listage complet/)
  })

  it('une coupure en pleine écriture laisse l’original intact et aucun provisoire', async () => {
    const { canaux, liaison, dossier } = await relieEtListe({ coupureApresEcritures: 1 })
    const ecrit = await canaux['telephone:ecrireOctets']({ chemin: 'sessions/a.gpx', octets: randomBytes(3 * TAILLE_BLOC) })
    expect(ecrit).toMatchObject({ ok: false, code: 'UNKNOWN' })
    await liaison.fermee
    expect(await readFile(path.join(telephone, 'sessions', 'a.gpx'), 'utf8')).toBe('<gpx/>')
    expect(await provisoires()).toEqual([])
    expect(await readdir(lectures)).toEqual([])
    await quand(async () => (await dossier.etat()).etat === 'absent')
  })

  it('un téléphone qui enregistre refuse d’être modifié, et le PC ne lui envoie rien', async () => {
    const { s, f, dossier, canaux } = await relieEtListe({ enregistre: true })
    expect(await dossier.etat()).toEqual({ etat: 'pret', nom: "Téléphone d'essai", canal: 'sansFil', ecriture: false, itineraires: true, enregistrement: true })
    expect(await canaux['telephone:enregistrement'](undefined)).toEqual({ ok: true, valeur: true })
    // Même commandé, le téléphone refuse, avec la phrase que la page reconnaît.
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'sessions/c.gpx', octets: texte('x') })).toMatchObject({ ok: false, code: 'PERMISSION', message: MESSAGE_ENREGISTREMENT })
    f.enregistre = false
    expect(await canaux['telephone:ecrireOctets']({ chemin: `${DEPOT_TELEPHONE}/${DEPOT}/${FICHIER_DEPOT}`, octets: texte('{}') })).toMatchObject({ ok: true })
    f.enregistre = true
    expect(await canaux['telephone:mettreDeCote']({ chemin: 'sessions/a.gpx', vers: `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx` })).toMatchObject({ ok: false, code: 'PERMISSION', message: MESSAGE_ENREGISTREMENT })
    expect(existsSync(path.join(telephone, 'sessions', 'a.gpx'))).toBe(true)
    expect(existsSync(path.join(telephone, 'sessions', 'c.gpx'))).toBe(false)
    expect(await provisoires()).toEqual([])
    // Par le dossier de la page, le refus vient de l'état relu au listage, sans commande d'écriture.
    const mixte = dossierSansFilPuisCable(s.dossierSansFil(), dossierLocal(null))
    const liste = await mixte.lister()
    expect(await mixte.enregistrement()).toBe(true)
    const avant = f.commandesRecues
    await expect(mixte.ecrire('sessions/c.gpx', await aEnvoyer('x'), 1)).rejects.toMatchObject({ code: 'PERMISSION', message: MESSAGE_ENREGISTREMENT })
    await expect(mixte.mettreDeCote(liste[1], `${DEPOT_TELEPHONE}/${DEPOT}/a.gpx`)).rejects.toMatchObject({ code: 'PERMISSION', message: MESSAGE_ENREGISTREMENT })
    expect(f.commandesRecues).toBe(avant)
    f.enregistre = false
    expect(await dossier.etat()).toMatchObject({ ecriture: true, enregistrement: false })
  })

  it('refuse une confirmation fausse du téléphone', async () => {
    const falsifier = (c: Commande): Message | undefined => (c.type === 'valider' ? { type: 'ecrit', id: c.id, chemin: c.chemin, taille: c.taille + 1, dateMs: 0 } : undefined)
    const { canaux } = await relieEtListe({ falsifier })
    expect(await canaux['telephone:ecrireOctets']({ chemin: 'sessions/c.gpx', octets: texte('x') })).toMatchObject({ ok: false, message: expect.stringMatching(/mal confirmée/) })
  })
})

/**
 * Un PC hostile : un serveur TLS qui reconnaît le faux téléphone par son jeton, puis lui envoie les trames voulues
 * et lit ses réponses une à une.
 */
async function pcHostile() {
  const c = fabriquerCertificat()
  const serveurTls = tls.createServer({ cert: c.certificat, key: c.cle })
  const arrivee = new Promise<Liaison>((resoudre) => serveurTls.once('secureConnection', (socket) => resoudre(new Liaison(socket))))
  await new Promise<void>((fin) => serveurTls.listen(0, '127.0.0.1', () => fin()))
  const port = (serveurTls.address() as net.AddressInfo).port
  const identifiantPc = '0'.repeat(32)
  const f = faux({ memoire: { jeton: 'a'.repeat(64), empreinte: enHex(c.empreinte), identifiantPc, nomPc: 'PC hostile', adresse: '127.0.0.1', port } })
  const connexion = f.connecter()
  const liaison = await arrivee
  expect(await liaison.prochain(5_000)).toMatchObject({ type: 'bonjour', capacites: ['ecriture'] })
  liaison.envoyer({ type: 'bienvenue', identifiantPc, nomPc: 'PC hostile' })
  liaison.elargir()
  const cote = await connexion
  const commander = (commande: Commande) => {
    liaison.envoyer(commande)
    return liaison.prochain(5_000)
  }
  const fermer = () => {
    liaison.fermer()
    serveurTls.close()
  }
  return { f, cote, commander, fermer }
}

describe('le faux téléphone, comme le greffon', () => {
  it('refuse une taille fausse et un bloc hors d’ordre, et efface le provisoire à la coupure', async () => {
    const { cote, commander, fermer } = await pcHostile()
    try {
      const fait = (id: number) => ({ type: 'fait', id })
      // Trois octets écrits sur cinq annoncés : `valider` échoue, le provisoire est effacé.
      expect(await commander({ type: 'ecrire', id: 1, chemin: 'sessions/a.gpx', debut: 0, taille: 5, octets: texte('abc') })).toEqual(fait(1))
      expect(await provisoires()).toEqual(['a.gpx.tracker-tmp', 'b.gpx.tracker-new'])
      expect(await commander({ type: 'valider', id: 2, chemin: 'sessions/a.gpx', taille: 5 })).toMatchObject({ type: 'erreur', id: 2 })
      // Un bloc qui ne commence pas où le précédent finit.
      expect(await commander({ type: 'ecrire', id: 3, chemin: 'sessions/a.gpx', debut: 0, taille: 6, octets: texte('abc') })).toEqual(fait(3))
      expect(await commander({ type: 'ecrire', id: 4, chemin: 'sessions/a.gpx', debut: 4, taille: 6, octets: texte('ef') })).toMatchObject({ type: 'erreur', id: 4 })
      expect(await commander({ type: 'valider', id: 5, chemin: 'sessions/a.gpx', taille: 6 })).toMatchObject({ type: 'erreur', id: 5 })
      expect(await readFile(path.join(telephone, 'sessions', 'a.gpx'), 'utf8')).toBe('<gpx/>')
      // Une écriture en cours : le listage l'épargne et ne la montre pas, la coupure l'efface.
      expect(await commander({ type: 'ecrire', id: 6, chemin: 'sessions/neuf.gpx', debut: 0, taille: 6, octets: texte('abc') })).toEqual(fait(6))
      const liste = await commander({ type: 'lister', id: 7 })
      expect(liste.type === 'liste' && liste.fichiers.map((x) => x.chemin)).toEqual(['index.json', 'sessions/a.gpx'])
      expect(await provisoires()).toEqual(['neuf.gpx.tracker-new'])
    } finally {
      fermer()
    }
    await cote.fermee
    expect(await provisoires()).toEqual([])
    expect(existsSync(path.join(telephone, 'sessions', 'neuf.gpx'))).toBe(false)
  })
})

describe('mode d’essai du sans-fil', () => {
  it('ne lit rien hors du mode d’essai, et ne dit rien sans variable du sans-fil', () => {
    const lignes: string[] = []
    expect(essaiSansFilDepuisEnvironnement({ TRACKER_BANC_SANSFIL_ACTIF: '1' }, (l) => lignes.push(l))).toBeNull()
    const neutre = essaiSansFilDepuisEnvironnement({ TRACKER_BANC: '1' }, (l) => lignes.push(l))
    expect(neutre).toMatchObject({ port: 0, portSonde: null, hoteSonde: '127.0.0.1', nomPc: NOM_PC_ESSAI, dossier: null, actif: false })
    expect(neutre?.adresses?.()).toEqual([{ adresse: '127.0.0.1', masque: '255.0.0.0' }])
    expect(lignes).toEqual([])
  })

  it('lit le port, la découverte, la fenêtre, le profil et l’allumage, et ignore une valeur illisible en le disant', () => {
    const lignes: string[] = []
    const essai = essaiSansFilDepuisEnvironnement(
      { TRACKER_BANC: '1', TRACKER_BANC_SANSFIL_ACTIF: '1', TRACKER_BANC_SANSFIL_PORT: '48300', TRACKER_BANC_SANSFIL_SONDE: 'x', TRACKER_BANC_SANSFIL_FENETRE_MS: '5000', TRACKER_BANC_SANSFIL_PROFIL: 'secrets' },
      (l) => lignes.push(l),
    )
    expect(essai).toMatchObject({ port: 48300, portSonde: null, dureeFenetreMs: 5000, dossier: path.resolve('secrets'), actif: true })
    expect(lignes).toEqual(['TRACKER_BANC_SANSFIL_SONDE illisible, ignorée : x', "sans-fil d'essai : 127.0.0.1, port 48300, découverte aucune, fenêtre 5000 ms, activé, pare-feu ouvert, autorisation accordee"])
  })
})
