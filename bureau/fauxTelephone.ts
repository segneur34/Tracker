// Un faux téléphone, en Node, qui joue celui de la liaison sans fil : découverte UDP, TLS à empreinte fixée,
// appairage par le code (échange SPAKE2), jeton, puis réponses aux commandes du PC depuis un dossier du disque qui joue
// le dossier mémoire du téléphone (`Documents/Tracker`). Pour les tests et le banc ; il fait ce que fait le greffon du
// téléphone (`ComputerLinkCommands.java`), dans le même ordre, et ne joue que le téléphone à jour :
// - il annonce la capacité « ecriture » ; `lister` remet d'abord en ordre la racine et les `DOSSIERS_LISTES` (un
//   `.tracker-new` resté seul est effacé, un `.tracker-tmp` à côté de son original est effacé, seul il reprend le nom
//   de l'original), puis rend leurs fichiers admis ; `listerTout` fait la même remise en ordre, puis rend tout le
//   dossier, à toute profondeur, sous les noms réels ;
// - il écrit comme le greffon : provisoire `.tracker-new` pour une création, `.tracker-tmp` pour un remplacement,
//   blocs dans l'ordre, `valider` qui relit la taille puis retire l'original et renomme, provisoire effacé sur toute
//   erreur et à la fermeture de la liaison ; la fiche d'un dépôt (`corbeille/<dossier>/depose.json`) jamais par-dessus
//   un fichier ;
// - `deplacer` met un fichier de `sessions/` ou d'`itineraires/` dans la corbeille (`corbeille/<dossier>/<même nom>`),
//   sans effet s'il n'est plus là, refusé s'il a changé depuis le listage ou si la place est prise, le remplacement
//   interrompu laissé à côté effacé d'abord ; `listerCorbeille` rend les sous-dossiers de la corbeille ;
// - il refuse (`PERMISSION`, la phrase de `enregistrementEnCours`) d'écrire et de déplacer quand il tient un service de
//   premier plan (`enregistre`), et le dit dans `pong`. Il n'efface jamais un fichier de l'utilisateur.
// Comme le téléphone, il s'arrête (`RefusPc`, raison `version`) sur un `defi` sans `partB`, et ne garde le jeton
// qu'une fois la confirmation du PC vérifiée.

import { randomBytes } from 'node:crypto'
import dgram from 'node:dgram'
import type { FileHandle } from 'node:fs/promises'
import { lstat, mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import tls from 'node:tls'
import type { Alea } from './appairage'
import { TAILLE_NONCE, depuisHex, egalATempsConstant, enHex } from './appairage'
import { empreinteCertificat } from './certificat'
import { ErreurDisque, SUFFIXE_NEUF, SUFFIXE_REMPLACEMENT, codeDe } from './disque'
import { Liaison } from './sansFil'
import { TAILLE_NONCE_SONDE, decoderReponse, encoderQuestion, identifiantDeSonde } from './sonde'
import { commencerAppairage, confirmationValide, conclure } from './spake2'
import type { FichierBrut, FichierTelephone } from './telephone'
import {
  DEPOT_TELEPHONE,
  DOSSIERS_LISTES,
  changeDepuisListage,
  cheminEcrivable,
  cheminRefuse,
  corbeillePrise,
  destinationCorbeilleAdmise,
  enregistrementEnCours,
  ficheDepot,
  fichiersAdmis,
} from './telephone'
import type { Capacite, Commande, CommandeDeplacer, CommandeEcrire, CommandeValider, Message, RaisonRefus } from './trames'
import { CAPACITE_ECRITURE, CAPACITE_SPAKE2, MESSAGE_MAX, PROTOCOLE_SANS_FIL, TAILLE_PART_SPAKE2, TAILLE_PREUVE, cheminLisible } from './trames'

/** Ce que le téléphone garde après l'appairage (le vrai : dans ses préférences privées). */
export type MemoireFaux = {
  /** Jeton reçu, en hexadécimal. */
  jeton: string
  /** Empreinte du certificat du PC fixée à l'appairage, en hexadécimal. */
  empreinte: string
  identifiantPc: string
  nomPc: string
  /** Dernière adresse et dernier port connus du PC. */
  adresse: string
  port: number
}

/** Le PC a refusé la liaison. */
export class RefusPc extends Error {
  raison: RaisonRefus
  constructor(raison: RaisonRefus) {
    super(`Refus du PC : ${raison}.`)
    this.name = 'RefusPc'
    this.raison = raison
  }
}

export type OptionsFauxTelephone = {
  /**
   * Dossier qui joue `Documents/Tracker` du téléphone ; modifié seulement par les commandes du PC (écriture,
   * déplacement) et par le listage qui termine les échanges interrompus.
   */
  dossier: string
  nom?: string
  /** Appairage déjà fait. */
  memoire?: MemoireFaux | null
  /** Coupe la liaison au lieu d'envoyer le bloc qui suit ce nombre de blocs envoyés. */
  coupureApresBlocs?: number | null
  /**
   * Coupe la liaison au lieu d'écrire le bloc `ecrire` qui suit ce nombre de blocs écrits (depuis la création) ; le
   * provisoire est alors effacé, l'original intact, comme sur le téléphone.
   */
  coupureApresEcritures?: number | null
  /** Le téléphone tient un service de premier plan dès le départ (`enregistre` le change ensuite). */
  enregistre?: boolean
  /** Délai d'attente de chaque réponse du PC, en millisecondes. */
  delaiMs?: number
  alea?: Alea
  /**
   * Téléphone bogué ou hostile : réponse envoyée à la place de la vraie quand elle rend un message (`undefined` : la
   * vraie réponse part).
   */
  falsifier?: (commande: Commande) => Message | undefined
  /**
   * Téléphone lent : délai, en millisecondes, avant de traiter la commande (0 ou absent : aucun). Les commandes restent
   * servies une à une, dans leur ordre d'arrivée : celles qui suivent attendent.
   */
  retarder?: (commande: Commande) => number
}

/** Une liaison du faux téléphone, qui répond aux commandes du PC jusqu'à sa fermeture. */
export type LiaisonFaux = {
  liaison: Liaison
  /** Raison de la fermeture, quand elle arrive. */
  fermee: Promise<string>
  fermer(): void
}

/**
 * Un PC trouvé par la découverte : l'adresse est celle d'où vient la réponse, `identifiantSonde` l'identifiant de
 * sonde lu dans la réponse (`identifiantDeSonde`), jamais l'identifiant du PC.
 */
export type PcTrouve = { adresse: string; port: number; identifiantSonde: string }

/**
 * Diffuse une question de découverte vers `hote:port` (adresse de diffusion, ou celle du PC), et rend la première
 * réponse à son nonce, `null` après `delaiMs`. `pcAttendu` (identifiant du PC appairé, en hexadécimal) écarte toute
 * réponse dont l'identifiant de sonde n'est pas le sien, comme le fait le téléphone appairé.
 */
export function sonder(hote: string, port: number, delaiMs = 3_000, alea: Alea = randomBytes, pcAttendu?: string): Promise<PcTrouve | null> {
  return new Promise((resoudre) => {
    const nonce = alea(TAILLE_NONCE_SONDE)
    const attendu = pcAttendu !== undefined ? identifiantDeSonde(Buffer.from(pcAttendu, 'hex'), nonce) : null
    const socket = dgram.createSocket('udp4')
    let fini = false
    const finir = (pc: PcTrouve | null) => {
      if (fini) return
      fini = true
      clearTimeout(minuteur)
      socket.close()
      resoudre(pc)
    }
    const minuteur = setTimeout(() => finir(null), delaiMs)
    socket.on('error', () => finir(null))
    socket.on('message', (paquet, source) => {
      const r = decoderReponse(paquet)
      if (!r || !egalATempsConstant(r.nonce, nonce)) return
      if (attendu !== null && !egalATempsConstant(r.identifiant, attendu)) return
      finir({ adresse: source.address, port: r.port, identifiantSonde: enHex(r.identifiant) })
    })
    socket.bind(0, () => {
      socket.setBroadcast(true)
      socket.send(encoderQuestion(nonce), port, hote)
    })
  })
}

function ouvrirTls(hote: string, port: number, delaiMs: number): Promise<tls.TLSSocket> {
  return new Promise((resoudre, rejeter) => {
    // Pas de chaîne de confiance : l'empreinte du certificat est vérifiée ensuite, à l'appairage puis à chaque liaison.
    const socket = tls.connect({ host: hote, port, rejectUnauthorized: false, minVersion: 'TLSv1.2' })
    const minuteur = setTimeout(() => {
      socket.destroy()
      rejeter(new Error('Le PC ne répond pas (délai dépassé).'))
    }, delaiMs)
    const echec = (e: Error) => {
      clearTimeout(minuteur)
      rejeter(e)
    }
    socket.once('error', echec)
    socket.once('secureConnect', () => {
      clearTimeout(minuteur)
      socket.off('error', echec)
      resoudre(socket)
    })
  })
}

/** Provisoire d'une écriture du greffon : `.tracker-tmp` pour un remplacement, `.tracker-new` pour une création. */
const provisoireDe = (cible: string, remplace: boolean): string => cible + (remplace ? SUFFIXE_REMPLACEMENT : SUFFIXE_NEUF)

/** Une écriture en cours sur une liaison : le fichier `chemin`, posé sous `provisoire` jusqu'à `valider`. */
type Ecriture = { chemin: string; taille: number; cible: string; provisoire: string; remplace: boolean; poignee: FileHandle; ecrits: number }

/** Ce qu'une liaison garde entre deux commandes : son écriture en cours, une seule à la fois. */
type EtatLiaison = { ecriture: Ecriture | null }

/** Vrai si `absolu` est un fichier, faux s'il n'existe pas ; lève si c'est un dossier. */
async function estFichier(absolu: string, chemin: string): Promise<boolean> {
  try {
    if (!(await stat(absolu)).isFile()) throw new ErreurDisque('PERMISSION', `« ${chemin} » n'est pas un fichier sur le téléphone.`)
    return true
  } catch (e) {
    if (codeDe(e) === 'NOT_FOUND') return false
    throw e
  }
}

/** Vrai si quelque chose porte ce nom, fichier ou dossier. */
async function existe(absolu: string): Promise<boolean> {
  try {
    await lstat(absolu)
    return true
  } catch (e) {
    if (codeDe(e) === 'NOT_FOUND') return false
    throw e
  }
}

/** Efface un fichier ; sans effet s'il n'existe pas. */
async function effacerSiPresent(absolu: string): Promise<void> {
  try {
    await unlink(absolu)
  } catch (e) {
    if (codeDe(e) !== 'NOT_FOUND') throw e
  }
}

/** Commandes qu'un téléphone relié reçoit ; tout autre type ferme la liaison. */
const COMMANDES = new Set<string>(['ping', 'lister', 'lire', 'listerTout', 'ecrire', 'valider', 'deplacer', 'listerCorbeille'])

/** Le faux téléphone. */
export class FauxTelephone {
  /** Appairage gardé, `null` tant qu'il n'est pas fait. */
  memoire: MemoireFaux | null
  /** Vrai quand le téléphone tient un service de premier plan : il refuse alors d'écrire et de déplacer. */
  enregistre: boolean
  /** Blocs envoyés depuis sa création, sans ceux, vides, demandés au-delà de la fin d'un fichier. */
  blocsEnvoyes = 0
  /** Blocs `ecrire` écrits depuis sa création. */
  blocsEcrits = 0
  /** Commandes reçues depuis sa création. */
  commandesRecues = 0
  /** Ce que le dernier `ping` a dit d'une synchronisation en cours ; `null` s'il n'en disait rien, ou sans `ping`. */
  synchro: boolean | null = null
  private readonly dossier: string
  private readonly nom: string
  private readonly coupureApresBlocs: number | null
  private readonly coupureApresEcritures: number | null
  private readonly delaiMs: number
  private readonly alea: Alea
  private readonly falsifier: ((commande: Commande) => Message | undefined) | undefined
  private readonly retarder: ((commande: Commande) => number) | undefined
  /** Provisoires des écritures en cours, toutes liaisons comprises : le listage n'y touche pas. */
  private readonly enCours = new Set<string>()

  constructor(options: OptionsFauxTelephone) {
    this.falsifier = options.falsifier
    this.retarder = options.retarder
    this.dossier = path.resolve(options.dossier)
    this.nom = options.nom ?? "Téléphone d'essai"
    this.memoire = options.memoire ?? null
    this.coupureApresBlocs = options.coupureApresBlocs ?? null
    this.coupureApresEcritures = options.coupureApresEcritures ?? null
    this.enregistre = options.enregistre ?? false
    this.delaiMs = options.delaiMs ?? 10_000
    this.alea = options.alea ?? randomBytes
  }

  /**
   * Appaire le téléphone au PC par le code affiché (échange SPAKE2, `spake2.ts`), puis répond à ses commandes. Lève
   * `RefusPc` sur un refus, et sur un `defi` sans `partB` (raison `version`).
   */
  async appairer(hote: string, port: number, code: string): Promise<LiaisonFaux> {
    const liaison = new Liaison(await ouvrirTls(hote, port, this.delaiMs))
    try {
      const der = liaison.certificatDistant()
      if (!der) throw new Error('Le PC ne présente aucun certificat.')
      // L'empreinte vue est l'identité du PC dans l'échange : un relais, qui présente un autre certificat, échoue.
      const empreinte = empreinteCertificat(der)
      const nonceTelephone = enHex(this.alea(TAILLE_NONCE))
      // x neuf à chaque appairage : un état SPAKE2 ne sert qu'une fois.
      const etat = commencerAppairage('A', code, empreinte, this.alea)
      const capacites: Capacite[] = [CAPACITE_ECRITURE, CAPACITE_SPAKE2]
      liaison.envoyer({ type: 'appairer', version: PROTOCOLE_SANS_FIL, nom: this.nom, nonceTelephone, partA: enHex(etat.part), capacites })
      const defi = this.attendu(await liaison.prochain(this.delaiMs), 'defi')
      // Un PC d'avant l'échange SPAKE2 : rien n'est prouvé, jamais de retour à l'ancien échange.
      if (defi.partB === undefined) throw new RefusPc('version')
      const cles = conclure(etat, depuisHex(defi.partB, TAILLE_PART_SPAKE2) as Uint8Array)
      liaison.envoyer({ type: 'preuve', preuve: enHex(cles.confirmationEnvoyee) })
      const appaire = this.attendu(await liaison.prochain(this.delaiMs), 'appaire')
      // Le jeton n'est gardé qu'une fois cB vérifiée : sans elle, ce PC ne connaît pas le code.
      if (!confirmationValide(cles, depuisHex(appaire.preuve, TAILLE_PREUVE) ?? new Uint8Array(0))) {
        throw new Error('Confirmation du PC fausse : appairage abandonné.')
      }
      this.memoire = { jeton: appaire.jeton, empreinte: enHex(empreinte), identifiantPc: appaire.identifiantPc, nomPc: appaire.nomPc, adresse: hote, port }
      return this.servir(liaison)
    } catch (e) {
      liaison.fermer((e as Error).message)
      throw e
    }
  }

  /** Se présente au PC appairé par son jeton, puis répond à ses commandes. Lève `RefusPc` sur un refus. */
  async connecter(hote?: string, port?: number): Promise<LiaisonFaux> {
    const memoire = this.memoire
    if (!memoire) throw new Error('Téléphone pas encore appairé.')
    const liaison = new Liaison(await ouvrirTls(hote ?? memoire.adresse, port ?? memoire.port, this.delaiMs))
    try {
      const der = liaison.certificatDistant()
      if (!der || enHex(empreinteCertificat(der)) !== memoire.empreinte) throw new Error('Certificat du PC inconnu : liaison refusée.')
      liaison.envoyer({ type: 'bonjour', version: PROTOCOLE_SANS_FIL, nom: this.nom, jeton: memoire.jeton, capacites: [CAPACITE_ECRITURE] })
      const bienvenue = this.attendu(await liaison.prochain(this.delaiMs), 'bienvenue')
      if (bienvenue.identifiantPc !== memoire.identifiantPc) throw new Error('Ce n’est pas le PC appairé.')
      memoire.adresse = hote ?? memoire.adresse
      memoire.port = port ?? memoire.port
      return this.servir(liaison)
    } catch (e) {
      liaison.fermer((e as Error).message)
      throw e
    }
  }

  private attendu<T extends Message['type']>(m: Message, type: T): Extract<Message, { type: T }> {
    if (m.type === 'refus') throw new RefusPc(m.raison)
    if (m.type !== type) throw new Error(`Message inattendu du PC : « ${m.type} » au lieu de « ${type} ».`)
    return m as Extract<Message, { type: T }>
  }

  private servir(liaison: Liaison): LiaisonFaux {
    let suite: Promise<void> = Promise.resolve()
    const etat: EtatLiaison = { ecriture: null }
    // Le PC reconnu peut envoyer des trames à corps (`ecrire`) : limites larges.
    liaison.elargir()
    // Les réponses partent dans l'ordre des commandes, comme celles du vrai téléphone.
    liaison.servir((m) => {
      suite = suite.then(() => this.repondre(liaison, etat, m)).catch((e) => liaison.fermer((e as Error).message))
    })
    // La liaison coupée efface le provisoire de l'écriture en cours, après la commande en train d'être traitée ;
    // `fermee` ne se résout qu'ensuite.
    const fermee = new Promise<string>((fin) =>
      liaison.surFermeture((raison) => {
        suite = suite.then(() => this.abandonner(etat)).then(() => fin(raison))
      }),
    )
    return { liaison, fermee, fermer: () => liaison.fermer('fermée par le téléphone.') }
  }

  private async repondre(liaison: Liaison, etat: EtatLiaison, m: Message): Promise<void> {
    if (liaison.fermee) return
    if (!COMMANDES.has(m.type)) {
      liaison.fermer(`message inattendu du PC (« ${m.type} »).`)
      return
    }
    const c = m as Commande
    this.commandesRecues++
    // Dans la chaîne `suite` : la commande suivante attend la fin de celle-ci, comme sur le vrai téléphone.
    const attente = this.retarder?.(c) ?? 0
    if (attente > 0) {
      await new Promise((fin) => setTimeout(fin, attente))
      if (liaison.fermee) return
    }
    const fausse = this.falsifier?.(c)
    if (fausse) return liaison.envoyer(fausse)
    if (c.type === 'ping') {
      this.synchro = c.synchro ?? null
      return liaison.envoyer({ type: 'pong', id: c.id, enregistre: this.enregistre })
    }
    try {
      switch (c.type) {
        case 'lister':
          return liaison.envoyer({ type: 'liste', id: c.id, fichiers: await this.lister() })
        case 'listerTout':
          return liaison.envoyer({ type: 'listeTout', id: c.id, fichiers: await this.listerTout() })
        case 'lire': {
          const octets = await this.lireBloc(c.chemin, c.debut, c.longueur)
          if (liaison.fermee) return
          if (octets.length > 0 && this.coupureApresBlocs !== null && this.blocsEnvoyes >= this.coupureApresBlocs) {
            liaison.fermer("coupure d'essai.")
            return
          }
          liaison.envoyer({ type: 'bloc', id: c.id, debut: c.debut, octets })
          if (octets.length > 0) this.blocsEnvoyes++
          return
        }
        case 'ecrire':
          if (this.coupureApresEcritures !== null && this.blocsEcrits >= this.coupureApresEcritures) {
            liaison.fermer("coupure d'essai.")
            return
          }
          await this.ecrireBloc(etat, c)
          if (liaison.fermee) return
          return liaison.envoyer({ type: 'fait', id: c.id })
        case 'valider': {
          const fichier = await this.valider(etat, c)
          if (liaison.fermee) return
          return liaison.envoyer({ type: 'ecrit', id: c.id, ...fichier })
        }
        case 'deplacer':
          await this.deplacer(etat, c)
          if (liaison.fermee) return
          return liaison.envoyer({ type: 'fait', id: c.id })
        case 'listerCorbeille':
          return liaison.envoyer({ type: 'listeCorbeille', id: c.id, dossiers: await this.listerCorbeille() })
      }
    } catch (e) {
      if (liaison.fermee) return
      liaison.envoyer({ type: 'erreur', id: c.id, code: codeDe(e), message: ((e as Error).message ?? '').slice(0, MESSAGE_MAX) })
    }
  }

  // ---------- écriture et déplacement, comme le greffon ----------

  /** Le fichier du dossier d'un chemin relatif déjà admis. */
  private absolu(chemin: string): string {
    return path.join(this.dossier, ...chemin.split('/'))
  }

  /** Abandonne l'écriture en cours de la liaison : provisoire fermé et effacé, l'original intact. */
  private async abandonner(etat: EtatLiaison): Promise<void> {
    const w = etat.ecriture
    if (!w) return
    etat.ecriture = null
    await w.poignee.close().catch(() => undefined)
    await unlink(w.provisoire).catch(() => undefined)
    this.enCours.delete(w.provisoire)
  }

  /**
   * Un bloc `ecrire` : le premier (début 0) abandonne l'écriture en cours et ouvre le provisoire, chacun des suivants
   * commence où le précédent finit, pour le même chemin et la même taille. Toute erreur efface le provisoire. La fiche
   * d'un dépôt ne s'écrit jamais par-dessus un fichier.
   */
  private async ecrireBloc(etat: EtatLiaison, m: CommandeEcrire): Promise<void> {
    if (this.enregistre) {
      await this.abandonner(etat)
      throw enregistrementEnCours()
    }
    if (!cheminEcrivable(m.chemin)) throw cheminRefuse(m.chemin)
    if (m.debut === 0) {
      await this.abandonner(etat)
      const cible = this.absolu(m.chemin)
      const remplace = await estFichier(cible, m.chemin)
      if (remplace && ficheDepot(m.chemin)) throw corbeillePrise(m.chemin)
      const provisoire = provisoireDe(cible, remplace)
      await mkdir(path.dirname(cible), { recursive: true })
      this.enCours.add(provisoire)
      let poignee: FileHandle
      try {
        poignee = await open(provisoire, 'w')
      } catch (e) {
        this.enCours.delete(provisoire)
        throw e
      }
      etat.ecriture = { chemin: m.chemin, taille: m.taille, cible, provisoire, remplace, poignee, ecrits: 0 }
    }
    const w = etat.ecriture
    if (!w || w.chemin !== m.chemin || w.taille !== m.taille || w.ecrits !== m.debut) {
      await this.abandonner(etat)
      throw new ErreurDisque('UNKNOWN', `Bloc hors d'ordre pour « ${m.chemin} » : début ${m.debut}.`)
    }
    try {
      await w.poignee.write(m.octets, 0, m.octets.length, m.debut)
    } catch (e) {
      await this.abandonner(etat)
      throw e
    }
    w.ecrits += m.octets.length
    this.blocsEcrits++
  }

  /**
   * Fin d'une écriture : taille du provisoire relue, puis, dans l'ordre du téléphone, l'original retiré et le
   * provisoire renommé. Une taille fausse efface le provisoire ; un renommage manqué après le retrait de l'original
   * le laisse, complet, au listage suivant qui lui rendra son nom.
   */
  private async valider(etat: EtatLiaison, m: CommandeValider): Promise<FichierTelephone> {
    const w = etat.ecriture
    if (!w || w.chemin !== m.chemin) {
      await this.abandonner(etat)
      throw new ErreurDisque('UNKNOWN', `Aucune écriture en cours de « ${m.chemin} ».`)
    }
    etat.ecriture = null
    let originalRetire = false
    try {
      await w.poignee.close()
      const taille = (await stat(w.provisoire)).size
      if (taille !== m.taille || taille !== w.taille) throw new ErreurDisque('UNKNOWN', `Écriture incomplète de « ${m.chemin} » : ${taille} octets sur ${m.taille}.`)
      if (w.remplace) {
        await effacerSiPresent(w.cible)
        originalRetire = true
      }
      await rename(w.provisoire, w.cible)
    } catch (e) {
      if (!originalRetire) await unlink(w.provisoire).catch(() => undefined)
      throw e
    } finally {
      this.enCours.delete(w.provisoire)
    }
    const s = await stat(w.cible)
    return { chemin: m.chemin, taille: s.size, dateMs: Math.floor(s.mtimeMs) }
  }

  /**
   * Met le fichier `chemin` dans la corbeille, à la place `vers` ; sans effet s'il n'est plus là. Refusé, original
   * intact, pendant un service de premier plan, s'il a changé depuis le listage, si la place est prise, ou si le
   * remplacement interrompu laissé à côté est en cours d'écriture ; sinon ce provisoire est effacé d'abord (resté seul,
   * le listage suivant lui rendrait le nom du fichier retiré). L'écriture en cours du même chemin est abandonnée.
   */
  private async deplacer(etat: EtatLiaison, m: CommandeDeplacer): Promise<void> {
    if (this.enregistre) throw enregistrementEnCours()
    if (!destinationCorbeilleAdmise(m.chemin, m.vers)) throw cheminRefuse(`${m.chemin} → ${m.vers}`)
    if (etat.ecriture?.chemin === m.chemin) await this.abandonner(etat)
    const source = this.absolu(m.chemin)
    if (!(await estFichier(source, m.chemin))) return
    const s = await stat(source)
    if (s.size !== m.taille || Math.floor(s.mtimeMs) !== m.dateMs) throw changeDepuisListage(m.chemin)
    const cible = this.absolu(m.vers)
    await mkdir(path.dirname(cible), { recursive: true })
    if (await existe(cible)) throw corbeillePrise(m.vers)
    const reste = source + SUFFIXE_REMPLACEMENT
    if (this.enCours.has(reste)) throw new ErreurDisque('UNKNOWN', `« ${m.chemin} » est en cours d'écriture sur le téléphone.`)
    if (await estFichier(reste, m.chemin)) await effacerSiPresent(reste)
    await rename(source, cible)
  }

  /** Noms des sous-dossiers de la corbeille, aucun si elle n'existe pas. */
  private async listerCorbeille(): Promise<string[]> {
    try {
      return (await readdir(this.absolu(DEPOT_TELEPHONE), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
    } catch (e) {
      if (codeDe(e) === 'NOT_FOUND') return []
      throw e
    }
  }

  // ---------- listage et lecture ----------

  /**
   * Fichiers d'un dossier, échanges interrompus terminés d'abord (règle de `settle` du greffon) ; les provisoires des
   * écritures en cours sont épargnés et ne se montrent pas.
   */
  private async fichiersTermines(dossier: string, prefixe: string): Promise<FichierTelephone[]> {
    const entrees = (await readdir(dossier, { withFileTypes: true })).filter((e) => e.isFile())
    const noms = new Set(entrees.map((e) => e.name))
    const fichiers: FichierTelephone[] = []
    for (const entree of entrees) {
      const absolu = path.join(dossier, entree.name)
      if (this.enCours.has(absolu)) continue
      let nom = entree.name
      if (nom.endsWith(SUFFIXE_NEUF) && nom.length > SUFFIXE_NEUF.length) {
        await unlink(absolu).catch(() => undefined)
        continue
      }
      if (nom.endsWith(SUFFIXE_REMPLACEMENT) && nom.length > SUFFIXE_REMPLACEMENT.length) {
        const original = nom.slice(0, -SUFFIXE_REMPLACEMENT.length)
        if (noms.has(original)) {
          await unlink(absolu).catch(() => undefined)
          continue
        }
        try {
          await rename(absolu, path.join(dossier, original))
        } catch {
          continue
        }
        noms.add(original)
        nom = original
      }
      const s = await stat(path.join(dossier, nom))
      fichiers.push({ chemin: prefixe + nom, taille: s.size, dateMs: Math.floor(s.mtimeMs) })
    }
    return fichiers
  }

  /** La racine et les `DOSSIERS_LISTES` remis en ordre, et leurs fichiers. */
  private async remettreEnOrdre(): Promise<FichierTelephone[]> {
    const fichiers = await this.fichiersTermines(this.dossier, '')
    for (const sous of DOSSIERS_LISTES) {
      try {
        fichiers.push(...(await this.fichiersTermines(path.join(this.dossier, sous), `${sous}/`)))
      } catch (e) {
        if (codeDe(e) !== 'NOT_FOUND') throw e
      }
    }
    return fichiers
  }

  private async lister(): Promise<FichierTelephone[]> {
    return fichiersAdmis(await this.remettreEnOrdre())
  }

  /** Tout le dossier, à toute profondeur, sous les noms réels, après la remise en ordre de `lister`. */
  private async listerTout(): Promise<FichierBrut[]> {
    await this.remettreEnOrdre()
    const tous: FichierBrut[] = []
    const parcourir = async (dossier: string, prefixe: string): Promise<void> => {
      for (const entree of await readdir(dossier, { withFileTypes: true })) {
        const absolu = path.join(dossier, entree.name)
        if (entree.isDirectory()) await parcourir(absolu, `${prefixe}${entree.name}/`)
        else {
          const s = await lstat(absolu)
          tous.push({ chemin: prefixe + entree.name, taille: s.size, dateMs: Math.floor(s.mtimeMs), ordinaire: s.isFile() })
        }
      }
    }
    await parcourir(this.dossier, '')
    return tous
  }

  private async lireBloc(chemin: string, debut: number, longueur: number): Promise<Uint8Array> {
    if (!cheminLisible(chemin)) throw new ErreurDisque('PERMISSION', 'Chemin refusé.')
    const poignee = await open(this.absolu(chemin), 'r')
    try {
      const tampon = Buffer.alloc(longueur)
      const { bytesRead } = await poignee.read(tampon, 0, longueur, debut)
      return tampon.subarray(0, bytesRead)
    } finally {
      await poignee.close()
    }
  }
}
