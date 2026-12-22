import { describe, expect, it } from 'vitest';
import { counterLaunchQuestion } from './unrecordedCounter';

describe('counterLaunchQuestion', () => {
  it('prévient avant de lancer un compteur ou le chrono sans enregistrement', () => {
    expect(counterLaunchQuestion('compteur', false))
      .toBe("L'enregistrement n'est pas lancé : rien ne sera enregistré. Êtes-vous sûr de vouloir lancer le compteur sans lui ?");
    expect(counterLaunchQuestion('chrono', false)).toContain('lancer le chrono sans lui ?');
  });

  it('ne demande rien pendant un enregistrement', () => {
    expect(counterLaunchQuestion('compteur', true)).toBeNull();
    expect(counterLaunchQuestion('chrono', true)).toBeNull();
  });

  it("une séance déjà en cours : une seule question, qui dit aussi l'absence d'enregistrement", () => {
    expect(counterLaunchQuestion('compteur', true, true)).toBe("Une séance du compteur est en cours : l'arrêter et lancer celle-ci ?");
    const both = counterLaunchQuestion('compteur', false, true)!;
    expect(both).toContain('rien ne sera enregistré');
    expect(both).toContain("l'arrêter et lancer celle-ci ?");
    expect(both.match(/\?/g)).toHaveLength(1);
  });
});
