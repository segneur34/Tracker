// La montre Garmin branchée au PC (lot 295) : tant que le programme est ouvert, la coquille guette la montre, en
// recopie les fichiers d'activité jamais vus dans un dossier du profil, et l'annonce à la page, qui les lit, les classe
// et les range par la chaîne de l'import (`src/hooks/sessionLibrary/watchPlug.ts`), puis dit quoi marquer.
//
// Rien n'est jamais écrit, déplacé ni supprimé sur la montre : elle n'est que lue (liste de `GARMIN\Activity`, recopie
// d'un fichier vers l'ordinateur). Deux façons de la lire, sous une même interface (`SourceMontre`) :
// - en MTP (un appareil de l'Explorateur, sans lettre de lecteur), par Windows PowerShell et l'objet Shell.Application
//   (`montreScript.ts`) ;
// - comme un dossier du disque : la montre vue avec une lettre de lecteur (mode « stockage de masse »), et la fausse
//   montre du banc (un dossier qui imite `GARMIN\APPS` et `GARMIN\Activity`).
// Un dossier `GARMIN` n'est celui d'une montre que s'il porte `APPS` : un téléphone branché en MTP peut en avoir un.
//
// Ce que la coquille retient, dans le profil (jamais dans la mémoire ni dans les réglages partagés) :
// - `montre/vus.json` : par montre (son nom vu dans Windows), les fichiers déjà traités (nom et taille : même nom, autre
//   taille, c'est un fichier nouveau), `vu` ou `attente` ; un registre abîmé est repris vide (tout est revu, la page
//   reconnaît les sessions déjà rangées) ;
// - `montre/lectures/` : les copies du dernier branchement, vidé au lancement et à chaque branchement ;
// - `montre/en-attente/<montre>/` : le FIT d'une sortie déjà enregistrée par le téléphone, tant que la page n'en a pas
//   rangé la trace dans la mémoire (lot 296) ;
// - `montre/rangees/<montre>/` : le même FIT une fois sa trace rangée (`montre:solder`), jamais effacé, sauf par
//   « Tout supprimer ».
//
// Le guet : un relevé court par `pnputil` (les appareils USB branchés, une vingtaine de millisecondes de processeur),
// quand Windows prévient d'une arrivée ou d'un départ d'appareil (`signaler`, appelé par la fenêtre sur
// `WM_DEVICECHANGE` : un relevé 1 s plus tard, signaux regroupés, puis à 5 s et 15 s), et un relevé de sûreté toutes
// les `rythmeMs` (3 min par défaut) ; Windows PowerShell (environ 2 s de processeur par lancement) ne part que
// quand un appareil portable (MTP) ou un appareil USB de Garmin apparaît ou change. Une montre qui apparaît est un branchement, lu une fois : ses fichiers
// jamais vus sont recopiés, puis annoncés à la page (`AVIS_MONTRE`) ; rebranchée pendant que la page traite son
// annonce, la montre la garde telle quelle et n'est relue qu'une fois l'annonce traitée. La page qui arrive après
// l'annonce (lancement, rechargement) la lit par `montre:etat`. Une erreur (montre débranchée pendant la copie, copie
// trop lente) est annoncée, et retentée au branchement suivant. Journal sans nom ni chemin. « Synchroniser » de la barre
// du haut fait relire la montre branchée tout de suite (`montre:relire`, lot 304), comme à un branchement.
//
// Mode d'essai (`TRACKER_BANC=1`) : `TRACKER_BANC_MONTRE=<dossier>` joue la montre (le dossier est sa racine, qui porte
// `GARMIN`), `=mtp` lit la vraie montre (lecture seule) ; sans l'une ni l'autre, aucune montre et Windows PowerShell n'est
// jamais lancé. `TRACKER_BANC_MONTRE_RYTHME_MS` règle le relevé de sûreté (le banc
// n'envoie pas de signal de Windows), `TRACKER_BANC_MONTRE_PANNE=copie` fait échouer la
// première recopie (« montre débranchée pendant la copie »).

import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { avecEssais, ecrireAtomique } from './disque'
import { cheminPowershell, encoderCommande } from './pareFeu'
import type { Gestionnaire, Reponse } from './pont'
import { echec, reussite } from './pont'
import type { ActionMontre } from './montreScript'
import { SCRIPT_MONTRE, VARIABLES_MONTRE } from './montreScript'

// ---------- sortie du script ----------

/** Un fichier d'activité de la montre : son nom, extension comprise, sa taille et sa date lue par la montre (peut être vide). */
export type FichierMontre = { nom: string; octets: number; date: string }

/** La sortie du script, lue ligne à ligne ; `resultat` : sa dernière ligne, `null` si elle manque. */
export type SortieMontre = {
  montre: string | null
  lecteur: { racine: string; nom: string } | null
  activites: FichierMontre[]
  fichiers: string[]
  resultat: { mot: string; code: number; detail: string } | null
}

/** Lit la sortie du script ; une ligne inconnue ou mal formée est ignorée. */
export function lireSortieMontre(stdout: string): SortieMontre {
  const sortie: SortieMontre = { montre: null, lecteur: null, activites: [], fichiers: [], resultat: null }
  for (const brute of stdout.split(/\r?\n/)) {
    const ligne = brute.replace(/^﻿/, '').trimEnd()
    const espace = ligne.indexOf(' ')
    const mot = espace < 0 ? ligne : ligne.slice(0, espace)
    const reste = espace < 0 ? '' : ligne.slice(espace + 1)
    if (mot === 'MONTRE' && reste.trim() !== '') sortie.montre = reste.trim()
    else if (mot === 'LECTEUR') {
      const [racine, ...nom] = reste.split('|')
      if (racine.trim() !== '') sortie.lecteur = { racine: racine.trim(), nom: nom.join('|').trim() || racine.trim() }
    } else if (mot === 'ACTIVITE') {
      const parties = reste.split('|')
      const octets = Number(parties[1])
      if (parties.length >= 2 && parties[0] !== '' && Number.isInteger(octets) && octets >= 0) {
        sortie.activites.push({ nom: parties[0], octets, date: parties[2] ?? '' })
      }
    } else if (mot === 'FICHIER' && reste !== '') sortie.fichiers.push(reste)
    else if (mot === 'RESULTAT') {
      const m = /^(\S+)\s+(-?\d+)(?:\s(.*))?$/.exec(reste)
      if (m) sortie.resultat = { mot: m[1], code: Number(m[2]), detail: (m[3] ?? '').trim() }
    }
  }
  return sortie
}

/** Erreur de lecture de la montre, sa raison en clair (montrée à l'utilisateur, sans nom ni chemin). */
export class ErreurMontre extends Error {
  constructor(raison: string) {
    super(raison)
    this.name = 'ErreurMontre'
  }
}

export const RAISONS_MONTRE = {
  debranchee: 'montre débranchée pendant la copie',
  lente: 'copie trop lente',
  dossier: 'dossier des activités introuvable sur la montre',
  silence: 'la montre ne répond pas',
  windows: "Windows n'a pas pu lire la montre",
  incomplete: 'copie incomplète',
} as const

/** Ce que dit une fin de script qui n'est pas celle attendue. */
export function raisonDeSortie(sortie: SortieMontre | null, delaiDepasse = false): string {
  if (delaiDepasse) return RAISONS_MONTRE.silence
  switch (sortie?.resultat?.mot) {
    case 'AUCUNE_MONTRE':
      return RAISONS_MONTRE.debranchee
    case 'DELAI':
      return RAISONS_MONTRE.lente
    case 'DOSSIER_INTROUVABLE':
      return RAISONS_MONTRE.dossier
    default:
      return RAISONS_MONTRE.windows
  }
}

// ---------- les sources ----------

/** Une montre vue : son nom (celui que montre Windows), la liste de ses activités, la recopie de certaines vers un dossier. */
export type MontreVue = {
  nom: string
  lister(): Promise<FichierMontre[]>
  /** Recopie les fichiers nommés dans `destination` (un dossier de l'ordinateur) ; lève une `ErreurMontre`. */
  recopier(noms: readonly string[], destination: string, octets: number): Promise<void>
}

/**
 * D'où la montre se lit. `regarder` : la montre vue, `null` sans montre, `inconnu` si le relevé a échoué (rien ne change).
 * `forcer` : la relecture demandée par l'utilisateur (lot 304), qui ne se contente pas de la réponse gardée du relevé
 * précédent.
 */
export type SourceMontre = { regarder(forcer?: boolean): Promise<MontreVue | null | 'inconnu'> }

/** Le sous-dossier de ce nom (casse ignorée), chemin absolu, ou `null`. */
async function sousDossier(dossier: string, nom: string): Promise<string | null> {
  try {
    const trouve = (await readdir(dossier, { withFileTypes: true })).find((e) => e.isDirectory() && e.name.toLowerCase() === nom.toLowerCase())
    return trouve ? path.join(dossier, trouve.name) : null
  } catch {
    return null
  }
}

/** Un nom de fichier d'activité admis : simple, sans chemin (une montre ne le dicte pas à l'ordinateur). */
export function nomAdmis(nom: unknown): nom is string {
  return typeof nom === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,127}$/.test(nom) && !nom.endsWith('.') && !nom.endsWith(' ')
}

/**
 * Une montre vue comme un dossier du disque (`racine` porte `GARMIN`) : lecteur amovible, ou fausse montre du banc.
 * `panneCopie` : la première recopie échoue comme une montre débranchée (mode d'essai).
 */
export function sourceDossier(racine: string, nom: string, { panneCopie = false }: { panneCopie?: boolean } = {}): SourceMontre {
  let panne = panneCopie
  return {
    async regarder() {
      const garmin = await sousDossier(racine, 'GARMIN')
      if (garmin === null || (await sousDossier(garmin, 'APPS')) === null) return null
      const activites = async (): Promise<string> => {
        const dossier = await sousDossier(garmin, 'Activity')
        if (dossier === null) throw new ErreurMontre(RAISONS_MONTRE.dossier)
        return dossier
      }
      return {
        nom,
        async lister() {
          const dossier = await activites()
          const fichiers: FichierMontre[] = []
          for (const e of await readdir(dossier, { withFileTypes: true })) {
            if (!e.isFile()) continue
            try {
              const s = await stat(path.join(dossier, e.name))
              fichiers.push({ nom: e.name, octets: s.size, date: new Date(s.mtimeMs).toISOString().slice(0, 19) })
            } catch {
              // Disparu entre la liste et sa taille : vu au branchement suivant.
            }
          }
          return fichiers
        },
        async recopier(noms, destination) {
          const dossier = await activites()
          if (panne) {
            panne = false
            throw new ErreurMontre(RAISONS_MONTRE.debranchee)
          }
          for (const n of noms) {
            try {
              // Lecture seule de la montre : seul le fichier de l'ordinateur est écrit.
              await copyFile(path.join(dossier, n), path.join(destination, n))
            } catch {
              throw new ErreurMontre(RAISONS_MONTRE.debranchee)
            }
          }
        },
      }
    },
  }
}

/** La fin d'un Windows PowerShell : sa sortie, et s'il a été arrêté au bout de son délai. */
export type FinScript = { stdout: string; delaiDepasse: boolean }

/** Lance le script sur une action, ses variables en plus de l'environnement ; ne rejette jamais. */
export type LancerScript = (action: ActionMontre, variables: Record<string, string>, delaiMs: number) => Promise<FinScript>

/** Délai du relevé de présence et de la liste, en millisecondes. */
const DELAI_RELEVE_MS = 30_000
/** Recopie : un plancher, plus une seconde par 250 Ko (le MTP d'une montre dépasse 1 Mo/s). */
const SECONDES_RECOPIE_MIN = 30
const OCTETS_PAR_SECONDE = 250_000

/** Secondes accordées à la recopie de `octets` octets. */
export function secondesRecopie(octets: number): number {
  return SECONDES_RECOPIE_MIN + Math.ceil(Math.max(0, octets) / OCTETS_PAR_SECONDE)
}

// ---------- le relevé des appareils, sans Windows PowerShell ----------

/**
 * Les appareils branchés qui peuvent être une montre, par leur numéro d'instance : `null` si le relevé a échoué. Un
 * Windows PowerShell coûte environ 2 s de processeur à chaque lancement (mesuré le 09/12 sur le poste) ; `pnputil`, une
 * vingtaine de millisecondes par classe : c'est lui qui guette, et Windows PowerShell ne part que quand l'un de ces
 * appareils apparaît ou change.
 */
export type ReleveAppareils = () => Promise<string[] | null>

/** Identifiant de vendeur USB de Garmin. */
export const VENDEUR_GARMIN = '091E'
const DELAI_PNPUTIL_MS = 10_000

/** Les numéros d'instance d'une sortie de `pnputil /enum-devices` (libellés traduits, numéros en ASCII : `USB\VID_…\…`). */
export function numerosInstance(sortie: string): string[] {
  return [...new Set([...sortie.matchAll(/:\s+([A-Za-z0-9_]+\\\S+)\s*$/gm)].map((m) => m[1].toUpperCase()))].sort()
}

/** Les numéros d'instance des appareils Garmin d'une sortie de `pnputil /enum-devices`. */
export function appareilsGarmin(sortie: string): string[] {
  return numerosInstance(sortie).filter((n) => n.includes(`VID_${VENDEUR_GARMIN}`))
}

/**
 * Le vrai relevé : `pnputil` du système, sans shell, fenêtre cachée, arrêté par `signal`. Rend tous les appareils
 * portables (classe WPD : une montre en MTP, quel que soit son identifiant ; un téléphone, une clé) et les appareils USB
 * de Garmin (montre composite ou en stockage de masse) : un changement parmi eux fait regarder Windows PowerShell, une
 * fois.
 */
export function relevePnputil(signal: AbortSignal): ReleveAppareils {
  const pnputil = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'pnputil.exe')
  const uneClasse = (classe: string): Promise<string | null> =>
    new Promise((fin) => {
      if (signal.aborted) return fin(null)
      execFile(
        pnputil,
        ['/enum-devices', '/connected', '/class', classe],
        { windowsHide: true, timeout: DELAI_PNPUTIL_MS, maxBuffer: 4 * 1024 * 1024, encoding: 'latin1', shell: false, signal },
        (erreur, stdout) => fin(erreur ? null : stdout ?? ''),
      )
    })
  return async () => {
    const portables = await uneClasse('WPD')
    const usb = portables === null ? null : await uneClasse('USB')
    if (portables === null || usb === null) return null
    return [...new Set([...numerosInstance(portables), ...appareilsGarmin(usb)])].sort()
  }
}

/** Sans relevé des appareils (ou relevé en échec), Windows PowerShell regarde au plus une fois par minute. */
export const ATTENTE_SCRIPT_MS = 60_000

/**
 * Appareils changés et pas de montre vue : Windows PowerShell regarde encore à ce nombre de relevés suivants, puis plus
 * jusqu'au prochain changement. Une montre juste branchée peut se montrer dans Windows avant que ses dossiers soient
 * lisibles (les relances qui suivent un signal de Windows, `RELANCES_SIGNAL_MS`, lui en donnent l'occasion) ; un
 * téléphone branché ne coûte que ces quelques relectures.
 */
export const RELECTURES_SANS_MONTRE = 3

/**
 * La vraie montre, par Windows PowerShell : `presence` d'abord, qui voit aussi une montre en lecteur amovible, lue
 * alors comme un dossier ; puis la liste et la recopie par le script. `releve` : les appareils branchés qui peuvent être
 * une montre ; aucun, pas de montre sans rien lancer ; les mêmes qu'au relevé précédent, la même réponse (la montre qui
 * se recharge n'est pas relue à chaque relevé), sauf une absence de montre, relue `RELECTURES_SANS_MONTRE` fois ; d'autres, Windows PowerShell regarde. Sans relevé, ou relevé en échec, Windows
 * PowerShell regarde au plus une fois par `ATTENTE_SCRIPT_MS`. `forcer` (relecture demandée, lot 304) : Windows PowerShell
 * regarde dès qu'un appareil peut être une montre, sans la réponse gardée.
 */
export function sourcePowershell(
  lancer: LancerScript,
  { releve = null, maintenant = Date.now }: { releve?: ReleveAppareils | null; maintenant?: () => number } = {},
): SourceMontre {
  // Ce que le dernier Windows PowerShell a vu, pour quels appareils (`null` : relevé impossible), et quand.
  // `relectures` : absences de montre déjà relues pour ces mêmes appareils.
  let derniere: { appareils: string | null; vue: MontreVue | null | 'inconnu'; a: number; relectures: number } | null = null
  const presence = async (appareils: string | null): Promise<MontreVue | null | 'inconnu'> => {
    const relectures = derniere !== null && derniere.appareils === appareils && derniere.vue === null ? derniere.relectures + 1 : 0
    const vue = await presenceParScript(lancer)
    derniere = { appareils, vue, a: maintenant(), relectures }
    return vue
  }
  return {
    async regarder(forcer = false) {
      let appareils: string[] | null = null
      try {
        appareils = releve ? await releve() : null
      } catch {
        appareils = null
      }
      if (appareils !== null && appareils.length === 0) {
        derniere = null
        return null
      }
      const cle = appareils === null ? null : appareils.join('|')
      if (forcer) return presence(cle)
      const recente = derniere !== null && maintenant() - derniere.a < ATTENTE_SCRIPT_MS
      const arelire = derniere !== null && derniere.vue === null && derniere.relectures < RELECTURES_SANS_MONTRE
      if (derniere !== null && derniere.appareils === cle && (cle !== null ? !arelire && (derniere.vue !== 'inconnu' || recente) : recente)) return derniere.vue
      return presence(cle)
    },
  }
}

/** Un relevé de présence par le script. */
async function presenceParScript(lancer: LancerScript): Promise<MontreVue | null | 'inconnu'> {
  const fin = await lancer('presence', {}, DELAI_RELEVE_MS)
  const sortie = lireSortieMontre(fin.stdout)
  if (fin.delaiDepasse || sortie.resultat === null) return 'inconnu'
  if (sortie.resultat.mot === 'AUCUNE_MONTRE') return null
  if (sortie.resultat.mot !== 'PRESENCE') return 'inconnu'
  if (sortie.lecteur) return sourceDossier(sortie.lecteur.racine, sortie.lecteur.nom).regarder()
  if (sortie.montre === null) return 'inconnu'
  return {
    nom: sortie.montre,
    async lister() {
      const liste = await lancer('activites', {}, DELAI_RELEVE_MS)
      const lue = lireSortieMontre(liste.stdout)
      if (lue.resultat?.mot === 'AUCUNE_ACTIVITE') return []
      if (liste.delaiDepasse || lue.resultat?.mot !== 'ACTIVITES') throw new ErreurMontre(raisonDeSortie(lue, liste.delaiDepasse))
      return lue.activites
    },
    async recopier(noms, destination, octets) {
      const secondes = secondesRecopie(octets)
      const copie = await lancer(
        'recopier',
        { [VARIABLES_MONTRE.destination]: destination, [VARIABLES_MONTRE.noms]: noms.join('|'), [VARIABLES_MONTRE.secondes]: String(secondes) },
        (secondes + 20) * 1000,
      )
      const lue = lireSortieMontre(copie.stdout)
      if (copie.delaiDepasse || lue.resultat?.mot !== 'RECOPIE') throw new ErreurMontre(raisonDeSortie(lue, copie.delaiDepasse))
    },
  }
}

const ARGUMENTS_POWERSHELL = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']

/** Le vrai lanceur : Windows PowerShell du système, sans shell, fenêtre cachée, délai borné ; arrêté par `signal`. */
export function lanceurPowershell(signal: AbortSignal): LancerScript {
  const encode = encoderCommande(SCRIPT_MONTRE)
  return (action, variables, delaiMs) =>
    new Promise((fin) => {
      if (signal.aborted) return fin({ stdout: '', delaiDepasse: false })
      execFile(
        cheminPowershell(),
        [...ARGUMENTS_POWERSHELL, encode],
        {
          windowsHide: true, timeout: delaiMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', shell: false, signal,
          env: { ...process.env, [VARIABLES_MONTRE.action]: action, ...variables },
        },
        (erreur, stdout) => {
          const e = erreur as (NodeJS.ErrnoException & { killed?: boolean; signal?: string | null }) | null
          fin({ stdout: stdout ?? '', delaiDepasse: e !== null && typeof e.code !== 'string' && e.killed === true && e.signal != null })
        },
      )
    })
}

// ---------- le registre des fichiers vus ----------

export type IssueFichier = 'vu' | 'attente'

/** Fichiers traités, par montre : clé `nom|octets` (nom en minuscules). */
export type Registre = { version: 1; montres: Record<string, Record<string, IssueFichier>> }

export const cleFichier = (f: { nom: string; octets: number }): string => `${f.nom.toLowerCase()}|${f.octets}`

const registreVide = (): Registre => ({ version: 1, montres: {} })

/**
 * Le registre lu ; absent : vide ; abîmé (pas du JSON, pas la forme attendue) : `null`, que l'appelant reprend vide (la
 * page reconnaît alors les sessions déjà rangées, en silence). Une entrée mal formée est écartée seule.
 */
export function lireRegistreTexte(texte: string | null): Registre | null {
  if (texte === null) return registreVide()
  try {
    const lu = JSON.parse(texte.replace(/^﻿/, '')) as unknown
    if (typeof lu !== 'object' || lu === null || (lu as { version?: unknown }).version !== 1) return null
    const montres = (lu as { montres?: unknown }).montres
    if (typeof montres !== 'object' || montres === null || Array.isArray(montres)) return null
    const registre = registreVide()
    for (const [montre, table] of Object.entries(montres)) {
      if (typeof table !== 'object' || table === null || Array.isArray(table)) continue
      const propre: Record<string, IssueFichier> = {}
      for (const [cle, issue] of Object.entries(table)) if (issue === 'vu' || issue === 'attente') propre[cle] = issue
      registre.montres[montre] = propre
    }
    return registre
  } catch {
    return null
  }
}

/** Les fichiers de la liste jamais traités sur cette montre (ni vus, ni en attente), aux noms admis. */
export function fichiersNouveaux(liste: readonly FichierMontre[], registre: Registre, montre: string): FichierMontre[] {
  const table = Object.hasOwn(registre.montres, montre) ? registre.montres[montre] : {}
  return liste.filter((f) => nomAdmis(f.nom) && !Object.hasOwn(table, cleFichier(f)))
}

// ---------- la coquille ----------

/** Dossiers du profil. */
export const DOSSIER_MONTRE = 'montre'
export const FICHIER_VUS = 'vus.json'
export const DOSSIER_LECTURES_MONTRE = 'lectures'
export const DOSSIER_EN_ATTENTE = 'en-attente'
export const DOSSIER_RANGEES = 'rangees'

/**
 * Canaux servis (`montre:<nom>`) ; le pont de la page (`preload.ts`) porte les mêmes noms. Aucun n'écrit sur la montre.
 * `relire` (lot 304) : la montre relue tout de suite, à la demande de l'utilisateur (« Synchroniser » de la barre du haut).
 * `oublier` (lot 252) : « Tout supprimer » de Réglages › Mémoire efface ce que la coquille a gardé de la montre.
 * `attente`, `lireAttente`, `solder` (lot 296) : les FIT en attente, la copie de l'un d'eux, et sa fin d'attente une fois
 * sa trace rangée dans la mémoire.
 */
export const CANAUX_MONTRE = ['etat', 'lireOctets', 'marquer', 'relire', 'oublier', 'attente', 'lireAttente', 'solder'] as const
/** Avis d'un branchement à la page. */
export const AVIS_MONTRE = 'montre:annonce'

/**
 * Rythme du relevé de sûreté par défaut, en millisecondes : le guet est prévenu par Windows à chaque branchement
 * (`signaler`), ce relevé lent ne rattrape qu'un signal manqué.
 */
export const RYTHME_MONTRE_MS = 180_000
/** Signaux de Windows regroupés : un branchement en envoie plusieurs (un par interface), le relevé part 1 s après le premier. */
export const ATTENTE_SIGNAL_MS = 1_000
/**
 * Relevés de plus après un signal, comptés depuis lui : une montre peut se montrer dans Windows avant que ses dossiers
 * soient lisibles ; la source la relit alors (`RELECTURES_SANS_MONTRE`), encore faut-il qu'on la regarde.
 */
export const RELANCES_SIGNAL_MS: readonly number[] = [5_000, 15_000]
/** Premier relevé après le lancement : la page a le temps de s'ouvrir. */
const PREMIER_RELEVE_MS = 2_000
/** Fichiers recopiés au plus par lancement du script, et octets au plus. */
const LOT_FICHIERS = 20
const LOT_OCTETS = 20 * 1024 * 1024

/** Un fichier annoncé : il attend la page dans `lectures/`. */
export type FichierAnnonce = { nom: string; octets: number }

/** Un FIT en attente : le dossier de sa montre dans `en-attente/`, son nom et sa taille. */
export type FitEnAttente = { montre: string; nom: string; octets: number }

/** Un branchement annoncé à la page : la montre, ses fichiers jamais vus recopiés, ou l'erreur de sa lecture. */
export type AnnonceMontre = { id: number; montre: string; fichiers: FichierAnnonce[]; erreur: string | null }

/** Ce que `montre:etat` rend : la montre branchée (son nom), et l'annonce qui attend la page. */
export type EtatMontre = { montre: string | null; annonce: AnnonceMontre | null }

/**
 * Ce que `montre:relire` rend : la montre branchée (`null` sans), `inconnu` si Windows n'a pas pu dire si une montre est
 * là, et l'annonce de cette relecture (`null` : rien de nouveau sur la montre).
 */
export type RelectureMontre = { montre: string | null; inconnu: boolean; annonce: AnnonceMontre | null }

export type OptionsMontre = {
  /** Le dossier `montre/` du profil. */
  dossier: string
  /** D'où la montre se lit ; `null` : aucune (mode d'essai sans montre), rien n'est jamais lancé. */
  source: SourceMontre | null
  rythmeMs?: number
  avertir?: (annonce: AnnonceMontre) => void
  journal?: (message: string) => void
}

/** Lots de recopie : `LOT_FICHIERS` fichiers et `LOT_OCTETS` octets au plus (un fichier plus gros fait un lot à lui seul). */
export function lotsDeRecopie(fichiers: readonly FichierMontre[]): FichierMontre[][] {
  const lots: FichierMontre[][] = []
  let courant: FichierMontre[] = []
  let octets = 0
  for (const f of fichiers) {
    if (courant.length > 0 && (courant.length >= LOT_FICHIERS || octets + f.octets > LOT_OCTETS)) {
      lots.push(courant)
      courant = []
      octets = 0
    }
    courant.push(f)
    octets += f.octets
  }
  if (courant.length > 0) lots.push(courant)
  return lots
}

/** Nom de la montre en nom de dossier : ce qui n'est pas simple devient `_`. */
const dossierDeMontre = (montre: string): string => montre.replace(/[^A-Za-z0-9 _.-]/g, '_').replace(/^[ .]+|[ .]+$/g, '') || 'montre'

/** « A.FIT », puis « A (2).FIT », « A (3).FIT »… : `rang` 1 rend le nom tel quel. */
const nomDeRang = (nom: string, rang: number): string => (rang === 1 ? nom : nom.replace(/(\.[^.]*)?$/, (ext) => ` (${rang})${ext}`))

/**
 * Déplace un FIT dans `dossier` sans jamais en écraser un autre : le même contenu y est déjà, octet pour octet, il n'est
 * gardé qu'une fois ; un autre fichier porte son nom, il prend le suivant (`nomDeRang`). Lève si rien n'a pu bouger.
 */
async function deplacerSansEcraser(source: string, dossier: string, nom: string): Promise<void> {
  await mkdir(dossier, { recursive: true })
  const octets = await readFile(source)
  for (let rang = 1; rang < 100; rang++) {
    const cible = path.join(dossier, nomDeRang(nom, rang))
    const present = await readFile(cible).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (present === null) return avecEssais(() => rename(source, cible))
    if (present.equals(octets)) return avecEssais(() => unlink(source))
  }
  throw new Error('trop de fichiers du même nom')
}

/** Champs d'un message reçu de la page, `{}` s'il n'est pas un objet. */
function champs(argument: unknown): Record<string, unknown> {
  return typeof argument === 'object' && argument !== null && !Array.isArray(argument) ? (argument as Record<string, unknown>) : {}
}

export type Montre = {
  gestionnaires: Record<string, Gestionnaire>
  /** Lance le guet (premier relevé peu après). */
  demarrer(): void
  /** Arrête le guet ; un relevé en cours finit sans suite. */
  arreter(): void
  /** Un relevé, tout de suite (tests) ; attend celui en cours. */
  regarder(): Promise<void>
  /**
   * Windows dit qu'un appareil est arrivé ou parti (`WM_DEVICECHANGE`, `main.ts`) : un relevé `ATTENTE_SIGNAL_MS` plus
   * tard, les signaux arrivés entre-temps regroupés, puis aux `RELANCES_SIGNAL_MS`.
   */
  signaler(): void
  etat(): EtatMontre
}

/** La montre de la coquille : guet, recopie, registre et canaux `montre:*`. */
export function creerMontre({ dossier, source, rythmeMs = RYTHME_MONTRE_MS, avertir = () => undefined, journal = () => undefined }: OptionsMontre): Montre {
  const lectures = path.join(dossier, DOSSIER_LECTURES_MONTRE)
  const fichierVus = path.join(dossier, FICHIER_VUS)
  let presente: string | null = null
  let annonce: AnnonceMontre | null = null
  let numero = 0
  // Vrai quand un rebranchement a gardé l'annonce en cours sans relire la montre : une fois l'annonce traitée, le
  // relevé suivant la relit (ce que ce branchement aurait fait).
  let aRelire = false
  let minuteur: ReturnType<typeof setTimeout> | null = null
  // Relevé (ou relance) attendu après un signal de Windows, et s'il est encore celui qui regroupe les signaux.
  let minuteurSignal: ReturnType<typeof setTimeout> | null = null
  let regroupe = false
  let arretee = false
  // Relevés et marques passent l'un après l'autre : une marque ne croise jamais une recopie.
  let file: Promise<unknown> = Promise.resolve()
  const enFile = <T>(action: () => Promise<T>): Promise<T> => {
    const suite = file.then(action, action)
    file = suite.catch(() => undefined)
    return suite
  }

  const lireRegistre = async (): Promise<Registre> => {
    let texte: string | null = null
    try {
      texte = await readFile(fichierVus, 'utf8')
    } catch {
      return registreVide()
    }
    const registre = lireRegistreTexte(texte)
    if (registre !== null) return registre
    journal('montre : registre des fichiers vus illisible, repris vide')
    return registreVide()
  }

  /** Vide `lectures/` de ses fichiers (rien d'autre n'y est jamais posé). */
  const viderLecturesMontre = async (): Promise<void> => {
    let noms: string[]
    try {
      noms = await readdir(lectures)
    } catch {
      return
    }
    for (const nom of noms) await unlink(path.join(lectures, nom)).catch(() => undefined)
  }

  const annoncer = (montre: string, fichiers: FichierAnnonce[], erreur: string | null): void => {
    annonce = { id: ++numero, montre, fichiers, erreur }
    avertir(annonce)
  }

  /**
   * Un branchement, ou une relecture demandée (`demandee`) : la liste, les fichiers jamais vus recopiés, puis l'annonce
   * (ou l'erreur). Un branchement de la montre dont l'annonce porte encore des fichiers (la page en lit les copies, ou
   * pose sa question : un câble débranché puis rebranché aussitôt) ne vide ni ne remplace rien, comme la relecture
   * demandée : l'annonce est renvoyée telle quelle, même numéro (la page ignore celle déjà traitée), et la montre est
   * relue au relevé qui suit son traitement. Une autre montre, ou une annonce d'erreur, est remplacée.
   */
  const branchement = async (vue: MontreVue, demandee = false): Promise<void> => {
    journal(demandee ? 'montre relue à la demande' : 'montre branchée')
    if (!demandee && annonce !== null && annonce.montre === vue.nom && annonce.fichiers.length > 0) {
      journal('montre : annonce en cours gardée')
      aRelire = true
      avertir(annonce)
      return
    }
    aRelire = false
    try {
      const liste = await vue.lister()
      const nouveaux = fichiersNouveaux(liste, await lireRegistre(), vue.nom)
      await viderLecturesMontre()
      if (nouveaux.length === 0) {
        annonce = null
        journal('montre : rien de nouveau')
        return
      }
      await mkdir(lectures, { recursive: true })
      for (const lot of lotsDeRecopie(nouveaux)) {
        if (arretee) return
        await vue.recopier(lot.map((f) => f.nom), lectures, lot.reduce((s, f) => s + f.octets, 0))
      }
      // Chaque copie a la taille de l'original : une copie coupée n'est jamais annoncée.
      for (const f of nouveaux) {
        const taille = await stat(path.join(lectures, f.nom)).then((s) => s.size, () => -1)
        if (taille !== f.octets) throw new ErreurMontre(RAISONS_MONTRE.incomplete)
      }
      journal(`montre : ${nouveaux.length} fichier${nouveaux.length > 1 ? 's' : ''} nouveau${nouveaux.length > 1 ? 'x' : ''} recopié${nouveaux.length > 1 ? 's' : ''}`)
      if (!arretee) annoncer(vue.nom, nouveaux.map(({ nom, octets }) => ({ nom, octets })), null)
    } catch (e) {
      const raison = e instanceof ErreurMontre ? e.message : RAISONS_MONTRE.windows
      journal(`montre : lecture en échec (${raison})`)
      await viderLecturesMontre()
      if (!arretee) annoncer(vue.nom, [], raison)
    }
  }

  const releve = async (): Promise<void> => {
    if (source === null || arretee) return
    let vue: MontreVue | null | 'inconnu'
    try {
      vue = await source.regarder()
    } catch {
      vue = 'inconnu'
    }
    if (vue === 'inconnu' || arretee) return
    if (vue === null) {
      if (presente !== null) journal('montre débranchée')
      presente = null
      return
    }
    // Toujours branchée : déjà lue à son arrivée, sauf si ce branchement a gardé une annonce depuis traitée.
    if (presente === vue.nom && !(aRelire && annonce === null)) return
    presente = vue.nom
    await branchement(vue)
  }

  const regarder = (): Promise<void> => enFile(releve)

  const signaler = (): void => {
    if (arretee || source === null) return
    // Un relevé déjà attendu regroupe ce signal ; pendant les relances, un signal repart de zéro.
    if (regroupe) return
    if (minuteurSignal !== null) clearTimeout(minuteurSignal)
    regroupe = true
    const echeances = [ATTENTE_SIGNAL_MS, ...RELANCES_SIGNAL_MS]
    const attendre = (k: number, depuis: number): void => {
      minuteurSignal = setTimeout(() => {
        minuteurSignal = null
        regroupe = false
        if (arretee) return
        void regarder()
        if (k + 1 < echeances.length) attendre(k + 1, echeances[k])
      }, echeances[k] - depuis)
    }
    attendre(0, 0)
  }

  /**
   * La relecture demandée (lot 304) : la montre regardée tout de suite, et, branchée, lue comme à un branchement : ses
   * fichiers jamais traités (ceux laissés par « Pas maintenant » compris ; ni les vus, ni ceux en attente) recopiés et
   * annoncés. Dans la file, après un relevé ou une marque en cours. Une annonce encore en cours (des fichiers que la page
   * n'a pas tous marqués : elle en lit les copies, ou pose sa question) n'est ni vidée ni remplacée : la relecture la
   * rend telle quelle. Un relevé du guet qui vient d'annoncer juste avant le clic ne fait donc ni copie perdue ni
   * seconde question (relecture du lot 304).
   */
  const relire = (): Promise<Reponse<RelectureMontre>> =>
    enFile(async () => {
      const aucune: RelectureMontre = { montre: null, inconnu: false, annonce: null }
      if (source === null || arretee) return reussite(aucune)
      let vue: MontreVue | null | 'inconnu'
      try {
        vue = await source.regarder(true)
      } catch {
        vue = 'inconnu'
      }
      if (arretee) return reussite(aucune)
      if (vue === 'inconnu') return reussite({ ...aucune, inconnu: true })
      if (vue === null) {
        if (presente !== null) journal('montre débranchée')
        presente = null
        return reussite(aucune)
      }
      presente = vue.nom
      if (annonce !== null && annonce.fichiers.length > 0) return reussite({ montre: vue.nom, inconnu: false, annonce })
      await branchement(vue, true)
      return reussite({ montre: vue.nom, inconnu: false, annonce })
    })

  const suivant = (delai: number): void => {
    if (arretee || source === null) return
    minuteur = setTimeout(() => {
      minuteur = null
      void regarder().finally(() => suivant(rythmeMs))
    }, delai)
  }

  const etat = (): EtatMontre => ({ montre: presente, annonce })

  const marquer = async (argument: unknown): Promise<Reponse<number>> => {
    const { noms, issue } = champs(argument)
    if (!Array.isArray(noms) || !noms.every((n) => typeof n === 'string') || !['vu', 'attente', 'plusTard'].includes(issue as string)) {
      return echec('UNKNOWN', 'Message mal formé : « noms » (textes) et « issue » (vu, attente ou plusTard) sont attendus.')
    }
    return enFile(async () => {
      const courante = annonce
      if (courante === null) return reussite(0)
      const voulus = new Set(noms as string[])
      const traites: FichierAnnonce[] = []
      for (const f of courante.fichiers) {
        if (!voulus.has(f.nom)) continue
        const copie = path.join(lectures, f.nom)
        if (issue === 'attente') {
          // La copie part dans le dossier d'attente avant que le registre ne le dise : jamais d'attente sans son FIT.
          try {
            await deplacerSansEcraser(copie, path.join(dossier, DOSSIER_EN_ATTENTE, dossierDeMontre(courante.montre)), f.nom)
          } catch {
            journal('montre : copie en attente non gardée')
            continue
          }
        } else {
          await unlink(copie).catch(() => undefined)
        }
        traites.push(f)
      }
      if (issue !== 'plusTard' && traites.length > 0) {
        const registre = await lireRegistre()
        const table = Object.hasOwn(registre.montres, courante.montre) ? registre.montres[courante.montre] : {}
        for (const f of traites) table[cleFichier(f)] = issue as IssueFichier
        registre.montres[courante.montre] = table
        try {
          await mkdir(dossier, { recursive: true })
          await ecrireAtomique(fichierVus, new TextEncoder().encode(JSON.stringify(registre)))
        } catch {
          journal('montre : registre des fichiers vus non écrit')
          return echec('UNKNOWN', 'Le registre de la montre n’a pas pu être écrit.')
        }
      }
      const restants = courante.fichiers.filter((f) => !traites.includes(f))
      if (annonce === courante) annonce = restants.length === 0 ? null : { ...courante, fichiers: restants }
      return reussite(traites.length)
    })
  }

  /**
   * « Tout supprimer » (lot 252) : la coquille oublie ce qu'elle a gardé de la montre, registre des fichiers vus, copies
   * du dernier branchement, FIT en attente et FIT rangés ; l'annonce en cours tombe. La montre encore branchée
   * n'est pas relue d'elle-même (elle l'est au prochain branchement, ou par « Synchroniser ») : ses fichiers, tous
   * redevenus nouveaux, ne sont pas proposés pendant que l'application se recharge. Dans la file, après un relevé ou
   * une marque en cours. Rien n'est touché sur la montre.
   */
  const oublier = (): Promise<Reponse<null>> =>
    enFile(async () => {
      annonce = null
      // Pas même une relecture laissée par un rebranchement : la montre attend le prochain branchement.
      aRelire = false
      await viderLecturesMontre()
      try {
        await rm(fichierVus, { force: true })
        await rm(path.join(dossier, DOSSIER_EN_ATTENTE), { recursive: true, force: true })
        await rm(path.join(dossier, DOSSIER_RANGEES), { recursive: true, force: true })
      } catch {
        journal('montre : registre non effacé')
        return echec('UNKNOWN', 'Ce que la coquille a gardé de la montre n’a pas pu être effacé.')
      }
      journal('montre : registre effacé (remise à zéro)')
      return reussite(null)
    })

  const lireOctets = async (argument: unknown): Promise<Reponse<Uint8Array>> => {
    const { nom } = champs(argument)
    const f = annonce?.fichiers.find((x) => x.nom === nom)
    if (!f) return echec('NOT_FOUND', 'Ce fichier de la montre n’est pas annoncé.')
    try {
      return reussite(new Uint8Array(await readFile(path.join(lectures, f.nom))))
    } catch {
      return echec('NOT_FOUND', 'La copie de ce fichier de la montre est introuvable.')
    }
  }

  /** Les FIT en attente, toutes montres confondues, dans l'ordre des noms (lot 296) ; aucun dossier : aucun. */
  const listerAttente = async (): Promise<FitEnAttente[]> => {
    const racine = path.join(dossier, DOSSIER_EN_ATTENTE)
    const lister = (chemin: string) => readdir(chemin, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return []
      throw e
    })
    const trouves: FitEnAttente[] = []
    for (const montre of await lister(racine)) {
      if (!montre.isDirectory()) continue
      for (const e of await lister(path.join(racine, montre.name))) {
        if (!e.isFile() || !nomAdmis(e.name)) continue
        const octets = await stat(path.join(racine, montre.name, e.name)).then((s) => s.size, () => null)
        if (octets !== null) trouves.push({ montre: montre.name, nom: e.name, octets })
      }
    }
    return trouves.sort((a, b) => (a.montre + a.nom < b.montre + b.nom ? -1 : 1))
  }

  const attente = (): Promise<Reponse<FitEnAttente[]>> =>
    enFile(async () => {
      try {
        return reussite(await listerAttente())
      } catch {
        return echec('UNKNOWN', 'Les fichiers de la montre en attente ne se lisent pas.')
      }
    })

  /** Le FIT en attente que désigne la page, tel qu'il est listé à l'instant (jamais un chemin) ; `null` s'il n'y est plus. */
  const enAttente = async (argument: unknown): Promise<FitEnAttente | null> => {
    const { montre, nom, octets } = champs(argument)
    const liste = await listerAttente().catch(() => [])
    return liste.find((f) => f.montre === montre && f.nom === nom && f.octets === octets) ?? null
  }
  const attenteIntrouvable = () => echec('NOT_FOUND', 'Ce fichier de la montre n’est pas en attente.')
  const cheminAttente = (f: FitEnAttente): string => path.join(dossier, DOSSIER_EN_ATTENTE, f.montre, f.nom)

  const lireAttente = (argument: unknown): Promise<Reponse<Uint8Array>> =>
    enFile(async () => {
      const f = await enAttente(argument)
      if (f === null) return attenteIntrouvable()
      try {
        return reussite(new Uint8Array(await readFile(cheminAttente(f))))
      } catch {
        return echec('UNKNOWN', 'Ce fichier de la montre en attente ne se lit pas.')
      }
    })

  /**
   * Fin de l'attente d'un FIT, sa trace rangée et relue par la page (lot 296) : déplacé dans `rangees/`, puis marqué vu
   * au registre. Le déplacement d'abord : coupé entre les deux, le registre dit encore « attente », et le fichier de la
   * montre ne revient pas pour autant. Un déplacement impossible ne change rien.
   */
  const solder = (argument: unknown): Promise<Reponse<null>> =>
    enFile(async () => {
      const f = await enAttente(argument)
      if (f === null) return attenteIntrouvable()
      try {
        await deplacerSansEcraser(cheminAttente(f), path.join(dossier, DOSSIER_RANGEES, f.montre), f.nom)
      } catch {
        journal('montre : FIT en attente non rangé')
        return echec('UNKNOWN', 'Ce fichier de la montre n’a pas pu quitter l’attente.')
      }
      journal('montre : FIT en attente rangé')
      // Le nom sur la montre : sans le numéro pris par un FIT gardé à côté d'un autre du même nom (`nomDeRang`).
      const cles = [f.nom, f.nom.replace(/ \(\d+\)(?=\.[^.]*$)/, '')].map((nom) => cleFichier({ nom, octets: f.octets }))
      const registre = await lireRegistre()
      let change = false
      for (const [montre, table] of Object.entries(registre.montres)) {
        if (dossierDeMontre(montre) !== f.montre) continue
        for (const cle of cles) {
          if (!Object.hasOwn(table, cle) || table[cle] !== 'attente') continue
          table[cle] = 'vu'
          change = true
        }
      }
      if (!change) return reussite(null)
      try {
        await ecrireAtomique(fichierVus, new TextEncoder().encode(JSON.stringify(registre)))
      } catch {
        journal('montre : registre des fichiers vus non écrit')
        return echec('UNKNOWN', 'Le registre de la montre n’a pas pu être écrit.')
      }
      return reussite(null)
    })

  return {
    gestionnaires: {
      'montre:etat': async () => reussite(etat()),
      'montre:lireOctets': lireOctets,
      'montre:marquer': marquer,
      'montre:relire': relire,
      'montre:oublier': oublier,
      'montre:attente': attente,
      'montre:lireAttente': lireAttente,
      'montre:solder': solder,
    },
    demarrer() {
      if (source === null) return
      // Ce qu'une coupure aurait laissé : la montre branchée sera de toute façon relue.
      void enFile(viderLecturesMontre)
      suivant(PREMIER_RELEVE_MS)
    },
    arreter() {
      arretee = true
      if (minuteur !== null) clearTimeout(minuteur)
      minuteur = null
      if (minuteurSignal !== null) clearTimeout(minuteurSignal)
      minuteurSignal = null
    },
    regarder,
    signaler,
    etat,
  }
}

/** La source de la montre d'après l'environnement, et les réglages du guet. */
export type ChoixMontre = { source: SourceMontre | null; rythmeMs: number }

/** Ce qui lit la vraie montre : Windows PowerShell, et le relevé des appareils qui le fait partir (`pnputil`). */
export type OutilsWindows = { lancer: LancerScript; releve: ReleveAppareils | null }

/**
 * Hors du mode d'essai : la vraie montre, par Windows PowerShell (sous Windows seulement). En mode d'essai :
 * `TRACKER_BANC_MONTRE=<dossier>` (fausse montre, panne de copie par `TRACKER_BANC_MONTRE_PANNE=copie`), `=mtp` (vraie
 * montre, lecture seule) ; sans elle, aucune montre, et ni Windows PowerShell ni `pnputil` ne sont jamais lancés.
 */
export function montreDepuisEnvironnement(
  env: Record<string, string | undefined>,
  outils: () => OutilsWindows,
  journal: (message: string) => void = () => undefined,
  plateforme: string = process.platform,
): ChoixMontre {
  const reelle = (): SourceMontre | null => {
    if (plateforme !== 'win32') return null
    const { lancer, releve } = outils()
    return sourcePowershell(lancer, { releve })
  }
  const brut = env.TRACKER_BANC_MONTRE_RYTHME_MS?.trim() ?? ''
  const essai = env.TRACKER_BANC === '1'
  const rythmeMs = essai && /^\d+$/.test(brut) && Number(brut) >= 100 ? Number(brut) : RYTHME_MONTRE_MS
  if (!essai) return { source: reelle(), rythmeMs }
  const choix = env.TRACKER_BANC_MONTRE?.trim() ?? ''
  if (choix === '') return { source: null, rythmeMs }
  if (choix.toLowerCase() === 'mtp') {
    journal('montre d\'essai : la vraie, en lecture seule')
    return { source: reelle(), rythmeMs }
  }
  const panneCopie = env.TRACKER_BANC_MONTRE_PANNE?.trim() === 'copie'
  journal(`montre d'essai : un dossier${panneCopie ? ', première copie en panne' : ''}`)
  return { source: sourceDossier(path.resolve(choix), 'Montre d\'essai', { panneCopie }), rythmeMs }
}
