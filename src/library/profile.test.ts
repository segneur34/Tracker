import { describe, expect, it } from 'vitest';
import type { Activity } from '../core/activities';
import { activityShares, favoriteActivity, favoriteFamily, favoriteSpot, preferredActivity, preferredFamily, rootSessionTimeS } from './profile';
import { statSessionOf } from './stats';
import { sessionRecord, statSession, surfStatSession } from '../test/record.fixture';

// Dates construites à l'heure locale : les tests ne dépendent pas du fuseau de la machine.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

const session = statSession;

describe('activityShares', () => {
  it('répartit le temps par activité, de la plus longue à la plus courte', () => {
    const shares = activityShares([
      session(at(2026, 3, 1), { activityId: 'velo', endMs: at(2026, 3, 1) + 3 * 3_600_000 }),
      session(at(2026, 3, 2)),
      session(at(2026, 3, 3), { activityId: 'voile' }),
      session(at(2026, 3, 4)),
    ], ['voile', 'course', 'velo']);
    expect(shares.map((s) => s.activityId)).toEqual(['velo', 'course', 'voile']);
    expect(shares.map((s) => s.share)).toEqual([0.5, 2 / 6, 1 / 6]);
    expect(shares.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1);
    expect(shares[1].totals.sessions).toBe(2);
  });

  it("garde l'ordre des activités à durée égale", () => {
    const shares = activityShares([session(at(2026, 3, 1)), session(at(2026, 3, 2), { activityId: 'voile' })], ['voile', 'course']);
    expect(shares.map((s) => s.activityId)).toEqual(['voile', 'course']);
  });

  it('est vide sans session', () => {
    expect(activityShares([], ['course'])).toEqual([]);
  });
});

describe('favoriteActivity', () => {
  it('prend l’activité qui a le plus de temps', () => {
    expect(favoriteActivity([
      session(at(2026, 3, 1)),
      session(at(2026, 3, 2), { activityId: 'velo', endMs: at(2026, 3, 2) + 3 * 3_600_000 }),
      session(at(2026, 3, 3)),
      session(at(2026, 3, 4), { activityId: 'voile' }),
    ], ['course', 'velo', 'voile'])).toBe('velo');
  });

  it('à durée égale, la plus récemment pratiquée', () => {
    expect(favoriteActivity([
      session(at(2026, 3, 5), { activityId: 'voile' }),
      session(at(2026, 3, 1)),
    ], ['course', 'voile'])).toBe('voile');
  });

  it('sans session, aucun', () => {
    expect(favoriteActivity([], ['course'])).toBeNull();
  });
});

describe('favoriteFamily', () => {
  it('donne la famille du sport préféré, pas celle qui a le plus de temps en tout', () => {
    // Deux activités de vélo font plus de temps à elles deux, mais la course est l’activité préférée.
    expect(favoriteFamily([
      session(at(2026, 3, 1), { endMs: at(2026, 3, 1) + 2 * 3_600_000 }),
      session(at(2026, 3, 2), { activityId: 'route', family: 'velo', endMs: at(2026, 3, 2) + 1.5 * 3_600_000 }),
      session(at(2026, 3, 3), { activityId: 'vtt', family: 'velo', endMs: at(2026, 3, 3) + 1.5 * 3_600_000 }),
    ], ['course', 'route', 'vtt'])).toBe('course');
  });

  it('sans session, aucune', () => {
    expect(favoriteFamily([], ['course'])).toBeNull();
  });
});

describe('preferredActivity et preferredFamily', () => {
  const sessions = [
    session(at(2026, 3, 1), { endMs: at(2026, 3, 1) + 3 * 3_600_000 }),
    session(at(2026, 3, 2), { activityId: 'voile', family: 'voile' }),
  ];
  const order = ['course', 'voile', 'velo'];
  const familyOf = (id: string) => (id === 'velo' ? 'velo' : id === 'voile' ? 'voile' : 'course') as 'velo' | 'voile' | 'course';

  it('automatique : le calcul d’aujourd’hui', () => {
    expect(preferredActivity(null, sessions, order)).toBe(favoriteActivity(sessions, order));
    expect(preferredFamily(null, sessions, order, familyOf)).toBe(favoriteFamily(sessions, order));
  });

  it('activité choisie : elle, même sans session', () => {
    expect(preferredActivity('velo', sessions, order)).toBe('velo');
    expect(preferredFamily('velo', sessions, order, familyOf)).toBe('velo');
    expect(preferredActivity('voile', [], order)).toBe('voile');
  });

  it('activité inconnue ou cachée : retour à l’automatique', () => {
    expect(preferredActivity('surf', sessions, order)).toBe('course');
    expect(preferredFamily('surf', sessions, order, familyOf)).toBe('course');
    expect(preferredActivity('surf', [], order)).toBeNull();
  });
});

describe('favoriteSpot', () => {
  it('prend le lieu qui revient le plus, avec son nombre de sessions', () => {
    expect(favoriteSpot([
      session(at(2026, 3, 1), { placeName: 'Carnon' }),
      session(at(2026, 3, 2), { placeName: 'Palavas' }),
      session(at(2026, 3, 3), { placeName: 'Carnon' }),
      session(at(2026, 3, 4), { placeName: 'Palavas-les-Flots' }),
    ])).toEqual({ name: 'Carnon', sessions: 2, family: 'course' });
  });

  it('compte par nom exact : accents et casse séparent deux lieux', () => {
    expect(favoriteSpot([
      session(at(2026, 3, 1), { placeName: 'Étang de Thau' }),
      session(at(2026, 3, 2), { placeName: 'Etang de Thau' }),
      session(at(2026, 3, 3), { placeName: 'étang de Thau' }),
      session(at(2026, 3, 4), { placeName: 'Etang de Thau' }),
    ])?.name).toBe('Etang de Thau');
  });

  it('à égalité, prend le lieu de la session la plus récente, dans quelque ordre que viennent les sessions', () => {
    const list = [
      session(at(2026, 3, 5), { placeName: 'Carnon' }),
      session(at(2026, 3, 1), { placeName: 'Palavas' }),
      session(at(2026, 3, 9), { placeName: 'Palavas' }),
      session(at(2026, 3, 2), { placeName: 'Carnon' }),
    ];
    expect(favoriteSpot(list)).toEqual({ name: 'Palavas', sessions: 2, family: 'course' });
    expect(favoriteSpot([...list].reverse())).toEqual({ name: 'Palavas', sessions: 2, family: 'course' });
  });

  it('prend la famille de la session la plus récente au lieu, dans quelque ordre que ce soit', () => {
    const list = [
      session(at(2026, 3, 1), { placeName: 'Carnon', activityId: 'voile', family: 'voile' }),
      session(at(2026, 3, 8), { placeName: 'Carnon', activityId: 'route', family: 'velo' }),
      session(at(2026, 3, 4), { placeName: 'Carnon' }),
    ];
    expect(favoriteSpot(list)?.family).toBe('velo');
    expect(favoriteSpot([...list].reverse())?.family).toBe('velo');
  });

  it('ignore les sessions sans lieu ou au nom vide', () => {
    expect(favoriteSpot([
      session(at(2026, 3, 1)),
      session(at(2026, 3, 2)),
      session(at(2026, 3, 3), { placeName: '  ' }),
      session(at(2026, 3, 4), { placeName: 'Carnon' }),
    ])).toEqual({ name: 'Carnon', sessions: 1, family: 'course' });
  });

  it('est nul quand aucune session n’a de lieu, ou sans session', () => {
    expect(favoriteSpot([session(at(2026, 3, 1)), session(at(2026, 3, 2), { placeName: '' })])).toBeNull();
    expect(favoriteSpot([])).toBeNull();
  });
});

describe('statSessionOf et le lieu', () => {
  it('porte le nom du lieu de départ, pas celui de l’arrivée ; nul sans lieu ou lieu non trouvé', () => {
    const place = { name: 'Carnon', to: 'Palavas', kind: 'eau', search: 'eau', source: 'osm', version: 1, fetchedAt: '2026-09-23T12:00:00Z' } as const;
    const activity: Activity = { id: 'voile', name: 'Voile', base: 'wingfoil', color: '#004aad' };
    expect(statSessionOf('a.json', sessionRecord({ place }), activity).placeName).toBe('Carnon');
    expect(statSessionOf('a.json', sessionRecord({ place: { ...place, name: null } }), activity).placeName).toBeNull();
    expect(statSessionOf('a.json', sessionRecord(), activity).placeName).toBeNull();
  });
});

describe('rootSessionTimeS', () => {
  it('surf : tout le temps à l\'eau, pauses déduites (1 h dont 10 min de pause = 50 min)', () => {
    const s = surfStatSession(0, { movingTimeS: 33, waterTimeS: 3000 });
    expect(rootSessionTimeS(s)).toBe(3000);
  });

  it('surf, vieille fiche sans le champ : la durée', () => {
    expect(rootSessionTimeS(surfStatSession(0, { movingTimeS: 33, waterTimeS: null }))).toBe(3600);
  });

  it('une course garde son temps en mouvement, sinon sa durée', () => {
    expect(rootSessionTimeS(statSession(0, { movingTimeS: 3000, waterTimeS: 100 }))).toBe(3000);
    expect(rootSessionTimeS(statSession(0, { movingTimeS: null }))).toBe(3600);
  });
});
