import { describe, expect, it } from 'vitest'
import { MAX_RESULTATS, chercher, commentaireAvant, construireIndex, ecartsDIndex, fonctionsExportees, normaliser } from './fonctions.mjs'
import { chargerLecteur } from './sources.mjs'

const parseAst = await chargerLecteur()
const exportees = (texte, lang = 'ts') => fonctionsExportees(texte, parseAst(texte, { lang }))

describe('fonctions exportées d\'un fichier', () => {
  it('prend les fonctions, les flèches et les composants enveloppés, avec la première ligne du commentaire', () => {
    const texte = [
      '/** Durée en `h:mm`. Suite du',
      ' * commentaire sur une autre ligne. */',
      'export function formatClock(ms: number): string { return "" }',
      '',
      '// Deux lignes de commentaire',
      '// simple, la première suffit.',
      'export const aireDuCercle = (r: number) => r * r',
      'export const Carte = memo(function Carte() { return null })',
      'export async function lireTout() {}',
      '',
      'export const PI = 3.14',
      'export const options = { a: 1 }',
      'export interface Truc { a: number }',
      'function interne() {}',
    ].join('\n')
    expect(exportees(texte)).toEqual([
      { nom: 'formatClock', commentaire: 'Durée en `h:mm`. Suite du' },
      { nom: 'aireDuCercle', commentaire: 'Deux lignes de commentaire' },
      { nom: 'Carte', commentaire: '' },
      { nom: 'lireTout', commentaire: '' },
    ])
  })

  it('ne rattache pas un commentaire séparé de la déclaration par une ligne blanche', () => {
    const texte = '/** Séparé. */\n\nexport function seule() {}'
    expect(exportees(texte)).toEqual([{ nom: 'seule', commentaire: '' }])
  })

  it('ignore les balises et les filets du commentaire', () => {
    const texte = '/**\n * @param x une valeur\n */\nexport function a(x) {}\n\n// ---------- section ----------\n// Vraie phrase.\nexport function b() {}'
    expect(exportees(texte)).toEqual([
      { nom: 'a', commentaire: '' },
      { nom: 'b', commentaire: 'Vraie phrase.' },
    ])
  })

  it('coupe un commentaire trop long', () => {
    const texte = `/** ${'mot '.repeat(60)} */\nexport function longue() {}`
    expect(commentaireAvant(texte, texte.indexOf('export')).length).toBeLessThanOrEqual(100)
  })
})

describe('index', () => {
  const entrees = [
    { nom: 'zebre', fichier: 'src/z.ts', commentaire: 'Dernier.' },
    { nom: 'beta', fichier: 'src/a.ts', commentaire: '' },
    { nom: 'alpha', fichier: 'src/a.ts', commentaire: 'Premier mot du commentaire.' },
  ]

  it('est trié par fichier puis par nom, en LF, sans numéro de ligne, et ne dépend pas de l\'ordre d\'entrée', () => {
    const texte = construireIndex(entrees)
    const lignes = texte.split('\n')
    expect(lignes.slice(1, 4)).toEqual(['alpha | src/a.ts | Premier mot du commentaire.', 'beta | src/a.ts', 'zebre | src/z.ts | Dernier.'])
    expect(texte.endsWith('\n') && !texte.includes('\r')).toBe(true)
    expect(construireIndex([...entrees].reverse())).toBe(texte)
  })

  it('dit ce qui a bougé entre deux index', () => {
    const avant = construireIndex(entrees)
    const apres = construireIndex([...entrees, { nom: 'neuve', fichier: 'src/n.ts', commentaire: '' }])
    expect(ecartsDIndex(apres, avant)).toEqual({ ajoutees: ['neuve | src/n.ts'], retirees: [] })
    expect(ecartsDIndex(avant, apres)).toEqual({ ajoutees: [], retirees: ['neuve | src/n.ts'] })
  })
})

describe('recherche', () => {
  const index = construireIndex([
    { nom: 'formatDuration', fichier: 'src/core/units.ts', commentaire: 'Formate une durée en millisecondes' },
    { nom: 'formatClock', fichier: 'src/core/units.ts', commentaire: 'Durée en h:mm:ss' },
    { nom: 'useSessionLibrary', fichier: 'src/hooks/useSessionLibrary.ts', commentaire: 'La bibliothèque des sessions' },
  ])

  it('cherche sans casse ni accents dans le nom, le commentaire et le chemin, tous les mots exigés', () => {
    expect(chercher(index, ['DUREE']).total).toBe(2)
    expect(chercher(index, ['bibliotheque']).lignes).toEqual(['useSessionLibrary | src/hooks/useSessionLibrary.ts | La bibliothèque des sessions'])
    expect(chercher(index, ['hooks']).total).toBe(1)
    expect(chercher(index, ['duree', 'clock']).lignes).toHaveLength(1)
    expect(chercher(index, ['introuvable']).total).toBe(0)
  })

  it('ne lit pas l\'entête et plafonne la sortie en disant combien il en reste', () => {
    const beaucoup = construireIndex(Array.from({ length: 80 }, (_, i) => ({ nom: `fonction${i}`, fichier: 'src/x.ts', commentaire: '' })))
    const r = chercher(beaucoup, ['fonction'])
    expect(r.lignes).toHaveLength(MAX_RESULTATS)
    expect(r.total).toBe(80)
    expect(chercher(beaucoup, ['genere']).total).toBe(0)
  })

  it('normalise les accents et les majuscules', () => {
    expect(normaliser('Énergie à Pied')).toBe('energie a pied')
  })
})
