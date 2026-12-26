import { describe, expect, it } from 'vitest';
import { sessionRecord } from '../test/record.fixture';
import { SUMMARY_CALC_VERSION, type SessionRecord, type SessionSummary } from './record';
import { addRecordEdits, mergeChangedRecord } from './recordMerge';
import { summaryShareStats } from './shareStats';
import { shownAnalysisValues, withAnalysisSeal } from './summarySeals';
import { withSummary } from './summaryOptions';

const KEY = '[null,null,null,null,["route",9]]';
const OTHER_KEY = '[null,null,null,null,["route",14]]';

/** Résumé du calcul du jour, aux réglages `KEY` sauf mention contraire. */
const summary = (patch: Partial<SessionSummary> = {}): SessionSummary => sessionRecord({}, { optionsKey: KEY, ...patch }).summary;

/** Le même, une puissance posée par l'analyse et scellée pour les réglages `key`. */
const sealed = (avgPowerW: number, key: string = KEY, patch: Partial<SessionSummary> = {}): SessionSummary =>
  withAnalysisSeal(summary({ avgPowerW, ...patch }), { calcVersion: SUMMARY_CALC_VERSION, optionsKey: key });

const powerShown = (s: SessionSummary): string | undefined =>
  summaryShareStats(s, 'velo', { speed: 'kmh', distance: 'km' }).find((stat) => stat.key === 'puissance')?.value;

describe('chiffres de l’analyse : montrés seulement s’ils valent pour le résumé', () => {
  it('scellés aux réglages du résumé : montrés ; à d’autres, « — », jamais faux', () => {
    expect(powerShown(sealed(180))).toBe('180 W');
    expect(powerShown(sealed(180, OTHER_KEY))).toBe('—');
    expect(powerShown({ ...sealed(180), calcVersion: SUMMARY_CALC_VERSION + 1 })).toBe('—');
  });

  it('valeur remise par une version qui ne connaît pas le sceau : « — », sceau resté ou absent', () => {
    expect(powerShown({ ...sealed(180), avgPowerW: 150 })).toBe('—');
    expect(powerShown(summary({ avgPowerW: 150 }))).toBe('—');
  });

  it('fiche d’avant les sceaux, pas encore refaite : telle quelle', () => {
    expect(shownAnalysisValues(summary({ calcVersion: 29, avgPowerW: 150, pumpingShare: 0.2 }))).toEqual({ avgPowerW: 150, pumpingShare: 0.2 });
  });

  it('posé deux fois, le sceau ne réécrit rien ; sans chiffre, il s’en va', () => {
    const once = sealed(180);
    expect(withAnalysisSeal(once, once)).toBe(once);
    const { avgPowerW: _removed, ...without } = once;
    expect(withAnalysisSeal(without, once)).toEqual(summary());
    const none = summary();
    expect(withAnalysisSeal(none, none)).toBe(none);
  });
});

describe('résumé refait', () => {
  const redo = (before: SessionSummary, key: string): SessionSummary =>
    withSummary({ ...sessionRecord(), summary: before }, summary({ optionsKey: key, distanceM: 30_000 })).summary;

  it('mêmes réglages : la valeur reste, scellée ; réglages changés : elle tombe', () => {
    expect(redo(sealed(180), KEY)).toEqual({ ...sealed(180), distanceM: 30_000 });
    expect(redo(sealed(180), OTHER_KEY)).toEqual(summary({ optionsKey: OTHER_KEY, distanceM: 30_000 }));
  });

  it('valeur écrite par l’analyse avant l’arrivée du résumé refait : elle survit', () => {
    // Le résumé a encore l'ancienne empreinte ; la valeur est déjà scellée pour la nouvelle.
    expect(redo(sealed(210, OTHER_KEY), OTHER_KEY)).toMatchObject({ optionsKey: OTHER_KEY, avgPowerW: 210 });
  });

  it('valeur d’un calcul antérieur, scellée ou reprise d’une fiche d’avant : elle tombe au calcul suivant', () => {
    const carried = redo(summary({ calcVersion: 29, avgPowerW: 150 }), KEY);
    expect(powerShown(carried)).toBe('150 W');
    const next = withSummary({ ...sessionRecord(), summary: carried }, summary({ calcVersion: SUMMARY_CALC_VERSION + 1 })).summary;
    expect(next.avgPowerW).toBeUndefined();
    expect(next.analysisSeal).toBeUndefined();
  });

  /** Chiffres `values` scellés par la version `from`, dans un résumé refait par la version `to`. */
  const carriedOver = (values: Partial<SessionSummary>, from: number, to: number): SessionSummary => {
    const old = summary({ calcVersion: from, ...values });
    return withSummary({ ...sessionRecord(), summary: withAnalysisSeal(old, old) }, summary({ calcVersion: to })).summary;
  };

  it('puissance scellée par les versions 31 à 35, qui donnent les mêmes chiffres que la 36 : elle reste ; par la 30, elle tombe', () => {
    for (const from of [31, 32, 33, 34, 35, 36]) {
      for (const to of [32, 33, 34, 35, 36].filter((version) => version >= from)) {
        expect(powerShown(carriedOver({ avgPowerW: 180 }, from, to)), `${from} vers ${to}`).toBe('180 W');
      }
    }
    expect(carriedOver({ avgPowerW: 180 }, 30, 36).avgPowerW).toBeUndefined();
    expect(carriedOver({ avgPowerW: 180 }, 36, 37).avgPowerW).toBeUndefined();
  });

  it('part du vol pompée, voile : la 33 change les vols, l\'ancienne tombe avec son sceau ; celle de la 33 tient, la 34 ne touchant que la FC', () => {
    const pumpingShare = 0.2;
    expect(carriedOver({ pumpingShare }, 31, 32).pumpingShare).toBe(pumpingShare);
    for (const from of [31, 32]) {
      for (const to of [33, 34]) {
        const redone = carriedOver({ pumpingShare }, from, to);
        expect(redone.pumpingShare, `${from} vers ${to}`).toBeUndefined();
        expect(redone.analysisSeal, `${from} vers ${to}`).toBeUndefined();
      }
    }
    expect(carriedOver({ pumpingShare }, 33, 33).pumpingShare).toBe(pumpingShare);
    expect(carriedOver({ pumpingShare }, 33, 34).pumpingShare).toBe(pumpingShare);
    // La 35 ne compte plus les relances de moins de 5 s.
    for (const from of [33, 34]) expect(carriedOver({ pumpingShare }, from, 35).pumpingShare).toBeUndefined();
    expect(carriedOver({ pumpingShare }, 35, 35).pumpingShare).toBe(pumpingShare);
    // La 36 ne touche que la vitesse à pied et les meilleurs efforts.
    expect(carriedOver({ pumpingShare }, 35, 36).pumpingShare).toBe(pumpingShare);
    expect(carriedOver({ pumpingShare }, 36, 37).pumpingShare).toBeUndefined();
    // Écrite par l'analyse avant l'arrivée du résumé refait : elle est déjà scellée pour lui.
    const waiting = withAnalysisSeal(summary({ calcVersion: 32, pumpingShare }), { calcVersion: 33, optionsKey: KEY });
    expect(withSummary({ ...sessionRecord(), summary: waiting }, summary({ calcVersion: 33 })).summary.pumpingShare).toBe(pumpingShare);
  });

  it('valeur sans sceau dans un résumé à jour (version ancienne) : elle tombe', () => {
    expect(redo(summary({ avgPowerW: 150 }), KEY).avgPowerW).toBeUndefined();
  });
});

describe('fiches fondues : la valeur et son sceau vont ensemble', () => {
  const record = (s: SessionSummary): SessionRecord => ({ ...sessionRecord({ sport: 'cycling' }), summary: s });
  /** Fond la fiche du disque et celle de la mémoire, changée depuis `read`. */
  const merged = (read: SessionSummary, disk: SessionSummary, mine: SessionSummary, datedByClock = true): SessionSummary => {
    const edits = new Map<string, unknown>();
    addRecordEdits(edits, record(read), record(mine));
    return mergeChangedRecord(record(disk), record(mine), edits, { datedByClock }).record.summary;
  };

  it('valeur posée ici, le résumé refait pas encore arrivé : gardée avec son sceau, même devant une valeur d’avant', () => {
    expect(merged(sealed(180), sealed(180), sealed(210, OTHER_KEY))).toEqual(sealed(210, OTHER_KEY));
  });

  it('valeur sans sceau, d’une version ancienne : elle ne remplace pas une valeur qui vaut, d’un côté comme de l’autre', () => {
    const stale = summary({ avgPowerW: 150 });
    expect(merged(sealed(180), stale, sealed(180))).toEqual(sealed(180));
    expect(merged(summary(), sealed(180), stale)).toEqual(sealed(180));
  });

  it('valeur retirée ici (poids effacé, foil décoché) : retirée', () => {
    expect(merged(sealed(180), sealed(180), summary())).toEqual(summary());
  });

  it('entre deux appareils : une valeur faite à d’autres réglages, ou retirée, n’efface pas celle qui vaut ici', () => {
    expect(merged(sealed(180, OTHER_KEY), sealed(180), sealed(210, OTHER_KEY), false)).toEqual(sealed(180));
    expect(merged(sealed(180), sealed(180), summary(), false)).toEqual(sealed(180));
    // Aux mêmes réglages, la dernière analyse passe ; sans rien ici, elle passe aussi, avec son sceau.
    expect(merged(sealed(180), sealed(180), sealed(210), false)).toEqual(sealed(210));
    expect(merged(summary(), summary(), sealed(210, OTHER_KEY), false)).toEqual(sealed(210, OTHER_KEY));
  });
});
