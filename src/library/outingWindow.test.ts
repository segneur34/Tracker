import { describe, expect, it } from 'vitest';
import { addDays, startOfDay } from '../core/calendar';
import {
  WHOLE_WINDOW, agePosition, moveWindow, positionAge, windowAges, windowBounds, windowOf, windowParam, windowSpan, windowText, windowTicks,
} from './outingWindow';

const NOW = new Date(2026, 11, 26, 12).getTime();
const day = (age: number): number => addDays(startOfDay(NOW), -age);
const SPAN = 1000;

describe('fenêtre de la carte des sorties (lot 379)', () => {
  it('barre logarithmique : chaque jour se retrouve, les récents au large', () => {
    for (let age = 0; age <= SPAN; age++) expect(positionAge(agePosition(age, SPAN), SPAN)).toBe(age);
    expect(agePosition(0, SPAN)).toBe(0);
    expect(agePosition(SPAN, SPAN)).toBe(1);
    expect(agePosition(30, SPAN)).toBeCloseTo(0.5, 1);
    expect(windowSpan(day(400) + 5000, NOW)).toBe(400);
    expect(windowSpan(NOW, NOW)).toBe(1);
  });

  it('un curseur s’arrête à l’autre, et au bout il n’y a plus de borne', () => {
    const month = moveWindow(WHOLE_WINDOW, 'from', 30, SPAN, NOW);
    expect(month).toEqual({ from: day(30), to: null });
    const past = moveWindow(month, 'to', 90, SPAN, NOW);
    expect(past).toEqual({ from: day(30), to: day(30) });
    expect(moveWindow(past, 'from', 2, SPAN, NOW)).toEqual(past);
    expect(moveWindow(moveWindow(past, 'from', SPAN, SPAN, NOW), 'to', -3, SPAN, NOW)).toEqual(WHOLE_WINDOW);
  });

  it('le dernier jour est compris, heures d’été et d’hiver aussi', () => {
    expect(windowBounds({ from: day(30), to: day(2) })).toEqual({ fromMs: day(30), toMs: day(1) });
    expect(windowBounds(WHOLE_WINDOW)).toEqual({ fromMs: null, toMs: null });
    expect(windowAges({ from: day(300), to: day(200) }, SPAN, NOW)).toEqual({ from: 300, to: 200 });
    expect(windowAges({ from: day(3000), to: null }, SPAN, NOW)).toEqual({ from: SPAN, to: 0 });
  });

  it('textes et repères', () => {
    expect(windowText(WHOLE_WINDOW)).toBe('Depuis le début');
    expect(windowText({ from: day(0), to: null }, NOW)).toBe("Aujourd'hui");
    expect(windowText({ from: day(1), to: null }, NOW)).toBe("D'aujourd'hui au 25 déc. 2026");
    expect(windowText({ from: null, to: day(1) })).toBe('Du 25 déc. 2026 au début');
    expect(windowText({ from: day(2), to: day(1) })).toBe('Du 25 déc. 2026 au 24 déc. 2026');
    expect(windowText({ from: day(1), to: day(1) })).toBe('Le 25 déc. 2026');
    expect(windowTicks(SPAN).map((t) => t.label.replace('\u00a0', ' '))).toEqual(['1 sem.', '1 mois', '6 mois']);
    expect(windowTicks(5)).toEqual([]);
  });

  it('adresse : aller et retour, abîmée ignorée', () => {
    for (const w of [WHOLE_WINDOW, { from: day(30), to: null }, { from: null, to: day(3) }, { from: day(200), to: day(3) }]) {
      expect(windowOf(windowParam(w))).toEqual(w);
    }
    for (const text of ['trente', '2026-02-31..', '..x', '2026-03-02..2026-03-01', '1..2..3']) expect(windowOf(text)).toEqual(WHOLE_WINDOW);
  });
});
