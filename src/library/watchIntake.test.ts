import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import type { FitConversion } from './fitToGpx';
import {
  classifyWatchFile, spansOverlap, watchFileAction, watchNotice, watchQuestionNeeded, watchReadFailure, type WatchFileClass,
  type WatchIntakeOutcome,
} from './watchIntake';

const T0 = Date.UTC(2026, 11, 7, 10, 0, 0);
const MIN = 60_000;

const session = (startMin: number, endMin: number, sport: SportType | null = 'surf'): FitConversion => ({
  kind: 'session', gpx: '', watch: null, startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN, sport, activityId: null,
});
const span = (startMin: number, endMin: number) => ({ startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN });

const OUTCOME: WatchIntakeOutcome = { imported: [], waiting: 0, ignored: 0, refused: [], failed: 0, failedReason: null };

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
  const memory = [span(0, 60), span(120, 180)];

  it('pas une activité, refusé, illisible', () => {
    expect(classifyWatchFile({ kind: 'not-activity' }, memory)).toEqual({ kind: 'not-activity' });
    expect(classifyWatchFile({ kind: 'refused', reason: 'aucune position' }, memory)).toEqual({ kind: 'refused', reason: 'aucune position' });
    expect(classifyWatchFile({ kind: 'unreadable', reason: 'pas un FIT' }, memory)).toEqual({ kind: 'refused', reason: 'pas un FIT' });
  });

  it('même début : déjà dans la mémoire, même si la fin diffère', () => {
    expect(classifyWatchFile(session(0, 75), memory)).toEqual({ kind: 'duplicate' });
    expect(classifyWatchFile(session(120, 130), memory)).toEqual({ kind: 'duplicate' });
  });

  it('autre début qui chevauche : la sortie du téléphone, en attente', () => {
    expect(classifyWatchFile(session(-5, 30), memory)).toEqual({ kind: 'overlap' });
    expect(classifyWatchFile(session(170, 200), memory)).toEqual({ kind: 'overlap' });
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
  const classes: WatchFileClass[] = [nouvelle, { kind: 'duplicate' }, { kind: 'overlap' }, { kind: 'not-activity' }, { kind: 'refused', reason: 'x' }];

  it('une seule nouvelle sans question, deux avec', () => {
    expect(watchQuestionNeeded(classes)).toBe(false);
    expect(watchQuestionNeeded([...classes, nouvelle])).toBe(true);
    expect(watchQuestionNeeded([{ kind: 'duplicate' }, { kind: 'overlap' }, { kind: 'overlap' }])).toBe(false);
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
    expect(watchNotice({ ...OUTCOME, waiting: 1 })?.text).toBe('1 sortie déjà enregistrée par le téléphone, gardée pour plus tard.');
    expect(watchNotice({ ...OUTCOME, imported: ['course'], waiting: 2 })?.text)
      .toBe('1 session de la montre importée. 2 sorties déjà enregistrées par le téléphone, gardées pour plus tard.');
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
