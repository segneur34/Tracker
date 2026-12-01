import { describe, expect, it } from 'vitest'
import { PLAFOND_FICHIER_MS, avisFichiersLents, dureesDuRapport, rapportLents } from './verif.mjs'

const nommer = (chemin) => chemin.replace(/^\/depot\//, '')

/** Rapport JSON de vitest réduit à ce que lit la vérification. */
const rapport = (...fichiers) => ({
  testResults: fichiers.map(([nom, debut, fin, tests]) => ({
    name: `/depot/${nom}`,
    startTime: debut,
    endTime: fin,
    assertionResults: tests.map(([title, duration, ancestorTitles = []]) => ({ title, duration, ancestorTitles })),
  })),
})

describe('durées du rapport de vitest', () => {
  it('lit la durée de chaque fichier et de chaque test, du plus long au plus court', () => {
    const d = dureesDuRapport(
      rapport(
        ['a.test.ts', 1000, 1500, [['un', 200], ['deux', 300, ['groupe']]]],
        ['b.test.ts', 1000, 4000, [['trois', 2900]]],
      ),
      nommer,
    )
    expect(d.fichiers).toEqual([
      { fichier: 'b.test.ts', ms: 3000 },
      { fichier: 'a.test.ts', ms: 500 },
    ])
    expect(d.tests).toEqual([
      { fichier: 'b.test.ts', nom: 'trois', ms: 2900 },
      { fichier: 'a.test.ts', nom: 'groupe > deux', ms: 300 },
      { fichier: 'a.test.ts', nom: 'un', ms: 200 },
    ])
  })

  it('sans début ni fin, un fichier dure la somme de ses tests ; un test sauté (sans durée) ne compte pas', () => {
    const d = dureesDuRapport(rapport(['a.test.ts', undefined, undefined, [['un', 120], ['sauté', null], ['deux', 80]]]), nommer)
    expect(d.fichiers).toEqual([{ fichier: 'a.test.ts', ms: 200 }])
    expect(d.tests.map((t) => t.nom)).toEqual(['un', 'deux'])
  })

  it('un rapport vide ne rend rien', () => {
    expect(dureesDuRapport({}, nommer)).toEqual({ fichiers: [], tests: [] })
    expect(dureesDuRapport(null, nommer)).toEqual({ fichiers: [], tests: [] })
  })
})

describe('avis des fichiers de test trop longs', () => {
  const f = (fichier, s) => ({ fichier, ms: s * 1000 })

  it('le plafond est de 8 s', () => {
    expect(PLAFOND_FICHIER_MS).toBe(8000)
  })

  it('aucun avis quand tout reste sous le plafond, le plafond lui-même compris', () => {
    expect(avisFichiersLents([f('a', 8), f('b', 2)])).toBeNull()
    expect(avisFichiersLents([])).toBeNull()
  })

  it('nomme les trois plus longs avec leur durée, compte les autres, et renvoie au guide', () => {
    const lents = [f('a.test.ts', 30), f('b.test.ts', 17.1), f('c.test.ts', 13.8), f('d.test.ts', 10.9), f('e.test.ts', 8.6), f('f.test.ts', 2)]
    expect(avisFichiersLents(lents)).toBe(
      '  fichiers de test de plus de 8,0 s : a.test.ts 30,0 s, b.test.ts 17,1 s, c.test.ts 13,8 s, et 2 autres (docs/DEVELOPPER.md, « Vérifier »)',
    )
    expect(avisFichiersLents(lents.slice(0, 4))).toContain('c.test.ts 13,8 s, et 1 autre (')
    expect(avisFichiersLents([f('a.test.ts', 9)])).toBe('  fichiers de test de plus de 8,0 s : a.test.ts 9,0 s (docs/DEVELOPPER.md, « Vérifier »)')
  })

  it('le plafond se passe en paramètre', () => {
    expect(avisFichiersLents([f('a.test.ts', 3)], 2000)).toContain('plus de 2,0 s : a.test.ts 3,0 s')
  })
})

describe('--lents', () => {
  it('liste les dix plus longs, fichiers puis tests, avec la part du temps cumulé', () => {
    // Douze fichiers de 12 s à 1 s (78 s en tout) : les dix premiers en portent 75 s, soit 96 %.
    const fichiers = Array.from({ length: 12 }, (_, i) => ({ fichier: `f${12 - i}.test.ts`, ms: (12 - i) * 1000 }))
    const tests = [
      { fichier: 'f12.test.ts', nom: 'groupe > lent', ms: 3000 },
      { fichier: 'f1.test.ts', nom: 'rapide', ms: 1000 },
    ]
    const lignes = rapportLents({ fichiers, tests })
    expect(lignes).toHaveLength(1 + 10 + 1 + 2)
    expect(lignes[0]).toBe('fichiers les plus longs : 10 sur 12, 96 % des 78,0 s cumulées')
    expect(lignes[1]).toBe('    12,0 s  f12.test.ts')
    expect(lignes[10]).toBe('     3,0 s  f3.test.ts')
    expect(lignes[11]).toBe('tests les plus longs : 2 sur 2, 100 % des 4,0 s cumulées')
    expect(lignes[12]).toBe('     3,0 s  f12.test.ts > groupe > lent')
  })

  it('sans test, rien ne divise par zéro', () => {
    expect(rapportLents({ fichiers: [], tests: [] })).toEqual(['fichiers les plus longs : 0 sur 0, 0 % des 0,0 s cumulées', 'tests les plus longs : 0 sur 0, 0 % des 0,0 s cumulées'])
  })
})
