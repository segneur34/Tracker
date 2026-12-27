import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dossiersConseilles, estSous } from './disque'
import type { OperationsEssai } from './essaiEcriture'
import { essayerEcriture, premierInscriptible, raisonDuChemin } from './essaiEcriture'

let tmp: string

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), 'trk-essai-'))
})

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true })
})

const erreur = (code: string) => Object.assign(new Error(code), { code })
const echoue = (code: string) => async () => {
  throw erreur(code)
}

describe('essayerEcriture', () => {
  it('réussit sans rien laisser, contenu existant intact', async () => {
    await writeFile(path.join(tmp, 'a.txt'), 'contenu')
    await mkdir(path.join(tmp, 'sessions'))
    expect(await essayerEcriture(tmp, { garder: true })).toEqual({ ok: true, cree: false })
    expect((await readdir(tmp)).sort()).toEqual(['a.txt', 'sessions'])
    expect(await readFile(path.join(tmp, 'a.txt'), 'utf8')).toBe('contenu')
  })

  it('crée le dossier qui manque, gardé si on le demande, retiré sinon', async () => {
    const neuf = path.join(tmp, 'Tracker')
    expect(await essayerEcriture(neuf, { garder: false })).toEqual({ ok: true, cree: true })
    expect(await readdir(tmp)).toEqual([])
    expect(await essayerEcriture(neuf, { garder: true })).toEqual({ ok: true, cree: true })
    expect(await readdir(neuf)).toEqual([])
  })

  it('un seul niveau : sans son parent, il est introuvable et rien n’est créé', async () => {
    expect(await essayerEcriture(path.join(tmp, 'Cle', 'Tracker'), { garder: true })).toEqual({ ok: false, raison: 'introuvable' })
    expect(await readdir(tmp)).toEqual([])
  })

  it('un fichier à ce nom : pris, laissé intact', async () => {
    const fichier = path.join(tmp, 'Tracker')
    await writeFile(fichier, 'contenu')
    expect(await essayerEcriture(fichier, { garder: true })).toEqual({ ok: false, raison: 'nomPris' })
    expect(await readFile(fichier, 'utf8')).toBe('contenu')
  })

  it('chaque échec du disque a sa raison ; le dossier né de l’essai est retiré', async () => {
    const neuf = path.join(tmp, 'Tracker')
    const cas: [Partial<OperationsEssai>, string][] = [
      [{ ecrireNeuf: echoue('EROFS') }, 'lectureSeule'],
      [{ creerDossier: echoue('EROFS') }, 'lectureSeule'],
      [{ ecrireNeuf: echoue('ENOSPC') }, 'plein'],
      // Le parent est là : c'est un refus déguisé, pas un dossier absent.
      [{ creerDossier: echoue('ENOENT') }, 'acces'],
      [{ ecrireNeuf: echoue('ENOENT') }, 'acces'],
      [{ renommer: echoue('EINCONNU') }, 'acces'],
      // Écriture détournée ailleurs : ce qui est relu n'est pas ce qui a été écrit.
      [{ lire: async () => new Uint8Array(3) }, 'acces'],
    ]
    for (const [operations, raison] of cas) {
      expect(await essayerEcriture(neuf, { garder: true, operations }), raison).toEqual({ ok: false, raison })
      expect(await readdir(tmp), raison).toEqual([])
    }
    expect(await essayerEcriture(neuf, { garder: true, personnels: [tmp], operations: { ecrireNeuf: echoue('ENOENT') } })).toEqual({ ok: false, raison: 'protege' })
  })

  it('un fichier de l’essai effacé par une lecture de la mémoire au même moment : repris une fois', async () => {
    let passages = 0
    const operations: Partial<OperationsEssai> = {
      lire: async (fichier) => {
        if (passages++ === 0) throw erreur('ENOENT')
        return readFile(fichier)
      },
    }
    expect(await essayerEcriture(tmp, { garder: true, operations })).toEqual({ ok: true, cree: false })
    expect(await readdir(tmp)).toEqual([])
  })

  it('un dossier né de l’essai où autre chose est apparu n’est jamais effacé', async () => {
    const neuf = path.join(tmp, 'Tracker')
    const operations: Partial<OperationsEssai> = {
      ecrireNeuf: async () => {
        await writeFile(path.join(neuf, 'a-moi.gpx'), 'trace')
        throw erreur('ENOSPC')
      },
    }
    expect(await essayerEcriture(neuf, { garder: false, operations })).toEqual({ ok: false, raison: 'plein' })
    expect(await readdir(neuf)).toEqual(['a-moi.gpx'])
  })

  it.runIf(process.platform === 'win32')('un vrai refus de Windows (icacls) : dit, rien laissé, « protégé » chez l’utilisateur', async () => {
    const refuse = path.join(tmp, 'Refuse')
    await mkdir(refuse)
    await writeFile(path.join(refuse, 'a.txt'), 'contenu')
    const droits = (...args: string[]) => execFileSync('icacls', [refuse, ...args], { stdio: 'ignore', windowsHide: true })
    droits('/deny', '*S-1-1-0:(WD,AD)')
    try {
      expect(await essayerEcriture(refuse, { garder: true })).toEqual({ ok: false, raison: 'acces' })
      expect(await essayerEcriture(refuse, { garder: true, personnels: [tmp] })).toEqual({ ok: false, raison: 'protege' })
      expect(await essayerEcriture(path.join(refuse, 'Tracker'), { garder: true })).toEqual({ ok: false, raison: 'acces' })
      expect(await readdir(refuse)).toEqual(['a.txt'])
    } finally {
      droits('/remove:d', '*S-1-1-0')
    }
    expect(await essayerEcriture(refuse, { garder: true })).toEqual({ ok: true, cree: false })
  })
})

describe('raisonDuChemin', () => {
  const profil = 'C:\\Users\\a\\AppData\\Roaming\\Tracker'
  const programme = 'C:\\Users\\a\\AppData\\Local\\Programs\\Tracker'
  const env = { programfiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', SystemRoot: 'C:\\WINDOWS', windir: 'relatif' }
  const raison = (chemin: string) => raisonDuChemin(chemin, { env, programme, profil })

  it('reconnaît Program Files et Windows, casse ignorée, et eux seuls', () => {
    expect(raison('C:\\Program Files\\Tracker')).toBe('systeme')
    expect(raison('c:\\program files (X86)\\Tracker')).toBe('systeme')
    expect(raison('C:\\Windows\\Temp\\Tracker')).toBe('systeme')
    expect(raison('C:\\Program Files voile\\Tracker')).toBeNull()
    expect(raison('D:\\Tracker')).toBeNull()
  })

  it('reconnaît le dossier du programme et ce qu’il contient, et le profil lui-même seulement', () => {
    expect(raison('C:\\Users\\a\\AppData\\Local\\programs\\tracker')).toBe('programme')
    expect(raison(`${programme}\\resources\\Tracker`)).toBe('programme')
    expect(raison(profil.toUpperCase())).toBe('programme')
    expect(raison(`${profil}\\Documents-essai\\Tracker`)).toBeNull()
    expect(raison('C:\\Users\\a\\AppData\\Local\\Programs')).toBeNull()
  })
})

describe('dossiers conseillés', () => {
  it('Documents\\Tracker puis le dossier de l’utilisateur, un seul quand Documents est dans OneDrive', () => {
    const maison = 'C:\\Users\\a'
    expect(dossiersConseilles(`${maison}\\Documents`, maison, {})).toEqual([`${maison}\\Documents\\Tracker`, `${maison}\\Tracker`])
    expect(dossiersConseilles(`${maison}\\OneDrive\\Documents`, maison, { OneDrive: `${maison}\\OneDrive` })).toEqual([`${maison}\\Tracker`])
  })

  it('premierInscriptible s’arrête au premier qui convient, null sans aucun', async () => {
    const vus: string[] = []
    const bon = async (c: string) => (vus.push(c), c === 'b')
    expect(await premierInscriptible(['a', 'b', 'c'], bon)).toBe('b')
    expect(vus).toEqual(['a', 'b'])
    expect(await premierInscriptible(['a'], bon)).toBeNull()
  })

  it('estSous : le dossier, ses sous-dossiers, « ..x » compris, jamais un voisin au nom qui commence pareil', () => {
    expect(estSous('C:\\A\\b', 'c:\\a')).toBe(true)
    expect(estSous('C:\\A', 'C:\\A')).toBe(true)
    expect(estSous('C:\\A\\..x', 'C:\\A')).toBe(true)
    expect(estSous('C:\\Ab', 'C:\\A')).toBe(false)
    expect(estSous('D:\\A', 'C:\\A')).toBe(false)
  })
})
