import { describe, expect, it } from 'vitest';
import { baseActivity, type Activity } from '../core/activities';
import { SPORT_PROFILES } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { statSession } from '../test/record.fixture';
import type { CompareSection } from './compareTable';
import {
  awaitedText, columnDates, comparedFiles, compareOutings, comparisonStage, keptChecks, noNeighbourText, outingsArriving, preparedText, sectionName, sectionPlace, sharedText, tableNote, timeGap,
} from './compareView';

const rules = SPORT_PROFILES.running.compare!;
// Heure locale : les tests ne dépendent pas du fuseau de la machine.
const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 6, 20);

describe('compareOutings', () => {
  const activity = (id: string, base: SportType, name: string): Activity => ({ ...baseActivity(base), id, name });
  const activities = new Map([
    activity('course', 'running', 'Course'), activity('vtt', 'cycling', 'VTT'), activity('frac', 'run-intervals', 'À pied'),
    activity('test', 'run-test', 'Tests'), activity('muscu', 'muscu', 'Muscu'), activity('wing', 'wingfoil', 'Wing'),
  ].map((a) => [a.id, a]));
  const session = (day: number, activityId: string, over = {}) => statSession(at(2026, 6, day), { file: `${activityId}.gpx`, activityId, ...over });

  it('garde les sorties du même traitement, fractionnés et tests étiquetés, de la plus récente à la plus ancienne', () => {
    const sessions = [
      session(1, 'course', { elevationGainM: 80 }), session(4, 'test', { family: 'fractionne' }), session(3, 'frac', { family: 'fractionne' }),
      session(5, 'vtt', { family: 'velo', treatment: 'velo' }), session(6, 'muscu', { family: 'fractionne', treatment: 'muscu', positions: false }),
      session(7, 'wing', { family: 'voile', treatment: 'voile' }), session(8, 'inconnue'),
    ];
    const onFoot = compareOutings(sessions, activities, 'course');
    expect(onFoot.map((o) => [o.file, o.tag])).toEqual([['test.gpx', 'test'], ['frac.gpx', 'fractionné'], ['course.gpx', null]]);
    expect(onFoot[2]).toMatchObject({ durationS: 3600, distanceM: 10_000, gainM: 80, avgBpm: null, activityName: 'course', rules });
    // Un sigle garde ses capitales.
    expect(compareOutings(sessions, activities, 'velo').map((o) => o.activityName)).toEqual(['VTT']);
  });
});

describe('comparedFiles', () => {
  const found = ['a', 'b', 'c', 'd'];
  it('aucune cochée d’avance ; suit l’adresse, sans en dépasser trois ni garder une inconnue', () => {
    expect(comparedFiles(found, [])).toEqual([]);
    expect(comparedFiles(found, ['d', 'supprimée', 'a'])).toEqual(['a', 'd']);
    expect(comparedFiles(found, ['d', 'c', 'b', 'a'])).toEqual(['a', 'b', 'c']);
  });

  it('les coches ne bougent pas tant que des voisines sont attendues ; ensuite, une inconnue ne compte plus', () => {
    expect(keptChecks(['a'], ['d', 'a'], true)).toEqual(['d', 'a']);
    expect(keptChecks(found, ['d', 'supprimée', 'a'], false)).toEqual(['d', 'a']);
    expect(keptChecks(found, ['a', 'b', 'c', 'd'], true)).toHaveLength(3);
  });

  it('dit les kilomètres en commun, et l’entraînement que le nom de l’activité ne dit pas', () => {
    expect(sharedText(7210, { tag: null, activityName: 'course' }, 'km')).toBe('7,2 km en commun');
    expect(sharedText(7210, { tag: 'fractionné', activityName: 'à pied' }, 'km')).toBe('7,2 km en commun · fractionné');
    expect(sharedText(7210, { tag: 'fractionné', activityName: 'fractionné à pied' }, 'km')).toBe('7,2 km en commun');
  });
});

describe('dates', () => {
  it('dit l’année d’une sortie d’une autre année, et l’heure de deux sorties du même jour', () => {
    expect(columnDates([at(2026, 6, 14), at(2026, 5, 31), at(2025, 6, 7)], NOW)).toEqual([
      { day: '14 juin', detail: null }, { day: '31 mai', detail: null }, { day: '7 juin', detail: '2025' },
    ]);
    expect(columnDates([at(2025, 6, 14, 8), at(2025, 6, 14, 18)], NOW).map((d) => d.detail)).toEqual(['2025, 08:00', '2025, 18:00']);
  });
});

describe('sections et écarts', () => {
  const section = (over: Partial<CompareSection>): CompareSection => ({ fromM: 1400, toM: 2300, gainM: 47.4, climb: true, cells: [], ...over });

  it('nomme une section par sa montée, sinon par sa longueur, et la situe', () => {
    expect(sectionName(section({}), 'km')).toBe('Montée, +47 m');
    expect(sectionName(section({ climb: false }), 'km')).toBe('0,9 km');
    expect(sectionName(section({ gainM: null }), 'km')).toBe('0,9 km');
    expect(sectionPlace(section({}), 'km')).toBe('du km 1,4 à 2,3');
    expect(sectionPlace(section({ fromM: 1852, toM: 3704 }), 'nm')).toBe('de 1,0 à 2,0 NM');
  });

  it('écrit l’écart entre les deux temps affichés, « pareil » sous 5 s', () => {
    expect(timeGap(371.4, 384.3, rules)).toEqual({ kind: 'faster', text: '−13 s' });
    expect(timeGap(318, 381, rules)).toEqual({ kind: 'faster', text: '−1 min 03' });
    expect(timeGap(437, 412, rules)).toEqual({ kind: 'slower', text: '+25 s' });
    expect(timeGap(251, 258, rules)).toEqual({ kind: 'small', text: '−7 s' });
    expect(timeGap(409, 412, rules)).toEqual({ kind: 'same', text: 'pareil' });
    // 100,4 et 105,6 s'écrivent 1 min 40 et 1 min 46 : 6 s, pas 5.
    expect(timeGap(105.6, 100.4, rules).text).toBe('+6 s');
  });

  it('pied du tableau : la part seule n’est dite que si elle se voit', () => {
    expect(tableNote(at(2026, 6, 14), 3320, 'km')).toBe('Écarts face au 14 juin. 3,3 km de cette sortie ne sont dans aucune des autres.');
    expect(tableNote(at(2026, 12, 14), 40, 'km')).toBe('Écarts face au 14 décembre.');
  });
});

describe('comparisonStage', () => {
  /** Recherche finie sur toutes les traces, plus rien d'attendu. */
  const over: Parameters<typeof comparisonStage>[0] = {
    memory: 'ready', hasBase: true, hasPath: true, found: 0, upToDate: true, arriving: false, settled: true, paused: false, done: 0, total: 0,
  };
  const recording = { settled: false, paused: true, done: 3, total: 10 };

  it('« rien à comparer » seulement quand plus aucune sortie n’est attendue', () => {
    expect(comparisonStage(over)).toEqual({ step: 'ready', awaited: null });
    expect(comparisonStage({ ...over, found: 4 })).toEqual({ step: 'ready', awaited: null });
  });

  it('enregistrement en cours, préparation interrompue : aucune voisine encore, la préparation attend', () => {
    expect(comparisonStage({ ...over, ...recording })).toEqual({ step: 'preparing', done: 3, total: 10, paused: true });
    // Trace de départ pas prête non plus.
    expect(comparisonStage({ ...over, ...recording, hasPath: false, found: null, upToDate: false })).toMatchObject({ step: 'preparing', paused: true });
    // Les traces déjà prêtes n'ont pas encore été cherchées.
    expect(comparisonStage({ ...over, ...recording, found: null, upToDate: false })).toEqual({ step: 'searching' });
  });

  it('enregistrement en cours : un compte de voisines dit ce qui manque', () => {
    const stage = comparisonStage({ ...over, ...recording, found: 2 });
    expect(stage).toEqual({ step: 'ready', awaited: { from: 'recording', missing: 7 } });
    expect(awaitedText({ from: 'recording', missing: 7 })).toBe('Il manque 7 sorties : la préparation reprendra après l\'enregistrement en cours.');
  });

  it('import ou synchronisation, fiches pas encore créées : une recherche en cours, ou un compte avec sa réserve', () => {
    expect(comparisonStage({ ...over, arriving: true })).toEqual({ step: 'searching' });
    expect(comparisonStage({ ...over, arriving: true, found: 1 })).toEqual({ step: 'ready', awaited: { from: 'reading' } });
    expect(comparisonStage({ ...over, arriving: true, hasBase: false, hasPath: false, found: null })).toEqual({ step: 'searching' });
  });

  it('sortie arrivée depuis la dernière recherche : ni sa trace ni son compte ne sont encore là', () => {
    expect(comparisonStage({ ...over, settled: false, done: 0, total: 1 })).toEqual({ step: 'preparing', done: 0, total: 1, paused: false });
    expect(comparisonStage({ ...over, upToDate: false })).toEqual({ step: 'searching' });
    expect(comparisonStage({ ...over, upToDate: false, found: 2 })).toEqual({ step: 'ready', awaited: { from: 'reading' } });
  });

  it('mémoire fermée ou en lecture, départ supprimé, trace illisible', () => {
    expect(comparisonStage({ ...over, memory: 'opening' }).step).toBe('searching');
    expect(comparisonStage({ ...over, memory: 'closed' }).step).toBe('closed');
    expect(comparisonStage({ ...over, hasBase: false, hasPath: false, found: null, upToDate: false }).step).toBe('lost');
    expect(comparisonStage({ ...over, hasPath: false, found: null, upToDate: false }).step).toBe('unreadable');
  });

  it('attend les fiches à créer, pas les résumés à refaire', () => {
    const idle = { scanning: null, importing: false, refreshing: false };
    const scanning = (done: number, total: number) => ({ creating: { done, total } });
    expect(outingsArriving(idle)).toBe(false);
    expect(outingsArriving({ ...idle, importing: true })).toBe(true);
    expect(outingsArriving({ ...idle, refreshing: true })).toBe(true);
    expect(outingsArriving({ ...idle, scanning: scanning(1, 3) })).toBe(true);
    expect(outingsArriving({ ...idle, refreshing: true, scanning: scanning(0, 0) })).toBe(false);
  });
});

describe('phrases', () => {
  it('s’accorde au nombre', () => {
    expect(preparedText(0, 10)).toBe('0 sortie prête sur 10.');
    expect(preparedText(6, 10)).toBe('6 sorties prêtes sur 10.');
    expect(noNeighbourText(rules)).toContain('500 m d\'affilée');
  });
});
