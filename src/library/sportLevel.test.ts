import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import { statSession, surfStatSession } from '../test/record.fixture';
import { RESTING_HR_NHANES, type RestingHrTable } from './restingHrNorms';
import {
  LEVEL_RULES, countedForme, formeScale, levelFromInputs, levelInputs, levelPistes, levelPlainText, levelSessionOf, rankOnScale, restingHrForme, sessionEffort,
  sportIntensityClass, sportLevel, windowDays,
  type FormeSource, type LevelInputs, type LevelSession,
} from './sportLevel';

// Dates à l'heure locale : les fenêtres se comptent en jours du calendrier, sans dépendre du fuseau de la machine.
const NOW = new Date(2026, 10, 26, 12).getTime();
/** 8 h du matin, `daysAgo` jours avant aujourd'hui. */
const dayAt = (daysAgo: number, hour = 8) => new Date(2026, 10, 26 - daysAgo, hour).getTime();

const KMH = 1 / 3.6;

const session = (daysAgo: number, minutes: number, sport: SportType, speedKmh: number | null, over: Partial<LevelSession> = {}): LevelSession => ({
  file: `s-${sport}-${daysAgo}.json`,
  startMs: dayAt(daysAgo),
  timeS: minutes * 60,
  sport,
  speedMs: speedKmh === null ? null : speedKmh * KMH,
  hr: null,
  zoneBounds: null,
  excluded: null,
  ...over,
});

/** Jours `d` de `from` à `to` dont `(d - shift) mod 7` est dans `residues` : un rythme hebdomadaire. */
const weekly = (residues: number[], from: number, to: number, shift = 0): number[] => {
  const days: number[] = [];
  for (let d = from; d <= to; d++) if (residues.includes((((d - shift) % 7) + 7) % 7)) days.push(d);
  return days;
};

/** Rang FRIEND d'une VO2max de 49,8 chez un homme de 20 à 29 ans (5 km en 20 min) : 65,3. */
const FORME_COUREUR = 50 + ((49.8 - 45.4) / (52.6 - 45.4)) * 25;
/** Vélo : 3,0 W/kg au seuil, VO2max 11 × 3 / 0,75 + 7 = 51, homme de 30 à 39 ans : 82,9. */
const FORME_VELO = 75 + ((51 - 46.5) / (57.9 - 46.5)) * 20;

const forme = (kind: FormeSource['kind'], points: number): FormeSource => ({ kind, points, atMs: dayAt(40), file: null, text: [{ text: `${kind} ${points}` }] });

const part = (level: ReturnType<typeof sportLevel>, id: 'efforts' | 'regularite' | 'forme') => level.parts.find((p) => p.id === id)!;
/** Phrase de preuve recollée en texte plat. */
const proofOf = (level: ReturnType<typeof sportLevel>, id: 'efforts' | 'regularite' | 'forme') => levelPlainText(part(level, id).proof!);
/** Morceaux en gras de la preuve. */
const strongOf = (level: ReturnType<typeof sportLevel>, id: 'efforts' | 'regularite' | 'forme') => part(level, id).proof!.filter((c) => c.strong).map((c) => c.text);

/** Coureur du profil 1 : 3 courses de 45 min par semaine à 12 km/h pendant 6 mois, arrêté depuis `stop` jours. */
const coureur = (stop: number) => weekly([1, 3, 5], stop + 1, stop + 180, stop).map((d) => session(d, 45, 'running', 12));

describe('note de niveau : les six sportifs de l\'étude (§6, poids J1)', () => {
  it('1. coureur de 28 ans : efforts 70, régularité 100, forme 65, note 78, Très sportif', () => {
    const level = sportLevel(coureur(0), 28, [forme('course', FORME_COUREUR)], NOW);
    // 18 courses dans les 42 jours, 45 min vigoureuses (× 2) : 270 min par semaine, entre 150 (50) et 300 (75).
    expect(part(level, 'efforts').points).toBeCloseTo(70, 6);
    expect(proofOf(level, 'efforts')).toBe('270 min d\'effort par semaine, dont 270 vigoureuses, sur 6 semaines');
    expect(strongOf(level, 'efforts')).toEqual(['270 min', '270 vigoureuses']);
    expect(strongOf(level, 'regularite')).toEqual(['3 jours actifs']);
    expect(part(level, 'regularite').points).toBeCloseTo(100, 6);
    expect(proofOf(level, 'regularite')).toBe('3 jours actifs par semaine en moyenne, sur 12 semaines');
    expect(part(level, 'forme').points).toBeCloseTo(65.28, 2);
    expect(level.note).toBe(78);
    expect(level.palier?.label).toBe('Très sportif');
    expect(level.capped).toBe(false);
    expect(level.parts.map((p) => p.weight)).toEqual([0.5, 0.3, 0.2]);
  });

  it('2. wing de 45 ans, 2 sorties de 1 h 30 sans ceinture : 55 et 67, forme absente, note 59, Actif', () => {
    const sessions = weekly([2, 5], 1, 180).map((d) => session(d, 90, 'wingfoil', 20));
    const level = sportLevel(sessions, 45, [], NOW);
    // 12 sorties modérées en 42 jours : 180 min par semaine.
    expect(part(level, 'efforts').points).toBeCloseTo(55, 6);
    expect(part(level, 'regularite').points).toBeCloseTo(200 / 3, 6);
    expect(part(level, 'forme').points).toBeNull();
    expect(part(level, 'forme').missingHint).toBe('Pas encore mesurée. Cours un 5 km ou fais un test de FC de repos.');
    // Forme absente : poids remis à l'échelle, 62,5 et 37,5 ; 0,625 × 55 + 0,375 × 66,7 = 59,4.
    const [effortsWeight, regularityWeight, formeWeight] = level.parts.map((p) => p.weight);
    expect(effortsWeight).toBeCloseTo(0.625, 9);
    expect(regularityWeight).toBeCloseTo(0.375, 9);
    expect(formeWeight).toBe(0);
    expect(level.note).toBe(59);
    expect(level.palier?.label).toBe('Actif');
  });

  it('3. marcheuse de 62 ans, 1 h par jour à 5 km/h : 75 et 100, note 74 au plafond (84 sans)', () => {
    const sessions = Array.from({ length: 181 }, (_, d) => session(d, 60, 'running', 5));
    const level = sportLevel(sessions, 62, [], NOW);
    // 420 min modérées par semaine, aucune vigoureuse : Ec = min(420, 300 + 0) = 300, 75 points.
    expect(part(level, 'efforts').points).toBeCloseTo(75, 6);
    expect(proofOf(level, 'efforts')).toBe('420 min d\'effort par semaine, sur 6 semaines');
    expect(part(level, 'regularite').points).toBeCloseTo(100, 6);
    expect(proofOf(level, 'regularite')).toBe('7 jours actifs par semaine en moyenne, sur 12 semaines');
    expect(level.uncapped).toBe(84);
    expect(level.note).toBe(74);
    expect(level.capped).toBe(true);
    expect(level.palier?.label).toBe('Sportif');
  });

  it('4. vélo du samedi, 35 ans, 4 h à 25 km/h : 90 et 33, forme 83, note 72, Sportif', () => {
    const sessions = weekly([3], 1, 180).map((d) => session(d, 240, 'cycling', 25));
    const level = sportLevel(sessions, 35, [forme('velo', FORME_VELO)], NOW);
    // 6 sorties vigoureuses : 480 min par semaine, entre 300 (75) et 600 (100).
    expect(part(level, 'efforts').points).toBeCloseTo(90, 6);
    expect(part(level, 'regularite').points).toBeCloseTo(100 / 3, 6);
    expect(part(level, 'forme').points).toBeCloseTo(82.9, 1);
    expect(level.note).toBe(72);
    expect(level.palier?.label).toBe('Sportif');
  });

  it('5. débutante de 30 ans, depuis 3 semaines 3 courses-marches de 30 min à 6,5 km/h : 30 et 50, note 38', () => {
    const sessions = [20, 18, 16, 13, 11, 9, 6, 4, 2].map((d) => session(d, 30, 'running', 6.5));
    const level = sportLevel(sessions, 30, [], NOW);
    // Fenêtre des efforts ramenée aux 21 jours depuis la première session : 270 min modérées en 3 semaines, 90 par semaine.
    expect(part(level, 'efforts').points).toBeCloseTo(30, 6);
    expect(proofOf(level, 'efforts')).toBe('90 min d\'effort par semaine, sur 3 semaines');
    // Régularité au moins sur 6 semaines : 3 tranches pleines, 3 vides.
    expect(part(level, 'regularite').points).toBeCloseTo(50, 6);
    expect(level.note).toBe(38);
    expect(level.palier?.label).toBe('En route');
  });

  it('6. le coureur arrêté depuis un mois : 25 (26 dans l\'étude) et 64, forme 65, note 45, Actif', () => {
    const level = sportLevel(coureur(30), 28, [forme('course', FORME_COUREUR)], NOW);
    // Restent dans les 42 jours les jours 31 à 41 : 5 courses, 450 min sur 6 semaines, 75 par semaine.
    expect(part(level, 'efforts').points).toBeCloseTo(25, 6);
    // 7 tranches pleines, une à 2 jours sur 3, 4 vides : 7,67 / 12.
    expect(part(level, 'regularite').points).toBeCloseTo(((7 + 2 / 3) / 12) * 100, 6);
    expect(level.note).toBe(45);
    expect(level.palier?.label).toBe('Actif');
  });
});

describe('note de niveau : la table d\'arrêt (§3)', () => {
  const rows: [number, number, number, boolean, number, string][] = [
    // arrêt (jours), efforts, régularité, forme présente, note, palier
    [0, 70, 100, true, 78, 'Très sportif'],
    [14, 55, 250 / 3, true, 66, 'Sportif'],
    [30, 25, ((7 + 2 / 3) / 12) * 100, true, 45, 'Actif'],
    [90, 0, 0, true, 13, 'Au repos'],
    [365, 0, 0, false, 0, 'Au repos'],
  ];
  it.each(rows)('arrêté depuis %i jours : efforts %d, régularité %d', (stop, efforts, regularity, hasForme, note, palier) => {
    const level = sportLevel(coureur(stop), 28, hasForme ? [forme('course', FORME_COUREUR)] : [], NOW);
    // Une part à zéro parce que rien n'a été fait reste à zéro, elle n'est pas retirée.
    expect(part(level, 'efforts').points).toBeCloseTo(efforts, 6);
    expect(part(level, 'regularite').points).toBeCloseTo(regularity, 6);
    expect(level.note).toBe(note);
    expect(level.palier?.label).toBe(palier);
  });
});

describe('note de niveau : parts absentes, plafond, âge', () => {
  const wing = weekly([2, 5], 1, 180).map((d) => session(d, 90, 'wingfoil', 20));

  it('une part absente est retirée, pas mise à zéro', () => {
    const absent = sportLevel(wing, 45, [], NOW);
    const zero = sportLevel(wing, 45, [forme('coeur', 0)], NOW);
    expect(absent.note).toBe(59);
    // 0,5 × 55 + 0,3 × 66,7 + 0,2 × 0 = 47,5.
    expect(zero.note).toBe(48);
    expect(zero.parts.map((p) => p.weight)).toEqual([0.5, 0.3, 0.2]);
  });

  it('sans aucune session, efforts et régularité sont absents et la note aussi ; la forme seule fait la note', () => {
    const empty = sportLevel([], 30, [], NOW);
    expect(empty.note).toBeNull();
    expect(empty.palier).toBeNull();
    expect(empty.parts.every((p) => p.points === null && p.weight === 0 && p.missingHint !== null)).toBe(true);
    const formeOnly = sportLevel([], 30, [forme('coeur', 80)], NOW);
    expect(formeOnly.note).toBe(80);
    expect(formeOnly.parts.map((p) => p.weight)).toEqual([0, 0, 1]);
  });

  it('plafond : un test de FC de repos lève le plafond de la marcheuse (62 bpm à 62 ans)', () => {
    const walks = Array.from({ length: 181 }, (_, d) => session(d, 60, 'running', 5));
    const heart = restingHrForme([{ atMs: dayAt(10), bpm: 62 }], 'f', 1964, NOW)!;
    // Femmes de 60 à 79 ans : 64 au 25e percentile, 70 au 50e ; 62 + 7 (écart de la table) = 69 → rang 25 + (5 / 6) × 25 = 45,8, 54,2 points.
    expect(heart.points).toBeCloseTo(100 - (25 + (5 / 6) * 25), 6);
    const level = sportLevel(walks, 62, [heart], NOW);
    expect(level.capped).toBe(false);
    // 0,5 × 75 + 0,3 × 100 + 0,2 × 54,17 = 78,3.
    expect(level.note).toBe(78);
    expect(level.palier?.label).toBe('Très sportif');
  });

  it('plafond : sans forme, jamais de palier qui la demande, même avec un plafond relevé', () => {
    const walks = Array.from({ length: 181 }, (_, d) => session(d, 60, 'running', 5));
    const level = sportLevel(walks, 62, [], NOW, { ...LEVEL_RULES, capWithoutForme: 100 });
    expect(level.note).toBe(84);
    expect(level.capped).toBe(false);
    expect(level.palier?.label).toBe('Sportif');
  });

  it('wing avec un test de FC de repos à 58 bpm : forme 61, note 60', () => {
    const heart = restingHrForme([{ atMs: dayAt(10), bpm: 58 }], 'h', 1981, NOW)!;
    // Hommes de 40 à 59 ans : 61 au 25e percentile, 68 au 50e ; 58 + 7 = 65 → rang 25 + (4 / 7) × 25 = 39,3, 60,7 points.
    expect(heart.points).toBeCloseTo(100 - (25 + (4 / 7) * 25), 6);
    expect(levelPlainText(heart.text)).toMatch(/^FC de repos 58 le .+, plus basse que celle de 61 % des Américains de 40 à 59 ans$/);
    const woman = restingHrForme([{ atMs: dayAt(10), bpm: 58 }], 'f', 1981, NOW)!;
    expect(levelPlainText(woman.text)).toMatch(/ des Américaines de 40 à 59 ans$/);
    // Avant l'écart de 7 bpm (lot 258e), la forme faisait 82,5 et la note 64 : 0,2 × (82,5 − 60,7) = 4,4 points de moins.
    expect(sportLevel(wing, 45, [heart], NOW).note).toBe(60);
  });

  it('moins de 18 ans : repères des efforts multipliés par 420/150', () => {
    const sessions = Array.from({ length: 50 }, (_, d) => session(d, 60, 'running', 5));
    // 420 min modérées par semaine : 75 points pour un adulte (plafond de 300), 50 à 15 ans (le premier repère, 150 × 2,8).
    expect(part(sportLevel(sessions, 30, [], NOW), 'efforts').points).toBeCloseTo(75, 6);
    expect(part(sportLevel(sessions, 15, [], NOW), 'efforts').points).toBeCloseTo(50, 6);
    expect(part(sportLevel(sessions, 18, [], NOW), 'efforts').points).toBeCloseTo(75, 6);
    // Âge inconnu : repères des adultes.
    expect(part(sportLevel(sessions, null, [], NOW), 'efforts').points).toBeCloseTo(75, 6);
  });

  it('au-delà de 600 min par semaine : 100 points, pas plus', () => {
    const sessions = Array.from({ length: 50 }, (_, d) => session(d, 60, 'running', 12));
    // 840 min vigoureuses (× 2) par semaine.
    expect(part(sportLevel(sessions, 30, [], NOW), 'efforts').points).toBe(100);
  });
});

describe('note de niveau : intensité', () => {
  it('à pied et à vélo selon la vitesse moyenne en mouvement, bornes du Compendium', () => {
    const cls = (sport: SportType, kmh: number | null) => sportIntensityClass({ sport, speedMs: kmh === null ? null : kmh * KMH });
    expect(cls('running', 3.5)).toBe('leger');
    expect(cls('running', 5)).toBe('modere');
    expect(cls('running', 7)).toBe('vigoureux');
    expect(cls('running', null)).toBe('modere');
    // 5,28 m/s = 19,01 km/h : 19 km/h tout juste reste modéré.
    expect(cls('cycling', 19)).toBe('modere');
    expect(cls('cycling', 19.1)).toBe('vigoureux');
    expect(cls('bateau', 10)).toBe('leger');
    expect(cls('kite', 30)).toBe('modere');
    expect(cls('surf', null)).toBe('modere');
    expect(cls('muscu', null)).toBe('modere');
    expect(cls('run-intervals', 5)).toBe('vigoureux');
    expect(cls('run-test', 5)).toBe('vigoureux');
    expect(cls('night-hr', null)).toBeNull();
  });

  it('avec ceinture, la FC par zones prime sur l\'intensité du sport', () => {
    const bounds = [100, 120, 140, 160, 180];
    const histogram = (bpm: number, seconds: number) => ({ fromBpm: bpm, seconds: [seconds] });
    const wing = (hr: LevelSession['hr'], zoneBounds: readonly number[] | null = bounds) => session(1, 60, 'wingfoil', 20, { hr, zoneBounds });
    // Sans FC : 60 min modérées.
    expect(sessionEffort(wing(null))).toEqual({ equivalentMin: 60, vigorousMin: 0 });
    // Toute l'heure en zone 4 : vigoureuse, 120 min équivalentes.
    expect(sessionEffort(wing({ coveredS: 3600, histogram: histogram(170, 3600) }))).toEqual({ equivalentMin: 120, vigorousMin: 120 });
    // Sous la zone 1 : légère, 30 min.
    expect(sessionEffort(wing({ coveredS: 3600, histogram: histogram(90, 3600) }))?.equivalentMin).toBe(30);
    // FC sur la moitié : 30 min en zone 4 (60), le reste au sport (30).
    expect(sessionEffort(wing({ coveredS: 1800, histogram: histogram(170, 1800) }))).toEqual({ equivalentMin: 90, vigorousMin: 60 });
    // FC plus longue que le temps compté (arrêts entendus) : ramenée au temps compté.
    expect(sessionEffort(wing({ coveredS: 7200, histogram: histogram(170, 7200) }))).toEqual({ equivalentMin: 120, vigorousMin: 120 });
    // FC sans zones (ni âge ni seuils) : l'intensité du sport.
    expect(sessionEffort(wing({ coveredS: 3600, histogram: histogram(170, 3600) }, null))?.equivalentMin).toBe(60);
  });

  it('un test de FC de repos et une FC de nuit ne comptent pas ; un test de FC max compte comme un effort vigoureux', () => {
    const resting = session(2, 5, 'run-test', null, { excluded: 'fc-repos' });
    const night = session(3, 480, 'night-hr', null);
    const fcMax = session(4, 20, 'run-test', 8);
    expect(sessionEffort(resting)).toBeNull();
    expect(sessionEffort(night)).toBeNull();
    expect(sessionEffort(fcMax)).toEqual({ equivalentMin: 40, vigorousMin: 40 });
    const level = sportLevel([resting, night, fcMax, session(100, 30, 'running', null, { excluded: 'fc-repos' })], 30, [], NOW);
    expect(level.uncounted).toEqual([
      { file: resting.file, startMs: resting.startMs, reason: 'fc-repos' },
      { file: night.file, startMs: night.startMs, reason: 'fc-nuit' },
    ]);
    // 40 min équivalentes ; la première session (100 jours) garde la fenêtre entière : 40 / 6 semaines.
    expect(part(level, 'efforts').points).toBeCloseTo((40 / 6 / 150) * 50, 6);
  });
});

describe('note de niveau : fenêtres', () => {
  it('fenêtre ramenée aux jours depuis la première session, sans descendre sous le minimum', () => {
    expect(windowDays(null, NOW, 42, 14)).toBe(42);
    expect(windowDays(dayAt(100), NOW, 42, 14)).toBe(42);
    expect(windowDays(dayAt(20), NOW, 42, 14)).toBe(21);
    expect(windowDays(dayAt(3), NOW, 42, 14)).toBe(14);
    // Aujourd'hui compris : une session du matin même ouvre une fenêtre d'un jour.
    expect(windowDays(dayAt(0), NOW, 42, 1)).toBe(1);
  });

  it('nouvel utilisateur : une heure de marche il y a 3 jours compte sur 2 semaines, pas sur 6', () => {
    const level = sportLevel([session(3, 60, 'running', 5)], 30, [], NOW);
    // 60 min sur 14 jours : 30 par semaine, 10 points ; une tranche sur 6 à 1 jour actif sur 3.
    expect(part(level, 'efforts').points).toBeCloseTo(10, 6);
    expect(proofOf(level, 'efforts')).toBe('30 min d\'effort par semaine, sur 2 semaines');
    expect(part(level, 'regularite').points).toBeCloseTo((1 / 3 / 6) * 100, 6);
    expect(proofOf(level, 'regularite')).toBe('0,2 jour actif par semaine en moyenne, sur 6 semaines');
  });

  it('jour actif dès 20 min équivalentes, plusieurs sessions du même jour additionnées', () => {
    const history = session(100, 0, 'running', 5);
    // 15 min de marche lente (légère, 7,5 éq.) : pas actif ; deux fois 10 min modérées le même jour : actif.
    const slow = sportLevel([history, session(1, 15, 'running', 3)], 30, [], NOW);
    expect(part(slow, 'regularite').points).toBe(0);
    const twice = sportLevel([history, session(1, 10, 'running', 5), { ...session(1, 10, 'running', 5), startMs: dayAt(1, 18), file: 'soir' }], 30, [], NOW);
    expect(part(twice, 'regularite').points).toBeCloseTo((1 / 3 / 12) * 100, 6);
  });

  it('une session à venir est ignorée', () => {
    const future = { ...session(0, 60, 'running', 12), startMs: NOW + 3_600_000 };
    expect(sportLevel([future], 30, [], NOW).note).toBeNull();
  });
});

describe('source « cœur » de la forme : dernier test de FC de repos des 180 jours', () => {
  it('garde le plus récent de la fenêtre ; aucun au-delà de 180 jours', () => {
    const tests = [{ atMs: dayAt(200), bpm: 50 }, { atMs: dayAt(30), bpm: 62 }, { atMs: dayAt(60), bpm: 55 }];
    // Homme de 30 ans (20-39) : 62 + 7 = 69 est la médiane, 50 points.
    const source = restingHrForme(tests, 'h', 1996, NOW)!;
    expect(source.kind).toBe('coeur');
    expect(source.atMs).toBe(dayAt(30));
    expect(source.points).toBeCloseTo(50, 6);
    expect(source.file).toBeNull();
    expect(restingHrForme([{ atMs: dayAt(200), bpm: 50 }], 'h', 1996, NOW)).toBeNull();
    expect(restingHrForme([{ atMs: dayAt(179), bpm: 69 }], 'h', 1996, NOW)).not.toBeNull();
  });

  it('sous la plus petite valeur publiée : 99 points, dit « parmi les 1 % les plus basses »', () => {
    // 39 + 7 = 46, sous les 47 du premier percentile des hommes de 20 à 39 ans.
    const source = restingHrForme([{ atMs: dayAt(1), bpm: 39 }], 'h', 1996, NOW)!;
    expect(source.points).toBe(99);
    expect(levelPlainText(source.text)).toMatch(/parmi les 1 % les plus basses des Américains de 20 à 39 ans$/);
    // 80 ans et plus, premier percentile non publié : la plus basse publiée est le 2,5e.
    const old = restingHrForme([{ atMs: dayAt(1), bpm: 40 }], 'f', 1940, NOW)!;
    expect(old.points).toBe(97.5);
    expect(levelPlainText(old.text)).toMatch(/parmi les 2,5 % les plus basses des Américaines de 80 ans et plus$/);
  });

  it('l\'écart de la table est ajouté à la mesure : 7 bpm par défaut (couché au réveil contre assis au cabinet, lot 258e)', () => {
    expect(LEVEL_RULES.restHrTableOffsetBpm).toBe(7);
    const tests = [{ atMs: dayAt(1), bpm: 61 }];
    // Hommes de 20 à 39 ans : 61 au 25e, 69 au 50e. Sans écart, 61 est le 25e (75 points) ; avec 7, 68 est le 25 + (7 / 8) × 25 = 46,9e.
    expect(restingHrForme(tests, 'h', 1996, NOW, { ...LEVEL_RULES, restHrTableOffsetBpm: 0 })!.points).toBeCloseTo(75, 6);
    expect(restingHrForme(tests, 'h', 1996, NOW)!.points).toBeCloseTo(100 - (25 + (7 / 8) * 25), 6);
    expect(restingHrForme(tests, 'h', 1996, NOW, { ...LEVEL_RULES, restHrTableOffsetBpm: 8 })!.points).toBeCloseTo(50, 6);
  });

  it('la table est un paramètre (NHANES par défaut) ; la barre dit sa référence, la source d\'où vient la mesure (lot 258c)', () => {
    const tests = [{ atMs: dayAt(1), bpm: 61 }];
    const source = restingHrForme(tests, 'h', 1996, NOW)!;
    expect(source.scale).toMatchObject({ table: 'NHANES 1999-2008', reference: 'adultes américains en bonne santé (NHANES 1999-2008)' });
    expect(source.origin).toMatch(/^Test du /);
    // Une table d'essai plus basse de 8 bpm : 61 y est la médiane des hommes de 20 à 39 ans, 50 points au lieu de 75.
    const lower: RestingHrTable = {
      ...RESTING_HR_NHANES, name: 'Essai', reference: 'essai', people: { h: 'Terriens', f: 'Terriennes' },
      norms: { h: RESTING_HR_NHANES.norms.h.map((b) => ({ ...b, values: b.values.map((v) => (v === null ? null : v - 8)) })), f: RESTING_HR_NHANES.norms.f },
    };
    const other = restingHrForme(tests, 'h', 1996, NOW, { ...LEVEL_RULES, restHrTableOffsetBpm: 0 }, lower)!;
    expect(other.points).toBeCloseTo(50, 6);
    expect(other.scale).toMatchObject({ table: 'Essai', reference: 'essai', groupText: 'Terriens de 20 à 39 ans' });
  });
});

describe('levelSessionOf', () => {
  it('temps de la racine, vitesse moyenne en mouvement, FC du résumé', () => {
    const histogram = { fromBpm: 120, seconds: [10, 20] };
    const run = levelSessionOf(statSession(NOW, { movingTimeS: 3000, movingDistanceM: 9000, heartRate: { avgBpm: 130, maxBpm: 150, coveredS: 30, histogram } }), 'running', [1, 2, 3, 4, 5]);
    expect(run).toMatchObject({ timeS: 3000, speedMs: 3, sport: 'running', zoneBounds: [1, 2, 3, 4, 5], excluded: null, hr: { coveredS: 30, histogram } });
    const surf = levelSessionOf(surfStatSession(NOW, { waterTimeS: 3000 }), 'surf', null);
    expect(surf.timeS).toBe(3000);
    expect(levelSessionOf(statSession(NOW, { movingTimeS: null }), 'running', null).speedMs).toBeNull();
  });
});

/** Entrées synthétiques : minutes par semaine (sans vigoureuses, sauf `vigorous`), jours actifs des 12 tranches, points des sources de forme. */
const inputsOf = (perWeek: number | null, activeBySlice: number[] | null, formePoints: number[] = [], vigorous = 0): LevelInputs => ({
  efforts: perWeek === null ? null : { days: 42, perWeek, vigorousPerWeek: vigorous, youthFactor: 1, byWeek: [] },
  regularite: activeBySlice === null ? null : { activeBySlice },
  forme: formePoints.map((points) => forme('course', points)),
  uncounted: [],
});
const weeks = (...counts: [number, number][]) => counts.flatMap(([n, active]) => new Array<number>(n).fill(active));
const pisteOf = (pistes: ReturnType<typeof levelPistes>, kind: string) => Object.values(pistes.parts).flatMap((p) => p.pistes).find((p) => p.kind === kind);

describe('note de niveau : entrées puis note (lot 258b)', () => {
  it('le coureur : 270 min par semaine toutes vigoureuses sur 42 jours, 3 jours actifs dans chacune des 12 tranches', () => {
    const inputs = levelInputs(coureur(0), 28, [forme('course', FORME_COUREUR)], NOW);
    expect(inputs.efforts).toMatchObject({ days: 42, youthFactor: 1 });
    expect(inputs.efforts!.perWeek).toBeCloseTo(270, 9);
    expect(inputs.efforts!.vigorousPerWeek).toBeCloseTo(270, 9);
    expect(inputs.regularite!.activeBySlice).toEqual(new Array(12).fill(3));
    expect(levelFromInputs(inputs)).toEqual(sportLevel(coureur(0), 28, [forme('course', FORME_COUREUR)], NOW));
  });

  it('minutes de chaque semaine de la fenêtre (lot 258c) : 6 tranches de 7 jours finissant aujourd\'hui, la plus récente d\'abord', () => {
    const inputs = levelInputs(coureur(0), 28, [], NOW);
    const byWeek = inputs.efforts!.byWeek;
    expect(byWeek).toHaveLength(6);
    expect(byWeek.map((w) => w.days)).toEqual(new Array(6).fill(7));
    expect(byWeek[0].fromMs).toBe(new Date(2026, 10, 20).getTime());
    expect(byWeek[5].fromMs).toBe(new Date(2026, 9, 16).getTime());
    // 3 courses de 45 min vigoureuses (× 2) par tranche : 270 min ; leur somme fait la moyenne.
    for (const w of byWeek) {
      expect(w.equivalentMin).toBeCloseTo(270, 9);
      expect(w.vigorousMin).toBeCloseTo(270, 9);
    }
    // Nouvel utilisateur, première session il y a 19 jours : fenêtre de 20 jours, la plus ancienne tranche de 6 jours.
    const fresh = levelInputs([session(19, 60, 'running', 12), session(2, 30, 'running', 12)], 28, [], NOW).efforts!;
    expect(fresh.days).toBe(20);
    expect(fresh.byWeek.map((w) => w.days)).toEqual([7, 7, 6]);
    expect(fresh.byWeek[2].fromMs).toBe(new Date(2026, 10, 7).getTime());
    expect(fresh.byWeek.map((w) => Math.round(w.equivalentMin))).toEqual([60, 0, 120]);
  });

  it('sans session comptée : ni efforts ni régularité ; moins de 18 ans : repères multipliés', () => {
    expect(levelInputs([], 30, [], NOW)).toMatchObject({ efforts: null, regularite: null, forme: [] });
    expect(levelInputs([session(3, 60, 'running', 5)], 15, [], NOW).efforts!.youthFactor).toBeCloseTo(420 / 150, 9);
  });
});

describe('pistes pour progresser (lot 258b)', () => {
  it('+30 min d\'effort par semaine : la note recalculée moins la note, tenue 6 semaines, texte en morceaux', () => {
    // 150 min (50 points), aucun jour actif, forme 50 : 25 + 0 + 10 = 35 ; 180 min : 55 points, 37,5 → 38.
    const pistes = levelPistes(inputsOf(150, weeks([12, 0]), [50]));
    const piste = pisteOf(pistes, 'efforts')!;
    expect(piste).toMatchObject({ part: 'efforts', gain: 3, note: 38, holdWeeks: 6, source: null });
    expect(levelPlainText(piste.text)).toBe('+30 min d\'effort par semaine, pendant 6 semaines : +3 points');
    expect(piste.text.filter((c) => c.strong).map((c) => c.text)).toEqual(['+30 min', '+3 points']);
  });

  it('poids remis à l\'échelle : la même piste pèse plus quand la forme manque', () => {
    const rules = { ...LEVEL_RULES, pistes: { ...LEVEL_RULES.pistes, effortMinPerWeek: 75 } };
    // 150 → 225 min : 50 → 62,5 points. Sans forme, poids 0,625 : 31,25 → 39,06, +8 ; avec une forme à 10, poids 0,5 : 27 → 33,25, +6.
    expect(pisteOf(levelPistes(inputsOf(150, weeks([12, 0])), rules), 'efforts')?.gain).toBe(8);
    expect(pisteOf(levelPistes(inputsOf(150, weeks([12, 0]), [10]), rules), 'efforts')?.gain).toBe(6);
  });

  it('un gain de moins d\'1 point est tu, sans dire « au maximum »', () => {
    // 595 min vigoureuses : 99,6 points ; +30 : 100. 0,5 × 0,4 = 0,2 point de note.
    const pistes = levelPistes(inputsOf(595, weeks([12, 3]), [50], 595));
    expect(pisteOf(pistes, 'efforts')).toBeUndefined();
    expect(pistes.parts.efforts).toMatchObject({ atMax: false, pistes: [], notice: null });
  });

  it('une part pleine : aucune piste, « au maximum » ; jours actifs absents quand toutes les semaines ont leur compte', () => {
    const pistes = levelPistes(inputsOf(700, weeks([12, 3]), [50], 700));
    expect(pistes.parts.efforts.atMax).toBe(true);
    expect(pistes.parts.regularite).toMatchObject({ atMax: true, pistes: [] });
    expect(levelPlainText(pistes.parts.regularite.notice!)).toBe('Au maximum');
    expect(pisteOf(pistes, 'jours')).toBeUndefined();
    // Semaines au-delà du compte (4 jours) : pleines aussi.
    expect(pisteOf(levelPistes(inputsOf(150, weeks([6, 4], [6, 3]), [50])), 'jours')).toBeUndefined();
  });

  it('+1 jour actif, seulement dans les semaines qui n\'ont pas leur compte, tenu 12 semaines', () => {
    // 6 tranches pleines, 6 à 1 jour : 66,7 → 83,3 ; 0,3 × 16,7 = +5.
    const piste = pisteOf(levelPistes(inputsOf(150, weeks([6, 3], [6, 1]), [50])), 'jours')!;
    expect(piste).toMatchObject({ part: 'regularite', gain: 5, note: 60, holdWeeks: 12 });
    expect(levelPlainText(piste.text)).toBe('+1 jour actif (20 min d\'effort au moins) par semaine dans les semaines qui en comptent moins de 3, pendant 12 semaines : +5 points');
    // Aucune semaine pleine : la phrase ne le précise pas.
    expect(levelPlainText(pisteOf(levelPistes(inputsOf(150, weeks([12, 1]), [50])), 'jours')!.text)).toMatch(/^\+1 jour actif \(20 min d'effort au moins\) par semaine, pendant/);
  });

  it('au-delà de 300 min, seules les vigoureuses font monter : la piste propose des minutes vigoureuses', () => {
    // 420 min modérées : gardées 300 (75 points) ; +30 vigoureuses : 330, 77,5 points.
    const piste = pisteOf(levelPistes(inputsOf(420, weeks([12, 3]), [50])), 'efforts')!;
    expect(levelPlainText(piste.text)).toMatch(/^\+30 min vigoureuses par semaine/);
    expect(piste.gain).toBe(1);
  });

  it('plafond : la marcheuse sans forme ne gagne rien à marcher plus, une première mesure lève le plafond', () => {
    const walks = Array.from({ length: 181 }, (_, d) => session(d, 60, 'running', 5));
    const inputs = levelInputs(walks, 62, [], NOW);
    expect(levelFromInputs(inputs)).toMatchObject({ note: 74, capped: true });
    const pistes = levelPistes(inputs);
    expect(pisteOf(pistes, 'efforts')).toBeUndefined();
    expect(pistes.parts.regularite.atMax).toBe(true);
    // Simulée à la médiane : 0,5 × 75 + 0,3 × 100 + 0,2 × 50 = 77,5.
    const first = pisteOf(pistes, 'premiere-forme')!;
    expect(first.note).toBe(levelFromInputs({ ...inputs, forme: [forme('course', 50)] }).note);
    expect(first.gain).toBe(first.note - 74);
    expect(first.gain).toBeGreaterThanOrEqual(3);
    expect(first.holdWeeks).toBeNull();
    expect(levelPlainText(first.text)).toMatch(/^Une première mesure de forme \(un 5 km couru ou un test de FC de repos\), au niveau moyen de ton âge : \+\d points, et le plafond de 74 levé$/);
    expect(pistes.parts.forme.notice).toBeNull();
  });

  it('une première mesure qui ferait baisser la note n\'est pas une piste : seulement ce qu\'elle lève', () => {
    // 55 et 66,7 sans forme : 59 ; avec 50 : 57,5.
    const wing = weekly([2, 5], 1, 180).map((d) => session(d, 90, 'wingfoil', 20));
    const pistes = levelPistes(levelInputs(wing, 45, [], NOW));
    expect(pisteOf(pistes, 'premiere-forme')).toBeUndefined();
    expect(levelPlainText(pistes.parts.forme.notice!)).toBe(
      'Une première mesure de forme (un 5 km couru ou un test de FC de repos) lèverait le plafond de 74 et ouvrirait les paliers « Très sportif » et « Athlète » ; à un niveau moyen pour ton âge, elle ne ferait pas monter la note.'
    );
  });

  it('FC de repos −5 bpm : plus basse vaut mieux, rang relu dans les repères de sa tranche', () => {
    // Homme de 30 ans, 62 bpm (69 avec l'écart de 7) : médiane, 50 points. 57 bpm (64) : rang 25 + 3/8 × 25 = 34,4, 65,6 points.
    const heart = restingHrForme([{ atMs: dayAt(10), bpm: 62 }], 'h', 1996, NOW)!;
    const inputs: LevelInputs = { ...inputsOf(150, weeks([12, 0])), forme: [heart] };
    // 25 + 0 + 10 = 35 ; forme 65,6 : 38,1.
    const piste = pisteOf(levelPistes(inputs), 'fc-repos')!;
    expect(piste).toMatchObject({ part: 'forme', source: 'coeur', gain: 3, note: 38, holdWeeks: null });
    expect(levelPlainText(piste.text)).toBe('FC de repos −5 bpm (de 62 à 57) : +3 points');
    // Déjà sous la plus basse valeur publiée (39 + 7 = 46 < 47) : au bout de la table, la forme est au maximum.
    const best = restingHrForme([{ atMs: dayAt(10), bpm: 39 }], 'h', 1996, NOW)!;
    const top = levelPistes({ ...inputs, forme: [best] });
    expect(pisteOf(top, 'fc-repos')).toBeUndefined();
    expect(top.parts.forme.atMax).toBe(true);
  });

  it('barre de la FC de repos : repères de la tranche, rang et « mieux que » cohérents avec les points', () => {
    // 58 + 7 = 65, entre 61 (25e) et 69 (50e) : 37,5e.
    const heart = restingHrForme([{ atMs: dayAt(10), bpm: 58 }], 'h', 1996, NOW)!;
    const scale = heart.scale!;
    expect(scale).toMatchObject({ value: 58, unit: 'bpm', position: 'within', lowerIsBetter: true, sex: 'h', fromAge: 20, toAge: 39, people: 'Américains', groupText: 'Américains de 20 à 39 ans', table: 'NHANES 1999-2008' });
    expect(scale.percentile).toBeCloseTo(37.5, 9);
    expect(scale.betterThan).toBeCloseTo(heart.points, 9);
    expect(rankOnScale(scale.refs, scale.value)?.percentile).toBeCloseTo(scale.percentile, 9);
    // Repères ramenés à l'échelle de la mesure : 47 de la table moins l'écart de 7.
    expect(scale.refs[0]).toEqual({ percentile: 1, value: 40 });
    expect(scale.refs.every((r, k) => k === 0 || r.percentile > scale.refs[k - 1].percentile)).toBe(true);
    // L'écart de la table déplace les repères, pas la mesure.
    const shifted = restingHrForme([{ atMs: dayAt(10), bpm: 61 }], 'h', 1996, NOW, { ...LEVEL_RULES, restHrTableOffsetBpm: 8 })!.scale!;
    expect(shifted.value).toBe(61);
    expect(rankOnScale(shifted.refs, shifted.value)?.percentile).toBeCloseTo(shifted.percentile, 9);
    expect(shifted.percentile).toBeCloseTo(50, 9);
  });

  describe('course et vélo : la meilleure des deux VO2max, pas leur moyenne (lot 342)', () => {
    const refs = [32.8, 42.1, 48.6, 55.1, 64.4].map((value, k) => ({ percentile: [5, 25, 50, 75, 95][k], value }));
    /** Une source de VO2max sur la table des hommes de 20 à 29 ans, son rang et sa barre. */
    const vo2 = (kind: 'course' | 'velo', value: number): FormeSource => {
      const rank = rankOnScale(refs, value)!;
      return {
        kind, points: rank.percentile, atMs: dayAt(5), file: `${kind}.json`, text: [{ text: `VO2max ${kind}` }],
        scale: formeScale({
          value, unit: 'ml/kg/min', percentile: rank.percentile, position: rank.position, refs, sex: 'h', fromAge: 20, toAge: 29,
          people: 'Européens', lowerIsBetter: false, table: 'essai', reference: 'essai',
        }),
      };
    };
    const heart = forme('coeur', 98);
    const formeOf = (sources: FormeSource[]) => part(levelFromInputs({ ...inputsOf(150, weeks([12, 0])), forme: sources }), 'forme');
    const run = vo2('course', 51);

    it('un trajet à vélo tranquille ne baisse jamais la note, une bonne sortie la monte', () => {
      const alone = formeOf([run, heart]).points!;
      expect(formeOf([run, vo2('velo', 34), heart]).points).toBeCloseTo(alone, 9);
      expect(formeOf([run, vo2('velo', 50.9), heart]).points).toBeCloseTo(alone, 9);
      const good = vo2('velo', 56);
      expect(formeOf([run, good, heart]).points).toBeCloseTo((good.points + 98) / 2, 9);
      expect(formeOf([run, good, heart]).points!).toBeGreaterThan(alone);
      // Seule, chaque source compte ; le cœur ne passe jamais par la comparaison.
      expect(formeOf([vo2('velo', 34)]).points).toBeCloseTo(vo2('velo', 34).points, 9);
      expect(countedForme([run, vo2('velo', 34), heart]).map((f) => f.kind)).toEqual(['course', 'coeur']);
      expect(countedForme([run, good, heart]).map((f) => f.kind)).toEqual(['velo', 'coeur']);
      // À égalité, la course.
      expect(countedForme([vo2('velo', 51), run]).map((f) => f.kind)).toEqual(['course']);
    });

    it('comparées par la VO2max, pas par le rang : une session d’une autre décennie ne renverse pas le choix', () => {
      const olderBand = { ...vo2('velo', 49), points: 80 };
      expect(countedForme([run, olderBand]).map((f) => f.kind)).toEqual(['course']);
    });

    it('la preuve ne nomme que les sources comptées', () => {
      expect(levelPlainText(formeOf([run, vo2('velo', 34), heart]).proof!)).toBe('VO2max course · coeur 98');
    });

    it('pistes : la VO2max non retenue n’en donne que si elle passe devant ; « au maximum » se lit sur les retenues', () => {
      const pistesOf = (sources: FormeSource[]) => levelPistes({ ...inputsOf(150, weeks([12, 0])), forme: sources }).parts.forme;
      const far = pistesOf([run, vo2('velo', 34)]);
      expect(far.pistes.map((p) => p.source)).toEqual(['course']);
      // À 50,5, +2 donne 52,5 : devant les 51 de la course, une piste de 1,5 et non de 2.
      const near = pistesOf([run, vo2('velo', 50.5)]);
      expect(near.pistes.map((p) => p.source)).toEqual(['course', 'velo']);
      expect(near.pistes[1].gain).toBeLessThanOrEqual(near.pistes[0].gain);
      const top = pistesOf([vo2('course', 66), vo2('velo', 34)]);
      expect(top.atMax).toBe(true);
      expect(top.pistes).toEqual([]);
    });
  });

  it('palier suivant : les points qui manquent et le plus petit ajout qui l\'atteint ; un palier qui demande la forme le dit', () => {
    // 150 min, 2 jours sur 3, forme 50 : 25 + 20 + 10 = 55, « Sportif » à 60.
    const next = levelPistes(inputsOf(150, weeks([12, 2]), [50])).nextPalier!;
    expect(next).toMatchObject({ missing: 5, needsForme: false, effortMinPerWeek: 60, activeDaysPerWeek: 1 });
    expect(next.palier.label).toBe('Sportif');
    expect(levelPlainText(next.text)).toBe('Encore 5 points pour « Sportif » : +60 min d\'effort par semaine pendant 6 semaines, ou +1 jour actif par semaine pendant 12 semaines.');
    const walks = Array.from({ length: 181 }, (_, d) => session(d, 60, 'running', 5));
    const capped = levelPistes(levelInputs(walks, 62, [], NOW)).nextPalier!;
    expect(capped).toMatchObject({ missing: 1, needsForme: true, effortMinPerWeek: null, activeDaysPerWeek: null });
    expect(levelPlainText(capped.text)).toBe('Encore 1 point pour « Très sportif », et une mesure de forme (un 5 km couru ou un test de FC de repos).');
    // Au dernier palier, ou sans note : rien.
    expect(levelPistes(inputsOf(700, weeks([12, 3]), [95], 700)).nextPalier).toBeNull();
    expect(levelPistes(inputsOf(null, null)).nextPalier).toBeNull();
  });
});
