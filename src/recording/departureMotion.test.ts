import { describe, expect, it } from 'vitest';
import { departureMotion, type MotionWishes } from './departureMotion';

const NOTHING: MotionWishes = { jumps: false, pumping: false, turns: false, cadence: false, placement: null, foil: false };

describe('capteurs d’un départ', () => {
  it('rien à mesurer : pas de capture', () => {
    expect(departureMotion({ ...NOTHING, foil: true, placement: 'dos' })).toBeNull();
  });

  it('sauts : à leur emplacement, avec le foil et la cadence', () => {
    expect(departureMotion({ ...NOTHING, jumps: true, pumping: true, foil: true, placement: 'dos' }))
      .toStrictEqual({ placement: 'dos', foil: true, jumps: true, cadence: false });
    expect(departureMotion({ ...NOTHING, jumps: true, cadence: true, placement: 'bras' }))
      .toStrictEqual({ placement: 'bras', foil: false, jumps: true, cadence: true });
  });

  it('pumping ou virages sans les sauts : sur la poitrine, quel que soit l’emplacement réglé', () => {
    const chest = { placement: 'poitrine', foil: true, jumps: true, cadence: false };
    expect(departureMotion({ ...NOTHING, pumping: true, foil: true, placement: 'taille' })).toStrictEqual(chest);
    expect(departureMotion({ ...NOTHING, turns: true })).toStrictEqual({ ...chest, foil: false });
  });

  it('cadence seule : à l’emplacement réglé, sinon à la taille', () => {
    expect(departureMotion({ ...NOTHING, cadence: true })).toStrictEqual({ placement: 'taille', foil: false, jumps: false, cadence: true });
    expect(departureMotion({ ...NOTHING, cadence: true, placement: 'bras' })?.placement).toBe('bras');
  });
});
