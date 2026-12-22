import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnnonceMontre, FinScript, LancerScript, OutilsWindows, SourceMontre } from './montre'
import {
  ATTENTE_SCRIPT_MS, AVIS_MONTRE, CANAUX_MONTRE, appareilsGarmin, numerosInstance, DOSSIER_EN_ATTENTE, DOSSIER_LECTURES_MONTRE, DOSSIER_RANGEES, FICHIER_VUS, RAISONS_MONTRE, cleFichier, creerMontre,
  fichiersNouveaux, lireRegistreTexte, lireSortieMontre, lotsDeRecopie, montreDepuisEnvironnement, nomAdmis, raisonDeSortie,
  RELECTURES_SANS_MONTRE, RYTHME_MONTRE_MS, sourceDossier, sourcePowershell,
} from './montre'
import { SCRIPT_MONTRE } from './montreScript'
import { cheminPowershell } from './pareFeu'
import type { Reponse } from './pont'

const dossiers: string[] = []
const temporaire = (prefixe: string): string => {
  const d = mkdtempSync(path.join(tmpdir(), prefixe))
  dossiers.push(d)
  return d
}
afterEach(() => {
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** Une fausse montre : `GARMIN\APPS` (si `apps`) et `GARMIN\Activity` avec ces fichiers (nom → octets). */
const fausseMontre = (fichiers: Record<string, number>, { apps = true }: { apps?: boolean } = {}): string => {
  const racine = temporaire('trk-montre-')
  mkdirSync(path.join(racine, 'GARMIN', 'Activity'), { recursive: true })
  if (apps) mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
  for (const [nom, octets] of Object.entries(fichiers)) writeFileSync(path.join(racine, 'GARMIN', 'Activity', nom), Buffer.alloc(octets, 7))
  return racine
}

/** Une coquille sur une fausse montre, avec ses annonces. */
const coquille = (racine: string, options: { panneCopie?: boolean } = {}) => {
  const profil = temporaire('trk-profil-')
  const dossier = path.join(profil, 'montre')
  const annonces: AnnonceMontre[] = []
  const journal: string[] = []
  const montre = creerMontre({
    dossier, source: sourceDossier(racine, 'Montre d\'essai', options), avertir: (a) => annonces.push(a), journal: (l) => journal.push(l),
  })
  const appeler = async (canal: string, argument?: unknown) => {
    const reponse = await montre.gestionnaires[`montre:${canal}`](argument)
    if (!reponse.ok) throw new Error(reponse.message)
    return reponse.valeur
  }
  return { montre, dossier, annonces, journal, appeler }
}

describe('sortie du script, lue ligne à ligne', () => {
  it('lignes mêlées, retours de Windows, ligne inconnue ignorée', () => {
    const sortie = lireSortieMontre(
      'MONTRE Instinct 3 - 45mm\r\nbruit\r\nACTIVITE 2026-12-05-10-23-11.fit|10240|2026-12-05T10:23:11\r\nACTIVITE B.FIT|755000|\r\nACTIVITE mal|x|\r\nRESULTAT ACTIVITES 0 2\r\n',
    )
    expect(sortie).toEqual({
      montre: 'Instinct 3 - 45mm',
      lecteur: null,
      activites: [{ nom: '2026-12-05-10-23-11.fit', octets: 10240, date: '2026-12-05T10:23:11' }, { nom: 'B.FIT', octets: 755000, date: '' }],
      fichiers: [],
      resultat: { mot: 'ACTIVITES', code: 0, detail: '2' },
    })
  })

  it('délai, aucune montre, lecteur, fichiers recopiés', () => {
    const delai = lireSortieMontre('MONTRE X\nRESULTAT DELAI 4 fichiers incomplets apres 30 s\n')
    expect(delai.resultat).toEqual({ mot: 'DELAI', code: 4, detail: 'fichiers incomplets apres 30 s' })
    expect(raisonDeSortie(delai)).toBe(RAISONS_MONTRE.lente)
    const aucune = lireSortieMontre('RESULTAT AUCUNE_MONTRE 2 \n')
    expect(aucune.resultat?.mot).toBe('AUCUNE_MONTRE')
    expect(raisonDeSortie(aucune)).toBe(RAISONS_MONTRE.debranchee)
    expect(raisonDeSortie(lireSortieMontre(''), true)).toBe(RAISONS_MONTRE.silence)
    expect(raisonDeSortie(lireSortieMontre('RESULTAT ERREUR 1 Acces refuse'))).toBe(RAISONS_MONTRE.windows)
    expect(lireSortieMontre('LECTEUR E:\\|GARMIN\nRESULTAT PRESENCE 0 ').lecteur).toEqual({ racine: 'E:\\', nom: 'GARMIN' })
    expect(lireSortieMontre('FICHIER a.fit\nFICHIER b.fit\nRESULTAT RECOPIE 0 2').fichiers).toEqual(['a.fit', 'b.fit'])
  })
})

describe('registre et fichiers nouveaux', () => {
  const liste = [{ nom: 'A.FIT', octets: 100, date: '' }, { nom: 'B.FIT', octets: 200, date: '' }, { nom: '..\\x.fit', octets: 1, date: '' }]

  it('même nom, autre taille : nouveau ; nom qui n’est pas simple : écarté ; une autre montre ne compte pas', () => {
    const registre = { version: 1 as const, montres: { M: { [cleFichier({ nom: 'a.fit', octets: 100 })]: 'vu' as const, [cleFichier({ nom: 'B.FIT', octets: 999 })]: 'attente' as const } } }
    expect(fichiersNouveaux(liste, registre, 'M').map((f) => f.nom)).toEqual(['B.FIT'])
    expect(fichiersNouveaux(liste, registre, 'Autre').map((f) => f.nom)).toEqual(['A.FIT', 'B.FIT'])
    expect(nomAdmis('2026-12-05-10-23-11.fit')).toBe(true)
    for (const nom of ['..', '.', 'a/b.fit', 'a\\b.fit', 'c:x.fit', '', 'x.fit.']) expect(nomAdmis(nom)).toBe(false)
  })

  it('registre abîmé : null (repris vide) ; absent : vide ; entrée mal formée écartée seule', () => {
    expect(lireRegistreTexte('{pas du json')).toBeNull()
    expect(lireRegistreTexte('{"version":2,"montres":{}}')).toBeNull()
    expect(lireRegistreTexte(null)).toEqual({ version: 1, montres: {} })
    expect(lireRegistreTexte('{"version":1,"montres":{"M":{"a|1":"vu","b|2":"autre"},"N":[]}}')).toEqual({ version: 1, montres: { M: { 'a|1': 'vu' } } })
  })

  it('lots de recopie : vingt fichiers ou 20 Mo au plus', () => {
    const petits = Array.from({ length: 45 }, (_, k) => ({ nom: `${k}.fit`, octets: 10, date: '' }))
    expect(lotsDeRecopie(petits).map((l) => l.length)).toEqual([20, 20, 5])
    const gros = [{ nom: 'a', octets: 15e6, date: '' }, { nom: 'b', octets: 15e6, date: '' }, { nom: 'c', octets: 1, date: '' }]
    expect(lotsDeRecopie(gros).map((l) => l.map((f) => f.nom))).toEqual([['a'], ['b', 'c']])
  })
})

describe('la coquille, sur une fausse montre', () => {
  it('branchement : les fichiers jamais vus recopiés et annoncés, une fois ; débranchée puis rebranchée : la même annonce de nouveau', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200 })
    const { montre, dossier, annonces, appeler } = coquille(racine)
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    expect(annonces[0]).toMatchObject({ montre: 'Montre d\'essai', erreur: null, fichiers: [{ nom: 'A.FIT', octets: 100 }, { nom: 'B.FIT', octets: 200 }] })
    expect(readdirSync(path.join(dossier, DOSSIER_LECTURES_MONTRE)).sort()).toEqual(['A.FIT', 'B.FIT'])
    // Toujours branchée : rien de plus.
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    expect(await appeler('etat')).toEqual({ montre: 'Montre d\'essai', annonce: annonces[0] })
    // Rien n'est marqué : au branchement suivant, la même annonce, renvoyée telle quelle (même numéro).
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    expect((await appeler('etat')).montre).toBeNull()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(annonces).toHaveLength(2)
    expect(annonces[1]).toEqual(annonces[0])
  })

  it('rebranchée pendant que la page lit les copies : l’annonce en cours n’est ni vidée ni remplacée ; une fois marquée, la montre est relue', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200 })
    const profil = temporaire('trk-profil-')
    const annonces: AnnonceMontre[] = []
    let recopies = 0
    // Ce que la page lit d'une copie annoncée pendant une recopie (la sienne, hors de la file de la coquille).
    let luPendantRecopie: Reponse<Uint8Array> | null = null
    const base = sourceDossier(racine, 'Montre d\'essai')
    const source: SourceMontre = {
      async regarder(forcer) {
        const vue = await base.regarder(forcer)
        if (vue === null || vue === 'inconnu') return vue
        return {
          ...vue,
          async recopier(noms, destination, octets) {
            recopies += 1
            if (annonces.length > 0) luPendantRecopie = (await montre.gestionnaires['montre:lireOctets']({ nom: 'A.FIT' })) as Reponse<Uint8Array>
            await vue.recopier(noms, destination, octets)
          },
        }
      },
    }
    const montre = creerMontre({ dossier: path.join(profil, 'montre'), source, avertir: (a) => annonces.push(a) })
    const appeler = async (canal: string, argument?: unknown) => {
      const reponse = await montre.gestionnaires[`montre:${canal}`](argument)
      if (!reponse.ok) throw new Error(reponse.message)
      return reponse.valeur
    }
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    expect(recopies).toBe(1)
    // Débranchée puis rebranchée aussitôt (câble qu'on croit mal enfoncé) : rien de vidé ni de recopié.
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(luPendantRecopie).toBeNull()
    expect(recopies).toBe(1)
    expect(annonces).toHaveLength(2)
    expect(annonces[1].id).toBe(annonces[0].id)
    expect(((await appeler('lireOctets', { nom: 'A.FIT' })) as Uint8Array).length).toBe(100)
    expect(((await appeler('lireOctets', { nom: 'B.FIT' })) as Uint8Array).length).toBe(200)
    // Toujours branchée, annonce pas encore traitée : rien de plus.
    await montre.regarder()
    expect(annonces).toHaveLength(2)
    // La page a tout marqué ; une sortie de plus sur la montre : le relevé suivant relit la montre et n'annonce qu'elle.
    await appeler('marquer', { noms: ['A.FIT', 'B.FIT'], issue: 'vu' })
    writeFileSync(path.join(racine, 'GARMIN', 'Activity', 'C.FIT'), Buffer.alloc(300, 7))
    await montre.regarder()
    expect(annonces).toHaveLength(3)
    expect(annonces[2]).toMatchObject({ erreur: null, fichiers: [{ nom: 'C.FIT', octets: 300 }] })
    expect(annonces[2].id).not.toBe(annonces[0].id)
    // Lue : le guet ne la relit plus tant qu'elle reste branchée.
    await appeler('marquer', { noms: ['C.FIT'], issue: 'vu' })
    await montre.regarder()
    expect(annonces).toHaveLength(3)
  })

  it('relire (lot 304) : la montre branchée relue tout de suite ; ce qui a été laissé « plus tard » revient, ni les vus ni ceux en attente ; sans montre, rien', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200, 'C.FIT': 300 })
    const activite = path.join(racine, 'GARMIN', 'Activity')
    const empreinte = () => readdirSync(activite).sort().map((n) => `${n}:${statSync(path.join(activite, n)).size}:${statSync(path.join(activite, n)).mtimeMs}`).join('|')
    const avant = empreinte()
    const { montre, dossier, annonces, journal, appeler } = coquille(racine)
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    await appeler('marquer', { noms: ['A.FIT'], issue: 'vu' })
    await appeler('marquer', { noms: ['B.FIT'], issue: 'attente' })
    await appeler('marquer', { noms: ['C.FIT'], issue: 'plusTard' })
    expect((await appeler('etat')).annonce).toBeNull()
    // Toujours branchée : le guet ne la relit pas ; la relecture demandée, si.
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    const relue = await appeler('relire')
    expect(relue).toMatchObject({ montre: 'Montre d\'essai', inconnu: false, annonce: { montre: 'Montre d\'essai', erreur: null, fichiers: [{ nom: 'C.FIT', octets: 300 }] } })
    expect(annonces).toHaveLength(2)
    expect(annonces[1]).toEqual(relue.annonce)
    expect(readdirSync(path.join(dossier, DOSSIER_LECTURES_MONTRE))).toEqual(['C.FIT'])
    // Relue de nouveau avant que la page n'ait tout marqué (le guet venait d'annoncer) : la même annonce, ni vidée ni doublée.
    expect(await appeler('relire')).toEqual(relue)
    expect(annonces).toHaveLength(2)
    expect(readdirSync(path.join(dossier, DOSSIER_LECTURES_MONTRE))).toEqual(['C.FIT'])
    expect(await appeler('etat')).toEqual({ montre: 'Montre d\'essai', annonce: relue.annonce })
    expect(journal).toContain('montre relue à la demande')
    // Tout traité : rien de nouveau, aucune annonce de plus.
    await appeler('marquer', { noms: ['C.FIT'], issue: 'vu' })
    expect(await appeler('relire')).toEqual({ montre: 'Montre d\'essai', inconnu: false, annonce: null })
    expect(annonces).toHaveLength(2)
    // Débranchée : aucune montre, dite tout de suite.
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    expect(await appeler('relire')).toEqual({ montre: null, inconnu: false, annonce: null })
    expect((await appeler('etat')).montre).toBeNull()
    expect(empreinte()).toBe(avant)
    // Sans source (mode d'essai sans montre) : rien, sans rien lancer.
    const sans = creerMontre({ dossier: temporaire('trk-profil-'), source: null })
    expect((await sans.gestionnaires['montre:relire'](undefined))).toEqual({ ok: true, valeur: { montre: null, inconnu: false, annonce: null } })
  })

  it('GARMIN sans APPS (un téléphone) : ignoré', async () => {
    const { montre, annonces, appeler } = coquille(fausseMontre({ 'A.FIT': 100 }, { apps: false }))
    await montre.regarder()
    expect(annonces).toEqual([])
    expect(await appeler('etat')).toEqual({ montre: null, annonce: null })
  })

  it('oublier (lot 252) : registre, copies et FIT en attente effacés, annonce tombée, montre intacte ; relue, tout revient', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200, 'C.FIT': 300 })
    const { montre, dossier, appeler } = coquille(racine)
    await montre.regarder()
    await appeler('marquer', { noms: ['A.FIT'], issue: 'vu' })
    await appeler('marquer', { noms: ['B.FIT'], issue: 'attente' })
    expect(await appeler('oublier')).toBeNull()
    expect(existsSync(path.join(dossier, FICHIER_VUS))).toBe(false)
    expect(existsSync(path.join(dossier, DOSSIER_EN_ATTENTE))).toBe(false)
    expect(readdirSync(path.join(dossier, DOSSIER_LECTURES_MONTRE))).toEqual([])
    expect((await appeler('etat')).annonce).toBeNull()
    expect(readdirSync(path.join(racine, 'GARMIN', 'Activity')).sort()).toEqual(['A.FIT', 'B.FIT', 'C.FIT'])
    // Toujours branchée : pas relue d'elle-même ; relue à la demande, ses trois fichiers sont de nouveau nouveaux.
    await montre.regarder()
    expect((await appeler('etat')).annonce).toBeNull()
    expect((await appeler('relire')).annonce.fichiers.map((f: { nom: string }) => f.nom).sort()).toEqual(['A.FIT', 'B.FIT', 'C.FIT'])
    // Rien à oublier : sans erreur.
    const vide = coquille(fausseMontre({}))
    expect(await vide.appeler('oublier')).toBeNull()
  })

  it('lecture des copies annoncées seulement ; marques vu, attente et plus tard', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200, 'C.FIT': 300 })
    const avant = readdirSync(path.join(racine, 'GARMIN', 'Activity')).map((n) => `${n}:${statSync(path.join(racine, 'GARMIN', 'Activity', n)).mtimeMs}`)
    const { montre, dossier, annonces, appeler } = coquille(racine)
    await montre.regarder()
    expect(((await appeler('lireOctets', { nom: 'A.FIT' })) as Uint8Array).length).toBe(100)
    await expect(appeler('lireOctets', { nom: '..\\vus.json' })).rejects.toThrow()
    expect(await appeler('marquer', { noms: ['A.FIT'], issue: 'vu' })).toBe(1)
    expect(await appeler('marquer', { noms: ['B.FIT'], issue: 'attente' })).toBe(1)
    // La copie en attente part dans le dossier d'attente de la montre ; celle vue est effacée.
    expect(readdirSync(path.join(dossier, DOSSIER_EN_ATTENTE, 'Montre d_essai'))).toEqual(['B.FIT'])
    expect(readdirSync(path.join(dossier, DOSSIER_LECTURES_MONTRE))).toEqual(['C.FIT'])
    expect(JSON.parse(readFileSync(path.join(dossier, FICHIER_VUS), 'utf8'))).toEqual({
      version: 1, montres: { 'Montre d\'essai': { 'a.fit|100': 'vu', 'b.fit|200': 'attente' } },
    })
    expect((await appeler('etat')).annonce.fichiers).toEqual([{ nom: 'C.FIT', octets: 300 }])
    // Plus tard : rien au registre, l'annonce se vide.
    expect(await appeler('marquer', { noms: ['C.FIT'], issue: 'plusTard' })).toBe(1)
    expect((await appeler('etat')).annonce).toBeNull()
    expect(Object.keys(JSON.parse(readFileSync(path.join(dossier, FICHIER_VUS), 'utf8')).montres['Montre d\'essai'])).toEqual(['a.fit|100', 'b.fit|200'])
    // Rebranchée : seul C revient.
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(annonces.at(-1)?.fichiers.map((f) => f.nom)).toEqual(['C.FIT'])
    // La montre n'a pas bougé.
    expect(readdirSync(path.join(racine, 'GARMIN', 'Activity')).map((n) => `${n}:${statSync(path.join(racine, 'GARMIN', 'Activity', n)).mtimeMs}`)).toEqual(avant)
    await expect(appeler('marquer', { noms: 'A.FIT', issue: 'vu' })).rejects.toThrow()
    await expect(appeler('marquer', { noms: ['A.FIT'], issue: 'efface' })).rejects.toThrow()
  })

  it('attente soldée (lot 296) : le FIT passe dans `rangees/` sans être effacé, marqué vu ; rebranchée, il ne revient pas', async () => {
    const racine = fausseMontre({ 'A.FIT': 100, 'B.FIT': 200 })
    const { montre, dossier, annonces, appeler } = coquille(racine)
    expect(await appeler('attente')).toEqual([])
    await montre.regarder()
    await appeler('marquer', { noms: ['A.FIT', 'B.FIT'], issue: 'attente' })
    const attente = await appeler('attente')
    expect(attente).toEqual([{ montre: 'Montre d_essai', nom: 'A.FIT', octets: 100 }, { montre: 'Montre d_essai', nom: 'B.FIT', octets: 200 }])
    expect(((await appeler('lireAttente', attente[0])) as Uint8Array).length).toBe(100)
    expect(await appeler('solder', attente[0])).toBeNull()
    expect(readdirSync(path.join(dossier, DOSSIER_EN_ATTENTE, 'Montre d_essai'))).toEqual(['B.FIT'])
    expect(readFileSync(path.join(dossier, DOSSIER_RANGEES, 'Montre d_essai', 'A.FIT'))).toEqual(Buffer.alloc(100, 7))
    expect(JSON.parse(readFileSync(path.join(dossier, FICHIER_VUS), 'utf8')).montres).toEqual({ 'Montre d\'essai': { 'a.fit|100': 'vu', 'b.fit|200': 'attente' } })
    expect(await appeler('attente')).toEqual([attente[1]])
    // Soldé deux fois : refusé, rien ne bouge.
    await expect(appeler('solder', attente[0])).rejects.toThrow()
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(annonces).toHaveLength(1)
    // « Tout supprimer » efface aussi les FIT soldés.
    await appeler('oublier')
    expect(existsSync(path.join(dossier, DOSSIER_RANGEES))).toBe(false)
    expect(readdirSync(path.join(racine, 'GARMIN', 'Activity')).sort()).toEqual(['A.FIT', 'B.FIT'])
  })

  it('attente : un FIT du même nom n\'en écrase jamais un autre ; identique, il n\'est gardé qu\'une fois', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const { montre, dossier, appeler } = coquille(racine)
    const garde = path.join(dossier, DOSSIER_EN_ATTENTE, 'Montre d_essai')
    mkdirSync(garde, { recursive: true })
    writeFileSync(path.join(garde, 'A.FIT'), Buffer.alloc(60, 3))
    await montre.regarder()
    await appeler('marquer', { noms: ['A.FIT'], issue: 'attente' })
    const attente = await appeler('attente')
    expect(attente.map((f: { nom: string; octets: number }) => `${f.nom}:${f.octets}`)).toEqual(['A (2).FIT:100', 'A.FIT:60'])
    // Soldé sous son nom de rechange : c'est bien le fichier de la montre qui est marqué vu.
    await appeler('solder', attente[0])
    expect(JSON.parse(readFileSync(path.join(dossier, FICHIER_VUS), 'utf8')).montres['Montre d\'essai']).toEqual({ 'a.fit|100': 'vu' })
    // Registre perdu : le même FIT attend de nouveau, puis est soldé ; `rangees/` n'en garde qu'un.
    rmSync(path.join(dossier, FICHIER_VUS))
    await appeler('relire')
    await appeler('marquer', { noms: ['A.FIT'], issue: 'attente' })
    await appeler('solder', { montre: 'Montre d_essai', nom: 'A (2).FIT', octets: 100 })
    expect(readdirSync(path.join(dossier, DOSSIER_RANGEES, 'Montre d_essai'))).toEqual(['A (2).FIT'])
    expect(readdirSync(garde)).toEqual(['A.FIT'])
  })

  it('attente : ni chemin, ni fichier qui a changé ; un déplacement impossible laisse tout comme avant', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const { montre, dossier, appeler } = coquille(racine)
    await montre.regarder()
    await appeler('marquer', { noms: ['A.FIT'], issue: 'attente' })
    for (const argument of [
      { montre: '..', nom: 'vus.json', octets: 1 }, { montre: 'Montre d_essai', nom: '../../vus.json', octets: 1 }, { montre: 'a/b', nom: 'A.FIT', octets: 100 },
      { montre: 'Montre d_essai', nom: 'A.FIT', octets: 99 }, { montre: 'Montre d_essai', nom: 'Z.FIT', octets: 100 }, {}, null,
    ]) {
      await expect(appeler('solder', argument), JSON.stringify(argument)).rejects.toThrow()
      await expect(appeler('lireAttente', argument), JSON.stringify(argument)).rejects.toThrow()
    }
    // `rangees` est un fichier : le dossier ne peut pas s'y créer.
    writeFileSync(path.join(dossier, DOSSIER_RANGEES), 'x')
    await expect(appeler('solder', { montre: 'Montre d_essai', nom: 'A.FIT', octets: 100 })).rejects.toThrow()
    expect(statSync(path.join(dossier, DOSSIER_EN_ATTENTE, 'Montre d_essai', 'A.FIT')).size).toBe(100)
    expect(JSON.parse(readFileSync(path.join(dossier, FICHIER_VUS), 'utf8')).montres['Montre d\'essai']).toEqual({ 'a.fit|100': 'attente' })
  })

  it('même nom, autre taille : annoncé de nouveau', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const { montre, annonces, appeler } = coquille(racine)
    await montre.regarder()
    await appeler('marquer', { noms: ['A.FIT'], issue: 'vu' })
    writeFileSync(path.join(racine, 'GARMIN', 'Activity', 'A.FIT'), Buffer.alloc(150, 1))
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(annonces.at(-1)?.fichiers).toEqual([{ nom: 'A.FIT', octets: 150 }])
  })

  it('erreur de copie : annoncée, rien de marqué, retentée au branchement suivant', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const { montre, dossier, annonces, appeler } = coquille(racine, { panneCopie: true })
    await montre.regarder()
    expect(annonces).toEqual([{ id: 1, montre: 'Montre d\'essai', fichiers: [], erreur: RAISONS_MONTRE.debranchee }])
    expect(existsSync(path.join(dossier, FICHIER_VUS))).toBe(false)
    // La page a dit l'erreur : l'annonce se vide.
    expect(await appeler('marquer', { noms: [], issue: 'plusTard' })).toBe(0)
    expect((await appeler('etat')).annonce).toBeNull()
    rmSync(path.join(racine, 'GARMIN', 'APPS'), { recursive: true })
    await montre.regarder()
    mkdirSync(path.join(racine, 'GARMIN', 'APPS'))
    await montre.regarder()
    expect(annonces.at(-1)).toMatchObject({ erreur: null, fichiers: [{ nom: 'A.FIT', octets: 100 }] })
  })

  it('registre abîmé : repris vide, tout est annoncé de nouveau, et le journal le dit sans nom ni chemin', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const { montre, dossier, annonces, journal } = coquille(racine)
    mkdirSync(dossier, { recursive: true })
    writeFileSync(path.join(dossier, FICHIER_VUS), '{abîmé')
    await montre.regarder()
    expect(annonces[0].fichiers).toEqual([{ nom: 'A.FIT', octets: 100 }])
    expect(journal).toContain('montre : registre des fichiers vus illisible, repris vide')
    for (const ligne of journal) expect(ligne).not.toMatch(/A\.FIT|trk-|Montre d'essai/)
  })
})

describe('guet prévenu par Windows (signaler)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  /** Une source qui compte ses relevés, sans montre. */
  const compteuse = () => {
    const compte = { releves: 0 }
    const source: SourceMontre = {
      async regarder() {
        compte.releves += 1
        return null
      },
    }
    return { compte, montre: creerMontre({ dossier: temporaire('trk-profil-'), source }) }
  }

  it('signaux en rafale regroupés : un relevé 1 s après le premier, relances à 5 s et 15 s, puis rien jusqu’au relevé de sûreté', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { compte, montre } = compteuse()
    // Cinq signaux en 500 ms (un branchement en fait plusieurs, un par interface de l'appareil).
    for (let k = 0; k < 5; k++) {
      montre.signaler()
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(compte.releves).toBe(0)
    await vi.advanceTimersByTimeAsync(499)
    expect(compte.releves).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(compte.releves).toBe(1)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(compte.releves).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(compte.releves).toBe(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(compte.releves).toBe(3)
    await vi.advanceTimersByTimeAsync(RYTHME_MONTRE_MS)
    expect(compte.releves).toBe(3)
    // Un signal pendant les relances : un relevé 1 s après lui, et ses relances.
    montre.signaler()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(compte.releves).toBe(4)
    await vi.advanceTimersByTimeAsync(14_000)
    expect(compte.releves).toBe(6)
    montre.arreter()
  })

  it('arrêtée : un signal en attente est annulé, et un signal de plus ne fait rien', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { compte, montre } = compteuse()
    montre.signaler()
    await vi.advanceTimersByTimeAsync(500)
    montre.arreter()
    montre.signaler()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(compte.releves).toBe(0)
  })

  it('sans source (mode d’essai sans montre) : un signal ne lance rien', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const montre = creerMontre({ dossier: temporaire('trk-profil-'), source: null })
    montre.signaler()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('relevé de sûreté toutes les 3 minutes par défaut', () => {
    expect(RYTHME_MONTRE_MS).toBe(180_000)
  })
})

describe('par Windows PowerShell (sortie simulée)', () => {
  const lanceur = (reponses: Partial<Record<string, string>>, appels: { action: string; variables: Record<string, string> }[] = []): LancerScript =>
    async (action, variables): Promise<FinScript> => {
      appels.push({ action, variables })
      return { stdout: reponses[action] ?? '', delaiDepasse: false }
    }

  it('aucune montre ; relevé raté : inconnu (rien ne change)', async () => {
    expect(await sourcePowershell(lanceur({ presence: 'RESULTAT AUCUNE_MONTRE 2 ' })).regarder()).toBeNull()
    expect(await sourcePowershell(lanceur({ presence: '' })).regarder()).toBe('inconnu')
    expect(await sourcePowershell(lanceur({ presence: 'RESULTAT ERREUR 1 x' })).regarder()).toBe('inconnu')
  })

  it('montre MTP : liste et recopie par le script, destination et noms passés par l’environnement', async () => {
    const appels: { action: string; variables: Record<string, string> }[] = []
    const vue = await sourcePowershell(lanceur({
      presence: 'MONTRE Instinct 3 - 45mm\nRESULTAT PRESENCE 0 ',
      activites: 'MONTRE Instinct 3 - 45mm\nACTIVITE A.FIT|100|\nRESULTAT ACTIVITES 0 1',
      recopier: 'MONTRE Instinct 3 - 45mm\nRESULTAT DELAI 4 fichiers incomplets',
    }, appels)).regarder()
    if (vue === null || vue === 'inconnu') throw new Error('pas de montre')
    expect(vue.nom).toBe('Instinct 3 - 45mm')
    expect(await vue.lister()).toEqual([{ nom: 'A.FIT', octets: 100, date: '' }])
    await expect(vue.recopier(['A.FIT', 'B.FIT'], 'C:\\dest', 100)).rejects.toThrow(RAISONS_MONTRE.lente)
    expect(appels.at(-1)).toEqual({ action: 'recopier', variables: { TRACKER_MONTRE_DESTINATION: 'C:\\dest', TRACKER_MONTRE_NOMS: 'A.FIT|B.FIT', TRACKER_MONTRE_SECONDES: '31' } })
  })

  it('montre en lecteur amovible : lue comme un dossier', async () => {
    const racine = fausseMontre({ 'A.FIT': 100 })
    const vue = await sourcePowershell(lanceur({ presence: `LECTEUR ${racine}|GARMIN\nRESULTAT PRESENCE 0 ` })).regarder()
    if (vue === null || vue === 'inconnu') throw new Error('pas de montre')
    expect(vue.nom).toBe('GARMIN')
    expect((await vue.lister()).map((f) => f.nom)).toEqual(['A.FIT'])
  })
})

describe('guet par le relevé des appareils (pnputil) : Windows PowerShell seulement quand un appareil Garmin apparaît', () => {
  const PRESENCE = 'MONTRE Instinct 3 - 45mm\nRESULTAT PRESENCE 0 '

  it('numéros d’instance Garmin lus dans la sortie de pnputil, libellés traduits', () => {
    const sortie = [
      'Utilitaire Plug-and-Play Microsoft', '',
      'ID d\'instance :                 USB\\VID_04F2&PID_B685\\5&5a64a5b&0&8',
      'ID d\'instance :                 USB\\VID_091E&PID_50A4\\0000ABCD',
      'Instance ID:                USB\\VID_091e&PID_50A4&MI_00\\6&1&0&0000',
      'Aucun appareil n\'a été trouvé sur le système.',
    ].join('\r\n')
    expect(appareilsGarmin(sortie)).toEqual(['USB\\VID_091E&PID_50A4&MI_00\\6&1&0&0000', 'USB\\VID_091E&PID_50A4\\0000ABCD'])
    expect(appareilsGarmin('Aucun appareil n\'a été trouvé sur le système.')).toEqual([])
    // Tous les appareils d'une classe (les portables : une montre en MTP quel que soit son identifiant) ; ni GUID ni pilote.
    const portables = 'ID d\'instance :   SWD\\WPDBUSENUM\\{5A1B-0001}\r\nGUID de la classe :  {eec5ad98-8080-425f-922a-dabf3de3f69a}\r\nNom du pilote :  wpdmtp.inf\r\n'
    expect(numerosInstance(portables)).toEqual(['SWD\\WPDBUSENUM\\{5A1B-0001}'])
  })

  it('aucun Garmin : pas de montre, rien de lancé ; le même appareil : la même réponse, sans relancer ; un autre : relancé', async () => {
    let appareils: string[] | null = []
    let scripts = 0
    const source = sourcePowershell(async () => {
      scripts += 1
      return { stdout: PRESENCE, delaiDepasse: false }
    }, { releve: async () => appareils })
    expect(await source.regarder()).toBeNull()
    expect(scripts).toBe(0)
    appareils = ['USB\\VID_091E&PID_50A4\\1']
    const vue = await source.regarder()
    expect(vue !== null && vue !== 'inconnu' && vue.nom).toBe('Instinct 3 - 45mm')
    expect(scripts).toBe(1)
    // La montre qui se recharge, relevé après relevé : rien de relancé, la même vue (la coquille ne la relit pas).
    for (let k = 0; k < 5; k++) expect(await source.regarder()).toBe(vue)
    expect(scripts).toBe(1)
    appareils = ['USB\\VID_091E&PID_50A5\\1']
    await source.regarder()
    expect(scripts).toBe(2)
    appareils = []
    expect(await source.regarder()).toBeNull()
    appareils = ['USB\\VID_091E&PID_50A5\\1']
    await source.regarder()
    expect(scripts).toBe(3)
    // La relecture demandée (lot 304) ne se contente pas de la réponse gardée ; aucun appareil : rien de lancé.
    expect(await source.regarder()).not.toBeNull()
    expect(scripts).toBe(3)
    await source.regarder(true)
    expect(scripts).toBe(4)
    appareils = []
    expect(await source.regarder(true)).toBeNull()
    expect(scripts).toBe(4)
  })

  it('montre vue par Windows avant ses dossiers : relue aux relevés suivants, puis plus avant un changement', async () => {
    const appareils = ['USB\\VID_091E&PID_50A4\\1']
    let pretes = false
    let scripts = 0
    const source = sourcePowershell(async () => {
      scripts += 1
      return { stdout: pretes ? PRESENCE : 'RESULTAT AUCUNE_MONTRE 2 ', delaiDepasse: false }
    }, { releve: async () => appareils })
    expect(await source.regarder()).toBeNull()
    pretes = true
    const vue = await source.regarder()
    expect(vue !== null && vue !== 'inconnu' && vue.nom).toBe('Instinct 3 - 45mm')
    expect(scripts).toBe(2)
    // Un appareil qui n'est pas une montre (un téléphone) : quelques relectures, puis plus rien tant qu'il reste branché.
    const autre = sourcePowershell(async () => {
      scripts += 1
      return { stdout: 'RESULTAT AUCUNE_MONTRE 2 ', delaiDepasse: false }
    }, { releve: async () => ['SWD\\WPDBUSENUM\\{TEL}'] })
    scripts = 0
    for (let k = 0; k < 10; k++) expect(await autre.regarder()).toBeNull()
    expect(scripts).toBe(1 + RELECTURES_SANS_MONTRE)
  })

  it('relevé impossible, ou script sans réponse : Windows PowerShell au plus une fois par minute', async () => {
    let t = 0
    let scripts = 0
    let appareils: string[] | null = null
    const source = sourcePowershell(async () => {
      scripts += 1
      return { stdout: '', delaiDepasse: true }
    }, { releve: async () => appareils, maintenant: () => t })
    expect(await source.regarder()).toBe('inconnu')
    t = ATTENTE_SCRIPT_MS - 1
    expect(await source.regarder()).toBe('inconnu')
    expect(scripts).toBe(1)
    t = ATTENTE_SCRIPT_MS
    await source.regarder()
    expect(scripts).toBe(2)
    // Un Garmin branché dont le script ne répond pas : retenté au plus une fois par minute aussi.
    appareils = ['USB\\VID_091E&PID_50A4\\1']
    await source.regarder()
    expect(scripts).toBe(3)
    t += 1000
    await source.regarder()
    expect(scripts).toBe(3)
    t += ATTENTE_SCRIPT_MS
    await source.regarder()
    expect(scripts).toBe(4)
  })
})

describe('environnement', () => {
  const jamais = (): OutilsWindows => {
    throw new Error('Windows PowerShell lancé')
  }

  it('mode d’essai sans montre : aucune source, Windows PowerShell jamais lancé', () => {
    expect(montreDepuisEnvironnement({ TRACKER_BANC: '1' }, jamais, undefined, 'win32').source).toBeNull()
    expect(montreDepuisEnvironnement({ TRACKER_BANC: '1', TRACKER_BANC_MONTRE: ' ' }, jamais, undefined, 'win32').source).toBeNull()
  })

  it('mode d’essai : fausse montre en dossier et rythme ; hors essai : les variables d’essai ignorées', () => {
    const choix = montreDepuisEnvironnement({ TRACKER_BANC: '1', TRACKER_BANC_MONTRE: 'C:\\x', TRACKER_BANC_MONTRE_RYTHME_MS: '500' }, jamais, undefined, 'win32')
    expect(choix.source).not.toBeNull()
    expect(choix.rythmeMs).toBe(500)
    let lance = false
    const reel = montreDepuisEnvironnement({ TRACKER_BANC_MONTRE: 'C:\\x', TRACKER_BANC_MONTRE_RYTHME_MS: '500' }, () => {
      lance = true
      return { lancer: async () => ({ stdout: '', delaiDepasse: false }), releve: null }
    }, undefined, 'win32')
    expect(lance).toBe(true)
    expect(reel.rythmeMs).toBe(RYTHME_MONTRE_MS)
    expect(montreDepuisEnvironnement({}, jamais, undefined, 'linux').source).toBeNull()
  })
})

describe('canaux et script', () => {
  it('canaux nommés comme le pont de la page, l’avis compris ; aucun n’écrit sur la montre', () => {
    const montre = creerMontre({ dossier: '.', source: null })
    expect(Object.keys(montre.gestionnaires)).toEqual(CANAUX_MONTRE.map((nom) => `montre:${nom}`))
    const preload = readFileSync(path.join(__dirname, 'preload.ts'), 'utf8')
    expect([...new Set([...preload.matchAll(/'montre:([A-Za-z]+)'/g)].map((m) => m[1]))]).toEqual([...CANAUX_MONTRE, AVIS_MONTRE.slice('montre:'.length)])
    for (const nom of CANAUX_MONTRE) expect(preload).toMatch(new RegExp(`\\b${nom}: (sans|avec)\\('montre:${nom}'\\)`))
    expect(preload).toContain(`ipcRenderer.on('${AVIS_MONTRE}', ecouteur)`)
    expect(preload).toMatch(/^\s+montre,$/m)
    const main = readFileSync(path.join(__dirname, 'main.ts'), 'utf8')
    expect(main).toContain('...montre.gestionnaires')
  })

  it('script ASCII, en lecture seule : ni effacement, ni déplacement, une seule copie, vers la destination', () => {
    expect([...SCRIPT_MONTRE].every((c) => c.charCodeAt(0) < 128)).toBe(true)
    expect(SCRIPT_MONTRE).not.toMatch(/\b(Delete|MoveHere|Remove-Item|InvokeVerb|Rename-Item|Move-Item|Set-Content|Out-File|NewFolder)\b/i)
    expect([...SCRIPT_MONTRE.matchAll(/\.CopyHere\(/g)]).toHaveLength(1)
    expect(SCRIPT_MONTRE).toContain('$cible.CopyHere($item, $OPTIONS_COPIE)')
    expect(SCRIPT_MONTRE).toContain("$cible = $shell.Namespace((Resolve-Path -LiteralPath $Destination).Path)")
  })
})

// Seul essai qui lance un vrai Windows PowerShell : l'analyse de la syntaxe du script, sans jamais l'exécuter (ni la
// montre ni Shell.Application ne sont touchés). À la demande, par `TRACKER_ESSAI_SYNTAXE_POWERSHELL=1`, comme `pareFeu`.
const SYNTAXE_POWERSHELL = process.platform === 'win32' && process.env.TRACKER_ESSAI_SYNTAXE_POWERSHELL === '1'

describe.runIf(SYNTAXE_POWERSHELL)('syntaxe du script, lue par Windows PowerShell sans l’exécuter', () => {
  it('aucune erreur d’analyse', () => {
    const dossier = temporaire('trk-montre-ps-')
    const fichier = path.join(dossier, 'montre.ps1')
    writeFileSync(fichier, SCRIPT_MONTRE, 'ascii')
    const analyse = [
      '$t = $null; $e = $null',
      `[void][Management.Automation.Language.Parser]::ParseFile('${fichier}', [ref]$t, [ref]$e)`,
      '[Console]::Out.Write((ConvertTo-Json -InputObject @($e | ForEach-Object { $_.Message }) -Compress))',
    ].join('\n')
    const sortie = execFileSync(cheminPowershell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(analyse, 'utf16le').toString('base64')], {
      encoding: 'utf8', windowsHide: true, timeout: 30_000,
    })
    expect(JSON.parse(sortie || '[]')).toEqual([])
  }, 40_000)
})
