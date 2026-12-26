import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES, type Activity } from '../core/activities';
import { DAY_MS } from '../core/calendar';
import type { SportType } from '../core/types';
import { familyRecords, sessionRecord } from '../test/record.fixture';
import type { SessionRecord, SessionSummary } from './record';
import { librarySessionHighlight, sessionHighlight, type HighlightSession } from './sessionHighlight';

const T0 = new Date(2026, 8, 1, 10).getTime();

/** Course du jour `day` : 10 km, sans dénivelé ni autre chiffre d'office. */
const run = (day: number, over: Partial<SessionSummary> = {}): HighlightSession => {
  const startMs = T0 + day * DAY_MS;
  return { startMs, summary: sessionRecord({}, { startMs, distanceM: 10_000, elevationGainM: null, ...over }).summary };
};
/** Même course, au meilleur kilomètre donné. */
const km = (day: number, best1kmS: number, over: Partial<SessionSummary> = {}): HighlightSession => run(day, { best1kmS, ...over });
/** Session de foil : 60 min et 20 km en vol, sans manœuvre. */
const foil = (day: number, over: Partial<SessionSummary> = {}): HighlightSession => run(day, { movingTimeS: 3600, movingDistanceM: 20_000, ...over });
const tacks = (tackSuccess: number, tackFail: number) => ({ maneuverResults: { tackSuccess, tackFail, jibeSuccess: 0, jibeFail: 0 } });

const onFoot = (current: HighlightSession, others: HighlightSession[]) => sessionHighlight(current, others, 'pied', 'km');
const inFlight = (current: HighlightSession, others: HighlightSession[]) => sessionHighlight(current, others, 'foil', 'km');

/** Quatre courses d'avant : meilleur kilomètre de 5:30 à 6:00. */
const PAST = [km(1, 330), km(2, 340), km(3, 350), km(4, 360)];

describe('sessionHighlight : quand elle se tait', () => {
  it('première sortie, puis moins de quatre avant elle', () => {
    expect(onFoot(km(5, 300), [])).toBeNull();
    expect(onFoot(km(5, 300), PAST.slice(1))).toBeNull();
    expect(onFoot(km(5, 300), PAST)).toBe('Meilleur km : 5:00, votre record');
  });

  it('trois sorties au moins portent le chiffre (absent des résumés anciens)', () => {
    const two = [km(1, 330), km(2, 340), run(3), run(4)];
    expect(onFoot(km(5, 300), two)).toBeNull();
    expect(onFoot(km(5, 300), [...two, km(0, 400)])).toBe('Meilleur km : 5:00, votre record');
    expect(onFoot(run(5), PAST)).toBeNull();
  });

  it('ni record, ni rang, ni ancienneté', () => {
    expect(onFoot(km(5, 355), PAST)).toBeNull();
  });

  it('après une coupure, « le meilleur depuis » n’est pas dit s’il n’y a eu aucune sortie entre-temps', () => {
    expect(onFoot(km(60, 400), PAST)).toBeNull();
    expect(onFoot(km(60, 400), [...PAST, km(50, 420)])).toBe('Meilleur km : 6:40, le meilleur depuis 8 semaines');
  });
});

describe('sessionHighlight : rang et ancienneté', () => {
  it('deuxième et troisième meilleurs', () => {
    expect(onFoot(km(5, 335), PAST)).toBe('Meilleur km : 5:35, votre 2e meilleur');
    expect(onFoot(km(5, 345), PAST)).toBe('Meilleur km : 5:45, votre 3e meilleur');
  });

  it('un ex æquo avec le record n’est pas un nouveau record, à la précision affichée', () => {
    expect(onFoot(km(5, 330), PAST)).toBe('Meilleur km : 5:30, votre 2e meilleur');
    // 5:29,4 battu de deux dixièmes, mais les deux s'écrivent 5:29.
    const past = [km(1, 329.4), ...PAST.slice(1)];
    expect(onFoot(km(5, 329.2), past)).toBe('Meilleur km : 5:29, votre 2e meilleur');
  });

  it('le meilleur depuis quatre semaines au moins, en jours du calendrier', () => {
    const past = [...PAST, km(20, 380), km(25, 390)];
    expect(onFoot(km(32, 365), past)).toBe('Meilleur km : 6:05, le meilleur depuis 4 semaines');
    expect(onFoot(km(31, 365), past)).toBeNull();
    // Partie une heure plus tôt que celle d'il y a quatre semaines : quatre semaines tout de même.
    const early = km(32, 365);
    expect(onFoot({ ...early, startMs: early.startMs - 3_600_000 }, past)).toBe('Meilleur km : 6:05, le meilleur depuis 4 semaines');
  });

  it('un record battu plus tard ne change pas la phrase du jour', () => {
    const later = [km(6, 280), km(7, 270)];
    expect(onFoot(km(5, 300), [...later, ...PAST, km(5, 300)])).toBe('Meilleur km : 5:00, votre record');
  });
});

describe('sessionHighlight : une seule phrase', () => {
  const past = [1, 2, 3, 4].map((day) => km(day, 330 + day, { bests: { d5kmS: 1800 + day }, elevationGainM: 100 + day }));

  it('deux records le même jour : le premier dans l’ordre des chiffres', () => {
    expect(onFoot(km(5, 300, { bests: { d5kmS: 1700 }, elevationGainM: 400 }), past)).toBe('Meilleur km : 5:00, votre record');
  });

  it('un record passe avant un rang, un rang avant une ancienneté', () => {
    expect(onFoot(km(5, 332.5, { bests: { d5kmS: 1700 } }), past)).toBe('5 km en 28:20, votre record');
    // Kilomètre 4e mais le meilleur depuis des semaines ; dénivelé 3e.
    const long = [...past, km(40, 400, { elevationGainM: 50 })];
    expect(onFoot(km(41, 340, { elevationGainM: 102.6 }), long)).toBe('103 m de dénivelé, votre 3e meilleur');
  });

  it('distance et dénivelé, sur ce que la liste affiche ; un dénivelé nul ne dit rien', () => {
    const flat = [1, 2, 3, 4].map((day) => run(day, { elevationGainM: 0 }));
    expect(onFoot(run(5, { distanceM: 12_440, elevationGainM: 0 }), flat)).toBe('12,4 km, votre record');
    expect(onFoot(run(5, { distanceM: 9_000, elevationGainM: 0 }), flat)).toBeNull();
    // 10,04 km s'écrit 10,0 comme les autres : pas un record.
    expect(onFoot(run(5, { distanceM: 10_040 }), flat)).toBeNull();
  });

  it('distance à partir de 2 km, pour la sortie comme pour celles d’avant', () => {
    const lengths = (...m: number[]) => m.map((distanceM, i) => run(i + 1, { distanceM }));
    // 1,1 km serait la troisième de cinq.
    expect(onFoot(run(6, { distanceM: 1_100 }), lengths(900, 800, 5_000, 6_000))).toBeNull();
    expect(onFoot(run(6, { distanceM: 1_999 }), lengths(2_000, 5_000, 6_000, 900))).toBeNull();
    expect(onFoot(run(6, { distanceM: 2_000 }), lengths(3_000, 5_000, 900, 800))).toBeNull();
    expect(onFoot(run(6, { distanceM: 4_000 }), lengths(3_000, 5_000, 2_000, 800))).toBe('4,0 km, votre 2e meilleur');
  });
});

describe('librarySessionHighlight : les sorties comparées', () => {
  const settings = { foilOf: (a: Activity) => a.id === 'wingfoil', unitOf: () => 'km' as const };
  /** Fiche du jour `day`, d'un calcul, au meilleur kilomètre et au temps en vol donnés. */
  const fiche = (day: number, sport: SportType, over: Partial<SessionSummary>, foilOwn: boolean | null = null): { record: SessionRecord } => {
    const record = sessionRecord({ sport, activityId: sport }, { startMs: T0 + day * DAY_MS, distanceM: 8_000, ...over });
    return { record: foilOwn === null ? record : { ...record, analysis: { ...familyRecords().voile.analysis!, foil: foilOwn } } };
  };
  const say = (current: { record: SessionRecord }, others: { record: SessionRecord }[]) =>
    librarySessionHighlight(current.record, [current, ...others], DEFAULT_ACTIVITIES, settings);
  const runs = [1, 2, 3, 4].map((day) => fiche(day, 'running', { best1kmS: 330 }));

  it('même activité seulement : les autres ne comptent ni comme rivales, ni dans les quatre d’avant', () => {
    const best = fiche(9, 'running', { best1kmS: 300 });
    expect(say(best, runs)).toBe('Meilleur km : 5:00, votre record');
    const bikes = [5, 6, 7, 8].map((day) => fiche(day, 'cycling', { best1kmS: 100 }));
    expect(say(best, [...runs, ...bikes])).toBe('Meilleur km : 5:00, votre record');
    expect(say(best, [...runs.slice(1), ...bikes])).toBeNull();
  });

  it('résumé d’un ancien calcul : rien, jusqu’à ce qu’il soit refait', () => {
    expect(say(fiche(9, 'running', { best1kmS: 300, calcVersion: 1 }), runs)).toBeNull();
  });

  it('en voile, une session sur foil face aux seules sessions sur foil', () => {
    const hour = { movingTimeS: 3600 };
    const flights = [1, 2, 3, 4].map((day) => fiche(day, 'wingfoil', hour));
    // Sans foil, trois heures au-dessus du seuil : pas une rivale.
    const sail = fiche(5, 'wingfoil', { movingTimeS: 10_800 }, false);
    const long = { movingTimeS: 5220 };
    expect(say(fiche(9, 'wingfoil', long), [...flights, sail])).toBe('1 h 27 en vol, votre record');
    expect(say(fiche(9, 'wingfoil', long), [...flights.slice(1), sail])).toBeNull();
    expect(say(fiche(9, 'wingfoil', long, false), [...flights, sail])).toBeNull();
  });

  it('ni vélo, ni surf, ni fractionné, ni bateau', () => {
    for (const sport of ['cycling', 'surf', 'run-intervals', 'bateau'] as const) {
      const past = [1, 2, 3, 4].map((day) => fiche(day, sport, { best1kmS: 330, movingTimeS: 3600 }, true));
      expect(say(fiche(9, sport, { best1kmS: 300, movingTimeS: 7200, distanceM: 20_000 }, true), past), sport).toBeNull();
    }
  });
});

describe('sessionHighlight : en vol', () => {
  const past = [1, 2, 3, 4].map((day) => foil(day, tacks(6, 4)));

  it('temps et distance en vol', () => {
    expect(inFlight(foil(5, { movingTimeS: 87 * 60 + 20 }), past)).toBe('1 h 27 en vol, votre record');
    expect(inFlight(foil(5, { movingTimeS: 1800, movingDistanceM: 21_300 }), past)).toBe('21,3 km en vol, votre record');
  });

  it('virements au taux, à partir de cinq', () => {
    const short = { movingTimeS: 1800, movingDistanceM: 9_000 };
    expect(inFlight(foil(5, { ...short, ...tacks(17, 1) }), past)).toBe('17 virements réussis sur 18 (94 %), votre record');
    expect(inFlight(foil(5, { ...short, ...tacks(4, 0) }), past)).toBeNull();
    expect(inFlight(foil(5, { ...short, ...tacks(5, 0) }), past)).toBe('5 virements réussis sur 5 (100 %), votre record');
    // Les sessions d'avant à moins de cinq virements ne portent pas ce chiffre.
    expect(inFlight(foil(5, { ...short, ...tacks(5, 0) }), [...past.slice(2), foil(1, tacks(1, 3)), foil(2, tacks(0, 0))])).toBeNull();
  });

  it('en milles nautiques, si l’activité les affiche', () => {
    expect(sessionHighlight(foil(5, { movingTimeS: 1800, movingDistanceM: 37_040 }), past, 'foil', 'nm')).toMatch(/^20,0 .+ en vol, votre record$/);
  });
});
