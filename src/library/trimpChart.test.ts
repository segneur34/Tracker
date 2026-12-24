import { describe, expect, it } from 'vitest';
import { buildTrimpChart, trimpGridLines, trimpWeeks } from './trimpChart';
import type { TrimpOf } from './stats';

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const hr = { avgBpm: 140, maxBpm: 160, coveredS: 3600, histogram: { fromBpm: 140, seconds: [3600] } };
const session = (file: string, startMs: number, activityId: string, withHr = true) =>
  ({ file, startMs, endMs: startMs + 3_600_000, distanceM: 10_000, activityId, heartRate: withHr ? hr : null });
// Charge posée à la main : 50 à pied, 80 à vélo.
const trimpOf: TrimpOf = (s) => (s.heartRate ? (s.activityId === 'velo' ? 80 : 50) : null);

describe('buildTrimpChart', () => {
  const now = at(2026, 12, 8, 18);
  const list = [
    session('a', at(2026, 12, 7), 'course'),
    session('b', at(2026, 12, 7, 17), 'velo'),
    session('c', at(2026, 12, 3), 'course'),
    session('d', at(2026, 12, 2), 'course', false),
  ];

  it('une barre par jour sur 30 jours, la charge empilée par activité', () => {
    const chart = buildTrimpChart(list, trimpOf, 'trente', now, ['course', 'velo']);
    expect(chart.unit).toBe('jour');
    expect(chart.total).toBe(180);
    const day = chart.bars.find((b) => b.startMs === at(2026, 12, 7, 0))!;
    expect(day.total).toBe(130);
    expect(day.stacks).toEqual([{ activityId: 'course', trimp: 50 }, { activityId: 'velo', trimp: 80 }]);
    // La session sans FC ne compte pas.
    expect(chart.bars.find((b) => b.startMs === at(2026, 12, 2, 0))!.sessions).toEqual([]);
    expect(buildTrimpChart(list, trimpOf, 'semaine', now, ['course', 'velo']).unit).toBe('jour');
  });

  it('par semaine au-delà de 30 jours, par mois sur tout', () => {
    const year = buildTrimpChart(list, trimpOf, 'annee', now, ['course', 'velo']);
    expect(year.unit).toBe('semaine');
    expect(year.total).toBe(180);
    expect(year.bars.filter((b) => b.total > 0).map((b) => b.total)).toEqual([50, 130]);
    expect(buildTrimpChart(list, trimpOf, 'tout', now, ['course']).unit).toBe('mois');
  });
});

describe('trimpWeeks', () => {
  it('la charge de chaque semaine sur 30 jours, lundi compris dans la sienne, sans rien perdre', () => {
    // Le 8 décembre 2026 est un mardi : 30 jours depuis le lundi 9 novembre.
    const list = [
      session('a', at(2026, 12, 7), 'course'),
      session('b', at(2026, 12, 6, 23), 'velo'),
      session('c', at(2026, 11, 30), 'course'),
      session('d', at(2026, 11, 9), 'course'),
    ];
    const chart = buildTrimpChart(list, trimpOf, 'trente', at(2026, 12, 8, 18), ['course', 'velo']);
    const weeks = trimpWeeks(chart.bars);
    expect(weeks.map((w) => w.days)).toEqual([7, 7, 7, 7, 2]);
    expect(weeks.map((w) => w.total)).toEqual([50, 0, 0, 130, 50]);
  });

  it('première semaine entamée : ses seuls jours montrés', () => {
    const chart = buildTrimpChart([], trimpOf, 'trente', at(2026, 12, 10, 18), []);
    expect(trimpWeeks(chart.bars).map((w) => w.days)).toEqual([5, 7, 7, 7, 4]);
  });

  it('sans barre, aucune semaine', () => {
    expect(trimpWeeks([])).toEqual([]);
  });
});

describe('trimpGridLines', () => {
  it("de 25 en 25, le chiffre une ligne sur deux, jusqu'à la plus haute barre", () => {
    expect(trimpGridLines(160, 0.5, 10)).toEqual([
      { value: 25, labelled: false }, { value: 50, labelled: true }, { value: 75, labelled: false },
      { value: 100, labelled: true }, { value: 125, labelled: false }, { value: 150, labelled: true },
    ]);
  });
  it('de 50 en 50 quand 25 serrerait trop', () => {
    // 0,3 px par point : 25 ferait 7,5 px, 50 fait 15 px.
    expect(trimpGridLines(320, 0.3, 10).map((l) => l.value)).toEqual([50, 100, 150, 200, 250, 300]);
  });
  it('pas élargi quand les lignes se serreraient', () => {
    // 2 000 points sur 100 px : 50 ferait 2,5 px, 250 fait 12,5 px.
    const lines = trimpGridLines(2000, 100 / 2000, 10);
    expect(lines.map((l) => l.value)).toEqual([250, 500, 750, 1000, 1250, 1500, 1750, 2000]);
    expect(lines.filter((l) => l.labelled).map((l) => l.value)).toEqual([500, 1000, 1500, 2000]);
  });
  it('rien sous 25 ni sans barre', () => {
    expect(trimpGridLines(20, 2, 10)).toEqual([]);
    expect(trimpGridLines(0, 2, 10)).toEqual([]);
  });
});
