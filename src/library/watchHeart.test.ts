import { describe, expect, it } from 'vitest';
import { baseActivity } from '../core/activities';
import { prepareTrack } from '../core/prepareTrack';
import { getSportProfile } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { encodeWatchHeartRate } from '../core/watchHeartRate';
import { buildGpx } from '../recording/gpxWriter';
import { buildFitActivity } from '../test/fit.fixture';
import { sessionRecord } from '../test/record.fixture';
import { createAnalysisStore } from './analysisStore';
import { fitToGpx } from './fitToGpx';
import {
  RECORD_LIGHT_FIELDS, completeRecord, lightRecord, mergeLightRecord, parseRecordWithRaw, serializeRecord, type SessionRecord,
} from './record';
import { cardioTotals, statSessionOf } from './stats';
import { summarizeGpx, summarizeGpxOptions } from './summarizeGpx';
import { isSummaryOutdated, summaryOptions, summaryOptionsKey, type ActivitySummarySettings } from './summaryOptions';
import { shownAnalysisValues, withAnalysisSeal } from './summarySeals';
import { mergeSyncRecords, syncRecordEdited } from './syncRecordMerge';
import { heartOriginOf, isPhoneGpx, isWatchGpx, shownHeartOrigin, watchHeartOf } from './watchHeart';

/** FC de la montre dans la fiche d'une session du téléphone (lot 296, étape 2) : rien ne change que la FC. */

const T0 = Date.UTC(2026, 11, 13, 13, 0, 0);
const DURATION_S = 1500;

/** Enregistrement du téléphone : des bords au cap qui tourne, 5 Hz ou 1 Hz ; `belt` : la FC de la ceinture à cette seconde. */
const phoneGpx = (sport: SportType, speedMs: number, hz: number, belt: (s: number) => number | undefined): string => {
  let lat = 43.5;
  let lon = 3.9;
  const fixes = Array.from({ length: DURATION_S * hz + 1 }, (_, i) => {
    const s = i / hz;
    const bearingDeg = Math.floor(s / 150) % 2 === 0 ? 60 : 300;
    const rad = (bearingDeg * Math.PI) / 180;
    lat += (speedMs / hz) * Math.cos(rad) / 111_320;
    lon += (speedMs / hz) * Math.sin(rad) / (111_320 * Math.cos((43.5 * Math.PI) / 180));
    return { timeMs: T0 + s * 1000, lat, lon, altitudeM: 100 + 10 * Math.sin(s / 200), speedMs, bearingDeg, heartRateBpm: belt(s) };
  });
  return buildGpx([fixes], { name: 'Essai', sport });
};
const watchHr = encodeWatchHeartRate(Array.from({ length: DURATION_S + 1 }, (_, s) => ({ timeMs: T0 + s * 1000, hr: 150 + (Math.floor(s / 30) % 5) })))!;
const hrSource = { kind: 'montre' as const, startMs: T0 - 5000, endMs: T0 + DURATION_S * 1000 + 5000 };
const heart = { hrSource, watchHr };

const settings: ActivitySummarySettings = { thresholdOverride: undefined, foil: null, cycling: { bikeType: 'route', bikeKg: 9, riderKg: 75 } };
const settingsOf = () => settings;
const summaryOf = (gpx: string, record: Partial<SessionRecord> & { sport: SportType }) => summarizeGpx(gpx, summarizeGpxOptions(record, settingsOf))!.summary;

describe('tout est identique avec et sans la FC de la montre, sauf la FC', () => {
  it.each([
    ['running', 3, 1], ['running', 3, 5], ['cycling', 8, 1], ['wingfoil', 9, 5], ['surf', 4, 1], ['run-intervals', 4, 1],
  ] as const)('%s à %i m/s, %i Hz', (sport, speedMs, hz) => {
    // Ceinture tombée au bout de 5 min, FC haute.
    const gpx = phoneGpx(sport, speedMs, hz, (s) => (s <= 300 ? 185 : undefined));
    const { heartRate: beltHr, aerobic: _a, optionsKey: beltKey, ...belt } = summaryOf(gpx, { sport });
    const { heartRate, aerobic: _b, optionsKey, ...rest } = summaryOf(gpx, { sport, ...heart });
    expect(rest).toEqual(belt);
    expect(beltHr).toMatchObject({ maxBpm: 185, heldMaxBpm: 185 });
    expect(heartRate).toMatchObject({ maxBpm: 154, heldMaxBpm: 154 });
    expect(heartRate!.coveredS).toBe(DURATION_S);
    expect(optionsKey).not.toBe(beltKey);

    const profile = getSportProfile(sport);
    const bare = prepareTrack(gpx, { profile });
    const shown = prepareTrack(gpx, { profile, watchHeart: watchHeartOf(heart, sport)! });
    expect(shown.hrFromWatch).toBe(true);
    expect(bare).not.toHaveProperty('hrFromWatch');
    const { track, hrFromWatch: _w, ...others } = shown;
    const { track: bareTrack, ...bareOthers } = bare;
    expect(others).toEqual(bareOthers);
    expect(track.map((p) => ({ ...p, hr: null }))).toEqual(bareTrack.map((p) => ({ ...p, hr: null })));
    expect(track.filter((p) => p.hr === 185 || p.hr === undefined)).toEqual([]);
  });

  it('VO2max d\'après la FC : la ceinture en donne, la montre aussi (lot 341 : la moyenne d\'un effort régulier est juste au poignet)', () => {
    const gpx = phoneGpx('running', 3, 1, () => 150);
    expect(summaryOf(gpx, { sport: 'running' }).aerobic).toBeDefined();
    expect(summaryOf(gpx, { sport: 'running', ...heart }).aerobic).toBeDefined();
  });

  it('test de FC max : le résumé garde le sommet et la valeur tenue 10 s, les paliers sont les mêmes', () => {
    const gpx = phoneGpx('run-test', 3, 1, () => 180);
    const test: SessionRecord['test'] = {
      protocol: 'fc-max', settings: { lowBpm: 120, highBpm: 140 }, startMs: T0, rampStartMs: T0 + 600_000, rampEndMs: T0 + 1_000_000, endMs: T0 + 1_200_000,
      dropMs: null, endReason: 'manuel', v0Ms: 3, signals: [],
      steps: [{ startMs: T0 + 600_000, targetMs: 3 }, { startMs: T0 + 700_000, targetMs: 3.2 }, { startMs: T0 + 800_000, targetMs: 3.4 }],
    } as never;
    const belt = summaryOf(gpx, { sport: 'run-test', test }).test!;
    expect(belt).toMatchObject({ hrMaxBpm: 180, hrHeldBpm: 180 });
    expect(summaryOf(gpx, { sport: 'run-test', test, ...heart }).test).toEqual({ ...belt, hrMaxBpm: 154, hrHeldBpm: 154 });
  });

  it('pic faux de 8 s à 205 : il reste dans la FC max du résumé, jamais dans la valeur tenue', () => {
    const { heartRate } = summaryOf(phoneGpx('running', 3, 1, (s) => (s >= 700 && s < 708 ? 205 : 150)), { sport: 'running' });
    expect(heartRate).toMatchObject({ maxBpm: 205, heldMaxBpm: 150 });
  });

  it('l\'origine sans les mesures, ou l\'inverse : la FC du GPX', () => {
    expect(watchHeartOf({ hrSource }, 'running')).toBeNull();
    expect(watchHeartOf({ watchHr }, 'running')).toBeNull();
    const gpx = phoneGpx('running', 3, 1, () => 150);
    expect(summaryOf(gpx, { sport: 'running', watchHr })).toEqual(summaryOf(gpx, { sport: 'running' }));
  });

  it('voile : la trace gardée pour l\'analyse n\'est pas reprise pour une autre FC', () => {
    const store = createAnalysisStore();
    const gpx = phoneGpx('wingfoil', 9, 1, () => undefined);
    const profile = getSportProfile('wingfoil');
    const base = { key: 'k', traceId: 1, sport: 'wingfoil' as const, profile, thresholdKn: 8, windDeg: null, color: null };
    const without = store.analyzeSailing(gpx, { ...base, prepare: { profile } });
    const withHeart = store.analyzeSailing(gpx, { ...base, prepare: { profile, watchHeart: watchHeartOf(heart, 'wingfoil')! } });
    expect(store.work.prepareTrack).toBe(2);
    expect(withHeart.analysis).toEqual(without.analysis);
  });
});

describe('empreinte et sceaux du résumé', () => {
  const analysis = { windDeg: 200, activeThreshold: null, referenceSpeedMs: null, speedRange: null } as never;

  it('sans FC de la montre, l\'empreinte est celle d\'avant, au caractère près', () => {
    expect(summaryOptionsKey('running', summaryOptions('running', null, settings))).toBe('[null,null,null,null]');
    expect(summaryOptionsKey('cycling', summaryOptions('cycling', null, settings, {}))).toBe('[null,null,null,null,["route",9]]');
    expect(summaryOptionsKey('wingfoil', summaryOptions('wingfoil', analysis, settings, {}))).toBe('[null,null,null,null,200]');
    expect(summaryOptionsKey('running', summaryOptions('running', null, settings, heart))).toBe(`[null,null,null,null,"montre:${hrSource.startMs}-${hrSource.endMs}"]`);
  });

  it('FC posée ou reçue : le résumé est à refaire, une fois ; sans elle, rien à refaire', () => {
    const gpx = phoneGpx('running', 3, 1, () => undefined);
    const before = sessionRecord({ sport: 'running', summary: summaryOf(gpx, { sport: 'running' }) });
    expect(isSummaryOutdated(before, settingsOf)).toBe(false);
    // Fiche allégée du cache : l'origine suffit à le savoir.
    const received = lightRecord({ ...before, ...heart });
    expect(received).not.toHaveProperty('watchHr');
    expect(isSummaryOutdated(received, settingsOf)).toBe(true);
    const redone = { ...before, ...heart, summary: summaryOf(gpx, { ...heart, sport: 'running' }) };
    expect(isSummaryOutdated(redone, settingsOf)).toBe(false);
  });

  it('les chiffres posés par l\'analyse (part pompée, puissance) restent bons', () => {
    const { summary } = sessionRecord({}, { optionsKey: '[8,null,null,null]' });
    const sealed = withAnalysisSeal({ ...summary, pumpingShare: 0.2 }, summary);
    const withHeart = { ...sealed, optionsKey: '[8,null,null,null,"montre:1-2"]' };
    expect(shownAnalysisValues(withHeart)).toEqual({ pumpingShare: 0.2, avgPowerW: undefined });
  });
});

describe('fiche', () => {
  it('écrite et relue à l\'identique ; allégée, elle garde l\'origine seule, et retrouve les mesures sur le disque', () => {
    const record = sessionRecord({ sport: 'running', ...heart });
    const { parts, unreadable } = parseRecordWithRaw(serializeRecord(record))!;
    expect(parts).toEqual(record);
    expect(unreadable).toEqual({});
    const light = lightRecord(record);
    expect(light.hrSource).toEqual(hrSource);
    expect(mergeLightRecord(record, light)).toEqual(record);
    expect(RECORD_LIGHT_FIELDS).toContain('hrSource');
  });

  it('forme d\'une version plus récente : ignorée, et réécrite telle quelle', () => {
    const raw = { ...sessionRecord(), hrSource: { kind: 'bague', id: 3 }, watchHr: { startMs: T0, blob: 'x' } };
    const { parts, unreadable } = parseRecordWithRaw(JSON.stringify(raw))!;
    expect(parts).not.toHaveProperty('hrSource');
    expect(parts).not.toHaveProperty('watchHr');
    expect(JSON.parse(serializeRecord({ ...sessionRecord(), name: 'Neuf' }, unreadable))).toMatchObject({ name: 'Neuf', hrSource: raw.hrSource, watchHr: raw.watchHr });
  });

  it('« Télécharger la session » : une copie qui l\'a la donne à celle qui ne l\'a pas, sans jamais la remplacer', () => {
    const done = completeRecord(sessionRecord(), sessionRecord(heart));
    expect(done).toEqual({ record: sessionRecord(heart), resummarize: true });
    const other = { ...hrSource, endMs: 5 };
    expect(completeRecord(sessionRecord(heart), sessionRecord({ hrSource: other, watchHr })).record.hrSource).toEqual(hrSource);
    expect(completeRecord(sessionRecord(), sessionRecord({ hrSource })).resummarize).toBe(false);
  });
});

describe('appareil qui donnait la FC du GPX (`hrDevice`, lot 341)', () => {
  const wrist = sessionRecord({ sport: 'running', hrDevice: 'montre' });
  const plain = sessionRecord({ sport: 'running' });
  const read = (text: string | null) => parseRecordWithRaw(text!)!.parts;

  it('écrit, relu, gardé dans la fiche allégée ; une valeur inconnue est ignorée, et réécrite telle quelle', () => {
    expect(read(serializeRecord(wrist))).toEqual(wrist);
    expect(serializeRecord(plain)).not.toContain('hrDevice');
    expect(lightRecord(wrist).hrDevice).toBe('montre');
    expect(RECORD_LIGHT_FIELDS).toContain('hrDevice');
    const { parts, unreadable } = parseRecordWithRaw(JSON.stringify({ ...plain, hrDevice: 'bague' }))!;
    expect(parts).not.toHaveProperty('hrDevice');
    expect(JSON.parse(serializeRecord({ ...plain, name: 'Neuf' }, unreadable))).toMatchObject({ name: 'Neuf', hrDevice: 'bague' });
  });

  it('le résumé n\'en dépend pas : ni refait, ni périmé', () => {
    const gpx = phoneGpx('running', 3, 1, () => 150);
    const summary = summaryOf(gpx, { sport: 'running' });
    expect(summaryOf(gpx, { sport: 'running', hrDevice: 'montre' })).toEqual(summary);
    expect(isSummaryOutdated({ ...wrist, summary }, settingsOf)).toBe(false);
  });

  it('« Télécharger la session » : complétée sans refaire le résumé, jamais remplacée', () => {
    expect(completeRecord(plain, wrist)).toEqual({ record: wrist, resummarize: false });
    expect(completeRecord({ ...plain, hrDevice: 'ceinture' }, wrist).record.hrDevice).toBe('ceinture');
  });

  it('synchronisation : elle passe, sans conflit, et ne retient pas une session supprimée de l\'autre côté', () => {
    const [given, before] = [serializeRecord(wrist), serializeRecord(plain)];
    const merged = mergeSyncRecords({ computer: given, phone: before, computerAncestor: before, phoneAncestor: before })!;
    expect(merged).toMatchObject({ computer: null, conflicts: [], union: false });
    expect(read(merged.phone).hrDevice).toBe('montre');
    expect(syncRecordEdited(before, given)).toBe(false);
    expect(syncRecordEdited(before, serializeRecord({ ...wrist, name: 'Neuf' }))).toBe(true);
  });

  it('origine d\'une session : la FC posée depuis la montre d\'abord, puis l\'appareil noté ; à défaut, inconnue', () => {
    expect(heartOriginOf(plain)).toBeNull();
    expect(heartOriginOf(wrist)).toBe('montre');
    expect(heartOriginOf({ hrDevice: 'ceinture' })).toBe('ceinture');
    expect(heartOriginOf({ ...heart, hrDevice: 'ceinture' })).toBe('montre');
    // Une analyse part de la trace affichée : la FC de la montre n'y est pas toujours posée.
    expect(shownHeartOrigin(true, { hrDevice: 'ceinture' })).toBe('montre');
    expect(shownHeartOrigin(false, { hrDevice: 'ceinture' })).toBe('ceinture');
    expect([shownHeartOrigin(false, plain), shownHeartOrigin(false, null)]).toEqual([null, null]);
  });
});

describe('synchronisation', () => {
  const plain = serializeRecord(sessionRecord({ sport: 'running' }));
  const given = serializeRecord(sessionRecord({ sport: 'running', ...heart }));
  const read = (text: string | null) => parseRecordWithRaw(text!)!.parts;

  it('posée sur l\'ordinateur, elle passe au téléphone, sans conflit ; la fois suivante, rien', () => {
    const merged = mergeSyncRecords({ computer: given, phone: plain, computerAncestor: plain, phoneAncestor: plain })!;
    expect(merged).toMatchObject({ computer: null, conflicts: [], union: false });
    expect(read(merged.phone)).toMatchObject(heart);
    expect(mergeSyncRecords({ computer: given, phone: merged.phone!, computerAncestor: given, phoneAncestor: merged.phone })).toMatchObject({ computer: null, phone: null });
  });

  it('sans ancêtre : elle passe aussi, et une saisie du téléphone est gardée', () => {
    const phone = serializeRecord(sessionRecord({ sport: 'running', name: 'Garrigue' }));
    const merged = mergeSyncRecords({ computer: given, phone, computerAncestor: null, phoneAncestor: null })!;
    expect(read(merged.phone)).toMatchObject({ ...heart, name: 'Garrigue' });
    expect(read(merged.computer)).toMatchObject({ ...heart, name: 'Garrigue' });
  });

  it('un téléphone d\'avant ce lot la garde sans la connaître : son changement de nom ne la retire pas', () => {
    // L'ancienne version réécrit les champs inconnus tels quels (`...rest`).
    const phone = JSON.stringify({ ...JSON.parse(given), name: 'Renommée' });
    const merged = mergeSyncRecords({ computer: given, phone, computerAncestor: given, phoneAncestor: given })!;
    expect(read(merged.computer)).toMatchObject({ ...heart, name: 'Renommée' });
    expect(merged.phone).toBeNull();
  });

  it('deux traces différentes du même instant : elle ne passe pas', () => {
    const merged = mergeSyncRecords({ computer: given, phone: plain, computerAncestor: plain, phoneAncestor: plain }, { editsOnly: true })!;
    expect(merged.phone).toBeNull();
  });

  it('posée toute seule, elle ne retient pas une session supprimée de l\'autre côté ; une saisie, si', () => {
    expect(syncRecordEdited(plain, given)).toBe(false);
    expect(syncRecordEdited(plain, serializeRecord(sessionRecord({ sport: 'running', name: 'Neuf', ...heart })))).toBe(true);
  });
});

describe('statistiques', () => {
  it('la FC du poignet compte dans la moyenne et la durée ; dans la FC max, seulement la valeur tenue 10 s', () => {
    const hr = (maxBpm: number, heldMaxBpm?: number) => ({ avgBpm: 140, maxBpm, ...(heldMaxBpm !== undefined && { heldMaxBpm }), coveredS: 600, histogram: { fromBpm: 140, seconds: [600] } });
    const course = baseActivity('running');
    const belt = statSessionOf('a', sessionRecord({ sport: 'running' }, { heartRate: hr(171) }), course);
    const wrist = statSessionOf('b', sessionRecord({ sport: 'running', ...heart }, { heartRate: hr(208) }), course);
    expect(belt).not.toHaveProperty('hrFromWatch');
    expect(cardioTotals([belt, wrist], null, null)).toMatchObject({ sessions: 2, coveredS: 1200, avgBpm: 140, maxBpm: 171 });
    // Résumé d'avant la version 34 : aucune valeur tenue, aucune FC max.
    expect(cardioTotals([wrist], null, null).maxBpm).toBeNull();
    const heldAt = (heldMaxBpm: number) => statSessionOf('c', sessionRecord({ sport: 'running', hrDevice: 'montre' }, { heartRate: hr(208, heldMaxBpm) }), course);
    expect(heldAt(168)).toMatchObject({ hrFromWatch: true });
    expect(cardioTotals([heldAt(168)], null, null).maxBpm).toBe(168);
    expect(cardioTotals([belt, heldAt(168)], null, null).maxBpm).toBe(171);
    expect(cardioTotals([belt, heldAt(177)], null, null).maxBpm).toBe(177);
    // Une ceinture, marquée ou non, garde son sommet.
    expect(cardioTotals([statSessionOf('d', sessionRecord({ sport: 'running', hrDevice: 'ceinture' }, { heartRate: hr(190, 180) }), course)], null, null).maxBpm).toBe(190);
  });
});

describe('origine montre d\'une trace', () => {
  it('un FIT converti par Tracker, ou un GPX écrit par Garmin', () => {
    const fit = fitToGpx(buildFitActivity({
      points: Array.from({ length: 20 }, (_, i) => ({ timeMs: T0 + i * 1000, lat: 43.6 + i * 1e-4, lon: 3.8, speedMs: 3, hr: 140 })), sessionSports: [1],
    }));
    expect(fit.kind === 'session' && isWatchGpx(fit.gpx)).toBe(true);
    expect(isWatchGpx('<gpx version="1.1" creator="Garmin Connect"><trk><trkseg><trkpt lat="1" lon="2"><time>2026-12-13T13:00:00.000Z</time></trkpt></trkseg></trk></gpx>')).toBe(true);
  });

  it('un enregistrement du téléphone, un autre service, un fichier sans origine ni point : non', () => {
    expect(isWatchGpx(phoneGpx('running', 3, 1, () => 150))).toBe(false);
    // D'avant l'écriture du cap : ses millisecondes le disent.
    const noCourse = buildGpx([[{ timeMs: T0 + 593, lat: 43, lon: 3 }, { timeMs: T0 + 2000, lat: 43, lon: 3 }]], { name: 'x', sport: 'running' });
    expect(isWatchGpx(noCourse)).toBe(false);
    for (const creator of ['StravaGPX', 'komoot', 'Tracker']) expect(isWatchGpx(`<gpx creator="${creator}"></gpx>`)).toBe(false);
    expect(isWatchGpx('')).toBe(false);
  });

  it.each([1, 5])('enregistrement du téléphone (lot 391), à %i Hz : dit par son cap ou ses millisecondes, jamais deviné', (hz) => {
    expect(isPhoneGpx(phoneGpx('running', 3, hz, () => undefined))).toBe(true);
    const points = (ms: number) => Array.from({ length: 20 * hz }, (_, i) => ({ timeMs: T0 + ms + (i * 1000) / hz, lat: 43, lon: 3 }));
    const noCourse = (ms: number) => buildGpx([points(ms)], { name: 'x', sport: 'running' });
    expect(isPhoneGpx(noCourse(593))).toBe(true);
    // Ni cap ni millisecondes : le même fichier qu'un FIT converti, rien ne le prouve.
    if (hz === 1) expect(isPhoneGpx(noCourse(0))).toBe(false);
    expect(isPhoneGpx(noCourse(593).replace('creator="Tracker"', 'creator="StravaGPX"'))).toBe(false);
    const fit = fitToGpx(buildFitActivity({ points: points(0).filter((p) => p.timeMs % 1000 === 0).map((p) => ({ ...p, speedMs: 3, hr: 140 })), sessionSports: [1] }));
    expect(fit.kind === 'session' && isPhoneGpx(fit.gpx)).toBe(false);
    for (const text of ['', '<gpx creator="Tracker"></gpx>']) expect(isPhoneGpx(text)).toBe(false);
  });
});
