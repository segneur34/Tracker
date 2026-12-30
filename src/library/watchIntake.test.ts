import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import type { FitConversion } from './fitToGpx';
import {
  WATCH_IMPORT_KEEP_MS, classifyWatchFile, coveredShare, parseWatchImports, pruneWatchImports, spansOverlap, watchDuplicatesOf, watchFileAction,
  watchNotice, watchQuestionNeeded, watchReadFailure, watchWithdrawnNotice, type WatchFileClass, type WatchIntakeOutcome, type WatchLibrarySpan,
} from './watchIntake';

const T0 = Date.UTC(2026, 11, 7, 10, 0, 0);
const MIN = 60_000;

const session = (startMin: number, endMin: number, sport: SportType | null = 'surf'): FitConversion => ({
  kind: 'session', gpx: '', watch: null, startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN, sport, activityId: null, intervals: [],
});
const span = (startMin: number, endMin: number) => ({ startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN });

const OUTCOME: WatchIntakeOutcome = { imported: [], waiting: 0, waitingImported: 0, ignored: 0, refused: [], failed: 0, failedReason: null };

describe('chevauchement', () => {
  it('bornes : se toucher bord à bord ne chevauche pas, une minute de recouvrement si', () => {
    expect(spansOverlap(span(0, 60), span(60, 90))).toBe(false);
    expect(spansOverlap(span(60, 90), span(0, 60))).toBe(false);
    expect(spansOverlap(span(0, 61), span(60, 90))).toBe(true);
    expect(spansOverlap(span(10, 20), span(0, 90))).toBe(true);
    expect(spansOverlap(span(0, 90), span(10, 20))).toBe(true);
  });
});

describe('classement d’un fichier de la montre', () => {
  const phone = (from: number, to: number, sport: SportType | null = 'surf') => ({ ...span(from, to), source: 'enregistrement' as const, sport });
  const byHand = (from: number, to: number) => ({ ...span(from, to), source: 'import' as const, sport: 'surf' as const });
  const memory = [phone(0, 60), phone(120, 180)];

  it('séance sans position (muscu, nuit) oubliée en marche : elle ne couvre rien ; même début, toujours un doublon ; à classer, elle compte', () => {
    for (const sport of ['muscu', 'night-hr'] as const) {
      expect(classifyWatchFile(session(5, 50, 'running'), [phone(0, 60, sport)]), sport).toEqual({ kind: 'new', family: 'course' });
      expect(classifyWatchFile(session(0, 50, 'running'), [phone(0, 60, sport)]), sport).toEqual({ kind: 'duplicate' });
    }
    expect(classifyWatchFile(session(5, 50, 'running'), [phone(0, 60, null)])).toEqual({ kind: 'overlap', by: 'phone' });
  });

  it('pas une activité, refusé, illisible', () => {
    expect(classifyWatchFile({ kind: 'not-activity' }, memory)).toEqual({ kind: 'not-activity' });
    expect(classifyWatchFile({ kind: 'refused', reason: 'aucune position' }, memory)).toEqual({ kind: 'refused', reason: 'aucune position' });
    expect(classifyWatchFile({ kind: 'unreadable', reason: 'pas un FIT' }, memory)).toEqual({ kind: 'refused', reason: 'pas un FIT' });
  });

  it('même début qu\'une session importée : déjà dans la mémoire, même si la fin diffère, même si le téléphone la couvre aussi', () => {
    for (const end of [10, 60, 75, 200]) expect(classifyWatchFile(session(0, end), [byHand(0, 60)]), String(end)).toEqual({ kind: 'duplicate' });
    expect(classifyWatchFile(session(0, 60), [byHand(0, 60), phone(1, 60)])).toEqual({ kind: 'duplicate' });
    expect(classifyWatchFile(session(0, 60), [phone(0, 60), byHand(0, 60)])).toEqual({ kind: 'duplicate' });
  });

  it('même début que l\'enregistrement du téléphone (lot 377) : la même sortie, prise des deux côtés, même si le téléphone s\'est arrêté tôt', () => {
    expect(classifyWatchFile(session(0, 75), memory)).toEqual({ kind: 'overlap', by: 'phone' });
    expect(classifyWatchFile(session(120, 130), memory)).toEqual({ kind: 'overlap', by: 'phone' });
    expect(classifyWatchFile(session(0, 100), [phone(0, 5)])).toEqual({ kind: 'overlap', by: 'phone' });
    // Une milliseconde d'écart : la règle de la moitié, comme avant.
    expect(classifyWatchFile({ ...session(0, 100), startMs: T0 - 1 } as FitConversion, [phone(0, 5)])).toEqual({ kind: 'new', family: 'surf' });
    // Un enregistrement d'un seul instant ne couvre rien : rien à compléter, et le début reste pris.
    expect(classifyWatchFile(session(0, 100), [phone(0, 0)])).toEqual({ kind: 'duplicate' });
    // Une muscu au même début n'empêche pas de reconnaître la sortie que le téléphone couvre.
    expect(classifyWatchFile(session(0, 60), [phone(0, 5, 'muscu'), phone(6, 60)])).toEqual({ kind: 'overlap', by: 'phone' });
  });

  it('couverte par le téléphone dès la moitié : la même sortie, en attente ; juste en dessous : nouvelle', () => {
    expect(classifyWatchFile(session(-5, 30), memory)).toEqual({ kind: 'overlap', by: 'phone' });
    expect(classifyWatchFile(session(30, 90), memory)).toEqual({ kind: 'overlap', by: 'phone' });
    expect(classifyWatchFile(session(30.1, 90.2), memory)).toEqual({ kind: 'new', family: 'surf' });
    expect(classifyWatchFile(session(170, 200), memory)).toEqual({ kind: 'new', family: 'surf' });
  });

  it('deux enregistrements du téléphone à 30 % chacun comptent ensemble ; un seul ne suffit pas', () => {
    expect(classifyWatchFile(session(0, 100), [phone(-10, 30), phone(70, 120)])).toEqual({ kind: 'overlap', by: 'phone' });
    expect(classifyWatchFile(session(0, 100), [phone(-10, 30)])).toEqual({ kind: 'new', family: 'surf' });
  });

  it('couverte par une session importée : en attente aussi dès la moitié, dite autrement ; ses minutes ne s\'ajoutent pas à celles du téléphone', () => {
    expect(classifyWatchFile(session(0, 100), [byHand(50, 100)])).toEqual({ kind: 'overlap', by: 'import' });
    expect(classifyWatchFile(session(0, 100), [byHand(51, 100)])).toEqual({ kind: 'new', family: 'surf' });
    expect(classifyWatchFile(session(0, 100), [phone(-10, 30), byHand(70, 120)])).toEqual({ kind: 'new', family: 'surf' });
  });

  it('même résultat dans les deux ordres : gardée ici si et seulement si la synchronisation ne la retirerait pas', () => {
    for (const phones of [[phone(1, 50)], [phone(1, 51)], [phone(50, 90)], [phone(-10, 30), phone(70, 120)], [phone(-10, 24), phone(75, 120)], []]) {
      const kept = classifyWatchFile(session(0, 100), phones).kind === 'new';
      const sessions = [{ ...byHand(0, 100), file: 'm.gpx' }, ...phones.map((p, i) => ({ ...p, file: `t${i}.gpx` }))];
      expect(watchDuplicatesOf([T0], sessions).withdraw.length === 0, JSON.stringify(phones)).toBe(kept);
    }
  });

  it('sans chevauchement : nouvelle, avec la famille de son calcul (à classer : aucune)', () => {
    expect(classifyWatchFile(session(60, 120, 'running'), memory)).toEqual({ kind: 'new', family: 'course' });
    expect(classifyWatchFile(session(200, 260, 'wingfoil'), memory)).toEqual({ kind: 'new', family: 'voile' });
    expect(classifyWatchFile(session(200, 260, null), memory)).toEqual({ kind: 'new', family: null });
    expect(classifyWatchFile(session(200, 260), [])).toEqual({ kind: 'new', family: 'surf' });
  });
});

describe('question et réponses', () => {
  const nouvelle: WatchFileClass = { kind: 'new', family: 'surf' };
  const classes: WatchFileClass[] = [nouvelle, { kind: 'duplicate' }, { kind: 'overlap', by: 'phone' },{ kind: 'not-activity' }, { kind: 'refused', reason: 'x' }];

  it('une seule nouvelle sans question, deux avec', () => {
    expect(watchQuestionNeeded(classes)).toBe(false);
    expect(watchQuestionNeeded([...classes, nouvelle])).toBe(true);
    expect(watchQuestionNeeded([{ kind: 'duplicate' }, { kind: 'overlap', by: 'phone' }, { kind: 'overlap', by: 'import' }])).toBe(false);
  });

  it('« Tout importer » : les nouvelles importées, le chevauchement en attente, le reste vu', () => {
    expect(classes.map((c) => watchFileAction(c, 'all'))).toEqual(['import', 'seen', 'waiting', 'seen', 'seen']);
  });

  it('« Ignorer celles-ci » : rien d’importé, les nouvelles vues', () => {
    expect(classes.map((c) => watchFileAction(c, 'ignore'))).toEqual(['seen', 'seen', 'waiting', 'seen', 'seen']);
  });

  it('« Pas maintenant » : rien de marqué, tout revient au branchement suivant', () => {
    expect(classes.map((c) => watchFileAction(c, 'later'))).toEqual(['leave', 'leave', 'leave', 'leave', 'leave']);
  });
});

describe('bandeau', () => {
  it('rien de nouveau : rien à dire', () => {
    expect(watchNotice(OUTCOME)).toBeNull();
  });

  it('singulier et pluriel, liens vers les bibliothèques dans l’ordre des familles', () => {
    expect(watchNotice({ ...OUTCOME, imported: ['surf'] })).toEqual({ text: '1 session de la montre importée.', libraries: ['surf'], trouble: false });
    expect(watchNotice({ ...OUTCOME, imported: ['surf', 'voile', null, 'surf'] })).toEqual({
      text: '4 sessions de la montre importées.', libraries: ['voile', 'surf'], trouble: false,
    });
  });

  it('phrase de l’attente', () => {
    const kept = '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.';
    expect(watchNotice({ ...OUTCOME, waiting: 1 })?.text).toBe(kept);
    expect(watchNotice({ ...OUTCOME, imported: ['course'], waiting: 2 })?.text)
      .toBe('1 session de la montre importée. 2 sorties déjà enregistrées par le téléphone : les traces de la montre sont gardées avec elles, pour comparer.');
    expect(watchNotice({ ...OUTCOME, waiting: 1, waitingImported: 1 })?.text)
      .toBe(`${kept} 1 sortie déjà importée dans Tracker, gardée pour plus tard.`);
    expect(watchNotice({ ...OUTCOME, waitingImported: 2 })?.text).toBe('2 sorties déjà importées dans Tracker, gardées pour plus tard.');
  });

  it('ignorées, refusées, en échec', () => {
    expect(watchNotice({ ...OUTCOME, ignored: 3 })).toEqual({ text: '3 sessions de la montre ignorées.', libraries: [], trouble: false });
    expect(watchNotice({ ...OUTCOME, refused: [{ name: 'A1.FIT', reason: 'aucune position dans ce fichier' }] }))
      .toEqual({ text: '« A1.FIT » non importé : aucune position dans ce fichier.', libraries: [], trouble: true });
    expect(watchNotice({ ...OUTCOME, failed: 2, failedReason: 'disque plein' })?.text)
      .toBe('2 sessions de la montre non rangées (disque plein) : Tracker réessaiera au prochain branchement.');
    expect(watchNotice({ ...OUTCOME, imported: ['surf'], failed: 1, failedReason: null })?.trouble).toBe(false);
  });

  it('montre illisible', () => {
    expect(watchReadFailure('montre débranchée pendant la copie.')).toBe("La montre n'a pas pu être lue (montre débranchée pendant la copie). Tracker réessaiera au prochain branchement.");
  });
});

describe('sortie enregistrée par les deux, montre arrivée la première (lot 306)', () => {
  const phone = (file: string, startMin: number, endMin: number, sport: SportType | null = 'running'): WatchLibrarySpan =>
    ({ file, source: 'enregistrement', sport, ...span(startMin, endMin) });
  const watch = (file: string, startMin: number, endMin: number): WatchLibrarySpan => ({ file, source: 'import', sport: 'running', ...span(startMin, endMin) });

  it('la saisie va à la session du téléphone qui couvre le plus, jamais à une séance sans position ni à une session importée', () => {
    const own = watch('m.gpx', 0, 60);
    const plan = (...others: WatchLibrarySpan[]) => watchDuplicatesOf([T0], [own, ...others]).withdraw.map((w) => w.phoneFile);
    expect(plan(phone('court.gpx', 0.5, 20), phone('long.gpx', 21, 60))).toEqual(['long.gpx']);
    expect(plan(phone('a.gpx', 1, 31), phone('b.gpx', 30, 60))).toEqual(['a.gpx']);
    expect(plan(phone('nuit.gpx', -10, 90, 'night-hr'), phone('course.gpx', 1, 40), watch('main.gpx', 2, 60))).toEqual(['course.gpx']);
    expect(plan(phone('muscu.gpx', -10, 90, 'muscu'))).toEqual([]);
    expect(plan(phone('a-classer.gpx', -10, 90, null))).toEqual(['a-classer.gpx']);
  });

  it('une séance sans position au même début qu\'une session de la montre la fait laisser : la suppression prendrait les deux', () => {
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('muscu.gpx', 0, 90, 'muscu'), phone('t.gpx', 1, 60)])).toEqual({ withdraw: [], gone: [] });
  });

  it('part couverte : union des recouvrements, sans compter deux fois ; bord à bord, rien ; sans durée, couverte si contenue', () => {
    expect(coveredShare(span(0, 100), [span(-10, 50)])).toBeCloseTo(0.5);
    expect(coveredShare(span(0, 100), [span(0, 60), span(40, 80)])).toBeCloseTo(0.8);
    expect(coveredShare(span(0, 100), [span(10, 20), span(0, 100)])).toBeCloseTo(1);
    expect(coveredShare(span(0, 100), [span(100, 200), span(-50, 0)])).toBe(0);
    expect(coveredShare(span(0, 100), [])).toBe(0);
    expect(coveredShare(span(30, 30), [span(0, 60)])).toBe(1);
    expect(coveredShare(span(30, 30), [span(40, 60)])).toBe(0);
  });

  it('la sortie du 13/12 : la montre (14 h 24 → 15 h 50) couverte par les deux moitiés du téléphone, retirée ; le téléphone reste', () => {
    const at = (h: number, m: number, s: number) => Date.UTC(2026, 11, 13, h, m, s);
    const sessions: WatchLibrarySpan[] = [
      { file: 'a.gpx', source: 'enregistrement', sport: 'running', startMs: at(13, 15, 39), endMs: at(14, 5, 10) },
      { file: 'b.gpx', source: 'enregistrement', sport: 'running', startMs: at(14, 5, 43), endMs: at(14, 46, 39) },
      { file: 'montre.gpx', source: 'import', sport: 'running', startMs: at(13, 24, 29), endMs: at(14, 50, 20) },
    ];
    expect(watchDuplicatesOf([at(13, 24, 29)], sessions))
      .toEqual({ withdraw: [{ file: 'montre.gpx', startMs: at(13, 24, 29), phoneFile: 'b.gpx' }], gone: [] });
  });

  it('moitié tout juste : retirée ; un bout de recouvrement (autre sortie, arrêt en retard) : gardée', () => {
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 30, 90)]).withdraw).toEqual([{ file: 'm.gpx', startMs: T0, phoneFile: 't.gpx' }]);
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 31, 90)]).withdraw).toEqual([]);
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 55, 120)]).withdraw).toEqual([]);
  });

  it('seuls les enregistrements du téléphone comptent : un GPX importé qui la recouvre ne la retire pas', () => {
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), watch('autre.gpx', 5, 60)]).withdraw).toEqual([]);
  });

  it('seules les sessions importées de la montre partent : une session hors de la liste reste ; un enregistrement au même début la retire, elle seule (lot 377)', () => {
    const sessions = [watch('m.gpx', 0, 60), phone('t.gpx', 0, 60), watch('n.gpx', 120, 180), phone('u.gpx', 115, 185)];
    expect(watchDuplicatesOf([T0], sessions)).toEqual({ withdraw: [{ file: 'm.gpx', startMs: T0, phoneFile: 't.gpx' }], gone: [] });
    // Le même seuil que pour deux débuts différents : la moitié, tous les enregistrements comptés ensemble.
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 0, 30)]).withdraw).toHaveLength(1);
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 0, 29)]).withdraw).toEqual([]);
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 0, 5), phone('u.gpx', 6, 60)]).withdraw).toEqual([{ file: 'm.gpx', startMs: T0, phoneFile: 'u.gpx' }]);
    // Une autre copie importée au même début, ou une muscu, la fait laisser.
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), watch('m-2.gpx', 0, 60), phone('t.gpx', 0, 60)]).withdraw).toEqual([]);
    expect(watchDuplicatesOf([T0], [watch('m.gpx', 0, 60), phone('t.gpx', 0, 60), phone('muscu.gpx', 0, 60, 'muscu')]).withdraw).toEqual([]);
    expect(watchDuplicatesOf([T0 + 120 * MIN], sessions).withdraw).toEqual([{ file: 'n.gpx', startMs: T0 + 120 * MIN, phoneFile: 'u.gpx' }]);
  });

  it('une session de la liste qui n\'est plus dans la mémoire est oubliée', () => {
    expect(watchDuplicatesOf([T0, T0 + MIN], [watch('m.gpx', 0, 60)])).toEqual({ withdraw: [], gone: [T0 + MIN] });
  });

  it('liste rangée : lue sans confiance, sans doublon, sans les sessions de plus de 60 jours, dans l\'ordre', () => {
    expect(parseWatchImports(null)).toEqual([]);
    expect(parseWatchImports({ a: 1 })).toEqual([]);
    expect(parseWatchImports([3, 'x', null, Number.NaN, 1])).toEqual([3, 1]);
    const now = T0 + WATCH_IMPORT_KEEP_MS;
    expect(pruneWatchImports([T0 + 5, T0 - 1, T0, T0 + 5], now)).toEqual([T0, T0 + 5]);
  });

  it('bandeau : une ou plusieurs, et la corbeille', () => {
    expect(watchWithdrawnNotice(1)).toBe('1 session de la montre était déjà enregistrée par le téléphone : retirée, elle reste 30 jours dans la corbeille.');
    expect(watchWithdrawnNotice(2)).toBe('2 sessions de la montre étaient déjà enregistrées par le téléphone : retirées, elles restent 30 jours dans la corbeille.');
  });
});
