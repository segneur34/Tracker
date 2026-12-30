import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  CARACTERES,
  POLICES,
  TAILLES,
  chasseFixe,
  crc32,
  empaqueter,
  fabriquerPolice,
  lignes,
  png,
  rogner,
  texteDuDom,
  texteFnt,
  xmlPolices,
} from './polices.mjs'
import { TRACE_PADDLE_FOIL } from './logo-paddle-foil.mjs'
import { COTES, ENCRES, LOGOS, dessinDeTracker, fichierLogo, imageLogo, xmlLogos } from './logos.mjs'
import {
  ECRANS_DEMO,
  ErreurMontre,
  LANGUES,
  NOMBRE_SESSIONS,
  SCENARIOS_DEMO,
  SCRIPT_CAPTURE,
  SCRIPT_MTP,
  analyserArguments,
  argumentsCapture,
  argumentsMonkeyc,
  argumentsMonkeydo,
  argumentsMtp,
  attendrePort,
  cheminCle,
  cheminsCapture,
  choisirSessions,
  decrireModele,
  echecConnexion,
  echecLancement,
  estFichierFit,
  executer,
  formatMemoire,
  guillemets,
  journalDePlantage,
  jungleSimulateur,
  verifierOptions,
  ligneCommande,
  lireActivite,
  lireCompilerJson,
  lireCurrentSdk,
  lireSimulatorJson,
  lireSortieCapture,
  lireSortieEssais,
  lireSortieMtp,
  listerModeles,
  phraseCapture,
  phraseMtp,
  portsOuverts,
  premierProduit,
  produitsDuManifeste,
  produitsNonInstalles,
  programmesDuSdk,
  resumeLu,
  sdkLePlusRecent,
  sonderPort,
  trouverLecteurGarmin,
  trierActivites,
  trouverSdk,
  verdictEssais,
  versionDuSdk,
} from './montre.mjs'

/** Un fichier de `source/`, où qu'il soit rangé (dossiers `commun`, `voile`…). */
const lireSource = (nom) => {
  const racine = new URL('./source/', import.meta.url)
  const chemin = readdirSync(racine, { recursive: true }).find((f) => basename(f) === nom)
  if (!chemin) throw new Error(`${nom} introuvable dans montre/source`)
  return readFileSync(new URL(chemin.replaceAll('\\', '/'), racine), 'utf8')
}

// Dossiers temporaires dont le nom porte une espace, comme le chemin du dépôt sur le poste.
const TEMP = mkdtempSync(join(tmpdir(), 'montre essai '))
afterAll(() => rmSync(TEMP, { recursive: true, force: true }))
const dossier = (...parties) => {
  const d = join(TEMP, ...parties)
  mkdirSync(d, { recursive: true })
  return d
}

describe('SDK du poste', () => {
  it('lit current-sdk.cfg : première ligne non vide, sans séparateur final ni marque d’ordre', () => {
    expect(lireCurrentSdk('\uFEFFC:\\Garmin\\Sdks\\connectiq-sdk-win-8.3.0\\\r\n')).toBe('C:\\Garmin\\Sdks\\connectiq-sdk-win-8.3.0')
    expect(lireCurrentSdk('\n  \n/opt/sdk/\n')).toBe('/opt/sdk')
    expect(lireCurrentSdk('')).toBeNull()
    expect(lireCurrentSdk(undefined)).toBeNull()
  })

  it('prend le SDK de plus haute version, puis le plus daté', () => {
    expect(versionDuSdk('connectiq-sdk-win-8.3.0-2025-09-10-abcdef')).toEqual([8, 3, 0])
    expect(versionDuSdk('notes')).toBeNull()
    const noms = ['connectiq-sdk-win-7.4.3-2024-12-01-aa', 'connectiq-sdk-win-8.3.0-2025-09-10-bb', 'connectiq-sdk-win-8.10.1-2026-01-02-cc', 'connectiq-sdk-win-8.3.0-2025-10-01-dd', 'lisezmoi']
    expect(sdkLePlusRecent(noms)).toBe('connectiq-sdk-win-8.10.1-2026-01-02-cc')
    expect(sdkLePlusRecent(['connectiq-sdk-win-8.3.0-2025-09-10-bb', 'connectiq-sdk-win-8.3.0-2025-10-01-dd'])).toBe('connectiq-sdk-win-8.3.0-2025-10-01-dd')
    expect(sdkLePlusRecent(['autre'])).toBeNull()
    expect(sdkLePlusRecent([])).toBeNull()
  })

  it('trouve le SDK : variable, puis current-sdk.cfg, puis le plus récent de Sdks', () => {
    const ciq = dossier('appdata', 'Garmin', 'ConnectIQ')
    expect(trouverSdk({ env: {}, connectIq: ciq })).toBeNull()
    const ancien = dossier('appdata', 'Garmin', 'ConnectIQ', 'Sdks', 'connectiq-sdk-win-7.4.3-2024-12-01-aa')
    const recent = dossier('appdata', 'Garmin', 'ConnectIQ', 'Sdks', 'connectiq-sdk-win-8.3.0-2025-09-10-bb')
    expect(trouverSdk({ env: {}, connectIq: ciq })).toEqual({ dossier: recent, source: 'plus récent' })
    writeFileSync(join(ciq, 'current-sdk.cfg'), `${ancien}\\\r\n`)
    expect(trouverSdk({ env: {}, connectIq: ciq })).toEqual({ dossier: ancien, source: 'courant' })
    // Un dossier courant disparu ne compte pas : retour au plus récent.
    writeFileSync(join(ciq, 'current-sdk.cfg'), join(TEMP, 'disparu'))
    expect(trouverSdk({ env: {}, connectIq: ciq })).toEqual({ dossier: recent, source: 'plus récent' })
    const impose = dossier('sdk impose')
    expect(trouverSdk({ env: { TRACKER_MONTRE_SDK: impose }, connectIq: ciq })).toEqual({ dossier: impose, source: 'variable' })
    expect(trouverSdk({ env: { TRACKER_MONTRE_SDK: join(TEMP, 'absent') }, connectIq: ciq })).toBeNull()
    expect(trouverSdk({ env: {}, connectIq: null })).toBeNull()
  })

  it('liste les modèles installés, sans les fichiers', () => {
    const ciq = dossier('modeles', 'ConnectIQ')
    expect(listerModeles(ciq)).toEqual([])
    dossier('modeles', 'ConnectIQ', 'Devices', 'fenix7')
    dossier('modeles', 'ConnectIQ', 'Devices', 'fr965')
    writeFileSync(join(ciq, 'Devices', 'notes.txt'), '')
    expect(listerModeles(ciq)).toEqual(['fenix7', 'fr965'])
    expect(listerModeles(null)).toEqual([])
  })

  it('programmes du SDK : des .bat et simulator.exe sous Windows', () => {
    expect(programmesDuSdk('win32')).toEqual({ monkeyc: 'monkeyc.bat', monkeydo: 'monkeydo.bat', simulator: 'simulator.exe' })
    expect(programmesDuSdk('linux').monkeydo).toBe('monkeydo')
  })

  it('clé du développeur : variable, sinon sous le dossier personnel', () => {
    expect(cheminCle({ TRACKER_MONTRE_CLE: 'X:\\cle.der' }, '/maison')).toBe('X:\\cle.der')
    expect(cheminCle({}, join(TEMP, 'maison'))).toBe(join(TEMP, 'maison', 'gtracker-signing', 'montre', 'developer_key.der'))
  })
})

describe('manifeste', () => {
  const xml = `<?xml version="1.0"?>
<!-- <iq:product id="commente"/> -->
<iq:manifest version="3" xmlns:iq="http://www.garmin.com/xml/connectiq">
  <iq:application id="0123" type="watch-app">
    <iq:products>
      <iq:product id="fr965"/>
      <iq:product  id = "fenix7" />
    </iq:products>
  </iq:application>
</iq:manifest>`

  it('lit les produits dans leur ordre, commentaires exclus', () => {
    expect(produitsDuManifeste(xml)).toEqual(['fr965', 'fenix7'])
    expect(premierProduit(xml)).toBe('fr965')
    expect(premierProduit('<iq:manifest/>')).toBeNull()
  })

  it('le manifeste du dépôt vise la montre de l’utilisateur d’abord et porte un identifiant de 32 chiffres hexadécimaux', () => {
    const vrai = readFileSync(new URL('./manifest.xml', import.meta.url), 'utf8')
    expect(produitsDuManifeste(vrai)).toEqual([
      'instinct3amoled45mm',
      'instinct3amoled50mm',
      'fenix7',
      'fenix847mm',
      'fr965',
    ])
    expect(vrai).toMatch(/<iq:application id="[0-9a-f]{32}"/)
    // L'identifiant de l'application de Gtracker : les deux ne doivent pas se remplacer sur une montre.
    expect(vrai).not.toContain('b60d8bd3be9fab9d9c75ac4ecd4a16ae')
  })

  it('nomme les produits dont le modèle n’est pas installé', () => {
    expect(produitsNonInstalles(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c'])
    expect(produitsNonInstalles(['a'], ['a', 'z'])).toEqual([])
  })
})

describe('compiler.json d’un modèle', () => {
  it('lit la mémoire d’une watch-app et la version de Connect IQ, sous plusieurs formes', () => {
    const liste = JSON.stringify({
      appTypes: [
        { type: 'watchFace', memoryLimit: 131072 },
        { type: 'watchApp', memoryLimit: 786432 },
      ],
      connectIQVersion: '6.0.0',
    })
    expect(lireCompilerJson(liste)).toEqual({ memoire: 786432, version: '6.0.0' })
    // Version par référence du modèle : la plus haute.
    const parts = JSON.stringify({
      appTypes: [{ type: 'watch-app', memoryLimit: '98304' }],
      partNumbers: [{ number: '006-B0001-00', connectIQVersion: '3.4.3' }, { number: '006-B0001-01', connectIQVersion: '3.4.10' }],
    })
    expect(lireCompilerJson(parts)).toEqual({ memoire: 98304, version: '3.4.10' })
    // appTypes en objet indexé par type, marque d'ordre en tête.
    expect(lireCompilerJson('﻿{"appTypes":{"watchApp":{"memoryLimit":131072}},"ConnectIqVersion":"5.2.0"}')).toEqual({ memoire: 131072, version: '5.2.0' })
    expect(lireCompilerJson('{"appTypes":{"watchApp":524288}}')).toEqual({ memoire: 524288, version: null })
  })

  it('rend « inconnue » sans lever sur un fichier faux ou incomplet', () => {
    for (const texte of ['', 'pas du json', 'null', '[]', '42', '{"appTypes":[null,{"type":"widget","memoryLimit":1}]}', '{"connectIQVersion":"six"}']) {
      expect(lireCompilerJson(texte)).toEqual({ memoire: null, version: null })
    }
    expect(lireCompilerJson(undefined)).toEqual({ memoire: null, version: null })
  })

  it('dit la mémoire en kilo-octets', () => {
    expect(formatMemoire(786432)).toBe('768 Ko')
    expect(formatMemoire(1310720)).toBe('1 280 Ko')
    expect(formatMemoire(null)).toBe('inconnue')
    expect(decrireModele({ memoire: 98304, version: '3.4.3' })).toBe("mémoire d'une application 96 Ko, Connect IQ 3.4.3")
    expect(decrireModele({ memoire: null, version: null })).toBe("mémoire d'une application inconnue, Connect IQ inconnue")
  })
})

describe('lignes de commande', () => {
  it('met entre guillemets un chemin qui porte une espace ou un caractère de l’interpréteur', () => {
    expect(guillemets('fenix7')).toBe('fenix7')
    expect(guillemets('D:\\mon dossier\\montre\\monkey.jungle')).toBe('"D:\\mon dossier\\montre\\monkey.jungle"')
    expect(guillemets('C:\\a&b')).toBe('"C:\\a&b"')
    expect(guillemets('C:\\Program Files (x86)\\x')).toBe('"C:\\Program Files (x86)\\x"')
    expect(() => guillemets('a"b')).toThrow(ErreurMontre)
    expect(() => guillemets('%APPDATA%')).toThrow(ErreurMontre)
    expect(() => guillemets('')).toThrow(ErreurMontre)
  })

  it('construit les lignes de monkeyc et de monkeydo', () => {
    const args = argumentsMonkeyc({ appareil: 'fenix7', jungle: 'D:\\a b\\monkey.jungle', sortie: 'D:\\a b\\bin\\tracker.prg', cle: 'C:\\Users\\x\\cle.der' })
    expect(ligneCommande('C:\\sdk\\bin\\monkeyc.bat', args)).toBe('C:\\sdk\\bin\\monkeyc.bat -d fenix7 -f "D:\\a b\\monkey.jungle" -o "D:\\a b\\bin\\tracker.prg" -y C:\\Users\\x\\cle.der -w')
    expect(argumentsMonkeyc({ appareil: 'fenix7', jungle: 'j', sortie: 's', cle: 'c', essais: true }).at(-1)).toBe('--unit-test')
    expect(ligneCommande('C:\\s d k\\monkeydo.bat', argumentsMonkeydo({ prg: 'D:\\a b\\g.prg', appareil: 'fenix7', essais: true, plateforme: 'win32' }))).toBe('"C:\\s d k\\monkeydo.bat" "D:\\a b\\g.prg" fenix7 /t')
    expect(argumentsMonkeydo({ prg: 'g.prg', appareil: 'fenix7', essais: true, plateforme: 'linux' })).toEqual(['g.prg', 'fenix7', '-t'])
    expect(argumentsMonkeydo({ prg: 'g.prg', appareil: 'fenix7' })).toEqual(['g.prg', 'fenix7'])
  })

  it.skipIf(process.platform !== 'win32')('coupe un programme dès que la sortie attendue est lue', async () => {
    const bat = join(dossier('outil du sdk', 'bin'), 'resume-puis-attente.bat')
    writeFileSync(bat, '@echo off\r\necho Ran 1 test\r\necho PASSED (passed=1, failed=0, errors=0)\r\nping -n 30 127.0.0.1 > nul\r\necho fin\r\n')
    const debut = Date.now()
    const r = await executer(ligneCommande(bat), { cwd: TEMP, secondes: 25, arreterSi: resumeLu })
    expect(r.arrete).toBe(true)
    expect(r.coupe).toBe(false)
    expect(Date.now() - debut).toBeLessThan(15000)
  }, 30000)

  it.skipIf(process.platform !== 'win32')('un .bat sous un dossier à espace reçoit ses chemins à espace entiers', async () => {
    const bat = join(dossier('outil du sdk', 'bin'), 'echo-args.bat')
    writeFileSync(bat, '@echo off\r\necho [%~1] [%~2] [%~3]\r\nexit /b 3\r\n')
    const r = await executer(ligneCommande(bat, ['D:\\mon dossier\\montre\\bin\\tracker.prg', 'fenix7', 'C:\\Program Files (x86)\\cle.der']), { cwd: TEMP })
    expect(r.sortie.trim()).toBe('[D:\\mon dossier\\montre\\bin\\tracker.prg] [fenix7] [C:\\Program Files (x86)\\cle.der]')
    expect(r.code).toBe(3)
    expect(r.coupe).toBe(false)
  })

  it.skipIf(process.platform !== 'win32')('coupe un programme dès que son signal d’arrêt est levé, ou aussitôt s’il l’est déjà', async () => {
    const bat = join(dossier('outil du sdk', 'bin'), 'attendre-signal.bat')
    writeFileSync(bat, '@echo off\r\necho debut\r\nping -n 30 127.0.0.1 > nul\r\necho fin\r\n')
    const arret = new AbortController()
    const debut = Date.now()
    const jeu = executer(ligneCommande(bat), { cwd: TEMP, secondes: 25, signal: arret.signal })
    setTimeout(() => arret.abort(), 300)
    const r = await jeu
    expect(r.arrete).toBe(true)
    expect(r.coupe).toBe(false)
    // La preuve de la coupure est la durée (le ping seul dure 29 s), pas l'absence de « fin » : taskkill /T tue le
    // ping avant son interpréteur de commandes, qui a parfois le temps d'écrire la ligne suivante avant de mourir.
    expect(Date.now() - debut).toBeLessThan(15000)
    const debutDeja = Date.now()
    const deja = await executer(ligneCommande(bat), { cwd: TEMP, secondes: 25, signal: AbortSignal.abort() })
    expect(deja.arrete).toBe(true)
    expect(Date.now() - debutDeja).toBeLessThan(15000)
  }, 30000)

  it.skipIf(process.platform !== 'win32')('coupe un programme qui ne rend pas la main', async () => {
    const bat = join(dossier('outil du sdk', 'bin'), 'attendre.bat')
    writeFileSync(bat, '@echo off\r\necho debut\r\nping -n 30 127.0.0.1 > nul\r\necho fin\r\n')
    const debut = Date.now()
    const r = await executer(ligneCommande(bat), { cwd: TEMP, secondes: 1 })
    expect(r.coupe).toBe(true)
    expect(r.sortie).toContain('debut')
    // Coupé par la durée, pas par l'absence de « fin » (voir l'essai du signal d'arrêt, plus haut).
    expect(Date.now() - debut).toBeLessThan(15000)
  }, 30000)
})

describe('sortie des essais', () => {
  const reussie = `Connecting to simulator.
------------------------------------------------------------------------------
Executing test essaiTemoin...
DEBUG (12:00): essai temoin : la chaine des essais tourne
PASS
==============================================================================
RESULTS
Test:                                     Status:
essaiTemoin                               PASS
Ran 1 test

PASSED (passed=1, failed=0, errors=0)
`
  const ratee = `------------------------------------------------------------------------------
Executing test essaiA...
PASS
------------------------------------------------------------------------------
Executing test essaiB...
FAIL
------------------------------------------------------------------------------
Executing test essaiC...
ERROR
==============================================================================
RESULTS
Test:                                     Status:
essaiA                                    PASS
essaiB                                    FAIL
essaiC                                    ERROR
Ran 3 tests

FAILED (passed=1, failed=1, errors=1)
`

  it('juge réussie une sortie dont le résumé est sans raté', () => {
    expect(lireSortieEssais(reussie)).toEqual({
      reussis: ['essaiTemoin'],
      rates: [],
      resume: { statut: 'PASSED', passes: 1, rates: 0, erreurs: 0 },
      joues: 1,
      ok: true,
    })
    expect(lireSortieEssais(reussie.replace(/\n/g, '\r\n')).ok).toBe(true)
    expect(verdictEssais(lireSortieEssais(reussie))).toEqual({ code: 0, phrases: ['Essais : PASSED, 1 réussi(s), 0 raté(s), 0 en erreur.'] })
  })

  it('lit aussi l’ancienne forme du résumé', () => {
    const ancienne = 'Executing test essaiA...\nPASS\nExecuting test essaiB...\nPASS\nRan 2 tests\n\nPASSED (failures=0, errors=0)\n'
    const lu = lireSortieEssais(ancienne)
    expect(lu).toMatchObject({ resume: { statut: 'PASSED', passes: null, rates: 0, erreurs: 0 }, joues: 2, ok: true })
    expect(verdictEssais(lu).phrases[0]).toBe('Essais : PASSED, 2 réussi(s), 0 raté(s), 0 en erreur.')
    expect(lireSortieEssais('Ran 1 test\nFAILED (failures=1, errors=0)').ok).toBe(false)
    // Résumé seul, sans nombre d'essais : il fait foi.
    expect(lireSortieEssais('PASSED (failures=0, errors=0)').ok).toBe(true)
  })

  it('juge ratée une sortie avec un essai raté ou en erreur, et les nomme', () => {
    const lu = lireSortieEssais(ratee)
    expect(lu.ok).toBe(false)
    expect(lu.reussis).toEqual(['essaiA'])
    expect(lu.rates).toEqual(['essaiB', 'essaiC'])
    expect(lu.resume).toEqual({ statut: 'FAILED', passes: 1, rates: 1, erreurs: 1 })
    expect(verdictEssais(lu)).toEqual({ code: 1, phrases: ['Essais : FAILED, 1 réussi(s), 1 raté(s), 1 en erreur.', 'Ratés : essaiB, essaiC'] })
  })

  it('le verdict vient du résumé seul, pas des statuts par essai', () => {
    expect(lireSortieEssais('Executing test essaiA...\nFAIL\nRan 1 test\nPASSED (passed=1, failed=0, errors=0)').ok).toBe(true)
    expect(lireSortieEssais('Executing test essaiA...\nPASS\nRan 1 test\nFAILED (passed=1, failed=0, errors=0)').ok).toBe(false)
  })

  it('juge ratée une sortie sans résumé, ou sans aucun essai, et dit pourquoi', () => {
    expect(lireSortieEssais('Executing test essaiA...\nPASS\n').ok).toBe(false)
    expect(lireSortieEssais('Executing test essaiA...\nPASS\n').resume).toBeNull()
    const zero = lireSortieEssais('Ran 0 tests\n\nPASSED (passed=0, failed=0, errors=0)')
    expect(zero.ok).toBe(false)
    expect(zero.joues).toBe(0)
    expect(verdictEssais(zero).phrases[0]).toMatch(/ne porte aucun essai/)
    expect(lireSortieEssais('Ran 0 tests\nPASSED (failures=0, errors=0)').ok).toBe(false)
    expect(lireSortieEssais('').ok).toBe(false)
    expect(verdictEssais(lireSortieEssais(''))).toMatchObject({ code: 1, phrases: [expect.stringMatching(/ne porte aucun essai/)] })
    expect(verdictEssais(lireSortieEssais('Connecting'), { coupe: true, duree: 180 }).phrases[0]).toMatch(/^Essais coupés après 180 s/)
  })

  it('voit le résumé dès qu’il est écrit, pour couper monkeydo', () => {
    expect(resumeLu('Ran 1 test\r\nPASSED (passed=1, failed=0, errors=0)')).toBe(true)
    expect(resumeLu('  FAILED (failures=1, errors=0)  ')).toBe(true)
    // Ligne encore incomplète : pas de parenthèse fermante.
    expect(resumeLu('PASSED (passed=1, fai')).toBe(false)
    expect(resumeLu('Executing test essaiA...\nPASS')).toBe(false)
  })

  it('juge un lancement sur sa sortie, jamais sur le code de monkeydo', () => {
    expect(echecLancement('Unable to connect to simulator.')).toMatch(/joindre le simulateur/)
    expect(echecLancement('Error: Unhandled Exception\nEncountered app crash.')).toMatch(/planté/)
    expect(echecLancement('Connecting to simulator.\nTracker demarre')).toBeNull()
    expect(echecLancement('')).toBeNull()
  })

  it('reconnaît un simulateur qui n’accepte pas encore la connexion', () => {
    expect(echecConnexion('Unable to connect to simulator.')).toBe(true)
    expect(echecConnexion('java.net.ConnectException: Connection refused: connect')).toBe(true)
    expect(echecConnexion(reussie)).toBe(false)
    expect(echecConnexion('Connecting to simulator.\nDEBUG: bonjour')).toBe(false)
  })
})

describe('montre branchée', () => {
  it('trouve le premier lecteur qui porte GARMIN\\APPS', () => {
    const sans = dossier('lecteur vide')
    const avec = dossier('lecteur montre')
    dossier('lecteur montre', 'GARMIN', 'APPS')
    expect(trouverLecteurGarmin([sans, avec])).toBe(join(avec, 'GARMIN', 'APPS'))
    expect(trouverLecteurGarmin([sans])).toBeNull()
    expect(trouverLecteurGarmin(['E:\\', 'F:\\'], (p) => p.startsWith('F:'))).toBe(join('F:\\', 'GARMIN', 'APPS'))
  })

  it('nomme le journal de plantage, en .YAML ou en .YML', () => {
    expect(journalDePlantage(['TRACKER.TXT', 'CIQ_LOG.YAML'])).toBe('CIQ_LOG.YAML')
    expect(journalDePlantage(['ciq_log.yml'])).toBe('ciq_log.yml')
    expect(journalDePlantage(['TRACKER.TXT', 'CIQ_LOG.BAK'])).toBeNull()
  })

  it('appelle le script de la montre en MTP par Windows PowerShell, sans profil', () => {
    expect(argumentsMtp({ script: 'C:\\m\\s.ps1', action: 'copier', fichier: 'D:\\a b\\g.prg', secondes: 30 })).toEqual([
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\m\\s.ps1', '-Action', 'copier', '-Fichier', 'D:\\a b\\g.prg', '-Secondes', '30',
    ])
    expect(argumentsMtp({ script: 's.ps1', action: 'journaux', destination: 'D:\\j', secondes: 5 })).toEqual([
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 's.ps1', '-Action', 'journaux', '-Destination', 'D:\\j', '-Secondes', '5',
    ])
    // Les noms des fichiers d'activité à recopier, séparés par la barre verticale, interdite dans un nom de fichier.
    expect(argumentsMtp({ script: 's.ps1', action: 'recopier', destination: 'D:\\s', noms: ['a.fit', 'b.fit'], secondes: 5 })).toEqual([
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 's.ps1', '-Action', 'recopier', '-Destination', 'D:\\s', '-Noms', 'a.fit|b.fit', '-Secondes', '5',
    ])
    expect(argumentsMtp({ script: 's.ps1', action: 'activites', noms: [], secondes: 5 })).not.toContain('-Noms')
  })

  it('lit la sortie du script de la montre en MTP', () => {
    expect(lireSortieMtp('MONTRE Instinct 3 - AMOLED\r\nRESULTAT COPIE tracker.prg (1234 octets)\r\n', 0)).toEqual({
      statut: 'copie',
      montre: 'Instinct 3 - AMOLED',
      fichiers: [],
      activites: [],
      detail: 'tracker.prg (1234 octets)',
    })
    expect(lireSortieMtp('MONTRE X\nFICHIER CIQ_LOG.YAML\nFICHIER TRACKER.TXT\nRESULTAT JOURNAUX 2\n', 0)).toMatchObject({ statut: 'journaux', fichiers: ['CIQ_LOG.YAML', 'TRACKER.TXT'] })
    expect(lireSortieMtp('RESULTAT AUCUNE_MONTRE \n', 2)).toMatchObject({ statut: 'aucune-montre', montre: null })
    expect(lireSortieMtp('MONTRE X\nRESULTAT DOSSIER_INTROUVABLE GARMIN\\APPS\\LOGS', 3)).toMatchObject({ statut: 'dossier-introuvable', detail: 'GARMIN\\APPS\\LOGS' })
    expect(lireSortieMtp('MONTRE X\nRESULTAT DELAI fichier absent', 4).statut).toBe('delai')
    // Réussite annoncée mais code d'échec, ou aucune ligne de résultat : erreur.
    expect(lireSortieMtp('RESULTAT COPIE g.prg', 1).statut).toBe('erreur')
    expect(lireSortieMtp('Exception inattendue', 1)).toMatchObject({ statut: 'erreur', detail: 'Exception inattendue' })
    expect(lireSortieMtp('', null)).toMatchObject({ statut: 'erreur', detail: 'aucune sortie (code null)' })
  })

  it('lit la liste des fichiers d’activité de la montre', () => {
    const sortie = 'MONTRE Instinct 3 - 45mm\nACTIVITE 2026-11-24-23-07-14.fit|10087|2026-11-24T22:09:00\nACTIVITE vieux.fit|512|\nACTIVITE illisible\nRESULTAT ACTIVITES 3\n'
    expect(lireSortieMtp(sortie, 0)).toEqual({
      statut: 'activites',
      montre: 'Instinct 3 - 45mm',
      fichiers: [],
      activites: [
        { nom: '2026-11-24-23-07-14.fit', octets: 10087, date: '2026-11-24T22:09:00' },
        { nom: 'vieux.fit', octets: 512, date: null },
      ],
      detail: '3',
    })
    expect(lireSortieMtp('MONTRE X\nRESULTAT AUCUNE_ACTIVITE \n', 0).statut).toBe('aucune-activite')
    expect(lireSortieMtp('MONTRE X\nFICHIER a.fit\nRESULTAT RECOPIE 1\n', 0)).toMatchObject({ statut: 'recopie', fichiers: ['a.fit'] })
    expect(lireSortieMtp('MONTRE X\nRESULTAT RECOPIE 1\n', 1).statut).toBe('erreur')
    expect(lireSortieMtp('MONTRE X\nRESULTAT DOSSIER_INTROUVABLE GARMIN\\Activity', 3)).toMatchObject({ statut: 'dossier-introuvable', detail: 'GARMIN\\Activity' })
  })

  it('lit une ligne de fichier d’activité, ou la refuse', () => {
    expect(lireActivite('a.fit|12|2026-11-25T10:00:00')).toEqual({ nom: 'a.fit', octets: 12, date: '2026-11-25T10:00:00' })
    expect(lireActivite('a.fit|0|')).toEqual({ nom: 'a.fit', octets: 0, date: null })
    expect(lireActivite('a.fit|douze|')).toBeNull()
    expect(lireActivite('|12|')).toBeNull()
    expect(lireActivite('')).toBeNull()
  })

  it('ne garde que les fichiers FIT', () => {
    expect(estFichierFit('2026-11-24-23-07-14.fit')).toBe(true)
    expect(estFichierFit('B5OH1803.FIT')).toBe(true)
    expect(estFichierFit('notes.txt')).toBe(false)
    expect(estFichierFit('fit')).toBe(false)
  })

  it('range les fichiers d’activité du plus récent au plus ancien', () => {
    const activites = [
      { nom: '2026-11-20-09-00-00.fit', octets: 1, date: '2026-11-20T09:30:00' },
      { nom: 'journal.txt', octets: 1, date: '2026-11-30T00:00:00' },
      { nom: '2026-11-25-18-00-00.fit', octets: 1, date: '2026-11-25T18:40:00' },
      { nom: 'sans-date.fit', octets: 1, date: null },
      { nom: '2026-11-24-23-07-14.fit', octets: 1, date: '2026-11-24T22:09:00' },
    ]
    expect(trierActivites(activites).map((a) => a.nom)).toEqual([
      '2026-11-25-18-00-00.fit', '2026-11-24-23-07-14.fit', '2026-11-20-09-00-00.fit', 'sans-date.fit',
    ])
    // Même date, ou aucune : le nom de Garmin, l'heure du départ, décide ; la liste reçue n'est pas touchée.
    const memeDate = [
      { nom: '2026-11-25-10-00-00.fit', octets: 1, date: null },
      { nom: '2026-11-25-11-00-00.fit', octets: 1, date: null },
    ]
    expect(trierActivites(memeDate).map((a) => a.nom)).toEqual(['2026-11-25-11-00-00.fit', '2026-11-25-10-00-00.fit'])
    expect(memeDate[0].nom).toBe('2026-11-25-10-00-00.fit')
  })

  it('choisit les plus récents, sans recopier ce qui est déjà là', () => {
    const activites = [
      { nom: 'a.fit', octets: 100, date: '2026-11-21T10:00:00' },
      { nom: 'b.fit', octets: 200, date: '2026-11-22T10:00:00' },
      { nom: 'c.fit', octets: 300, date: '2026-11-23T10:00:00' },
      { nom: 'd.fit', octets: 400, date: '2026-11-24T10:00:00' },
    ]
    expect(NOMBRE_SESSIONS).toBe(3)
    const { choisies, aCopier } = choisirSessions(activites, NOMBRE_SESSIONS)
    expect(choisies.map((a) => a.nom)).toEqual(['d.fit', 'c.fit', 'b.fit'])
    expect(aCopier.map((a) => a.nom)).toEqual(['d.fit', 'c.fit', 'b.fit'])
    // Déjà là, même taille : laissé ; taille différente (copie interrompue) : recopié.
    const deja = choisirSessions(activites, 2, new Map([['d.fit', 400], ['c.fit', 12]]))
    expect(deja.choisies.map((a) => a.nom)).toEqual(['d.fit', 'c.fit'])
    expect(deja.aCopier.map((a) => a.nom)).toEqual(['c.fit'])
    // Plus demandé qu'il n'y en a : tous ; aucun fichier : rien.
    expect(choisirSessions(activites, 10).choisies).toHaveLength(4)
    expect(choisirSessions([], 3)).toEqual({ choisies: [], aCopier: [] })
  })

  it('dit en clair un résultat de la montre en MTP qui n’est pas une réussite', () => {
    expect(phraseMtp({ statut: 'aucune-montre', montre: null, detail: '' })).toMatch(/^Aucune montre trouvée en MTP/)
    expect(phraseMtp({ statut: 'dossier-introuvable', montre: 'Instinct 3', detail: 'GARMIN\\APPS' })).toBe('Dossier GARMIN\\APPS introuvable sur Instinct 3.')
    expect(phraseMtp({ statut: 'delai', montre: null, detail: 'fichier absent' })).toBe('Délai dépassé : fichier absent.')
    expect(phraseMtp({ statut: 'erreur', montre: null, detail: '' })).toMatch(/cause inconnue/)
  })

  it('le script de la montre en MTP reste lisible par Windows PowerShell 5.1', () => {
    const octets = readFileSync(SCRIPT_MTP)
    expect([...octets].every((o) => o < 128)).toBe(true)
    const texte = octets.toString('latin1')
    for (const absent of ['&&', '||', '?.', '??']) expect(texte).not.toContain(absent)
  })
})

describe('capture du simulateur', () => {
  it('range la capture d’un modèle dans montre/bin/captures, et refuse un nom qui en sortirait', () => {
    expect(cheminsCapture('fenix7', 'D:\\m\\captures')).toEqual({
      ecran: join('D:\\m\\captures', 'fenix7.png'),
      fenetre: join('D:\\m\\captures', 'fenix7-fenetre.png'),
    })
    expect(cheminsCapture('instinct3amoled45mm').ecran).toMatch(/montre[\\/]bin[\\/]captures[\\/]instinct3amoled45mm\.png$/)
    for (const faux of ['..\\x', 'a/b', '', null, 'fenix 7']) expect(() => cheminsCapture(faux)).toThrow(ErreurMontre)
  })

  it('nomme la capture d’une démonstration par son scénario, et d’une autre langue que le français par sa langue', () => {
    const d = 'D:\\m\\captures'
    expect(cheminsCapture('fenix7', d, { demo: 'pause' }).ecran).toBe(join(d, 'fenix7-pause.png'))
    expect(cheminsCapture('fenix7', d, { demo: 'pause' }).fenetre).toBe(join(d, 'fenix7-pause-fenetre.png'))
    expect(cheminsCapture('fenix7', d, { demo: 'marche', langue: 'eng' }).ecran).toBe(join(d, 'fenix7-marche-eng.png'))
    expect(cheminsCapture('fenix7', d, { demo: 'aucun', langue: 'fre' }).ecran).toBe(join(d, 'fenix7.png'))
    expect(cheminsCapture('fenix7', d, { langue: 'eng' }).ecran).toBe(join(d, 'fenix7-eng.png'))
    expect(cheminsCapture('fenix7', d, { demo: 'descente', ecran: 'vent' }).ecran).toBe(join(d, 'fenix7-vent-descente.png'))
    expect(cheminsCapture('fenix7', d, { demo: 'marche', ecran: 'vitesse' }).ecran).toBe(join(d, 'fenix7-marche.png'))
    expect(cheminsCapture('fenix7', d, { release: true }).ecran).toBe(join(d, 'fenix7-release.png'))
    expect(() => cheminsCapture('fenix7', d, { demo: 'marche', ecran: '../x' })).toThrow(ErreurMontre)
    expect(() => cheminsCapture('fenix7', d, { demo: '../x' })).toThrow(ErreurMontre)
    expect(() => cheminsCapture('fenix7', d, { langue: 'deu' })).toThrow(ErreurMontre)
  })

  it('lit dans simulator.json l’écran de la montre et l’image du modèle', () => {
    const json = JSON.stringify({
      display: { isTouch: false, location: { height: 390, width: 390, x: 120, y: 217 }, shape: 'round' },
      image: 'device.png',
      layouts: [{ image: 'dDial_window.png' }],
    })
    expect(lireSimulatorJson(json)).toEqual({ zone: { x: 120, y: 217, largeur: 390, hauteur: 390 }, image: 'device.png' })
    expect(lireSimulatorJson('\uFEFF{"display":{"location":{"x":99,"y":164,"width":176,"height":176}}}')).toEqual({
      zone: { x: 99, y: 164, largeur: 176, hauteur: 176 },
      image: null,
    })
    // Zone fausse ou absente, image qui sortirait du dossier du modèle : null, sans lever.
    expect(lireSimulatorJson('{"display":{"location":{"x":-1,"y":0,"width":10,"height":10}},"image":"..\\\\x.png"}')).toEqual({ zone: null, image: null })
    expect(lireSimulatorJson('{"display":{"location":{"x":1.5,"y":0,"width":10,"height":10}},"image":"a.bmp"}')).toEqual({ zone: null, image: 'a.bmp' })
    expect(lireSimulatorJson('{"image":"C:x.png"}').image).toBeNull()
    for (const texte of ['', 'pas du json', 'null', '[]', '{"display":{}}', undefined]) expect(lireSimulatorJson(texte)).toEqual({ zone: null, image: null })
  })

  it('appelle le script de capture par Windows PowerShell, sans profil', () => {
    expect(argumentsCapture({ script: 'C:\\m\\c.ps1', sortie: 'D:\\a b\\x.png' })).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\m\\c.ps1', '-Sortie', 'D:\\a b\\x.png'])
    expect(
      argumentsCapture({ script: 'c.ps1', sortie: 'x.png', fenetre: 'x-fenetre.png', zone: { x: 120, y: 217, largeur: 390, hauteur: 390 }, modele: 'D:\\m\\device.png' }),
    ).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'c.ps1', '-Sortie', 'x.png', '-Zone', '120,217,390,390', '-Fenetre', 'x-fenetre.png', '-Modele', 'D:\\m\\device.png'])
  })

  it('lit la sortie du script de capture', () => {
    expect(lireSortieCapture('FENETRE 801x1031\r\nROGNEE 120,217,390,390\r\nMODELE 518/540\r\nRESULTAT CAPTURE 390x390 1675/119488\r\n', 0)).toEqual({
      statut: 'capture',
      fenetre: '801x1031',
      rognee: true,
      raison: null,
      modele: { verifie: true, concordance: '518/540' },
      image: '390x390',
      dessines: 1675,
      total: 119488,
      detail: '390x390 1675/119488',
    })
    expect(lireSortieCapture('FENETRE 480x662\nENTIERE aucune zone donnee\nMODELE non verifie : aucune image du modele donnee\nRESULTAT CAPTURE 480x662 9/9', 0)).toMatchObject({
      statut: 'capture',
      rognee: false,
      raison: 'aucune zone donnee',
      modele: { verifie: false, raison: 'aucune image du modele donnee' },
    })
    expect(lireSortieCapture('FENETRE 20x20\nROGNEE 0,0,20,20\nRESULTAT IMAGE_UNIE 20x20 0/316', 4)).toMatchObject({ statut: 'image-unie', image: '20x20', dessines: 0, total: 316 })
    expect(lireSortieCapture("FENETRE 480x662\nRESULTAT AUTRE_MODELE fenetre 480x662 plus petite que l'image du modele 641x824", 5)).toMatchObject({ statut: 'autre-modele', image: null })
    expect(lireSortieCapture('RESULTAT AUCUN_SIMULATEUR \n', 2)).toMatchObject({ statut: 'aucun-simulateur', fenetre: null, rognee: null, modele: null })
    expect(lireSortieCapture('RESULTAT AUCUNE_FENETRE ', 3).statut).toBe('aucune-fenetre')
    // Réussite annoncée mais code d'échec, mot inconnu, ou aucune ligne de résultat : erreur.
    expect(lireSortieCapture('RESULTAT CAPTURE 1x1 1/1', 1).statut).toBe('erreur')
    expect(lireSortieCapture('RESULTAT AUTRE_CHOSE x', 0).statut).toBe('erreur')
    expect(lireSortieCapture('Add-Type : erreur de compilation', 1)).toMatchObject({ statut: 'erreur', detail: 'Add-Type : erreur de compilation' })
    expect(lireSortieCapture('', null)).toMatchObject({ statut: 'erreur', detail: 'aucune sortie (code null)' })
  })

  it('dit en clair une capture qui n’est pas une réussite', () => {
    expect(phraseCapture({ statut: 'aucun-simulateur', detail: '' })).toMatch(/^Aucun simulateur en marche/)
    expect(phraseCapture({ statut: 'aucune-fenetre', detail: '' })).toMatch(/^Fenêtre du simulateur introuvable : il lui faut une session Windows ouverte/)
    expect(phraseCapture({ statut: 'image-unie', detail: '20x20 0/316', image: '20x20' })).toMatch(/^Capture refusée : l'écran capturé \(20x20\) est d'une seule couleur/)
    expect(phraseCapture({ statut: 'autre-modele', detail: 'tour de l’écran 3/252 points concordants' }, 'fenix7')).toMatch(
      /^Capture refusée : le simulateur ne montre pas fenix7 \(tour de l’écran 3\/252 points concordants\)\. .*allonger --secondes/,
    )
    expect(phraseCapture({ statut: 'erreur', detail: '' })).toBe('Échec de la capture du simulateur : cause inconnue.')
  })

  it('le script de capture reste lisible par Windows PowerShell 5.1', () => {
    const octets = readFileSync(SCRIPT_CAPTURE)
    expect([...octets].every((o) => o < 128)).toBe(true)
    // Le code C# donné à Add-Type, entre @' et '@, n'est pas lu par PowerShell : ses opérateurs y sont permis.
    const texte = octets.toString('latin1')
    const horsCsharp = texte.replace(/@'\r?\n[\s\S]*?\r?\n'@/g, '')
    expect(horsCsharp.length).toBeLessThan(texte.length)
    for (const absent of ['&&', '||', '?.', '??']) expect(horsCsharp).not.toContain(absent)
  })
})

describe('port du simulateur', () => {
  /** Un petit serveur TCP local, sur un port libre choisi par le système. */
  const ouvrirServeur = (port = 0) =>
    new Promise((ok) => {
      const serveur = createServer((prise) => prise.destroy())
      serveur.listen(port, '127.0.0.1', () => ok(serveur))
    })
  const fermer = (serveur) => new Promise((ok) => serveur.close(() => ok()))

  it('sonde un port ouvert et un port fermé', async () => {
    const serveur = await ouvrirServeur()
    const ouvert = serveur.address().port
    const autre = await ouvrirServeur()
    const ferme = autre.address().port
    await fermer(autre)
    try {
      expect(await sonderPort(ouvert)).toBe(true)
      expect(await sonderPort(ferme)).toBe(false)
      expect(await portsOuverts([ferme, ouvert])).toEqual([ouvert])
      expect(await attendrePort([ferme, ouvert], { totalMs: 1000, pauseMs: 50 })).toBe(ouvert)
    } finally {
      await fermer(serveur)
    }
  })

  it('attend un port qui s’ouvre, et abandonne après le délai', async () => {
    const provisoire = await ouvrirServeur()
    const port = provisoire.address().port
    await fermer(provisoire)
    expect(await attendrePort([port], { totalMs: 300, pauseMs: 50 })).toBeNull()
    let serveur = null
    const ouverture = new Promise((ok) => setTimeout(() => ouvrirServeur(port).then((s) => ok((serveur = s))), 400))
    try {
      expect(await attendrePort([port], { totalMs: 5000, pauseMs: 50 })).toBe(port)
    } finally {
      await ouverture
      await fermer(serveur)
    }
  })
})

describe('arguments', () => {
  it('commande, modèle et durée ; sans --secondes, la durée est laissée à la commande', () => {
    const sans = { demo: null, langue: null, ecran: null, release: false, memoire: false, nombre: null }
    expect(analyserArguments([])).toEqual({ commande: null, appareil: null, secondes: null, ...sans })
    expect(analyserArguments(['lancer', 'fr965', '--secondes', '30'])).toEqual({ commande: 'lancer', appareil: 'fr965', secondes: 30, ...sans })
    expect(analyserArguments(['capture', 'fenix7'])).toEqual({ commande: 'capture', appareil: 'fenix7', secondes: null, ...sans })
    expect(analyserArguments(['capture', '--secondes', '2.5'])).toEqual({ commande: 'capture', appareil: null, secondes: 2.5, ...sans })
    expect(() => analyserArguments(['lancer', '--secondes', 'zero'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['lancer', '--secondes'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['lancer', '--vite'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['lancer', 'a', 'b'])).toThrow(ErreurMontre)
  })

  it('scénario de démonstration, langue des textes et construction pour la montre', () => {
    expect(analyserArguments(['capture', 'fenix7', '--demo', 'pause', '--langue', 'eng', '--ecran', 'pumping'])).toEqual({
      commande: 'capture', appareil: 'fenix7', secondes: null, demo: 'pause', langue: 'eng', ecran: 'pumping', release: false, memoire: false, nombre: null,
    })
    expect(analyserArguments(['lancer', 'fenix7', '--release', '--memoire'])).toMatchObject({ release: true, memoire: true })
    expect(() => analyserArguments(['capture', '--ecran', 'balise'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['capture', '--ecran'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['capture', '--langue', 'spa'])).toThrow(ErreurMontre)
    expect(analyserArguments(['construire', '--release']).release).toBe(true)
    expect(analyserArguments(['sessions', '--nombre', '5']).nombre).toBe(5)
    for (const faux of ['0', '-1', '2.5', 'trois', undefined]) {
      expect(() => analyserArguments(['sessions', '--nombre', ...(faux === undefined ? [] : [faux])])).toThrow(ErreurMontre)
    }
    expect(() => analyserArguments(['capture', '--demo', 'vent'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['capture', '--demo'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['capture', '--langue', 'deu'])).toThrow(ErreurMontre)
    expect(() => analyserArguments(['capture', '--langue'])).toThrow(ErreurMontre)
  })

  it('options selon la commande : --release pour construire, lancer et capture, sans démonstration ; --memoire pour lancer et capture', () => {
    const options = (argv) => verifierOptions(analyserArguments(argv))
    expect(options(['lancer', '--release'])).toEqual({ demo: 'aucun', langue: 'fre', ecran: 'vitesse', memoire: false })
    expect(options(['capture', '--release', '--demo', 'aucun', '--memoire'])).toEqual({ demo: 'aucun', langue: 'fre', ecran: 'vitesse', memoire: true })
    expect(options(['construire', '--release']).demo).toBe('aucun')
    expect(options(['lancer', '--demo', 'marche', '--memoire']).memoire).toBe(true)
    expect(() => options(['lancer', '--release', '--demo', 'marche'])).toThrow(ErreurMontre)
    expect(() => options(['installer', '--release'])).toThrow(ErreurMontre)
    expect(() => options(['construire', '--memoire'])).toThrow(ErreurMontre)
    expect(() => options(['essais', '--demo', 'marche'])).toThrow(ErreurMontre)
    expect(() => options(['lancer', '--ecran', 'vent'])).toThrow(ErreurMontre)
    expect(() => options(['lancer', '--nombre', '2'])).toThrow(ErreurMontre)
  })
})

describe('constructions pour le simulateur et pour la montre', () => {
  it('passe plusieurs jungles en une liste séparée par des points-virgules, et -r pour la montre', () => {
    const args = argumentsMonkeyc({ appareil: 'fenix7', jungle: ['D:\\a b\\monkey.jungle', 'D:\\a b\\bin\\simulateur.jungle'], sortie: 's', cle: 'c' })
    expect(args.slice(0, 4)).toEqual(['-d', 'fenix7', '-f', 'D:\\a b\\monkey.jungle;D:\\a b\\bin\\simulateur.jungle'])
    expect(ligneCommande('m.bat', args)).toContain('-f "D:\\a b\\monkey.jungle;D:\\a b\\bin\\simulateur.jungle"')
    expect(args).not.toContain('-r')
    expect(argumentsMonkeyc({ appareil: 'fenix7', jungle: 'j', sortie: 's', cle: 'c', release: true }).at(-1)).toBe('-r')
  })

  it('écrit le second jungle : ne garde que le scénario et l’écran voulus, et remplace les textes anglais par les français', () => {
    const pause = jungleSimulateur({ demo: 'pause', langue: 'fre' })
    expect(pause).toContain('base.excludeAnnotations = scenario_aucun;scenario_avant;scenario_marche;scenario_fin;scenario_perdu;scenario_inconnu;scenario_descente;scenario_rapide;scenario_enregistrer;scenario_menu;scenario_saisie;scenario_refus;scenario_saisie70;scenario_saisie200;scenario_saisie20;scenario_saisiefixe;scenario_tenue;scenario_apied;scenario_ouverture;scenario_sansvent;scenario_recherche;scenario_sport;scenario_sportpied;scenario_sportvelo;scenario_sportsurf;scenario_sportentrainement;scenario_pied;scenario_velo;scenario_entrainement;scenario_retour;scenario_piedmarche;scenario_velomarche;scenario_piedmenu;scenario_menupret;scenario_surf;scenario_vagues;scenario_surfsansvagues;scenario_surfmarche;scenario_surfmenu;scenario_basdroit;scenario_surfbasdroit;scenario_timer;scenario_timerrepos;scenario_timerpause;scenario_timergeneral;scenario_pausetotale;scenario_choixpause;scenario_timermenu;scenario_timersansenreg;scenario_choixsansenreg;scenario_timertel;scenario_timervitesse;scenario_timermoyenne;scenario_timerjournal;scenario_seances;scenario_sportactivites;scenario_lignetimer;scenario_listetimers;scenario_timermuscu;scenario_pausedemandee;scenario_nonenregistre;scenario_relance;scenario_telabsent;scenario_telouvrir;ecran_vent;ecran_pumping;memoire\n')
    expect(pause).toContain('base.lang.eng = resources/strings\n')
    expect(jungleSimulateur({ demo: 'marche', ecran: 'vent', langue: 'eng' })).toContain(';ecran_vitesse;ecran_pumping;memoire\n')
    // Le relevé de la mémoire, sans démonstration : tous les scénarios écartés, sauf « aucun », et la jumelle vide.
    const memoire = /base\.excludeAnnotations = (.*)\n/.exec(jungleSimulateur({ demo: 'aucun', langue: 'eng', memoire: true }))[1].split(';')
    expect(memoire).toContain('sansmemoire')
    expect(memoire).not.toContain('memoire')
    expect(memoire).not.toContain('scenario_aucun')
    expect(memoire).not.toContain('ecran_vitesse')
    expect(memoire).toHaveLength(SCENARIOS_DEMO.length - 1 + ECRANS_DEMO.length - 1 + 1)
    expect(jungleSimulateur({ demo: 'aucun', langue: 'fre' })).not.toContain('excludeAnnotations')
    expect(jungleSimulateur({ demo: 'avant', langue: 'eng' })).not.toContain('base.lang')
    expect(LANGUES.eng).toBeNull()
    expect(jungleSimulateur({ demo: 'aucun', langue: 'eng' })).toBeNull()
    expect(jungleSimulateur()).toContain(`base.lang.eng = ${LANGUES.fre}`)
    for (const s of SCENARIOS_DEMO.filter((n) => n !== 'aucun')) {
      for (const e of ECRANS_DEMO) {
        const exclues = /base\.excludeAnnotations = (.*)\n/.exec(jungleSimulateur({ demo: s, ecran: e, langue: 'eng' }))[1].split(';')
        expect(exclues).toHaveLength(SCENARIOS_DEMO.length - 1 + ECRANS_DEMO.length - 1 + 1)
        expect(exclues).not.toContain(`scenario_${s}`)
        expect(exclues).not.toContain(`ecran_${e}`)
      }
    }
    expect(() => jungleSimulateur({ demo: 'vent' })).toThrow(ErreurMontre)
    expect(() => jungleSimulateur({ ecran: 'balise' })).toThrow(ErreurMontre)
    expect(() => jungleSimulateur({ langue: 'spa' })).toThrow(ErreurMontre)
  })

  it('monkey.jungle exclut tous les scénarios sauf « aucun » et tous les écrans sauf « vitesse », et ne lit que le dossier source', () => {
    const jungle = readFileSync(new URL('./monkey.jungle', import.meta.url), 'utf8')
    const exclues = /^base\.excludeAnnotations = (.*)$/m.exec(jungle)[1].trim().split(';')
    expect(exclues.sort()).toEqual([
      ...SCENARIOS_DEMO.filter((s) => s !== 'aucun').map((s) => `scenario_${s}`),
      ...ECRANS_DEMO.filter((e) => e !== 'vitesse').map((e) => `ecran_${e}`),
      'memoire',
    ].sort())
    expect([...jungle.matchAll(/^.*\.sourcePath = .*$/gm)].map((m) => m[0])).toEqual(['base.sourcePath = source'])
    const demo = lireSource('TrackerDemo.mc')
    for (const s of SCENARIOS_DEMO) expect(demo).toContain(`(:scenario_${s})`)
    for (const e of ECRANS_DEMO) expect(demo).toContain(`(:ecran_${e})`)
  })
})

describe('polices de chiffres', () => {
  /** Un caractère rendu : case de w × h, pixels pleins aux positions données, origine (x, y) depuis la plume. */
  const rendu = (c, w, h, pleins, { x = 0, y = -h, avance = w, valeur = 255 } = {}) => {
    const a = new Uint8Array(w * h)
    for (const [i, j] of pleins) a[j * w + i] = valeur
    return { c, w, h, a, x, y, avance }
  }

  it('rogne un caractère à ses pixels pleins et décale son origine d’autant ; un caractère vide reste nul', () => {
    const g = rogner(rendu('8', 6, 5, [[2, 1], [3, 3]], { x: -10, y: -20 }))
    expect({ x: g.x, y: g.y, w: g.w, h: g.h }).toEqual({ x: -8, y: -19, w: 2, h: 3 })
    expect([...g.a]).toEqual([255, 0, 0, 0, 0, 255])
    expect(rogner(rendu(',', 4, 4, [])).w).toBe(0)
  })

  it('donne aux chiffres une chasse fixe, le plus large plus l’espace, chacun centré ; aux autres leur largeur plus l’espace', () => {
    const prets = chasseFixe([rendu('1', 4, 10, [[0, 0]]), rendu('8', 9, 10, [[0, 0]]), rendu(',', 3, 4, [[0, 0]])], 2)
    const par = Object.fromEntries(prets.map((g) => [g.c, g]))
    expect(par['1'].avance).toBe(11)
    expect(par['8'].avance).toBe(11)
    expect(par['1'].x).toBe(3)
    expect(par['8'].x).toBe(1)
    expect(par[','].avance).toBe(5)
    expect(par[','].x).toBe(1)
  })

  it('range les caractères par rangées dans la largeur permise, sans chevauchement', () => {
    const glyphes = ['0', '1', '2', '3'].map((c) => ({ ...rendu(c, 30, 40, []), w: 30, h: 40 }))
    const { glyphes: places, largeur, hauteur } = empaqueter(glyphes, 70, 2)
    expect(largeur).toBeLessThanOrEqual(70)
    expect(hauteur).toBe(82)
    const cases = new Set(places.map((g) => `${g.px},${g.py}`))
    expect(cases.size).toBe(4)
  })

  it('calcule la ligne de base et la hauteur de la police d’après ses caractères', () => {
    expect(lignes([{ w: 5, h: 50, y: -49 }, { w: 3, h: 21, y: -7 }])).toEqual({ base: 49, hauteur: 63 })
  })

  it('écrit le texte BMFont : lignes, image, et un caractère par ligne, décalage vertical depuis le haut de la ligne', () => {
    const texte = texteFnt({
      taille: 66, poids: 800, base: 49, hauteur: 63, largeur: 100, hauteurImage: 50, image: 'g.png',
      glyphes: [{ c: '—', px: 4, py: 5, w: 53, h: 9, x: 1, y: -24, avance: 56 }],
    })
    expect(texte).toContain('common lineHeight=63 base=49 scaleW=100 scaleH=50 pages=1')
    expect(texte).toContain('page id=0 file="g.png"')
    expect(texte).toContain('chars count=1')
    expect(texte).toContain('char id=8212 x=4 y=5 width=53 height=9 xoffset=1 yoffset=25 xadvance=56 page=0 chnl=15')
    expect(texte).toContain('smooth=1')
  })

  it('écrit un PNG valide : signature, en-tête RGBA, CRC des blocs', () => {
    const fichier = png(2, 1, Uint8Array.from([255, 255, 255, 0, 255, 255, 255, 255]))
    expect([...fichier.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(fichier.subarray(12, 16).toString('latin1')).toBe('IHDR')
    expect(fichier.readUInt32BE(16)).toBe(2)
    expect(fichier.readUInt32BE(20)).toBe(1)
    expect(fichier[25]).toBe(6)
    expect(fichier.readUInt32BE(29)).toBe(crc32(fichier.subarray(12, 29)))
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })

  it('fabrique une police qui garde ses gris', () => {
    const rendus = [rendu('0', 6, 8, [[1, 1], [2, 2]], { valeur: 200, x: -1, y: -8, avance: 6 }), rendu('1', 6, 8, [[3, 4]], { valeur: 100, x: -1, y: -8, avance: 6 })]
    const police = fabriquerPolice(rendus, { taille: 10, poids: 800, image: 'l.png' })
    expect(police.fnt).toContain('chars count=2')
    expect(police.fnt).not.toContain('width=0 height=0')
  })

  it('lit le résultat écrit dans la page par Chrome, entités remises', () => {
    expect(texteDuDom('<html><body><pre id="r">[{"a":"x &amp; &lt;y&gt;"}]</pre></body></html>')).toBe('[{"a":"x & <y>"}]')
    expect(texteDuDom('<html></html>')).toBeNull()
  })

  it('écrit les ressources des polices, et a une famille par taille d’écran des produits du manifeste', () => {
    expect(xmlPolices()).toContain('<font id="ChiffresGrands" filename="chiffres-grands.fnt" antialias="true"/>')
    expect(xmlPolices()).toContain('<font id="ChiffresMoyens" filename="chiffres-moyens.fnt" antialias="true"/>')
    expect(CARACTERES).toBe('0123456789,.—°')
    for (const [famille, t] of Object.entries(TAILLES)) {
      expect(famille).toMatch(/^[a-z]+-\d+x\d+$/)
      expect(t.grands).toBeGreaterThan(t.moyens)
      expect(readFileSync(new URL(`./resources-${famille}/fonts/polices.xml`, import.meta.url), 'utf8')).toBe(xmlPolices())
      for (const p of POLICES) {
        const fnt = readFileSync(new URL(`./resources-${famille}/fonts/${p.fichier}.fnt`, import.meta.url), 'utf8')
        expect(fnt).toContain(`size=${t[p.taille]} `)
        expect(fnt).toContain(`chars count=${[...CARACTERES].length}`)
      }
    }
    expect(Object.keys(TAILLES).sort()).toEqual(['round-260x260', 'round-390x390', 'round-416x416', 'round-454x454'])
  })
})

describe('logos des activités', () => {
  it('chaque logo a un tracé valide, distinct des autres ; le paddle foil a le sien', () => {
    for (const l of LOGOS) expect(l.trace).toMatch(/^m\d[\d\s.a-z-]+$/i)
    expect(new Set(LOGOS.map((l) => l.trace)).size).toBe(LOGOS.length)
    expect(LOGOS.find((l) => l.id === 'PaddleFoil').trace).toBe(TRACE_PADDLE_FOIL)
  })

  it('lit les dessins de Tracker avec leur repère, et refuse un dessin absent', () => {
    expect(dessinDeTracker('course', "  'course': { w: 129, h: 162, d: 'm1 2z' },")).toEqual({ trace: 'm1 2z', w: 129, h: 162 })
    expect(() => dessinDeTracker('ski', "'course': { w: 1, h: 2, d: 'm1 2z' }")).toThrow('ski')
  })

  it("met l'encre partout et la couverture dans l'alpha", () => {
    expect([...imageLogo(Uint8Array.from([0, 200]), [255, 255, 255])]).toEqual([255, 255, 255, 0, 255, 255, 255, 200])
  })

  it('a une taille par famille d’écran, et y déclare chaque logo dans chaque encre, que le code nomme', () => {
    expect(Object.keys(COTES).sort()).toEqual(Object.keys(TAILLES).sort())
    const xml = xmlLogos()
    const code = lireSource('EcranCouleur.mc')
    for (const l of LOGOS) {
      for (const e of ENCRES) {
        expect(xml).toContain(`<bitmap id="Logo${l.id}${e.id}" filename="${fichierLogo(l, e)}" dithering="none"/>`)
        expect(code).toContain(`Rez.Drawables.Logo${l.id}${e.id}`)
      }
    }
    for (const famille of Object.keys(TAILLES)) {
      expect(readFileSync(new URL(`./resources-${famille}/drawables/logos.xml`, import.meta.url), 'utf8')).toBe(xml)
    }
  })
})
