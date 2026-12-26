import { describe, expect, it } from 'vitest';
import {
  barMarks, effortBars, effortRefLines, effortRefsText, formeProofText, fullWeeks, fullWeeksText, intensityText, regularityRefText, standingPhrase, weightText,
} from './levelDetail';
import { LEVEL_RULES, formeScale, levelPlainText, restingHrForme, type FormeScale, type FormeSource } from './sportLevel';
import { VO2MAX_EDVARDSEN_2013 } from '../running/vo2maxNorms';

const NOW = new Date(2026, 10, 26, 12).getTime();
const dayAt = (daysAgo: number) => new Date(2026, 10, 26 - daysAgo, 8).getTime();

/** VO2max d'un homme de 35 ans, repères Edvardsen des 30 à 39 ans. */
const vo2Scale = (value: number, percentile: number, position: FormeScale['position'] = 'within', sex: FormeScale['sex'] = 'h'): FormeScale => formeScale({
  value,
  unit: 'ml/kg/min',
  percentile,
  position,
  refs: [32.2, 40.5, 46.2, 51.9, 60.2].map((v, k) => ({ percentile: [5, 25, 50, 75, 95][k], value: v })),
  sex,
  fromAge: 30,
  toAge: 39,
  lowerIsBetter: false,
  people: VO2MAX_EDVARDSEN_2013.people[sex],
  table: 'Edvardsen 2013',
  reference: 'adultes norvégiens tirés au sort (Oslo, Edvardsen 2013)',
});

describe('détail d\'une part de la note (lot 258c)', () => {
  it('poids en pourcentage court', () => {
    expect(weightText(0.5)).toBe('50 %');
    expect(weightText(0.625)).toBe('62,5 %');
  });

  it('repères de la barre de VO2max : 5, 25, médiane, 75, 95, de gauche à droite', () => {
    expect(barMarks(vo2Scale(44, 40.4))).toEqual([
      { betterThan: 5, value: 32.2 }, { betterThan: 25, value: 40.5 }, { betterThan: 50, value: 46.2 },
      { betterThan: 75, value: 51.9 }, { betterThan: 95, value: 60.2 },
    ]);
  });

  it('FC de repos : plus basse vaut mieux, les valeurs décroissent de gauche à droite (82, 69, 62, 54, 45, NHANES moins l\'écart de 7 bpm)', () => {
    const heart = restingHrForme([{ atMs: dayAt(1), bpm: 52 }], 'h', 1996, NOW)!;
    expect(barMarks(heart.scale!)).toEqual([
      { betterThan: 5, value: 82 }, { betterThan: 25, value: 69 }, { betterThan: 50, value: 62 },
      { betterThan: 75, value: 54 }, { betterThan: 95, value: 45 },
    ]);
    // 52 + 7 = 59 bpm : entre 55 (10e) et 61 (25e), le 10 + (4 / 6) × 15 = 20e, donc mieux que 80 %.
    expect(heart.scale!.betterThan).toBeCloseTo(80, 9);
    expect(levelPlainText(standingPhrase(heart.scale!))).toBe('Mieux que 80 % des Américains de 20 à 39 ans');
  });

  it('place en une phrase ; aux bouts de la table, « plus de » ou « moins de » (rien n\'est extrapolé)', () => {
    const phrase = standingPhrase(vo2Scale(44, 40.4));
    expect(levelPlainText(phrase)).toBe('Mieux que 40 % des Norvégiens de 30 à 39 ans');
    expect(levelPlainText(standingPhrase(vo2Scale(44, 40.4, 'within', 'f')))).toBe('Mieux que 40 % des Norvégiennes de 30 à 39 ans');
    expect(phrase.filter((c) => c.strong).map((c) => c.text)).toEqual(['40 %']);
    expect(levelPlainText(standingPhrase(vo2Scale(65, 95, 'above')))).toBe('Parmi les 5 % les meilleurs des Norvégiens de 30 à 39 ans');
    expect(levelPlainText(standingPhrase(vo2Scale(30, 5, 'below')))).toBe('Parmi les 5 % les moins bons des Norvégiens de 30 à 39 ans');
    // FC de repos sous la plus basse publiée (47 bpm, écart de 7 compris : 39 + 7 = 46) : le bout favorable.
    const best = restingHrForme([{ atMs: dayAt(1), bpm: 39 }], 'h', 1996, NOW)!;
    expect(levelPlainText(standingPhrase(best.scale!))).toBe('Parmi les 1 % les meilleurs des Américains de 20 à 39 ans');
    const worst = restingHrForme([{ atMs: dayAt(1), bpm: 120 }], 'h', 1996, NOW)!;
    expect(levelPlainText(standingPhrase(worst.scale!))).toBe('Parmi les 1 % les moins bons des Américains de 20 à 39 ans');
  });

  it('forme : la phrase ne compte que les mesures retenues, la moins bonne des deux VO2max mise à part (lot 342)', () => {
    const source = (kind: FormeSource['kind'], value: number): FormeSource =>
      ({ kind, points: 50, atMs: dayAt(3), file: null, text: [], scale: vo2Scale(value, 50) });
    const heart = restingHrForme([{ atMs: dayAt(1), bpm: 60 }], 'h', 1996, NOW)!;
    const end = 'La barre dit quelle part des gens de ton âge et de ton sexe tu dépasses.';
    expect(formeProofText([source('course', 50)])).toBe(`Ta mesure. ${end}`);
    expect(formeProofText([source('course', 50), heart])).toBe(`La moyenne de tes deux mesures. ${end}`);
    expect(formeProofText([source('course', 50), source('velo', 40), heart])).toBe(`La moyenne de tes deux mesures. ${end}`);
    expect(formeProofText([source('course', 50), source('velo', 40)])).toBe(`Ta mesure. ${end}`);
  });

  it('efforts : intensités, lignes du graphe et barème en clair, tirés des règles', () => {
    expect(intensityText()).toBe('Une minute vigoureuse compte double, une tranquille moitié.');
    expect(effortRefLines(1)).toEqual([{ minutes: 150, points: 50 }, { minutes: 300, points: 75 }]);
    expect(effortRefLines(2).map((l) => l.minutes)).toEqual([300, 600]);
    expect(effortRefsText(1)).toBe('150 min par semaine donnent 50 points, 300 en donnent 75, 600 le maximum ; au-delà de 300, seules les vigoureuses font encore monter.');
    const rules = { ...LEVEL_RULES, effortRefs: [{ minutes: 0, points: 0 }, { minutes: 200, points: 60 }, { minutes: 500, points: 100 }], effortVigorousOnlyAboveMin: 200 };
    expect(effortRefLines(1, rules)).toEqual([{ minutes: 200, points: 60 }]);
    expect(effortRefsText(1, rules)).toBe('200 min par semaine donnent 60 points, 500 le maximum ; au-delà de 200, seules les vigoureuses font encore monter.');
  });

  it('efforts : barres de la plus ancienne à la plus récente', () => {
    const byWeek = [1, 2, 3].map((k) => ({ fromMs: k, days: 7, equivalentMin: k * 10, vigorousMin: 0 }));
    expect(effortBars({ days: 21, perWeek: 20, vigorousPerWeek: 0, youthFactor: 1, byWeek }).map((w) => w.fromMs)).toEqual([3, 2, 1]);
  });

  it('régularité : semaines qui ont leur compte, en clair', () => {
    const r = { activeBySlice: [3, 2, 1, 3, 4, 2, 2, 3, 1, 2, 3, 3] };
    expect(fullWeeks(r)).toBe(6);
    expect(levelPlainText(fullWeeksText(r))).toBe(' ; 6 semaines sur 12 atteignent 3 jours.');
    expect(fullWeeksText(r).filter((c) => c.strong).map((c) => c.text)).toEqual(['6 semaines sur 12']);
    expect(levelPlainText(fullWeeksText({ activeBySlice: [3, 0, 0, 0, 0, 0] }))).toBe(' ; 1 semaine sur 6 atteint 3 jours.');
    expect(levelPlainText(fullWeeksText({ activeBySlice: [2, 2] }))).toBe(' ; aucune semaine sur 2 n\'atteint 3 jours.');
    expect(regularityRefText(12)).toBe('Un jour actif compte au moins 20 min d\'effort. Chaque semaine à 3 jours ou plus vaut 1/12 de la part, une semaine plus creuse à proportion de ses jours.');
  });
});
