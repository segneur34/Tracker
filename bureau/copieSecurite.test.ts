import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COPIE_ORDINATEUR, COPIE_TELEPHONE, FICHIER_COPIES, cheminGardable, choixCopiesDepuisEnvironnement, copiesInterrompues, corbeilleDepuisEnvironnement,
  gardeDesRemplaces, gestionnairesCopies, jeterCopiesInterrompues, nomCopie, reglageCopies, type FichierRemplace, type OptionsGarde,
} from './copieSecurite'
import type { Reponse } from './pont'

let tmp: string
let memoire: string
let copies: string
let secours: string

const poser = async (fichier: string, contenu: string): Promise<void> => {
  await mkdir(path.dirname(fichier), { recursive: true })
  await writeFile(fichier, contenu, 'utf8')
}

/** Chemins relatifs de tout ce que porte un dossier, triés. */
const contenu = async (dossier: string): Promise<string[]> =>
  (await readdir(dossier, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())
    .map((e) => path.relative(dossier, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort()

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), 'trk-copie-'))
  memoire = path.join(tmp, 'Documents', 'Tracker')
  copies = path.join(tmp, 'Documents', 'Tracker-copies')
  secours = path.join(tmp, 'profil', 'copies')
  await poser(path.join(memoire, 'tracker.json'), '{"pc":1}')
  await poser(path.join(memoire, 'sessions', 'a.gpx'), '<gpx>a</gpx>')
})

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true })
})

const MAINTENANT = new Date(2026, 10, 26, 14, 3, 12)
const DATE = '2026-11-26 14-03-12'

const texte = (t: string): Uint8Array => new TextEncoder().encode(t)
const ancien = (cote: FichierRemplace['cote'], chemin: string, t: string): FichierRemplace => ({ cote, chemin, octets: texte(t) })
const garde = (options: Partial<OptionsGarde> = {}) =>
  gardeDesRemplaces({ memoire: async () => memoire, copies: async () => copies, secours, maintenant: () => MAINTENANT, ...options })

describe('ancienne version des fichiers remplacés (lot 368)', () => {
  it('rien n’est créé avant le premier fichier ; chacun est rangé à l’octet, par côté, dans un seul dossier par lancement', async () => {
    const garder = garde()
    await expect(readdir(copies)).rejects.toThrow()
    const dossier = await garder(ancien(COPIE_ORDINATEUR, 'sessions/a.json', '{"été":1}'))
    expect(dossier).toBe(path.join(copies, DATE))
    expect(nomCopie(MAINTENANT)).toBe(DATE)
    expect(await garder(ancien(COPIE_TELEPHONE, 'sessions/a.json', '{"tel":1}'))).toBe(dossier)
    expect(await garder(ancien(COPIE_TELEPHONE, 'reglages/Redmi.json', '{}'))).toBe(dossier)
    expect(await readdir(copies)).toEqual([DATE])
    expect(await contenu(dossier)).toEqual([
      `${COPIE_ORDINATEUR}/sessions/a.json`, `${COPIE_TELEPHONE}/reglages/Redmi.json`, `${COPIE_TELEPHONE}/sessions/a.json`,
    ])
    expect(new Uint8Array(await readFile(path.join(dossier, COPIE_ORDINATEUR, 'sessions', 'a.json')))).toEqual(texte('{"été":1}'))
    // Un autre lancement dans la même seconde ne touche pas au premier dossier.
    expect(await garde()(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'autre'))).toBe(path.join(copies, `${DATE} (2)`))
    expect(await readFile(path.join(dossier, COPIE_ORDINATEUR, 'sessions', 'a.json'), 'utf8')).toBe('{"été":1}')
  })

  it('la même version n’est gardée qu’une fois ; une autre version du même fichier prend « (2) », sans rien écraser', async () => {
    const garder = garde()
    const dossier = await garder(ancien(COPIE_TELEPHONE, 'fc-repos.json', 'un'))
    await garder(ancien(COPIE_TELEPHONE, 'fc-repos.json', 'un'))
    await garder(ancien(COPIE_TELEPHONE, 'fc-repos.json', 'deux'))
    await garder(ancien(COPIE_TELEPHONE, 'fc-repos.json', 'deux'))
    expect(await contenu(dossier)).toEqual([`${COPIE_TELEPHONE}/fc-repos (2).json`, `${COPIE_TELEPHONE}/fc-repos.json`])
    expect(await readFile(path.join(dossier, COPIE_TELEPHONE, 'fc-repos.json'), 'utf8')).toBe('un')
    expect(await readFile(path.join(dossier, COPIE_TELEPHONE, 'fc-repos (2).json'), 'utf8')).toBe('deux')
  })

  it('une copie arrêtée en route est valable telle quelle : jamais « incomplète », et la suite continue le même dossier', async () => {
    const garder = garde()
    const dossier = await garder(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))
    expect((await readdir(copies)).some((nom) => nom.includes('incomplète'))).toBe(false)
    expect(await copiesInterrompues([copies], memoire)).toEqual({ nombre: 0, octets: 0 })
    expect(await garder(ancien(COPIE_ORDINATEUR, 'sessions/b.json', 'deux'))).toBe(dossier)
  })

  it('dossier des copies où rien ne s’écrit, ou qui recouvre la mémoire : rangé dans le profil ; là non plus, l’erreur est levée', async () => {
    await mkdir(path.dirname(secours))
    await writeFile(copies, 'un fichier')
    expect(await garde()(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))).toBe(path.join(secours, DATE))
    expect(await readFile(copies, 'utf8')).toBe('un fichier')
    for (const ici of [memoire, path.join(memoire, 'copies'), path.dirname(memoire)]) {
      const dossier = await garde({ copies: async () => ici })(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))
      expect(path.dirname(dossier), ici).toBe(secours)
    }
    expect(await contenu(memoire)).toEqual(['sessions/a.gpx', 'tracker.json'])
    const bouche = path.join(tmp, 'bouche')
    await writeFile(bouche, 'un fichier')
    await expect(garde({ secours: bouche })(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))).rejects.toThrow()
  })

  it('refuse le marqueur, la corbeille, un chemin qui sort de la mémoire, et sans mémoire retenue', async () => {
    for (const chemin of ['tracker.json', 'corbeille/x/a.json', '../a.json', 'sessions/../../a.json', 'C:\\a.json', 'sessions/a:b.json', '', 3]) {
      expect(cheminGardable(chemin), String(chemin)).toBe(false)
      await expect(garde()(ancien(COPIE_TELEPHONE, chemin as string, 'x')), String(chemin)).rejects.toThrow('Rien à garder')
    }
    await expect(garde({ memoire: async () => null })(ancien(COPIE_TELEPHONE, 'sessions/a.json', 'x'))).rejects.toThrow('Aucun dossier mémoire')
    await expect(readdir(copies)).rejects.toThrow()
  })
})

describe('copies interrompues d’une version précédente (lot 368)', () => {
  const nom = (n: string) => path.join(copies, n)
  /** Une copie interrompue comme les anciennes versions en laissaient. */
  const interrompue = async (n: string, dossiers: string[] = [COPIE_ORDINATEUR, COPIE_TELEPHONE]) => {
    for (const d of dossiers) await mkdir(path.join(nom(n), d), { recursive: true })
    await poser(path.join(nom(n), dossiers[0], 'sessions', 'a.gpx'), 'douze octets')
  }
  /** Corbeille factice : les dossiers y sont déplacés, et notés. */
  const corbeille = () => {
    const jetes: string[] = []
    return {
      jetes,
      jeter: async (chemin: string) => {
        jetes.push(path.basename(chemin))
        await mkdir(path.join(tmp, 'corbeille'), { recursive: true })
        await rename(chemin, path.join(tmp, 'corbeille', path.basename(chemin)))
      },
    }
  }

  it('comptées et pesées, puis mises à la corbeille ; tout le reste demeure', async () => {
    await interrompue('2026-12-27 10-00-00 incomplète')
    await interrompue('2026-12-27 10-05-00 (2) incomplète', [COPIE_ORDINATEUR])
    // Ce qui n'en est pas une : une copie terminée, un nom proche, un fichier ou un dossier en trop, un dossier vide, un fichier.
    await interrompue('2026-12-27 10-10-00')
    await interrompue('2026-12-27 incomplète')
    await interrompue('2026-12-27 10-15-00 incomplète gardée')
    await interrompue('mes photos 2026-12-27 10-15-00 incomplète')
    await interrompue('2026-12-27 10-20-00 incomplète')
    await poser(path.join(nom('2026-12-27 10-20-00 incomplète'), 'notes.txt'), 'à moi')
    await interrompue('2026-12-27 10-25-00 incomplète', [COPIE_ORDINATEUR, 'photos'])
    await mkdir(nom('2026-12-27 10-30-00 incomplète'))
    await writeFile(nom('2026-12-27 10-35-00 incomplète'), 'un fichier')
    await poser(path.join(nom('2026-12-27 10-40-00 incomplète'), COPIE_TELEPHONE), 'un fichier au lieu du dossier')
    // Pas un enfant direct du dossier des copies.
    await poser(path.join(nom('rangées'), '2026-12-27 10-45-00 incomplète', COPIE_ORDINATEUR, 'a.gpx'), 'x')
    const avant = await readdir(copies)
    expect(await copiesInterrompues([copies, copies], memoire)).toEqual({ nombre: 2, octets: 24 })
    const { jetes, jeter } = corbeille()
    expect(await jeterCopiesInterrompues([copies], memoire, jeter)).toBe(2)
    const partis = ['2026-12-27 10-00-00 incomplète', '2026-12-27 10-05-00 (2) incomplète']
    expect(jetes.sort()).toEqual(partis)
    expect(await readdir(copies)).toEqual(avant.filter((n) => !partis.includes(n)))
    expect(await copiesInterrompues([copies], memoire)).toEqual({ nombre: 0, octets: 0 })
    // La mémoire, l'original, n'a pas bougé.
    expect(await contenu(memoire)).toEqual(['sessions/a.gpx', 'tracker.json'])
  })

  it('un lien, lui-même ou dedans, n’est jamais reconnu : ce qu’il désigne n’est pas touché', async () => {
    const ailleurs = path.join(tmp, 'ailleurs')
    await poser(path.join(ailleurs, COPIE_ORDINATEUR, 'a.gpx'), 'à garder')
    await mkdir(copies, { recursive: true })
    // Une jonction se crée sans droit particulier sous Windows.
    await symlink(ailleurs, nom('2026-12-27 11-00-00 incomplète'), 'junction')
    await mkdir(nom('2026-12-27 11-05-00 incomplète'))
    await symlink(path.join(ailleurs, COPIE_ORDINATEUR), path.join(nom('2026-12-27 11-05-00 incomplète'), COPIE_ORDINATEUR), 'junction')
    const { jetes, jeter } = corbeille()
    expect(await copiesInterrompues([copies], memoire)).toEqual({ nombre: 0, octets: 0 })
    expect(await jeterCopiesInterrompues([copies], memoire, jeter)).toBe(0)
    expect(jetes).toEqual([])
    expect(await contenu(ailleurs)).toEqual([`${COPIE_ORDINATEUR}/a.gpx`])
  })

  it('jamais un dossier qui porte la mémoire retenue, ni la mémoire elle-même', async () => {
    await interrompue('2026-12-27 12-00-00 incomplète')
    const dedans = path.join(nom('2026-12-27 12-00-00 incomplète'), COPIE_ORDINATEUR)
    const { jetes, jeter } = corbeille()
    for (const m of [dedans, nom('2026-12-27 12-00-00 incomplète'), dedans.toUpperCase()]) {
      expect(await jeterCopiesInterrompues([copies], m, jeter), m).toBe(0)
    }
    expect(jetes).toEqual([])
  })

  it('dossier des copies absent : aucune ; une qui ne part pas n’arrête pas les autres, et l’erreur le dit', async () => {
    const { jeter } = corbeille()
    expect(await copiesInterrompues([copies], memoire)).toEqual({ nombre: 0, octets: 0 })
    expect(await jeterCopiesInterrompues([copies], memoire, jeter)).toBe(0)
    await interrompue('2026-12-27 13-00-00 incomplète')
    await interrompue('2026-12-27 13-05-00 incomplète')
    const capricieuse = async (chemin: string) => {
      if (chemin.includes('13-00-00')) throw new Error('utilisé')
      await jeter(chemin)
    }
    await expect(jeterCopiesInterrompues([copies], memoire, capricieuse)).rejects.toThrow('une des copies')
    expect(await readdir(copies)).toEqual(['2026-12-27 13-00-00 incomplète'])
  })

  it('par les canaux : la page n’en désigne aucune, un chemin reçu est ignoré ; un message mal formé est refusé', async () => {
    await interrompue('2026-12-27 14-00-00 incomplète')
    const { jetes, jeter } = corbeille()
    const g = gestionnairesCopies({
      reglage: reglageCopies({ profil: path.join(tmp, 'profil'), defaut: copies }), choisirDossier: async () => null, ouvrirDossier: async () => undefined,
      garder: garde(), memoire: async () => memoire, jeter,
    })
    expect(await g['telephone:copiesInterrompues'](undefined)).toEqual({ ok: true, valeur: { nombre: 1, octets: 12 } })
    expect(await g['telephone:jeterCopiesInterrompues']({ chemin: memoire })).toEqual({ ok: true, valeur: 1 })
    expect(jetes).toEqual(['2026-12-27 14-00-00 incomplète'])
    const garder = g['telephone:garderRemplace']
    const juste = { cote: 'telephone', chemin: 'sessions/a.json', octets: texte('x') }
    expect(((await garder(juste)) as Reponse<string>)).toEqual({ ok: true, valeur: path.join(copies, DATE) })
    for (const faux of [undefined, { ...juste, cote: 'copies' }, { ...juste, chemin: 3 }, { ...juste, octets: 'x' }, { ...juste, chemin: 'tracker.json' }]) {
      expect(await garder(faux)).toMatchObject({ ok: false })
    }
  })

  it('mode d’essai : jamais la vraie corbeille de Windows', async () => {
    const vraie = async () => { throw new Error('la vraie corbeille') }
    expect(corbeilleDepuisEnvironnement({}, vraie)).toBe(vraie)
    await interrompue('2026-12-27 15-00-00 incomplète')
    await expect(corbeilleDepuisEnvironnement({ TRACKER_BANC: '1' }, vraie)(nom('2026-12-27 15-00-00 incomplète'))).rejects.toThrow("mode d'essai")
    const essai = corbeilleDepuisEnvironnement({ TRACKER_BANC: '1', TRACKER_BANC_CORBEILLE: path.join(tmp, 'essai') }, vraie)
    expect(await jeterCopiesInterrompues([copies], memoire, essai)).toBe(1)
    expect(await readdir(path.join(tmp, 'essai'))).toEqual(['2026-12-27 15-00-00 incomplète'])
  })
})

describe('dossier des copies retenu (lot 242-3)', () => {
  const profil = () => path.join(tmp, 'profil')

  it('sans choix, le dossier par défaut ; un dossier choisi est retenu dans le profil et relu par un autre lancement', async () => {
    const reglage = reglageCopies({ profil: profil(), defaut: copies, memoire: async () => memoire })
    expect(await reglage.dossier()).toBe(copies)
    const choisi = path.join(tmp, 'D', 'Sauvegardes')
    await mkdir(path.dirname(choisi))
    expect(await reglage.retenir(choisi)).toEqual({ issue: 'choisi', dossier: choisi })
    // L'essai d'écriture n'y laisse rien, pas même le dossier.
    expect(await readdir(path.dirname(choisi))).toEqual([])
    expect(JSON.parse(await readFile(path.join(profil(), FICHIER_COPIES), 'utf8'))).toEqual({ dossier: choisi })
    expect(await readdir(profil())).toEqual([FICHIER_COPIES])
    expect(await reglageCopies({ profil: profil(), defaut: copies }).dossier()).toBe(choisi)
    expect(await reglage.lieux()).toEqual([choisi, copies])
    // La copie suivante va dans le dossier choisi, même en plein lancement ; celle d'avant reste où elle est.
    const garder = garde({ copies: () => reglage.dossier() })
    expect(path.dirname(await garder(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un')))).toBe(choisi)
  })

  it('refuse un dossier dans la mémoire, ou qui la contient, sans rien retenir', async () => {
    const reglage = reglageCopies({ profil: profil(), defaut: copies, memoire: async () => memoire })
    for (const chemin of [memoire, path.join(memoire, 'copies'), path.join(memoire, '..x'), path.join(memoire, '..'), path.join(memoire.toUpperCase(), 'x')]) {
      expect(await reglage.retenir(chemin), chemin).toEqual({ issue: 'memoire', dossier: copies })
    }
    await expect(readdir(profil())).rejects.toThrow()
    expect(await reglage.dossier()).toBe(copies)
  })

  it('refuse un dossier où rien ne s’écrit : les copies restent dans le dossier actuel s’il convient, sinon un autre est conseillé (lot 366)', async () => {
    const programmes = path.join(tmp, 'Program Files')
    const maison = path.join(tmp, 'maison')
    await mkdir(programmes)
    await mkdir(maison)
    const reglage = reglageCopies({ profil: profil(), defaut: copies, memoire: async () => memoire, maison, env: { ProgramFiles: programmes } })
    expect(await reglage.retenir(programmes)).toEqual({ issue: 'refuse', dossier: copies, chemin: programmes, raison: 'systeme', conseil: null, garde: copies })
    await expect(reglage.retenirConseil()).rejects.toThrow('Aucun dossier conseillé')
    // Le dossier par défaut est pris par un fichier : celui de l'utilisateur est conseillé, puis retenu, sans être créé.
    await writeFile(copies, 'un fichier')
    const conseil = path.join(maison, 'Tracker-copies')
    expect(await reglage.retenir(programmes)).toMatchObject({ issue: 'refuse', conseil, garde: null })
    expect(await reglage.retenirConseil()).toEqual({ issue: 'choisi', dossier: conseil })
    expect(await reglage.dossier()).toBe(conseil)
    expect(await readdir(maison)).toEqual([])
    expect(await readFile(copies, 'utf8')).toBe('un fichier')
    // Un conseil n'est jamais pris dans la mémoire : ici, le dossier de l'utilisateur la contiendrait.
    const surLaMemoire = reglageCopies({ profil: path.join(tmp, 'profil2'), defaut: copies, memoire: async () => maison, maison, env: { ProgramFiles: programmes } })
    expect(await surLaMemoire.retenir(programmes)).toMatchObject({ issue: 'refuse', conseil: null, garde: null })
  })

  it('un réglage illisible ou un chemin relatif laissent le dossier par défaut', async () => {
    await mkdir(profil(), { recursive: true })
    for (const t of ['pas du json', '{"dossier":"relatif\\copies"}', '{"dossier":3}', '{}']) {
      await writeFile(path.join(profil(), FICHIER_COPIES), t)
      expect(await reglageCopies({ profil: profil(), defaut: copies }).dossier(), t).toBe(copies)
    }
  })

  it('n’ouvre qu’un dossier existant sous un dossier des copies de ce lancement, celui de rechange du profil compris', async () => {
    const reglage = reglageCopies({ profil: profil(), defaut: copies, memoire: async () => memoire })
    await mkdir(profil())
    const premiere = await garde()(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))
    const rechange = await garde({ copies: async () => memoire })(ancien(COPIE_ORDINATEUR, 'sessions/a.json', 'un'))
    const choisi = path.join(tmp, 'Sauvegardes')
    await reglage.retenir(choisi)
    // Une copie faite avant le changement de dossier s'ouvre encore.
    expect(await reglage.ouvrable(premiere)).toBe(true)
    expect(await reglage.ouvrable(rechange)).toBe(true)
    expect(await reglage.ouvrable(copies)).toBe(true)
    expect(await reglage.ouvrable(path.join(premiere, COPIE_ORDINATEUR))).toBe(true)
    // Dossier choisi pas encore créé, mémoire, profil, parent, chemin relatif ou mal formé : refusés.
    for (const chemin of [choisi, memoire, profil(), tmp, path.join(copies, '..', 'Tracker'), 'Tracker-copies', 3, null]) {
      expect(await reglage.ouvrable(chemin), String(chemin)).toBe(false)
    }
  })

  it('mode d’essai : jamais de fenêtre, la réponse vient de TRACKER_BANC_COPIES', async () => {
    const fenetre = async () => 'fenêtre'
    expect(choixCopiesDepuisEnvironnement({}, fenetre)).toBe(fenetre)
    const journal: string[] = []
    const essai = choixCopiesDepuisEnvironnement({ TRACKER_BANC: '1', TRACKER_BANC_COPIES: path.join(tmp, 'essai') }, fenetre, (m) => journal.push(m))
    expect(await essai({ titre: 'x', depart: copies })).toBe(path.join(tmp, 'essai'))
    expect(await choixCopiesDepuisEnvironnement({ TRACKER_BANC: '1' }, fenetre)({ titre: 'x', depart: copies })).toBeNull()
    expect(journal).toHaveLength(1)
  })
})
