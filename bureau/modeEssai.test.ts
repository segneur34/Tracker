import { describe, expect, it } from 'vitest'
import { environnementDeLaCoquille, essaiPermis } from './modeEssai'

describe('essaiPermis', () => {
  it('permet le mode d’essai hors emballage, marqueur ou non', () => {
    expect(essaiPermis({ emballe: false, paquet: null })).toBe(true)
    expect(essaiPermis({ emballe: false, paquet: { trackerVersion: '1.0.45' } })).toBe(true)
  })

  it('le refuse au programme emballé sans le marqueur d’essai', () => {
    expect(essaiPermis({ emballe: true, paquet: null })).toBe(false)
    expect(essaiPermis({ emballe: true, paquet: { trackerVersion: '1.0.45' } })).toBe(false)
    expect(essaiPermis({ emballe: true, paquet: { trackerEssai: 'true' } })).toBe(false)
    expect(essaiPermis({ emballe: true, paquet: { trackerEssai: 1 } })).toBe(false)
  })

  it('le permet au programme emballé qui porte le marqueur d’essai', () => {
    expect(essaiPermis({ emballe: true, paquet: { trackerVersion: '1.0.45', trackerEssai: true } })).toBe(true)
  })
})

describe('environnementDeLaCoquille', () => {
  const env = {
    TRACKER_BANC: '1',
    TRACKER_PROFIL: 'C:\\essai',
    tracker_dist: 'C:\\dist',
    Tracker_Banc_Telephone: 'C:\\tel',
    TRACKER_BANC_SANSFIL_PROFIL: 'C:\\secrets',
    PATH: 'C:\\Windows',
    OneDrive: 'C:\\OneDrive',
    MON_TRACKER_A_MOI: 'garde',
  }

  it('rend l’environnement tel quel si le mode d’essai est permis', () => {
    expect(environnementDeLaCoquille(env, true)).toBe(env)
  })

  it('retire toute variable TRACKER_*, quelle que soit la casse, sans toucher au reste ni à l’original', () => {
    const lu = environnementDeLaCoquille(env, false)
    expect(lu).toEqual({ PATH: 'C:\\Windows', OneDrive: 'C:\\OneDrive', MON_TRACKER_A_MOI: 'garde' })
    expect(Object.keys(lu).some((nom) => /^tracker_/i.test(nom))).toBe(false)
    expect(env.TRACKER_BANC).toBe('1')
  })
})
