// Essai de l'installeur Windows sur ce poste (lot 249, d'après Gtracker), sans personne devant l'écran : il installe
// pour de bon, par utilisateur, puis remet le poste dans son état de départ.
//
//   node outils/installeur-essai.mjs [<installeur.exe>] [--sans-apk] [--releve]
//
// Par défaut, l'installeur d'essai de la version de `package.json` dans `bureau/sortie/`
// (`node outils/bureau.mjs --installeur --essai`, fichier `Tracker-Setup-essai-<version>.exe`), qui doit contenir
// l'APK ; `--sans-apk` pour un installeur construit sans elle (son absence est alors vérifiée) ; `--releve` affiche
// seulement l'état du poste (raccourcis, installation, profil, Documents), sans rien installer.
//
// À ne lancer qu'en le sachant, poste prêt : il écrit dans la vraie liste des programmes de l'utilisateur (HKCU), pose
// puis retire les raccourcis « Tracker » du Bureau et du menu Démarrer (ceux d'avant sont copiés à part et remis à la
// fin), et sa désinstallation retire les règles du pare-feu de Tracker si le poste en a (Windows demande alors de
// confirmer : répondre non garde les règles). Un Tracker déjà installé l'arrête avant toute installation.
//
// Seul l'installeur d'essai est accepté : le programme livré ignore le mode d'essai et ses variables, et s'ouvrirait
// sur le vrai profil. Un autre nom de fichier est refusé avant toute installation ; après l'installation, le marqueur
// d'essai est relu dans l'archive du programme installé, et son absence arrête l'essai sans rien lancer (le programme
// est alors désinstallé comme à la fin d'un essai cassé).
//
// Étapes :
//  0. état de départ : un programme déjà installé (dossier `%LOCALAPPDATA%\Programs\Tracker` ou entrée « Tracker »
//     dans la liste des programmes de l'utilisateur) arrête l'essai sans rien installer (code 2) ; un raccourci
//     « Tracker » déjà présent sur le Bureau ou dans le menu Démarrer est copié à part ; relevé du vrai profil
//     (`%APPDATA%\Tracker`), de `Documents\Tracker` et d'un dossier mémoire témoin, lus sans y écrire ;
//  1. installation silencieuse (`/S`) dans un dossier temporaire (`/D=`) : programme, application, APK, raccourcis,
//     entrée de désinstallation ;
//  2. lancement du programme installé en mode d'essai de la coquille, sur un profil temporaire : la page répond ;
//  3. réinstallation par-dessus, sans `/D=` (comme une mise à jour) : même dossier, fichiers remplacés, une seule entrée ;
//     puis une autre par-dessus le programme ouvert (fenêtre montrée transparente) : l'installeur le ferme lui-même par
//     sa fenêtre, sans question ni arrêt forcé, et remplace les fichiers ;
//  4. désinstallation silencieuse : programme, raccourcis et entrées disparus ;
//  5. raccourcis d'origine remis, profil, mémoire et Documents comparés au relevé de départ.
// Les processus lancés reçoivent `TRACKER_BANC` et un `TRACKER_PROFIL` temporaire, que le programme d'essai installé
// respecte : même si l'installeur ouvrait le programme, le vrai profil ne serait pas touché. Un Tracker lancé d'ailleurs
// (le programme du banc, `bureau/sortie/Tracker-win32-x64`) n'est jamais fermé par l'installeur : il ne vise que les
// processus de son dossier.
// Limite connue : l'installeur d'essai a l'identifiant du programme livré, il écrit donc la vraie entrée de la liste
// des programmes (HKCU) ; d'où l'arrêt de l'étape 0 quand Tracker est déjà installé, et la désinstallation finale.

import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { environnementPropre, estInstalleurEssai, lireProgramme, nomApk, nomInstalleur, versionBureau } from './bureau.mjs'

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Port de débogage du programme installé : hors de ceux d'`exe-tous.mjs`, de Gtracker et des sondes.
const PORT = 9700
const ORIGINE = 'https://tracker.localhost' // `bureau/origine.ts`
const NOM = 'Tracker'
const CLE_DESINSTALLATION = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
const DOSSIERS_DU_SHELL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders'

const args = process.argv.slice(2)
const sansApk = args.includes('--sans-apk')
const releveSeul = args.includes('--releve')
const donne = args.find((a) => !a.startsWith('--'))
// Version : celle du nom de l'installeur donné, sinon celle de `package.json`.
const version = (donne && /Tracker-Setup-essai-(.+)\.exe$/i.exec(donne)?.[1]) || JSON.parse(readFileSync(join(RACINE, 'package.json'), 'utf8')).version
const installeur = resolve(donne ?? join(RACINE, 'bureau', 'sortie', nomInstalleur(version, { essai: true })))
const FABRIQUER_ESSAI = 'node outils/bureau.mjs --installeur --essai'

const pause = (ms) => new Promise((r) => setTimeout(r, ms))
let echecs = 0
const check = (quoi, ok, detail) => {
  console.log(`${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${detail !== undefined ? ` (${detail})` : ''}`)
  if (!ok) echecs++
  return ok
}
const secondes = (debut) => `${((Date.now() - debut) / 1000).toFixed(1).replace('.', ',')} s`

// ---------- registre ----------
function reg(argv) {
  const r = spawnSync('reg', argv, { encoding: 'latin1', windowsHide: true })
  return { code: r.status, sortie: r.stdout ?? '' }
}
function valeurDuShell(nom) {
  const { sortie } = reg(['query', DOSSIERS_DU_SHELL, '/v', nom])
  const m = new RegExp(`^\\s*${nom}\\s+REG_\\w+\\s+(.+)$`, 'm').exec(sortie)
  if (!m) throw new Error(`dossier « ${nom} » introuvable dans le registre`)
  return m[1].trim()
}
/** Clés de la liste des programmes de l'utilisateur dont une valeur vaut exactement « Tracker » (pas « Gtracker »). */
function entreesTracker() {
  const { sortie } = reg(['query', CLE_DESINSTALLATION, '/s', '/f', NOM, '/d', '/e'])
  return sortie.split(/\r?\n/).filter((l) => /^HKEY_/i.test(l.trim())).map((l) => l.trim())
}
function valeurs(cle) {
  const { code, sortie } = reg(['query', cle])
  if (code !== 0) return null
  const v = {}
  for (const l of sortie.split(/\r?\n/)) {
    const m = /^\s{2,}(.+?)\s+REG_\w+\s*(.*)$/.exec(l)
    if (m) v[m[1]] = m[2].trim()
  }
  return v
}
const cleExiste = (cle) => reg(['query', cle]).code === 0

// ---------- relevés de dossiers ----------
/** Liste de chaque fichier d'un dossier : chemin relatif, taille, date de modification ; lue sans rien écrire. */
function releve(dossier) {
  if (!existsSync(dossier)) return 'absent'
  const lignes = []
  const parcourir = (d, rel) => {
    let entrees
    try { entrees = readdirSync(d, { withFileTypes: true }) } catch (e) { lignes.push(`${rel}/ illisible ${e.code}`); return }
    for (const e of entrees) {
      const p = join(d, e.name)
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) parcourir(p, r)
      else {
        try { const s = statSync(p); lignes.push(`${r} ${s.size} ${s.mtimeMs}`) } catch (er) { lignes.push(`${r} illisible ${er.code}`) }
      }
    }
  }
  parcourir(dossier, '')
  return lignes.sort().join('\n')
}
const resume = (r) => (r === 'absent' ? 'absent' : `${r.split('\n').filter(Boolean).length} fichiers`)

// ---------- processus ----------
const vivant = (pid) => spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes(` ${pid} `)
async function disparu(pid, ms) {
  const debut = Date.now()
  while (Date.now() - debut < ms) { if (!vivant(pid)) return true; await pause(200) }
  return !vivant(pid)
}
function environnementEssai(profil) {
  return { ...environnementPropre(process.env), TRACKER_BANC: '1', TRACKER_PROFIL: profil }
}
/** Lance l'installeur ou le désinstalleur et attend sa fin. */
function executer(exe, argv, profil) {
  const debut = Date.now()
  const r = spawnSync(exe, argv, { env: environnementEssai(profil), windowsHide: true, timeout: 5 * 60_000 })
  return { code: r.status, duree: secondes(debut), erreur: r.error?.message }
}
async function attendre(condition, ms) {
  const debut = Date.now()
  while (Date.now() - debut < ms) { if (condition()) return true; await pause(300) }
  return condition()
}
async function evaluer(ws, expression) {
  const socket = new WebSocket(ws)
  await new Promise((ok, ko) => { socket.onopen = ok; socket.onerror = () => ko(new Error('liaison de débogage refusée')) })
  const reponse = new Promise((ok) => { socket.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) ok(d.result?.result?.value) } })
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
  const valeur = await Promise.race([reponse, pause(5000).then(() => undefined)])
  socket.close()
  return valeur
}

/** Lance le programme installé en mode d'essai ; vérifie que la page de l'application répond. */
async function lancerInstalle(exe, profil, dossier) {
  const journal = []
  const enfant = spawn(exe, [`--remote-debugging-port=${PORT}`, '--lang=fr-FR'], { env: environnementEssai(profil), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const lire = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) journal.push(l.trim()) }
  enfant.stdout.on('data', lire)
  enfant.stderr.on('data', lire)
  try {
    const debut = Date.now()
    await attendre(() => journal.some((l) => l.includes('prêt :')), 30_000)
    const pret = journal.find((l) => l.includes('prêt :')) ?? ''
    check('le programme installé démarre (journal de la coquille)', pret !== '', pret || journal.slice(-3).join(' | '))
    check("il sert l'application installée", pret.toLowerCase().includes(join(dossier, 'resources', 'dist').toLowerCase()))
    check('sur le profil temporaire, pas le vrai', pret.toLowerCase().includes(profil.toLowerCase()))
    let page = null
    for (let k = 0; k < 60 && !page; k++) {
      try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => p.type === 'page' && p.url.startsWith(ORIGINE)) ?? null } catch { /* pas prêt */ }
      if (!page) await pause(500)
    }
    check(`la fenêtre ouvre ${ORIGINE}`, page !== null, page?.url)
    if (page) {
      let texte = ''
      for (let k = 0; k < 30 && texte.length < 20; k++) {
        texte = String((await evaluer(page.webSocketDebuggerUrl, 'document.body ? document.body.innerText : ""')) ?? '')
        if (texte.length < 20) await pause(500)
      }
      check("la page de l'application s'affiche", texte.length >= 20, `${texte.replace(/\s+/g, ' ').slice(0, 60)}…, ${secondes(debut)}`)
    }
  } finally {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(enfant.pid)], { stdio: 'ignore', windowsHide: true })
    check('programme arrêté', await disparu(enfant.pid, 10_000))
  }
}

/** Processus dont l'exécutable est dans `dossier` (programme installé, ses processus fils d'Electron compris). */
function processusDans(dossier) {
  const filtre = `$d = '${dossier.replace(/\\?$/, '\\').replace(/'/g, "''")}'; @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) }).Count`
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', filtre], { encoding: 'utf8', windowsHide: true })
  return Number.parseInt(r.stdout.trim(), 10)
}

/**
 * Réinstallation par-dessus le programme ouvert : l'installeur le ferme par sa fenêtre (« fermeture demandée » au
 * journal de la coquille), sans question, puis remplace les fichiers. En `/S`, une question serait répondue seule :
 * l'absence de question se voit au lancement à la main de l'installeur, pas ici.
 */
async function reinstallerParDessusOuvert(exe, profil, dossier) {
  const journal = []
  const env = { ...environnementEssai(profil), TRACKER_BANC_MONTRER: 'transparente' }
  const enfant = spawn(exe, ['--lang=fr-FR'], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const lire = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) journal.push(l.trim()) }
  enfant.stdout.on('data', lire)
  enfant.stderr.on('data', lire)
  try {
    const pret = await attendre(() => journal.some((l) => l.includes('prêt :')), 30_000)
    await pause(2000) // attente fixe voulue : la fenêtre posée avant que l'installeur la cherche
    check('programme ouvert avant la réinstallation', pret && vivant(enfant.pid), `${processusDans(dossier)} processus`)
    const temoin = join(dossier, 'resources', 'temoin-programme-ouvert.txt')
    writeFileSync(temoin, 'ancien\n')
    const mtimeAvant = statSync(exe).mtimeMs
    const r = executer(installeur, ['/S'], profil)
    check('réinstallation par-dessus le programme ouvert', r.code === 0, `code ${r.code}, ${r.duree}`)
    check('le programme ouvert a été fermé', await disparu(enfant.pid, 10_000))
    check('fermé par sa fenêtre, sans arrêt forcé', journal.some((l) => l.includes('fermeture demandée')), journal.slice(-2).join(' | '))
    check('aucun processus du programme encore ouvert', processusDans(dossier) === 0)
    check('programme remplacé', existsSync(exe) && statSync(exe).mtimeMs >= mtimeAvant)
    check("fichiers de l'installation ouverte retirés", !existsSync(temoin))
  } finally {
    if (vivant(enfant.pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(enfant.pid)], { stdio: 'ignore', windowsHide: true })
  }
}

// ---------- essai ----------
async function principal() {
  // Le relevé seul ne demande pas d'installeur.
  if (!releveSeul && !existsSync(installeur)) throw new Error(`installeur d'essai absent : ${installeur} (${FABRIQUER_ESSAI})`)
  const temp = tmpdir()
  if (/\s/.test(temp)) throw new Error(`dossier temporaire avec une espace (${temp}) : /D= ne l'accepte pas`)
  const atelier = mkdtempSync(join(temp, 'tracker-installeur-'))
  const dossier = join(atelier, 'Programs', NOM)
  const profilEssai = join(atelier, 'profil')
  const sauvegarde = join(atelier, 'raccourcis')
  const memoireTemoin = join(atelier, 'memoire-temoin')
  const semver = versionBureau(version)
  if (existsSync(installeur)) console.log(`Installeur : ${installeur} (${(statSync(installeur).size / 1024 / 1024).toFixed(1).replace('.', ',')} Mo)`)

  // 0. état de départ
  const bureau = valeurDuShell('Desktop')
  const menu = valeurDuShell('Programs')
  const documents = valeurDuShell('Personal')
  const raccourcis = [join(bureau, `${NOM}.lnk`), join(menu, `${NOM}.lnk`)]
  const installationParDefaut = join(process.env.LOCALAPPDATA ?? '', 'Programs', NOM)
  const profilReel = join(process.env.APPDATA ?? '', NOM)
  const documentsTracker = join(documents, NOM)
  const entreesAvant = entreesTracker()
  console.log(`· départ : raccourcis ${raccourcis.map((r) => `${r} ${existsSync(r) ? 'présent' : 'absent'}`).join(', ')}`)
  console.log(`· départ : ${installationParDefaut} ${existsSync(installationParDefaut) ? 'présent' : 'absent'}, entrées « ${NOM} » : ${entreesAvant.length}`)
  if (releveSeul) {
    console.log(`· départ : profil ${profilReel} ${resume(releve(profilReel))}, ${documentsTracker} ${resume(releve(documentsTracker))}`)
    const processus = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${NOM}.exe`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout
    console.log(`· ${NOM}.exe en cours : ${(processus.match(new RegExp(`\\b${NOM}\\.exe`, 'gi')) ?? []).length}`)
    rmSync(atelier, { recursive: true, force: true })
    return
  }
  if (!estInstalleurEssai(installeur)) {
    rmSync(atelier, { recursive: true, force: true })
    console.log(`REFUSÉ : ${basename(installeur)} n'est pas un installeur d'essai (Tracker-Setup-essai-<version>.exe, ${FABRIQUER_ESSAI}). Le programme livré ignore le mode d'essai et s'ouvrirait sur le vrai profil ; rien n'a été installé.`)
    process.exitCode = 2
    return
  }
  if (existsSync(installationParDefaut) || entreesAvant.length > 0) {
    rmSync(atelier, { recursive: true, force: true })
    console.log(`BLOQUÉ : un programme ${NOM} est déjà installé (${[existsSync(installationParDefaut) ? installationParDefaut : '', ...entreesAvant].filter(Boolean).join(', ')}) ; rien n'a été installé.`)
    process.exitCode = 2
    return
  }
  mkdirSync(sauvegarde, { recursive: true })
  const origines = raccourcis.map((r, i) => {
    if (!existsSync(r)) return null
    const copie = join(sauvegarde, `${i}.lnk`)
    copyFileSync(r, copie)
    const s = statSync(r)
    return { chemin: r, copie, atime: s.atime, mtime: s.mtime }
  })
  mkdirSync(memoireTemoin, { recursive: true })
  writeFileSync(join(memoireTemoin, 'temoin.gpx'), '<gpx/>\n')
  const avant = { profil: releve(profilReel), documents: releve(documentsTracker), memoire: releve(memoireTemoin) }
  console.log(`· départ : profil ${profilReel} ${resume(avant.profil)}, ${documentsTracker} ${resume(avant.documents)}`)

  let installe = false
  try {
    // 1. installation
    const debutInstall = Date.now()
    const r1 = executer(installeur, ['/S', `/D=${dossier}`], profilEssai)
    installe = true
    check('installation silencieuse', r1.code === 0, `code ${r1.code}, ${r1.duree}${r1.erreur ? `, ${r1.erreur}` : ''}`)
    const exe = join(dossier, `${NOM}.exe`)
    check(`${NOM}.exe dans le dossier choisi`, existsSync(exe), dossier)
    check('resources\\dist\\index.html', existsSync(join(dossier, 'resources', 'dist', 'index.html')))
    check('resources\\app.asar (la coquille)', existsSync(join(dossier, 'resources', 'app.asar')))
    // Rien n'est lancé sans le marqueur d'essai dans l'archive installée ; l'arrêt passe par la désinstallation finale.
    let paquet = null
    try { paquet = (await lireProgramme(dossier)).paquet } catch (e) { console.log(`archive illisible : ${e.message}`) }
    if (!check("programme installé en mode d'essai (marqueur trackerEssai)", paquet?.trackerEssai === true)) {
      throw new Error(`le programme installé n'a pas le marqueur d'essai : il ne sera pas lancé (${FABRIQUER_ESSAI})`)
    }
    const apk = join(dossier, 'resources', nomApk(version))
    if (sansApk) check(`pas d'APK (installeur d'essai) : ${nomApk(version)}`, !existsSync(apk))
    else check(`APK rangée : resources\\${nomApk(version)}`, existsSync(apk), existsSync(apk) ? `${statSync(apk).size} octets` : undefined)
    for (const r of raccourcis) check(`raccourci ${r}`, existsSync(r) && statSync(r).mtimeMs >= debutInstall - 2000)
    const entrees = entreesTracker()
    check(`une entrée « ${NOM} » dans la liste des programmes (HKCU)`, entrees.length === 1, entrees.join(', '))
    const cle = entrees[0]
    const v = cle ? valeurs(cle) ?? {} : {}
    check(`version ${semver} déclarée`, v.DisplayVersion === semver, v.DisplayVersion)
    check('éditeur déclaré', v.Publisher === NOM, v.Publisher)
    const guid = cle ? cle.split('\\').pop() : ''
    const cleEmplacement = `HKCU\\Software\\${guid}`
    // L'emplacement que relira une mise à jour est dans la clé propre au programme, pas dans l'entrée de la liste.
    const emplacement = valeurs(cleEmplacement)?.InstallLocation ?? ''
    check(`emplacement déclaré dans ${cleEmplacement} : le dossier choisi`, emplacement.toLowerCase() === dossier.toLowerCase(), emplacement)
    check("l'installeur n'a pas lancé le programme", !existsSync(profilEssai))
    check('installation par défaut non touchée', !existsSync(installationParDefaut))

    // 2. lancement
    await lancerInstalle(exe, profilEssai, dossier)

    // 3. réinstallation par-dessus, sans /D= : l'emplacement vient du registre, comme pour une mise à jour
    const temoinAncien = join(dossier, 'resources', 'temoin-ancienne-installation.txt')
    writeFileSync(temoinAncien, 'ancien\n')
    const mtimeAvant = statSync(exe).mtimeMs
    const r3 = executer(installeur, ['/S'], profilEssai)
    check('réinstallation par-dessus', r3.code === 0, `code ${r3.code}, ${r3.duree}`)
    check('même dossier, programme remplacé', existsSync(exe) && statSync(exe).mtimeMs >= mtimeAvant)
    check("fichiers de l'ancienne installation retirés", !existsSync(temoinAncien))
    check('toujours une seule entrée', entreesTracker().length === 1)
    check('installation par défaut toujours non touchée', !existsSync(installationParDefaut))
    for (const r of raccourcis) check(`raccourci ${r} après réinstallation`, existsSync(r))
    await reinstallerParDessusOuvert(exe, profilEssai, dossier)
    check('toujours une seule entrée après la réinstallation par-dessus le programme ouvert', entreesTracker().length === 1)

    // 4. désinstallation
    const desinstalleur = join(dossier, `Uninstall ${NOM}.exe`)
    check('désinstalleur présent', existsSync(desinstalleur))
    const r4 = executer(desinstalleur, ['/S'], profilEssai)
    // Le désinstalleur de NSIS se recopie dans le dossier temporaire et rend la main aussitôt : on attend son effet.
    const parti = await attendre(() => !existsSync(exe) && entreesTracker().length === 0, 90_000)
    installe = !parti
    check('désinstallation silencieuse', r4.code === 0 && parti, `code ${r4.code}`)
    await attendre(() => !existsSync(dossier), 15_000)
    check('dossier du programme effacé', !existsSync(dossier))
    check('entrée de désinstallation effacée', entreesTracker().length === 0)
    check(`clé d'emplacement effacée`, !cleExiste(cleEmplacement))
    for (const r of raccourcis) check(`raccourci ${r} effacé`, !existsSync(r))
  } finally {
    if (installe) {
      // Une étape a cassé : on désinstalle quand même, pour rendre le poste comme on l'a trouvé.
      const desinstalleur = join(dossier, `Uninstall ${NOM}.exe`)
      if (existsSync(desinstalleur)) executer(desinstalleur, ['/S'], profilEssai)
      await attendre(() => !existsSync(join(dossier, `${NOM}.exe`)) && entreesTracker().length === 0, 90_000)
    }
    // 5. raccourcis d'origine remis, état comparé
    for (const o of origines) {
      if (!o) continue
      copyFileSync(o.copie, o.chemin)
      utimesSync(o.chemin, o.atime, o.mtime)
    }
    for (const [i, r] of raccourcis.entries()) {
      const o = origines[i]
      if (o) check(`raccourci d'origine remis : ${r}`, existsSync(r) && readFileSync(r).equals(readFileSync(o.copie)))
      else check(`pas de raccourci ${r}, comme au départ`, !existsSync(r))
    }
    check('vrai profil inchangé', releve(profilReel) === avant.profil, resume(avant.profil))
    check(`Documents\\${NOM} inchangé`, releve(documentsTracker) === avant.documents, resume(avant.documents))
    check('mémoire témoin intacte', releve(memoireTemoin) === avant.memoire)
    check(`aucune entrée « ${NOM} » ni installation par défaut`, entreesTracker().length === 0 && !existsSync(installationParDefaut))
    rmSync(atelier, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    check('dossier temporaire de l\'essai effacé', !existsSync(atelier), atelier)
  }
  console.log(echecs === 0 ? 'Essai réussi.' : `${echecs} échec(s).`)
  if (echecs > 0) process.exitCode = 1
}

principal().catch((e) => {
  console.error(`Essai de l'installeur : ${e.message}`)
  process.exitCode = 1
})
