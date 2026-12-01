import { describe, expect, it } from 'vitest';
import { TEST_SIGNAL_TONES } from './signalTones';

describe('TEST_SIGNAL_TONES', () => {
  it('un bip court, ou 2 ou 3 bips brefs serrés ; un long au palier ; court, long, long double à la fin de la rampe', () => {
    expect(TEST_SIGNAL_TONES.bien.map((t) => t.tone)).toEqual(['court']);
    expect(TEST_SIGNAL_TONES.trop.map((t) => t.tone)).toEqual(['bref', 'bref']);
    expect(TEST_SIGNAL_TONES.accelere.map((t) => t.tone)).toEqual(['bref', 'bref', 'bref']);
    expect(TEST_SIGNAL_TONES.accelere[2].delayMs).toBeLessThan(1000);
    expect(TEST_SIGNAL_TONES.trop.map((t) => t.delayMs)).toEqual([0, 165]);
    expect(TEST_SIGNAL_TONES.palier.map((t) => t.tone)).toEqual(['long']);
    expect(TEST_SIGNAL_TONES.finRampe.map((t) => t.tone)).toEqual(['court', 'long', 'final']);
  });

  it('effort minuté (263b) : un long au départ, un court à chaque minute, court, long, long double à la fin', () => {
    expect(TEST_SIGNAL_TONES.depart.map((t) => t.tone)).toEqual(['long']);
    expect(TEST_SIGNAL_TONES.minute.map((t) => t.tone)).toEqual(['court']);
    expect(TEST_SIGNAL_TONES.finEffort).toEqual(TEST_SIGNAL_TONES.finRampe);
  });
});
