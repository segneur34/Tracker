import { describe, expect, it } from 'vitest';
import { WATCH_DIR } from '../core/folderNames';
import { escapeXmlText } from '../core/xml';
import { buildGpx } from '../recording/gpxWriter';
import type { IntervalSeries } from '../recording/intervalTimer';
import { sessionRecord } from '../test/record.fixture';
import { isAppMemoryFile } from './resetPlan';
import { isFitFileName, isGpxFileName } from './record';
import { planReconcile } from './reconcile';
import { bundleSessionGpx, unbundleSessionGpx } from './sessionBundle';
import { syncFileRole } from './syncBase';
import { coveredByPhone } from './watchIntake';
import {
  WATCH_TRACE_KEEP_MS, WATCH_TRACE_LOG_PATH, keepsFiledTrace, parseWatchTraceLog, readWatchTraceName, sameWatchTraces,
  serializeWatchTraceLog, watchDistanceOf, watchIntervalsOf, watchTraceName, watchTracePath, watchTracePurge, watchTracesIn, watchTracesOf,
  type WatchTraceLog,
} from './watchTraces';

const T0 = Date.UTC(2026, 11, 13, 9, 0, 0);
const MIN = 60_000;
const DAY = 86_400_000;
const span = (fromMin: number, toMin: number) => ({ startMs: T0 + fromMin * MIN, endMs: T0 + toMin * MIN });
const trace = (fromMin: number, toMin: number) => ({ ...span(fromMin, toMin), name: watchTraceName(span(fromMin, toMin)) });
const log = (patch: Partial<WatchTraceLog> = {}): WatchTraceLog => ({ trashLeft: [], alone: {}, ...patch });

/** GPX de `seconds` secondes à `hz` points par seconde. */
const gpx = (seconds: number, hz = 1, name = 'Course'): string =>
  `<gpx><trk><name>${name}</name><trkseg>${Array.from({ length: seconds * hz }, (_, i) => `<trkpt lat="43.6" lon="${3.8 + i * 1e-5}"/>`).join('')}</trkseg></trk></gpx>`;

/** GPX de `count` points écrit par l'application, avec ou sans la distance de la montre. */
const written = (count: number, watchDistanceM?: number): string =>
  buildGpx([Array.from({ length: count }, (_, i) => ({ timeMs: T0 + i * 200, lat: 43.6, lon: 3.8 + i * 1e-5 }))], { name: 'Course', sport: 'running', watchDistanceM });

describe('nom d\'une trace de la montre', () => {
  it('dit son début et sa fin, et se relit', () => {
    const name = watchTraceName(span(0, 60));
    expect(name).toBe(`${T0}-${T0 + 60 * MIN}.gpx-montre`);
    expect(readWatchTraceName(name)).toEqual({ name, ...span(0, 60) });
    expect(watchTracePath(name)).toBe(`montre/${name}`);
  });

  it('un autre fichier n\'en est pas un : suivi, écriture en cours, fin avant le début, nom d\'une session', () => {
    for (const name of [
      'suivi.json', `${T0}-${T0 + 1}.gpx`, `${T0}-${T0 - 1}.gpx-montre`, `${T0}.gpx-montre`, `${T0}-${T0 + 1}.gpx-montre.tracker-tmp`,
      `a${T0}-${T0 + 1}.gpx-montre`, '../1-2.gpx-montre', '99999999999999999999-99999999999999999999.gpx-montre',
    ]) expect(readWatchTraceName(name), name).toBeNull();
    const entries = [
      { name: watchTraceName(span(0, 5)), kind: 'file' as const }, { name: 'suivi.json', kind: 'file' as const },
      { name: watchTraceName(span(5, 9)), kind: 'directory' as const },
    ];
    expect(watchTracesIn(entries)).toEqual([trace(0, 5)]);
  });
});

/**
 * Un programme ou un téléphone d'avant le lot 296 devant `montre/` : ce qu'il regarde (l'extension, le dossier) n'a pas
 * changé depuis, et ces fonctions sont les siennes.
 */
describe('un ancien appareil devant `montre/`', () => {
  const name = watchTraceName(span(0, 60));

  it('ne prend une trace ni pour une session ni pour un fichier de montre, même en important tout le dossier', () => {
    expect(isGpxFileName(name)).toBe(false);
    expect(isFitFileName(name)).toBe(false);
    expect(/\.(json|imu)$/i.test(name)).toBe(false);
  });

  it('ne lit que `sessions/` et la racine : le sous-dossier est ignoré', () => {
    const root = [{ name: WATCH_DIR, kind: 'directory' as const, size: 0, mtimeMs: 0 }, { name, kind: 'file' as const, size: 9, mtimeMs: 1 }];
    const plan = planReconcile([], root, {});
    expect(plan).toMatchObject({ gpxFiles: [], rootGpx: [], tooLarge: [] });
  });

  it('ne les synchronise pas', () => {
    for (const path of [watchTracePath(name), WATCH_TRACE_LOG_PATH, `montre/${T0}-${T0 + 1}.gpx`]) expect(syncFileRole(path), path).toBe('ignored');
  });

  it('« Tout supprimer » les reconnaît, et rien d\'autre dans `montre/`', () => {
    expect(isAppMemoryFile(WATCH_DIR, name)).toBe(true);
    expect(isAppMemoryFile(WATCH_DIR, `${name}.tracker-tmp`)).toBe(true);
    expect(isAppMemoryFile(WATCH_DIR, 'suivi.json')).toBe(true);
    for (const other of ['notes.txt', 'a.gpx', 'photo.gpx-montre', 'autre.json']) expect(isAppMemoryFile(WATCH_DIR, other), other).toBe(false);
  });
});

describe('sortie couverte par le téléphone', () => {
  const phone = (from: number, to: number) => ({ ...span(from, to), source: 'enregistrement' as const, sport: null });

  it('dès la moitié, tous ses enregistrements comptés ensemble ; jamais par une session importée', () => {
    expect(coveredByPhone(span(0, 60), [phone(30, 60)])).toBe(true);
    expect(coveredByPhone(span(0, 60), [phone(31, 60)])).toBe(false);
    // Partis au même instant : la même sortie, quelle que soit la part.
    expect(coveredByPhone(span(0, 60), [phone(0, 1)])).toBe(true);
    // Une montre pour deux sessions du téléphone.
    expect(coveredByPhone(span(0, 60), [phone(0, 20), phone(40, 60)])).toBe(true);
    expect(coveredByPhone(span(0, 60), [{ ...span(0, 60), source: 'import', sport: null }])).toBe(false);
    expect(coveredByPhone(span(0, 60), [])).toBe(false);
  });
});

describe('traces d\'une session', () => {
  it('celles qui la recouvrent ; une même trace vaut pour les deux sessions du téléphone', () => {
    const traces = [trace(0, 60), trace(100, 160)];
    expect(watchTracesOf(span(5, 20), traces)).toEqual([traces[0]]);
    expect(watchTracesOf(span(30, 55), traces)).toEqual([traces[0]]);
    expect(watchTracesOf(span(61, 99), traces)).toEqual([]);
  });
});

describe('trace déjà rangée', () => {
  it('même début et au moins la même fin', () => {
    const traces = [trace(0, 60), trace(0, 20), trace(100, 160)];
    expect(sameWatchTraces(span(0, 30), traces)).toEqual([traces[0]]);
    expect(sameWatchTraces(span(0, 60), traces)).toEqual([traces[0]]);
    expect(sameWatchTraces(span(1, 30), traces)).toEqual([]);
  });

  it('gardée si elle est identique ou plus complète, à 1 Hz comme à 5 Hz ; vide, coupée ou absente, à réécrire', () => {
    for (const hz of [1, 5]) {
      const full = gpx(60, hz);
      expect(keepsFiledTrace(full, full)).toBe(true);
      expect(keepsFiledTrace(gpx(61, hz), full)).toBe(true);
      expect(keepsFiledTrace(gpx(59, hz), full)).toBe(false);
      expect(keepsFiledTrace(gpx(60, hz, 'Autre'), full)).toBe(false);
      expect(keepsFiledTrace('', full)).toBe(false);
      expect(keepsFiledTrace(null, full)).toBe(false);
    }
  });

  it('à nombre de points égal, celle qui a la distance de la montre reste, dans les deux ordres', () => {
    for (const hz of [1, 5]) {
      const fromFit = written(60 * hz, 5240.06);
      const fromTrash = written(60 * hz);
      expect(keepsFiledTrace(fromFit, fromTrash)).toBe(true);
      expect(keepsFiledTrace(fromTrash, fromFit)).toBe(false);
      // Une distance de 0 m en est une.
      expect(keepsFiledTrace(written(60 * hz, 0), fromTrash)).toBe(true);
      // Deux distances différentes : la dernière lue, comme avant.
      expect(keepsFiledTrace(written(60 * hz, 5000), fromFit)).toBe(false);
      // Plus de points l'emporte toujours, avec ou sans distance.
      expect(keepsFiledTrace(written(60 * hz + 1), fromFit)).toBe(true);
      expect(keepsFiledTrace(written(60 * hz - 1, 5240.06), fromTrash)).toBe(false);
    }
  });
});

describe('distance que la montre affiche', () => {
  it('relue au centimètre ; `null` sans elle, illisible, ou écrite ailleurs qu\'en tête de la trace', () => {
    for (const meters of [5240.06, 0, 42_195]) expect(watchDistanceOf(written(3, meters))).toBe(meters);
    expect(watchDistanceOf(written(3))).toBeNull();
    expect(watchDistanceOf('')).toBeNull();
    for (const bad of ['', 'abc', '-3', 'Infinity']) expect(watchDistanceOf(written(3, 12).replace('>12<', `>${bad}<`)), bad).toBeNull();
    const cut = written(3, 5240.06);
    expect(watchDistanceOf(cut.slice(0, cut.indexOf('5240') + 3))).toBeNull();
    const tag = '<tracker:watchDistanceM>7</tracker:watchDistanceM>';
    expect(watchDistanceOf(written(3).replace('</trkseg>', `</trkseg>${tag}`))).toBeNull();
    expect(watchDistanceOf(written(3).replaceAll('Course', escapeXmlText(tag)))).toBeNull();
  });

  it('un GPX partagé avec sa fiche la garde, et redonne la trace d\'origine à l\'octet', () => {
    const gpxText = written(3, 5240.06);
    const shared = bundleSessionGpx(gpxText, sessionRecord({ name: 'Footing du port' }), null);
    expect(watchDistanceOf(shared)).toBe(5240.06);
    expect(unbundleSessionGpx(shared).gpx).toBe(gpxText);
  });
});

describe('répétitions de la montre gardées dans la trace (élément 355)', () => {
  const SERIES: IntervalSeries[] = [{ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail', rep: 1, startMs: T0, endMs: T0 + MIN }] }];
  const withSeries = (count: number, watchIntervals: IntervalSeries[] = SERIES): string => buildGpx(
    [Array.from({ length: count }, (_, i) => ({ timeMs: T0 + i * 200, lat: 43.6, lon: 3.8 + i * 1e-5 }))],
    { name: 'Course', sport: 'running', watchDistanceM: 12, watchIntervals },
  );

  it('relues ; vide sans elles, abîmées, ou écrites ailleurs qu\'en tête de la trace', () => {
    expect(watchIntervalsOf(withSeries(3))).toEqual(SERIES);
    expect(watchDistanceOf(withSeries(3))).toBe(12);
    for (const none of ['', written(3), written(3, 12), withSeries(3, [])]) expect(watchIntervalsOf(none)).toEqual([]);
    const text = /<tracker:intervals[^>]*>([^<]*)</.exec(withSeries(3))![1];
    for (const bad of ['', '{', '[]', '[{"laps":[]}]', text.slice(0, -4)]) expect(watchIntervalsOf(withSeries(3).replace(text, bad)), bad).toEqual([]);
    const tag = `<tracker:intervals>${text}</tracker:intervals>`;
    expect(watchIntervalsOf(written(3).replace('</trkseg>', `</trkseg>${tag}`))).toEqual([]);
  });

  it('la trace rangée reste si elle seule les a ; elle cède à la même qui les apporte, puis plus rien ne change', () => {
    expect(keepsFiledTrace(withSeries(3), written(3, 12))).toBe(true);
    expect(keepsFiledTrace(written(3, 12), withSeries(3))).toBe(false);
    expect(keepsFiledTrace(withSeries(3), withSeries(3))).toBe(true);
    expect(keepsFiledTrace(withSeries(3), written(4, 12))).toBe(false);
  });

  it('un GPX partagé avec sa fiche les garde, et redonne la trace d\'origine à l\'octet', () => {
    const shared = bundleSessionGpx(withSeries(3), sessionRecord({ name: 'Footing du port' }), null);
    expect(watchIntervalsOf(shared)).toEqual(SERIES);
    expect(unbundleSessionGpx(shared).gpx).toBe(withSeries(3));
  });
});

describe('suivi des traces (`montre/suivi.json`)', () => {
  it('se relit ; absent, abîmé : neuf ; d\'une version plus récente : à ne pas toucher', () => {
    const kept = log({ trashLeft: ['1765612800000-1765610000000'], alone: { [trace(0, 60).name]: T0 } });
    for (const some of [kept, log(), log({ trashLeft: null })]) expect(parseWatchTraceLog(serializeWatchTraceLog(some))).toEqual(some);
    const fresh: WatchTraceLog = { trashLeft: null, alone: {} };
    for (const text of [null, '', '{abîmé', '[]', '{"format":"autre","version":1}']) expect(parseWatchTraceLog(text)).toEqual(fresh);
    expect(parseWatchTraceLog(serializeWatchTraceLog(kept).replace('"version": 1', '"version": 2'))).toBeNull();
    // Une date abîmée : cette trace seule repart de zéro.
    expect(parseWatchTraceLog(JSON.stringify({ format: 'tracker-montre', version: 1, corbeilleALire: ['d', 3], seules: { a: 'x', b: 5 } })))
      .toEqual({ trashLeft: ['d'], alone: { b: 5 } });
  });
});

describe('purge', () => {
  const lone = trace(0, 60);
  const held = trace(100, 160);

  it('une trace qu\'une session recouvre reste, et son décompte tombe', () => {
    expect(watchTracePurge([held], [span(150, 200)], log({ alone: { [held.name]: T0 - 90 * DAY } }), T0)).toEqual({ remove: [], alone: {} });
  });

  it('sans session, le décompte part de la première fois où elle est vue seule ; elle part après 30 jours pleins', () => {
    const first = watchTracePurge([lone, held], [span(100, 160)], log(), T0);
    expect(first).toEqual({ remove: [], alone: { [lone.name]: T0 } });
    const alone = log({ alone: first.alone });
    expect(watchTracePurge([lone, held], [span(100, 160)], alone, T0 + WATCH_TRACE_KEEP_MS)).toEqual({ remove: [], alone: first.alone });
    expect(watchTracePurge([lone, held], [span(100, 160)], alone, T0 + WATCH_TRACE_KEEP_MS + 1)).toEqual({ remove: [lone.name], alone: {} });
    expect(WATCH_TRACE_KEEP_MS).toBe(30 * DAY);
  });

  it('horloge reculée : jamais purgée en avance ; une trace disparue quitte le suivi', () => {
    expect(watchTracePurge([lone], [], log({ alone: { [lone.name]: T0 + 40 * DAY, parti: 3 } }), T0)).toEqual({ remove: [], alone: { [lone.name]: T0 + 40 * DAY } });
  });
});
