import { describe, expect, it } from 'vitest';
import { LAUNCH_MARKS, LAUNCH_MARK_WINDOW_MS, createLaunchMarker, type MarkClock } from './launchTiming';

/** Horloge d'essai : heure réglable, repères rangés dans l'ordre. */
const fakeClock = (): MarkClock & { at: number; marks: string[] } => {
  const clock = {
    at: 0,
    marks: [] as string[],
    now: () => clock.at,
    mark: (name: string) => { clock.marks.push(name); },
    clearMarks: (name?: string) => { clock.marks = clock.marks.filter((m) => m !== name); },
  };
  return clock;
};

describe('repères de temps de l\'ouverture', () => {
  it('pose un repère préfixé, une seule fois', () => {
    const clock = fakeClock();
    const mark = createLaunchMarker(clock);
    mark('liste-publiee');
    mark('liste-publiee');
    expect(clock.marks).toEqual(['tracker:liste-publiee']);
  });

  it('un repère répété garde le premier appel et remplace le dernier', () => {
    const clock = fakeClock();
    const mark = createLaunchMarker(clock);
    mark('vignette-image');
    mark('vignette-image');
    mark('vignette-image');
    expect(clock.marks).toEqual(['tracker:vignette-image', 'tracker:vignette-image:dernier']);
  });

  it('ne pose plus rien passé la fenêtre', () => {
    const clock = fakeClock();
    const mark = createLaunchMarker(clock);
    clock.at = LAUNCH_MARK_WINDOW_MS + 1;
    mark('liste-complete');
    mark('vignette-trace');
    expect(clock.marks).toEqual([]);
  });

  it('garde les repères posés dans la fenêtre quand elle se ferme', () => {
    const clock = fakeClock();
    const mark = createLaunchMarker(clock, 1000);
    clock.at = 900;
    mark('vignette-image');
    clock.at = 1100;
    mark('vignette-image');
    expect(clock.marks).toEqual(['tracker:vignette-image', 'tracker:vignette-image:dernier']);
  });

  it('la condition n\'est évaluée que dans la fenêtre, et un refus ne pose rien', () => {
    const clock = fakeClock();
    const mark = createLaunchMarker(clock);
    let asked = 0;
    mark('vignette-image-visible', () => { asked++; return false; });
    expect(clock.marks).toEqual([]);
    mark('vignette-image-visible', () => { asked++; return true; });
    expect(clock.marks).toEqual(['tracker:vignette-image-visible', 'tracker:vignette-image-visible:dernier']);
    clock.at = LAUNCH_MARK_WINDOW_MS + 1;
    mark('vignette-image-visible', () => { asked++; return true; });
    expect(asked).toBe(2);
  });

  it('sans horloge, ou si elle lève, rien ne remonte', () => {
    expect(() => createLaunchMarker(null)('liste-publiee')).not.toThrow();
    const broken: MarkClock = { now: () => 0, mark: () => { throw new Error('refusé'); }, clearMarks: () => undefined };
    expect(() => createLaunchMarker(broken)('liste-publiee')).not.toThrow();
  });

  it('un nom ne porte aucune donnée personnelle : lettres minuscules et traits d\'union', () => {
    for (const name of Object.keys(LAUNCH_MARKS)) expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});
