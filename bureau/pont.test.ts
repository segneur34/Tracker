import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANAUX_MEMOIRE } from './memoire'
import { ORIGINE } from './origine'
import type { EvenementPont, Gestionnaire } from './pont'
import { brancherCanaux, enReponse, expediteurAdmis, reussite, uneALaFois } from './pont'
import { ErreurDisque } from './disque'
import { CANAUX_TELEPHONE, dossierLocal, enSerie, gestionnairesTelephone } from './telephone'
import { CANAUX_APPLICATION, gestionnairesApplication } from './applicationTelephone'
import { CANAUX_COPIES, TITRE_CHOIX_COPIES, gestionnairesCopies, reglageCopies } from './copieSecurite'
import { AVIS_ARRIVEE, AVIS_DEPART, CANAUX_SANS_FIL, ServeurSansFil, gestionnairesSansFil } from './sansFil'

const page = { nom: 'contenu de la fenêtre principale' }
const tete = { url: `${ORIGINE}/sessions`, parent: null }

describe('expediteurAdmis', () => {
  it('admet le cadre de tête de la page de l’application dans la fenêtre principale', () => {
    expect(expediteurAdmis({ sender: page, senderFrame: tete }, page)).toBe(true)
  })

  it('refuse un autre contenu, une autre adresse, un cadre intégré, un cadre disparu, une fenêtre fermée', () => {
    expect(expediteurAdmis({ sender: { nom: 'autre' }, senderFrame: tete }, page)).toBe(false)
    expect(expediteurAdmis({ sender: page, senderFrame: { url: 'https://exemple.org/', parent: null } }, page)).toBe(false)
    expect(expediteurAdmis({ sender: page, senderFrame: { url: 'https://tracker.localhost.exemple.org/', parent: null } }, page)).toBe(false)
    expect(expediteurAdmis({ sender: page, senderFrame: { url: `${ORIGINE}/`, parent: tete } }, page)).toBe(false)
    expect(expediteurAdmis({ sender: page, senderFrame: null }, page)).toBe(false)
    expect(expediteurAdmis({ sender: page, senderFrame: tete }, null)).toBe(false)
  })
})

describe('brancherCanaux', () => {
  function brancher(gestionnaires: Record<string, Gestionnaire>, admis: boolean) {
    const servis = new Map<string, (e: EvenementPont, ...args: unknown[]) => Promise<unknown>>()
    const journal: string[] = []
    brancherCanaux({ handle: (canal, rappel) => servis.set(canal, rappel) }, () => admis, gestionnaires, (m) => journal.push(m))
    return { servis, journal }
  }
  const evenement: EvenementPont = { sender: page, senderFrame: tete }

  it('passe le premier argument au gestionnaire et rend sa réponse', async () => {
    const recus: unknown[] = []
    const { servis } = brancher({ 'memoire:lister': async (a) => (recus.push(a), reussite([])) }, true)
    expect(await servis.get('memoire:lister')!(evenement, { racine: 'memoire', chemin: '' }, 'de trop')).toEqual({ ok: true, valeur: [] })
    expect(recus).toEqual([{ racine: 'memoire', chemin: '' }])
  })

  it('refuse un expéditeur inconnu sans appeler le gestionnaire', async () => {
    let appele = false
    const { servis, journal } = brancher({ 'memoire:ouvrir': async () => ((appele = true), reussite(null)) }, false)
    expect(await servis.get('memoire:ouvrir')!(evenement)).toMatchObject({ ok: false, code: 'PERMISSION' })
    expect(appele).toBe(false)
    expect(journal).toHaveLength(1)
  })

  it('ne laisse passer aucune exception', async () => {
    const { servis } = brancher({ 'memoire:stat': async () => Promise.reject(new Error('imprévu')) }, true)
    expect(await servis.get('memoire:stat')!(evenement, {})).toEqual({ ok: false, code: 'UNKNOWN', message: 'imprévu' })
  })
})

describe('enReponse', () => {
  it('met une erreur du disque en code et phrase', async () => {
    expect(await enReponse(async () => Promise.reject(new ErreurDisque('NO_SPACE', 'plus de place')))).toEqual({ ok: false, code: 'NO_SPACE', message: 'plus de place' })
    expect(await enReponse(async () => 3)).toEqual({ ok: true, valeur: 3 })
  })
})

describe('uneALaFois', () => {
  it('rend la même promesse tant que l’action tourne, puis relance', async () => {
    let lancements = 0
    let finir: (v: string) => void = () => undefined
    const action = uneALaFois((_a: number) => {
      lancements++
      return new Promise<string>((fin) => (finir = fin))
    })
    const a = action(1)
    const b = action(2)
    expect(b).toBe(a)
    finir('un')
    expect(await b).toBe('un')
    const c = action(3)
    expect(c).not.toBe(a)
    finir('deux')
    expect(await c).toBe('deux')
    expect(lancements).toBe(2)
  })

  it('relance aussi après un échec', async () => {
    let lancements = 0
    const action = uneALaFois(async () => {
      lancements++
      throw new Error('raté')
    })
    await expect(action(undefined)).rejects.toThrow('raté')
    await expect(action(undefined)).rejects.toThrow('raté')
    expect(lancements).toBe(2)
  })
})

describe('preload', () => {
  it('nomme les canaux du téléphone comme ses gestionnaires', () => {
    const servis = Object.keys(gestionnairesTelephone(dossierLocal(null), '.'))
    expect(servis).toEqual(CANAUX_TELEPHONE.map((nom) => `telephone:${nom}`))
  })

  it('nomme les canaux du dossier des copies comme ses gestionnaires (lot 242-3)', () => {
    const reglage = reglageCopies({ profil: '.', defaut: '.' })
    const servis = Object.keys(gestionnairesCopies({
      reglage, choisirDossier: async () => null, ouvrirDossier: async () => undefined, garder: async () => '', memoire: async () => null, jeter: async () => undefined,
    }))
    expect(servis).toEqual(CANAUX_COPIES.map((nom) => `telephone:${nom}`))
  })

  it('expose exactement les canaux servis par la mémoire et le téléphone (aucun effacement), une fonction chacun, sans ipcRenderer tel quel', () => {
    const source = readFileSync(path.join(__dirname, 'preload.ts'), 'utf8')
    const canaux = [...source.matchAll(/'memoire:([A-Za-z]+)'/g)].map((m) => m[1])
    expect(canaux).toEqual([...CANAUX_MEMOIRE])
    for (const nom of CANAUX_MEMOIRE) expect(source).toMatch(new RegExp(`\\b${nom}: (sans|avec)\\('memoire:${nom}'\\)`))
    const telephone = [...source.matchAll(/'telephone:([A-Za-z]+)'/g)].map((m) => m[1])
    expect(telephone).toEqual([...CANAUX_TELEPHONE, ...CANAUX_COPIES])
    expect(telephone).toEqual([
      'etat', 'lister', 'lireOctets', 'enregistrement', 'ecrireOctets', 'listerCorbeille', 'mettreDeCote',
      'dossierCopies', 'choisirDossierCopies', 'ouvrirCopie', 'garderRemplace', 'copiesInterrompues', 'jeterCopiesInterrompues',
    ])
    // Le téléphone n'a aucun canal d'effacement : un retrait est une mise de côté dans sa corbeille.
    expect(telephone.filter((nom) => /effac|suppr|retir|rm/i.test(nom))).toEqual([])
    for (const nom of [...CANAUX_TELEPHONE, ...CANAUX_COPIES]) expect(source).toMatch(new RegExp(`\\b${nom}: (sans|avec)\\('telephone:${nom}'\\)`))
    expect(source).toMatch(/^\s+telephone,$/m)
    // Les textes de la coquille restent en français, écrits dans `main.ts` : aucun canal de textes ; deux seuls appels à `invoke` (`sans`, `avec`).
    expect(source.match(/ipcRenderer\.invoke\(/g)).toHaveLength(2)
    // Seuls canaux de la coquille : la demande de vider les écritures avant la fermeture, sa réponse (lot 232), et la
    // ligne que la page note au journal daté (lot 242-2), servie par `main.ts` comme les autres.
    const coquille = (texte: string) => [...new Set([...texte.matchAll(/'(coquille:[A-Za-z]+)'/g)].map((m) => m[1]))].sort()
    expect(coquille(source)).toEqual(['coquille:fermeture', 'coquille:fermeturePrete', 'coquille:noter'])
    expect(coquille(readFileSync(path.join(__dirname, 'main.ts'), 'utf8'))).toEqual(coquille(source))
    expect(source).toContain("noter: avec('coquille:noter')")
    expect(source).toContain("ipcRenderer.on('coquille:fermeture',")
    expect(source).toContain("ipcRenderer.send('coquille:fermeturePrete', raison ?? null)")
    expect(source).toMatch(/surFermeture: \(rappel/)
    expect(source).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer/)
    expect(source).not.toMatch(/from '\.\//)
  })

  it('nomme les canaux du sans-fil comme ses gestionnaires, et ses deux avis (lot 250-2)', () => {
    const serveur = new ServeurSansFil({
      stockage: { lire: async () => null, ecrire: async () => undefined },
      chiffreur: { disponible: async () => false, chiffrer: async () => new Uint8Array(0), dechiffrer: async () => '' },
    })
    expect(Object.keys(gestionnairesSansFil(serveur))).toEqual(CANAUX_SANS_FIL.map((nom) => `sansfil:${nom}`))
    const source = readFileSync(path.join(__dirname, 'preload.ts'), 'utf8')
    const avis = [AVIS_ARRIVEE, AVIS_DEPART]
    const sansFil = [...source.matchAll(/'sansfil:([A-Za-z]+)'/g)].map((m) => m[1]).filter((nom) => !avis.includes(`sansfil:${nom}`))
    expect(sansFil).toEqual([...CANAUX_SANS_FIL])
    for (const nom of CANAUX_SANS_FIL) expect(source).toMatch(new RegExp(`\\b${nom}: (sans|avec)\\('sansfil:${nom}'\\)`))
    expect(source).toMatch(/^\s+sansFil,$/m)
    for (const canal of avis) {
      expect(source).toContain(`ipcRenderer.on('${canal}', ecouteur)`)
      expect(source).toContain(`ipcRenderer.removeListener('${canal}', ecouteur)`)
    }
    expect(source).toMatch(/surArrivee: \(rappel/)
    expect(source).toMatch(/surDepart: \(rappel/)
    // L'autorisation du pare-feu a son canal (lot 250-5) ; aucun canal du sans-fil n'efface quoi que ce soit.
    expect(CANAUX_SANS_FIL).toContain('autoriser')
    expect(CANAUX_SANS_FIL.filter((nom) => /effac|suppr/i.test(nom))).toEqual([])
    expect(readFileSync(path.join(__dirname, 'main.ts'), 'utf8')).toContain('...gestionnairesSansFil(sansFil)')
  })

  it('relancé élevé pour le pare-feu : traité avant le verrou d’instance, sur un profil jetable ; Windows hors essai seulement (lot 250-5)', () => {
    const main = readFileSync(path.join(__dirname, 'main.ts'), 'utf8')
    const elevee = main.indexOf('} else if (ACTION_ELEVEE !== null) {')
    expect(elevee).toBeGreaterThan(main.indexOf('if (DEBOGAGE_REFUSE) {'))
    expect(elevee).toBeLessThan(main.indexOf('app.requestSingleInstanceLock()'))
    expect(main).toContain("app.setPath('userData', path.join(app.getPath('temp'), 'Tracker-pare-feu'))")
    // Le vrai pare-feu n'est donné au serveur que sans réglages d'essai (qui portent alors le pare-feu factice).
    expect(main).toMatch(/const pareFeuWindows = essai\s*\?\s*\{\}\s*:/)
    expect(main.indexOf('...pareFeuWindows,')).toBeLessThan(main.indexOf('...reglagesEssai,'))
  })

  it('nomme les canaux de l’application du téléphone comme ses gestionnaires, servis par main.ts dans la file du téléphone (lot 249)', () => {
    const servis = Object.keys(gestionnairesApplication({ version: '1', apk: 'x.apk', choisirDestination: async () => null, installer: null, serie: enSerie() }))
    expect(servis).toEqual(CANAUX_APPLICATION.map((nom) => `application:${nom}`))
    const source = readFileSync(path.join(__dirname, 'preload.ts'), 'utf8')
    expect([...source.matchAll(/'application:([A-Za-z]+)'/g)].map((m) => m[1])).toEqual([...CANAUX_APPLICATION])
    for (const nom of CANAUX_APPLICATION) expect(source).toMatch(new RegExp(`\\b${nom}: (sans|avec)\\('application:${nom}'\\)`))
    expect(source).toMatch(/^\s+application,$/m)
    const main = readFileSync(path.join(__dirname, 'main.ts'), 'utf8')
    expect(main).toContain('...gestionnairesApplication({')
    // Une seule file pour le téléphone : celle des canaux `telephone:*` est passée à l'application.
    expect(main).toMatch(/gestionnairesTelephone\(telephone, lectures, \{[^}]*\bserie \}\)/)
    // Le mode d'essai n'installe jamais sur le vrai téléphone : seulement le dossier local d'essai.
    expect(main).toContain("(choix.canal === 'local' || !BANC)")
  })
})

describe('dossier des copies par le pont (lot 242-3)', () => {
  it('rend le dossier, le change par la fenêtre de choix (jamais dans la mémoire), et n’ouvre que les copies', async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'trk-pont-dossier-'))
    try {
      const memoire = path.join(tmp, 'Tracker')
      const ailleurs = path.join(tmp, 'Sauvegardes')
      await mkdir(path.join(ailleurs, '2026-11-22 10-00-00'), { recursive: true })
      await mkdir(memoire, { recursive: true })
      let reponseFenetre: string | null = null
      const demandes: { titre: string; depart: string }[] = []
      const ouverts: string[] = []
      const programmes = path.join(tmp, 'Program Files')
      const maison = path.join(tmp, 'maison')
      await mkdir(programmes)
      await mkdir(maison)
      const reglage = reglageCopies({
        profil: path.join(tmp, 'profil'), defaut: path.join(tmp, 'Tracker-copies'), memoire: async () => memoire, maison, env: { ProgramFiles: programmes },
      })
      const servis = new Map<string, (e: EvenementPont, ...args: unknown[]) => Promise<unknown>>()
      brancherCanaux({ handle: (canal, rappel) => servis.set(canal, rappel) }, () => true, gestionnairesCopies({
        reglage,
        choisirDossier: async (demande) => (demandes.push(demande), reponseFenetre),
        ouvrirDossier: async (chemin) => void ouverts.push(chemin),
      }))
      const appeler = (canal: string, argument?: unknown) => servis.get(`telephone:${canal}`)!({ sender: page, senderFrame: tete }, argument)
      expect(await appeler('dossierCopies')).toEqual({ ok: true, valeur: path.join(tmp, 'Tracker-copies') })
      expect(await appeler('choisirDossierCopies', { titre: 'Copies' })).toEqual({ ok: true, valeur: { issue: 'annule', dossier: path.join(tmp, 'Tracker-copies') } })
      expect(demandes).toEqual([{ titre: 'Copies', depart: path.join(tmp, 'Tracker-copies') }])
      reponseFenetre = path.join(memoire, 'copies')
      expect(await appeler('choisirDossierCopies', {})).toEqual({ ok: true, valeur: { issue: 'memoire', dossier: path.join(tmp, 'Tracker-copies') } })
      expect(demandes[1].titre).toBe(TITRE_CHOIX_COPIES)
      // Rien ne s'écrit dans le dossier choisi : refusé ; le conseil se retient par le même canal, sans fenêtre (lot 366).
      expect(await appeler('choisirDossierCopies', { conseil: true })).toMatchObject({ ok: false, code: 'NOT_FOUND' })
      await writeFile(path.join(tmp, 'Tracker-copies'), 'un fichier prend la place du dossier par défaut')
      reponseFenetre = programmes
      const conseil = path.join(maison, 'Tracker-copies')
      expect(await appeler('choisirDossierCopies')).toMatchObject({ ok: true, valeur: { issue: 'refuse', raison: 'systeme', chemin: programmes, conseil } })
      expect(await appeler('choisirDossierCopies', { conseil: true })).toEqual({ ok: true, valeur: { issue: 'choisi', dossier: conseil } })
      expect(demandes).toHaveLength(3)
      reponseFenetre = ailleurs
      expect(await appeler('choisirDossierCopies')).toEqual({ ok: true, valeur: { issue: 'choisi', dossier: ailleurs } })
      expect(await appeler('dossierCopies')).toEqual({ ok: true, valeur: ailleurs })
      const copie = path.join(ailleurs, '2026-11-22 10-00-00')
      expect(await appeler('ouvrirCopie', { chemin: copie })).toEqual({ ok: true, valeur: null })
      for (const chemin of [memoire, tmp, path.join(ailleurs, 'absent'), 'Sauvegardes', 3, undefined]) {
        expect(await appeler('ouvrirCopie', { chemin }), String(chemin)).toMatchObject({ ok: false, code: 'PERMISSION' })
      }
      expect(ouverts).toEqual([copie])
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
