// Vérification en une commande : lint, tests et build (ou typecheck) lancés ensemble, sortie courte.
//
//   node outils/verif.mjs                      complet : lint + vitest run mélangé + (tsc -b && vite build)
//   node outils/verif.mjs --rapide             tsc -b + lint + vitest run --changed (sans build, ordre fixe)
//   node outils/verif.mjs --noms <fichier>     écrit aussi la liste triée « fichier > describe > test »
//   node outils/verif.mjs --tests <motifs…>    passe les motifs (fichiers ou noms) à vitest
//   node outils/verif.mjs --lents              après le passage, les dix fichiers et les dix tests les plus longs
//
// Durée des tests : la passe dure autant que son fichier de test le plus long (les fichiers tournent côte à côte). En
// mode complet, un fichier qui dépasse `PLAFOND_FICHIER_MS` est nommé sur une ligne de plus, sans jamais faire échouer
// (une durée dépend de la charge du poste) ; `--lents` dit où part le temps, avec la part du temps cumulé.
//
// Mode complet : les tests passent dans un ordre mélangé, d'une graine tirée à chaque passage (`VERIF_GRAINE=<n>`
// pour l'imposer) ; un test qui dépend de l'ordre échoue un jour, et la sortie dit alors la graine et la commande
// qui rejoue le même ordre. `--rapide` et `npm test` gardent l'ordre fixe.
//
// Les deux modes vérifient aussi les documents vivants : chaque fichier ou nom cité existe (`outils/docs-cites.mjs`) et la
// carte `docs/INVENTAIRE.md` colle au disque (`outils/docs-inventaire.mjs`).
//
// Le code est contrôlé aussi : les blocs recopiés ne dépassent pas leurs comptes figés (`outils/clones.mjs`, par zone) et
// l'index des fonctions exportées est à jour (`outils/fonctions.mjs`).
//
// Tout passe : 6 ou 7 lignes (une de plus pour un fichier de test trop long). Sinon : seulement les échecs. Code de sortie 1 si un outil échoue ; un avertissement de
// lint fait échouer (`--deny-warnings`). Sans dépendance.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Racine du dépôt, lettre de lecteur en capitale : un dossier courant « c:\… » fait échouer vitest.
let RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
RACINE = RACINE.replace(/^[a-z]:/, (l) => l.toUpperCase())

/**
 * Dossier `node_modules` qui porte les outils : celui de la racine, sinon le premier au-dessus. Une copie de travail
 * d'un lot (`.claude/worktrees/<nom>/`) n'a pas le sien : elle prend celui du dépôt principal, comme le fait Node.
 */
const modulesDe = (depart) => {
  for (let dossier = depart; ; dossier = dirname(dossier)) {
    if (existsSync(join(dossier, 'node_modules', 'vitest', 'vitest.mjs'))) return join(dossier, 'node_modules')
    if (dirname(dossier) === dossier) return join(depart, 'node_modules')
  }
}
const MODULES = modulesDe(RACINE)

const BIN = {
  vitest: join(MODULES, 'vitest', 'vitest.mjs'),
  oxlint: join(MODULES, 'oxlint', 'bin', 'oxlint'),
  tsc: join(MODULES, 'typescript', 'bin', 'tsc'),
  vite: join(MODULES, 'vite', 'bin', 'vite.js'),
}

const MAX_TESTS_DETAILLES = 5
const LIGNES_PAR_TEST = 10

/**
 * Plafond de durée d'un fichier de test, en ms. La passe dure autant que son fichier le plus long : au-delà de 8 s,
 * un fichier pèse sur toute la vérification et mérite d'être regardé (attente d'horloge, calcul refait par chaque
 * test, fichier à couper). Un simple avis, jamais un échec.
 */
export const PLAFOND_FICHIER_MS = 8000

/** Nombre de fichiers nommés par l'avis de durée ; les autres sont comptés. */
const LENTS_NOMMES = 3

/** Nombre de fichiers et de tests listés par `--lents`. */
const LENTS_LISTES = 10

// ---------- arguments ----------
const args = process.argv.slice(2)
const rapide = args.includes('--rapide')
const lents = args.includes('--lents')
let fichierNoms = null
const motifs = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--noms') fichierNoms = args[++i]
  else if (args[i] === '--tests') {
    while (i + 1 < args.length && !args[i + 1].startsWith('--')) motifs.push(args[++i])
  }
}

/** Graine de l'ordre mélangé (mode complet seulement) : `VERIF_GRAINE` si elle est donnée, sinon tirée au hasard. */
const graineImposee = Number.parseInt(String(process.env.VERIF_GRAINE ?? '').trim(), 10)
const GRAINE = rapide ? null : Number.isInteger(graineImposee) && graineImposee > 0 ? graineImposee : 1 + Math.floor(Math.random() * 99_999)

// ---------- outils ----------
/** Lance `node <script> …` dans la racine ; renvoie sortie, code et durée (ms). Rien n'est affiché. */
function lancer(script, argv) {
  const debut = performance.now()
  return new Promise((ok) => {
    const enfant = spawn(process.execPath, [script, ...argv], { cwd: RACINE, env: { ...process.env, FORCE_COLOR: '0' } })
    let out = ''
    let err = ''
    enfant.stdout.on('data', (d) => (out += d))
    enfant.stderr.on('data', (d) => (err += d))
    enfant.on('error', (e) => ok({ out, err: err + String(e), code: 1, ms: performance.now() - debut }))
    enfant.on('close', (code) => ok({ out, err, code: code ?? 1, ms: performance.now() - debut }))
  })
}

const secondes = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s'
const milliers = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
const ECHAP = String.fromCharCode(27)
const sansCouleur = (s) => s.split(ECHAP).map((p, i) => (i === 0 ? p : p.replace(/^\[[0-9;]*m/, ''))).join('')
const relatif = (chemin) => resolve(chemin).slice(RACINE.length + 1).replace(/\\/g, '/')

// ---------- durées des tests ----------
/**
 * Durées lues dans le rapport JSON de vitest : chaque fichier (de son début à sa fin dans son processus, sinon la
 * somme de ses tests) et chaque test, en ms, du plus long au plus court. `nommer` rend le chemin affiché d'un fichier.
 */
export function dureesDuRapport(rapport, nommer = relatif) {
  const fichiers = []
  const tests = []
  for (const f of rapport?.testResults ?? []) {
    const fichier = nommer(f.name)
    const sesTests = (f.assertionResults ?? []).filter((t) => Number.isFinite(t.duration))
    for (const t of sesTests) tests.push({ fichier, nom: [...(t.ancestorTitles ?? []), t.title].join(' > '), ms: t.duration })
    const ms = f.endTime - f.startTime
    fichiers.push({ fichier, ms: Number.isFinite(ms) && ms >= 0 ? ms : sesTests.reduce((s, t) => s + t.duration, 0) })
  }
  const parDuree = (a, b) => b.ms - a.ms || (a.fichier < b.fichier ? -1 : a.fichier > b.fichier ? 1 : 0)
  return { fichiers: fichiers.sort(parDuree), tests: tests.sort(parDuree) }
}

/**
 * Ligne d'avis des fichiers de test qui dépassent le plafond (les plus longs nommés, les autres comptés), ou `null`
 * quand aucun ne le dépasse. `fichiers` est trié du plus long au plus court.
 */
export function avisFichiersLents(fichiers, plafondMs = PLAFOND_FICHIER_MS) {
  const lents = fichiers.filter((f) => f.ms > plafondMs)
  if (!lents.length) return null
  const nommes = lents.slice(0, LENTS_NOMMES).map((f) => `${f.fichier} ${secondes(f.ms)}`)
  const reste = lents.length > LENTS_NOMMES ? `, et ${lents.length - LENTS_NOMMES} autre${lents.length - LENTS_NOMMES > 1 ? 's' : ''}` : ''
  return `  fichiers de test de plus de ${secondes(plafondMs)} : ${nommes.join(', ')}${reste} (docs/DEVELOPPER.md, « Vérifier »)`
}

/** Lignes de `--lents` : les fichiers et les tests les plus longs, et la part du temps cumulé qu'ils portent. */
export function rapportLents({ fichiers, tests }, n = LENTS_LISTES) {
  const pourcent = (part, total) => (total > 0 ? Math.round((100 * part) / total) : 0)
  const bloc = (titre, liste, ligne) => {
    const tete = liste.slice(0, n)
    const total = liste.reduce((s, x) => s + x.ms, 0)
    const part = tete.reduce((s, x) => s + x.ms, 0)
    return [
      `${titre} les plus longs : ${tete.length} sur ${milliers(liste.length)}, ${pourcent(part, total)} % des ${secondes(total)} cumulées`,
      ...tete.map((x) => `  ${secondes(x.ms).padStart(8)}  ${ligne(x)}`.slice(0, 200)),
    ]
  }
  return [...bloc('fichiers', fichiers, (f) => f.fichier), ...bloc('tests', tests, (t) => `${t.fichier} > ${t.nom}`)]
}

/** Ports du banc (4191 à 4199) qui écoutent : un serveur Vite voisin fait échouer vitest. */
function portsDuBanc() {
  const sonde = (port) =>
    new Promise((ok) => {
      const s = connect({ port, host: '127.0.0.1' })
      const fin = (v) => {
        s.destroy()
        ok(v)
      }
      s.setTimeout(500, () => fin(false))
      s.on('connect', () => fin(true))
      s.on('error', () => fin(false))
    })
  return Promise.all([4191, 4192, 4193, 4194, 4195, 4196, 4197, 4198, 4199].map(async (p) => ((await sonde(p)) ? p : 0))).then((l) =>
    l.filter(Boolean),
  )
}

// ---------- briques ----------
async function briqueLint() {
  const r = await lancer(BIN.oxlint, ['-f', 'json', '--deny-warnings'])
  const lignes = []
  let n = 0
  try {
    const j = JSON.parse(r.out)
    for (const d of j.diagnostics ?? []) {
      n++
      const l = d.labels?.[0]?.span
      lignes.push(`  ${d.filename}:${l?.line ?? '?'}  ${d.code}  ${d.message}`)
    }
  } catch {
    return { ok: false, ms: r.ms, resume: 'lint : sortie illisible', details: [sansCouleur(r.out + r.err).split('\n').slice(0, 10).join('\n')] }
  }
  if (n === 0 && r.code === 0) return { ok: true, ms: r.ms, resume: `lint : propre (${secondes(r.ms)})`, details: [] }
  return {
    ok: r.code === 0, // `--deny-warnings` : un avertissement fait quitter oxlint en 1
    ms: r.ms,
    resume: `lint : ${n} avertissement${n > 1 ? 's' : ''} (${secondes(r.ms)})`,
    details: lignes.length > 15 ? [...lignes.slice(0, 15), `  et ${lignes.length - 15} autres`] : lignes,
  }
}

async function briqueDocuments() {
  const [cites, carte] = await Promise.all([lancer(join(RACINE, 'outils', 'docs-cites.mjs'), []), lancer(join(RACINE, 'outils', 'docs-inventaire.mjs'), [])])
  const ms = Math.max(cites.ms, carte.ms)
  if (cites.code === 0 && carte.code === 0) return { ok: true, ms, resume: `documents : renvois et carte des fichiers à jour (${secondes(ms)})`, details: [] }
  const details = [cites, carte]
    .filter((x) => x.code !== 0)
    .flatMap((x) => sansCouleur(x.out + x.err).trim().split('\n').slice(0, 20))
  return { ok: false, ms, resume: `documents : renvois faux (${secondes(ms)})`, details }
}

/**
 * Le code lui-même : les blocs recopiés ne dépassent pas les comptes figés (`outils/clones.mjs`) et l'index des
 * fonctions exportées est celui du code (`outils/fonctions.mjs`). Chaque outil dit lui-même quoi faire.
 */
async function briqueSource() {
  const [clones, index] = await Promise.all([
    lancer(join(RACINE, 'outils', 'clones.mjs'), ['--controle']),
    lancer(join(RACINE, 'outils', 'fonctions.mjs'), ['--verifier']),
  ])
  const ms = Math.max(clones.ms, index.ms)
  const lignes = (x) => sansCouleur(x.out + x.err).trim().split('\n').filter((l) => l.startsWith('  ')).slice(0, 14)
  if (clones.code === 0 && index.code === 0) {
    return { ok: true, ms, resume: `source : doublons dans leurs comptes figés, index des fonctions à jour (${secondes(ms)})`, details: lignes(clones) }
  }
  const details = [clones, index].flatMap((x) => (x.code === 0 ? [] : x.out.trim() === '' ? sansCouleur(x.err).trim().split('\n').slice(0, 10) : lignes(x)))
  return { ok: false, ms, resume: `source : ${clones.code !== 0 ? 'doublons en hausse' : ''}${clones.code !== 0 && index.code !== 0 ? ', ' : ''}${index.code !== 0 ? 'index des fonctions périmé' : ''} (${secondes(ms)})`, details }
}

async function briqueTsc() {
  let r = await lancer(BIN.tsc, ['-b'])
  // La coquille Windows (`bureau/`) se vérifie à part, seulement là où ses dépendances sont installées.
  if (r.code === 0 && existsSync(join(RACINE, 'bureau', 'node_modules', 'electron'))) {
    const coquille = await lancer(BIN.tsc, ['-p', 'bureau', '--noEmit'])
    r = { ...coquille, ms: r.ms + coquille.ms }
  }
  if (r.code === 0) return { ok: true, ms: r.ms, details: [] }
  const erreurs = sansCouleur(r.out + r.err)
    .split('\n')
    .filter((l) => /error TS\d+/.test(l))
    .map((l) => '  ' + l.trim())
  return { ok: false, ms: r.ms, details: erreurs.length ? erreurs : [sansCouleur(r.out + r.err).trim()] }
}

async function briqueBuild() {
  const t = await briqueTsc()
  if (!t.ok) return { ok: false, ms: t.ms, resume: `build : typecheck en échec (${secondes(t.ms)})`, details: t.details }
  const r = await lancer(BIN.vite, ['build', '--logLevel', 'error'])
  const ms = t.ms + r.ms
  if (r.code === 0) return { ok: true, ms, resume: `build : ok (${secondes(ms)})`, details: [] }
  return {
    ok: false,
    ms,
    resume: `build : vite en échec (${secondes(ms)})`,
    details: sansCouleur(r.out + r.err).trim().split('\n').slice(0, 15).map((l) => '  ' + l),
  }
}

async function briqueTypecheck() {
  const t = await briqueTsc()
  return {
    ok: t.ok,
    ms: t.ms,
    resume: t.ok ? `typecheck : ok (${secondes(t.ms)})` : `typecheck : ${t.details.length} erreur${t.details.length > 1 ? 's' : ''} (${secondes(t.ms)})`,
    details: t.ok ? [] : t.details,
  }
}

async function briqueTests(ports) {
  const json = join(tmpdir(), `verif-vitest-${process.pid}.json`)
  const ordre = GRAINE === null ? [] : ['--sequence.shuffle', `--sequence.seed=${GRAINE}`]
  const argv = ['run', ...(rapide ? ['--changed'] : []), ...ordre, '--reporter=dot', '--reporter=json', `--outputFile.json=${json}`, ...motifs]
  const r = await lancer(BIN.vitest, argv)
  let j = null
  try {
    j = JSON.parse(readFileSync(json, 'utf8'))
  } catch {
    /* pas de JSON : vitest n'a pas démarré */
  }
  rmSync(json, { force: true })
  const bavardage = sansCouleur(r.out + r.err)
  if (!j) {
    // Aucun rapport (vitest planté, rien à tester avec --changed…).
    if (rapide && /No test files found|no tests? found/i.test(bavardage)) {
      return { ok: true, ms: r.ms, resume: `tests : aucun fichier concerné (${secondes(r.ms)})`, details: [], noms: [] }
    }
    const details = bavardage.trim().split('\n').slice(-12).map((l) => '  ' + l)
    if (ports.length) details.unshift(`  un serveur du banc tourne sur ${ports.join(', ')} : vitest peut échouer`)
    if (GRAINE !== null) details.push(`  ordre mélangé, graine ${GRAINE} (VERIF_GRAINE=${GRAINE} pour la reprendre)`)
    return { ok: false, ms: r.ms, resume: `tests : vitest n'a pas rendu de rapport (${secondes(r.ms)})`, details, noms: [] }
  }

  const noms = []
  const echecs = []
  const fichiersEnEchec = []
  for (const f of j.testResults ?? []) {
    const fichier = relatif(f.name)
    const tests = f.assertionResults ?? []
    for (const t of tests) {
      const nom = [...(t.ancestorTitles ?? []), t.title].join(' > ')
      noms.push(`${fichier} > ${nom}`)
      if (t.status === 'failed') echecs.push({ fichier, nom, msg: (t.failureMessages ?? []).join('\n') })
    }
    // Fichier sans test en échec mais en échec lui-même : erreur de collecte (import cassé…).
    if (f.status === 'failed' && !tests.some((t) => t.status === 'failed')) fichiersEnEchec.push({ fichier, msg: f.message ?? '' })
  }
  noms.sort()

  const nbFichiers = (j.testResults ?? []).length
  const passes = j.numPassedTests ?? 0
  const details = []
  const tousEnEchec = nbFichiers > 1 && fichiersEnEchec.length === nbFichiers
  if (ports.length) details.push(`  un serveur du banc tourne sur ${ports.join(', ')} : vitest peut échouer`)
  if (tousEnEchec) {
    details.push(`  vitest échoue sur les ${nbFichiers} fichiers d'un coup (souvent « reading 'config' ») : relancer dans un instant`)
  } else {
    const bloc = (titre, msg) => {
      const l = sansCouleur(msg).split('\n').filter((x) => x.trim() !== '' && !x.includes('node_modules') && !/^\s*at (new Promise|runWith)/.test(x))
      return [`  ${titre}`, ...l.slice(0, LIGNES_PAR_TEST).map((x) => '    ' + x.trim().slice(0, 160))]
    }
    const detail = [
      ...fichiersEnEchec.map((f) => bloc(`${f.fichier} (erreur de collecte)`, f.msg)),
      ...echecs.map((e) => bloc(`${e.fichier} > ${e.nom}`, e.msg)),
    ]
    for (const b of detail.slice(0, MAX_TESTS_DETAILLES)) details.push(...b)
    if (detail.length > MAX_TESTS_DETAILLES) details.push(`  et ${detail.length - MAX_TESTS_DETAILLES} autres`)
  }
  const nbEchecs = echecs.length + fichiersEnEchec.length
  // Le code de sortie compte aussi : une erreur hors test (rejet de promesse après un test, `afterAll` qui lance,
  // « Vitest caught N unhandled errors ») fait quitter vitest en 1 alors que le JSON dit `success: true`.
  const horsTest = nbEchecs === 0 && j.success !== false && r.code !== 0
  if (horsTest) {
    details.push(`  vitest a quitté en code ${r.code} sans test en échec (erreur hors test) :`)
    const lignes = sansCouleur(r.err + '\n' + r.out).split('\n').filter((x) => x.trim() !== '' && !x.includes('node_modules'))
    details.push(...lignes.slice(-LIGNES_PAR_TEST).map((x) => '    ' + x.trim().slice(0, 160)))
  }
  const ok = nbEchecs === 0 && j.success !== false && r.code === 0
  const durees = dureesDuRapport(j)
  // Mode complet seulement : `--rapide` ne joue que quelques fichiers, et l'avis n'y servirait pas.
  const avis = GRAINE === null ? null : avisFichiersLents(durees.fichiers)
  if (avis) details.push(avis)
  if (!ok && GRAINE !== null) {
    details.push(`  ordre mélangé, graine ${GRAINE} : le même ordre se rejoue par « set VERIF_GRAINE=${GRAINE}&& npm run verif »,`)
    details.push(`  ou par « npx vitest run --sequence.shuffle --sequence.seed=${GRAINE} --maxWorkers=1 » (un seul processus)`)
  }
  const resume = ok
    ? `tests : ${milliers(passes)} passés (${nbFichiers} fichiers) en ${secondes(r.ms)}`
    : horsTest
      ? `tests : erreur hors test (code ${r.code}), ${milliers(passes)} passés (${nbFichiers} fichiers) en ${secondes(r.ms)}`
      : `tests : ${nbEchecs} échec${nbEchecs > 1 ? 's' : ''}, ${milliers(passes)} passés (${nbFichiers} fichiers) en ${secondes(r.ms)}`
  return { ok, ms: r.ms, resume, details, noms, durees }
}

// ---------- programme ----------
// Lancé comme commande seulement : son test l'importe pour ses fonctions de durée.
const lanceEnCommande = process.argv[1] !== undefined && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()

if (lanceEnCommande) {
  const debut = performance.now()
  const ports = await portsDuBanc()
  const [lint, construction, tests, documents, source] = await Promise.all([
    briqueLint(),
    rapide ? briqueTypecheck() : briqueBuild(),
    briqueTests(ports),
    briqueDocuments(),
    briqueSource(),
  ])

  if (fichierNoms) writeFileSync(fichierNoms, tests.noms.join('\n') + '\n', 'utf8')

  const sortie = []
  for (const b of [lint, tests, construction, documents, source]) {
    sortie.push(b.resume)
    sortie.push(...b.details)
  }
  if (lents) sortie.push(...(tests.durees ? rapportLents(tests.durees) : ["--lents : vitest n'a pas rendu de rapport, aucune durée à dire"]))
  sortie.push(`total : ${secondes(performance.now() - debut)}`)
  console.log(sortie.join('\n'))
  process.exit(lint.ok && tests.ok && construction.ok && documents.ok && source.ok ? 0 : 1)
}
