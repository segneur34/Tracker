import { describe, expect, it } from 'vitest';
import { MARCHE_ACTIVITY } from '../core/activities';
import { parseGpx } from '../core/gpxParser';
import { computeKinematics } from '../core/kinematics';
import { buildCumulativeTrack, segmentDistanceM } from '../core/sessionStats';
import { MAX_FIT_RECORDS } from '../core/fitParser';
import {
  FIT_BASE, FIT_MESG, buildFitActivity, fitTime, fitWriter, semicircles, watchTimersField, type FitActivitySpec, type FitPointSpec,
  type FitSessionDeveloperSpec,
} from '../test/fit.fixture';
import { fitToGpx, isFitActivity } from './fitToGpx';
import { guessSport } from './naming';
import { MAX_LISTED_FILE_BYTES } from './reconcile';
import { intervalsWithin } from './sessionEdits';
import { watchDistanceOf, watchIntervalsOf } from './watchTraces';

const T0 = Date.UTC(2026, 9, 10, 10, 0, 0);

/** Point à la seconde `s` d'une trace rectiligne à vitesse fixe, position et mesures comprises. */
const point = (s: number, speedMs = 3): FitPointSpec => ({
  timeMs: T0 + s * 1000, lat: 43.5 + (s * speedMs) / 111_195, lon: 3.9, altitudeM: 12.4, speedMs, hr: 150, cadence: 85, distanceM: 999_000 + s,
});

const seconds = (n: number, step = 1): FitPointSpec[] => Array.from({ length: n }, (_, k) => point(k * step));

const gpxOf = (bytes: Uint8Array): string => {
  const out = fitToGpx(bytes);
  if (out.kind !== 'session') throw new Error(`pas de session : ${out.kind}`);
  return out.gpx;
};

describe('du FIT au GPX, relu par parseGpx', () => {
  it('positions, heure, altitude, vitesse, FC et cadence font l\'aller-retour', () => {
    const parsed = parseGpx(gpxOf(buildFitActivity({ points: seconds(3) })));
    expect(parsed.rawPoints).toHaveLength(3);
    expect(parsed.hasDeviceSpeed).toBe(true);
    expect(parsed.timedPoints).toEqual([]);
    const [p] = parsed.rawPoints;
    expect(p.lat).toBeCloseTo(43.5, 6);
    expect(p.lon).toBeCloseTo(3.9, 6);
    expect(p.rawTimeMs).toBe(T0);
    expect(p.ele).toBe(12.4);
    expect(p.speedMs).toBe(3);
    expect(p.hr).toBe(150);
  });

  it('cadence : le FIT donne des foulées, `buildGpx` divise des pas par 2, le GPX porte les foulées du FIT', () => {
    const parsed = parseGpx(gpxOf(buildFitActivity({ points: [point(0), { ...point(1), cadence: 171 }, { ...point(2), cadence: 85, fractionalCadence: 64 }] })));
    expect(parsed.rawPoints.map((p) => p.cadence)).toEqual([85, 171, 86]);
  });

  it('un point sans mesure n\'écrit pas sa mesure', () => {
    const parsed = parseGpx(gpxOf(buildFitActivity({ points: [{ timeMs: T0, lat: 43.5, lon: 3.9 }, { timeMs: T0 + 1000, lat: 43.5001, lon: 3.9 }] })));
    expect(parsed.hasDeviceSpeed).toBe(false);
    expect(parsed.rawPoints[0]).toMatchObject({ hr: undefined, cadence: undefined, speedMs: undefined, ele: undefined });
  });

  it('la distance de la montre est gardée à part : celle de la session reste l\'intégrale de la vitesse (règle 6)', () => {
    const gpx = gpxOf(buildFitActivity({ points: seconds(11) }));
    expect(watchDistanceOf(gpx)).toBe(999_010);
    const { cumDist } = buildCumulativeTrack(computeKinematics(parseGpx(gpx).rawPoints));
    // 10 s à 3 m/s, et non la distance de 999 km que le fichier annonce.
    expect(cumDist[cumDist.length - 1]).toBeCloseTo(30, 0);
  });

  it('écarte les points sans position, comme dans un GPX', () => {
    const { lat: _lat, lon: _lon, ...noFix } = point(1);
    const parsed = parseGpx(gpxOf(buildFitActivity({ points: [point(0), noFix, point(2)] })));
    expect(parsed.rawPoints.map((p) => p.rawTimeMs)).toEqual([T0, T0 + 2000]);
    expect(parsed.timedPoints).toEqual([]);
  });

  it('nomme la session comme un enregistrement', () => {
    const { trackName } = parseGpx(gpxOf(buildFitActivity({ points: seconds(2), sessionSports: [2] })));
    expect(trackName).toMatch(/^Vélo.*, 10\/10\/2026 \d\d:00$/);
    const unknown = parseGpx(gpxOf(buildFitActivity({ points: seconds(2), sessionSports: [0] })));
    expect(unknown.trackName).toMatch(/^Session, 10\/10\/2026 \d\d:00$/);
  });
});

describe('distance de la montre (lot 296)', () => {
  /** Point à la seconde `s`, à la distance cumulée donnée, avec ou sans position. */
  const far = (s: number, distanceM?: number, located = true): FitPointSpec => ({ timeMs: T0 + s * 1000, ...(located ? { lat: 43.5 + s * 1e-5, lon: 3.9 } : {}), distanceM });
  const at = (s: number): number => T0 + s * 1000;
  const distanceOf = (spec: FitActivitySpec, cut = 0): number | null => {
    const bytes = buildFitActivity(spec);
    return watchDistanceOf(gpxOf(cut > 0 ? bytes.subarray(0, bytes.length - cut) : bytes));
  };

  it('celle du message `session` ; invalide, la dernière des points ; sans l\'une ni l\'autre, le GPX d\'avant à l\'octet', () => {
    const points = [far(0, 0), far(1, 3), far(2, 6.5)];
    expect(distanceOf({ points, sessions: [{ sport: 1, startMs: at(0), distanceM: 5240.06 }] })).toBe(5240.06);
    expect(distanceOf({ points, sessions: [{ sport: 1, distanceM: 5240.06 }] })).toBe(5240.06);
    expect(distanceOf({ points, sessions: [{ sport: 1, startMs: at(0) }] })).toBe(6.5);
    expect(distanceOf({ points, sessionSports: [] })).toBe(6.5);
    const bare = points.map((p) => ({ ...p, distanceM: undefined }));
    const without = gpxOf(buildFitActivity({ points: bare }));
    expect(watchDistanceOf(without)).toBeNull();
    expect(without).not.toContain('tracker:');
    // La ligne ajoutée est la seule différence.
    const kept = gpxOf(buildFitActivity({ points })).split('\n').filter((line) => !line.includes('watchDistanceM')).join('\n');
    expect(kept).toBe(without);
  });

  it('FIT coupé avant son message `session` : la dernière distance des points lus', () => {
    const points = Array.from({ length: 20 }, (_, s) => far(s, s * 3));
    const distance = distanceOf({ points }, 60);
    expect(distance).toBeGreaterThan(40);
    expect(distance).toBeLessThanOrEqual(57);
  });

  it('plusieurs sessions : la somme de celles que la trace porte, pas de celles sans position', () => {
    // Natation en bassin sans position, puis vélo : la montre repart de zéro à chaque sport.
    const swim = [far(0, 0, false), far(5, 40, false), far(10, 100, false)];
    const bike = [far(10, 0), far(15, 60), far(20, 120)];
    const sessions = [{ sport: 5, startMs: at(0), endMs: at(10), distanceM: 100 }, { sport: 2, startMs: at(10), endMs: at(20), distanceM: 120 }];
    expect(distanceOf({ points: [...swim, ...bike], sessions })).toBe(120);
    // Dans l'autre ordre : le dernier point du vélo tombe à la seconde où la natation commence.
    const after = [far(20, 0, false), far(30, 100, false)];
    expect(distanceOf({ points: [...bike, ...after], sessions: [{ sport: 2, startMs: at(10), distanceM: 120 }, { sport: 5, startMs: at(20), distanceM: 100 }] })).toBe(120);
    // Vélo puis course, les deux dans la trace, sessions écrites dans le désordre.
    const run = [far(21, 0), far(30, 30)];
    const both = [{ sport: 1, startMs: at(21), distanceM: 30.5 }, { sport: 2, startMs: at(10), distanceM: 120.25 }];
    expect(distanceOf({ points: [...bike, ...run], sessions: both })).toBe(150.75);
  });

  it('plusieurs sessions dont on ne sait pas laquelle, ou l\'une sans distance : aucune, jamais une fausse', () => {
    const points = [far(0, 0), far(10, 50), far(11, 51), far(20, 90)];
    expect(distanceOf({ points, sessions: [{ sport: 2, distanceM: 50 }, { sport: 1, distanceM: 40 }] })).toBeNull();
    expect(distanceOf({ points, sessions: [{ sport: 2, startMs: at(0), distanceM: 50 }, { sport: 1, startMs: at(11) }] })).toBeNull();
  });
});

describe('pauses de la minuterie', () => {
  const stop = T0 + 10_000;
  const restart = T0 + 70_000;
  const around: FitPointSpec[] = [...seconds(11), ...Array.from({ length: 11 }, (_, k) => point(70 + k))];

  it('une pause sépare deux `<trkseg>`, relus en reprise', () => {
    const gpx = gpxOf(buildFitActivity({ points: around, timer: [[T0, true], [stop, false], [restart, true]] }));
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    const { rawPoints } = parseGpx(gpx);
    expect(rawPoints).toHaveLength(22);
    const resumes = rawPoints.filter((p) => p.segmentStart);
    expect(resumes).toHaveLength(1);
    expect(resumes[0].rawTimeMs).toBe(restart);
    // Rien n'est parcouru pendant la pause de 60 s.
    expect(segmentDistanceM(computeKinematics(rawPoints), 11)).toBe(0);
  });

  it('un point relevé pendant la pause n\'est pas gardé, ceux de l\'arrêt et du départ le sont', () => {
    const during = [point(30), point(40)];
    const points = [...around.slice(0, 11), ...during, ...around.slice(11)];
    const { rawPoints } = parseGpx(gpxOf(buildFitActivity({ points, timer: [[stop, false], [restart, true]] })));
    expect(rawPoints.map((p) => p.rawTimeMs)).toContain(stop);
    expect(rawPoints.map((p) => p.rawTimeMs)).toContain(restart);
    expect(rawPoints.map((p) => p.rawTimeMs)).not.toContain(T0 + 30_000);
    expect(rawPoints).toHaveLength(22);
  });

  it('sans minuterie, ou seulement démarrée, un seul segment', () => {
    expect(gpxOf(buildFitActivity({ points: seconds(5) })).match(/<trkseg>/g)).toHaveLength(1);
    expect(gpxOf(buildFitActivity({ points: seconds(5), timer: [[T0, true]] })).match(/<trkseg>/g)).toHaveLength(1);
  });

  it('un arrêt final sans reprise ne coupe rien de plus', () => {
    const gpx = gpxOf(buildFitActivity({ points: seconds(5), timer: [[T0, true], [T0 + 4000, false]] }));
    expect(gpx.match(/<trkseg>/g)).toHaveLength(1);
    expect(parseGpx(gpx).rawPoints).toHaveLength(5);
  });

  it('une minuterie arrêtée d\'un bout à l\'autre ne perd pas la trace', () => {
    const { rawPoints } = parseGpx(gpxOf(buildFitActivity({ points: [point(5), point(6), point(7)], timer: [[T0, false]] })));
    expect(rawPoints).toHaveLength(3);
  });

  it('même résultat à 1 Hz et à intervalles variables (règles 2 et 10)', () => {
    const timer: [number, boolean][] = [[T0, true], [T0 + 60_000, false], [T0 + 120_000, true]];
    const every = (times: number[]) => parseGpx(gpxOf(buildFitActivity({ points: times.map((s) => point(s)), timer })));
    const dense = every([...Array.from({ length: 61 }, (_, k) => k), ...Array.from({ length: 61 }, (_, k) => 120 + k)]);
    // Enregistrement « intelligent » : un point de temps en temps, jusqu'à 17 s d'écart.
    const sparse = every([0, 1, 2, 19, 25, 41, 58, 60, 120, 122, 137, 150, 166, 180]);
    const shape = (points: typeof dense.rawPoints) => {
      const resumes = points.filter((p) => p.segmentStart).map((p) => p.rawTimeMs);
      let meters = 0;
      for (let k = 1; k < points.length; k++) {
        meters += points[k].segmentStart ? 0 : ((points[k].rawTimeMs! - points[k - 1].rawTimeMs!) / 1000) * (points[k].speedMs ?? 0);
      }
      return { resumes, first: points[0].rawTimeMs, last: points[points.length - 1].rawTimeMs, meters };
    };
    expect(shape(sparse.rawPoints)).toStrictEqual(shape(dense.rawPoints));
    expect(shape(dense.rawPoints).meters).toBe(360);
  });
});

describe('sport écrit dans le GPX', () => {
  const typeOf = (sessionSports: number[], sportMessage?: number) =>
    parseGpx(gpxOf(buildFitActivity({ points: seconds(2), sessionSports, sportMessage }))).trackType;

  it('le numéro du profil FIT devient un nom lu par `guessSport`', () => {
    const cases: [number, string][] = [[1, 'running'], [2, 'cycling'], [21, 'cycling'], [32, 'bateau'], [38, 'surf'], [43, 'windsurf'], [44, 'kite']];
    for (const [code, sport] of cases) expect(guessSport(typeOf([code]))).toBe(sport);
  });

  it('un sport connu du FIT mais sans calcul ici garde son nom et reste à classer', () => {
    expect(typeOf([15])).toBe('rowing');
    expect(guessSport('rowing')).toBeNull();
    for (const code of [5, 39, 40, 23]) expect(guessSport(typeOf([code]))).toBeNull();
  });

  it('profils natifs de Garmin (lot 295) : marche et randonnée à pied, sous « Marche » ; paddle, kayak, canoë en surf', () => {
    const conversion = (code: number) => {
      const out = fitToGpx(buildFitActivity({ points: seconds(2), sessionSports: [code] }));
      if (out.kind !== 'session') throw new Error(out.kind);
      return { sport: guessSport(parseGpx(out.gpx).trackType), activityId: out.activityId };
    };
    expect(conversion(11)).toEqual({ sport: 'running', activityId: MARCHE_ACTIVITY.id });
    expect(conversion(17)).toEqual({ sport: 'running', activityId: MARCHE_ACTIVITY.id });
    expect(conversion(16)).toEqual({ sport: 'running', activityId: null });
    expect(conversion(1)).toEqual({ sport: 'running', activityId: null });
    for (const code of [19, 37, 41, 88]) expect(conversion(code)).toEqual({ sport: 'surf', activityId: null });
    expect(typeOf([37])).toBe('stand_up_paddleboarding');
  });

  it('début et fin : instants du premier et du dernier point gardés, pause comprise', () => {
    const timer: [number, boolean][] = [[T0, true], [T0 + 10_000, false], [T0 + 20_000, true]];
    const out = fitToGpx(buildFitActivity({ points: [0, 5, 10, 15, 20, 30].map((s) => point(s)), timer }));
    if (out.kind !== 'session') throw new Error(out.kind);
    expect([out.startMs, out.endMs]).toEqual([T0, T0 + 30_000]);
  });

  it('générique, inconnu, ou sans sport : pas de `<type>`, session à classer', () => {
    expect(typeOf([0])).toBeUndefined();
    expect(typeOf([200])).toBeUndefined();
    expect(typeOf([])).toBeUndefined();
    expect(typeOf([18])).toBeUndefined();
  });

  it('sans session, le sport du message `sport`', () => {
    expect(typeOf([], 1)).toBe('running');
  });

  it('multisport : une seule session, typée si un seul sport hors transitions, à classer sinon', () => {
    expect(typeOf([1, 3, 1])).toBe('running');
    expect(typeOf([5, 3, 2, 3, 1])).toBeUndefined();
  });
});

describe('FIT refusés', () => {
  it('sans aucune position (tapis, salle) : refusé, en clair', () => {
    const out = fitToGpx(buildFitActivity({ points: [{ timeMs: T0, hr: 120 }, { timeMs: T0 + 1000, hr: 121 }] }));
    expect(out).toStrictEqual({ kind: 'refused', reason: 'aucune position dans ce fichier (tapis, salle) : pas de trace à ranger' });
  });

  it('coupé : garde les points lus ; coupé avant le premier : refusé', () => {
    const whole = buildFitActivity({ points: seconds(4) });
    expect(parseGpx(gpxOf(whole.subarray(0, whole.length - 30))).rawPoints.length).toBeGreaterThan(0);
    const cut = fitToGpx(whole.subarray(0, 20));
    expect(cut).toStrictEqual({ kind: 'refused', reason: 'fichier coupé avant le premier point' });
  });

  it('type différent d\'une activité : ni session ni erreur', () => {
    expect(fitToGpx(buildFitActivity({ points: seconds(2), fileType: 2 }))).toStrictEqual({ kind: 'not-activity' });
  });

  it('signature fausse ou fichier vide : une erreur en clair', () => {
    expect(() => fitToGpx(new Uint8Array())).toThrow('fichier vide');
    expect(() => fitToGpx(new TextEncoder().encode('pas un FIT du tout'))).toThrow("ce n'est pas un fichier FIT");
  });

  it('`isFitActivity` : vrai pour une activité, ou un FIT sans type lisible', () => {
    expect(isFitActivity(buildFitActivity({ points: seconds(2) }))).toBe(true);
    expect(isFitActivity(buildFitActivity({ points: seconds(2), fileType: 6 }))).toBe(false);
    expect(isFitActivity(new TextEncoder().encode('pas un FIT du tout'))).toBe(false);
  });
});

describe('plafond de points d’un FIT (lot 239)', () => {
  it('au-delà de `maxRecords`, refusé avec sa raison, sans GPX', () => {
    expect(fitToGpx(buildFitActivity({ points: seconds(10) }), { maxRecords: 9 })).toEqual({
      kind: 'refused', reason: 'trop de points pour une seule session : fichier refusé',
    });
    expect(fitToGpx(buildFitActivity({ points: seconds(10) }), { maxRecords: 10 }).kind).toBe('session');
  });

  it(`au plafond (${MAX_FIT_RECORDS} points, tous les champs, cadence comprise), le GPX produit tient dans les 30 Mo d’une session`, () => {
    // Chaque valeur à sa plus longue écriture : longitude à trois chiffres et signe, sept décimales, altitude
    // négative, vitesse au millième, FC et cadence à trois chiffres.
    const longest = Array.from({ length: MAX_FIT_RECORDS }, (_, s): FitPointSpec => ({
      timeMs: T0 + s * 1000, lat: -43.5123457 - s * 1.3e-6, lon: -123.4567891 + s * 1.7e-6, altitudeM: -123.4, speedMs: 12.345, hr: 188, cadence: 199, fractionalCadence: 127,
    }));
    const bytes = new TextEncoder().encode(gpxOf(buildFitActivity({ points: longest }))).length;
    expect(bytes).toBeLessThanOrEqual(MAX_LISTED_FILE_BYTES);
  }, 30_000);

  it('un (0, 0) de tête n’entre pas dans le GPX d’une trace à vraies positions', () => {
    const points = [{ ...point(0), lat: 0, lon: 0 }, ...seconds(4).slice(1)];
    const parsed = parseGpx(gpxOf(buildFitActivity({ points })));
    expect(parsed.rawPoints.map((p) => p.lat !== 0 || p.lon !== 0)).toEqual([true, true, true]);
  });
});

describe('FIT de la montre (lot 247)', () => {
  const convert = (sessionDeveloper: { name: string; num: number; value: number }[], sport = 43) => {
    const out = fitToGpx(buildFitActivity({ points: seconds(3), sessionSports: [sport], sessionDeveloper }));
    if (out.kind !== 'session') throw new Error(out.kind);
    return { watch: out.watch, type: parseGpx(out.gpx).trackType, startMs: out.startMs };
  };
  const act = (value: number) => ({ name: 'activite', num: 0, value });

  it('wing (code 1, sport 43 planche à voile) : rangé en wingfoil, vent 240° tel quel', () => {
    const { watch, type, startMs } = convert([act(1), { name: 'vent', num: 1, value: 240 }]);
    expect(guessSport(type)).toBe('wingfoil');
    expect(watch).toEqual({ sport: 'wingfoil', activityId: null, windDeg: 240, waveDirectionDeg: null });
    expect(startMs).toBe(T0);
  });

  it('surf (code 4) : vagues d\'où elles viennent 240° → sens vers lequel elles vont 60°', () => {
    expect(convert([act(4), { name: 'vagues', num: 2, value: 240 }], 38).watch)
      .toEqual({ sport: 'surf', activityId: null, windDeg: null, waveDirectionDeg: 60 });
  });

  it('pumping (7) en surf sans activité imposée ; surf foil (8) sur « Surf foil » ; kite (2) et planche (3)', () => {
    expect(convert([act(7)], 38).watch).toEqual({ sport: 'surf', activityId: null, windDeg: null, waveDirectionDeg: null });
    expect(convert([act(8), { name: 'vagues', num: 2, value: 90 }], 38).watch)
      .toEqual({ sport: 'surf', activityId: 'a-surf-foil', windDeg: null, waveDirectionDeg: 270 });
    expect(convert([act(2)]).watch?.sport).toBe('kite');
    expect(convert([act(3)]).watch?.sport).toBe('windsurf');
  });

  it('les cinq familles : chacune à sa place, vent de la voile et vagues du surf gardés, rien à terre', () => {
    // La montre écrit les trois champs à chaque fois, et le sport de Garmin de la famille (32 voile, 1 course, 2 vélo, 38 surf).
    const family = (code: number, sport: number) =>
      convert([act(code), { name: 'vent', num: 1, value: 300 }, { name: 'vagues', num: 2, value: 200 }], sport);
    const expected: [number, number, NonNullable<ReturnType<typeof convert>['watch']>][] = [
      [9, 32, { sport: 'wingfoil', activityId: null, windDeg: 300, waveDirectionDeg: null }],
      [20, 1, { sport: 'running', activityId: null, windDeg: null, waveDirectionDeg: null }],
      [40, 2, { sport: 'cycling', activityId: null, windDeg: null, waveDirectionDeg: null }],
      [60, 38, { sport: 'surf', activityId: null, windDeg: null, waveDirectionDeg: 20 }],
      [80, 1, { sport: 'run-intervals', activityId: null, windDeg: null, waveDirectionDeg: null }],
    ];
    for (const [code, sport, watch] of expected) {
      const got = family(code, sport);
      expect(got.watch, `code ${code}`).toEqual(watch);
      expect(guessSport(got.type), `code ${code}`).toBe(watch.sport);
    }
    expect(convert([act(9), { name: 'vent', num: 1, value: 65535 }], 32).watch?.windDeg).toBeNull();
    expect(convert([act(60), { name: 'vagues', num: 2, value: 65535 }], 38).watch?.waveDirectionDeg).toBeNull();
    // Une activité à venir, dans la plage d'une famille, n'est pas devinée.
    for (const code of [0, 11, 21, 41, 61, 82, 99]) expect(convert([act(code)], 1).watch, `code ${code}`).toBeNull();
  });

  it('direction inconnue (65535), code inconnu, sans champ : rien de la montre, le sport du FIT décide', () => {
    expect(convert([act(1), { name: 'vent', num: 1, value: 65535 }]).watch?.windDeg).toBeNull();
    const unknown = convert([act(42)]);
    expect(unknown.watch).toBeNull();
    expect(guessSport(unknown.type)).toBe('windsurf');
    expect(convert([]).watch).toBeNull();
  });
});

describe('répétitions du timer de la montre (élément 355)', () => {
  const RUN = { name: 'activite', num: 0, value: 20 };
  /** Une trace de 120 s : `hz` points par seconde, ou un toutes les 1/hz secondes (le FIT date à la seconde). */
  const convert = (sessionDeveloper: FitSessionDeveloperSpec[], hz = 1) => {
    const points = Array.from({ length: 120 * hz + 1 }, (_, k) => ({ ...point(Math.floor(k / hz)), lat: 43.5 + ((k / hz) * 3) / 111_195 }));
    const out = fitToGpx(buildFitActivity({ points, sessionSports: [1], sessionDeveloper }));
    if (out.kind !== 'session') throw new Error(out.kind);
    return out;
  };
  const lap = (kind: 'travail' | 'repos', rep: number, fromS: number, toS: number) => ({ kind, rep, startMs: T0 + fromS * 1000, endMs: T0 + toS * 1000, block: 0 });

  it('rendues et écrites dans le GPX, les mêmes à 1 point toutes les 4 s, à 1 Hz et à 5 Hz ; la trace n\'en dépend pas', () => {
    // Parti 5 s avant la trace ; « Passer » après 10 s du second travail (3 + 30 + 20 + 10 s).
    const timers = watchTimersField(T0 - 5000, [3, 30, 20], [[2, 63_000]]);
    const rest = [lap('repos', 1, 28, 48), lap('travail', 2, 48, 58), lap('repos', 2, 58, 78), lap('travail', 3, 78, 108)];
    const workout = { reps: 3, workS: 30, restS: 20 };
    for (const hz of [0.25, 1, 5]) {
      const out = convert([RUN, timers], hz);
      const { intervals, gpx } = out;
      // Entières : la trace du téléphone peut avoir commencé avant. La fiche de la montre les borne à la sienne.
      expect(intervals, `${hz} Hz`).toEqual([{ workout, laps: [lap('travail', 1, -2, 28), ...rest] }]);
      expect(intervalsWithin(intervals, out)).toEqual([{ workout, laps: [lap('travail', 1, 0, 28), ...rest] }]);
      expect(watchIntervalsOf(gpx)).toEqual(intervals);
      const plain = convert([RUN], hz);
      expect(plain.intervals).toEqual([]);
      expect(plain.gpx).not.toContain('tracker:intervals');
      expect(parseGpx(gpx)).toStrictEqual(parseGpx(plain.gpx));
    }
  });

  it('arrêtées à la fin de la session de la montre, même après son dernier point ; un timer fini avant la trace, ou parti après, n\'y laisse rien', () => {
    const late = watchTimersField(T0 + 100_000, [3, 30, 20]);
    expect(convert([RUN, late]).intervals[0].laps).toEqual([lap('travail', 1, 103, 120)]);
    const lost = fitToGpx(buildFitActivity({ points: seconds(121), sessions: [{ sport: 1, startMs: T0, endMs: T0 + 130_000 }], sessionDeveloper: [RUN, late] }));
    expect(lost).toMatchObject({ endMs: T0 + 120_000, intervals: [{ laps: [lap('travail', 1, 103, 130)] }] });
    const early = convert([RUN, watchTimersField(T0 - 500_000, [3, 30, 20])]);
    expect(intervalsWithin(early.intervals, early)).toEqual([]);
    expect(convert([RUN, watchTimersField(T0 + 500_000, [3, 30, 20])]).intervals).toEqual([]);
  });

  it('journal d\'une version inconnue ou abîmé : la session se convertit comme sans lui', () => {
    const plain = convert([RUN]);
    const words = watchTimersField(T0, [3, 30, 20]).value as number[];
    for (const value of [[2, ...words.slice(1)], words.slice(0, 7), words.map(() => 0xffff), words.map((_, k) => (k * 7919) % 65536)]) {
      expect(convert([RUN, { name: 'timers', num: 8, value }])).toEqual(plain);
    }
  });

  it('une autre application au champ du même nom, un profil natif, des tours automatiques : rien, au caractère près', () => {
    const native = convert([]);
    expect(native.intervals).toEqual([]);
    expect(convert([watchTimersField(T0, [3, 30, 20])])).toEqual(native);
    // Deux tours de la montre (message 19) ajoutés à la même course.
    const course = (laps: boolean): Uint8Array => {
      const writer = fitWriter()
        .define(0, FIT_MESG.fileId, [{ num: 0, base: FIT_BASE.enum }]).message(0, [4])
        .define(1, FIT_MESG.record, [{ num: 253, base: FIT_BASE.uint32 }, { num: 0, base: FIT_BASE.sint32 }, { num: 1, base: FIT_BASE.sint32 }]);
      if (laps) writer.define(2, FIT_MESG.lap, [{ num: 253, base: FIT_BASE.uint32 }, { num: 2, base: FIT_BASE.uint32 }, { num: 24, base: FIT_BASE.enum }]);
      for (let s = 0; s <= 60; s++) {
        writer.message(1, [fitTime(T0 + s * 1000), semicircles(43.5 + (s * 3) / 111_195), semicircles(3.9)]);
        if (laps && s % 30 === 29) writer.message(2, [fitTime(T0 + s * 1000), fitTime(T0 + (s - 29) * 1000), 2]);
      }
      return writer.define(3, FIT_MESG.session, [{ num: 253, base: FIT_BASE.uint32 }, { num: 5, base: FIT_BASE.enum }]).message(3, [fitTime(T0 + 60_000), 1]).bytes();
    };
    expect(fitToGpx(course(true))).toEqual(fitToGpx(course(false)));
    expect(fitToGpx(course(true))).toMatchObject({ kind: 'session', intervals: [] });
  });
});
