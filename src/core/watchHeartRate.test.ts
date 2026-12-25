import { describe, expect, it } from 'vitest';
import { rawPointTimeMs } from './kinematics';
import type { RawTrackPoint } from './types';
import {
  WATCH_HEART_RULES, chooseWatchHeart, decodeWatchHeartRate, encodeWatchHeartRate, heartRateCoverage, readHeartDevice, readHrSource, readWatchHeartRate,
  watchHeartShare, watchOriginOf, withWatchHeartRate, type HeartSample,
} from './watchHeartRate';

const T0 = Date.UTC(2026, 11, 13, 13, 0, 0);
const GAP_S = 10;

const point = (s: number, hr?: number, segmentStart?: true): RawTrackPoint => ({
  lat: 43.5 + s * 1e-5, lon: 3.9, time: new Date(T0 + s * 1000).toISOString(), ...(hr !== undefined ? { hr } : {}), ...(segmentStart ? { segmentStart } : {}),
});
/** Points du téléphone de `from` à `to` secondes, à `hz` par seconde ; `hr` : la FC de la ceinture à cette seconde. */
const phone = (from: number, to: number, hz = 1, hr: (s: number) => number | undefined = () => undefined): RawTrackPoint[] =>
  Array.from({ length: (to - from) * hz + 1 }, (_, i) => point(from + i / hz, hr(from + i / hz)));
const watch = (from: number, to: number, stepS = 1, hr: (s: number) => number = (s) => 120 + (s % 7)): HeartSample[] =>
  Array.from({ length: Math.floor((to - from) / stepS) + 1 }, (_, i) => ({ timeMs: T0 + (from + i * stepS) * 1000, hr: hr(from + i * stepS) }));
const trace = (samples: HeartSample[]) => ({ startMs: samples[0].timeMs, endMs: samples[samples.length - 1].timeMs, samples });

describe('mesures de la montre dans la fiche', () => {
  it('rendues à la seconde et au battement près, trous et cadence variable compris', () => {
    const samples = [...watch(0, 300), ...watch(420, 500, 4), ...watch(507, 520)];
    const encoded = encodeWatchHeartRate(samples)!;
    expect(decodeWatchHeartRate(encoded)).toEqual(samples);
    expect(readWatchHeartRate(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
  });

  it('une heure et demie à 1 Hz tient dans la quinzaine de ko', () => {
    const encoded = encodeWatchHeartRate(watch(0, 5400, 1, (s) => Math.round(140 + 20 * Math.sin(s / 60))))!;
    expect(encoded.t).toEqual([5400, 1]);
    expect(JSON.stringify(encoded).length).toBeLessThan(18_000);
  });

  it('dans l\'ordre, une par seconde, sans les FC invraisemblables ; rien sans mesure', () => {
    const at = (s: number, hr: number) => ({ timeMs: T0 + s * 1000, hr });
    expect(decodeWatchHeartRate(encodeWatchHeartRate([at(2, 100), at(0, 90), at(1, 0), at(2.2, 101), at(3, 255), at(4, 110)])!))
      .toEqual([at(0, 90), at(2, 100), at(4, 110)]);
    expect(encodeWatchHeartRate([at(0, 0)])).toBeNull();
    expect(encodeWatchHeartRate([])).toBeNull();
  });

  it.each([
    null, {}, { startMs: T0, t: [1], bpm: [90, 1] }, { startMs: T0, t: [2, 1], bpm: [90, 1] }, { startMs: T0, t: [1, 0], bpm: [90, 1] },
    { startMs: T0, t: [1, 1], bpm: [90, 0.5] }, { startMs: T0, t: [1, 1], bpm: [90, 400] }, { startMs: T0, t: [], bpm: [] }, { startMs: 'x', t: [], bpm: [90] },
  ])('mal formées : %j', (raw) => {
    expect(readWatchHeartRate(raw)).toBeNull();
  });

  it('origine : la montre seule, une autre sorte est laissée à une version plus récente', () => {
    expect(readHrSource({ kind: 'montre', startMs: 1, endMs: 2 })).toEqual({ kind: 'montre', startMs: 1, endMs: 2 });
    expect(readHrSource({ kind: 'bague', startMs: 1, endMs: 2 })).toBeNull();
    expect(readHrSource({ kind: 'montre' })).toBeNull();
  });
});

describe('FC de la montre posée sur la trace', () => {
  it.each([1, 5])('à %i Hz : la mesure de l\'instant, entre deux la valeur intermédiaire, arrondie', (hz) => {
    const hr = encodeWatchHeartRate([{ timeMs: T0, hr: 100 }, { timeMs: T0 + 4000, hr: 108 }])!;
    const out = withWatchHeartRate(phone(0, 5, hz), { hr, gapS: GAP_S });
    expect([0, 1, 2, 3, 4, 5].map((s) => out[s * hz].hr)).toEqual([100, 102, 104, 106, 108, undefined]);
    if (hz === 5) expect(out[1].hr).toBe(100);
  });

  it('jamais entre deux mesures écartées de plus que le trou admis, ni hors de la montre ; la ceinture n\'y reste pas', () => {
    const hr = encodeWatchHeartRate([...watch(10, 20, 1, () => 130), ...watch(31, 40, 1, () => 140)])!;
    const out = withWatchHeartRate(phone(0, 50, 1, () => 90), { hr, gapS: GAP_S });
    expect(out.map((p) => p.hr).filter((v) => v === 90)).toEqual([]);
    expect([9, 10, 20, 21, 30, 31, 40, 41].map((s) => out[s].hr)).toEqual([undefined, 130, 130, undefined, undefined, 140, 140, undefined]);
    // Exactement le trou admis : relié.
    const bridged = encodeWatchHeartRate([{ timeMs: T0, hr: 100 }, { timeMs: T0 + 10_000, hr: 120 }])!;
    expect(withWatchHeartRate(phone(5, 5), { hr: bridged, gapS: GAP_S })[0].hr).toBe(110);
  });

  it('rien d\'autre ne change d\'un point', () => {
    const points = phone(0, 20, 5, () => 90);
    const out = withWatchHeartRate(points, { hr: encodeWatchHeartRate(watch(0, 10))!, gapS: GAP_S });
    expect(out.map(({ hr: _hr, ...rest }) => rest)).toEqual(points.map(({ hr: _hr, ...rest }) => rest));
    expect(points.every((p) => p.hr === 90)).toBe(true);
  });
});

describe('part de la sortie couverte par la FC', () => {
  it.each([1, 5])('à %i Hz : la ceinture retirée au tiers', (hz) => {
    expect(heartRateCoverage(phone(0, 300, hz, (s) => (s <= 100 ? 120 : undefined)), GAP_S)).toBeCloseTo(1 / 3, 6);
  });

  it('GPS à 5 Hz, ceinture à 1 Hz : couverte en entier', () => {
    expect(heartRateCoverage(phone(0, 60, 5, (s) => (Number.isInteger(s) ? 120 : undefined)), GAP_S)).toBe(1);
  });

  it('pauses et trous de la trace ôtés', () => {
    const points = [...phone(0, 100, 1, () => 120), point(103, 120, true), ...phone(104, 150), ...phone(600, 653)];
    // 100 s couvertes ; en marche : 100, puis 47 après la pause, puis 53 après le trou.
    expect(heartRateCoverage(points, GAP_S)).toBeCloseTo(100 / 200, 6);
  });

  it('trace clairsemée : la part de ses points à FC ; trace vide : 0', () => {
    expect(heartRateCoverage([0, 30, 60, 90].map((s) => point(s, s < 80 ? 120 : undefined)), GAP_S)).toBe(0.75);
    expect(heartRateCoverage([], GAP_S)).toBe(0);
  });
});

describe('origine de la FC captée en direct (lot 341)', () => {
  /** FC qui bouge à chaque seconde, comme une vraie : l'égalité ne doit rien au hasard. */
  const bpmAt = (s: number): number => 140 + Math.round(18 * Math.sin(s / 11) + 7 * Math.sin(s / 3.7));
  const wrist = watch(0, 1200, 1, bpmAt);
  const measures = (points: RawTrackPoint[]) => points.map((p) => ({ timeMs: rawPointTimeMs(p), hr: p.hr }));
  const origin = (points: RawTrackPoint[]) => watchOriginOf(measures(points), wrist);

  it.each([1, 5])('la montre qui diffuse, reçue avec un retard qui glisse de 0 à 1 s, est reconnue (%i Hz)', (hz) => {
    // Le téléphone garde la dernière mesure reçue, sur tous les points de la seconde.
    const received = phone(0, 1200, hz, (s) => bpmAt(Math.max(0, Math.round(s) - (s > 600 ? 1 : 0))));
    expect(watchHeartShare(measures(received), wrist)).toEqual({ share: 1, comparedS: 1201 });
    expect(origin(received)).toBe('montre');
  });

  it('jamais dans l\'autre sens : une FC en avance sur la montre ne vient pas d\'elle', () => {
    expect(watchHeartShare(measures(phone(0, 1200, 1, (s) => bpmAt(s + 2))), wrist).share).toBeLessThan(0.5);
    expect(origin(phone(0, 1200, 1, (s) => bpmAt(s + 2)))).toBe('ceinture');
  });

  it('9 % de mesures égales : une ceinture ; 70 % : on ne sait pas', () => {
    const partly = (percent: number) => phone(0, 1200, 1, (s) => (s % 100 < percent ? bpmAt(s) : 60 + (s % 5)));
    expect(origin(partly(9))).toBe('ceinture');
    expect(origin(partly(70))).toBeNull();
    expect(origin(partly(95))).toBe('montre');
  });

  it('moins de 5 min en commun, FC absente ou invraisemblable : on ne sait pas', () => {
    expect(origin(phone(0, 298, 1, bpmAt))).toBeNull();
    expect(origin(phone(0, 299, 1, bpmAt))).toBe('montre');
    expect(origin(phone(0, 1200))).toBeNull();
    expect(origin(phone(0, 1200, 1, () => 0))).toBeNull();
    expect(watchOriginOf([], [])).toBeNull();
  });

  it('les seuils sont des paramètres', () => {
    expect(watchOriginOf(measures(phone(0, 100, 1, bpmAt)), wrist, { ...WATCH_HEART_RULES, minComparedS: 60 })).toBe('montre');
  });

  it('appareil relu : ceinture ou montre, rien d\'autre', () => {
    expect([readHeartDevice('ceinture'), readHeartDevice('montre')]).toEqual(['ceinture', 'montre']);
    for (const raw of ['bague', '', null, undefined, 3, {}]) expect(readHeartDevice(raw)).toBeNull();
  });
});

describe('ceinture ou montre', () => {
  const beltUntil = (s: number) => phone(0, 1000, 1, (t) => (t <= s ? 150 : undefined));

  it('la ceinture dès la moitié de la sortie, la montre en dessous, jamais les deux', () => {
    const traces = [trace(watch(0, 1000))];
    expect(chooseWatchHeart(beltUntil(1000), traces, GAP_S).heart).toBeNull();
    expect(chooseWatchHeart(beltUntil(500), traces, GAP_S)).toMatchObject({ beltShare: 0.5, heart: null });
    const { heart, beltShare } = chooseWatchHeart(beltUntil(499), traces, GAP_S);
    expect(beltShare).toBeCloseTo(0.499, 6);
    expect(heart!.hrSource).toEqual({ kind: 'montre', startMs: T0, endMs: T0 + 1_000_000 });
    expect(decodeWatchHeartRate(heart!.watchHr)).toEqual(watch(0, 1000));
    // Le seuil est un paramètre.
    expect(chooseWatchHeart(beltUntil(499), traces, GAP_S, { minBeltShare: 0.4 }).heart).toBeNull();
  });

  it('la montre ne remplace pas une ceinture qui en dit plus qu\'elle, ni quand elle n\'a pas de FC', () => {
    expect(chooseWatchHeart(beltUntil(400), [trace(watch(0, 300))], GAP_S).heart).toBeNull();
    expect(chooseWatchHeart(beltUntil(0), [], GAP_S).heart).toBeNull();
    expect(chooseWatchHeart(beltUntil(0), [{ startMs: T0, endMs: T0 + 1000, samples: [] }], GAP_S).heart).toBeNull();
    expect(chooseWatchHeart(beltUntil(0), [trace(watch(5000, 6000))], GAP_S).heart).toBeNull();
  });

  it('une montre pour deux sessions : chacune son morceau ; deux traces pour une session : les deux', () => {
    const long = trace(watch(0, 3000));
    const first = chooseWatchHeart(phone(100, 1000), [long], GAP_S).heart!;
    const second = chooseWatchHeart(phone(2000, 2900), [long], GAP_S).heart!;
    const spanS = (samples: HeartSample[]) => [samples[0], samples[samples.length - 1]].map((s) => (s.timeMs - T0) / 1000);
    expect(spanS(decodeWatchHeartRate(first.watchHr))).toEqual([90, 1010]);
    expect(spanS(decodeWatchHeartRate(second.watchHr))).toEqual([1990, 2910]);
    expect(first.hrSource).toEqual(second.hrSource);
    const two = chooseWatchHeart(phone(0, 1000), [trace(watch(0, 400)), trace(watch(500, 1000))], GAP_S).heart!;
    expect(two.hrSource).toEqual({ kind: 'montre', startMs: T0, endMs: T0 + 1_000_000 });
    expect(two.watchHr.bpm).toHaveLength(902);
  });
});
