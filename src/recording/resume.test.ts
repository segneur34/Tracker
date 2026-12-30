import { describe, expect, it } from 'vitest';
import { baseActivity } from '../core/activities';
import { parseGpx } from '../core/gpxParser';
import { activeDurationS, heartRatePointsFrom } from '../core/heartRateSession';
import {
  journalActivityLine, journalBreakLine, journalFixLine, journalHeaderLine, journalHeartRateLine, journalNoteLine, journalPauseLine, journalResumeLine,
  journalStopLine, parseJournal,
} from './journal';
import {
  NO_RECOVERY_SERVICES, continuedPause, interruptedAtMs, interruptedNotice, journalExtras, rebuildRecordingStats, recordedSessionGpx, recoveryDecision, resumedPhase,
  sessionFromJournal, type RecoveryFacts,
} from './resume';
import { EMPTY_RECORDING_STATS, addFixAfterManualPause, addFixToStats, recordingDurationMs, displayedDurationMs, sessionFileName, type RecordingStats } from './session';

const T0 = Date.UTC(2026, 10, 4, 9, 0, 0);
const OFFER_S = 600;
const GPS_ALIVE = { gps: true, belt: false };

const facts = (patch: Partial<NonNullable<RecoveryFacts['journal']>> = {}, rest: Partial<RecoveryFacts> = {}): RecoveryFacts => ({
  journal: { hasHeader: true, stopped: false, lastLineMs: T0, withPositions: true, ...patch },
  services: NO_RECOVERY_SERVICES,
  nowMs: T0,
  offerMaxAgeS: OFFER_S,
  ...rest,
});

describe('recoveryDecision', () => {
  it('service vivant et journal : reprise, quel que soit son âge', () => {
    expect(recoveryDecision(facts({}, { services: GPS_ALIVE }))).toBe('resume');
    expect(recoveryDecision(facts({}, { services: GPS_ALIVE, nowMs: T0 + 5 * 3600_000 }))).toBe('resume');
  });

  it('sans position, c\'est le service de la ceinture qui vaut preuve, pas celui du GPS', () => {
    expect(recoveryDecision(facts({ withPositions: false }, { services: { gps: false, belt: true } }))).toBe('resume');
    expect(recoveryDecision(facts({ withPositions: false }, { services: GPS_ALIVE }))).toBe('offer');
    expect(recoveryDecision(facts({ withPositions: true }, { services: { gps: false, belt: true } }))).toBe('offer');
  });

  it('application tuée : « Continuer » proposé à 9 min 59, plus à 10 min ni à 10 min 01', () => {
    expect(recoveryDecision(facts({}, { nowMs: T0 + 599_000 }))).toBe('offer');
    expect(recoveryDecision(facts({}, { nowMs: T0 + 600_000 }))).toBe('pending');
    expect(recoveryDecision(facts({}, { nowMs: T0 + 601_000 }))).toBe('pending');
  });

  it('âge négatif (horloge reculée) ou sans horodatage : pas d\'offre', () => {
    expect(recoveryDecision(facts({}, { nowMs: T0 - 1000 }))).toBe('pending');
    expect(recoveryDecision(facts({ lastLineMs: null }))).toBe('pending');
  });

  it('une ligne « stop » : ni reprise ni offre, service vivant compris', () => {
    expect(recoveryDecision(facts({ stopped: true }))).toBe('pending');
    expect(recoveryDecision(facts({ stopped: true }, { services: GPS_ALIVE }))).toBe('pending');
  });

  it('journal illisible (sans en-tête) : en attente, service vivant compris', () => {
    expect(recoveryDecision(facts({ hasHeader: false }))).toBe('pending');
    expect(recoveryDecision(facts({ hasHeader: false }, { services: GPS_ALIVE }))).toBe('pending');
  });

  it('sans journal : rien, sauf un service qui tourne pour personne', () => {
    expect(recoveryDecision({ journal: null, services: NO_RECOVERY_SERVICES, nowMs: T0, offerMaxAgeS: OFFER_S })).toBe('none');
    expect(recoveryDecision({ journal: null, services: GPS_ALIVE, nowMs: T0, offerMaxAgeS: OFFER_S })).toBe('stopServices');
    expect(recoveryDecision({ journal: null, services: { gps: false, belt: true }, nowMs: T0, offerMaxAgeS: OFFER_S })).toBe('stopServices');
  });
});

/** Temps de `n` points à `hz` Hz depuis `fromS`. */
const times = (fromS: number, toS: number, hz: number): number[] => {
  const out: number[] = [];
  for (let k = Math.round(fromS * hz); k <= Math.round(toS * hz); k++) out.push(T0 + Math.round((k / hz) * 1000));
  return out;
};

describe.each([[1], [5]])('statistiques refaites depuis le journal, à %i Hz', (hz) => {
  /** Une session vécue point à point : course, pause manuelle levée, course, pause automatique devenue manuelle, course. */
  const lived = () => {
    let stats: RecordingStats = EMPTY_RECORDING_STATS;
    const first = times(0, 60, hz);
    const second = times(120, 180, hz);
    const third = times(300, 360, hz);
    first.forEach((timeMs) => { stats = addFixToStats(stats, { timeMs, accuracyM: 4 }); });
    second.forEach((timeMs, i) => { stats = i === 0 ? addFixAfterManualPause(stats, { timeMs, accuracyM: 4 }, 0) : addFixToStats(stats, { timeMs, accuracyM: 4 }); });
    third.forEach((timeMs, i) => { stats = i === 0 ? addFixAfterManualPause(stats, { timeMs, accuracyM: 4 }, 30_000) : addFixToStats(stats, { timeMs, accuracyM: 4 }); });
    return { stats, first, second, third };
  };

  it('égales à celles faites point à point, durée figée des pauses manuelles comprise', () => {
    const { stats, first, second, third } = lived();
    const points = [...first, ...second, ...third].map((timeMs) => ({ timeMs, accuracyM: 4 }));
    const rebuilt = rebuildRecordingStats(points, [
      { index: first.length, autoPartMs: 0 },
      { index: first.length + second.length, autoPartMs: 30_000 },
    ]);
    expect(rebuilt).toEqual(stats);
    // 60 + 60 + 60 s en mouvement, 30 s de pause automatique avant l'appui.
    expect(recordingDurationMs(rebuilt)).toBe(210_000);
  });

  it('relues d\'un vrai journal : le même résultat', () => {
    const { stats, first, second, third } = lived();
    const fix = (timeMs: number) => journalFixLine({ timeMs, lat: 43, lon: 3, accuracyM: 4 });
    const text = journalHeaderLine('running', T0)
      + first.map(fix).join('')
      + journalPauseLine(T0 + 60_000) + journalResumeLine(T0 + 120_000) + journalBreakLine(second[0])
      + second.map(fix).join('')
      + journalPauseLine(T0 + 240_000, 30_000) + journalResumeLine(T0 + 300_000) + journalBreakLine(third[0])
      + third.map(fix).join('');
    const parsed = parseJournal(text);
    const rebuilt = rebuildRecordingStats(parsed.fixes, parsed.manualBreaks.map((b) => ({ index: b.fixIndex, autoPartMs: b.autoPartMs })));
    expect(rebuilt).toEqual(stats);
    expect(parsed.breaks).toEqual([first.length, first.length + second.length]);
  });
});

describe('resumedPhase', () => {
  it('pause manuelle en cours : son horloge, à l\'identique, durée toujours figée', () => {
    const phase = resumedPhase({ openPause: { atMs: T0 + 90_000, autoPartMs: 30_000 }, resumedPause: null });
    expect(phase).toEqual({ pauseClock: { sinceMs: T0 + 60_000, frozenAtMs: T0 + 90_000 }, pendingBreak: false, manualBreakAutoPartMs: null });
    // Figée : même dix minutes plus tard, la part automatique seule s'ajoute.
    const stats = { ...EMPTY_RECORDING_STATS, firstMs: T0, lastMs: T0 + 60_000 };
    expect(displayedDurationMs(stats, phase.pauseClock, T0 + 700_000)).toBe(90_000);
  });

  it('pause levée sans point depuis : le prochain point clôt la pause', () => {
    expect(resumedPhase({ openPause: null, resumedPause: { atMs: T0, autoPartMs: 5000 } }))
      .toEqual({ pauseClock: null, pendingBreak: true, manualBreakAutoPartMs: 5000 });
  });

  it('en plein enregistrement : le prochain point ouvre un segment, et son écart reste de la durée', () => {
    expect(resumedPhase({ openPause: null, resumedPause: null })).toEqual({ pauseClock: null, pendingBreak: true, manualBreakAutoPartMs: null });
  });
});

describe('continuedPause', () => {
  it('sans pause : une pause posée à la dernière ligne, levée aussitôt', () => {
    expect(continuedPause({ openPause: null, resumedPause: null, lastLineMs: T0 }, T0 + 60_000))
      .toEqual({ pause: { atMs: T0, autoPartMs: 0 }, autoPartMs: 0, resumeLine: true });
  });

  it('pause en cours : levée, sans en poser une autre, sa part automatique gardée', () => {
    expect(continuedPause({ openPause: { atMs: T0, autoPartMs: 2000 }, resumedPause: null, lastLineMs: T0 }, T0 + 60_000))
      .toEqual({ pause: null, autoPartMs: 2000, resumeLine: true });
  });

  it('pause déjà levée : rien à écrire', () => {
    expect(continuedPause({ openPause: null, resumedPause: { atMs: T0, autoPartMs: 2000 }, lastLineMs: T0 }, T0 + 60_000))
      .toEqual({ pause: null, autoPartMs: 2000, resumeLine: false });
  });
});

describe('journal rouvert', () => {
  const fix = (s: number) => journalFixLine({ timeMs: T0 + s * 1000, lat: 43, lon: 3 });
  const header = journalHeaderLine('running', T0);

  it('dernière ligne tronquée : ignorée, âge lu sur la précédente lisible, un saut de ligne protège la suite', () => {
    const text = `${header}${fix(1)}${fix(2)}[${T0 + 3000},43.1`;
    const parsed = parseJournal(text);
    expect(parsed.fixes).toHaveLength(2);
    expect(parsed.lastLineMs).toBe(T0 + 2000);
    // Rouvert : le saut de ligne d'abord écrit garde la position suivante lisible.
    const reopened = parseJournal(`${text}\n${journalBreakLine(T0 + 9000)}${fix(9)}`);
    expect(reopened.fixes).toHaveLength(3);
    expect(reopened.breaks).toEqual([2]);
    // Sans lui, la frontière collée à la ligne tronquée se perdrait avec elle.
    expect(parseJournal(`${text}${journalBreakLine(T0 + 9000)}${fix(9)}`).breaks).toEqual([]);
  });

  it('pause et arrêt relus, jamais pris pour des positions', () => {
    const parsed = parseJournal(`${header}${fix(1)}${journalPauseLine(T0 + 2000)}${journalStopLine(T0 + 3000)}`);
    expect(parsed.fixes).toHaveLength(1);
    expect(parsed.openPause).toEqual({ atMs: T0 + 2000, autoPartMs: 0 });
    expect(parsed.stoppedAtMs).toBe(T0 + 3000);
    expect(parsed.lastLineMs).toBe(T0 + 3000);
  });

  it('pause sans part automatique : ligne à deux éléments ; avec : à trois', () => {
    expect(journalPauseLine(T0)).toBe(`["pause",${T0}]\n`);
    expect(journalPauseLine(T0, 0)).toBe(`["pause",${T0}]\n`);
    expect(journalPauseLine(T0, 1500)).toBe(`["pause",${T0},1500]\n`);
    expect(parseJournal(`${header}${journalPauseLine(T0 + 10, 1500)}`).openPause).toEqual({ atMs: T0 + 10, autoPartMs: 1500 });
  });

  it('pause puis levée sans point : levée en attente ; une frontière la clôt', () => {
    const lifted = parseJournal(`${header}${fix(1)}${journalPauseLine(T0 + 2000)}${journalResumeLine(T0 + 5000)}`);
    expect(lifted.openPause).toBeNull();
    expect(lifted.resumedPause).toEqual({ atMs: T0 + 2000, autoPartMs: 0 });
    const closed = parseJournal(`${header}${fix(1)}${journalPauseLine(T0 + 2000)}${journalResumeLine(T0 + 5000)}${journalBreakLine(T0 + 6000)}${fix(6)}`);
    expect(closed.resumedPause).toBeNull();
    expect(closed.manualBreaks).toEqual([{ fixIndex: 1, heartIndex: 0, autoPartMs: 0 }]);
  });

  it('une frontière d\'une pause automatique n\'est pas une pause manuelle', () => {
    expect(parseJournal(`${header}${fix(1)}${journalBreakLine(T0 + 9000)}${fix(9)}`).manualBreaks).toEqual([]);
  });

  it('un point gardé prouve la fin d\'une pause dont la levée s\'est perdue', () => {
    expect(parseJournal(`${header}${fix(1)}${journalPauseLine(T0 + 2000)}${fix(5)}`).openPause).toBeNull();
  });

  it('sans aucune ligne datée : âge inconnu', () => {
    expect(parseJournal('pas du json\n').lastLineMs).toBeNull();
  });
});

describe('session reconstruite d’un journal relu (lot 232)', () => {
  /** Journal de `seconds` secondes à `hz` positions par seconde, coupé au milieu, avec un repère au début. */
  const journalAt = (hz: number, seconds = 60, header = journalHeaderLine('kite', T0, { id: 'a-kite', name: 'Kite' })): string => {
    const lines = [header];
    for (let i = 0; i < seconds * hz; i++) {
      const timeMs = T0 + (i * 1000) / hz;
      if (i === (seconds / 2) * hz) lines.push(journalBreakLine(timeMs));
      lines.push(journalFixLine({ timeMs, lat: 43 + i * 1e-5, lon: 3, speedMs: 4, accuracyM: 3 }));
      if (i === hz) lines.push(journalNoteLine({ timeMs, lat: 43, lon: 3, label: null }));
    }
    return lines.join('');
  };

  it.each([1, 5])('à %i Hz : toutes les positions, deux segments, le repère, le nom et le calcul de l’activité', (hz) => {
    const session = sessionFromJournal(parseJournal(journalAt(hz)), [], 1000)!;
    expect(session.pointCount).toBe(60 * hz);
    expect(session.content.match(/<trkseg>/g)).toHaveLength(2);
    expect(session.content.match(/<trkpt/g)).toHaveLength(60 * hz);
    expect(session.fileName).toBe(sessionFileName(T0, 'kite'));
    expect(session.content).toContain('Kite, ');
    expect(session.activity?.base).toBe('kite');
    expect(session.marks.map((m) => m.timeMs)).toEqual([T0 + 1000]);
    expect(session.intervals).toEqual([]);
    expect(session.test).toBeNull();
  });

  it('une activité choisie en route prime sur celle du départ', () => {
    const text = journalAt(1) + journalActivityLine('wingfoil', { id: 'a-wing', name: 'Wing' });
    const session = sessionFromJournal(parseJournal(text), [{ ...baseActivity('wingfoil'), id: 'a-wing', name: 'Wing' }], 1000)!;
    expect(session.activity?.id).toBe('a-wing');
    expect(session.fileName).toBe(sessionFileName(T0, 'wingfoil'));
  });

  it('sans en-tête lisible : aucune activité devinée, rangée « à classer »', () => {
    const session = sessionFromJournal(parseJournal(journalAt(1, 10, 'en-tête abîmé\n')), [], 1000)!;
    expect(session.activity).toBeNull();
    expect(session.pointCount).toBe(10);
    expect(session.content).toContain('Session, ');
  });

  it('sous deux positions, ou illisible : aucune session', () => {
    const header = journalHeaderLine('kite', T0);
    expect(sessionFromJournal(parseJournal(header + journalFixLine({ timeMs: T0, lat: 43, lon: 3 })), [], 1000)).toBeNull();
    expect(sessionFromJournal(parseJournal('\u0000\u0001 pas un journal'), [], 1000)).toBeNull();
  });

  it.each([1, 5])('sortie sans trace (n° 390), cœur à %i Hz : rangée comme une muscu, la pause hors de la durée, une seule position écartée', (hz) => {
    const hr = (from: number, to: number) => times(from, to, hz).map((timeMs) => journalHeartRateLine({ timeMs, heartRateBpm: 130 })).join('');
    const text = journalHeaderLine('kite', T0, { id: 'a-kite', name: 'Kite' })
      + hr(2, 60) + journalPauseLine(T0 + 60_000) + journalResumeLine(T0 + 100_000)
      + hr(100, 130) + journalFixLine({ timeMs: T0 + 130_500, lat: 43, lon: 3 }) + journalStopLine(T0 + 140_000);
    const parsed = parseJournal(text);
    const session = sessionFromJournal(parsed, [], 1000)!;
    expect(session).toMatchObject({ activity: { id: 'muscu', base: 'muscu' }, withoutTrace: { activity: { id: 'a-kite' } }, fileName: sessionFileName(T0, 'muscu') });
    expect(session.content).toContain('<name>Kite, ');
    expect(session.content).not.toContain('lat=');
    expect(activeDurationS(heartRatePointsFrom(parseGpx(session.content).timedPoints))).toBe(100);
  });

  it('sortie sans trace arrêtée par « Arrêter », cœur muet avant : elle garde sa fin (n° 390)', () => {
    const text = journalHeaderLine('running', T0) + [0, 60, 600].map((s) => journalHeartRateLine({ timeMs: T0 + s * 1000, heartRateBpm: 130 })).join('');
    const durationS = (journal: string) => activeDurationS(heartRatePointsFrom(parseGpx(sessionFromJournal(parseJournal(journal), [], 1000)!.content).timedPoints));
    expect(durationS(text + journalStopLine(T0 + 3000_000))).toBe(3000);
    // Arrêtée seule par la garde du service, application fermée : la dernière mesure.
    expect(durationS(text + journalStopLine(T0 + 43_800_000, true))).toBe(600);
    expect(parseJournal(text + journalStopLine(T0 + 43_800_000, true)).stoppedAtMs).toBe(T0 + 43_800_000);
  });

  it('muscu ou nuit à l’en-tête abîmé : « à classer », sans calcul deviné ni sortie sans GPS (n° 390)', () => {
    const hr = [0, 60, 600].map((s) => journalHeartRateLine({ timeMs: T0 + s * 1000, heartRateBpm: 60 })).join('');
    const session = sessionFromJournal(parseJournal(`{"format":\n${hr}`), [], 1000)!;
    expect(session).toMatchObject({ activity: null, withoutTrace: null, pointCount: 3, fileName: sessionFileName(T0, null) });
    expect(session.content).toContain('<name>Session, ');
    expect(session.content).not.toContain('<type>');
  });

  it('cœur d’avant la trace (n° 390), relu avec elle : ni pause close, ni segment, ni appareil noté', () => {
    const wrist = { address: 'a', name: 'b', kind: 'montre' as const };
    const before = journalHeaderLine('running', T0, undefined, { belt: wrist }) + journalHeartRateLine({ timeMs: T0 + 1000, heartRateBpm: 90 })
      + journalPauseLine(T0 + 2000) + journalResumeLine(T0 + 5000) + journalHeartRateLine({ timeMs: T0 + 6000, heartRateBpm: 90 });
    expect(parseJournal(before)).toMatchObject({ resumedPause: { atMs: T0 + 2000 }, heartBreaks: [1] });
    const fixes = [7, 8, 9].map((s) => journalFixLine({ timeMs: T0 + s * 1000, lat: 43 + s * 1e-5, lon: 3 })).join('');
    const session = sessionFromJournal(parseJournal(before + journalBreakLine(T0 + 7000) + fixes), [], 1000)!;
    expect(session).toMatchObject({ pointCount: 3, withoutTrace: null, hrDevice: null, activity: { base: 'running' } });
    expect(session.content).not.toContain('gpxtpx:hr>');
  });

  it('muscu : les mesures de la ceinture, GPX sans position ; sans FC, au moins un intervalle du minuteur', () => {
    const hr = (s: number, bpm?: number) => journalHeartRateLine(bpm === undefined ? { timeMs: T0 + s * 1000 } : { timeMs: T0 + s * 1000, heartRateBpm: bpm });
    const muscu = sessionFromJournal(parseJournal(journalHeaderLine('muscu', T0) + hr(0, 90) + hr(1, 95) + hr(2, 100)), [], 1000)!;
    expect(muscu.pointCount).toBe(3);
    expect(muscu.content).not.toContain('lat=');
    // Une seule mesure, sans le point de l'arrêt : aucune durée, rien à garder.
    expect(recordedSessionGpx(baseActivity('muscu'), { segments: [], heart: [[{ timeMs: T0, heartRateBpm: 90 }]] }, 1000)).toBeNull();
    expect(recordedSessionGpx(baseActivity('muscu'), { segments: [], heart: [[{ timeMs: T0, heartRateBpm: 90 }, { timeMs: T0 + 500 }]] }, 1000)?.pointCount).toBe(1);
    const clockOnly = journalHeaderLine('muscu', T0, undefined, { withoutBelt: true });
    expect(sessionFromJournal(parseJournal(clockOnly + hr(0) + hr(0.5)), [], 1000)).toBeNull();
    expect(sessionFromJournal(parseJournal(clockOnly + hr(0) + hr(1)), [], 1000)?.pointCount).toBe(0);
  });

  it('appareil de l’en-tête marqué ceinture ou montre (lot 341) : dit s’il a donné une FC, avec ou sans position', () => {
    const wrist = { address: 'a', name: 'b', kind: 'montre' as const };
    const hr = [0, 1, 2].map((s) => journalHeartRateLine({ timeMs: T0 + s * 1000, heartRateBpm: 90 })).join('');
    const positions = (heartRateBpm?: number) => [0, 1, 2]
      .map((s) => journalFixLine({ timeMs: T0 + s * 1000, lat: 43 + s * 1e-5, lon: 3, ...(heartRateBpm !== undefined && { heartRateBpm }) })).join('');
    const device = (sport: 'muscu' | 'running', belt: { address: string; name: string } | undefined, lines: string) =>
      sessionFromJournal(parseJournal(journalHeaderLine(sport, T0, undefined, { belt }) + lines), [], 1000)!.hrDevice;
    expect(device('muscu', wrist, hr)).toBe('montre');
    expect(device('running', wrist, positions(120))).toBe('montre');
    expect(device('running', wrist, positions())).toBeNull();
    expect(device('running', { address: 'a', name: 'b' }, positions(120))).toBeNull();
    expect(device('muscu', undefined, hr)).toBeNull();
  });

  it('horloge du téléphone en avance sur l’heure du GPS : les repères du début restent', () => {
    const parsed = parseJournal(journalAt(1, 60, journalHeaderLine('kite', T0 + 5000)));
    expect(journalExtras(parsed, true).marks.map((m) => m.timeMs)).toEqual([T0 + 1000]);
  });

  it('heure de la coupure : le dernier point, rien après « Arrêter »', () => {
    const text = journalAt(1, 20);
    expect(interruptedAtMs(parseJournal(text))).toBe(T0 + 19_000);
    expect(interruptedAtMs(parseJournal(text + journalStopLine(T0 + 25_000)))).toBeNull();
    expect(interruptedAtMs(parseJournal(journalHeaderLine('kite', T0)))).toBe(T0);
  });

  it('arrêtée seule par la garde du service (lot 232, étape 2) : l’heure de la garde, ligne « stop » comprise', () => {
    const stopped = journalAt(1, 20) + journalStopLine(T0 + 3_620_000);
    expect(interruptedAtMs(parseJournal(stopped), { atMs: T0 + 3_620_000 })).toBe(T0 + 3_620_000);
  });

  it('ce que dit l’analyse : la coupure, ou l’arrêt par la garde et sa raison, durées de la garde du profil', () => {
    expect(interruptedNotice(T0)).toMatch(/^Enregistrement interrompu à \d\d:\d\d:\d\d : le téléphone ou l'application s'est arrêté/);
    expect(interruptedNotice(T0, 'still')).toMatch(/^Enregistrement arrêté seul à \d\d:\d\d:\d\d : application fermée, le téléphone n'avait pas bougé depuis 1 h 00\.$/);
    expect(interruptedNotice(T0, 'timeout')).toMatch(/^Enregistrement arrêté seul à \d\d:\d\d:\d\d, 12 h 00 après la fermeture de l'application\.$/);
  });
});
