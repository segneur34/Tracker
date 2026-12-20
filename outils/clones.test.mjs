import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ECARTES } from './clones-ecartes.mjs'
import { FENETRE, comparerAuReleve, compterZone, estEcarte, lignesSignificatives, messageDeHausse, trouverClones } from './clones.mjs'
import { RACINE, chargerLecteur } from './sources.mjs'

const parseAst = await chargerLecteur()

/** Lignes déjà normalisées d'un faux fichier : `n` lignes toutes différentes, à partir de la `depart`-ième lettre. */
const lettres = 'abcdefghijklmnopqrstuvwxyz'
const bloc = (n, depart = 0) => Array.from({ length: n }, (_, i) => `appeler${lettres[(depart + i) % 26]}${lettres[Math.floor((depart + i) / 26)]}(valeur)`)
const fichier = (f, ...morceaux) => ({ f, lignes: morceaux.flat().map((t, i) => ({ ln: i + 1, t })) })

describe('lecture d\'un fichier pour la comparaison', () => {
  const lire = (texte, lang = 'ts') => lignesSignificatives(texte, lang, parseAst)

  it('masque les textes et les nombres, retire commentaires, imports et ponctuation seule', () => {
    const lignes = lire(["import { a } from './a'", '// un commentaire', 'const taille = 12 // fin', 'const nom = "bonjour"', 'if (taille) {', '}', '/* bloc', 'sur deux lignes */', 'rendre(nom)'].join('\n'))
    expect(lignes).toEqual([
      { ln: 3, t: 'const taille = N' },
      { ln: 4, t: 'const nom = S' },
      { ln: 5, t: 'if (taille) {' },
      { ln: 9, t: 'rendre(nom)' },
    ])
  })

  it('ne distingue pas deux copies qui ne diffèrent que par leurs textes et leurs nombres', () => {
    const a = lire('const x = f("un", 1)\nutiliser(x)')
    const b = lire('const x = f("deux", 22)\nutiliser(x)')
    expect(a.map((l) => l.t)).toEqual(b.map((l) => l.t))
  })

  it('masque le texte d\'un élément JSX et d\'un gabarit', () => {
    const lignes = lire('const v = <p>Du texte ici</p>\nconst g = `a ${x} b`', 'tsx')
    expect(lignes.map((l) => l.t)).toEqual(['const v = <p>X</p>', 'const g = TxT'])
  })
})

describe('blocs recopiés', () => {
  it(`trouve un bloc d'au moins ${FENETRE} lignes recopié dans un autre fichier, avec ses numéros de ligne`, () => {
    const commun = bloc(12)
    const clones = trouverClones([fichier('a.ts', bloc(5, 40), commun), fichier('b.ts', commun, bloc(3, 80))])
    expect(clones).toHaveLength(1)
    expect(clones[0]).toMatchObject({ n: 12, a: 'a.ts', aL: [6, 17], b: 'b.ts', bL: [1, 12] })
  })

  it(`ne dit rien d'un bloc plus court que ${FENETRE} lignes`, () => {
    const commun = bloc(FENETRE - 1)
    expect(trouverClones([fichier('a.ts', commun), fichier('b.ts', commun)])).toEqual([])
  })

  it('ne confond pas une suite de lignes toutes pareilles avec une copie', () => {
    const pareil = Array.from({ length: 12 }, () => 'appeler(valeur)')
    expect(trouverClones([fichier('a.ts', pareil), fichier('b.ts', pareil)])).toEqual([])
  })

  it('trouve un bloc répété dans le même fichier, sans compter un bloc avec lui-même', () => {
    const commun = bloc(10)
    const clones = trouverClones([fichier('a.ts', commun, bloc(4, 60), commun)])
    expect(clones).toHaveLength(1)
    expect(clones[0]).toMatchObject({ n: 10, a: 'a.ts', aL: [1, 10], b: 'a.ts', bL: [15, 24] })
    expect(trouverClones([fichier('a.ts', commun)])).toEqual([])
  })

  it('compte chaque copie, et une ligne prise dans plusieurs blocs une seule fois', () => {
    const commun = bloc(10)
    const zone = compterZone(trouverClones([fichier('a.ts', commun), fichier('b.ts', commun), fichier('c.ts', commun)]), [])
    expect(zone.fichiers).toEqual({ 'a.ts': 10, 'b.ts': 10, 'c.ts': 10 })
    expect(zone.lignes).toBe(30)
  })
})

describe('copies voulues et ressemblances de hasard', () => {
  it('écarte une paire dans les deux sens, un fichier avec lui-même et un dossier entier', () => {
    const ecartes = [
      { a: 'x/a.ts', b: 'x/b.ts', raison: 'essai' },
      { a: 'donnees.ts', b: 'donnees.ts', raison: 'essai' },
      { a: 'gel/', b: 'src/original.ts', raison: 'essai' },
    ]
    expect(estEcarte('x/a.ts', 'x/b.ts', ecartes)).toBe(true)
    expect(estEcarte('x/b.ts', 'x/a.ts', ecartes)).toBe(true)
    expect(estEcarte('x/a.ts', 'x/c.ts', ecartes)).toBe(false)
    expect(estEcarte('donnees.ts', 'donnees.ts', ecartes)).toBe(true)
    expect(estEcarte('donnees.ts', 'autre.ts', ecartes)).toBe(false)
    expect(estEcarte('gel/vieux.ts', 'src/original.ts', ecartes)).toBe(true)
  })

  it('ne compte pas les blocs d\'une paire écartée', () => {
    const commun = bloc(10)
    const blocs = trouverClones([fichier('a.ts', commun), fichier('b.ts', commun)])
    expect(compterZone(blocs, [{ a: 'a.ts', b: 'b.ts', raison: 'essai' }]).lignes).toBe(0)
    expect(compterZone(blocs, []).lignes).toBe(20)
  })

  it('chaque entrée de la liste a sa raison et désigne des fichiers qui existent', () => {
    for (const e of ECARTES) {
      expect(e.raison?.length, `${e.a} <> ${e.b} : raison`).toBeGreaterThan(10)
      for (const chemin of [e.a, e.b]) {
        const existe = fs.existsSync(path.join(RACINE, chemin))
        expect(existe, `${chemin} n'existe plus : retirer ou corriger l'entrée de outils/clones-ecartes.mjs`).toBe(true)
      }
    }
  })
})

describe('cliquet par zone', () => {
  const figé = { src: { lignes: 100, fichiers: { 'a.ts': 60, 'b.ts': 40 } }, outils: { lignes: 10, fichiers: { 'o.mjs': 10 } } }

  it('laisse passer un compte égal ou en baisse, et le dit', () => {
    const jour = { src: { lignes: 80, fichiers: { 'a.ts': 40, 'b.ts': 40 } }, outils: { lignes: 10, fichiers: { 'o.mjs': 10 } } }
    const { hausses, baisses } = comparerAuReleve(jour, figé)
    expect(hausses).toEqual([])
    expect(baisses).toEqual([{ zone: 'src', figé: 100, jour: 80 }])
  })

  it('refuse une hausse et nomme les fichiers qui ont grossi, même nouveaux', () => {
    const jour = { src: { lignes: 118, fichiers: { 'a.ts': 60, 'b.ts': 40, 'nouveau.ts': 18 } }, bureau: { lignes: 0, fichiers: {} } }
    const { hausses } = comparerAuReleve(jour, figé)
    expect(hausses).toEqual([{ zone: 'src', figé: 100, jour: 118, grossis: ['nouveau.ts'] }])
  })

  it('un échec nomme les paires neuves des deux côtés et dit quoi faire', () => {
    const commun = bloc(12)
    const blocs = trouverClones([fichier('a.ts', commun), fichier('nouveau.ts', bloc(2, 70), commun)])
    const texte = messageDeHausse({ zone: 'src', figé: 0, jour: 24, grossis: ['nouveau.ts'] }, blocs).join('\n')
    expect(texte).toContain('a.ts:1-12  <>  nouveau.ts:3-14')
    expect(texte).toContain('outils/clones-ecartes.mjs')
    expect(texte).toContain('node outils/clones.mjs --figer')
  })

  it('une zone absente du relevé figé part de zéro', () => {
    const { hausses } = comparerAuReleve({ bureau: { lignes: 3, fichiers: { 'x.ts': 3 } } }, {})
    expect(hausses).toEqual([{ zone: 'bureau', figé: 0, jour: 3, grossis: ['x.ts'] }])
  })
})
