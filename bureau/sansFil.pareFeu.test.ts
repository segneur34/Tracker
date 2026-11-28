import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appairer, attendre, nettoyer, preparer, quand, serveur, serveurs } from './essais/sansFil'
import { sonder } from './fauxTelephone'
import type { ContexteEcoute, JugementPareFeu, ResultatAutorisation } from './pareFeu'
import type { Reponse } from './pont'
import type { OptionsSansFil } from './sansFil'
import { CANAUX_SANS_FIL, essaiSansFilDepuisEnvironnement, gestionnairesSansFil, pareFeuFactice } from './sansFil'

// Le sans-fil face au pare-feu de Windows, ses canaux et son mode d'essai ; le serveur, la lecture et l'écriture sont
// dans `sansFil.test.ts`, les inconnus et les intrus dans `sansFil.intrus.test.ts`.

beforeEach(preparer)
afterEach(nettoyer)

describe('canaux et mode d’essai', () => {
  it('servent chaque canal et vérifient leurs arguments', async () => {
    const s = serveur()
    const canaux = gestionnairesSansFil(s)
    expect(Object.keys(canaux)).toEqual(CANAUX_SANS_FIL.map((nom) => `sansfil:${nom}`))
    expect(await canaux['sansfil:activer']('oui')).toMatchObject({ ok: false, code: 'UNKNOWN' })
    expect(await canaux['sansfil:activer']({ actif: true })).toMatchObject({ ok: true, valeur: { actif: true, ecoute: true } })
    expect(await canaux['sansfil:ouvrirAppairage'](undefined)).toMatchObject({ ok: true, valeur: { adresse: '127.0.0.1' } })
    expect(await canaux['sansfil:telephones'](undefined)).toEqual({ ok: true, valeur: [] })
    expect(await canaux['sansfil:retirer']({ id: '../x' })).toMatchObject({ ok: false })
    expect(await canaux['sansfil:retirer']({ id: '0'.repeat(32) })).toEqual({ ok: true, valeur: false })
    expect(await canaux['sansfil:etat'](undefined)).toMatchObject({ ok: true, valeur: { actif: true } })
    // Sans demande d'autorisation branchée : un échec dit, jamais une exception.
    expect(await canaux['sansfil:autoriser'](undefined)).toMatchObject({ ok: true, valeur: { issue: 'echec', etat: { actif: true } } })
  })

  it('le mode d’essai a un pare-feu factice, réglé par ses deux variables', async () => {
    const journal: string[] = []
    const essai = essaiSansFilDepuisEnvironnement(
      { TRACKER_BANC: '1', TRACKER_BANC_SANSFIL_PAREFEU: 'bloque', TRACKER_BANC_SANSFIL_AUTORISATION: 'zut' },
      (m) => journal.push(m),
    )
    expect(journal.some((m) => m.includes('TRACKER_BANC_SANSFIL_AUTORISATION illisible'))).toBe(true)
    const ecoute = { adresses: ['127.0.0.1'], port: 1, portSonde: null }
    expect(await essai?.lirePareFeu(ecoute)).toEqual({ pareFeu: 'bloque', reparable: true })
    expect(await essai?.autoriserPareFeu()).toEqual({ issue: 'accordee' })
    expect(journal).toContain("autorisation d'essai : accordee")
    expect(await essai?.lirePareFeu(ecoute)).toEqual({ pareFeu: 'ouvert', reparable: false })
    const defaut = essaiSansFilDepuisEnvironnement({ TRACKER_BANC: '1' })
    expect(await defaut?.lirePareFeu(ecoute)).toEqual({ pareFeu: 'ouvert', reparable: false })
    const irreparable = pareFeuFactice('irreparable', 'accordee')
    await irreparable.autoriserPareFeu()
    expect(await irreparable.lirePareFeu(ecoute)).toEqual({ pareFeu: 'bloque', reparable: false })
    expect(await pareFeuFactice('bloque', 'echec').autoriserPareFeu()).toMatchObject({ issue: 'echec', detail: expect.any(String) })
  })
})

describe('pare-feu de Windows', () => {
  /** Un pare-feu réglable, qui compte ses relevés et ses demandes. */
  function pareFeuReglable(depart: JugementPareFeu, issue: ResultatAutorisation = { issue: 'accordee' }) {
    const suivi = { jugement: depart, releves: [] as ContexteEcoute[], demandes: 0, ordre: [] as string[] }
    const options: Partial<OptionsSansFil> = {
      lirePareFeu: async (ecoute) => {
        suivi.releves.push(ecoute)
        suivi.ordre.push('releve')
        return suivi.jugement
      },
      autoriserPareFeu: async () => {
        suivi.demandes++
        suivi.ordre.push('demande')
        if (issue.issue === 'accordee') suivi.jugement = { pareFeu: 'ouvert', reparable: false }
        return issue
      },
    }
    return { suivi, options }
  }
  const BLOQUE: JugementPareFeu = { pareFeu: 'bloque', reparable: true }

  it('relevé lu après la mise à l’écoute, au port pris, puis relu toutes les 30 s tant qu’il bloque', async () => {
    const { suivi, options } = pareFeuReglable(BLOQUE)
    const s = serveur({ ...options, delais: { intervalleAdresses: 50 } })
    const etat = await s.activer(true, false)
    expect(suivi.demandes).toBe(0)
    expect(etat).toMatchObject({ pareFeu: 'bloque', pareFeuReparable: true })
    expect(suivi.releves[0]).toEqual({ adresses: ['127.0.0.1'], port: etat.port, portSonde: null })
    await quand(() => suivi.releves.length >= 3)
    // Ouvert (règle posée à la main dans Windows) : vu au relevé suivant, puis plus relu.
    suivi.jugement = { pareFeu: 'ouvert', reparable: false }
    await quand(async () => (await s.etat()).pareFeu === 'ouvert')
    const vus = suivi.releves.length
    await attendre(200)
    expect(suivi.releves.length).toBe(vus)
    expect((await s.etat()).pareFeuReparable).toBe(false)
  })

  it('à l’allumage, bloqué et réparable : l’autorisation est demandée avant l’écoute', async () => {
    const { suivi, options } = pareFeuReglable(BLOQUE)
    const s = serveur(options)
    const etat = await s.activer(true)
    expect(suivi.demandes).toBe(1)
    expect(suivi.ordre).toEqual(['releve', 'demande', 'releve'])
    expect(etat).toMatchObject({ ecoute: true, pareFeu: 'ouvert', pareFeuReparable: false })
  })

  it('à l’allumage, refus : le sans-fil s’allume quand même, bloqué et réparable ; rien n’est demandé s’il est ouvert ou irréparable', async () => {
    const refus = pareFeuReglable(BLOQUE, { issue: 'refusee' })
    expect(await serveur(refus.options).activer(true)).toMatchObject({ ecoute: true, pareFeu: 'bloque', pareFeuReparable: true })
    expect(refus.suivi.demandes).toBe(1)
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    const ouvert = pareFeuReglable({ pareFeu: 'ouvert', reparable: false })
    await serveur(ouvert.options).activer(true)
    expect(ouvert.suivi.demandes).toBe(0)
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    const irreparable = pareFeuReglable({ pareFeu: 'bloque', reparable: false })
    expect(await serveur(irreparable.options).activer(true)).toMatchObject({ pareFeu: 'bloque', pareFeuReparable: false })
    expect(irreparable.suivi.demandes).toBe(0)
  })

  it('autorisation par le canal : accordée puis ouvert ; refus, reste bloqué ; échec, avec sa raison', async () => {
    const accord = pareFeuReglable(BLOQUE)
    const s = serveur(accord.options)
    await s.activer(true, false)
    const canaux = gestionnairesSansFil(s)
    const reponse = (await canaux['sansfil:autoriser']('ignoré')) as Reponse
    expect(reponse).toMatchObject({ ok: true, valeur: { issue: 'accordee', etat: { pareFeu: 'ouvert', pareFeuReparable: false } } })
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    const refus = pareFeuReglable(BLOQUE, { issue: 'refusee' })
    const r = serveur(refus.options)
    await r.activer(true, false)
    expect(await r.autoriserPareFeu()).toMatchObject({ issue: 'refusee', etat: { pareFeu: 'bloque', pareFeuReparable: true } })
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    const echec = pareFeuReglable(BLOQUE, { issue: 'echec', detail: 'règle refusée' })
    const e = serveur(echec.options)
    await e.activer(true, false)
    expect(await e.autoriserPareFeu()).toMatchObject({ issue: 'echec', detail: 'règle refusée', etat: { pareFeu: 'bloque' } })
    // Une demande en échec dont le relevé suivant dit ouvert est accordée.
    echec.suivi.jugement = { pareFeu: 'ouvert', reparable: false }
    expect(await e.autoriserPareFeu()).toMatchObject({ issue: 'accordee', etat: { pareFeu: 'ouvert' } })
  })

  it('sans-fil éteint : l’autorisation est refusée par le canal, sans rien demander', async () => {
    const { suivi, options } = pareFeuReglable(BLOQUE)
    const s = serveur(options)
    await s.demarrer()
    expect(await gestionnairesSansFil(s)['sansfil:autoriser'](undefined)).toMatchObject({ ok: false, code: 'UNKNOWN' })
    expect(suivi.demandes).toBe(0)
  })

  it('relevé illisible : l’auto-connexion en repli, « ouvert » devient « inconnu »', async () => {
    const s = serveur({ lirePareFeu: async () => null, autoriserPareFeu: async () => ({ issue: 'accordee' }) })
    expect(await s.activer(true)).toMatchObject({ ecoute: true, pareFeu: 'inconnu', pareFeuReparable: false })
    const panne = serveur({ lirePareFeu: async () => Promise.reject(new Error('powershell absent')) })
    await expect(panne.activer(true)).resolves.toMatchObject({ pareFeu: 'inconnu' })
  })

  it('relevé raté : sa raison au journal, refait après le délai court, puis lu et montré', async () => {
    const journal: string[] = []
    let lectures = 0
    let rate = true
    const s = serveur({
      journal: (m) => journal.push(m),
      lirePareFeu: async () => {
        lectures++
        return rate ? { raison: 'délai de 30 s dépassé' } : BLOQUE
      },
      autoriserPareFeu: async () => ({ issue: 'accordee' }),
      delais: { nouveauRelevePareFeu: 50, intervalleAdresses: 60_000 },
    })
    expect(await s.activer(true, false)).toMatchObject({ ecoute: true, pareFeu: 'inconnu', pareFeuReparable: false })
    expect(journal.filter((m) => m.startsWith('relevé du pare-feu'))).toEqual(['relevé du pare-feu raté : délai de 30 s dépassé'])
    rate = false
    // Sans attendre le relevé des adresses (une minute ici) : la carte n'est pas laissée muette.
    await quand(async () => (await s.etat()).pareFeu === 'bloque')
    expect(lectures).toBe(2)
    expect((await s.etat()).pareFeuReparable).toBe(true)
    expect(journal).toContain('relevé du pare-feu lu après un échec')
  })

  it('relevé qui ne rend jamais la main : l’état, l’appairage, les téléphones et l’arrêt répondent, sans relevés empilés', async () => {
    let lectures = 0
    const s = serveur({
      lirePareFeu: () => {
        lectures++
        return new Promise<never>(() => undefined)
      },
      delais: { intervalleAdresses: 10, nouveauRelevePareFeu: 10 },
    })
    void s.activer(true, false)
    await quand(async () => (await s.etat()).ecoute)
    expect((await s.etat()).pareFeu).toBe('inconnu')
    expect((await s.ouvrirAppairage()).code).toMatch(/^\d{6}$/)
    expect(await s.telephones()).toEqual([])
    await attendre(200)
    expect(lectures).toBe(1)
    await expect(s.arreter()).resolves.toBeUndefined()

    // Au lancement suivant, le sans-fil déjà allumé : le démarrage n'attend pas le relevé.
    const relance = serveur({ lirePareFeu: () => new Promise<never>(() => undefined) })
    await relance.demarrer()
    expect(await relance.etat()).toMatchObject({ actif: true, ecoute: true, pareFeu: 'inconnu' })
  })

  it('rallumé avec un relevé lent : rien n’écoute pendant la préparation, puis l’allumage est complet', async () => {
    const attentes: ((j: JugementPareFeu) => void)[] = []
    let lent = false
    const OUVERT: JugementPareFeu = { pareFeu: 'ouvert', reparable: false }
    const s = serveur({
      portSonde: 0,
      hoteSonde: '127.0.0.1',
      lirePareFeu: () => (lent ? new Promise<JugementPareFeu>((r) => attentes.push(r)) : Promise.resolve(OUVERT)),
      autoriserPareFeu: async () => ({ issue: 'accordee' }),
      delais: { intervalleAdresses: 10 },
    })
    await s.activer(true)
    await s.activer(false)
    lent = true
    const rallume = s.activer(true)
    await quand(() => attentes.length === 1)
    // La page relit l'état pendant la préparation : elle ne met pas le serveur à l'écoute.
    for (let i = 0; i < 5; i++) {
      expect(await s.etat()).toMatchObject({ actif: true, ecoute: false, port: null })
      await attendre(15)
    }
    lent = false
    attentes[0](OUVERT)
    expect(await rallume).toMatchObject({ actif: true, ecoute: true, pareFeu: 'ouvert' })
    const portSonde = s.portDecouverte() as number
    expect(await sonder('127.0.0.1', portSonde, 2_000)).toMatchObject({ port: (await s.etat()).port })
    // En service : un téléphone est accueilli et appairé.
    const { liaison } = await appairer(s)
    await quand(async () => (await s.etat()).relies.length === 1)
    liaison.fermer()
  })

  it('éteint pendant la préparation : l’extinction l’emporte, rien n’écoute ni n’est demandé', async () => {
    const attentes: ((j: JugementPareFeu) => void)[] = []
    let demandes = 0
    const s = serveur({
      lirePareFeu: () => new Promise<JugementPareFeu>((r) => attentes.push(r)),
      autoriserPareFeu: async () => {
        demandes++
        return { issue: 'accordee' }
      },
    })
    const allume = s.activer(true)
    await quand(() => attentes.length === 1)
    expect(await s.activer(false)).toMatchObject({ actif: false, ecoute: false })
    attentes[0](BLOQUE)
    expect(await allume).toMatchObject({ actif: false, ecoute: false })
    expect(demandes).toBe(0)
  })

  it('relevé raté fini après une extinction : ni raison, ni journal, et rien ne s’en souvient au rallumage', async () => {
    const journal: string[] = []
    const attentes: ((l: { raison: string }) => void)[] = []
    let lent = true
    const s = serveur({
      journal: (m) => journal.push(m),
      lirePareFeu: () => (lent ? new Promise<{ raison: string }>((r) => attentes.push(r)) : Promise.resolve(BLOQUE)),
    })
    void s.activer(true, false)
    await quand(() => attentes.length === 1)
    await s.arreter()
    attentes[0]({ raison: 'délai de 30 s dépassé' })
    await attendre(20)
    expect(journal.filter((m) => m.startsWith('relevé du pare-feu') || m.startsWith('pare-feu'))).toEqual([])
    lent = false
    expect(await s.activer(true, false)).toMatchObject({ ecoute: true, pareFeu: 'bloque' })
    expect(journal.filter((m) => m.startsWith('relevé du pare-feu'))).toEqual([])
  })

  it('relevés des adresses pendant un relevé lent : jamais deux relevés à la fois', async () => {
    let lectures = 0
    let enCours = 0
    let auPlus = 0
    const s = serveur({
      lirePareFeu: async () => {
        lectures++
        auPlus = Math.max(auPlus, ++enCours)
        await attendre(60)
        enCours--
        return BLOQUE
      },
      delais: { intervalleAdresses: 5 },
    })
    await s.activer(true, false)
    await quand(() => lectures >= 4)
    expect(auPlus).toBe(1)
  })

  it('relevé fini après une extinction : jeté, et le relevé de la nouvelle écoute part à sa suite', async () => {
    const reponses: ((j: JugementPareFeu) => void)[] = []
    const s = serveur({ lirePareFeu: () => new Promise<JugementPareFeu>((r) => reponses.push(r)) })
    void s.activer(true, false)
    await quand(() => reponses.length === 1)
    await s.arreter()
    const rallume = s.activer(true, false)
    // Le relevé de l'écoute éteinte est encore en cours : pas de second relevé à côté.
    await attendre(100)
    expect(reponses).toHaveLength(1)
    reponses[0](BLOQUE)
    await quand(() => reponses.length === 2)
    expect((await s.etat()).pareFeu).toBe('inconnu')
    reponses[1]({ pareFeu: 'ouvert', reparable: false })
    expect(await rallume).toMatchObject({ pareFeu: 'ouvert' })
  })

  it('à l’allumage, un seul relevé quand celui d’avant l’écoute visait le même port et que rien n’a été demandé', async () => {
    const libre = await new Promise<number>((fin) => {
      const essai = net.createServer().listen(0, '127.0.0.1', () => {
        const port = (essai.address() as net.AddressInfo).port
        essai.close(() => fin(port))
      })
    })
    const ouvert = pareFeuReglable({ pareFeu: 'ouvert', reparable: false })
    expect(await serveur({ ...ouvert.options, port: libre }).activer(true)).toMatchObject({ ecoute: true, port: libre, pareFeu: 'ouvert' })
    expect(ouvert.suivi.ordre).toEqual(['releve'])
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    const bloque = pareFeuReglable(BLOQUE)
    expect(await serveur({ ...bloque.options, port: libre }).activer(true)).toMatchObject({ pareFeu: 'ouvert' })
    expect(bloque.suivi.ordre).toEqual(['releve', 'demande', 'releve'])
  })

  it('relevé toujours raté : refait une seule fois au délai court, puis à chaque relevé des adresses, raison dite une fois', async () => {
    const journal: string[] = []
    let lectures = 0
    const lent = serveur({
      journal: (m) => journal.push(m),
      lirePareFeu: async () => {
        lectures++
        return null
      },
      delais: { nouveauRelevePareFeu: 20, intervalleAdresses: 60_000 },
    })
    await lent.activer(true, false)
    await quand(() => lectures === 2)
    await attendre(150)
    expect(lectures).toBe(2)
    expect(journal.filter((m) => m.startsWith('relevé du pare-feu'))).toEqual(['relevé du pare-feu raté : relevé illisible'])
    await Promise.all(serveurs.splice(0).map((x) => x.arreter()))

    let suivantes = 0
    const raisons = ['Windows PowerShell a rendu le code 1', 'Windows PowerShell a rendu le code 1', 'sortie illisible (3 caractères)']
    journal.length = 0
    const s = serveur({
      journal: (m) => journal.push(m),
      lirePareFeu: async () => ({ raison: raisons[Math.min(suivantes++, raisons.length - 1)] }),
      delais: { nouveauRelevePareFeu: 60_000, intervalleAdresses: 30 },
    })
    await s.activer(true, false)
    await quand(() => suivantes >= 5)
    expect(journal.filter((m) => m.startsWith('relevé du pare-feu'))).toEqual([
      'relevé du pare-feu raté : Windows PowerShell a rendu le code 1',
      'relevé du pare-feu raté : sortie illisible (3 caractères)',
    ])
    expect((await s.etat()).pareFeu).toBe('inconnu')
  })

  it('ne lit les variables d’essai qu’en mode d’essai, et n’écoute alors que sur la boucle locale', () => {
    expect(essaiSansFilDepuisEnvironnement({ TRACKER_BANC_SANSFIL_PORT: '5000' })).toBeNull()
    const journal: string[] = []
    const essai = essaiSansFilDepuisEnvironnement(
      { TRACKER_BANC: '1', TRACKER_BANC_SANSFIL_PORT: '5000', TRACKER_BANC_SANSFIL_FENETRE_MS: '3000', TRACKER_BANC_SANSFIL_SONDE: 'x', TRACKER_BANC_SANSFIL_ACTIF: '1' },
      (m) => journal.push(m),
    )
    expect(essai).toMatchObject({ port: 5000, dureeFenetreMs: 3000, portSonde: null, hoteSonde: '127.0.0.1', actif: true, dossier: null, nomPc: "PC d'essai" })
    expect(essai?.adresses?.()).toEqual([{ adresse: '127.0.0.1', masque: '255.0.0.0' }])
    expect(journal.some((m) => m.includes('TRACKER_BANC_SANSFIL_SONDE'))).toBe(true)
    expect(essaiSansFilDepuisEnvironnement({ TRACKER_BANC: '1' })).toMatchObject({ port: 0, portSonde: null, actif: false })
  })
})
