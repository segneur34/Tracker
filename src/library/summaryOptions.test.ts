import { describe, expect, it, vi } from 'vitest';
import type { SportType } from '../core/types';
import { SUMMARY_CALC_VERSION, type SessionAnalysis, type SessionRecord } from './record';
import { sessionRecord } from '../test/record.fixture';
import { sailRaw, upDownLegs } from '../test/sailing.fixture';
import { phasesTrack } from '../test/track.fixture';
import {
  analyzeGpx, carriedThresholdNote, isSummaryOutdated, outdatedRefreshFiles, sessionActivitySettings, sessionFoil, summaryOptions, summaryOptionsKey, withSummary,
  type ActivitySummarySettings,
} from './summaryOptions';

// Pas de `DOMParser` dans l'environnement node : le « GPX » de ces tests est le JSON des points bruts.
vi.mock('../core/gpxParser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../core/gpxParser')>()),
  parseGpx: (text: string) => ({ rawPoints: JSON.parse(text), timedPoints: [], hasDeviceSpeed: false }),
}));

const analysis = (patch: Partial<SessionAnalysis>): SessionAnalysis => ({
  activeThreshold: null, referenceSpeedMs: null, foil: null, waveThreshold: null, ...patch,
} as SessionAnalysis);

describe('réglages du résumé (lot 72)', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: 9, foil: true };

  it("sans calcul, aucun réglage", () => {
    expect(summaryOptions(null, analysis({ activeThreshold: 3 }), activity)).toEqual({});
  });

  it("le seuil de la session prime sur celui de l'activité, qui prime sur le défaut", () => {
    expect(summaryOptions('wingfoil', analysis({ activeThreshold: 6 }), activity).activeThreshold).toBe(6);
    expect(summaryOptions('wingfoil', null, activity).activeThreshold).toBe(9);
    expect(summaryOptions('wingfoil', null, { thresholdOverride: undefined, foil: null }).activeThreshold).toBeUndefined();
  });

  it("l'allure imposée en voile seulement", () => {
    expect(summaryOptions('kite', analysis({ referenceSpeedMs: 7 }), activity).referenceSpeedOverrideMs).toBe(7);
    expect(summaryOptions('running', analysis({ referenceSpeedMs: 7 }), activity).referenceSpeedOverrideMs).toBeUndefined();
  });

  it("le foil de la session, sinon celui de l'activité", () => {
    expect(summaryOptions('surf', analysis({ foil: false }), activity).foil).toBe(false);
    expect(summaryOptions('surf', null, activity).foil).toBe(true);
    expect(summaryOptions('running', null, { thresholdOverride: undefined, foil: null }).foil).toBeUndefined();
  });

  it('le sens des vagues saisi, en surf seulement', () => {
    expect(summaryOptions('surf', analysis({ waveDirectionDeg: 200 }), activity).waveDirectionDeg).toBe(200);
    expect(summaryOptions('surf', analysis({ waveDirectionDeg: null }), activity).waveDirectionDeg).toBeUndefined();
    expect(summaryOptions('surf', null, activity).waveDirectionDeg).toBeUndefined();
    expect(summaryOptions('kite', analysis({ waveDirectionDeg: 200 }), activity).waveDirectionDeg).toBeUndefined();
  });

  it("l'altitude du terrain à pied et à vélo, sauf si le GPS est gardé", () => {
    const terrainElevation = { stepM: 10, startMs: 0, samples: [] } as never;
    expect(summaryOptions('running', null, activity, { terrainElevation, elevationSource: 'terrain', test: undefined } as never).terrainElevation)
      .toBe(terrainElevation);
    expect(summaryOptions('running', null, activity, { terrainElevation, elevationSource: 'gps' } as never).terrainElevation).toBeUndefined();
    expect(summaryOptions('wingfoil', null, activity, { terrainElevation } as never).terrainElevation).toBeUndefined();
  });
});

describe('empreinte du résumé et sens des vagues (lot 233)', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: undefined, foil: true };

  it("sans sens saisi, l'empreinte d'avant ce réglage ; saisi, il s'y ajoute", () => {
    expect(summaryOptionsKey('surf', summaryOptions('surf', analysis({ waveThreshold: 9 }), activity))).toBe('[null,null,true,9]');
    expect(summaryOptionsKey('surf', summaryOptions('surf', null, activity))).toBe('[null,null,true,null]');
    expect(summaryOptionsKey('kite', summaryOptions('kite', analysis({ activeThreshold: 8 }), activity))).toBe('[8,null,null,null]');
    expect(summaryOptionsKey('surf', summaryOptions('surf', analysis({ waveDirectionDeg: 200 }), activity))).toBe('[null,null,true,null,200]');
  });

  it("seuil de vague : celui de la session, sinon le pré-réglage de l'activité, porté par l'empreinte", () => {
    const supFoil: ActivitySummarySettings = { ...activity, waveThreshold: 10 };
    expect(summaryOptions('surf', null, supFoil).waveThreshold).toBe(10);
    expect(summaryOptions('surf', analysis({ waveThreshold: 16 }), supFoil).waveThreshold).toBe(16);
    expect(summaryOptions('surf', null, activity).waveThreshold).toBeUndefined();
    expect(summaryOptionsKey('surf', summaryOptions('surf', null, sessionActivitySettings(null, supFoil)))).toBe('[null,null,true,10]');
  });

  it('un sens saisi, changé ou effacé rend le résumé de cette session périmé', () => {
    const of = () => activity;
    const keyedWith = (waveDirectionDeg: number | null): SessionRecord => {
      const record = sessionRecord({ sport: 'surf', analysis: analysis({ waveDirectionDeg }) });
      return { ...record, summary: { ...record.summary, optionsKey: summaryOptionsKey('surf', summaryOptions('surf', record.analysis, activity)) } };
    };
    const without = keyedWith(null);
    const entered = keyedWith(200);
    expect(isSummaryOutdated(without, of)).toBe(false);
    expect(isSummaryOutdated(entered, of)).toBe(false);
    expect(isSummaryOutdated({ ...without, analysis: analysis({ waveDirectionDeg: 200 }) }, of)).toBe(true);
    expect(isSummaryOutdated({ ...entered, analysis: analysis({ waveDirectionDeg: 210 }) }, of)).toBe(true);
    expect(isSummaryOutdated({ ...entered, analysis: analysis({ waveDirectionDeg: null }) }, of)).toBe(true);
  });
});

describe('empreinte du résumé et vent saisi', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: 8, foil: true };
  const keyOf = (sport: SportType, windDeg: number | null): string => summaryOptionsKey(sport, summaryOptions(sport, analysis({ windDeg }), activity));

  it("en voile seulement, et seulement s'il est saisi : les autres empreintes sont celles d'avant", () => {
    expect(keyOf('wingfoil', null)).toBe('[8,null,null,null]');
    expect(keyOf('wingfoil', 200)).toBe('[8,null,null,null,200]');
    // Un vent plein nord est un vent saisi.
    expect(keyOf('bateau', 0)).toBe('[8,null,null,null,0]');
    expect(keyOf('running', 200)).toBe(keyOf('running', null));
    expect(keyOf('surf', 200)).toBe(keyOf('surf', null));
  });

  it('saisi, changé ou effacé sur un autre appareil : le résumé est à refaire', () => {
    const record = sessionRecord({ analysis: analysis({ windDeg: 200 }) }, { optionsKey: keyOf('wingfoil', 200) });
    const of = () => activity;
    expect(isSummaryOutdated(record, of)).toBe(false);
    expect(isSummaryOutdated({ ...record, analysis: analysis({ windDeg: 210 }) }, of)).toBe(true);
    expect(isSummaryOutdated({ ...record, analysis: analysis({ windDeg: null }) }, of)).toBe(true);
  });
});

describe('résumé refait : rien de périmé n’y reste', () => {
  const activity: ActivitySummarySettings = { thresholdOverride: 8, foil: true };
  /** Vent et manœuvres d'un ancien calcul, que la dernière analyse avait recopiés. */
  const STALE = { windDirDeg: 123, maneuverCount: 99, maneuverResults: { tackSuccess: 40, tackFail: 9, jibeSuccess: 41, jibeFail: 9 } };
  const old = (patch: Partial<SessionRecord> = {}, summary: Partial<SessionRecord['summary']> = {}): SessionRecord =>
    sessionRecord(patch, { calcVersion: 29, optionsKey: '[8,null,null,null]', ...summary });

  it.each([1, 5])('voile : le vent et les manœuvres neufs, jamais les anciens (%s Hz)', (hz) => {
    const raw = sailRaw({ windDeg: 20, legs: upDownLegs(4, 60), hz });
    const analyzed = analyzeGpx(JSON.stringify(raw), 'wingfoil', null, () => activity)!;
    const { summary } = withSummary(old({}, STALE), analyzed.summary);
    expect(Math.abs(summary.windDirDeg! - 20)).toBeLessThanOrEqual(5);
    expect(summary.maneuverCount).toBeGreaterThan(0);
    expect(summary.maneuverCount).toBeLessThan(10);
    expect(summary.maneuverResults).not.toEqual(STALE.maneuverResults);
  });

  it('voile sans vent retenu, ou session passée à pied : ni vent ni manœuvres, pas les anciens', () => {
    for (const sport of ['wingfoil', 'running'] as const) {
      const analyzed = analyzeGpx(JSON.stringify(phasesTrack([[600, 6]])), sport, null, () => activity)!;
      const { summary } = withSummary(old({ sport }, STALE), analyzed.summary);
      expect(summary.windDirDeg).toBeUndefined();
      expect(summary.maneuverCount).toBeUndefined();
      expect(summary.maneuverResults).toBeUndefined();
    }
  });

  it('fiche d’avant : la part du vol pompée tombe, le vol se compte autrement depuis', () => {
    const fresh = sessionRecord({}, { distanceM: 30_000, optionsKey: '[8,null,null,null]' }).summary;
    expect(withSummary(old({}, { pumpingShare: 0.3 }), fresh).summary).toEqual(fresh);
    expect(withSummary({ ...old(), summary: null }, fresh).summary).toEqual(fresh);
  });

  it('fiche d’avant, à vélo : la puissance reste à réglages égaux, tombe s’ils ont changé', () => {
    const key = (kg: number): string => `[null,null,null,null,["route",${kg}]]`;
    const before = old({ sport: 'cycling' }, { avgPowerW: 150, optionsKey: key(9) });
    const fresh = (kg: number) => sessionRecord({}, { distanceM: 30_000, optionsKey: key(kg) }).summary;
    expect(withSummary(before, fresh(9)).summary).toMatchObject({ distanceM: 30_000, avgPowerW: 150 });
    expect(withSummary(before, fresh(14)).summary.avgPowerW).toBeUndefined();
    // Sans empreinte, rien ne dit à quels réglages elle a été faite.
    expect(withSummary(old({ sport: 'cycling' }, { avgPowerW: 150, optionsKey: undefined }), fresh(9)).summary.avgPowerW).toBeUndefined();
  });

  it('vent ou manœuvres remis par une version ancienne dans un résumé à jour : à refaire', () => {
    const analyzed = analyzeGpx(JSON.stringify(sailRaw({ windDeg: 20, legs: upDownLegs(4, 60) })), 'wingfoil', null, () => activity)!;
    const record = withSummary(sessionRecord(), analyzed.summary);
    const outdated = (patch: Partial<SessionRecord['summary']>): boolean => isSummaryOutdated({ ...record, summary: { ...record.summary, ...patch } }, () => activity);
    expect(outdated({})).toBe(false);
    expect(outdated({ windDirDeg: 123 })).toBe(true);
    expect(outdated({ maneuverCount: 99 })).toBe(true);
    expect(outdated({ maneuverResults: STALE.maneuverResults })).toBe(true);
    expect(outdated({ windDirDeg: undefined })).toBe(true);
  });
});

describe('résumé à refaire quand les réglages changent (lot 37)', () => {
  const course: ActivitySummarySettings = { thresholdOverride: 6, foil: null };
  const of = (activity: ActivitySummarySettings) => (): ActivitySummarySettings => activity;
  /** Fiche dont le résumé porte l'empreinte des réglages `activity`, comme `analyzeGpx` la poserait. */
  const keyed = (sport: SportType, activity: ActivitySummarySettings, patch: Partial<SessionRecord> = {}): SessionRecord => {
    const record = sessionRecord({ sport, ...patch });
    return { ...record, summary: { ...record.summary, optionsKey: summaryOptionsKey(sport, summaryOptions(sport, record.analysis, activity)) } };
  };

  it("autres réglages sur cet appareil : rien, la session garde les siens (Q57) ; un geste : périmée", () => {
    const record = keyed('running', course);
    expect(isSummaryOutdated(record, of(course))).toBe(false);
    expect(isSummaryOutdated(record, of({ ...course, thresholdOverride: 7 }))).toBe(false);
    expect(isSummaryOutdated(record, of({ ...course, thresholdOverride: undefined }))).toBe(false);
    expect(isSummaryOutdated(record, of(course), () => ({ threshold: 7 }))).toBe(true);
    // Seuil retiré (défaut du calcul) ou mis à 0 (aucun seuil) : ce n'est pas le même résumé.
    expect(isSummaryOutdated(record, of(course), () => ({ threshold: null }))).toBe(true);
    expect(isSummaryOutdated(record, of(course), () => ({ threshold: 0 }))).toBe(true);
    // Geste déjà appliqué, ou revenu au réglage porté : rien.
    expect(isSummaryOutdated(record, of(course), () => ({ threshold: 6 }))).toBe(false);
  });

  it("session à seuil propre : rien quand les réglages de l'appareil diffèrent ; un geste la réécrit, pour que son porté suive", () => {
    const record = keyed('running', course, { analysis: analysis({ activeThreshold: 8 }) });
    expect(isSummaryOutdated(record, of({ ...course, thresholdOverride: 7 }))).toBe(false);
    expect(isSummaryOutdated(record, of({ ...course, thresholdOverride: undefined }))).toBe(false);
    expect(isSummaryOutdated(record, of(course), () => ({ threshold: 7 }))).toBe(true);
  });

  it('allure imposée changée : cette session seule', () => {
    const wing: ActivitySummarySettings = { thresholdOverride: undefined, foil: true };
    const changed = keyed('wingfoil', wing, { analysis: analysis({ referenceSpeedMs: 6 }) });
    const other = keyed('wingfoil', wing);
    const edited = { ...changed, analysis: analysis({ referenceSpeedMs: 7 }) };
    expect(isSummaryOutdated(edited, of(wing))).toBe(true);
    expect(isSummaryOutdated(other, of(wing))).toBe(false);
    expect(isSummaryOutdated(changed, of(wing))).toBe(false);
  });

  it("foil de l'activité : un geste rend périmée en surf ; autre foil sur l'appareil, rien", () => {
    const foil: ActivitySummarySettings = { thresholdOverride: undefined, foil: true };
    const noFoil: ActivitySummarySettings = { thresholdOverride: undefined, foil: false };
    expect(isSummaryOutdated(keyed('surf', foil), of(noFoil))).toBe(false);
    expect(isSummaryOutdated(keyed('surf', foil), of(noFoil), () => ({ foil: false }))).toBe(true);
    expect(isSummaryOutdated(keyed('wingfoil', foil), of(noFoil))).toBe(false);
    expect(isSummaryOutdated(keyed('running', foil), of(noFoil))).toBe(false);
    // Foil de la session : celui de l'activité n'y change rien.
    expect(isSummaryOutdated(keyed('surf', foil, { analysis: analysis({ foil: true }) }), of(noFoil))).toBe(false);
  });

  it("empreinte qui ne dit plus la fiche (fiche changée sur l'autre appareil) : périmée, sur les deux pareil", () => {
    const record = keyed('wingfoil', course);
    const edited = { ...record, analysis: analysis({ activeThreshold: 12 }) };
    expect(isSummaryOutdated(edited, of(course))).toBe(true);
    expect(isSummaryOutdated(edited, of({ ...course, thresholdOverride: 99 }))).toBe(true);
  });

  it("fiche d'avant l'empreinte : périmée une fois", () => {
    expect(isSummaryOutdated(sessionRecord({ sport: 'running' }), of(course))).toBe(true);
  });

  it('muscu, sport inconnu ou absent : jamais, sauf version du calcul dépassée', () => {
    for (const sport of ['muscu', 'moth', null] as (SportType | null)[]) {
      const record = sessionRecord({ sport });
      expect(isSummaryOutdated(record, of(course))).toBe(false);
      expect(isSummaryOutdated({ ...record, summary: { ...record.summary, calcVersion: SUMMARY_CALC_VERSION - 1 } }, of(course))).toBe(true);
    }
  });

  it('version du calcul dépassée : périmée, empreinte juste ou non', () => {
    const record = keyed('running', course);
    expect(isSummaryOutdated({ ...record, summary: { ...record.summary, calcVersion: SUMMARY_CALC_VERSION - 1 } }, of(course))).toBe(true);
  });

  describe("un résumé tout juste calculé n'est pas périmé, à 1 Hz comme à 5 Hz", () => {
    const cases: [SportType, ActivitySummarySettings, Partial<SessionAnalysis> | null, [number, number][]][] = [
      ['running', course, null, [[60, 0.3], [600, 3], [60, 0], [600, 3.5]]],
      ['running', { thresholdOverride: undefined, foil: null }, { activeThreshold: 4 }, [[60, 0.3], [600, 3]]],
      ['cycling', { thresholdOverride: 0, foil: null }, null, [[60, 0], [900, 8]]],
      ['wingfoil', { thresholdOverride: undefined, foil: true }, { referenceSpeedMs: 7 }, [[120, 1], [600, 9], [60, 2], [600, 10]]],
      ['kite', { thresholdOverride: 12, foil: false }, null, [[120, 1], [600, 9]]],
      ['surf', { thresholdOverride: undefined, foil: true }, { waveThreshold: 9 }, [[300, 0.8], [20, 6], [300, 0.8], [25, 7], [300, 0.5]]],
      ['surf', { thresholdOverride: undefined, foil: false }, null, [[300, 0.8], [20, 5], [300, 0.8]]],
      ['surf', { thresholdOverride: undefined, foil: true }, { waveDirectionDeg: 180 }, [[300, 0.8], [20, 6], [300, 0.8], [25, 7], [300, 0.5]]],
    ];
    for (const hz of [1, 5]) {
      it.each(cases)(`%s (${hz} Hz)`, (sport, activity, own, phases) => {
        const sessionAnalysis = own ? analysis(own) : null;
        const analyzed = analyzeGpx(JSON.stringify(phasesTrack(phases, hz)), sport, sessionAnalysis, of(activity));
        expect(analyzed).not.toBeNull();
        expect(analyzed!.summary.optionsKey).toBeTypeOf('string');
        const record = withSummary(sessionRecord({ sport, analysis: sessionAnalysis }), analyzed!.summary);
        expect(isSummaryOutdated(record, of(activity))).toBe(false);
        // Sur un autre appareil, d'autres réglages : aucun recalcul. Un geste : un recalcul, qui y met fin.
        const other = { ...activity, thresholdOverride: (activity.thresholdOverride ?? 3) + 1 };
        expect(isSummaryOutdated(record, of(other))).toBe(false);
        const pending = { threshold: other.thresholdOverride };
        expect(isSummaryOutdated(record, of(other), () => pending)).toBe(true);
        const again = analyzeGpx(JSON.stringify(phasesTrack(phases, hz)), sport, sessionAnalysis, () => sessionActivitySettings(record, other, pending));
        const redone = withSummary(record, again!.summary);
        expect(redone.summary.activitySettings?.threshold).toBe(other.thresholdOverride);
        expect(isSummaryOutdated(redone, of(activity), () => pending)).toBe(false);
        expect(isSummaryOutdated(redone, of(activity))).toBe(false);
      });
    }
  });

  it("sans calcul connu, le résumé ne porte pas d'empreinte", () => {
    const analyzed = analyzeGpx(JSON.stringify(phasesTrack([[60, 3]])), null, null, of(course));
    expect(analyzed!.summary.optionsKey).toBeUndefined();
  });
});

describe('réglages portés par la session (Q57)', () => {
  const device: ActivitySummarySettings = { thresholdOverride: 10, foil: true };

  it('le geste, puis le porté, puis l\'appareil ; le même pour une fiche neuve (appareil)', () => {
    const carried = sessionRecord({ sport: 'surf' }, { activitySettings: { threshold: 8, foil: false } });
    expect(sessionActivitySettings(carried, device)).toEqual({ thresholdOverride: 8, foil: false });
    expect(sessionActivitySettings(carried, device, { threshold: 9 })).toEqual({ thresholdOverride: 9, foil: false });
    expect(sessionActivitySettings(null, device)).toEqual(device);
    expect(sessionActivitySettings(sessionRecord(), device)).toEqual(device);
  });

  it("porté null : aucun réglé, pas celui de l'appareil (la suggestion reste calculée dans les hooks)", () => {
    const record = sessionRecord({}, { activitySettings: { threshold: null } });
    expect(sessionActivitySettings(record, device).thresholdOverride).toBeUndefined();
  });

  it("composant inconnu : celui de l'appareil", () => {
    expect(sessionActivitySettings(sessionRecord({}, { activitySettings: {} }), device)).toEqual(device);
  });

  it("ancienne fiche : lu dans l'empreinte, seulement là où la session n'a pas le sien", () => {
    const old = sessionRecord({ sport: 'surf' }, { optionsKey: JSON.stringify([8, null, false, null]) });
    expect(sessionActivitySettings(old, device)).toEqual({ thresholdOverride: 8, foil: false });
    const own = { ...old, analysis: analysis({ activeThreshold: 12, foil: true }) };
    expect(sessionActivitySettings(own, device)).toEqual(device);
  });

  it('analyse et empreinte portent les réglages à 1 Hz comme à 5 Hz ; foil en surf seulement', () => {
    for (const hz of [1, 5]) {
      const track = JSON.stringify(phasesTrack([[300, 0.8], [20, 6], [300, 0.8]], hz));
      expect(analyzeGpx(track, 'surf', null, () => ({ thresholdOverride: 4, foil: true }))!.summary.activitySettings).toEqual({ threshold: 4, foil: true });
      expect(analyzeGpx(track, 'running', null, () => ({ thresholdOverride: undefined, foil: null }))!.summary.activitySettings).toEqual({ threshold: null });
    }
  });

  it('foil lu hors de l\'analyse : le sien, le porté, puis l\'appareil', () => {
    const surf = sessionRecord({ sport: 'surf' }, { activitySettings: { foil: false } });
    expect(sessionFoil(surf, true)).toBe(false);
    expect(sessionFoil({ ...surf, analysis: analysis({ foil: true }) }, false)).toBe(true);
    expect(sessionFoil(sessionRecord({ sport: 'surf' }, { optionsKey: '[null,null,true,null]' }), false)).toBe(true);
    // Voile : le foil ne change pas le résumé, il n'est pas porté.
    expect(sessionFoil(sessionRecord({ sport: 'wingfoil' }, { activitySettings: { threshold: 8 } }), true)).toBe(true);
    expect(sessionFoil(null, true)).toBe(true);
    expect(sessionFoil(null, null)).toBe(false);
  });

  it("phrase de l'onglet réglages : seulement si l'appareil dit autre chose", () => {
    const show = (v: number) => `${v} nd`;
    expect(carriedThresholdNote(undefined, 10, show)).toBeNull();
    expect(carriedThresholdNote(10, 10, show)).toBeNull();
    expect(carriedThresholdNote(null, null, show)).toBeNull();
    expect(carriedThresholdNote(8, 10, show)).toBe(
      "Calculée avec 8 nd, le réglage de l'activité à ce moment-là. Réglages dit 10 nd sur cet appareil : le changer recalcule les sessions de l'activité."
    );
    expect(carriedThresholdNote(null, 10, show)).toContain('sans seuil réglé');
    expect(carriedThresholdNote(8, null, show)).toContain("Réglages n'en règle aucun");
  });
});

describe("sessions à refaire, dans l'ordre de la liste (lot 37)", () => {
  it("garde l'ordre, écarte les fiches en lecture seule, les traces déjà tentées et les résumés à jour", () => {
    const session = (file: string, distanceM: number, readOnly = false) => ({ file, readOnly, record: sessionRecord({}, { distanceM }) });
    const sessions = [session('a', 1), session('b', 0), session('c', 1, true), session('d', 1), session('e', 1)];
    expect(outdatedRefreshFiles(sessions, (record) => record.summary.distanceM === 1, new Set(['d']))).toEqual(['a', 'e']);
    expect(outdatedRefreshFiles(sessions, () => false, new Set())).toEqual([]);
  });
});
