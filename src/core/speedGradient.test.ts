import { describe, expect, it } from 'vitest';
import {
  ABOVE_RANGE_SHARE,
  GRADIENT_END,
  SLOW_COLOR,
  GRADIENT_HIGH_SHARE,
  gradientBlackAt,
  gradientColor,
  gradientScaleCss,
  speedGradientColor,
} from './speedGradient';

const rgbOf = (color: string): number[] => (color.match(/\d+/g) ?? []).map(Number);

describe('dégradé de la trace, prolongé au-dessus de la borne haute', () => {
  it('garde le bleu à la borne basse, le vert au milieu et le rouge à la borne haute', () => {
    expect(gradientColor(0)).toBe('rgb(30, 136, 229)');
    expect(gradientColor(0.5)).toBe('rgb(67, 160, 71)');
    expect(gradientColor(1)).toBe('rgb(229, 57, 53)');
  });

  it('passe au violet à mi-chemin, puis au noir à la borne haute plus la moitié de la plage', () => {
    expect(ABOVE_RANGE_SHARE).toBe(0.5);
    expect(GRADIENT_END).toBe(1.5);
    expect(gradientColor(1.25)).toBe('rgb(156, 0, 255)');
    expect(gradientColor(1.5)).toBe('rgb(20, 20, 20)');
    expect(gradientColor(3)).toBe('rgb(20, 20, 20)');
    expect(gradientColor(-1)).toBe(gradientColor(0));
  });

  it('reste continu, sans saut, du bleu au noir', () => {
    let previous = rgbOf(gradientColor(0));
    for (let t = 0.01; t <= GRADIENT_END + 1e-9; t += 0.01) {
      const current = rgbOf(gradientColor(t));
      const jump = Math.max(...current.map((v, k) => Math.abs(v - previous[k])));
      expect(jump).toBeLessThanOrEqual(12);
      previous = current;
    }
  });

  it('colore une vitesse : gris sous la borne basse, rouge à la borne haute, noir au-delà', () => {
    const minMs = 2;
    const maxMs = 6;
    expect(speedGradientColor(1.9, minMs, maxMs)).toBe(SLOW_COLOR);
    expect(speedGradientColor(NaN, minMs, maxMs)).toBe(SLOW_COLOR);
    expect(speedGradientColor(6, minMs, maxMs)).toBe(gradientColor(1));
    expect(speedGradientColor(7, minMs, maxMs)).toBe(gradientColor(1.25));
    expect(speedGradientColor(8, minMs, maxMs)).toBe(gradientColor(GRADIENT_END));
    expect(speedGradientColor(20, minMs, maxMs)).toBe(gradientColor(GRADIENT_END));
  });

  it('dit où le noir est atteint, dans l\'unité des bornes', () => {
    expect(gradientBlackAt(2, 6)).toBe(8);
    expect(gradientBlackAt(0, 0.25)).toBeCloseTo(0.375);
    expect(speedGradientColor(gradientBlackAt(2, 6), 2, 6)).toBe('rgb(20, 20, 20)');
  });

  it('donne à la légende un seul cadre, du bleu au noir, positions proportionnelles aux valeurs', () => {
    expect(GRADIENT_HIGH_SHARE).toBeCloseTo(2 / 3);
    expect(gradientScaleCss()).toBe(
      'linear-gradient(to right, rgb(30, 136, 229) 0%, rgb(0, 172, 193) 16.7%, rgb(67, 160, 71) 33.3%, rgb(192, 202, 51) 46.7%, rgb(251, 140, 0) 56.7%, rgb(229, 57, 53) 66.7%, rgb(156, 0, 255) 83.3%, rgb(20, 20, 20) 100%)'
    );
    // Bornes 0 et 15 : le rouge à 15 tombe aux deux tiers de la barre, le noir à 22,5 au bout.
    const [min, max] = [0, 15];
    expect((max - min) / (gradientBlackAt(min, max) - min)).toBeCloseTo(GRADIENT_HIGH_SHARE);
  });
});

describe('dégradé des graphes la nuit : blanc cassé au lieu du noir', () => {
  it('finit en blanc cassé avec night, noir sans', () => {
    expect(gradientColor(GRADIENT_END, true)).toBe('rgb(236, 233, 226)');
    expect(gradientColor(3, true)).toBe('rgb(236, 233, 226)');
    expect(gradientColor(GRADIENT_END)).toBe('rgb(20, 20, 20)');
    expect(gradientColor(GRADIENT_END, false)).toBe('rgb(20, 20, 20)');
  });

  it('garde le violet et tout le bas de l\'échelle identiques jour et nuit', () => {
    for (const t of [-1, 0, 0.25, 0.5, 0.7, 0.85, 1, 1.1, 1.25]) {
      expect(gradientColor(t, true)).toBe(gradientColor(t));
    }
    expect(gradientColor(1.25, true)).toBe('rgb(156, 0, 255)');
  });

  it('reste continu du violet au blanc cassé', () => {
    let previous = rgbOf(gradientColor(1.25, true));
    for (let t = 1.26; t <= GRADIENT_END + 1e-9; t += 0.01) {
      const current = rgbOf(gradientColor(t, true));
      const jump = Math.max(...current.map((v, k) => Math.abs(v - previous[k])));
      expect(jump).toBeLessThanOrEqual(12);
      previous = current;
    }
  });

  it('donne le cadre de nuit au blanc cassé, celui par défaut inchangé', () => {
    expect(gradientScaleCss(true)).toBe(gradientScaleCss().replace('rgb(20, 20, 20) 100%', 'rgb(236, 233, 226) 100%'));
    expect(gradientScaleCss(false)).toBe(gradientScaleCss());
  });
});
