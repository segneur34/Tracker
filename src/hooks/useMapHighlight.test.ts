import { describe, expect, it } from 'vitest';
import { traceColorToggles } from './useMapHighlight';

type Panel = 'general' | 'graphes' | 'surface';
const GRADE = ['general', 'graphes'] as const;

/** Cases allumées tenues dans un ensemble, comme `useMapHighlight` les tient dans son état. */
const makeHighlight = () => {
  const lit = new Set<string>();
  const id = (panel: Panel, key: string) => `${panel}|${key}`;
  const highlight = {
    toggled: (panel: Panel, key: string) => lit.has(id(panel, key)),
    toggle: (panel: Panel, key: string) => {
      if (!lit.delete(id(panel, key))) lit.add(id(panel, key));
    },
  };
  /** Onglet fermé : ses cases tombent. */
  const close = (panel: Panel) => {
    for (const entry of [...lit]) if (entry.startsWith(`${panel}|`)) lit.delete(entry);
  };
  return { lit, close, colors: (open: Record<Panel, boolean>) => traceColorToggles(highlight, open, GRADE) };
};
const ALL: Record<Panel, boolean> = { general: true, graphes: true, surface: true };

describe('couleurs du revêtement et de la pente sur la carte', () => {
  it('un seul des deux à la fois', () => {
    const { colors } = makeHighlight();
    colors(ALL).toggleSurfaceOnMap();
    expect(colors(ALL)).toMatchObject({ surfaceOnMap: true, gradeOnMap: false });
    colors(ALL).toggleGradeOnMap();
    expect(colors(ALL)).toMatchObject({ surfaceOnMap: false, gradeOnMap: true });
    colors(ALL).toggleSurfaceOnMap();
    expect(colors(ALL)).toMatchObject({ surfaceOnMap: true, gradeOnMap: false });
    colors(ALL).toggleSurfaceOnMap();
    expect(colors(ALL)).toMatchObject({ surfaceOnMap: false, gradeOnMap: false });
  });

  it('pente : reste tant qu’un de ses onglets est ouvert, ne se rallume pas à la réouverture', () => {
    const { colors, close } = makeHighlight();
    colors(ALL).toggleGradeOnMap();
    close('general');
    expect(colors({ ...ALL, general: false }).gradeOnMap).toBe(true);
    close('graphes');
    expect(colors(ALL).gradeOnMap).toBe(false);
  });

  it('tout éteindre', () => {
    const { colors, lit } = makeHighlight();
    colors(ALL).toggleGradeOnMap();
    colors(ALL).clearColors();
    expect(lit.size).toBe(0);
  });
});
