import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ARG_RETRAIT_PAREFEU,
  ATTENTE_FERMETURE_S,
  ATTENTE_FORCE_S,
  FICHIER_INCLUS_NSIS,
  ID_PROGRAMME,
  LANGUES_INSTALLEUR,
  LONGUEUR_MAX_NSIS,
  MESSAGE_NON_FERME,
  PAQUETS_APPAIRAGE,
  REGLES_PAREFEU,
  cheminApk,
  configNsis,
  controlerProgramme,
  ecartsDeVersion,
  environnementPropre,
  estInstalleurEssai,
  ignorerHorsModules,
  inclusNsis,
  messageApkAbsente,
  modulesUtiles,
  nomApk,
  nomInstalleur,
  octetsInclusNsis,
  paquetDeLaCoquille,
  scriptFermeture,
  scriptRetraitDesinstallation,
  versionBureau,
  versionInstallee,
} from './bureau.mjs'
import { ARG_PAREFEU_RETIRER, REGLE_TCP, REGLE_UDP, cheminPowershell } from '../bureau/pareFeu.ts'
import { DOSSIER_APK_GRADLE, nomApk as nomApkCoquille } from '../bureau/applicationTelephone.ts'

describe('versions des paquets de l’appairage', () => {
  let tmp = ''
  afterEach(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true })
    tmp = ''
  })

  /** Une racine et son dossier `bureau/`, chacun avec les paquets donnés (nom → version). */
  function arbre(racine, bureau) {
    tmp = mkdtempSync(join(tmpdir(), 'trk-noble-'))
    const poser = (dossier, paquets) => {
      for (const [nom, version] of Object.entries(paquets)) {
        mkdirSync(join(dossier, 'node_modules', nom), { recursive: true })
        writeFileSync(join(dossier, 'node_modules', nom, 'package.json'), JSON.stringify({ name: nom, version }))
      }
    }
    mkdirSync(join(tmp, 'bureau'), { recursive: true })
    poser(tmp, racine)
    poser(join(tmp, 'bureau'), bureau)
    return { racine: tmp, bureau: join(tmp, 'bureau') }
  }

  it('vise les deux paquets du calcul de l’appairage', () => {
    expect(PAQUETS_APPAIRAGE).toEqual(['@noble/curves', '@noble/hashes'])
  })

  it('accepte une même version, prise dans bureau/ ou remontée de la racine', () => {
    const { racine, bureau } = arbre({ '@noble/curves': '2.4.0', '@noble/hashes': '2.4.0' }, { '@noble/hashes': '2.4.0' })
    expect(versionInstallee('@noble/curves', bureau)).toBe('2.4.0')
    expect(ecartsDeVersion(bureau, racine)).toEqual([])
  })

  it('arrête la construction sur une autre version dans bureau/, ou sur un paquet absent', () => {
    const { racine, bureau } = arbre({ '@noble/curves': '2.4.0', '@noble/hashes': '2.4.0' }, { '@noble/hashes': '1.8.0' })
    expect(ecartsDeVersion(bureau, racine)).toEqual([expect.stringMatching(/^@noble\/hashes : version 1\.8\.0 prise depuis bureau\/, 2\.4\.0 à la racine/)])
    expect(ecartsDeVersion(bureau, racine, ['@noble/absent'])).toEqual([expect.stringMatching(/version absente prise depuis bureau\/, absente à la racine/)])
  })
})

describe('versionBureau', () => {
  it('retire les zéros en tête de chaque nombre', () => {
    expect(versionBureau('1.0.09')).toBe('1.0.9')
    expect(versionBureau('0.01.40')).toBe('0.1.40')
    expect(versionBureau('0.10.05')).toBe('0.10.5')
    expect(versionBureau('0.01.00')).toBe('0.1.0')
    expect(versionBureau('1.02.03')).toBe('1.2.3')
  })

  it('laisse une version déjà propre telle quelle', () => {
    expect(versionBureau('0.10.40')).toBe('0.10.40')
    expect(versionBureau(' 2.0.0 ')).toBe('2.0.0')
  })

  it('refuse une version qui n’a pas trois nombres', () => {
    expect(() => versionBureau('0.01')).toThrow(/illisible/)
    expect(() => versionBureau('0.01.40-essai')).toThrow(/illisible/)
    expect(() => versionBureau('')).toThrow(/illisible/)
  })
})

describe('paquetDeLaCoquille', () => {
  it('porte la version convertie et la version affichée', () => {
    const p = paquetDeLaCoquille('1.0.09')
    expect(p.version).toBe('1.0.9')
    expect(p.trackerVersion).toBe('1.0.09')
    expect(p.productName).toBe('Tracker')
    expect(p.main).toBe('main.js')
  })

  it('ne porte le marqueur du mode d’essai que sur demande (lot 250-2)', () => {
    expect(paquetDeLaCoquille('1.0.09')).not.toHaveProperty('trackerEssai')
    expect(paquetDeLaCoquille('1.0.09', { essai: false })).not.toHaveProperty('trackerEssai')
    expect(paquetDeLaCoquille('1.0.09', { essai: true }).trackerEssai).toBe(true)
  })
})

describe('environnementPropre', () => {
  it('retire ELECTRON_RUN_AS_NODE, quelle que soit sa casse, sans toucher au reste', () => {
    const env = { ELECTRON_RUN_AS_NODE: '1', Electron_Run_As_Node: '1', TRACKER_BANC: '1' }
    expect(environnementPropre(env)).toEqual({ TRACKER_BANC: '1' })
    expect(env.ELECTRON_RUN_AS_NODE).toBe('1')
  })
})

// ---------- installeur (lot 249, d'après Gtracker) ----------

describe('cheminApk', () => {
  it('prend l’APK de publication de Gradle, au nom de la version de package.json, comme la coquille', () => {
    const racine = resolve('racine-essai')
    expect(cheminApk('1.0.92', { racine, env: {} })).toBe(join(racine, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'Tracker-1.0.92.apk'))
    expect(nomApk('0.10.05')).toBe('Tracker-0.10.05.apk')
    // Le nom et le dossier de la coquille (`applicationTelephone.ts`) sont les mêmes.
    expect(nomApkCoquille('1.0.92')).toBe(nomApk('1.0.92'))
    expect(DOSSIER_APK_GRADLE.join('/')).toBe('android/app/build/outputs/apk/release')
  })

  it('suit le nom que Gradle donne à l’APK de publication', () => {
    const gradle = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'android', 'app', 'build.gradle'), 'utf8')
    expect(gradle).toContain('outputFileName = "Tracker-${appVersion}${variant.buildType.name == \'release\' ? \'\' : \'-\' + variant.buildType.name}.apk"')
  })

  it('ne prend jamais une APK de débogage', () => {
    expect(cheminApk('1.0.92', { racine: resolve('r'), env: {} })).not.toMatch(/debug/i)
  })

  it('prend l’APK d’essai si elle porte le nom de la version, la refuse sinon', () => {
    const essai = resolve('ailleurs', 'Tracker-1.0.92.apk')
    expect(cheminApk('1.0.92', { env: { TRACKER_APK_ESSAI: essai } })).toBe(essai)
    expect(() => cheminApk('1.0.92', { env: { TRACKER_APK_ESSAI: resolve('ailleurs', 'Tracker-1.0.88.apk') } })).toThrow(/1\.0\.92/)
    expect(() => cheminApk('1.0.92', { env: { TRACKER_APK_ESSAI: resolve('ailleurs', 'app-debug.apk') } })).toThrow(/n'est pas/)
  })

  it('dit l’APK d’une autre version présente et la commande qui fabrique la bonne', () => {
    const m = messageApkAbsente('1.0.92', 'x', ['Tracker-1.0.88.apk', 'output-metadata.json'])
    expect(m).toMatch(/1\.0\.92 absente/)
    expect(m).toMatch(/Tracker-1\.0\.88\.apk, d'une autre version/)
    expect(m).toMatch(/assembleRelease/)
    expect(messageApkAbsente('1.0.92', 'x', [])).not.toMatch(/présente/)
  })
})

describe('configNsis', () => {
  const config = configNsis({ version: '1.0.92', electronVersion: '45.4.1', sortie: 'atelier', icone: 'icone.ico' })

  it('installe par utilisateur, en un clic, sans droits d’administrateur ni signature', () => {
    expect(config.nsis.oneClick).toBe(true)
    expect(config.nsis.perMachine).toBe(false)
    expect(config.nsis.packElevateHelper).toBe(false)
    expect(config.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }])
    expect(config.win.signAndEditExecutable).toBe(false)
    expect(config.win).not.toHaveProperty('certificateFile')
  })

  it('garde le profil à la désinstallation', () => {
    expect(config.nsis.deleteAppDataOnUninstall).toBe(false)
  })

  it('nomme le fichier d’après la version affichée et le programme d’après la version de la coquille', () => {
    expect(config.nsis.artifactName).toBe('Tracker-Setup-1.0.92.exe')
    expect(nomInstalleur('1.0.92')).toBe(config.nsis.artifactName)
    expect(config.extraMetadata.version).toBe('1.0.92')
    expect(configNsis({ version: '1.0.09', electronVersion: '45.4.1' }).extraMetadata.version).toBe('1.0.9')
  })

  it('donne à l’installeur d’essai un nom qui ne se confond pas avec celui de l’installeur livré', () => {
    const essai = configNsis({ version: '1.0.92', electronVersion: '45.4.1', sortie: 'atelier', icone: 'icone.ico', essai: true })
    expect(essai.nsis.artifactName).toBe('Tracker-Setup-essai-1.0.92.exe')
    expect(nomInstalleur('1.0.92', { essai: true })).toBe(essai.nsis.artifactName)
    expect(estInstalleurEssai(join('bureau', 'sortie', 'Tracker-Setup-essai-1.0.92.exe'))).toBe(true)
    expect(estInstalleurEssai('C:\\x\\tracker-setup-essai-1.0.92.exe')).toBe(true)
    expect(estInstalleurEssai(join('bureau', 'sortie', nomInstalleur('1.0.92')))).toBe(false)
    expect(estInstalleurEssai('Tracker-Setup-1.0.92-essai.exe')).toBe(false)
  })

  it('pose les raccourcis « Tracker », l’icône, le français et un identifiant stable', () => {
    expect(config.nsis.createDesktopShortcut).toBe(true)
    expect(config.nsis.createStartMenuShortcut).toBe(true)
    expect(config.nsis.shortcutName).toBe('Tracker')
    expect(config.productName).toBe('Tracker')
    expect(config.win.icon).toBe('icone.ico')
    expect(config.nsis.installerLanguages).toEqual(LANGUES_INSTALLEUR)
    expect(LANGUES_INSTALLEUR).toEqual(['fr_FR'])
    expect(config.nsis.language).toBe('1036')
    expect(ID_PROGRAMME).toBe('io.github.segneur.tracker.bureau')
    expect(config.appId).toBe(ID_PROGRAMME)
    expect(config.publish).toBeNull()
  })

  it('porte le fichier inclus, écrit dans l’atelier', () => {
    expect(config.nsis.include).toBe(join('atelier', FICHIER_INCLUS_NSIS))
    expect(configNsis({ version: '1.0.92', electronVersion: '45.4.1', include: 'ailleurs.nsh' }).nsis.include).toBe('ailleurs.nsh')
  })
})

/** Le script d'une commande `-EncodedCommand` de NSIS, décodé. */
const decoder = (texte) => Buffer.from(/-EncodedCommand ([A-Za-z0-9+/=]+)'/.exec(texte)?.[1] ?? '', 'base64').toString('utf16le')

describe('fermeture de Tracker par l’installeur', () => {
  const inclus = inclusNsis()
  const lignes = inclus.split('\r\n')
  const commande = lignes.find((l) => l.includes('-EncodedCommand')) ?? ''

  it('remplace la question d’electron-builder à l’installation seulement : la désinstallation garde la sienne', () => {
    expect(lignes.indexOf('!ifndef BUILD_UNINSTALLER')).toBeLessThan(lignes.indexOf('!macro customCheckAppRunning'))
    expect(lignes.indexOf('!macroend')).toBeLessThan(lignes.indexOf('!endif'))
    expect(inclus).not.toMatch(/MB_OKCANCEL|appRunning/)
  })

  it('passe le dossier du programme par l’environnement, et le script de fermeture tient dans une chaîne de NSIS', () => {
    expect(inclus).toContain('SetEnvironmentVariable(t "TRACKER_DOSSIER_PROGRAMME", t "$INSTDIR")')
    expect(decoder(commande)).toBe(scriptFermeture())
    expect(commande.length).toBeLessThan(LONGUEUR_MAX_NSIS - 512)
    expect(commande).toContain('-NoProfile -NonInteractive -ExecutionPolicy Bypass')
  })

  it('demande la fermeture, attend, puis force avec les processus fils ; ne vise que le dossier du programme', () => {
    const script = scriptFermeture()
    expect([ATTENTE_FERMETURE_S, ATTENTE_FORCE_S]).toEqual([5, 5])
    expect(script).toContain('$env:TRACKER_DOSSIER_PROGRAMME')
    expect(script).toContain('ExecutablePath.StartsWith($dossier, [StringComparison]::OrdinalIgnoreCase)')
    const demande = script.indexOf('CloseMainWindow()')
    const premiereAttente = script.indexOf('if (Attendre 5000) { exit 0 }')
    const force = script.indexOf('Stop-Process -Id $id -Force')
    expect(demande).toBeGreaterThan(0)
    expect(premiereAttente).toBeGreaterThan(demande)
    expect(force).toBeGreaterThan(premiereAttente)
    expect(script.lastIndexOf('if (Attendre 5000) { exit 0 }')).toBeGreaterThan(force)
    expect(script).toContain('ParentProcessId')
    expect(script).toMatch(/exit 1\n\} catch \{ exit 2 \}$/)
    const reglee = scriptFermeture({ fermetureS: 8, forceS: 3 })
    expect(reglee).toContain('if (Attendre 8000) { exit 0 }')
    expect(reglee).toContain('if (Attendre 3000) { exit 0 }')
    expect(inclusNsis({ fermetureS: 8, forceS: 3 })).toMatch(/Sleep 8000\r\n[\s\S]*Sleep 3000\r\n/)
  })

  it('fichier écrit en UTF-8 précédé de sa marque : les accents du message restent justes', () => {
    const octets = octetsInclusNsis()
    expect([...octets.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(octets.subarray(3).toString('utf8')).toBe(inclus)
    expect(octets.includes(Buffer.from('Réessayer. Annuler garde la version déjà installée.', 'utf8'))).toBe(true)
  })

  it('codes de nsExec comparés en chaînes : « error » ou « timeout » ne passent jamais pour « 0 »', () => {
    const tests = lignes.filter((l) => l.includes('${If} $0'))
    expect(tests.map((l) => l.trim())).toEqual(['${If} $0 S== "0"', '${If} $0 S!= "1"', '${If} $0 S== "1"'])
  })

  it('sans Windows PowerShell, repli sur taskkill pour l’utilisateur courant : demande, puis force', () => {
    const douce = lignes.findIndex((l) => l.includes('taskkill /IM'))
    const forcee = lignes.findIndex((l) => l.includes('taskkill /F /IM'))
    expect(douce).toBeGreaterThan(lignes.findIndex((l) => l.includes('${If} $0 S!= "1"')))
    expect(forcee).toBeGreaterThan(douce)
    expect(lignes[douce]).toContain('/FI "USERNAME eq %USERNAME%"')
    expect(lignes[forcee]).toContain('"${APP_EXECUTABLE_FILENAME}"')
  })

  it('pas fermé : message « Réessayer » au premier plan, Annuler quitte en échec sans installer', () => {
    const message = lignes.find((l) => l.includes('MessageBox')) ?? ''
    expect(message).toContain('MB_RETRYCANCEL')
    expect(message).toContain('MB_TOPMOST|MB_SETFOREGROUND')
    expect(message).toContain('/SD IDCANCEL IDRETRY tracker_fermer')
    expect(message).toContain(`"${MESSAGE_NON_FERME}"`)
    expect(MESSAGE_NON_FERME).toContain('cliquez sur Réessayer')
    expect(MESSAGE_NON_FERME).toMatch(/\$\\r\$\\n\$\\r\$\\n/)
    expect(MESSAGE_NON_FERME).not.toMatch(/"/)
    const suite = lignes.slice(lignes.indexOf(message) + 1, lignes.indexOf(message) + 3).map((l) => l.trim())
    expect(suite).toEqual(['SetErrorLevel 2', 'Quit'])
  })
})

describe('retrait des règles du pare-feu par le désinstalleur', () => {
  const lignes = inclusNsis().split('\r\n')
  const debut = lignes.indexOf('!macro customUnInstall')
  const fin = lignes.indexOf('!macroend', debut)
  const macro = lignes.slice(debut, fin)
  const commande = macro.find((l) => l.includes('-EncodedCommand')) ?? ''

  it('dans la passe du désinstalleur seulement, jamais lors d’une mise à jour', () => {
    expect(debut).toBeGreaterThan(lignes.indexOf('!else'))
    expect(lignes.indexOf('!else')).toBeGreaterThan(lignes.indexOf('!macro customCheckAppRunning'))
    expect(lignes.indexOf('!endif')).toBeGreaterThan(fin)
    expect(macro[1].trim()).toBe('${ifNot} ${isUpdated}')
    expect(macro[macro.length - 1].trim()).toBe('${endIf}')
  })

  it('passe Tracker.exe par l’environnement, ignore l’issue, n’affiche rien', () => {
    expect(macro.join('\n')).toContain('SetEnvironmentVariable(t "TRACKER_EXE_DESINSTALLATION", t "$INSTDIR\\${APP_EXECUTABLE_FILENAME}")')
    expect(decoder(commande)).toBe(scriptRetraitDesinstallation())
    expect(commande.length).toBeLessThan(LONGUEUR_MAX_NSIS - 512)
    expect(macro.join('\n')).not.toMatch(/MessageBox|Abort|Quit|SetErrorLevel/)
    expect(macro.filter((l) => l.includes('Pop $0'))).toHaveLength(1)
  })

  it('aucune règle : rien n’est demandé ; sinon Tracker relancé élevé avec le drapeau de retrait de pareFeu.ts', () => {
    const script = scriptRetraitDesinstallation()
    expect(REGLES_PAREFEU).toEqual([REGLE_TCP, REGLE_UDP])
    expect(ARG_RETRAIT_PAREFEU).toBe(ARG_PAREFEU_RETIRER)
    const lecture = script.indexOf(`Get-NetFirewallRule -Name '${REGLE_TCP}', '${REGLE_UDP}'`)
    const sansRegle = script.indexOf('.Count -eq 0) { exit 0 }')
    const demande = script.indexOf(`Start-Process -FilePath $exe -ArgumentList '${ARG_PAREFEU_RETIRER}' -Verb RunAs -PassThru`)
    expect(lecture).toBeGreaterThan(0)
    expect(sansRegle).toBeGreaterThan(lecture)
    expect(demande).toBeGreaterThan(sansRegle)
    expect(script).toContain('$env:TRACKER_EXE_DESINSTALLATION')
    expect(script).toContain('$p.WaitForExit()')
    expect(script).toMatch(/\} catch \{ exit 1 \}$/)
  })

  it.runIf(process.platform === 'win32')('scripts lus par Windows PowerShell sans erreur d’analyse, jamais exécutés', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'trk-nsis-'))
    try {
      writeFileSync(join(dossier, 'retrait.ps1'), `\uFEFF${scriptRetraitDesinstallation()}`, 'utf8')
      writeFileSync(join(dossier, 'fermeture.ps1'), `\uFEFF${scriptFermeture()}`, 'utf8')
      const analyse = [
        "$ProgressPreference = 'SilentlyContinue'",
        '$n = 0',
        `foreach ($f in Get-ChildItem -LiteralPath '${dossier}' -Filter *.ps1) {`,
        '  $t = $null; $e = $null',
        '  [void][Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$t, [ref]$e)',
        '  $n += 10 * @($e).Count + 1',
        '}',
        '[Console]::Out.Write($n)',
      ].join('\n')
      const sortie = execFileSync(cheminPowershell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(analyse, 'utf16le').toString('base64')], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30_000,
      })
      // Deux fichiers lus, aucune erreur.
      expect(sortie.trim()).toBe('2')
    } finally {
      rmSync(dossier, { recursive: true, force: true })
    }
  }, 40_000)
})

/** Lecteur d'un faux dossier compilé ; un fichier absent lève comme `readFileSync`. */
function lecteur(fichiers) {
  return (nom) => {
    if (!(nom in fichiers)) throw new Error(`ENOENT: ${nom}`)
    return fichiers[nom]
  }
}

describe('modulesUtiles', () => {
  const compile = {
    'main.js': '"use strict";\nconst electron_1 = require("electron");\nconst adb_1 = require("./adb");\nconst p = require(\'./pont.js\');\n',
    'preload.js': 'const electron_1 = require("electron");\n',
    'adb.js': 'const fs = require("node:fs");\nconst appairage_1 = require("./appairage");\n',
    'appairage.js': 'const spake2 = require("./spake2");\nconst adb_1 = require("./adb");\n',
    'spake2.js': 'module.exports = {};\n',
    'pont.js': '',
    'fauxTelephone.js': 'const trames_1 = require("./trames");\n',
    'trames.js': '',
  }

  it('suit les require relatifs depuis main.js et preload.js, sans liste figée, et laisse le reste', () => {
    expect(modulesUtiles(lecteur(compile))).toEqual(['adb.js', 'appairage.js', 'main.js', 'pont.js', 'preload.js', 'spake2.js'])
  })

  it('arrête sur un module requis absent, en disant qui le requiert', () => {
    const { 'spake2.js': _absent, ...sans } = compile
    expect(() => modulesUtiles(lecteur(sans))).toThrow(/spake2\.js.*appairage\.js/)
  })

  it('arrête sur un require vers un sous-dossier ou hors du dossier', () => {
    expect(() => modulesUtiles(lecteur({ 'main.js': 'require("./essai/faux")', 'preload.js': '' }))).toThrow(/essai\/faux/)
    expect(() => modulesUtiles(lecteur({ 'main.js': 'require("../outils/x")', 'preload.js': '' }))).toThrow(/\.\.\/outils\/x/)
  })
})

describe('ignorerHorsModules', () => {
  const ignorer = ignorerHorsModules(['main.js', 'preload.js', 'adb.js'])

  it('garde le dossier, package.json et les modules utiles, sous les noms que passe l’outil d’emballage', () => {
    for (const nom of ['', '/package.json', '/main.js', '/preload.js', '/adb.js']) expect(ignorer(nom)).toBe(false)
  })

  it('laisse dehors tout le reste, faux téléphone compris', () => {
    for (const nom of ['/fauxTelephone.js', '/main.js.map', '/essai', '/essai/x.js', '/package-lock.json', 'main.js']) expect(ignorer(nom)).toBe(true)
  })
})

describe('controlerProgramme', () => {
  const utiles = ['adb.js', 'main.js', 'preload.js']
  const propre = {
    ressources: ['app.asar', 'dist'],
    asar: ['\\adb.js', '\\main.js', '\\package.json', '\\preload.js'],
    paquet: { name: 'tracker', main: 'main.js' },
  }

  it('ne dit rien d’un programme conforme, séparateurs de Windows ou non', () => {
    expect(controlerProgramme(propre, { utiles })).toEqual([])
    expect(controlerProgramme({ ...propre, asar: ['/adb.js', '/main.js', '/package.json', '/preload.js'] }, { utiles })).toEqual([])
    expect(controlerProgramme({ ...propre, paquet: { trackerEssai: true } }, { utiles, essai: true })).toEqual([])
    expect(controlerProgramme({ ...propre, ressources: [...propre.ressources, 'Tracker-1.0.92.apk'] }, { utiles, apk: 'Tracker-1.0.92.apk' })).toEqual([])
  })

  it('relève elevate.exe et l’application absente', () => {
    expect(controlerProgramme({ ...propre, ressources: [...propre.ressources, 'elevate.exe'] }, { utiles })).toEqual([expect.stringMatching(/elevate\.exe/)])
    expect(controlerProgramme({ ...propre, ressources: ['app.asar'] }, { utiles })).toEqual([expect.stringMatching(/dist absent/)])
  })

  it('relève l’APK attendue absente, ou une APK d’une autre version', () => {
    expect(controlerProgramme(propre, { utiles, apk: 'Tracker-1.0.92.apk' })).toEqual([expect.stringMatching(/Tracker-1\.0\.92\.apk absente/)])
    expect(controlerProgramme({ ...propre, ressources: [...propre.ressources, 'Tracker-1.0.88.apk'] }, { utiles })).toEqual([expect.stringMatching(/en trop.*1\.0\.88/)])
  })

  it('relève un fichier de trop ou manquant dans l’archive, faux téléphone compris', () => {
    expect(controlerProgramme({ ...propre, asar: [...propre.asar, '\\fauxTelephone.js'] }, { utiles })).toEqual([expect.stringMatching(/en trop : fauxTelephone\.js/)])
    expect(controlerProgramme({ ...propre, asar: propre.asar.slice(1) }, { utiles })).toEqual([expect.stringMatching(/manquants : adb\.js/)])
  })

  it('exige le marqueur d’essai pour le programme d’essai, son absence pour l’installeur', () => {
    expect(controlerProgramme({ ...propre, paquet: { trackerEssai: true } }, { utiles })).toEqual([expect.stringMatching(/marqueur d'essai présent/)])
    expect(controlerProgramme({ ...propre, paquet: { trackerEssai: false } }, { utiles })).toEqual([expect.stringMatching(/marqueur d'essai présent/)])
    expect(controlerProgramme(propre, { utiles, essai: true })).toEqual([expect.stringMatching(/marqueur d'essai absent/)])
  })
})

describe('sources de la coquille', () => {
  const bureau = join(dirname(fileURLToPath(import.meta.url)), '..', 'bureau')
  /** Imports de valeur (ni `import type`) d'un fichier source, rendus comme les `require` que tsc écrirait. */
  const IMPORT_VALEUR = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]\.\/([^'"]+)['"]/gm
  const lireSource = (nom) => {
    const texte = readFileSync(join(bureau, nom.replace(/\.js$/, '.ts')), 'utf8')
    // Un module produit par la compilation, sans source dans bureau/, n'est pas suivi ici : le contrôle de
    // l'emballage le couvre.
    return [...texte.matchAll(IMPORT_VALEUR)]
      .filter((m) => existsSync(join(bureau, `${m[1]}.ts`)))
      .map((m) => `require("./${m[1]}")`)
      .join('\n')
  }

  it('main.ts et preload.ts chargent tous les fichiers de la coquille, sauf exactement le faux téléphone du banc', () => {
    const utiles = new Set(modulesUtiles(lireSource).map((nom) => nom.replace(/\.js$/, '.ts')))
    const sources = readdirSync(bureau).filter((nom) => nom.endsWith('.ts') && !nom.endsWith('.test.ts') && !nom.endsWith('.d.ts'))
    expect(sources.filter((nom) => !utiles.has(nom))).toEqual(['fauxTelephone.ts'])
  })
})
