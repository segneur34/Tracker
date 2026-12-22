import { describe, expect, it } from 'vitest';
import {
  IMU_FORMAT, IMU_VERSION, PHONE_STREAMS, decodeImu, decodeImuHeader, encodeImu, imuCaptureStats, selectImuWindows, type ImuHeader, type ImuSeries, type ImuStreamInfo,
} from './imuFile';
import { measuredPieces } from './imuVertical';
import { sameData } from '../test/sameData';

const HEADER: ImuHeader = {
  format: IMU_FORMAT,
  version: IMU_VERSION,
  startedAtMs: 1_790_000_000_000,
  clock: { elapsedUs: 123_456_789_000, wallMs: 1_790_000_000_150 },
  device: { manufacturer: 'Xiaomi', model: 'test', android: 36 },
  setup: { placement: 'poitrine', foil: true },
  streams: [...PHONE_STREAMS],
};

const info = (kind: 'accel' | 'gyro' | 'pressure'): ImuStreamInfo => PHONE_STREAMS.find((s) => s.kind === kind)!;

/** Série régulière de `rateHz` pendant `durationS`, avec un léger tremblement des instants, et une valeur par axe. */
const series = (
  kind: 'accel' | 'gyro' | 'pressure',
  rateHz: number,
  durationS: number,
  value: (t: number, axis: number) => number,
  startUs = 0
): ImuSeries => {
  const s = info(kind);
  const n = Math.round(durationS * rateHz);
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) t[i] = startUs + Math.round((i * 1e6) / rateHz + ((i * 37) % 7) * 13);
  const values = Array.from({ length: s.axes }, (_, a) => Float32Array.from(t, (ti) => value(ti / 1e6, a)));
  return { info: s, t, values };
};

const accel = () => series('accel', 100, 5, (t, a) => (a === 2 ? 9.81 + 3 * Math.sin(2 * Math.PI * 1.3 * t) : 0.5 * Math.cos(t + a)));
const gyro = () => series('gyro', 100, 5, (t, a) => 4 * Math.sin(3 * t + a));
const pressure = () => series('pressure', 5, 5, (t) => 1013.25 - 0.01 * t);

describe('fichier des capteurs', () => {
  it('se relit à la résolution de chaque flux près, instants au dixième de milliseconde', async () => {
    const written = [accel(), gyro(), pressure()];
    const bytes = await encodeImu(HEADER, written);
    const read = await decodeImu(bytes);
    expect(read).not.toBeNull();
    // Ce que la capture mesure, absent du fichier : des sauts, pas de cadence (fichiers d'avant la cadence).
    expect(read!.header).toEqual({ ...HEADER, setup: { ...HEADER.setup, jumps: true, cadence: false } });
    expect(read!.truncated).toBe(false);
    expect(read!.skippedChunks).toBe(0);
    for (const w of written) {
      const r = read!.series.find((s) => s.info.kind === w.info.kind)!;
      expect(r.t.length).toBe(w.t.length);
      // Le plus grand écart, puis un seul contrôle : un NaN passe par `Math.max` et fait échouer.
      let maxTimeDiff = 0;
      let maxValueDiff = 0;
      for (let i = 0; i < w.t.length; i++) {
        maxTimeDiff = Math.max(maxTimeDiff, Math.abs(r.t[i] - w.t[i]));
        for (let a = 0; a < w.info.axes; a++) maxValueDiff = Math.max(maxValueDiff, Math.abs(r.values[a][i] - w.values[a][i]));
      }
      expect(maxTimeDiff).toBeLessThanOrEqual(50);
      expect(maxValueDiff).toBeLessThanOrEqual(w.info.unit / 2 + 1e-4);
    }
  });

  it('borne les valeurs hors plage et franchit les grands écarts', async () => {
    // De −40 g à +40 g d une mesure à l'autre : l'entier est borné, son écart passe modulo 2^16.
    const s = series('accel', 100, 1, (t) => (Math.round(t * 100) % 2 === 0 ? 400 : -400));
    const read = (await decodeImu(await encodeImu(HEADER, [s])))!;
    const r = read.series.find((x) => x.info.kind === 'accel')!;
    expect(Math.max(...r.values[0])).toBeCloseTo(327.67, 2);
    expect(Math.min(...r.values[0])).toBeCloseTo(-327.68, 2);
  });

  it("ne décode que les flux demandés, à l'identique du décodage complet", async () => {
    const bytes = await encodeImu(HEADER, [accel(), gyro(), pressure()]);
    const whole = (await decodeImu(bytes))!;
    const only = (await decodeImu(bytes, { streams: ['accel'] }))!;
    expect(only.series.map((s) => s.info.kind)).toEqual(['accel']);
    expect(only.series[0]).toEqual(whole.series.find((s) => s.info.kind === 'accel'));
    expect(only.chunks).toBe(whole.chunks);
    expect(only.skippedChunks).toBe(0);
  });

  it('dépasse sans rien perdre une capacité estimée trop basse (cadence qui monte après les premiers paquets)', async () => {
    // 40 s à 5 Hz, puis 20 s à 200 Hz : l'estimation tirée des premiers paquets est bien en dessous.
    const slow = series('accel', 5, 40, (t, a) => a + Math.sin(t));
    const fast = series('accel', 200, 20, (t, a) => a - Math.cos(t), 40_000_000);
    const joined: ImuSeries = {
      info: slow.info,
      t: Float64Array.from([...slow.t, ...fast.t]),
      values: slow.values.map((v, a) => Float32Array.from([...v, ...fast.values[a]])),
    };
    const read = (await decodeImu(await encodeImu(HEADER, [joined]), { streams: ['accel'] }))!;
    const r = read.series[0];
    expect(r.t.length).toBe(joined.t.length);
    let maxTimeDiff = 0;
    let maxValueDiff = 0;
    for (let i = 0; i < joined.t.length; i++) {
      maxTimeDiff = Math.max(maxTimeDiff, Math.abs(r.t[i] - joined.t[i]));
      for (let a = 0; a < 3; a++) maxValueDiff = Math.max(maxValueDiff, Math.abs(r.values[a][i] - joined.values[a][i]));
    }
    expect(maxTimeDiff).toBeLessThanOrEqual(50);
    expect(maxValueDiff).toBeLessThanOrEqual(r.info.unit / 2 + 1e-4);
  });

  it('ouvre un nouveau bloc après un trou de plus de 3,27 s, sans perdre les instants', async () => {
    const before = series('gyro', 100, 2, () => 1);
    const after = series('gyro', 100, 2, () => 2, 10_000_000);
    const joined: ImuSeries = {
      info: before.info,
      t: Float64Array.from([...before.t, ...after.t]),
      values: before.values.map((v, a) => Float32Array.from([...v, ...after.values[a]])),
    };
    // Un seul paquet de 20 s, qui contient le trou.
    const read = (await decodeImu(await encodeImu(HEADER, [joined], 20)))!;
    const r = read.series.find((x) => x.info.kind === 'gyro')!;
    expect(r.t.length).toBe(400);
    expect(r.t[200] - r.t[199]).toBeGreaterThan(7_000_000);
    expect(Math.abs(r.t[200] - after.t[0])).toBeLessThanOrEqual(50);
    expect(imuCaptureStats(read).streams.find((x) => x.kind === 'gyro')!.longestGapS).toBeGreaterThan(7);
  });

  it("ignore un dernier paquet tronqué par un arrêt brutal, et saute un paquet illisible", async () => {
    const bytes = await encodeImu(HEADER, [accel(), gyro()]);
    const cut = await decodeImu(bytes.subarray(0, bytes.length - 10));
    expect(cut!.truncated).toBe(true);
    const whole = (await decodeImu(bytes))!;
    expect(cut!.chunks).toBe(whole.chunks - 1);
    expect(cut!.series[0].t.length).toBeLessThan(whole.series[0].t.length);

    // Le deuxième paquet abîmé : les autres restent lus.
    const damaged = bytes.slice();
    const view = new DataView(damaged.buffer);
    const headerEnd = 8 + 4 + view.getUint32(8, true);
    const secondChunk = headerEnd + 4 + view.getUint32(headerEnd, true);
    for (let i = secondChunk + 4; i < secondChunk + 24; i++) damaged[i] = 0xff;
    const read = (await decodeImu(damaged))!;
    expect(read.skippedChunks).toBe(1);
    expect(read.chunks).toBe(whole.chunks - 1);
  });

  it("refuse un fichier sans marque ou à l'en-tête illisible", async () => {
    expect(await decodeImu(new TextEncoder().encode('<gpx></gpx>'))).toBeNull();
    const bytes = await encodeImu({ ...HEADER, format: 'autre' as typeof IMU_FORMAT }, []);
    expect(await decodeImu(bytes)).toBeNull();
  });

  it('dit la durée, la cadence et le plus long trou de chaque flux', async () => {
    const read = (await decodeImu(await encodeImu(HEADER, [accel(), gyro(), pressure()])))!;
    const stats = imuCaptureStats(read);
    expect(stats.durationS).toBeCloseTo(4.99, 1);
    expect(stats.startMs).toBe(HEADER.clock.wallMs);
    const a = stats.streams.find((s) => s.kind === 'accel')!;
    expect(a.count).toBe(500);
    expect(a.rateHz).toBeGreaterThan(95);
    expect(a.rateHz).toBeLessThan(105);
    expect(stats.streams.find((s) => s.kind === 'pressure')!.rateHz).toBeCloseTo(5, 0);
  });

  it("élague : garde les mesures des fenêtres, les inscrit dans l'en-tête, et se relit à l'identique", async () => {
    const whole = (await decodeImu(await encodeImu(HEADER, [accel(), gyro()])))!;
    const windows: [number, number][] = [[500_000, 1_500_000], [3_000_000, 3_200_000]];
    const pruned = selectImuWindows(whole, windows);
    expect(pruned.header.windows).toEqual(windows);
    for (const s of pruned.series.filter((x) => x.info.kind !== 'pressure')) {
      expect(s.t.every((t) => windows.some(([a, b]) => t >= a && t <= b))).toBe(true);
      expect(s.t.length).toBeGreaterThan(110);
      expect(s.t.length).toBeLessThan(130);
    }
    const read = (await decodeImu(await encodeImu(pruned.header, pruned.series, 1, true)))!;
    expect(read.header.windows).toEqual(windows);
    read.series.forEach((s, k) => {
      if (!sameData(s.t, pruned.series[k].t)) expect(Array.from(s.t)).toEqual(Array.from(pruned.series[k].t));
      s.values.forEach((v, a) => {
        if (!sameData(v, pruned.series[k].values[a])) expect(Array.from(v)).toEqual(Array.from(pruned.series[k].values[a]));
      });
    });
  });

  it("ignore des fenêtres mal formées dans l'en-tête", async () => {
    const bad = { ...HEADER, windows: [[2, 1]] } as unknown as typeof HEADER;
    const read = (await decodeImu(await encodeImu(bad, [accel()])))!;
    expect(read.header.windows).toBeUndefined();
  });
});

describe('version du fichier (lot 160)', () => {
  it('refuse un fichier d une version plus récente, sans le lire de travers', async () => {
    const recent = await encodeImu({ ...HEADER, version: IMU_VERSION + 1 }, [], 1);
    expect(decodeImuHeader(recent)).toBeNull();
    expect(await decodeImu(recent)).toBeNull();
    expect(decodeImuHeader(await encodeImu(HEADER, [], 1))?.version).toBe(IMU_VERSION);
  });
});

describe('capture reprise dans le même fichier (lot 232)', () => {
  /** Paquets d'une capture reprise 10 min après la fin de la première, ajoutés au même fichier, sans second en-tête. */
  const holeUs = 600e6;
  const appended = async () => {
    const before = await encodeImu(HEADER, [accel(), gyro(), pressure()]);
    const afterStartUs = 5e6 + holeUs;
    const after = await encodeImu(HEADER, [
      series('accel', 100, 5, (_t, a) => (a === 1 ? 9.81 : 0.2), afterStartUs),
      series('gyro', 100, 5, (_t, a) => 0.1 * a, afterStartUs),
      series('pressure', 5, 5, () => 1012, afterStartUs),
    ]);
    const headerLength = (await encodeImu(HEADER, [])).length;
    const file = new Uint8Array(before.length + after.length - headerLength);
    file.set(before);
    file.set(after.subarray(headerLength), before.length);
    return file;
  };

  it('se relit en un seul fichier, mesures en ordre de part et d\'autre du trou', async () => {
    const read = (await decodeImu(await appended()))!;
    expect(read.truncated).toBe(false);
    expect(read.skippedChunks).toBe(0);
    for (const s of read.series) {
      const perPiece = s.info.kind === 'pressure' ? 25 : 500;
      expect(s.t.length).toBe(2 * perPiece);
      for (let i = 1; i < s.t.length; i++) expect(s.t[i]).toBeGreaterThan(s.t[i - 1]);
      expect(s.t[perPiece] - s.t[perPiece - 1]).toBeGreaterThan(holeUs);
    }
  });

  it('se coupe en deux morceaux au trou, un seul sans trou', async () => {
    const read = (await decodeImu(await appended()))!;
    const pieces = measuredPieces(read, 5);
    expect(pieces).toHaveLength(2);
    expect(pieces[0][0]).toBe(0);
    expect(pieces[0][1]).toBeLessThan(5e6);
    expect(pieces[1][0]).toBeGreaterThanOrEqual(5e6 + holeUs);
    expect(pieces[1][1]).toBe(measuredPieces(read, Infinity)[0][1]);
    const whole = (await decodeImu(await encodeImu(HEADER, [accel(), gyro(), pressure()])))!;
    expect(measuredPieces(whole, 5)).toEqual(measuredPieces(whole, Infinity));
    expect(measuredPieces(whole, 5)).toHaveLength(1);
  });
});
