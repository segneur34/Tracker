// Index des fonctions exportées de `src/` et de `bureau/` : le nom, le fichier (donc le dossier) et la première ligne de
// son commentaire. Il sert à trouver ce qui existe déjà avant d'écrire une fonction utilitaire.
//
//   node outils/fonctions.mjs <mots…>     cherche (sans casse ni accents) dans le nom, le commentaire et le chemin ; tous les mots
//   node outils/fonctions.mjs --generer   réécrit outils/fonctions.index.txt
//   node outils/fonctions.mjs --verifier  code 1 si l'index n'est plus celui du code (ce que contrôle `npm run verif`)
//
// L'index (`outils/fonctions.index.txt`) est versionné, trié, en LF, sans numéro de ligne : il ne change que quand une
// fonction exportée apparaît, disparaît, change de fichier ou de commentaire, et se fusionne ligne à ligne. Ne jamais le
// lire en entier (plus de mille lignes) : l'interroger. Sans dépendance ajoutée (`sources.mjs`).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RACINE, chargerLecteur, comparer, fichiersDeZone, langageDe, parcourirArbre } from './sources.mjs'

export const FICHIER_INDEX = path.join(RACINE, 'outils', 'fonctions.index.txt')
export const COMMANDE_GENERER = 'node outils/fonctions.mjs --generer'
const ENTETE = `# Fonctions exportées de src/ et bureau/ : nom | fichier | première ligne de son commentaire. Généré par \`${COMMANDE_GENERER}\` ; l'interroger par \`node outils/fonctions.mjs <mots>\`.`
const LONGUEUR_COMMENTAIRE = 100
/** Nombre de lignes rendues par une recherche. */
export const MAX_RESULTATS = 30

/** Texte sans accents ni majuscules, pour chercher sans y penser. */
export const normaliser = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Première ligne utile du commentaire collé juste avant `decalage` (un bloc `/** … *\/` ou une suite de `//`), ou `''`.
 * Une ligne blanche entre le commentaire et la déclaration les sépare.
 */
export function commentaireAvant(texte, decalage) {
  const avant = texte.slice(0, decalage).trimEnd()
  if (texte.slice(avant.length, decalage).split('\n').length > 2) return ''
  const propre = (l) => l.trim().replace(/^\*+\s?/, '').trim()
  const utile = (l) => l !== '' && !l.startsWith('@') && !/^[-=─*\s]+$/.test(l) && !/^[-=─]{3,}/.test(l)
  let lignes = []
  if (avant.endsWith('*/')) {
    const debut = avant.lastIndexOf('/*')
    if (debut < 0) return ''
    lignes = avant.slice(debut + 2, -2).split('\n').map(propre)
  } else {
    const brutes = avant.split('\n')
    for (let i = brutes.length - 1; i >= 0 && brutes[i].trim().startsWith('//'); i--) lignes.unshift(brutes[i].trim().replace(/^\/\/+\s?/, '').trim())
  }
  const premiere = lignes.find(utile) ?? ''
  return premiere.length > LONGUEUR_COMMENTAIRE ? premiere.slice(0, LONGUEUR_COMMENTAIRE - 1).trimEnd() + '…' : premiere
}

const estFonction = (init) => init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression'
const ENVELOPPES = new Set(['memo', 'forwardRef'])

/** Fonctions exportées d'un texte (`[{ nom, commentaire }]`), d'après son arbre de syntaxe. */
export function fonctionsExportees(texte, ast) {
  const rendu = new Map()
  const ajouter = (nom, decalage) => {
    if (nom && !rendu.has(nom)) rendu.set(nom, { nom, commentaire: commentaireAvant(texte, decalage) })
  }
  parcourirArbre(ast, (n) => {
    if (n.type !== 'ExportNamedDeclaration' && n.type !== 'ExportDefaultDeclaration') return undefined
    const d = n.declaration
    if (d?.type === 'FunctionDeclaration') ajouter(d.id?.name, n.start)
    else if (n.type === 'ExportNamedDeclaration' && d?.type === 'VariableDeclaration') {
      for (const v of d.declarations) {
        if (v.id?.type !== 'Identifier') continue
        const envelope = v.init?.type === 'CallExpression' && ENVELOPPES.has(v.init.callee?.name ?? v.init.callee?.property?.name)
        if (estFonction(v.init) || envelope) ajouter(v.id.name, n.start)
      }
    }
    return false
  })
  return [...rendu.values()]
}

/** Texte de l'index : une ligne par fonction, triée par fichier puis par nom, entête comprise, terminée par un saut de ligne. */
export function construireIndex(entrees) {
  const lignes = [...entrees]
    .sort((a, b) => comparer(a.fichier, b.fichier) || comparer(a.nom, b.nom))
    .map((e) => (e.commentaire ? `${e.nom} | ${e.fichier} | ${e.commentaire}` : `${e.nom} | ${e.fichier}`))
  return [ENTETE, ...lignes].join('\n') + '\n'
}

/**
 * Lignes de l'index qui contiennent tous les mots (sans casse ni accents) : `{ lignes, total }`, `lignes` plafonné.
 * Les mots sont cherchés dans la ligne entière : nom, chemin (donc dossier) et commentaire.
 */
export function chercher(texteIndex, mots, max = MAX_RESULTATS) {
  const voulus = mots.map(normaliser).filter(Boolean)
  const trouvees = texteIndex
    .split('\n')
    .filter((l) => l !== '' && !l.startsWith('#'))
    .filter((l) => {
      const n = normaliser(l)
      return voulus.every((m) => n.includes(m))
    })
  return { lignes: trouvees.slice(0, max), total: trouvees.length }
}

/** Ce qui sépare deux index : `{ ajoutees, retirees }` (lignes), pour dire en une phrase ce qui a bougé. */
export function ecartsDIndex(attendu, present) {
  const a = new Set(attendu.split('\n'))
  const p = new Set(present.split('\n'))
  return { ajoutees: [...a].filter((l) => !p.has(l) && l !== ''), retirees: [...p].filter((l) => !a.has(l) && l !== '') }
}

/** Index du dépôt, tel que le code le donne aujourd'hui. */
export async function indexDuDepot(racine = RACINE) {
  const parseAst = await chargerLecteur()
  const entrees = []
  for (const zone of ['src', 'bureau']) {
    for (const f of fichiersDeZone(zone, racine)) {
      const texte = fs.readFileSync(path.join(racine, f), 'utf8')
      if (!/\bexport\b/.test(texte)) continue
      const ast = parseAst(texte, { lang: langageDe(f) })
      for (const e of fonctionsExportees(texte, ast)) entrees.push({ ...e, fichier: f })
    }
  }
  return construireIndex(entrees)
}

// ---------- commande ----------
const lanceEnCommande = process.argv[1] !== undefined && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()

if (lanceEnCommande) {
  const args = process.argv.slice(2)
  if (args.includes('--generer')) {
    const index = await indexDuDepot()
    fs.writeFileSync(FICHIER_INDEX, index)
    console.log(`Index écrit : ${index.split('\n').length - 2} fonctions exportées (outils/fonctions.index.txt).`)
  } else if (args.includes('--verifier')) {
    const attendu = await indexDuDepot()
    const present = fs.existsSync(FICHIER_INDEX) ? fs.readFileSync(FICHIER_INDEX, 'utf8') : ''
    if (attendu === present) console.log('index des fonctions à jour')
    else {
      const { ajoutees, retirees } = ecartsDIndex(attendu, present)
      console.log(`  index des fonctions périmé (${ajoutees.length} lignes à ajouter, ${retirees.length} à retirer) : \`${COMMANDE_GENERER}\``)
      for (const l of ajoutees.slice(0, 3)) console.log(`    + ${l.slice(0, 150)}`)
      for (const l of retirees.slice(0, 3)) console.log(`    - ${l.slice(0, 150)}`)
      process.exit(1)
    }
  } else if (args.length === 0) {
    console.log('Usage : node outils/fonctions.mjs <mots…>   (sans casse ni accents ; nom, commentaire et chemin)')
    console.log(`        ${COMMANDE_GENERER}   réécrit l'index`)
  } else {
    if (!fs.existsSync(FICHIER_INDEX)) {
      console.error(`Pas d'index : \`${COMMANDE_GENERER}\``)
      process.exit(1)
    }
    const { lignes, total } = chercher(fs.readFileSync(FICHIER_INDEX, 'utf8'), args)
    if (total === 0) console.log('Rien. Essayer un mot plus court ou un autre mot de la même idée.')
    for (const l of lignes) console.log(l)
    if (total > lignes.length) console.log(`… et ${total - lignes.length} autres : ajouter un mot pour préciser.`)
  }
}
