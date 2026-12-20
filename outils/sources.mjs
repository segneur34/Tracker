// Pièces communes aux outils qui lisent le code source (`clones.mjs`, `fonctions.mjs`) : la liste des fichiers par
// zone et le lecteur de syntaxe. Sans dépendance ajoutée : le lecteur est celui de Vite (`rolldown/parseAst`, déjà
// installé par lui), chargé à la demande.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Dossiers jamais parcourus (installés, construits, ou sorties d'une relecture). */
const IGNORES = new Set(['node_modules', 'dist', 'sortie', 'build', '.git', 'sondes-relecture', 'sondes-audit'])

/** Les zones de code : le dossier, et ce qui y compte comme du code (tests et déclarations de types exclus). */
export const ZONES = {
  src: { dossier: 'src', garde: (nom) => /\.tsx?$/.test(nom) && !/\.test\.tsx?$/.test(nom) && !/\.d\.ts$/.test(nom) },
  bureau: { dossier: 'bureau', garde: (nom) => /\.ts$/.test(nom) && !/\.test\.ts$/.test(nom) && !/\.d\.ts$/.test(nom) },
  outils: { dossier: 'outils', garde: (nom) => /\.mjs$/.test(nom) && !/\.test\.mjs$/.test(nom) },
}

/** Chemins relatifs (avec des `/`, triés) des fichiers de code d'une zone. */
export function fichiersDeZone(zone, racine = RACINE) {
  const { dossier, garde } = ZONES[zone]
  const rendu = []
  const parcourir = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const chemin = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!IGNORES.has(e.name)) parcourir(chemin)
      } else if (garde(e.name)) rendu.push(path.relative(racine, chemin).split(path.sep).join('/'))
    }
  }
  parcourir(path.join(racine, dossier))
  return rendu.sort()
}

/** Le lecteur de syntaxe (`parseAst(texte, { lang })`), chargé une fois. */
let lecteur = null
export async function chargerLecteur() {
  if (lecteur) return lecteur
  let module
  try {
    module = await import('rolldown/parseAst')
  } catch {
    module = await import('vite')
  }
  lecteur = module.parseAst
  return lecteur
}

/** Langage du lecteur d'après le nom du fichier. */
export const langageDe = (fichier) => (fichier.endsWith('.tsx') ? 'tsx' : fichier.endsWith('.mjs') ? 'js' : 'ts')

/** Parcourt un arbre : `rappel(noeud, parent)` ; `false` en retour n'en visite pas les enfants. */
export function parcourirArbre(noeud, rappel, parent = null) {
  if (!noeud || typeof noeud !== 'object') return
  if (Array.isArray(noeud)) {
    for (const c of noeud) parcourirArbre(c, rappel, parent)
    return
  }
  let suite = parent
  if (noeud.type) {
    if (rappel(noeud, parent) === false) return
    suite = noeud
  }
  for (const k in noeud) if (k !== 'start' && k !== 'end' && k !== 'type') parcourirArbre(noeud[k], rappel, suite)
}

/** Comparaison par code de caractère : même tri sur tous les postes (jamais celui des réglages régionaux). */
export const comparer = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
