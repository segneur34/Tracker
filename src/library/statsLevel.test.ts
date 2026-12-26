import { describe, expect, it } from 'vitest';
import { statSession } from '../test/record.fixture';
import { LEVEL_RULES, levelPlainText, rankOnScale } from './sportLevel';
import { VO2MAX_EDVARDSEN_2013, VO2MAX_FRIEND_2022, type Vo2maxTable } from '../running/vo2maxNorms';
import { hillyRun } from '../test/track.fixture';
import { summarizeSession } from './summary';
import { bestOf, cyclingLevel, formeForAge, levelProfileOf, runningLevel, vo2TestsOf, vo2maxEstimate } from './statsLevel';
import { danielsSpeedMs } from '../core/aerobicCost';
import { shortDate } from '../core/calendar';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

describe('onglet « niveau » des statistiques (lot 146)', () => {
  const man = levelProfileOf({ sex: 'm', birthYear: 1986, weightKg: 70 })!;

  it('lit le sexe et l’année de naissance, rien sans l’un d’eux', () => {
    expect(man).toEqual({ sex: 'h', birthYear: 1986, weightKg: 70, hrMax: null, hrRest: null });
    expect(levelProfileOf({ sex: 'f', birthYear: 1990, weightKg: null, hrMax: 190, hrRest: 50 }))
      .toEqual({ sex: 'f', birthYear: 1990, weightKg: null, hrMax: 190, hrRest: 50 });
    expect(levelProfileOf({ sex: null, birthYear: 1986, weightKg: 70 })).toBeNull();
    expect(levelProfileOf({ sex: 'm', birthYear: null, weightKg: 70 })).toBeNull();
  });

  it('garde le meilleur temps de la période, le plus ancien à égalité ; la plus haute puissance', () => {
    const a = statSession(at(2026, 9, 1), { bests: { d5kmS: 1500, d10kmS: 3100 } });
    const b = statSession(at(2026, 9, 2), { bests: { d5kmS: 1450 } });
    const c = statSession(at(2026, 9, 3), { bests: { d5kmS: 1450, p20minW: 220 } });
    const d = statSession(at(2026, 9, 4), { bests: { p20minW: 230 } });
    expect(bestOf([a, b, c, d], 'd5kmS')).toEqual({ session: b, value: 1450 });
    expect(bestOf([a, b, c, d], 'd10kmS')?.session).toBe(a);
    expect(bestOf([a, b, c, d], 'p20minW')?.value).toBe(230);
    expect(bestOf([statSession(at(2026, 9, 5))], 'd5kmS')).toBeNull();
  });

  it('à pied : la référence de l’âge l’année de la session', () => {
    // 40 ans en 2026 : 10 km en 41 min, 66,8 % ; 5 km en 19 min 57 s.
    const run10 = statSession(at(2026, 10, 12), { bests: { d10kmS: 2460 } });
    const run5 = statSession(at(2026, 10, 4), { bests: { d5kmS: 1197 } });
    const level = runningLevel([run10, run5], man);
    expect(level.d10km?.percent).toBeCloseTo(66.8, 1);
    expect(level.d10km?.classLabel).toBe('niveau local');
    expect(level.d10km?.session).toBe(run10);
    expect(level.d5km?.percent).toBeCloseTo((812 / 1197) * 100, 6);
    // Une course d'il y a dix ans : l'âge de cette année-là.
    const old = runningLevel([statSession(at(2016, 10, 12), { bests: { d10kmS: 2460 } })], man);
    expect(old.d10km?.percent).toBeCloseTo((1584 / 2460) * 100, 6);
    expect(runningLevel([], man)).toEqual({ d5km: null, d10km: null });
  });

  it('à vélo : 95 % des meilleurs 20 min sur le poids de l’estimation, puis le barème ; sans poids, pas de niveau', () => {
    const ride = statSession(at(2026, 10, 4), { bests: { p20minW: 212, powerRiderKg: 72 } });
    const level = cyclingLevel([ride], man);
    expect(level.best).toEqual({ session: ride, watts: 212 });
    expect(level.wkg).toBeCloseTo((212 * 0.95) / 72, 9);
    expect(level.levelLabel).toBe('entraîné');
    const noWeight = cyclingLevel([statSession(at(2026, 10, 4), { bests: { p20minW: 212 } })], { ...man, weightKg: null });
    expect(noWeight.wkg).toBeNull();
    expect(noWeight.levelLabel).toBeNull();
    expect(cyclingLevel([], man)).toEqual({ best: null, wkg: null, levelLabel: null });
  });
});

describe('formeForAge : sources « course » et « vélo » de la note de niveau (lot 230)', () => {
  const NOW = new Date(2026, 10, 26, 12).getTime();
  const daysAgo = (d: number) => new Date(2026, 10, 26 - d, 8).getTime();

  it('coureur de 28 ans, 5 km en 20 min ramené au plat : VO2max 56,1 (coût de l’ACSM), rang 77 parmi les Européens de 20 à 29 ans (Edvardsen seule : Rapp compte moins de 100 personnes à cet âge)', () => {
    const man28 = levelProfileOf({ sex: 'm', birthYear: 1998, weightKg: 70 })!;
    const run = statSession(daysAgo(40), { bests: { d5kmS: 1300, d5kmFlatS: 1200 } });
    const [source, ...rest] = formeForAge([run], man28, NOW);
    expect(rest).toEqual([]);
    expect(source).toMatchObject({ kind: 'course', atMs: run.startMs, file: run.file });
    // 250 m/min : coût de l'ACSM, 53,5, tenu à 95,3 % sur 20 min.
    expect(source.scale!.value).toBeCloseTo(56.14, 2);
    // Edvardsen, hommes de 20 à 29 ans : 55,1 au 75e, 64,4 au 95e ; 56,14 en est au 77,2e.
    expect(source.points).toBeCloseTo(75 + ((source.scale!.value - 55.1) / (64.4 - 55.1)) * 20, 6);
    expect(source.points).toBeCloseTo(77.24, 1);
    expect(source.text.filter((c) => c.strong).map((c) => c.text)).toEqual(['VO2max estimée 56', 'mieux que 77 %']);
    expect(levelPlainText(source.text)).toMatch(/^VO2max estimée 56 d'après 5 km en 20 min 00 ramené au plat le .+ ; FC max et FC de repos à renseigner dans Réglages › Pratiquant pour la lire d'après la FC, mieux que 77 % des Européens de 20 à 29 ans$/);
    // Une femme : « Européennes », et FRIEND dit « Américains ».
    const woman28 = levelProfileOf({ sex: 'f', birthYear: 1998, weightKg: 60 })!;
    expect(levelPlainText(formeForAge([run], woman28, NOW)[0].text)).toMatch(/ des Européennes de 20 à 29 ans$/);
    const [friend] = formeForAge([run], man28, NOW, LEVEL_RULES, undefined, undefined, [], VO2MAX_FRIEND_2022);
    expect(levelPlainText(friend.text)).toMatch(/ des Américains de 20 à 29 ans$/);
    expect(source.origin).toMatch(/^D'après 5 km en 20 min 00 ramené au plat le .+ ; FC max et FC de repos à renseigner/);
  });

  it('vélo, homme de 35 ans, 3,0 W/kg au seuil : VO2max 11 × 3 / 0,75 + 7 = 51, rang 79 (table européenne ; 71 avec Edvardsen seule)', () => {
    const man35 = levelProfileOf({ sex: 'm', birthYear: 1991, weightKg: 80 })!;
    const ride = statSession(daysAgo(10), { family: 'velo', treatment: 'velo', activityId: 'velo', bests: { p20minW: (3 * 70) / 0.95, powerRiderKg: 70 } });
    const [source] = formeForAge([ride], man35, NOW);
    expect(source.kind).toBe('velo');
    // Table européenne, hommes de 30 à 39 ans : 49,6 au 75e, 57,6 au 95e.
    expect(source.points).toBeCloseTo(75 + ((51 - 49.6) / (57.6 - 49.6)) * 20, 6);
    expect(source.text.filter((c) => c.strong).map((c) => c.text)).toEqual(['3,0 W/kg', 'VO2max estimée 51', 'mieux que 79 %']);
    expect(levelPlainText(source.text)).toMatch(/3,0 W\/kg au seuil, VO2max estimée 51 \(approximatif\), mieux que 79 % des Européens de 30 à 39 ans$/);
    expect(source.origin).toMatch(/^Sortie vélo du .+, 3,0 W\/kg au seuil/);
  });

  it('FRIEND reste une table possible : le même coureur y est au 82e rang', () => {
    const man28 = levelProfileOf({ sex: 'm', birthYear: 1998, weightKg: 70 })!;
    const run = statSession(daysAgo(40), { bests: { d5kmFlatS: 1200 } });
    const [source] = formeForAge([run], man28, NOW, LEVEL_RULES, undefined, undefined, [], VO2MAX_FRIEND_2022);
    // 52,6 au 75e, 62,1 au 95e.
    expect(source.points).toBeCloseTo(75 + ((source.scale!.value - 52.6) / (62.1 - 52.6)) * 20, 6);
    expect(source.points).toBeCloseTo(82.5, 0);
    expect(source.scale).toMatchObject({ table: 'FRIEND 2022' });
  });

  it("fenêtre de 365 jours ; marche et fractionné à vélo écartés ; sans poids, pas de vélo", () => {
    const man28 = levelProfileOf({ sex: 'm', birthYear: 1998, weightKg: null })!;
    const old = statSession(daysAgo(365), { bests: { d5kmFlatS: 1100 } });
    const walk = statSession(daysAgo(5), { activityId: 'marche', bests: { d5kmFlatS: 3000 } });
    const bikeIntervals = statSession(daysAgo(5), { family: 'fractionne', treatment: 'velo', bests: { t6minFlatM: 1800 } });
    const ride = statSession(daysAgo(10), { family: 'velo', treatment: 'velo', bests: { p20minW: 250 } });
    expect(formeForAge([old, walk, bikeIntervals, ride], man28, NOW, LEVEL_RULES, (s) => s.activityId !== 'marche')).toEqual([]);
    // Fractionné à pied (Q79, 01/12) : ses meilleures 6 min comptent.
    const runIntervals = statSession(daysAgo(5), { family: 'fractionne', treatment: 'course', bests: { t6minFlatM: 1500 } });
    expect(formeForAge([runIntervals], man28, NOW)).toMatchObject([{ kind: 'course', file: runIntervals.file }]);
    expect(formeForAge([statSession(daysAgo(364), { bests: { d5kmFlatS: 1100 } })], man28, NOW)).toHaveLength(1);
    // Une allure de marche (1,6 km en 20 min, 700 m en 6 min, 5 km en 1 h ramenés au plat) n'est pas un effort de course.
    expect(formeForAge([statSession(daysAgo(5), { bests: { t20minFlatM: 1600, t6minFlatM: 700, d5kmFlatS: 3600 } })], man28, NOW)).toEqual([]);
    expect(formeForAge([statSession(daysAgo(5), { bests: { t20minFlatM: 2400 } })], man28, NOW)).toHaveLength(1);
    // Le meilleur 5 km tel quel ne compte plus : seul l'effort ramené au plat.
    expect(formeForAge([statSession(daysAgo(10), { bests: { d5kmS: 1100 } })], man28, NOW)).toEqual([]);
  });

  it('barre « % de la population » (lot 258b) : la VO2max, son rang et les repères de sa décennie, cohérents avec les points', () => {
    const man28 = levelProfileOf({ sex: 'm', birthYear: 1998, weightKg: 70 })!;
    const run = statSession(daysAgo(40), { bests: { d5kmFlatS: 1200 } });
    const ride = statSession(daysAgo(10), { family: 'velo', treatment: 'velo', activityId: 'velo', bests: { p20minW: (3 * 70) / 0.95, powerRiderKg: 70 } });
    const sources = formeForAge([run, ride], man28, NOW);
    expect(sources.map((s) => s.kind)).toEqual(['course', 'velo']);
    for (const source of sources) {
      const scale = source.scale!;
      expect(scale).toMatchObject({
        unit: 'ml/kg/min', lowerIsBetter: false, sex: 'h', fromAge: 20, toAge: 29, people: 'Européens', groupText: 'Européens de 20 à 29 ans', table: 'Europe (Edvardsen 2013 + Rapp 2018)',
        reference: 'adultes norvégiens tirés au sort et salariés allemands (Edvardsen 2013, Rapp 2018)', position: 'within',
      });
      expect(scale.betterThan).toBeCloseTo(source.points, 9);
      expect(scale.percentile).toBeCloseTo(source.points, 9);
      expect(rankOnScale(scale.refs, scale.value)?.percentile).toBeCloseTo(scale.percentile, 9);
      expect(scale.refs).toEqual([5, 25, 50, 75, 95].map((percentile, k) => ({ percentile, value: [32.8, 42.1, 48.6, 55.1, 64.4][k] })));
    }
    expect(sources[1].scale!.value).toBeCloseTo(51, 9);
  });

  it('la table de VO2max est un paramètre : une table plus exigeante donne un rang plus bas (Q82)', () => {
    const man28 = levelProfileOf({ sex: 'm', birthYear: 1998, weightKg: 70 })!;
    const run = statSession(daysAgo(40), { bests: { d5kmFlatS: 1200 } });
    const higher: Vo2maxTable = {
      name: 'Table d\'essai',
      reference: 'essai',
      people: { h: 'Terriens', f: 'Terriennes' },
      percentiles: VO2MAX_EDVARDSEN_2013.percentiles,
      norms: { h: VO2MAX_EDVARDSEN_2013.norms.h.map((b) => ({ ...b, values: b.values.map((v) => v + 5) })), f: VO2MAX_EDVARDSEN_2013.norms.f },
    };
    const [usual] = formeForAge([run], man28, NOW);
    expect(usual.scale).toMatchObject({ table: 'Europe (Edvardsen 2013 + Rapp 2018)' });
    const [other] = formeForAge([run], man28, NOW, LEVEL_RULES, undefined, undefined, [], higher);
    expect(other.points).toBeLessThan(usual.points);
    expect(other.scale).toMatchObject({ table: 'Table d\'essai', reference: 'essai', groupText: 'Terriens de 20 à 29 ans', value: usual.scale!.value });
    expect(other.scale!.refs[2].value).toBeCloseTo(53.6, 9);
  });
});

describe('vo2maxEstimate : test, puis FC et vitesse, puis effort ramené au plat (lot 263)', () => {
  const NOW = new Date(2026, 10, 29, 12).getTime();
  const daysAgo = (d: number, hour = 8) => new Date(2026, 10, 29 - d, hour).getTime();
  /** Le coureur de l'étude : homme de 31 ans, 96 kg, FC max 189, FC de repos 45. */
  const runner = levelProfileOf({ sex: 'm', birthYear: 1995, weightKg: 96, hrMax: 189, hrRest: 45 })!;
  const noHr = { ...runner, hrMax: null, hrRest: null };
  /** Cases d'une sortie : 20 min à FC 150 (74,7 % de la réserve) au coût rangé donné (Daniels). */
  const steady = (cost: number) => ({ bins: [[150, cost, 1200]] as [number, number, number][] });
  /** VO2max lue d'un coût rangé : la vitesse qu'il dit, au coût de l'ACSM (0,2 par m/min). */
  const vo2At = (cost: number) => 3.5 + (0.2 * 60 * danielsSpeedMs(cost)) / ((152.5 - 45) / 144);

  it('un test des 120 derniers jours prime ; plus vieux, il ne compte plus', () => {
    const run = statSession(daysAgo(3), { aerobic: steady(27), bests: { d5kmFlatS: 1500 } });
    const testRun = statSession(daysAgo(30));
    const fromTest = vo2maxEstimate([run], runner, NOW, undefined, [{ session: testRun, vo2: 42 }])!;
    expect(fromTest).toMatchObject({ vo2: 42, source: 'test', session: testRun, note: null });
    expect(fromTest.text).toMatch(/^d'après le test du /);
    const stale = vo2maxEstimate([run], runner, NOW, undefined, [{ session: statSession(daysAgo(120)), vo2: 42 }])!;
    expect(stale.source).toBe('fc');
  });

  it('test de VO2max des fiches (263b) : le plus récent prime 120 jours, plus au 121e ; la preuve dit le test et l’effort', () => {
    const run = statSession(daysAgo(3), { aerobic: steady(27), bests: { d5kmFlatS: 1500 } });
    const half = { vo2: 52.5, name: 'demi-Cooper', distanceM: 1500, effortS: 360, hilly: false };
    const test = statSession(daysAgo(119), { family: 'fractionne', vo2Test: half });
    const older = statSession(daysAgo(200), { family: 'fractionne', vo2Test: { ...half, vo2: 60 } });
    const interrupted = statSession(daysAgo(1), { family: 'fractionne' });
    const sessions = [run, test, older, interrupted];
    expect(vo2TestsOf(sessions).map((t) => t.vo2)).toEqual([52.5, 60]);
    const estimate = vo2maxEstimate(sessions, runner, NOW, undefined, vo2TestsOf(sessions))!;
    expect(estimate).toMatchObject({ vo2: 52.5, source: 'test', session: test });
    expect(estimate.text).toBe(`d'après le test demi-Cooper du ${shortDate(test.startMs)}, 1500 m en 6 min`);
    const day121 = statSession(daysAgo(120), { family: 'fractionne', vo2Test: half });
    expect(vo2maxEstimate([run, day121], runner, NOW, undefined, vo2TestsOf([run, day121]))!.source).toBe('fc');
    const hilly = statSession(daysAgo(5), { family: 'fractionne', vo2Test: { ...half, name: 'Cooper', distanceM: 2400, effortS: 720, hilly: true } });
    expect(vo2maxEstimate([hilly], runner, NOW, undefined, vo2TestsOf([hilly]))!.text)
      .toBe(`d'après le test Cooper du ${shortDate(hilly.startMs)}, 2400 m en 12 min (terrain vallonné, résultat moins sûr)`);
    expect(formeForAge([run, test], runner, NOW, undefined, undefined, undefined, vo2TestsOf([run, test]))[0].text.map((c) => c.text).join('')).toMatch(/^VO2max estimée 53 d'après le test demi-Cooper/);
  });

  it('FC et vitesse : la médiane des 3 meilleures sorties des 90 derniers jours, la séance du milieu', () => {
    const sessions = [24, 26, 27, 28, 30].map((cost, k) => statSession(daysAgo(10 + k), { aerobic: steady(cost) }));
    const old = statSession(daysAgo(90), { aerobic: steady(40) });
    const estimate = vo2maxEstimate([...sessions, old], runner, NOW)!;
    expect(estimate.source).toBe('fc');
    // Meilleures : 30, 28, 27 ; médiane 28.
    expect(estimate.vo2).toBeCloseTo(vo2At(28), 6);
    expect(estimate.session).toBe(sessions[3]);
    expect(estimate.text).toMatch(/^d'après la FC et la vitesse, pente comprise \(médiane des 3 meilleures sorties des 90 derniers jours, dont celle du .+\)$/);
    expect(estimate.standing.band).toMatchObject({ fromAge: 30, toAge: 39 });
    // Une seule sortie : la sienne.
    expect(vo2maxEstimate([sessions[0]], runner, NOW)!.vo2).toBeCloseTo(vo2At(24), 6);
  });

  it('sans FC max ni FC de repos, ou sans assez de minutes : l’effort ramené au plat, et il le dit', () => {
    const run = statSession(daysAgo(3), { aerobic: steady(27), bests: { d5kmFlatS: 1684, t6minFlatM: 1300 } });
    const flat = vo2maxEstimate([run], noHr, NOW)!;
    expect(flat.source).toBe('plat');
    expect(flat.note).toMatch(/^FC max et FC de repos à renseigner/);
    // 1 300 m en 6 min (≈ 43,8, le fractionné de l’étude) vaut mieux que 5 km en 28 min 04 (≈ 41,9) : le plus haut des deux.
    expect(flat.text).toMatch(/^d'après 1,30 km en 6 min ramenés au plat le /);
    expect(flat.vo2).toBeCloseTo(43.8, 1);
    const tooShort = statSession(daysAgo(3), { aerobic: { bins: [[150, 27, 240]] }, bests: { d5kmFlatS: 1684 } });
    const fallback = vo2maxEstimate([tooShort], runner, NOW)!;
    expect(fallback.source).toBe('plat');
    expect(fallback.vo2).toBeCloseTo(41.9, 1);
    expect(fallback.note).toMatch(/^pas assez de minutes d'allure régulière avec la FC/);
    expect(vo2maxEstimate([statSession(daysAgo(3))], runner, NOW)).toBeNull();
  });

  it('à pied seulement, fractionné à pied compris (Q79) ; la marche écartée par formeForAge', () => {
    const bike = statSession(daysAgo(3), { family: 'velo', treatment: 'velo', aerobic: steady(30) });
    expect(vo2maxEstimate([bike], runner, NOW)).toBeNull();
    const bikeIntervals = statSession(daysAgo(3), { family: 'fractionne', treatment: 'velo', aerobic: steady(30) });
    expect(vo2maxEstimate([bikeIntervals], runner, NOW)).toBeNull();
    const runIntervals = statSession(daysAgo(3), { family: 'fractionne', treatment: 'course', aerobic: steady(30) });
    expect(vo2maxEstimate([runIntervals], runner, NOW)).toMatchObject({ source: 'fc', session: runIntervals });
    const walk = statSession(daysAgo(3), { activityId: 'marche', aerobic: steady(30) });
    expect(formeForAge([walk], runner, NOW, LEVEL_RULES, (s) => s.activityId !== 'marche')).toEqual([]);
  });

  it('le coureur de l’étude, trois sorties vallonnées à FC 140 à 160 : VO2max entre 45 et 49', () => {
    // FC de chaque tronçon posée d'après une VO2max de 35,5 à l'échelle de Daniels (réserve cardiaque, Swain) ; à celle de
    // l'ACSM, prise depuis le lot 342 et proche du test guidé, les mêmes sorties donnent 47.
    const outings: [number, number, number, number][][] = [
      [[600, 2.6, 0, 148], [600, 1.95, 0.06, 152], [600, 3.4, -0.05, 147], [600, 1.5, 0.1, 141], [600, 2.75, 0, 157]],
      [[900, 2.5, 0.02, 150], [600, 1.7, 0.08, 146], [900, 2.8, -0.02, 143], [600, 2.2, 0.04, 155]],
      [[1200, 2.45, 0, 141], [600, 1.8, 0.1, 158], [900, 3.2, -0.04, 145]],
    ];
    const sessions = outings.map((segments, k) => {
      const startMs = daysAgo(5 + 7 * k);
      const summary = summarizeSession(hillyRun(segments, 1, startMs), 'running')!;
      return statSession(startMs, { aerobic: summary.aerobic ?? null, bests: summary.bests ?? null });
    });
    const estimate = vo2maxEstimate(sessions, runner, NOW)!;
    expect(estimate.source).toBe('fc');
    expect(estimate.vo2).toBeGreaterThanOrEqual(45);
    expect(estimate.vo2).toBeLessThanOrEqual(49);
    // Sans FC au profil : l'effort ramené au plat.
    const flat = vo2maxEstimate(sessions, noHr, NOW)!;
    expect(flat.source).toBe('plat');
    expect(flat.vo2).toBeGreaterThan(28);
  });
});
