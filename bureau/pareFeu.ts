// Le pare-feu de Windows, vu du sans-fil (`sansFil.ts`). Fichier réduit, lot 250-2 : les seuls types et constantes
// dont le serveur a besoin. Le relevé du pare-feu (un Windows PowerShell sans droits, jugé ici en TypeScript pur) et
// l'autorisation (Tracker relancé élevé, qui pose ses propres règles) viennent au lot 250-5. D'ici là, le serveur ne
// reçoit ni `lirePareFeu` ni `autoriserPareFeu` : il retombe sur l'essai d'auto-connexion, dont l'« ouvert » devient
// « inconnu » (un essai du PC vers lui-même ne voit pas un blocage du réseau).

/** Ce que le pare-feu laisse passer : `bloque` s'affirme ; `inconnu` quand rien n'a pu être lu. */
export type PareFeu = 'ouvert' | 'bloque' | 'inconnu'

/** Jugement du relevé ; `reparable` : l'autorisation de Tracker suffirait à ouvrir. */
export type JugementPareFeu = { pareFeu: PareFeu; reparable: boolean }

/**
 * Relevé qui n'a pas pu être lu, et pourquoi, en français : délai dépassé, code de sortie, sortie illisible. Rien de
 * personnel (ni chemin, ni contenu de la sortie) : la raison va au journal.
 */
export type ReleveRate = { raison: string }

/** Ce que rend une lecture du pare-feu : le jugement, ou la raison de l'échec. */
export type LecturePareFeu = JugementPareFeu | ReleveRate

/** Vrai si la lecture a échoué. */
export const releveRate = (lecture: LecturePareFeu): lecture is ReleveRate => 'raison' in lecture

export type IssueAutorisation = 'accordee' | 'refusee' | 'echec'

/** Issue de la demande d'autorisation ; `detail` dit pourquoi elle a échoué, en français. */
export type ResultatAutorisation = { issue: IssueAutorisation; detail?: string }

/** Ports TCP essayés par le serveur à partir du premier quand il est pris : l'autorisation les couvre tous. */
export const ESSAIS_PORT = 10

/** Ce que le serveur écoute. */
export type ContexteEcoute = {
  adresses: readonly string[]
  port: number
  /** Port UDP de la découverte, `null` sans découverte. */
  portSonde: number | null
}
