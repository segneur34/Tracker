import { describe, expect, it } from 'vitest';
import { MUSCU_ACTIVITY, SURF_ACTIVITY } from '../core/activities';
import {
  adoptDeparture, departureAckMessage, departureMessage, isFresh, knowsDeparture, latestPause, mayStartFrom, readDepartureMessage, type PhoneDeparture,
} from './watchDeparture';

const T0 = 1_800_000_000_250;
const S = 1000;
const MIN = 60 * S;

/** Un Surf lancé au téléphone et la réponse de la montre, écrits en dur ici comme dans ses essais (`montre/source/commun/TrackerEssais.mc`). */
const SHARED_FROM_PHONE = { t: 'en', i: [1_700_000_000, 250], d: [1_700_000_003, 500], p: 1, s: [], a: ['surf', 'Surf', 60, 0x627386], e: 0 };
const SHARED_FROM_WATCH = { t: 'en', i: [1_700_000_000, 250], d: [1_700_000_004, 250], p: 1, s: [], a: 'surf', c: 60 };

const FROM_WATCH = { t: 'en', i: [1_800_000_000, 250], d: [1_800_000_007, 40], p: 2, s: [0, 5000], a: 'surf', c: 60 };
const FROM_PHONE = {
  t: 'en', i: [1_800_000_000, 250], d: [1_800_000_007, 40], p: 2, s: [0, 5000], a: ['surf', 'Surf', 60, expect.any(Number)], e: 0,
};
const ACK = { t: 'ek', i: [1_800_000_000, 250], p: 2, s: [0, 5000] };

const paused: PhoneDeparture = { departureMs: T0, phase: 'paused', pause: { paused: true, atMs: T0 + 5000 }, openPhone: false };

describe('messages d’une sortie partagée avec la montre', () => {
  it('écrit la sortie d’ici et l’accusé, clé par clé', () => {
    expect(departureMessage(paused, SURF_ACTIVITY, 1_800_000_007_040)).toStrictEqual(FROM_PHONE);
    expect(departureMessage({ ...paused, phase: 'none', pause: null, openPhone: true }, null, 1_800_000_007_040))
      .toStrictEqual({ t: 'en', i: FROM_PHONE.i, d: FROM_PHONE.d, p: 0, s: [], e: 1 });
    expect(departureAckMessage(paused, paused.pause)).toStrictEqual(ACK);
  });

  it('parle comme les essais de la montre', () => {
    const state: PhoneDeparture = { departureMs: 1_700_000_000_250, phase: 'on', pause: null, openPhone: false };
    expect(departureMessage(state, SURF_ACTIVITY, 1_700_000_003_500)).toStrictEqual(SHARED_FROM_PHONE);
    expect(readDepartureMessage(SHARED_FROM_WATCH)).toStrictEqual({
      type: 'state', departureMs: 1_700_000_000_250, sentMs: 1_700_000_004_250, phase: 'on', pause: null, activityId: 'surf', fitCode: 60,
    });
  });

  it('sans fiche d’activité quand rien ne s’enregistre, ou pour une activité que la montre n’a pas', () => {
    expect(departureMessage({ ...paused, phase: 'none' }, SURF_ACTIVITY, T0)).not.toHaveProperty('a');
    expect(departureMessage(paused, MUSCU_ACTIVITY, T0)).not.toHaveProperty('a');
  });

  it('lit la sortie de la montre et son accusé', () => {
    expect(readDepartureMessage(FROM_WATCH)).toStrictEqual({
      type: 'state', departureMs: T0, sentMs: 1_800_000_007_040, phase: 'paused', pause: paused.pause, activityId: 'surf', fitCode: 60,
    });
    expect(readDepartureMessage({ ...FROM_WATCH, p: 1, s: [], a: '' })).toMatchObject({ phase: 'on', pause: null, activityId: null });
    expect(readDepartureMessage(ACK)).toStrictEqual({ type: 'ack', departureMs: T0, phase: 'paused', pause: paused.pause });
  });

  it('refuse un autre message, ou un message abîmé', () => {
    const wrong = [
      null, 'en', { t: 'h' }, { ...FROM_WATCH, t: 'tm' }, { ...FROM_WATCH, i: [0, 0] }, { ...FROM_WATCH, d: undefined }, { ...FROM_WATCH, p: 3 },
      { ...FROM_WATCH, s: [2, 5] }, { ...ACK, s: undefined }, { ...ACK, p: undefined },
    ];
    expect(wrong.map(readDepartureMessage)).toStrictEqual(wrong.map(() => null));
  });
});

describe('règles d’une sortie partagée', () => {
  it('un message vaut une minute, dans les deux sens, durée surchargeable', () => {
    expect([60 * S, 61 * S, -60 * S, -61 * S].map((age) => isFresh(T0 - age, T0))).toStrictEqual([true, false, true, false]);
    expect(isFresh(T0 - 61 * S, T0, { freshMs: 2 * MIN })).toBe(true);
  });

  it('deux départs voisins, ou une session toute jeune : une seule sortie, au plus ancien départ', () => {
    const now = T0 + 60 * MIN;
    expect(adoptDeparture(T0, T0 + 90 * S, now)).toBe(T0);
    expect(adoptDeparture(T0 + 90 * S, T0, now)).toBe(T0);
    expect(adoptDeparture(T0, now - 119 * S, now)).toBe(T0);
    expect(adoptDeparture(T0, now - 2 * MIN, now)).toBeNull();
    expect(adoptDeparture(T0, now - 2 * MIN, now, { linkWithinMs: 3 * MIN })).toBe(T0);
  });

  it('une sortie démarre ici jusqu’à dix minutes, et jamais si elle est partie avant la dernière fin voulue', () => {
    expect([10 * MIN, 10 * MIN + 1].map((age) => mayStartFrom(T0, T0 + age, null))).toStrictEqual([true, false]);
    expect(mayStartFrom(T0, T0 + 20 * MIN, null, { maxStartAgeMs: 30 * MIN })).toBe(true);
    expect([T0 - 1, T0, T0 + 1].map((ended) => mayStartFrom(T0, T0 + S, ended))).toStrictEqual([true, false, false]);
  });

  it('la montre ignore un départ, un état, une pause plus récente ou une ouverture à demander', () => {
    expect(knowsDeparture(null, paused)).toBe(false);
    expect(knowsDeparture(paused, { ...paused })).toBe(true);
    expect(knowsDeparture({ ...paused, pause: { paused: false, atMs: T0 + 9000 } }, paused)).toBe(true);
    for (const change of [{ departureMs: T0 - 1 }, { phase: 'on' as const }, { pause: { paused: false, atMs: T0 + 9000 } }, { openPhone: true }]) {
      expect(knowsDeparture(paused, { ...paused, ...change })).toBe(false);
    }
    expect(latestPause(paused.pause, null)).toBe(paused.pause);
    expect(latestPause(null, paused.pause)).toBe(paused.pause);
  });
});
