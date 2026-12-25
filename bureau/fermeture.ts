// Avant de fermer la fenêtre ou de recharger la page : l'attente de la réponse de la page (écritures vidées, lots 232 et
// 249), et la question posée quand elle tient encore quelque chose (brouillon, import, synchronisation ; lot 341).
// Sans Electron, pour être testé ; `main.ts` branche la fenêtre et la boîte de dialogue. Textes en français, écrits ici
// (l'application n'a pas d'autre langue) : la page ne donne que la raison, jamais une phrase.

/** Ce que la page tient encore, joint à sa réponse : un échange en cours, avec ou sans brouillon à côté. */
export type RaisonFermeture = {
  enCours: 'synchronisation' | 'import'
  /** Vrai si la session ouverte a aussi des modifications non enregistrées. */
  brouillon: boolean
}

/**
 * La raison jointe à la réponse de la page ; `null` pour tout ce qui n'en est pas une : rien en cours, page d'une
 * version d'avant, forme inconnue. La fermeture suit alors son cours d'avant (question du brouillon comprise).
 */
export function lireRaison(recu: unknown): RaisonFermeture | null {
  if (typeof recu !== 'object' || recu === null) return null
  const { enCours, brouillon } = recu as { enCours?: unknown; brouillon?: unknown }
  if (enCours !== 'synchronisation' && enCours !== 'import') return null
  return { enCours, brouillon: brouillon === true }
}

/** Le départ demandé : la croix de la fenêtre, ou un rechargement au clavier (F5, Ctrl+R). */
export type Depart = 'fermeture' | 'rechargement'

export type QuestionFermeture = {
  message: string
  detail: string
  /** Le bouton qui part. */
  partir: string
  /** Le bouton qui reste, pris par défaut et par Échap. */
  rester: string
}

const DETAIL_BROUILLON = 'Les modifications de la session ouverte ne sont pas enregistrées.'

/** La question d'un brouillon seul, sans raison donnée par la page. */
export const QUESTION_BROUILLON: QuestionFermeture = {
  message: 'Quitter sans enregistrer ?',
  detail: DETAIL_BROUILLON,
  partir: 'Quitter',
  rester: 'Rester',
}

const EN_COURS: Record<RaisonFermeture['enCours'], { constat: string; suite: string }> = {
  synchronisation: {
    constat: "La synchronisation n'est pas finie.",
    suite: "Ce qui n'est pas encore passé partira à la prochaine synchronisation.",
  },
  import: {
    constat: "L'import n'est pas fini.",
    suite: 'Les sessions pas encore rangées seront à importer de nouveau.',
  },
}

/** La question d'un échange en cours ; un brouillon à côté est dit avec lui, pour ne demander qu'une fois. */
export function questionEchange(raison: RaisonFermeture, depart: Depart): QuestionFermeture {
  const { constat, suite } = EN_COURS[raison.enCours]
  const partir = depart === 'fermeture' ? 'Quitter' : 'Recharger'
  return {
    message: `${constat} ${partir} quand même ?`,
    detail: raison.brouillon ? `${suite}\n\n${DETAIL_BROUILLON}` : suite,
    partir,
    rester: 'Rester',
  }
}

/** Attente la plus longue de la réponse de la page, en millisecondes. */
export const DELAI_VIDAGE_MS = 5000

export type AttentePage = {
  /** La raison donnée par la page, `null` sans raison ou sans réponse avant le plafond. */
  reponse: Promise<RaisonFermeture | null>
  /** À appeler à la réponse de la page ; sans effet après la première, ou une fois le plafond passé. */
  repondre(recu: unknown): void
}

/**
 * Demande à la page de vider ses écritures et attend sa réponse, au plus `plafondMs` : une page figée ne retient pas la
 * fermeture, et aucune question n'est posée en son nom.
 */
export function attendreLaPage(demander: () => void, journal: (ligne: string) => void, plafondMs = DELAI_VIDAGE_MS): AttentePage {
  let repondre: AttentePage['repondre'] = () => undefined
  const reponse = new Promise<RaisonFermeture | null>((fin) => {
    let finie = false
    const finir = (ligne: string, raison: RaisonFermeture | null) => {
      if (finie) return
      finie = true
      clearTimeout(plafond)
      journal(ligne)
      fin(raison)
    }
    const plafond = setTimeout(() => finir(`écritures non confirmées après ${plafondMs / 1000} s`, null), plafondMs)
    repondre = (recu) => finir('écritures vidées', lireRaison(recu))
  })
  demander()
  return { reponse, repondre: (recu) => repondre(recu) }
}
