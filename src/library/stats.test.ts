import { describe, expect, it } from 'vitest';
import type { Activity } from '../core/activities';
import type { SessionRecord } from './record';
import {
  averageMovingSpeedMs, cardioTotals, dateTicks, groupTotals, heartRatePoints, metricSeries, metricsOf, recordKindsOf, regularity,
  inBounds, statSessionOf, statsMetric, statsPeriodBounds, statsTotals, topSessions, weeklyDurations, type StatSession, type TrimpOf,
  gearFilterItems, matchesGear, groupByActivity, readGearParam, gearParamOf, withGearPick, matchesGearSelection, gearFilterRows, gearPickLabel, gearItemName,
} from './stats';
import { normalizeStatsChoice, statsChoiceChange, type StatsChoice } from './stats';
import type { GearGroup } from './notes';
import { sailStatSession, statSession, surfStatSession } from '../test/record.fixture';

// Dates construites à l'heure locale : les tests ne dépendent pas du fuseau de la machine.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

const session = statSession;

describe('statSessionOf', () => {
  it('reprend le résumé, la famille du calcul et compte les répétitions du compteur', () => {
    const record = {
      name: 'Piste',
      summary: { calcVersion: 2, startMs: 1000, endMs: 61_000, distanceM: 400, movingTimeS: 50, elevationGainM: 2, maxSpeedMs: 7, pointCount: 60, samplingS: 1 },
      intervals: [{
        workout: { reps: 2, workS: 10, restS: 10 },
        laps: [
          { kind: 'travail', rep: 1, startMs: 0, endMs: 1 }, { kind: 'repos', rep: 1, startMs: 1, endMs: 2 },
          { kind: 'travail', rep: 2, startMs: 2, endMs: 3 },
        ],
      }],
    } as unknown as SessionRecord;
    const activity: Activity = { id: 'frac', name: 'Fractionné à pied', base: 'run-intervals', color: '#c25700' };
    const s = statSessionOf('a.json', record, activity);
    expect(s).toMatchObject({ file: 'a.json', name: 'Piste', family: 'fractionne', treatment: 'course', reps: 2, maneuverCount: null });
    // Fiche d'avant la version 5 : ni distance en action, ni temps de vol, ni réussite.
    expect(s).toMatchObject({ movingDistanceM: null, flightS: null, maneuverResults: null, foil: false });
    expect(statSessionOf('a.json', record, activity, true).foil).toBe(true);
  });
});

describe('statsTotals', () => {
  it('additionne, et ne compte que les sessions qui connaissent le temps en action, le D+ ou les manœuvres', () => {
    const t = statsTotals([
      session(at(2026, 3, 1), { elevationGainM: 120, maxSpeedMs: 6 }),
      session(at(2026, 3, 2), { movingTimeS: null, distanceM: 5000 }),
      session(at(2026, 3, 3), { maneuverCount: 12, family: 'voile', treatment: 'voile' }),
    ]);
    expect(t.sessions).toBe(3);
    expect(t.durationS).toBe(3 * 3600);
    expect(t.distanceM).toBe(25_000);
    expect(t.movingTimeS).toBe(6000);
    // La distance en action, pas la distance entière.
    expect(t.movingDistanceM).toBe(18_000);
    expect(averageMovingSpeedMs(t)).toBeCloseTo(18_000 / 6000);
    expect(t.elevationGainM).toBe(120);
    expect(t.elevationSessions).toBe(1);
    expect(t.maxSpeedMs).toBe(6);
    expect(t.maneuvers).toBe(12);
    expect(t.maneuverSessions).toBe(1);
  });

  it('ne compte le D+ qu\'à terre : une sortie en wing n\'ajoute que son bruit d\'altitude', () => {
    const t = statsTotals([
      sailStatSession(at(2026, 3, 1), { elevationGainM: 80 }),
      surfStatSession(at(2026, 3, 2), { elevationGainM: 40 }),
      session(at(2026, 3, 3), { elevationGainM: 120 }),
    ]);
    expect(t.sessions).toBe(3);
    expect(t.elevationGainM).toBe(120);
    expect(t.elevationSessions).toBe(1);
    // Le fractionné se range à part, mais se court ou se roule : il compte.
    const intervals = statsTotals([session(at(2026, 3, 4), { family: 'fractionne', treatment: 'velo', elevationGainM: 30 })]);
    expect([intervals.elevationGainM, intervals.elevationSessions]).toEqual([30, 1]);
  });

  it('reprend la distance entière d\'une fiche pas encore recalculée', () => {
    const t = statsTotals([session(at(2026, 3, 1), { movingDistanceM: null })]);
    expect(t.movingDistanceM).toBe(10_000);
  });

  it('rend des totaux nuls sans session, sans vitesse moyenne', () => {
    const t = statsTotals([]);
    expect(t.sessions).toBe(0);
    expect(t.maxSpeedMs).toBeNull();
    expect(averageMovingSpeedMs(t)).toBeNull();
  });

  it('range par groupe dans l’ordre donné, les inconnus après', () => {
    const groups = groupTotals(
      [session(1, { activityId: 'b' }), session(2, { activityId: 'x' }), session(3, { activityId: 'a' }), session(4, { activityId: 'b' })],
      (s) => s.activityId, ['a', 'b', 'c']
    );
    expect(groups.map((g) => [g.key, g.totals.sessions])).toEqual([['a', 1], ['b', 2], ['x', 1]]);
  });
});

describe('metricSeries', () => {
  it('vitesse max : trie par date, suit le record établi et écarte les sessions sans vitesse', () => {
    const [serie] = metricSeries([
      session(at(2026, 3, 3), { maxSpeedMs: 7 }),
      session(at(2026, 3, 1), { maxSpeedMs: 5 }),
      session(at(2026, 3, 2), { maxSpeedMs: 4 }),
      session(at(2026, 3, 4), { maxSpeedMs: 0 }),
    ], statsMetric('vmax'));
    expect(serie.points.map((p) => [p.value, p.line, p.isRecord])).toEqual([[5, 5, true], [4, 5, false], [7, 7, true]]);
  });

  it('les autres données : une tendance sur les 5 dernières sessions', () => {
    const list = [1, 2, 3, 4, 5, 6, 7].map((d) => session(at(2026, 3, d), { distanceM: d * 1000 }));
    const [serie] = metricSeries(list, statsMetric('distance'));
    expect(serie.points.map((p) => p.line)).toEqual([1000, 1500, 2000, 2500, 3000, 4000, 5000]);
    expect(serie.points.every((p) => !p.isRecord)).toBe(true);
    // Une tendance d'une seule session : la valeur elle-même.
    expect(metricSeries(list, statsMetric('distance'), 1)[0].points.map((p) => p.line)).toEqual(list.map((s) => s.distanceM));
  });

  it('moyenne en action : distance sur temps en action, rien sans eux', () => {
    const [serie] = metricSeries([
      session(at(2026, 3, 1)),
      session(at(2026, 3, 2), { movingDistanceM: null }),
      session(at(2026, 3, 3), { movingTimeS: null }),
    ], statsMetric('moyenne'));
    expect(serie.points.map((p) => p.value)).toEqual([3]);
  });

  it('% de vol : sur foil seulement en voile, le temps des vols en surf, borné à 100', () => {
    const voile = { family: 'voile', treatment: 'voile' } as const;
    const [serie] = metricSeries([
      session(at(2026, 3, 1), { ...voile, foil: true, movingTimeS: 1800 }),
      session(at(2026, 3, 2), { ...voile, foil: false, movingTimeS: 1800 }),
      session(at(2026, 3, 3), { family: 'surf', treatment: 'surf', flightS: 900 }),
      session(at(2026, 3, 4), { family: 'surf', treatment: 'surf', flightS: null }),
      session(at(2026, 3, 5), { ...voile, foil: true, movingTimeS: 99_999 }),
    ], statsMetric('vol'));
    expect(serie.points.map((p) => p.value)).toEqual([50, 25, 100]);
  });

  it('% de vol : sur le temps en mouvement quand la fiche le porte (version 12), sur la durée sinon', () => {
    const voile = { family: 'voile', treatment: 'voile', foil: true } as const;
    const [serie] = metricSeries([
      session(at(2026, 3, 1), { ...voile, movingTimeS: 1200, inMotionS: 2000 }),
      session(at(2026, 3, 2), { ...voile, movingTimeS: 1200, inMotionS: null }),
    ], statsMetric('vol'));
    const values = serie.points.map((p) => p.value!);
    expect(values).toHaveLength(2);
    expect(values[0]).toBeCloseTo(60, 6);
    expect(values[1]).toBeCloseTo(100 / 3, 6);
  });

  it('% de manœuvres réussies : virements et empannages en deux séries', () => {
    const voile = { family: 'voile', treatment: 'voile' } as const;
    const series = metricSeries([
      session(at(2026, 3, 1), { ...voile, maneuverResults: { tackSuccess: 3, tackFail: 1, jibeSuccess: 0, jibeFail: 0 } }),
      session(at(2026, 3, 2), { ...voile, maneuverResults: { tackSuccess: 0, tackFail: 2, jibeSuccess: 1, jibeFail: 1 } }),
      session(at(2026, 3, 3), { ...voile, maneuverCount: 6 }),
    ], statsMetric('reussite'));
    expect(series.map((s) => s.key)).toEqual(['virements', 'empannages']);
    expect(series[0].points.map((p) => p.value)).toEqual([75, 0]);
    expect(series[1].points.map((p) => p.value)).toEqual([50]);
  });
});

describe('metricsOf', () => {
  const keys = (family: Parameters<typeof metricsOf>[0], list: StatSession[]) => metricsOf(family, list).map((m) => m.key);

  it('propose les données de la famille qui ont une valeur', () => {
    expect(keys('course', [session(at(2026, 3, 1), { elevationGainM: 80 })])).toEqual(['vmax', 'moyenne', 'duree', 'distance', 'denivele']);
    expect(keys('course', [session(at(2026, 3, 1))])).toEqual(['vmax', 'moyenne', 'duree', 'distance']);
    expect(keys('voile', [sailStatSession(at(2026, 3, 1))])).toEqual(['vmax', 'moyenne', 'duree', 'distance']);
    expect(keys('voile', [sailStatSession(at(2026, 3, 1), { foil: true, maneuverResults: { tackSuccess: 1, tackFail: 0, jibeSuccess: 0, jibeFail: 0 } })]))
      .toEqual(['vmax', 'moyenne', 'duree', 'distance', 'vol', 'reussite']);
    expect(keys('surf', [surfStatSession(at(2026, 3, 1))])).toEqual(['vmax', 'moyenne', 'duree', 'distance', 'vagues', 'vague']);
    expect(keys('surf', [surfStatSession(at(2026, 3, 1), { flightS: 600, longestFlightS: 120 })]))
      .toEqual(['vmax', 'moyenne', 'duree', 'distance', 'vol', 'vagues', 'vague', 'volMax']);
  });

  it('cadence moyenne : à pied, quand une session en a', () => {
    expect(keys('course', [session(at(2026, 3, 1), { cadenceSpm: 168 })])).toEqual(['vmax', 'moyenne', 'duree', 'distance', 'cadence']);
    expect(keys('fractionne', [session(at(2026, 3, 1), { family: 'fractionne', cadenceSpm: 176 })])).toContain('cadence');
    expect(keys('velo', [session(at(2026, 3, 1), { family: 'velo', treatment: 'velo', cadenceSpm: 80 })])).not.toContain('cadence');
    expect(metricSeries([session(at(2026, 3, 1), { cadenceSpm: 168 }), session(at(2026, 3, 2))], statsMetric('cadence'))[0].points).toHaveLength(1);
  });

  it('vue d\'ensemble : la durée seule ; rien sans session', () => {
    expect(keys(null, [session(at(2026, 3, 1))])).toEqual(['duree']);
    expect(keys('course', [])).toEqual([]);
  });
});

describe('regularity', () => {
  const now = at(2026, 9, 25, 18); // vendredi, semaine 39

  it('compte les semaines actives, la plus longue suite et la suite en cours', () => {
    // Semaines 30, 31, 32 actives, 33 vide, 34 active, puis rien jusqu'à la 38, active, et la 39 vide.
    const sessions = [at(2026, 7, 21), at(2026, 7, 28), at(2026, 7, 29), at(2026, 8, 4), at(2026, 8, 18), at(2026, 9, 15)].map((t) => session(t));
    const r = regularity(sessions, statsPeriodBounds('sixmois', now), now, ['course']);
    // De la semaine 30, celle de la plus vieille session, à la 39 : pas les six mois.
    expect(r.weeks).toBe(10);
    expect(r.activeWeeks).toBe(5);
    expect(r.longestStreak).toBe(3);
    // La semaine 39 n'est pas finie : la suite de la 38 tient toujours.
    expect(r.currentStreak).toBe(1);
    expect(r.weeksSinceLast).toBe(1);
    // Du mardi 21 juillet au vendredi 25 septembre compris : 67 jours, pas dix semaines pleines.
    expect(r.elapsedWeeks).toBeCloseTo(67 / 7, 9);
    expect(r.perWeek).toBeCloseTo(6 / (67 / 7), 9);
    expect(r.barUnit).toBe('semaine');
    expect(r.bars).toHaveLength(10);
    expect(r.bars[0].label).toBe('S30');
    expect(r.bars.find((b) => b.label === 'S31')?.count).toBe(2);
  });

  it('compte toute la période quand une session la précède', () => {
    const sessions = [at(2025, 1, 6), at(2026, 7, 21), at(2026, 9, 15)].map((t) => session(t));
    const r = regularity(sessions, statsPeriodBounds('sixmois', now), now, ['course']);
    expect(r.weeks).toBe(26);
    // Vingt-cinq semaines finies, et cinq jours de la vingt-sixième.
    expect(r.elapsedWeeks).toBeCloseTo(25 + 5 / 7, 9);
    expect(r.perWeek).toBeCloseTo(2 / (25 + 5 / 7), 9);
    expect(r.bars).toHaveLength(26);
  });

  it('part de la plus vieille session sur une année', () => {
    // Première session le lundi de la semaine 32 : 8 semaines comptées jusqu'à la 39, pas 52.
    const sessions = [at(2026, 8, 3), at(2026, 9, 21)].map((t) => session(t));
    const r = regularity(sessions, statsPeriodBounds('annee', now), now, ['course']);
    expect(r.weeks).toBe(8);
    expect(r.perWeek).toBeCloseTo(2 / (7 + 5 / 7), 9);
  });

  it('même moyenne quel que soit le jour où l’on regarde : 26 sorties en 30 jours, un lundi comme un jeudi', () => {
    // Le 30 novembre 2026 est un lundi, le 3 décembre un jeudi ; une vieille session, avant la période.
    for (const today of [at(2026, 11, 30, 18), at(2026, 12, 3, 18)]) {
      const day = new Date(today).getDate();
      const month = new Date(today).getMonth() + 1;
      const sessions = [session(at(2026, 6, 1)), ...Array.from({ length: 26 }, (_, k) => session(at(2026, month, day - k, 9)))];
      const r = regularity(sessions, statsPeriodBounds('trente', today), today, ['course']);
      expect(r.elapsedWeeks).toBeCloseTo(30 / 7, 9);
      expect(r.perWeek).toBeCloseTo(6.07, 2);
      // Les barres et les semaines actives restent en semaines du calendrier.
      expect(r.weeks).toBe(r.bars.length);
    }
  });

  it('activité commencée hier : sept jours au moins, pas une moyenne gonflée', () => {
    const r = regularity([session(at(2026, 9, 24)), session(at(2026, 9, 25, 8))], statsPeriodBounds('trente', now), now, ['course']);
    expect(r.elapsedWeeks).toBe(1);
    expect(r.perWeek).toBe(2);
  });

  it('jours comptés par le calendrier au passage à l’heure d’hiver, de 25 h', () => {
    // Heure d'hiver le 25 octobre 2026 : du 12 octobre au 8 novembre compris, 28 jours, à toute heure du jour.
    const sessions = [session(at(2026, 10, 12, 23)), session(at(2026, 11, 8, 0))];
    for (const h of [0, 1, 12, 23]) {
      const today = at(2026, 11, 8, h);
      expect(regularity(sessions, statsPeriodBounds('tout', today), today, []).elapsedWeeks).toBe(4);
    }
  });

  it('période finie : jusqu’à son dernier jour, pas jusqu’à aujourd’hui', () => {
    const sessions = [session(at(2026, 1, 5)), session(at(2026, 3, 2)), session(at(2026, 3, 9))];
    const r = regularity(sessions, { fromMs: at(2026, 3, 1, 0), toMs: at(2026, 3, 15, 0) }, now, []);
    expect(r.elapsedWeeks).toBe(2);
    expect(r.perWeek).toBe(1);
  });

  it('suit une suite à cheval sur deux années', () => {
    const sessions = [at(2025, 12, 22), at(2025, 12, 29), at(2026, 1, 5), at(2026, 1, 12)].map((t) => session(t));
    const r = regularity(sessions, statsPeriodBounds('tout', at(2026, 1, 14)), at(2026, 1, 14), []);
    expect(r.weeks).toBe(4);
    expect(r.longestStreak).toBe(4);
    expect(r.currentStreak).toBe(4);
    expect(r.weeksSinceLast).toBe(0);
  });

  it('compte juste les semaines au changement d’heure', () => {
    // Passage à l'heure d'été le 29 mars 2026 : les lundis restent des lundis.
    const sessions = [at(2026, 3, 23), at(2026, 3, 30), at(2026, 4, 6)].map((t) => session(t));
    const r = regularity(sessions, statsPeriodBounds('tout', at(2026, 4, 8)), at(2026, 4, 8), []);
    expect(r.weeks).toBe(3);
    expect(r.longestStreak).toBe(3);
    expect(r.bars.map((b) => b.label)).toEqual(['S13', 'S14', 'S15']);
  });

  it('passe aux barres par mois au-delà d’un an, depuis la première session', () => {
    const sessions = [at(2024, 6, 10), at(2025, 2, 3), at(2026, 9, 21)].map((t) => session(t, { activityId: 'velo' }));
    const r = regularity(sessions, statsPeriodBounds('tout', now), now, ['course', 'velo']);
    expect(r.barUnit).toBe('mois');
    // De juin 2024 à septembre 2026.
    expect(r.bars).toHaveLength(28);
    expect(r.bars.reduce((n, b) => n + b.count, 0)).toBe(3);
    expect(r.bars[0].stacks).toEqual([{ activityId: 'velo', count: 1 }]);
    expect(r.weeksSinceLast).toBe(0);
  });

  it('sans session : aucune semaine et rien depuis la dernière', () => {
    const r = regularity([], statsPeriodBounds('tout', now), now, []);
    expect(r).toMatchObject({ weeks: 0, elapsedWeeks: 0, activeWeeks: 0, perWeek: 0, longestStreak: 0, currentStreak: 0, weeksSinceLast: null, bars: [] });
  });
});

describe('records', () => {
  it('classe les meilleures sessions, la plus ancienne d’abord à égalité, sans celles qui n’ont pas la valeur', () => {
    const a = session(at(2026, 3, 1), { elevationGainM: 300 });
    const b = session(at(2026, 3, 2), { elevationGainM: 500 });
    const c = session(at(2026, 3, 3), { elevationGainM: 300 });
    const d = session(at(2026, 3, 4));
    expect(topSessions([d, c, b, a], 'denivele').map((e) => e.session)).toEqual([b, a, c]);
    expect(topSessions([a, b], 'denivele', 1).map((e) => e.value)).toEqual([500]);
  });

  it('propose les records de chaque famille', () => {
    expect(recordKindsOf('voile')).toContain('manoeuvres');
    expect(recordKindsOf('surf')).toEqual(expect.arrayContaining(['vague', 'vol']));
    expect(recordKindsOf('fractionne')).toContain('denivele');
    expect(recordKindsOf(null)).not.toContain('vitesse');
  });
});

describe('session datée du futur', () => {
  it('hors de la période courante, mais comptée sur « tout »', () => {
    const now = at(2026, 10, 27);
    const future = session(at(2026, 12, 25));
    const week = statsPeriodBounds('semaine', now);
    expect(inBounds(future.startMs, week)).toBe(false);
    expect(inBounds(session(at(2026, 10, 28)).startMs, week)).toBe(true);
    expect(inBounds(future.startMs, statsPeriodBounds('tout', now))).toBe(true);
    expect(statsTotals([future]).sessions).toBe(1);
  });
});

describe('dateTicks, fuseau', () => {
  it('les repères tombent sur des minuits locales (Paris) : lundis et débuts de mois', () => {
    const { ticks } = dateTicks(at(2026, 8, 1), at(2026, 8, 31));
    expect(ticks.every((t) => new Date(t).getHours() === 0 && new Date(t).getDay() === 1)).toBe(true);
    // 31 août 00:00 local = 30 août 22:00 UTC : un repère en UTC tomberait un dimanche.
    expect(ticks).toContain(new Date(2026, 7, 31).getTime());
  });
});

describe('dateTicks', () => {
  it('prend des jours sur une semaine', () => {
    const { ticks, unit } = dateTicks(at(2026, 3, 2, 0), at(2026, 3, 6, 0));
    expect(unit).toBe('jour');
    expect(ticks).toHaveLength(5);
  });

  it('prend des lundis sur un mois', () => {
    const { ticks, unit } = dateTicks(at(2026, 3, 1), at(2026, 3, 31));
    expect(unit).toBe('jour');
    expect(ticks.every((t) => new Date(t).getDay() === 1)).toBe(true);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });

  it('prend des débuts de mois sur une année, de trimestre ou d’année au-delà', () => {
    const year = dateTicks(at(2026, 1, 15), at(2026, 12, 15));
    expect(year.unit).toBe('mois');
    expect(year.ticks.every((t) => new Date(t).getDate() === 1)).toBe(true);
    const decade = dateTicks(at(2016, 5, 1), at(2026, 5, 1));
    expect(decade.unit).toBe('annee');
    expect(decade.ticks.every((t) => new Date(t).getMonth() === 0)).toBe(true);
  });

  it('sur dix ans, un repère tous les deux ans ; sur trois ans, tous les six mois', () => {
    const decade = dateTicks(at(2016, 5, 1), at(2026, 5, 1));
    expect(decade.ticks.map((t) => new Date(t).getFullYear())).toEqual([2018, 2020, 2022, 2024, 2026]);
    const three = dateTicks(at(2023, 2, 10), at(2026, 2, 10));
    expect(three.unit).toBe('mois');
    expect(three.ticks.map((t) => new Date(t).getMonth())).toEqual([6, 0, 6, 0, 6, 0]);
  });
});

describe('cardio', () => {
  const bounds = [100, 120, 140, 160, 180];
  // 10 min à 130 (Z2), 10 min à 170 (Z4).
  const hr = (avgBpm: number) => ({ avgBpm, maxBpm: 171, coveredS: 1200, histogram: { fromBpm: 130, seconds: [600, ...new Array(39).fill(0), 600] } });
  // TRIMP posé à la main, pour ne vérifier ici que les sommes : 60 par session à FC, 100 en vélo.
  const trimpOf: TrimpOf = (s) => (s.heartRate ? (s.activityId === 'velo' ? 100 : 60) : null);

  it('fait les totaux sur les seules sessions à FC', () => {
    const list = [session(at(2026, 10, 5), { heartRate: hr(150) }), session(at(2026, 10, 6), { heartRate: hr(130) }), session(at(2026, 10, 7))];
    const t = cardioTotals(list, () => bounds, trimpOf);
    expect(t.sessions).toBe(2);
    expect(t.coveredS).toBe(2400);
    expect(t.avgBpm).toBeCloseTo(140, 6);
    expect(t.maxBpm).toBe(171);
    expect(t.zoneTimesS).toEqual([0, 0, 1200, 0, 1200, 0]);
    expect(t.load).toBeCloseTo(120, 6);
    expect(cardioTotals(list, null, null)).toMatchObject({ zoneTimesS: null, load: null, sessions: 2 });
    // Sans zones mais avec une FC max (seuils saisis à part), la charge se compte quand même.
    expect(cardioTotals(list, null, trimpOf).load).toBeCloseTo(120, 6);
  });

  it("prend les zones et la charge de chaque session, décalées pour son activité", () => {
    const list = [session(at(2026, 10, 5), { heartRate: hr(150) }), session(at(2026, 10, 6), { heartRate: hr(150), activityId: 'velo' })];
    // Zones du vélo plus hautes : ses 130 tombent en Z1, ses 170 restent en Z4.
    const t = cardioTotals(list, (s) => (s.activityId === 'velo' ? [125, 140, 160, 165, 185] : bounds), trimpOf);
    expect(t.zoneTimesS).toEqual([0, 600, 600, 0, 1200, 0]);
    expect(t.load).toBeCloseTo(160, 6);
  });

  it('range la FC par session', () => {
    const list = [session(at(2026, 10, 5), { heartRate: hr(150) }), session(at(2026, 10, 14), { heartRate: hr(130) })];
    expect(heartRatePoints([...list].reverse()).map((p) => p.avgBpm)).toEqual([150, 130]);
  });
});

describe('muscu dans les statistiques (lot I du 25/10)', () => {
  it('compte en sessions et en durée, ni en temps ni en vitesse en action, ni en distance', () => {
    const run = session(at(2026, 3, 1));
    const muscu = session(at(2026, 3, 2), {
      family: 'fractionne', treatment: 'muscu', positions: false, distanceM: 0, movingDistanceM: null, maxSpeedMs: 0, movingTimeS: 1800,
    });
    const t = statsTotals([run, muscu]);
    expect(t.sessions).toBe(2);
    expect(t.durationS).toBe(7200);
    expect(t.movingTimeS).toBe(3000);
    expect(averageMovingSpeedMs(t)).toBeCloseTo(3, 6);
    expect(metricsOf('fractionne', [muscu]).map((m) => m.key)).toEqual(['duree']);
  });

  it('sans ceinture (lot 210) : comptée en nombre et en durée, absente des graphes de FC', () => {
    const record = {
      name: null,
      summary: { calcVersion: 19, startMs: at(2026, 3, 2), endMs: at(2026, 3, 2) + 2_700_000, distanceM: 0, movingTimeS: 2400, movingDistanceM: null, elevationGainM: null, maxSpeedMs: 0, pointCount: 2400, samplingS: 1 },
    } as unknown as SessionRecord;
    const activity: Activity = { id: 'muscu', name: 'Muscu', base: 'muscu', color: '#c25700' };
    const muscu = statSessionOf('m.json', record, activity);
    expect(muscu).toMatchObject({ heartRate: null, positions: false, treatment: 'muscu', family: 'fractionne' });
    const withHr = session(at(2026, 3, 1), { heartRate: { avgBpm: 140, maxBpm: 170, coveredS: 3000, histogram: { fromBpm: 140, seconds: [3000] } } });
    const t = statsTotals([withHr, muscu]);
    expect(t.sessions).toBe(2);
    expect(t.durationS).toBe(3600 + 2700);
    expect(heartRatePoints([withHr, muscu]).map((p) => p.file)).toEqual([withHr.file]);
    expect(cardioTotals([withHr, muscu], null, null).sessions).toBe(1);
  });
});

describe('weeklyDurations', () => {
  it('somme les durées par semaine du lundi, zéros compris, dans l ordre', () => {
    // Lundi 20/10/2025 et lundi 3/11/2025 : la semaine du 27/10 est vide.
    const weeks = weeklyDurations([
      session(at(2025, 11, 5), { endMs: at(2025, 11, 5) + 1_800_000 }),
      session(at(2025, 10, 20, 0), { endMs: at(2025, 10, 20, 0) + 3_600_000 }),
      session(at(2025, 10, 26, 23), { endMs: at(2025, 10, 26, 23) + 7_200_000 }),
    ]);
    expect(weeks.map((w) => w.weekStartMs)).toEqual([at(2025, 10, 20, 0), at(2025, 10, 27, 0), at(2025, 11, 3, 0)]);
    expect(weeks.map((w) => w.durationS)).toEqual([10_800, 0, 1800]);
  });
  it('pose le point au milieu de la semaine', () => {
    const [w] = weeklyDurations([session(at(2025, 10, 22))]);
    expect(w.midMs).toBe(at(2025, 10, 23, 12));
  });
  it('une sélection vide donne un tableau vide', () => {
    expect(weeklyDurations([])).toEqual([]);
  });
});

describe('filtre par matériel (lot 20)', () => {
  const groups: GearGroup[] = [
    { id: 'g-aile', name: 'Aile', items: [{ id: 'i-5', name: 'Duotone 5' }, { id: 'i-85', name: '85' }] },
    { id: 'g-mat', name: 'Mât', items: [{ id: 'm-85', name: ' 85 ' }, { id: 'm-75', name: '75 cm' }] },
  ];
  const items = gearFilterItems(groups);
  const item = (key: string) => items.find((it) => it.key === key)!;
  const choice = (groupId: string, groupName: string, itemId: string, itemName: string) => ({ groupId, groupName, itemId, itemName });

  it('statSessionOf porte le matériel choisi de la fiche, `null` sans notes', () => {
    const gear = [choice('g-aile', 'Aile', 'i-5', 'Duotone 5')];
    const record = {
      summary: { calcVersion: 2, startMs: 1000, endMs: 61_000, distanceM: 400, movingTimeS: 50, elevationGainM: 2, maxSpeedMs: 7, pointCount: 60, samplingS: 1 },
      notes: { gear },
    } as unknown as SessionRecord;
    const activity: Activity = { id: 'wing', name: 'Wing', base: 'wingfoil', color: '#004aad' };
    expect(statSessionOf('a.json', record, activity).gear).toEqual(gear);
    expect(statSessionOf('a.json', { ...record, notes: null }, activity).gear).toBeNull();
  });

  it('propose les pièces de tous les groupes, préfixées du groupe quand deux noms se ressemblent', () => {
    expect(items.map((it) => it.label)).toEqual(['Duotone 5', 'Aile · 85', 'Mât ·  85 ', '75 cm']);
    expect(items.map((it) => it.key)).toEqual(['i-5', 'i-85', 'm-85', 'm-75']);
    expect(gearFilterItems([])).toEqual([]);
  });

  it("retrouve une pièce par son identifiant, même renommée depuis", () => {
    const s = session(at(2026, 10, 1), { gear: [choice('g-aile', 'Aile', 'i-5', 'Duotone 5 m²')] });
    expect(matchesGear(s, item('i-5'), groups)).toBe(true);
    expect(matchesGear(s, item('m-75'), groups)).toBe(false);
  });

  it('retrouve par son nom une pièce retirée de la liste, dans le même groupe seulement', () => {
    // Pièce retirée puis recréée : son ancien identifiant n'est plus dans la liste.
    const removed = session(at(2026, 10, 2), { gear: [choice('g-mat', 'Mât', 'ancien', '75 CM ')] });
    expect(matchesGear(removed, item('m-75'), groups)).toBe(true);
    // Groupe recréé lui aussi : retrouvé par son nom.
    const regrouped = session(at(2026, 10, 3), { gear: [choice('g-ancien', 'mât', 'ancien', '75 cm')] });
    expect(matchesGear(regrouped, item('m-75'), groups)).toBe(true);
    // Même nom dans un autre groupe : pas retenu.
    const otherGroup = session(at(2026, 10, 4), { gear: [choice('g-aile', 'Aile', 'ancien', '85')] });
    expect(matchesGear(otherGroup, item('m-85'), groups)).toBe(false);
    expect(matchesGear(otherGroup, item('i-85'), groups)).toBe(true);
  });

  it("ne retrouve pas par le nom une pièce encore dans la liste sous un autre identifiant", () => {
    const s = session(at(2026, 10, 5), { gear: [choice('g-aile', 'Aile', 'i-85', '85')] });
    expect(matchesGear(s, item('m-85'), groups)).toBe(false);
  });

  it('écarte une session sans matériel', () => {
    expect(matchesGear(session(at(2026, 10, 6)), item('i-5'), groups)).toBe(false);
  });
});

describe('matériel croisé (lot 146)', () => {
  const groups: GearGroup[] = [
    { id: 'g-foil', name: 'Foil', items: [{ id: 'f-700', name: '700' }, { id: 'f-1000', name: '1000' }] },
    { id: 'g-aile', name: 'Aile', items: [{ id: 'a-5', name: '5 m²' }, { id: 'a-6', name: '6 m²' }] },
    { id: 'g-vide', name: 'Planche', items: [] },
    { id: 'g-mat', name: 'Mât', items: [{ id: 'm-85', name: '85' }] },
  ];
  const items = gearFilterItems(groups);
  const item = (key: string) => items.find((it) => it.key === key)!;
  const choice = (groupId: string, groupName: string, itemId: string, itemName: string) => ({ groupId, groupName, itemId, itemName });
  const s700x5 = session(at(2026, 10, 1), { gear: [choice('g-foil', 'Foil', 'f-700', '700'), choice('g-aile', 'Aile', 'a-5', '5 m²')] });
  const s700x6 = session(at(2026, 10, 2), { gear: [choice('g-foil', 'Foil', 'f-700', '700'), choice('g-aile', 'Aile', 'a-6', '6 m²')] });
  const s1000x5 = session(at(2026, 10, 3), { gear: [choice('g-foil', 'Foil', 'f-1000', '1000'), choice('g-aile', 'Aile', 'a-5', '5 m²')] });
  const sansMateriel = session(at(2026, 10, 4));

  it("lit et écrit le paramètre de l'adresse, une pièce par groupe, dans l'ordre des groupes", () => {
    const selection = readGearParam('g-aile:a-5,g-foil:f-700', items);
    expect(selection.map((it) => it.key)).toEqual(['f-700', 'a-5']);
    expect(gearParamOf(selection)).toBe('g-foil:f-700,g-aile:a-5');
    expect(readGearParam(gearParamOf(selection), items)).toEqual(selection);
    expect(gearParamOf([])).toBeNull();
    expect(readGearParam(null, items)).toEqual([]);
    expect(readGearParam('', items)).toEqual([]);
  });

  it("garde la première pièce d'un groupe, oublie une pièce inconnue ou hors de son groupe", () => {
    expect(readGearParam('g-foil:f-700,g-foil:f-1000', items).map((it) => it.key)).toEqual(['f-700']);
    expect(readGearParam('g-foil:inconnue,g-aile:a-6', items).map((it) => it.key)).toEqual(['a-6']);
    expect(readGearParam('g-aile:f-700', items)).toEqual([]);
  });

  it("relit l'ancienne forme à une pièce, rangée dans son groupe", () => {
    const selection = readGearParam('a-6', items);
    expect(selection).toEqual([item('a-6')]);
    expect(gearParamOf(selection)).toBe('g-aile:a-6');
  });

  it('encode un identifiant qui porte une virgule ou deux-points', () => {
    const odd = gearFilterItems([{ id: 'g:1', name: 'Foil', items: [{ id: 'p,1', name: '700' }] }]);
    const param = gearParamOf(odd);
    expect(param).toBe('g%3A1:p%2C1');
    expect(readGearParam(param, odd)).toEqual(odd);
  });

  it('choisit ou rend « Tous » dans un groupe, sans toucher aux autres', () => {
    const foil = withGearPick([], 'g-foil', item('f-1000'), items);
    const both = withGearPick(foil, 'g-aile', item('a-5'), items);
    expect(both.map((it) => it.key)).toEqual(['f-1000', 'a-5']);
    expect(withGearPick(both, 'g-foil', item('f-700'), items).map((it) => it.key)).toEqual(['f-700', 'a-5']);
    expect(withGearPick(both, 'g-foil', null, items).map((it) => it.key)).toEqual(['a-5']);
  });

  it('croise en ET : une session compte si elle porte chaque pièce choisie', () => {
    const all = [s700x5, s700x6, s1000x5, sansMateriel];
    const keep = (param: string) => all.filter((s) => matchesGearSelection(s, readGearParam(param, items), groups));
    expect(keep('g-foil:f-700,g-aile:a-5')).toEqual([s700x5]);
    expect(keep('g-foil:f-1000')).toEqual([s1000x5]);
    expect(keep('g-aile:a-5')).toEqual([s700x5, s1000x5]);
    expect(keep('')).toEqual(all);
  });

  it('rapproche par son nom une pièce inconnue de la liste, dans son groupe', () => {
    // Pièce gardée pour la session seule, sous un identifiant hors de la liste, au nom d'une pièce de la liste.
    const renamed = session(at(2026, 10, 5), { gear: [choice('g-foil', 'Foil', 'ailleurs', ' 700 '), choice('g-aile', 'aile', 'autre', '5 M²')] });
    expect(matchesGearSelection(renamed, readGearParam('g-foil:f-700,g-aile:a-5', items), groups)).toBe(true);
    expect(matchesGearSelection(renamed, readGearParam('g-aile:a-6', items), groups)).toBe(false);
  });

  it("une ligne par groupe dont une session porte une pièce, ou dont une pièce est choisie ; pas de groupe sans pièce", () => {
    const rows = gearFilterRows(items, [s700x5, s700x6, sansMateriel], [], groups);
    expect(rows.map((r) => [r.groupName, r.items.map((it) => it.itemName)])).toEqual([['Foil', ['700', '1000']], ['Aile', ['5 m²', '6 m²']]]);
    expect(gearFilterRows(items, [sansMateriel], [], groups)).toEqual([]);
    expect(gearFilterRows(items, [sansMateriel], [item('m-85')], groups).map((r) => r.groupId)).toEqual(['g-mat']);
  });

  it('résume une pièce choisie avec son groupe, sans le répéter', () => {
    expect(readGearParam('g-foil:f-700,g-aile:a-5', items).map(gearPickLabel).join(' · ')).toBe('Foil 700 · Aile 5 m²');
    const named = gearFilterItems([{ id: 'g', name: 'Foil', items: [{ id: 'p', name: 'foil 700' }] }]);
    expect(gearPickLabel(named[0])).toBe('foil 700');
  });
});

describe('matériel hors liste et fiches d’une ancienne liste (lot 240, d’après Gtracker)', () => {
  const groups: GearGroup[] = [
    { id: 'g-voile', name: 'Voile', items: [{ id: 'v-65', name: 'Gong puls 6.5' }, { id: 'v-45', name: 'Reedin 4.5' }] },
    { id: 'g-foil', name: 'Foil', items: [{ id: 'f-1085', name: 'Duotone glide 1085' }] },
  ];
  const choice = (groupId: string, groupName: string, itemId: string, itemName: string) => ({ groupId, groupName, itemId, itemName });
  // Fiches de l'ancienne liste : autres identifiants, mêmes noms de groupes.
  const ancienne = session(at(2026, 10, 1), { gear: [choice('old-voile', 'Voile', 'old-65', 'Gong plus 6.5'), choice('old-foil', 'Foil', 'old-1085', 'Glide v1 1085')] });
  const reedin = session(at(2026, 10, 2), { gear: [choice('old-voile', 'Voile', 'old-45', 'Reedin 4,5')] });
  const planche = session(at(2026, 10, 3), { gear: [choice('old-p', 'Planche', 'old-95', 'Fanatic 95')] });
  const actuelle = session(at(2026, 10, 13), { gear: [choice('g-voile', 'Voile', 'v-65', 'Gong puls 6.5'), choice('g-foil', 'Foil', 'f-1085', 'Duotone glide 1085')] });
  // Deux choix « Foil » dans une même fiche : celui de la liste gagne, qu'il vienne après l'ancien ou avant lui.
  const deuxFoils = session(at(2026, 10, 9), { gear: [choice('old-foil', 'Foil', 'old-1085', 'Glide v1 1085'), choice('g-foil', 'Foil', 'f-1085', 'Duotone glide 1085')] });
  const quatreChoix = session(at(2026, 10, 10), { gear: [...actuelle.gear!, ...ancienne.gear!] });
  const all = [ancienne, reedin, planche, actuelle, deuxFoils, quatreChoix];
  const items = gearFilterItems(groups, all);
  const item = (key: string) => items.find((it) => it.key === key)!;

  it('propose les pièces hors liste dans leur groupe, puis les groupes inconnus à leur nom', () => {
    expect(items.map((it) => [it.groupId, it.key, it.label])).toEqual([
      ['g-voile', 'v-65', 'Gong puls 6.5'],
      ['g-voile', 'v-45', 'Reedin 4.5'],
      ['g-voile', 'nom:gong plus 6.5', 'Gong plus 6.5 (hors liste)'],
      ['g-foil', 'f-1085', 'Duotone glide 1085'],
      ['g-foil', 'nom:glide v1 1085', 'Glide v1 1085 (hors liste)'],
      ['nom:planche', 'nom:fanatic 95', 'Fanatic 95 (hors liste)'],
    ]);
    expect(gearItemName(item('nom:glide v1 1085'))).toBe('Glide v1 1085 (hors liste)');
    expect(gearItemName(item('f-1085'))).toBe('Duotone glide 1085');
  });

  it("compte la session d'une ancienne liste par le nom ; une pièce renommée reste hors liste", () => {
    expect(matchesGear(reedin, item('v-45'), groups)).toBe(true);
    expect(matchesGear(ancienne, item('v-65'), groups)).toBe(false);
    expect(matchesGear(ancienne, item('nom:gong plus 6.5'), groups)).toBe(true);
    expect(matchesGear(actuelle, item('nom:gong plus 6.5'), groups)).toBe(false);
    expect(matchesGear(planche, item('nom:fanatic 95'), groups)).toBe(true);
    expect(all.filter((s) => matchesGearSelection(s, [item('v-45')], groups))).toEqual([reedin]);
  });

  it('compte le choix de la liste d’un groupe porté deux fois, dans les deux ordres', () => {
    for (const s of [deuxFoils, quatreChoix]) {
      expect(matchesGear(s, item('f-1085'), groups)).toBe(true);
      expect(matchesGear(s, item('nom:glide v1 1085'), groups)).toBe(false);
    }
    expect(matchesGear(quatreChoix, item('v-65'), groups)).toBe(true);
    expect(matchesGear(quatreChoix, item('nom:gong plus 6.5'), groups)).toBe(false);
    expect(all.filter((s) => matchesGearSelection(s, [item('f-1085')], groups))).toEqual([actuelle, deuxFoils, quatreChoix]);
    expect(all.filter((s) => matchesGearSelection(s, [item('v-65'), item('f-1085')], groups))).toEqual([actuelle, quatreChoix]);
    // Seule, la fiche à quatre choix ne fait apparaître aucune pièce hors liste.
    expect(gearFilterItems(groups, [quatreChoix]).filter((it) => it.unlisted)).toEqual([]);
  });

  it("relit dans l'adresse la clé stable d'une pièce hors liste", () => {
    const param = gearParamOf([item('nom:gong plus 6.5'), item('nom:fanatic 95')]);
    expect(param).toBe('g-voile:nom%3Agong%20plus%206.5,nom%3Aplanche:nom%3Afanatic%2095');
    expect(readGearParam(param, items)).toEqual([item('nom:gong plus 6.5'), item('nom:fanatic 95')]);
    // Même clé quand les pièces sont recalculées sur d'autres sessions qui la portent.
    expect(readGearParam(param, gearFilterItems(groups, [ancienne, planche])).map((it) => it.key)).toEqual(['nom:gong plus 6.5', 'nom:fanatic 95']);
    // Clé tirée du nom normalisé : une autre saisie du même nom la retrouve.
    const autreSaisie = session(at(2026, 10, 4), { gear: [choice('old-p2', ' planche ', 'old-96', 'FANATIC  95')] });
    expect(readGearParam(param, gearFilterItems(groups, [autreSaisie])).map((it) => it.key)).toEqual(['nom:fanatic 95']);
  });

  it('montre les groupes hors liste au filtre et résume la pièce avec « (hors liste) »', () => {
    expect(gearFilterRows(items, [planche], [], groups).map((r) => r.groupName)).toEqual(['Planche']);
    expect(gearPickLabel(item('nom:gong plus 6.5'))).toBe('Voile Gong plus 6.5 (hors liste)');
    expect(gearFilterItems(groups)).toHaveLength(3);
  });
});

describe('groupByActivity', () => {
  /** Copie gelée du regroupement recopié dans StatisticsPage avant le lot 64. */
  const frozen = <T extends { activityId: string }>(items: readonly T[]): [string, T[]][] => {
    const byActivity = new Map<string, T[]>();
    for (const p of items) {
      const list = byActivity.get(p.activityId);
      if (list) list.push(p);
      else byActivity.set(p.activityId, [p]);
    }
    return [...byActivity.entries()];
  };
  const rows = [
    { activityId: 'b', n: 1 }, { activityId: 'a', n: 2 }, { activityId: 'b', n: 3 }, { activityId: 'c', n: 4 }, { activityId: 'a', n: 5 },
  ];

  it("range par activité dans l'ordre d'apparition, sans toucher à l'ordre des éléments", () => {
    expect(groupByActivity(rows)).toEqual([
      ['b', [rows[0], rows[2]]],
      ['a', [rows[1], rows[4]]],
      ['c', [rows[3]]],
    ]);
  });
  it("reprend l'ancien regroupement, liste vide comprise", () => {
    expect(groupByActivity(rows)).toEqual(frozen(rows));
    expect(groupByActivity([])).toEqual(frozen([]));
  });
});

describe('choix de la fenêtre « Sélection » (lot 251)', () => {
  const base: StatsChoice = { family: 'voile', activityId: 'wing', period: 'annee', gear: 'g:p' };

  it('rien de changé : aucun pas dans l’historique', () => {
    expect(statsChoiceChange(base, { ...base })).toBe('aucun');
  });
  it('la période seule remplace l’adresse', () => {
    expect(statsChoiceChange(base, { ...base, period: 'tout' })).toBe('periode');
  });
  it('famille, activité ou matériel s’empilent, période changée ou non', () => {
    expect(statsChoiceChange(base, { ...base, family: 'surf', activityId: null, gear: null })).toBe('niveau');
    expect(statsChoiceChange(base, { ...base, activityId: 'kite', gear: null })).toBe('niveau');
    expect(statsChoiceChange(base, { ...base, gear: null })).toBe('niveau');
    expect(statsChoiceChange(base, { ...base, gear: 'g:q', period: 'tout' })).toBe('niveau');
  });
  it('ce que l’adresse ne garde pas ne compte pas : activité sans famille, matériel sans activité, vide', () => {
    expect(normalizeStatsChoice({ family: null, activityId: 'wing', period: 'tout', gear: 'g:p' }))
      .toEqual({ family: null, activityId: null, period: 'tout', gear: null });
    expect(normalizeStatsChoice({ family: 'voile', activityId: null, period: 'semaine', gear: 'g:p' }))
      .toEqual({ family: 'voile', activityId: null, period: 'semaine', gear: null });
    expect(statsChoiceChange({ family: null, activityId: null, period: 'tout', gear: null }, { family: null, activityId: 'wing', period: 'tout', gear: 'g:p' })).toBe('aucun');
    expect(statsChoiceChange({ ...base, activityId: null, gear: null }, { ...base, activityId: '', gear: 'g:p' })).toBe('aucun');
    expect(statsChoiceChange({ ...base, gear: null }, { ...base, gear: '' })).toBe('aucun');
  });
});
