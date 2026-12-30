import { describe, expect, it } from 'vitest';
import { isSelectionFull, toggleSelected } from './sessionSelection';

describe('sélection de sorties', () => {
  it('coche à la suite, décoche, et ne dépasse pas la limite', () => {
    expect(toggleSelected([], 'a')).toEqual(['a']);
    expect(toggleSelected(['b'], 'a', 2)).toEqual(['b', 'a']);
    expect(toggleSelected(['b', 'a'], 'b', 2)).toEqual(['a']);
    const full = ['a', 'b'];
    expect(toggleSelected(full, 'c', 2)).toBe(full);
    expect(toggleSelected(full, 'c')).toEqual(['a', 'b', 'c']);
  });

  it('pleine seulement avec une limite', () => {
    expect(isSelectionFull(['a', 'b'], 2)).toBe(true);
    expect(isSelectionFull(['a'], 2)).toBe(false);
    expect(isSelectionFull(['a', 'b', 'c'])).toBe(false);
  });
});
