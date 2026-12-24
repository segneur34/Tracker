import { describe, expect, it } from 'vitest';
import type { LocationFix } from '../platform/location';
import {
  EMPTY_RECORDING_STATS,
  addFixAfterManualPause,
  addFixToStats,
  chronoStartMs,
  displayedDurationMs,
  evaluateAutoPause,
  fixesFromRawPoints,
  isAutoPause,
  isManualPause,
  receivedFixRole,
  isNewerFix,
  isRecordingSession,
  keepClockTick,
  keepHeartRateSample,
  nothingToKeep,
  withStopPoint,
  recordingDurationMs,
  roundFix,
  sessionFileName,
  sessionTitle,
  shouldFlushJournal,
  segmentCount,
  splitIntoSegments,
} from './session';

const T0 = Date.UTC(2026, 8, 23, 12, 0, 0);
const fixAt = (s: number, extra: Partial<LocationFix> = {}): LocationFix => ({
  timeMs: T0 + s * 1000,
  lat: 43.5,
  lon: 3.9,
  ...extra,
});

describe('isNewerFix', () => {
  it('accepte la première position', () => {
    expect(isNewerFix(null, fixAt(0))).toBe(true);
  });

  it('écarte une position redélivrée ou plus ancienne, garde la suivante', () => {
    expect(isNewerFix(T0, fixAt(0))).toBe(false);
    expect(isNewerFix(T0, fixAt(-1))).toBe(false);
    expect(isNewerFix(T0, fixAt(1))).toBe(true);
  });
});

describe('roundFix', () => {
  it('arrondit à la résolution utile sans inventer de valeur', () => {
    const rounded = roundFix({
      timeMs: T0 + 0.4,
      lat: 43.123456789,
      lon: -3.987654321,
      accuracyM: 4.26,
      speedMs: 5.4321,
      bearingDeg: 271.26,
    });
    expect(rounded).toEqual({
      timeMs: T0,
      lat: 43.123457,
      lon: -3.987654,
      accuracyM: 4.3,
      altitudeM: undefined,
      speedMs: 5.43,
      bearingDeg: 271.3,
    });
  });
});

describe('splitIntoSegments', () => {
  const fixes = [fixAt(0), fixAt(1), fixAt(2), fixAt(3)];

  it('rend un seul segment sans coupure', () => {
    expect(splitIntoSegments(fixes, [])).toEqual([fixes]);
  });

  it('découpe aux indices donnés', () => {
    expect(splitIntoSegments(fixes, [2])).toEqual([fixes.slice(0, 2), fixes.slice(2)]);
  });

  it('accepte des coupures non triées, dédoublonnées', () => {
    expect(splitIntoSegments(fixes, [3, 1, 1])).toEqual([fixes.slice(0, 1), fixes.slice(1, 3), fixes.slice(3)]);
  });

  it('ignore les coupures hors bornes, sans segment vide', () => {
    expect(splitIntoSegments(fixes, [0, -1, 4, 99])).toEqual([fixes]);
  });

  it('rend un tableau vide pour une trace vide', () => {
    expect(splitIntoSegments([], [1])).toEqual([]);
  });
});

describe('receivedFixRole', () => {
  it('garde ou soumet à la pause automatique hors pause manuelle ; en pause manuelle, la carte seule ; ignore au repos', () => {
    expect(receivedFixRole({ status: 'starting', pausedReason: null })).toBe('evaluate');
    expect(receivedFixRole({ status: 'recording', pausedReason: null })).toBe('evaluate');
    expect(receivedFixRole({ status: 'paused', pausedReason: 'auto' })).toBe('evaluate');
    expect(receivedFixRole({ status: 'paused', pausedReason: 'manual' })).toBe('show');
    expect(receivedFixRole({ status: 'stopping', pausedReason: null })).toBe('ignore');
    expect(receivedFixRole({ status: 'idle', pausedReason: null })).toBe('ignore');
  });
});

describe('segmentCount', () => {
  it('compte les segments que splitIntoSegments rendrait', () => {
    const fixes = [fixAt(0), fixAt(1), fixAt(2), fixAt(3)];
    for (const breaks of [[], [2], [3, 1, 1], [0, -1, 4, 99], [1, 2, 3]]) {
      expect(segmentCount(fixes.length, breaks)).toBe(splitIntoSegments(fixes, breaks).length);
    }
    expect(segmentCount(0, [1])).toBe(0);
  });
});

describe('evaluateAutoPause', () => {
  const settings = { speedMs: 0.3, delayS: 60 };

  it('désactivée si le seuil est nul ou négatif', () => {
    expect(evaluateAutoPause(false, null, fixAt(0, { speedMs: 0 }), { speedMs: 0, delayS: 60 }))
      .toEqual({ event: 'none', belowSinceMs: null });
  });

  it('ne change rien sans vitesse connue, en enregistrement ou en pause', () => {
    expect(evaluateAutoPause(false, 1000, fixAt(1), settings)).toEqual({ event: 'none', belowSinceMs: 1000 });
    expect(evaluateAutoPause(true, null, fixAt(1), settings)).toEqual({ event: 'none', belowSinceMs: null });
  });

  it('ancre la première position sous le seuil, sans déclencher tout de suite', () => {
    const fix = fixAt(10, { speedMs: 0.1 });
    expect(evaluateAutoPause(false, null, fix, settings)).toEqual({ event: 'none', belowSinceMs: fix.timeMs });
  });

  it('ne déclenche pas juste avant le délai, déclenche pile au délai', () => {
    const since = T0;
    const before = { timeMs: since + 59_000, lat: 43.5, lon: 3.9, speedMs: 0.1 };
    const at = { timeMs: since + 60_000, lat: 43.5, lon: 3.9, speedMs: 0.1 };
    expect(evaluateAutoPause(false, since, before, settings)).toEqual({ event: 'none', belowSinceMs: since });
    expect(evaluateAutoPause(false, since, at, settings)).toEqual({ event: 'pause', belowSinceMs: null });
  });

  it('remet le compteur à zéro dès une vitesse au-dessus du seuil', () => {
    expect(evaluateAutoPause(false, T0, fixAt(5, { speedMs: 1 }), settings)).toEqual({ event: 'none', belowSinceMs: null });
  });

  it('ne reprend pas tant que la vitesse reste sous le seuil', () => {
    expect(evaluateAutoPause(true, null, fixAt(5, { speedMs: 0.1 }), settings)).toEqual({ event: 'none', belowSinceMs: null });
  });

  it('reprend dès qu\'une position dépasse le seuil', () => {
    expect(evaluateAutoPause(true, null, fixAt(5, { speedMs: 1 }), settings)).toEqual({ event: 'resume', belowSinceMs: null });
  });
});

describe('fixesFromRawPoints', () => {
  it('reprend heure, position, altitude, vitesse et FC, et écarte un point sans heure lisible', () => {
    const fixes = fixesFromRawPoints([
      { lat: 43.5, lon: 3.9, time: '2026-09-23T12:00:00Z', ele: 12, speedMs: 4.2, hr: 150 },
      { lat: 43.6, lon: 3.8, time: 'pas une date' },
      { lat: 43.7, lon: 3.7, time: new Date(T0 + 1000) },
    ]);
    expect(fixes).toEqual([
      { timeMs: T0, lat: 43.5, lon: 3.9, altitudeM: 12, speedMs: 4.2, heartRateBpm: 150 },
      { timeMs: T0 + 1000, lat: 43.7, lon: 3.7, altitudeM: undefined, speedMs: undefined },
    ]);
  });
});

describe('addFixToStats', () => {
  it('compte les points, la durée, le plus long trou et la dernière précision', () => {
    const stats = [fixAt(0, { accuracyM: 8 }), fixAt(1), fixAt(2, { accuracyM: 3 }), fixAt(47, { accuracyM: 5 }), fixAt(48)]
      .reduce(addFixToStats, EMPTY_RECORDING_STATS);
    expect(stats.pointCount).toBe(5);
    expect(stats.firstMs).toBe(T0);
    expect(stats.lastMs).toBe(T0 + 48_000);
    expect(stats.longestGapS).toBe(45);
    expect(stats.lastAccuracyM).toBeNull();
  });
});

describe('recordingDurationMs', () => {
  it("vaut zéro avant la première position, puis l'écart entre la première et la dernière", () => {
    expect(recordingDurationMs(EMPTY_RECORDING_STATS)).toBe(0);
    expect(recordingDurationMs(addFixToStats(EMPTY_RECORDING_STATS, fixAt(0)))).toBe(0);
    const stats = [fixAt(0), fixAt(1), fixAt(3725)].reduce(addFixToStats, EMPTY_RECORDING_STATS);
    expect(recordingDurationMs(stats)).toBe(3_725_000);
  });
});

describe('pause manuelle et durée (lot 158)', () => {
  const before = [fixAt(0), fixAt(60)].reduce(addFixToStats, EMPTY_RECORDING_STATS);
  const wall = 9_000_000;

  it('la durée se fige pendant la pause et ne rattrape rien à la reprise', () => {
    // Pause à 60 s, reprise 300 s plus tard : le premier point gardé arrive à 360 s.
    const frozen = { sinceMs: wall, frozenAtMs: wall };
    expect(displayedDurationMs(before, frozen, wall + 300_000)).toBe(60_000);
    const resumed = addFixAfterManualPause(before, fixAt(360));
    expect(displayedDurationMs(resumed, null, wall + 300_000)).toBe(60_000);
    const later = addFixToStats(resumed, fixAt(361));
    expect(recordingDurationMs(later)).toBe(61_000);
  });

  it('plusieurs pauses s’additionnent, aucune durée négative', () => {
    const once = addFixAfterManualPause(before, fixAt(360));
    const twice = addFixAfterManualPause(addFixToStats(once, fixAt(400)), fixAt(1000));
    expect(recordingDurationMs(twice)).toBe(100_000);
    expect(recordingDurationMs({ ...before, manualPausedMs: 10_000_000 })).toBe(0);
  });

  it('une pause automatique devenue manuelle garde sa part comptée', () => {
    // Automatique de 60 s à 160 s (100 s comptées), manuelle de 160 s à 360 s.
    const resumed = addFixAfterManualPause(before, fixAt(360), 100_000);
    expect(recordingDurationMs(resumed)).toBe(60_000 + 100_000);
  });

  it('une pause automatique seule reste comptée : addFixToStats ne retranche rien', () => {
    expect(recordingDurationMs(addFixToStats(before, fixAt(360)))).toBe(360_000);
  });
});

describe('displayedDurationMs', () => {
  const stats = [fixAt(0), fixAt(600)].reduce(addFixToStats, EMPTY_RECORDING_STATS);
  const wall = 5_000_000;

  it('suit les positions hors pause', () => {
    expect(displayedDurationMs(stats, null, wall)).toBe(600_000);
  });

  it("tourne en pause automatique, à l'horloge du téléphone", () => {
    const pause = { sinceMs: wall, frozenAtMs: null };
    expect(displayedDurationMs(stats, pause, wall)).toBe(600_000);
    expect(displayedDurationMs(stats, pause, wall + 240_000)).toBe(840_000);
    // Horloge en retard sur le début de la pause : jamais en dessous des positions.
    expect(displayedDurationMs(stats, pause, wall - 1000)).toBe(600_000);
  });

  it("reste figée en pause manuelle, la pause automatique d'avant comprise", () => {
    expect(displayedDurationMs(stats, { sinceMs: wall, frozenAtMs: wall }, wall + 999_000)).toBe(600_000);
    expect(displayedDurationMs(stats, { sinceMs: wall, frozenAtMs: wall + 60_000 }, wall + 999_000)).toBe(660_000);
  });
});

describe('chronoStartMs : le chronomètre de la notification dit la durée de la page (lot 338)', () => {
  /** Points de `from` à `to` secondes, à `hz`, sur des statistiques en cours. */
  const run = (stats: typeof EMPTY_RECORDING_STATS, from: number, to: number, hz: number) => {
    let next = stats;
    for (let k = Math.round(from * hz); k <= Math.round(to * hz); k++) next = addFixToStats(next, fixAt(k / hz));
    return next;
  };
  /** Ce qu'Android affiche : il compte seul depuis l'instant donné. */
  const chronoMs = (stats: typeof EMPTY_RECORDING_STATS, resumePending: boolean, nowMs: number) => nowMs - chronoStartMs(stats, resumePending, nowMs)!;

  it('aucun avant le premier point', () => {
    expect(chronoStartMs(EMPTY_RECORDING_STATS, false, T0)).toBeNull();
    expect(chronoStartMs(EMPTY_RECORDING_STATS, true, T0)).toBeNull();
  });

  it.each([1, 5])('à %i Hz : 10 min, pause manuelle de 15 min, 1 min de plus : 11:00, comme la page', (hz) => {
    const before = run(EMPTY_RECORDING_STATS, 0, 600, hz);
    const after = run(addFixAfterManualPause(before, fixAt(1500)), 1500 + 1 / hz, 1560, hz);
    const now = T0 + 1_560_000;
    expect(chronoMs(after, false, now)).toBe(660_000);
    expect(chronoMs(after, false, now)).toBe(displayedDurationMs(after, null, now));
  });

  it('une pause automatique reste comptée, avant ou après une pause manuelle', () => {
    const auto = addFixToStats(run(EMPTY_RECORDING_STATS, 0, 60, 1), fixAt(360));
    expect(chronoStartMs(auto, false, T0 + 360_000)).toBe(T0);
    expect(chronoMs(auto, false, T0 + 360_000)).toBe(360_000);
    // Automatique de 60 s à 160 s (comptée), devenue manuelle jusqu'à 360 s.
    const both = addFixAfterManualPause(run(EMPTY_RECORDING_STATS, 0, 60, 1), fixAt(360), 100_000);
    expect(chronoMs(both, false, T0 + 360_000)).toBe(160_000);
  });

  it('reprise sans point encore gardé : repart de la durée figée, sans sauter de la pause ; le premier point la confirme', () => {
    const before = run(EMPTY_RECORDING_STATS, 0, 600, 1);
    const resumedAt = T0 + 1_500_000;
    expect(chronoMs(before, true, resumedAt)).toBe(600_000);
    // Le même départ, lu 2 s plus tard par Android : la durée tourne.
    expect(resumedAt + 2000 - chronoStartMs(before, true, resumedAt)!).toBe(602_000);
    const first = addFixAfterManualPause(before, { timeMs: resumedAt + 2000 });
    expect(chronoMs(first, false, resumedAt + 2000)).toBe(600_000);
  });
});

describe('shouldFlushJournal', () => {
  it('écrit à la première position puis toutes les N secondes de trace', () => {
    expect(shouldFlushJournal(null, T0, 10)).toBe(true);
    expect(shouldFlushJournal(T0, T0 + 9_999, 10)).toBe(false);
    expect(shouldFlushJournal(T0, T0 + 10_000, 10)).toBe(true);
  });

  it('écrit au premier point qui suit une coupure, sans attendre', () => {
    expect(shouldFlushJournal(T0, T0 + 600_000, 10)).toBe(true);
  });
});

describe('sessionFileName et sessionTitle', () => {
  // Construite à l'heure locale : le test ne dépend pas du fuseau de la machine.
  const start = new Date(2026, 8, 3, 9, 5, 7).getTime();

  it('nomme le fichier par la date et l\'heure locales du premier point', () => {
    expect(sessionFileName(start, 'wingfoil')).toBe('2026-09-03_09-05-07_wingfoil.gpx');
  });

  it('titre la session par son activité et l\'heure à la minute', () => {
    expect(sessionTitle(start, 'Trail')).toBe('Trail, 03/09/2026 09:05');
  });
});

describe('mesures de la ceinture sans position (muscu, lot I du 25/10)', () => {
  const T = Date.UTC(2026, 9, 28, 18, 0, 0);
  it('une par intervalle au plus, ni hors contact ni sans FC', () => {
    expect(keepHeartRateSample(null, { bpm: 92.4, timeMs: T + 0.4, contact: true }, 1000)).toEqual({ timeMs: T, heartRateBpm: 92 });
    expect(keepHeartRateSample(T, { bpm: 92, timeMs: T + 700, contact: null }, 1000)).toBeNull();
    // Gigue Bluetooth : 998 ms après la dernière, la mesure est gardée (tolérance d'un quart d'intervalle).
    expect(keepHeartRateSample(T, { bpm: 92, timeMs: T + 998, contact: null }, 1000)).toEqual({ timeMs: T + 998, heartRateBpm: 92 });
    expect(keepHeartRateSample(T, { bpm: 92, timeMs: T + 1000, contact: null }, 1000)).toEqual({ timeMs: T + 1000, heartRateBpm: 92 });
    expect(keepHeartRateSample(null, { bpm: 92, timeMs: T, contact: false }, 1000)).toBeNull();
    expect(keepHeartRateSample(null, { bpm: 0, timeMs: T, contact: true }, 1000)).toBeNull();
  });

  it('le point de l’arrêt prolonge le dernier segment, pas avant la dernière mesure', () => {
    const segments = [[{ timeMs: T, heartRateBpm: 90 }], [{ timeMs: T + 60_000, heartRateBpm: 100 }]];
    expect(withStopPoint(segments, T + 65_000)).toEqual([segments[0], [{ timeMs: T + 60_000, heartRateBpm: 100 }, { timeMs: T + 65_000 }]]);
    expect(withStopPoint(segments, T + 60_000)).toBe(segments);
    expect(withStopPoint([], T)).toEqual([]);
  });
});

describe('keepClockTick : muscu sans ceinture (lot 210)', () => {
  const T = Date.UTC(2026, 10, 11, 18, 0, 0);
  it('un point d’heure seule, sans FC, au plus un par intervalle', () => {
    expect(keepClockTick(null, T + 0.4, 1000)).toEqual({ timeMs: T });
    expect(keepClockTick(T, T + 700, 1000)).toBeNull();
    // Même tolérance que la ceinture : un minuteur qui tombe 2 ms trop tôt garde son point.
    expect(keepClockTick(T, T + 998, 1000)).toEqual({ timeMs: T + 998 });
    expect(keepClockTick(T, T + 1000, 1000)).toEqual({ timeMs: T + 1000 });
    expect(keepClockTick(null, NaN, 1000)).toBeNull();
  });

  /** Points gardés d'un minuteur qui bat toutes les `everyMs`, sur `spanMs`, à l'intervalle `minIntervalMs`. */
  const ticks = (everyMs: number, spanMs: number, minIntervalMs: number) => {
    const kept: number[] = [];
    for (let t = 0; t <= spanMs; t += everyMs) {
      const tick = keepClockTick(kept.length > 0 ? kept[kept.length - 1] : null, T + t, minIntervalMs);
      if (tick) kept.push(tick.timeMs);
    }
    return kept;
  };

  it('à 1 Hz comme à 5 Hz, la durée couverte est la même : elle vient de l’heure des points', () => {
    const at1Hz = ticks(1000, 60_000, 1000);
    const at5Hz = ticks(200, 60_000, 200);
    expect(at1Hz).toHaveLength(61);
    expect(at5Hz).toHaveLength(301);
    expect(at1Hz[at1Hz.length - 1] - at1Hz[0]).toBe(60_000);
    expect(at5Hz[at5Hz.length - 1] - at5Hz[0]).toBe(60_000);
  });

  it('un minuteur trop rapide ne garde qu’un point par intervalle ; ralenti (écran éteint), chaque battement compte', () => {
    expect(ticks(500, 10_000, 1000)).toHaveLength(11);
    // Une seule battue par minute : peu de points, la même durée.
    const slow = ticks(60_000, 600_000, 1000);
    expect(slow).toHaveLength(11);
    expect(slow[slow.length - 1] - slow[0]).toBe(600_000);
  });
});

describe('états de l’enregistreur', () => {
  const cases = [
    { status: 'idle', pausedReason: null },
    { status: 'starting', pausedReason: null },
    { status: 'recording', pausedReason: null },
    { status: 'paused', pausedReason: 'manual' as const },
    { status: 'paused', pausedReason: 'auto' as const },
    { status: 'stopping', pausedReason: null },
  ];

  it('dit si une session est en cours, en pause manuelle ou automatique', () => {
    expect(cases.map(isRecordingSession)).toEqual([false, true, true, true, true, false]);
    expect(cases.map(isManualPause)).toEqual([false, false, false, true, false, false]);
    expect(cases.map(isAutoPause)).toEqual([false, false, false, false, true, false]);
  });

  it('suit les écritures d’avant', () => {
    for (const c of cases) {
      expect(isRecordingSession(c)).toBe(c.status === 'starting' || c.status === 'recording' || c.status === 'paused');
      expect(isManualPause(c)).toBe(c.status === 'paused' && c.pausedReason === 'manual');
      expect(isAutoPause(c)).toBe(c.status === 'paused' && c.pausedReason === 'auto');
    }
  });
});

describe('nothingToKeep (lot 67, sorti de useRecorder)', () => {
  it('parle des positions, ou sans position (muscu) d’une session trop courte', () => {
    expect(nothingToKeep('running')).toBe('Moins de deux positions reçues : rien à enregistrer.');
    expect(nothingToKeep(null)).toBe('Moins de deux positions reçues : rien à enregistrer.');
    expect(nothingToKeep('muscu')).toBe('Session trop courte : rien à enregistrer.');
  });
});
