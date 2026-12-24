import { isWatchGpx } from './watchHeart';
import type { WatchMemorySpan } from './watchIntake';
import { watchDistanceOf, watchTracesOf, type WatchTrace } from './watchTraces';

/**
 * Traces de la montre à comparer à la session ouverte (lot 296, étape 3) : lesquelles, et ce qu'on a le droit d'en lire.
 * Pur ; la lecture est dans `hooks/sessionLibrary/watchCompare.ts`, les calculs dans `core/watchCompare.ts`.
 */

/**
 * Les traces qui recouvrent la session, dans l'ordre du temps, si leur temps commun avec elle atteint `minOverlapS`
 * secondes en tout ; aucune sinon. Lu dans les seuls noms des fichiers.
 */
export const watchTracesToCompare = (session: WatchMemorySpan, traces: readonly WatchTrace[], minOverlapS: number): WatchTrace[] => {
  const own = watchTracesOf(session, traces).sort((a, b) => a.startMs - b.startMs);
  const commonMs = own.reduce((ms, t) => ms + Math.min(t.endMs, session.endMs) - Math.max(t.startMs, session.startMs), 0);
  return own.length > 0 && commonMs >= minOverlapS * 1000 ? own : [];
};

/** Ce qui empêche de comparer, dit dans la bande sous la carte. */
export const WATCH_COMPARE_PROBLEMS = {
  absente: "La trace de la montre n'est plus dans la mémoire : rien à comparer.",
  douteuse: "Cette trace ne vient pas sûrement d'une montre : elle n'est pas comparée.",
  illisible: 'La trace de la montre ne se lit pas : rien à comparer.',
  courte: 'La montre et le téléphone ont enregistré trop peu de temps ensemble pour être comparés.',
} as const;

export type WatchCompareProblem = keyof typeof WATCH_COMPARE_PROBLEMS;

/** Des fichiers lus (`null` : disparu), ceux d'une montre sans doute possible (`isWatchGpx`), sinon pourquoi il n'y en a pas. */
export const comparableWatchTexts = (texts: readonly (string | null)[]): { gpx: string[]; problem: WatchCompareProblem | null } => {
  const present = texts.filter((text): text is string => text !== null);
  const gpx = present.filter(isWatchGpx);
  return { gpx, problem: gpx.length > 0 ? null : present.length > 0 ? 'douteuse' : 'absente' };
};

/** Distance que la montre affichait au poignet, en mètres, sur toutes ces traces ; `null` si l'une ne la porte pas. */
export const wristDistanceM = (gpx: readonly string[]): number | null => {
  const distances = gpx.map(watchDistanceOf);
  return distances.length === 0 || distances.includes(null) ? null : distances.reduce<number>((sum, m) => sum + m!, 0);
};
