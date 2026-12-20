// Détecteur de blocs recopiés : des suites d'au moins `FENETRE` lignes de code identiques à deux endroits du dépôt.
//
//   node outils/clones.mjs [zone]       les paires de chaque zone (src, bureau, outils) ou d'une seule, les plus longues d'abord
//   node outils/clones.mjs --figer      réécrit outils/clones.json avec les nombres d'aujourd'hui
//   node outils/clones.mjs --controle   ce que fait `npm run verif` : refuse une zone qui dépasse son nombre figé
//
// Une ligne compte quand elle fait partie d'un bloc recopié ailleurs (chaque copie compte : retirer une copie retire les
// deux comptes). Sont ignorés pour la comparaison : commentaires, imports, textes et nombres (masqués), lignes de
// ponctuation seule. Le nombre de lignes de chaque zone est figé dans `outils/clones.json` et ne peut que baisser, sur
// le patron de `styles-en-ligne.mjs` ; une baisse se garde en la figeant. Les copies voulues et les ressemblances de
// hasard sont écartées dans `outils/clones-ecartes.mjs`, une raison chacune. Sans dépendance ajoutée (`sources.mjs`).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ECARTES } from './clones-ecartes.mjs'
import { ZONES, RACINE, chargerLecteur, comparer, fichiersDeZone, langageDe, parcourirArbre } from './sources.mjs'

/** Longueur minimale, en lignes de code, d'un bloc recopié. */
export const FENETRE = 8
/** Au moins ce nombre de lignes différentes dans une fenêtre (sinon : une suite de lignes toutes pareilles). */
const LIGNES_DISTINCTES = 4
/** Au-delà, une même fenêtre vue à plus d'endroits n'est comparée que sur ses premiers (un motif répété partout). */
const OCCURRENCES_MAX = 30

export const FICHIER_RELEVE = path.join(RACINE, 'outils', 'clones.json')
export const COMMANDE_FIGER = 'node outils/clones.mjs --figer'

// ---------- lecture d'un fichier ----------

/**
 * Lignes de code d'un texte, prêtes à être comparées : `[{ ln, t }]` (numéro de ligne d'origine, texte normalisé).
 * `parseAst` est le lecteur de `sources.mjs`.
 */
export function lignesSignificatives(texte, lang, parseAst) {
  const ast = parseAst(texte, { lang })
  const masques = []
  const importsPlage = []
  parcourirArbre(ast, (n) => {
    if (n.type === 'ImportDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source) || n.type === 'ExportAllDeclaration') {
      importsPlage.push([n.start, n.end])
      return false
    }
    if (n.type === 'Literal') {
      masques.push([n.start, n.end, typeof n.value === 'number' ? 'N' : 'S'])
      return false
    }
    if (n.type === 'TemplateElement') {
      masques.push([n.start, n.end, 'T'])
      return false
    }
    if (n.type === 'JSXText') {
      if (texte.slice(n.start, n.end).trim()) masques.push([n.start, n.end, 'X'])
      return false
    }
    return undefined
  })
  masques.sort((a, b) => a[0] - b[0])
  // Texte masqué, sauts de ligne gardés : les numéros de ligne restent ceux du fichier.
  let sortie = ''
  let pos = 0
  for (const [debut, fin, marque] of masques) {
    if (debut < pos) continue
    sortie += texte.slice(pos, debut)
    sortie += marque + '\n'.repeat(texte.slice(debut, fin).split('\n').length - 1)
    pos = fin
  }
  sortie += texte.slice(pos)
  // Numéro de ligne d'un décalage, par recherche dans les débuts de ligne.
  const debuts = [0]
  for (let i = 0; i < texte.length; i++) if (texte.charCodeAt(i) === 10) debuts.push(i + 1)
  const ligneDe = (decalage) => {
    let bas = 0
    let haut = debuts.length - 1
    while (bas < haut) {
      const milieu = (bas + haut + 1) >> 1
      if (debuts[milieu] <= decalage) bas = milieu
      else haut = milieu - 1
    }
    return bas + 1
  }
  const lignesImports = new Set()
  for (const [debut, fin] of importsPlage) for (let l = ligneDe(debut); l <= ligneDe(fin); l++) lignesImports.add(l)
  sortie = sortie.replace(/\/\*[\s\S]*?\*\//g, (m) => '\n'.repeat(m.split('\n').length - 1)).replace(/\/\/[^\n]*/g, '')
  const rendu = []
  sortie.split('\n').forEach((brute, i) => {
    const ln = i + 1
    if (lignesImports.has(ln)) return
    const t = brute.replace(/\s+/g, ' ').trim()
    if (!t || !/[A-Za-z_$]{2,}/.test(t)) return // vide ou ponctuation seule
    if (/^<\/[\w.]+>$/.test(t)) return // fermeture d'un élément JSX
    rendu.push({ ln, t })
  })
  return rendu
}

// ---------- comparaison ----------

/**
 * Blocs recopiés entre les fichiers donnés (`[{ f, lignes }]`) : `[{ n, a, aL: [de, à], b, bL: [de, à] }]`, les plus
 * longs d'abord. `n` est le nombre de lignes de code du bloc ; `aL` et `bL` sont des numéros de ligne du fichier.
 */
export function trouverClones(fichiers, fenetre = FENETRE) {
  const fenetres = new Map()
  fichiers.forEach((d, fi) => {
    for (let i = 0; i + fenetre <= d.lignes.length; i++) {
      const morceau = d.lignes.slice(i, i + fenetre).map((x) => x.t)
      if (new Set(morceau).size < LIGNES_DISTINCTES) continue
      const cle = morceau.join('\n')
      let liste = fenetres.get(cle)
      if (!liste) fenetres.set(cle, (liste = []))
      liste.push([fi, i])
    }
  })
  // Chaque paire de fenêtres identiques tombe sur une diagonale (fichier, fichier, décalage) ; les fenêtres qui se
  // suivent sur une même diagonale forment un seul bloc.
  const diagonales = new Map()
  for (const liste of fenetres.values()) {
    if (liste.length < 2) continue
    const vues = liste.length > OCCURRENCES_MAX ? liste.slice(0, OCCURRENCES_MAX) : liste
    for (let x = 0; x < vues.length; x++) {
      for (let y = x + 1; y < vues.length; y++) {
        let [fa, ia] = vues[x]
        let [fb, ib] = vues[y]
        if (fa > fb || (fa === fb && ia > ib)) [fa, ia, fb, ib] = [fb, ib, fa, ia]
        if (fa === fb && ib - ia < fenetre) continue // chevauchement avec soi-même
        const cle = `${fa}|${fb}|${ib - ia}`
        let debuts = diagonales.get(cle)
        if (!debuts) diagonales.set(cle, (debuts = []))
        debuts.push(ia)
      }
    }
  }
  const blocs = []
  for (const [cle, debuts] of diagonales) {
    const [fa, fb, decalage] = cle.split('|').map(Number)
    debuts.sort((x, y) => x - y)
    const clore = (premier, dernier) => {
      const la = fichiers[fa].lignes
      const lb = fichiers[fb].lignes
      blocs.push({
        n: dernier - premier + fenetre,
        a: fichiers[fa].f,
        aL: [la[premier].ln, la[dernier + fenetre - 1].ln],
        b: fichiers[fb].f,
        bL: [lb[premier + decalage].ln, lb[dernier + decalage + fenetre - 1].ln],
        // Indices dans les lignes de code, pour compter sans double emploi.
        _a: [premier, dernier + fenetre - 1],
        _b: [premier + decalage, dernier + decalage + fenetre - 1],
      })
    }
    let premier = debuts[0]
    let precedent = debuts[0]
    for (let i = 1; i < debuts.length; i++) {
      if (debuts[i] === precedent + 1) precedent = debuts[i]
      else {
        clore(premier, precedent)
        premier = precedent = debuts[i]
      }
    }
    clore(premier, precedent)
  }
  return blocs.sort((x, y) => y.n - x.n || comparer(x.a + x.aL[0], y.a + y.aL[0]))
}

const correspond = (motif, fichier) => motif === fichier || (motif.endsWith('/') && fichier.startsWith(motif))

/** Cette paire de fichiers est-elle écartée (copie voulue ou ressemblance de hasard) ? */
export function estEcarte(a, b, ecartes = ECARTES) {
  return ecartes.some((e) => (correspond(e.a, a) && correspond(e.b, b)) || (correspond(e.a, b) && correspond(e.b, a)))
}

/**
 * Compte d'une zone : lignes en double par fichier et au total, blocs gardés. Les blocs écartés ne comptent pas.
 * Une ligne prise dans plusieurs blocs ne compte qu'une fois.
 */
export function compterZone(blocs, ecartes = ECARTES) {
  const gardes = blocs.filter((b) => !estEcarte(b.a, b.b, ecartes))
  const couvertes = new Map()
  const marquer = (fichier, [de, a]) => {
    let s = couvertes.get(fichier)
    if (!s) couvertes.set(fichier, (s = new Set()))
    for (let i = de; i <= a; i++) s.add(i)
  }
  for (const b of gardes) {
    marquer(b.a, b._a)
    marquer(b.b, b._b)
  }
  const fichiers = {}
  let lignes = 0
  for (const [f, s] of [...couvertes].sort(([x], [y]) => comparer(x, y))) {
    fichiers[f] = s.size
    lignes += s.size
  }
  return { lignes, fichiers, blocs: gardes }
}

/**
 * Compare le relevé du jour au relevé figé (`{ zone: { lignes, fichiers } }`). Rend les zones qui dépassent (avec les
 * fichiers qui ont grossi) et celles qui ont baissé.
 */
export function comparerAuReleve(relevé, figé) {
  const hausses = []
  const baisses = []
  for (const [zone, jour] of Object.entries(relevé)) {
    const ref = figé?.[zone]?.lignes ?? 0
    if (jour.lignes > ref) {
      const grossis = Object.entries(jour.fichiers)
        .filter(([f, n]) => n > (figé?.[zone]?.fichiers?.[f] ?? 0))
        .map(([f]) => f)
      hausses.push({ zone, figé: ref, jour: jour.lignes, grossis })
    } else if (jour.lignes < ref) baisses.push({ zone, figé: ref, jour: jour.lignes })
  }
  return { hausses, baisses }
}

const plage = (f, [de, a]) => `${f}:${de}-${a}`

/** Lignes d'échec : les blocs qui touchent un fichier grossi (`n` plus grands d'abord), et quoi faire. */
export function messageDeHausse(hausse, blocs, maxBlocs = 8) {
  const grossis = new Set(hausse.grossis)
  const concernes = blocs.filter((b) => grossis.has(b.a) || grossis.has(b.b))
  const lignes = [`  doublons : ${hausse.zone}/ passe de ${hausse.figé} à ${hausse.jour} lignes recopiées (le compte ne fait que baisser)`]
  for (const b of concernes.slice(0, maxBlocs)) lignes.push(`    ${String(b.n).padStart(3)} lignes  ${plage(b.a, b.aL)}  <>  ${plage(b.b, b.bL)}`)
  if (concernes.length > maxBlocs) lignes.push(`    et ${concernes.length - maxBlocs} autres (node outils/clones.mjs ${hausse.zone})`)
  lignes.push(`  à faire : reprendre l'original (import ou aide commune) au lieu de recopier ; une copie voulue ou une ressemblance`)
  lignes.push(`  de hasard s'écarte dans outils/clones-ecartes.mjs avec sa raison ; \`${COMMANDE_FIGER}\` seulement si la hausse est voulue`)
  return lignes
}

// ---------- relevé du dépôt ----------

/** Relevé de toutes les zones (ou des seules données) : `{ zone: { lignes, fichiers, blocs } }`. */
export async function releverZones(zones = Object.keys(ZONES), racine = RACINE) {
  const parseAst = await chargerLecteur()
  const rendu = {}
  for (const zone of zones) {
    const fichiers = []
    for (const f of fichiersDeZone(zone, racine)) {
      try {
        fichiers.push({ f, lignes: lignesSignificatives(fs.readFileSync(path.join(racine, f), 'utf8'), langageDe(f), parseAst) })
      } catch (e) {
        throw new Error(`${f} : lecture impossible (${e.message})`, { cause: e })
      }
    }
    rendu[zone] = compterZone(trouverClones(fichiers))
  }
  return rendu
}

/** Ce qui s'écrit dans `clones.json` : par zone, le total et le détail par fichier. */
export const formeFigee = (releve) =>
  Object.fromEntries(Object.entries(releve).map(([zone, z]) => [zone, { lignes: z.lignes, fichiers: z.fichiers }]))

export function lireReleveFige(fichier = FICHIER_RELEVE) {
  try {
    return JSON.parse(fs.readFileSync(fichier, 'utf8'))
  } catch {
    return null
  }
}

// ---------- commande ----------
const lanceEnCommande = process.argv[1] !== undefined && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()

if (lanceEnCommande) {
  const args = process.argv.slice(2)
  const zoneDemandee = args.find((a) => !a.startsWith('--'))
  if (zoneDemandee && !(zoneDemandee in ZONES)) {
    console.error(`Zone inconnue « ${zoneDemandee} » (${Object.keys(ZONES).join(', ')}).`)
    process.exit(1)
  }
  const debut = performance.now()
  const releve = await releverZones(zoneDemandee ? [zoneDemandee] : undefined)
  const ms = Math.round(performance.now() - debut)
  if (args.includes('--figer')) {
    fs.writeFileSync(FICHIER_RELEVE, JSON.stringify(formeFigee(releve), null, 2) + '\n')
    const resume = Object.entries(releve).map(([z, r]) => `${z} ${r.lignes}`).join(', ')
    console.log(`Relevé figé : lignes recopiées ${resume} (outils/clones.json).`)
  } else if (args.includes('--controle')) {
    const { hausses, baisses } = comparerAuReleve(releve, lireReleveFige())
    for (const h of hausses) console.log(messageDeHausse(h, releve[h.zone].blocs).join('\n'))
    for (const b of baisses) console.log(`  doublons : ${b.zone}/ baisse de ${b.figé} à ${b.jour} lignes (\`${COMMANDE_FIGER}\` garde le gain)`)
    if (!hausses.length && !baisses.length) console.log('doublons : comptes figés respectés')
    process.exit(hausses.length ? 1 : 0)
  } else {
    for (const [zone, r] of Object.entries(releve)) {
      console.log(`${zone} : ${r.lignes} lignes recopiées, ${r.blocs.length} blocs (${ms} ms au total)`)
      for (const b of r.blocs.slice(0, 40)) console.log(`  ${String(b.n).padStart(3)}  ${plage(b.a, b.aL)}  <>  ${plage(b.b, b.bL)}`)
      if (r.blocs.length > 40) console.log(`  et ${r.blocs.length - 40} autres`)
    }
  }
}
