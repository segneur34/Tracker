import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import { sessionRecord } from '../test/record.fixture';
import type { SessionRecord } from './record';
import type { WatchSourceSpan } from './watchIntake';
import { watchExtraText, watchOfferOf, watchTakeOptions, watchTakeQuestion, withWatchOffers, type ReplacedPhone } from './watchTake';

const T0 = Date.UTC(2026, 11, 7, 10, 0, 0);
const MIN = 60_000;
const span = (startMin: number, endMin: number) => ({ startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN });
const phone = (from: number, to: number, sport: SportType | null = 'running'): WatchSourceSpan => ({ ...span(from, to), source: 'enregistrement', sport });

describe('ce que la montre a de plus que le téléphone (lot 341)', () => {
  const extraMin = (watch: ReturnType<typeof span>, sessions: WatchSourceSpan[]) => {
    const offer = watchOfferOf(watch, sessions);
    return offer && offer.extraS / 60;
  };

  it('téléphone éteint en route : 9 min de plus, rien ; 10 min, rien encore ; 11 min, proposée', () => {
    expect(extraMin(span(1, 69), [phone(0, 60)])).toBeNull();
    expect(extraMin(span(1, 70), [phone(0, 60)])).toBeNull();
    expect(extraMin(span(1, 71), [phone(0, 60)])).toBe(11);
  });

  it('départ manqué par le téléphone : compté, seul ou avec la fin', () => {
    expect(extraMin(span(-15, 60), [phone(0, 60)])).toBe(15);
    expect(extraMin(span(-6, 65), [phone(0, 60)])).toBe(11);
    expect(extraMin(span(-4, 65), [phone(0, 60)])).toBeNull();
  });

  it('sortie coupée en deux au téléphone : le trou n\'en est pas, les deux sont à remplacer, la plus couverte d\'abord', () => {
    const [first, second] = [phone(0, 20), phone(40, 90)];
    expect(watchOfferOf(span(1, 89), [first, second])).toBeNull();
    expect(watchOfferOf(span(1, 120), [first, second])).toEqual({ extraS: 1800, replaced: [second, first] });
  });

  it('déjà dans la mémoire sous ce début, sans session du téléphone, ou seulement une séance sans position : rien', () => {
    expect(extraMin(span(1, 120), [phone(0, 60), { ...span(1, 120), source: 'import', sport: 'running' }])).toBeNull();
    expect(extraMin(span(1, 120), [])).toBeNull();
    expect(extraMin(span(1, 120), [{ ...span(0, 60), source: 'import', sport: 'running' }])).toBeNull();
    expect(extraMin(span(1, 120), [phone(0, 60, 'night-hr')])).toBeNull();
    expect(extraMin(span(1, 120), [phone(0, 60, null)])).toBe(60);
  });

  it('la montre ne couvre pas la moitié de la session du téléphone : rien à échanger', () => {
    expect(extraMin(span(100, 195), [phone(0, 180)])).toBeNull();
    expect(extraMin(span(80, 195), [phone(0, 180)])).toBe(15);
  });
});

describe('bandeaux', () => {
  it('une sortie, celle dont parle le bandeau : la phrase et le bouton y sont ajoutés', () => {
    expect(watchExtraText(3000)).toBe('La montre a 50 min de plus que le téléphone.');
    expect(withWatchOffers('Dite.', 1, [{ span: span(0, 120), extraS: 3000 }]))
      .toEqual([{ text: 'Dite. La montre a 50 min de plus que le téléphone.', takeWatch: span(0, 120) }]);
    expect(withWatchOffers('Dite.', 1, [])).toEqual([{ text: 'Dite.' }]);
  });

  it('plusieurs sorties : un bandeau daté par sortie à prendre', () => {
    const said = withWatchOffers('Dites.', 3, [{ span: span(0, 120), extraS: 3000 }, { span: span(1440, 1560), extraS: 3900 }]);
    expect(said).toHaveLength(3);
    expect(said[0]).toEqual({ text: 'Dites.' });
    expect(said[1].text).toMatch(/07\/12\/2026.* : la montre a 50 min de plus que le téléphone\.$/);
    expect(said[2]).toMatchObject({ text: expect.stringMatching(/08\/12\/2026.* : la montre a 1 h 05 de plus/) as string, takeWatch: span(1440, 1560) });
    expect(withWatchOffers('Dites.', 2, [{ span: span(0, 120), extraS: 3000 }])).toHaveLength(2);
  });
});

const record = (from: number, to: number, patch: Partial<SessionRecord> = {}): SessionRecord =>
  sessionRecord({ sport: 'running', ...patch }, { startMs: span(from, to).startMs, endMs: span(from, to).endMs });

describe('ce qui passe sur la session de la montre', () => {
  const lap = (at: number) => ({ workout: { reps: 1, workS: 60, restS: 30 }, laps: [{ kind: 'travail' as const, rep: 1, startMs: at, endMs: at + 60_000 }] });
  const mark = (at: number, label: string) => ({ timeMs: at, lat: null, lon: null, label });

  it('calcul, activité et matériel de la première ; séances et repères de toutes ; ni seuil ni allure', () => {
    const analysis = {
      windDeg: 90, activeThreshold: 8, referenceSpeedMs: 5, speedRange: null, effortThresholdMs: null, foil: false, pumping: null, waveThreshold: null,
      waveDirectionDeg: null, bikeWeightKg: null, loadKg: 6, savedAt: 1,
    };
    const first = record(40, 90, { activityId: 'a-trail', analysis, intervals: [lap(5)] as SessionRecord['intervals'], marks: [mark(50, 'Col')] });
    const second = record(0, 20, { activityId: 'a-autre', marks: [mark(10, 'Pont')] });
    expect(watchTakeOptions([first, second])).toEqual({
      sport: 'running', activityId: 'a-trail', intervals: [lap(5)], marks: [mark(10, 'Pont'), mark(50, 'Col')], analysis: { foil: false, loadKg: 6 },
    });
    expect(watchTakeOptions([record(0, 20)])).toEqual({ sport: 'running' });
  });

  it('les séances de la montre d\'abord, et celles du téléphone qu\'elle n\'a pas vues, dans l\'ordre du temps (élément 355)', () => {
    const at = (min: number) => T0 + min * MIN;
    const watch = (...intervals: ReturnType<typeof lap>[]) => ({ intervals, ...span(10, 90) });
    const phones = [
      record(40, 80, { intervals: [lap(at(60)), lap(at(75))] as SessionRecord['intervals'] }),
      record(0, 30, { intervals: [lap(at(15)), lap(at(20) + 30_000)] as SessionRecord['intervals'] }),
    ];
    // Chevauchée d'une demi-minute : le même timer, celle de la montre reste. Bord à bord (61 min) : deux séances.
    expect(watchTakeOptions(phones, watch(lap(at(20)), lap(at(61)))).intervals).toEqual([lap(at(15)), lap(at(20)), lap(at(60)), lap(at(61)), lap(at(75))]);
    expect(watchTakeOptions(phones, watch()).intervals).toEqual([lap(at(60)), lap(at(75)), lap(at(15)), lap(at(20) + 30_000)]);
    expect(watchTakeOptions([record(0, 20)], watch(lap(at(20)))).intervals).toEqual([lap(at(20))]);
    // Bornée à la trace de la montre ; toute hors d'elle, elle ne chasse pas celle du téléphone.
    const [cut] = watchTakeOptions([record(0, 20)], watch(lap(at(9) + 30_000))).intervals!;
    expect(cut.laps[0]).toMatchObject({ startMs: at(10), endMs: at(10) + 30_000 });
    const early = [record(0, 20, { intervals: [lap(at(5))] as SessionRecord['intervals'] })];
    expect(watchTakeOptions(early, watch(lap(at(5)))).intervals).toEqual([lap(at(5))]);
  });
});

describe('question posée avant l\'échange', () => {
  const ask = (watch: ReturnType<typeof span>, ...phones: (Partial<ReplacedPhone> & { record: SessionRecord })[]) =>
    watchTakeQuestion(watch, phones.map((p) => ({ motion: false, ...p })));

  it('à pied, sans capteurs : les deux durées, ce qui passe, la corbeille', () => {
    expect(ask(span(0, 118), { record: record(0, 70) })).toBe(
      'Prendre la session de la montre (1 h 58) à la place de celle du téléphone (1 h 10) ? Le nom, les notes, les repères et les séances passent sur elle. '
      + 'Celle du téléphone reste 30 jours dans la corbeille.',
    );
  });

  it('en voile « le vent », en surf « le sens des vagues » ; les capteurs seulement s\'il y en a, et ce que le calcul en tire', () => {
    const sail = ask(span(0, 118), { record: record(0, 70, { sport: 'wingfoil' }), motion: true });
    expect(sail).toContain('Le nom, les notes, le vent, les repères et les séances passent sur elle. Les sauts et le pumping, mesurés par le téléphone, n\'y seront pas. Celle');
    expect(ask(span(0, 118), { record: record(0, 70, { sport: 'wingfoil' }) })).not.toContain('sauts');
    const surf = ask(span(0, 118), { record: record(0, 70, { sport: 'surf' }), motion: true });
    expect(surf).toContain('le sens des vagues, les repères');
    expect(surf).toContain('Le pumping, mesuré par le téléphone, n\'y sera pas.');
    const jumps = { version: 1, computedAt: '', jumps: [{}] } as unknown as SessionRecord['jumps'];
    expect(ask(span(0, 118), { record: record(0, 70, { jumps }) })).toContain('Les sauts, mesurés par le téléphone, n\'y seront pas.');
    // Capture de la seule cadence : pas de sauts à perdre.
    const cadence = { version: 1, computedAt: '', jumps: [], measured: false } as SessionRecord['jumps'];
    expect(ask(span(0, 118), { record: record(0, 70, { jumps: cadence }), motion: true })).not.toContain('sauts');
  });

  it('montre partie bien après le téléphone : ce que lui seul a est dit perdu', () => {
    expect(ask(span(20, 90), { record: record(0, 70) })).toContain('20 min que seul le téléphone a enregistrées n\'y seront pas.');
    expect(ask(span(0.5, 90), { record: record(0, 70) })).not.toContain('seul le téléphone');
  });

  it('sortie coupée en deux au téléphone : ses sessions au pluriel', () => {
    const asked = ask(span(0, 118), { record: record(30, 70) }, { record: record(0, 20) });
    expect(asked).toMatch(/^Prendre la session de la montre \(1 h 58\) à la place des 2 sessions du téléphone \(1 h 00\) \?/);
    expect(asked).toMatch(/Celles du téléphone restent 30 jours dans la corbeille\.$/);
    expect(asked).not.toContain('saisies diffèrent');
  });

  it('un nom ou des notes sur chacune des deux : la question dit lesquels passent', () => {
    const said = 'Là où vos saisies diffèrent, celles de la session de 40 min passent, les autres restent avec leur session.';
    const two = (a: Partial<SessionRecord>, b: Partial<SessionRecord>) => ask(span(0, 118), { record: record(30, 70, a) }, { record: record(0, 20, b) });
    const notes = { comment: 'Vent fou' } as unknown as SessionRecord['notes'];
    expect(two({ name: 'A' }, { name: 'B' })).toContain(said);
    expect(two({ notes }, { notes })).toContain(said);
    expect(two({ name: 'A' }, { name: 'A' })).not.toContain('diffèrent');
    expect(two({ name: 'A' }, { notes })).not.toContain('diffèrent');
  });
});
