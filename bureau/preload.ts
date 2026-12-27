// Pont entre la page et la coquille. Il tourne dans le bac à sable (`sandbox: true`) : un seul fichier, sans
// `require` de fichiers voisins (les noms des canaux sont donc écrits ici, gardés égaux à ceux de `memoire.ts` par
// un test), et rien d'Electron n'est donné à la page tel quel : une fonction par canal, qui ne passe qu'un argument.
//
// Chaque fonction rend une promesse de `{ ok: true, valeur }` ou `{ ok: false, code, message }` ; elle ne rejette
// jamais pour une erreur du disque. Les chemins sont relatifs à une racine, `memoire` (le dossier retenu) ou
// `candidat` (le dossier proposé ou choisi, en lecture seule) : la page ne donne jamais de chemin absolu.

import { contextBridge, ipcRenderer } from 'electron'

/** Version de l'application, passée par la coquille en argument de la page (`--tracker-version=…`). */
function versionPassee(): string {
  const prefixe = '--tracker-version='
  const argument = process.argv.find((a) => a.startsWith(prefixe))
  return argument ? argument.slice(prefixe.length) : ''
}

/** Message sans argument. */
const sans = (canal: string) => () => ipcRenderer.invoke(canal)

/** Message à un seul argument, passé tel quel (les tableaux d'octets sont copiés par Electron, sans base64). */
const avec = (canal: string) => (argument: unknown) => ipcRenderer.invoke(canal, argument)

/**
 * Le dossier mémoire. `adopter({ descendre })` retient le dossier désigné, ou son `Tracker` créé au besoin, une fois
 * l'écriture essayée, et rend un refus avec un dossier conseillé ; `adopter({ conseil: true })` adopte ce dernier.
 */
const memoire = Object.freeze({
  ouvrir: sans('memoire:ouvrir'),
  proposer: sans('memoire:proposer'),
  choisir: avec('memoire:choisir'),
  adopter: avec('memoire:adopter'),
  oublier: sans('memoire:oublier'),
  lister: avec('memoire:lister'),
  lireTexte: avec('memoire:lireTexte'),
  lireOctets: avec('memoire:lireOctets'),
  stat: avec('memoire:stat'),
  ecrireTexte: avec('memoire:ecrireTexte'),
  ecrireOctets: avec('memoire:ecrireOctets'),
  effacer: avec('memoire:effacer'),
  effacerDossier: avec('memoire:effacerDossier'),
})

/**
 * Le dossier `Documents/Tracker` du téléphone branché (noms gardés égaux à ceux de `telephone.ts` par un test) :
 * `etat()`, `lister()`, `lireOctets({ chemin })` d'un fichier du dernier listage seulement, `enregistrement()`,
 * `ecrireOctets({ chemin, octets })` dans la liste fermée de la coquille, `listerCorbeille({ dossier: 'corbeille' })`
 * (les dépôts de la corbeille de sa mémoire, seule valeur admise), et `mettreDeCote({ chemin, vers })` dans un dépôt de
 * cette corbeille. Rien n'y efface un fichier.
 * Puis le dossier des copies (noms gardés égaux à ceux de `copieSecurite.ts`) : `dossierCopies()`,
 * `choisirDossierCopies({ titre })`, qui ouvre la fenêtre de choix de Windows et rend `{ issue, dossier }` (avec
 * `{ conseil: true }`, sans fenêtre, le dossier conseillé par le dernier refus, dont la page ne donne pas le chemin),
 * `ouvrirCopie({ chemin })`, borné aux dossiers des copies, `garderRemplace({ cote, chemin, octets })`, qui y garde
 * l'ancienne version d'un fichier avant son remplacement, `copiesInterrompues()`, leur nombre et leur poids, et
 * `jeterCopiesInterrompues()`, qui les met à la corbeille de Windows sans que la page en désigne aucune.
 */
const telephone = Object.freeze({
  etat: sans('telephone:etat'),
  lister: sans('telephone:lister'),
  lireOctets: avec('telephone:lireOctets'),
  enregistrement: sans('telephone:enregistrement'),
  ecrireOctets: avec('telephone:ecrireOctets'),
  listerCorbeille: avec('telephone:listerCorbeille'),
  mettreDeCote: avec('telephone:mettreDeCote'),
  dossierCopies: sans('telephone:dossierCopies'),
  choisirDossierCopies: avec('telephone:choisirDossierCopies'),
  ouvrirCopie: avec('telephone:ouvrirCopie'),
  garderRemplace: avec('telephone:garderRemplace'),
  copiesInterrompues: sans('telephone:copiesInterrompues'),
  jeterCopiesInterrompues: sans('telephone:jeterCopiesInterrompues'),
})

/**
 * Le sans-fil du PC (noms gardés égaux à ceux de `sansFil.ts` par un test) : `etat()`, `activer({ actif })`,
 * `ouvrirAppairage()`, `telephones()`, `retirer({ id })`, `autoriser()`, qui demande à Windows d'autoriser Tracker
 * sur le réseau et rend `{ issue, detail?, etat }`, `synchro({ actif })`, qui dit aux téléphones reliés qu'une
 * synchronisation commence ou finit (ils gardent leur écran allumé), `surArrivee(rappel)`, appelé avec `{ id, nom, nouveau }` quand
 * un téléphone se présente, et `surDepart(rappel)`, appelé avec `{ id, nom, raison, heure }` quand un téléphone relié
 * s'en va ; chacun rend la fonction de désabonnement. Le téléphone relié se lit ensuite par l'objet `telephone`.
 */
const sansFil = Object.freeze({
  etat: sans('sansfil:etat'),
  activer: avec('sansfil:activer'),
  ouvrirAppairage: sans('sansfil:ouvrirAppairage'),
  telephones: sans('sansfil:telephones'),
  retirer: avec('sansfil:retirer'),
  autoriser: sans('sansfil:autoriser'),
  synchro: avec('sansfil:synchro'),
  surArrivee: (rappel: (avis: unknown) => void) => {
    // L'événement d'Electron ne passe pas à la page : seulement l'avis.
    const ecouteur = (_evenement: unknown, avis: unknown) => rappel(avis)
    ipcRenderer.on('sansfil:arrive', ecouteur)
    return () => {
      ipcRenderer.removeListener('sansfil:arrive', ecouteur)
    }
  },
  surDepart: (rappel: (avis: unknown) => void) => {
    const ecouteur = (_evenement: unknown, avis: unknown) => rappel(avis)
    ipcRenderer.on('sansfil:parti', ecouteur)
    return () => {
      ipcRenderer.removeListener('sansfil:parti', ecouteur)
    }
  },
})

/**
 * L'application du téléphone embarquée (noms gardés égaux à ceux d'`applicationTelephone.ts` par un test, lot 249) :
 * `etat()` rend `{ version, disponible }`, `enregistrer({ titre })` ouvre la fenêtre « Enregistrer sous » de Windows et
 * y copie l'APK (rend le chemin écrit, `null` si l'utilisateur renonce), `installer()` l'installe par le câble.
 */
const application = Object.freeze({
  etat: sans('application:etat'),
  enregistrer: avec('application:enregistrer'),
  installer: sans('application:installer'),
})

/**
 * La montre Garmin branchée au PC (noms gardés égaux à ceux de `montre.ts` par un test, lot 295) : `etat()` rend
 * `{ montre, annonce }` (la montre branchée et le branchement qui attend la page), `lireOctets({ nom })` la copie d'un
 * fichier annoncé, `marquer({ noms, issue })` (`vu`, `attente` ou `plusTard`), `relire()` (lot 304 : la montre relue
 * tout de suite, rend `{ montre, inconnu, annonce }`), `oublier()` (lot 252 : « Tout supprimer » efface ce que la
 * coquille a gardé de la montre), `attente()` (lot 296 : les FIT en attente, `{ montre, nom, octets }`), `lireAttente` et
 * `solder` (la copie de l'un d'eux, et sa fin d'attente, désigné de même), et `surAnnonce(rappel)`, appelé à chaque branchement avec l'annonce ; il rend la
 * fonction de désabonnement. Rien n'y écrit sur la montre.
 */
const montre = Object.freeze({
  etat: sans('montre:etat'),
  lireOctets: avec('montre:lireOctets'),
  marquer: avec('montre:marquer'),
  relire: sans('montre:relire'),
  oublier: sans('montre:oublier'),
  attente: sans('montre:attente'),
  lireAttente: avec('montre:lireAttente'),
  solder: avec('montre:solder'),
  surAnnonce: (rappel: (avis: unknown) => void) => {
    const ecouteur = (_evenement: unknown, avis: unknown) => rappel(avis)
    ipcRenderer.on('montre:annonce', ecouteur)
    return () => {
      ipcRenderer.removeListener('montre:annonce', ecouteur)
    }
  },
})

/**
 * Avant de fermer la fenêtre, la coquille demande à la page de vider ses écritures en attente (`coquille:fermeture`,
 * lot 232) : chaque rappel inscrit par `surFermeture` est attendu, la promesse qu'il rend comprise, puis la réponse
 * part (`coquille:fermeturePrete`), même si un rappel a échoué. Sans rappel inscrit (page d'une version plus
 * ancienne), elle part aussitôt. La coquille n'attend la réponse que quelques secondes. La réponse porte ce qu'un
 * rappel rend, l'échange que la page a en cours (`RaisonFermeture` de `fermeture.ts`, lot 341), `null` sinon.
 */
const rappelsFermeture = new Set<() => unknown>()
ipcRenderer.on('coquille:fermeture', () => {
  void Promise.allSettled([...rappelsFermeture].map(async (rappel) => rappel())).then((rendus) => {
    const raison = rendus.map((r) => (r.status === 'fulfilled' ? r.value : null)).find((r) => r !== null && r !== undefined)
    ipcRenderer.send('coquille:fermeturePrete', raison ?? null)
  })
})

contextBridge.exposeInMainWorld(
  'trackerBureau',
  Object.freeze({
    version: versionPassee(),
    memoire,
    telephone,
    sansFil,
    application,
    montre,
    /** Écrit une étape de la page dans le journal daté du programme : `{ texte }`, borné à 300 caractères. */
    noter: avec('coquille:noter'),
    /** Inscrit un rappel attendu avant la fermeture de la fenêtre ; rend la fonction de désabonnement. */
    surFermeture: (rappel: () => unknown) => {
      rappelsFermeture.add(rappel)
      return () => {
        rappelsFermeture.delete(rappel)
      }
    },
  }),
)
