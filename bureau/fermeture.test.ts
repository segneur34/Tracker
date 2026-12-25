import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELAI_VIDAGE_MS, QUESTION_BROUILLON, attendreLaPage, lireRaison, questionEchange } from './fermeture'

describe('raison donnée par la page (lot 341)', () => {
  it('synchronisation ou import, avec ou sans brouillon', () => {
    expect(lireRaison({ enCours: 'synchronisation', brouillon: false })).toEqual({ enCours: 'synchronisation', brouillon: false })
    expect(lireRaison({ enCours: 'import', brouillon: true })).toEqual({ enCours: 'import', brouillon: true })
    expect(lireRaison({ enCours: 'import' })).toEqual({ enCours: 'import', brouillon: false })
  })

  it('tout le reste vaut une réponse sans raison', () => {
    for (const recu of [undefined, null, 'import', 3, [], {}, { enCours: 'autre' }, { brouillon: true }]) expect(lireRaison(recu)).toBeNull()
  })
})

describe('question posée', () => {
  it('sans raison : le texte du brouillon, inchangé', () => {
    expect(QUESTION_BROUILLON).toEqual({
      message: 'Quitter sans enregistrer ?',
      detail: 'Les modifications de la session ouverte ne sont pas enregistrées.',
      partir: 'Quitter',
      rester: 'Rester',
    })
  })

  it("dit l'échange en cours", () => {
    expect(questionEchange({ enCours: 'synchronisation', brouillon: false }, 'fermeture')).toEqual({
      message: "La synchronisation n'est pas finie. Quitter quand même ?",
      detail: "Ce qui n'est pas encore passé partira à la prochaine synchronisation.",
      partir: 'Quitter',
      rester: 'Rester',
    })
    expect(questionEchange({ enCours: 'import', brouillon: false }, 'fermeture').message).toBe("L'import n'est pas fini. Quitter quand même ?")
  })

  it("un brouillon et un échange à la fois : les deux sont dits", () => {
    const { message, detail } = questionEchange({ enCours: 'synchronisation', brouillon: true }, 'fermeture')
    expect(message).toBe("La synchronisation n'est pas finie. Quitter quand même ?")
    expect(detail).toContain("Ce qui n'est pas encore passé partira à la prochaine synchronisation.")
    expect(detail).toContain(QUESTION_BROUILLON.detail)
  })

  it('F5 et Ctrl+R : la même question, pour un rechargement', () => {
    expect(questionEchange({ enCours: 'synchronisation', brouillon: false }, 'rechargement')).toMatchObject({
      message: "La synchronisation n'est pas finie. Recharger quand même ?",
      partir: 'Recharger',
    })
  })
})

describe('attente de la page', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('demande à la page, puis rend la raison de sa réponse ; seule la première compte', async () => {
    const demander = vi.fn()
    const lignes: string[] = []
    const attente = attendreLaPage(demander, (l) => lignes.push(l))
    expect(demander).toHaveBeenCalledTimes(1)
    attente.repondre({ enCours: 'synchronisation', brouillon: true })
    attente.repondre(null)
    expect(await attente.reponse).toEqual({ enCours: 'synchronisation', brouillon: true })
    await vi.advanceTimersByTimeAsync(DELAI_VIDAGE_MS)
    expect(lignes).toEqual(['écritures vidées'])
  })

  it("réponse sans raison (rien en cours, ou page d'une version d'avant) : rien à demander", async () => {
    const attente = attendreLaPage(() => undefined, () => undefined)
    attente.repondre(undefined)
    expect(await attente.reponse).toBeNull()
  })

  it('page figée : rendue sans raison au plafond de 5 s, pas avant ; une réponse tardive ne change rien', async () => {
    const lignes: string[] = []
    let rendue: unknown = 'attente'
    const attente = attendreLaPage(() => undefined, (l) => lignes.push(l))
    void attente.reponse.then((r) => { rendue = r })
    await vi.advanceTimersByTimeAsync(4999)
    expect(rendue).toBe('attente')
    await vi.advanceTimersByTimeAsync(1)
    expect(rendue).toBeNull()
    attente.repondre({ enCours: 'import', brouillon: false })
    expect(await attente.reponse).toBeNull()
    expect(lignes).toEqual(['écritures non confirmées après 5 s'])
  })
})
