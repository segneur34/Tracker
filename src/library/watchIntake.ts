import { SPORT_FAMILIES, sportFamily, type SportFamily } from '../core/sportProfiles';
import type { FitConversion } from './fitToGpx';

/**
 * Montre branchée au programme Windows (lot 295), côté page et pur : ce que devient chaque fichier d'activité jamais vu
 * de la montre, ce qu'en fait la réponse de l'utilisateur, et la phrase du bandeau. La coquille retient les fichiers
 * traités (`montre/vus.json` de son profil) ; la page lit la copie, la classe ici, range les nouvelles sessions par la
 * chaîne de l'import, puis dit à la coquille quoi marquer.
 */

/** Une session de la mémoire, par son début et sa fin (`summary.startMs`, `endMs`). */
export interface WatchMemorySpan {
  startMs: number;
  endMs: number;
}

/** Ce qu'est un fichier de la montre au regard de la mémoire. */
export type WatchFileClass =
  /** Un FIT qui n'est pas une activité (réglages, parcours) : vu, sans bruit. */
  | { kind: 'not-activity' }
  /** Une activité qu'on ne peut pas ranger (sans position, illisible, trop de points) : vue, citée une fois. */
  | { kind: 'refused'; reason: string }
  /** Même début qu'une session de la mémoire : déjà là (importée à la main, ou par un branchement plus ancien), vue sans bruit. */
  | { kind: 'duplicate' }
  /**
   * Chevauche dans le temps une autre session de la mémoire : la même sortie, enregistrée aussi par le téléphone. Pas
   * importée, gardée sur l'ordinateur en attendant le rattachement (lot 296).
   */
  | { kind: 'overlap' }
  /** Une session nouvelle ; `family` : où elle se range, `null` pour une session à classer. */
  | { kind: 'new'; family: SportFamily | null };

/** Vrai si les deux intervalles se recouvrent ; se toucher bord à bord (fin de l'une = début de l'autre) n'est pas chevaucher. */
export const spansOverlap = (a: WatchMemorySpan, b: WatchMemorySpan): boolean => a.startMs < b.endMs && b.startMs < a.endMs;

/** Début et fin d'une session convertie (une fin avant le début est ramenée au début). */
export const watchSpanOf = (conversion: { startMs: number; endMs: number }): WatchMemorySpan =>
  ({ startMs: conversion.startMs, endMs: Math.max(conversion.startMs, conversion.endMs) });

/**
 * Classe une session par son début et sa fin au regard de la mémoire ; `family` : où elle se range si elle est nouvelle.
 * Le même début l'emporte sur le chevauchement : la session est celle de la mémoire. Repris juste avant d'importer, la
 * mémoire ayant pu changer pendant la question (synchronisation).
 */
export const classifyWatchSpan = (span: WatchMemorySpan, family: SportFamily | null, memory: readonly WatchMemorySpan[]): WatchFileClass => {
  if (memory.some((s) => s.startMs === span.startMs)) return { kind: 'duplicate' };
  if (memory.some((s) => spansOverlap(span, s))) return { kind: 'overlap' };
  return { kind: 'new', family };
};

/**
 * Classe un fichier d'après sa conversion (`fitToGpx`) ; `unreadable` : la raison pour laquelle ce n'est pas un FIT
 * lisible (`fitToGpx` a levé).
 */
export const classifyWatchFile = (
  conversion: FitConversion | { kind: 'unreadable'; reason: string },
  memory: readonly WatchMemorySpan[],
): WatchFileClass => {
  switch (conversion.kind) {
    case 'not-activity':
      return { kind: 'not-activity' };
    case 'unreadable':
    case 'refused':
      return { kind: 'refused', reason: conversion.reason };
    default:
      return classifyWatchSpan(watchSpanOf(conversion), conversion.sport ? sportFamily(conversion.sport) : null, memory);
  }
};

/** Réponse à la question posée dès plus d'une session nouvelle : tout importer, pas maintenant, ou les ignorer. */
export type WatchAnswer = 'all' | 'later' | 'ignore';

/** La question se pose dès plus d'une session nouvelle ; une seule s'importe sans question. */
export const watchQuestionNeeded = (classes: readonly WatchFileClass[]): boolean => classes.filter((c) => c.kind === 'new').length > 1;

/** Ce qu'on fait d'un fichier : l'importer, le marquer vu, le garder en attente, ou n'y rien faire (il revient au branchement suivant). */
export type WatchFileAction = 'import' | 'seen' | 'waiting' | 'leave';

/**
 * L'action d'un fichier selon sa classe et la réponse. « Pas maintenant » ne marque rien, aucun fichier : la question
 * revient au branchement suivant. « Ignorer celles-ci » marque vues les sessions nouvelles sans les importer.
 */
export const watchFileAction = (cls: WatchFileClass, answer: WatchAnswer): WatchFileAction => {
  if (answer === 'later') return 'leave';
  switch (cls.kind) {
    case 'new':
      return answer === 'all' ? 'import' : 'seen';
    case 'overlap':
      return 'waiting';
    default:
      return 'seen';
  }
};

/** Ce qu'un branchement a fait, pour le bandeau. */
export interface WatchIntakeOutcome {
  /** Sessions rangées, par la famille de leur calcul (`null` : à classer). */
  imported: (SportFamily | null)[];
  /** Sorties gardées pour plus tard (déjà enregistrées par le téléphone). */
  waiting: number;
  /** Sessions nouvelles marquées vues sans être importées (« Ignorer celles-ci »). */
  ignored: number;
  /** Fichiers refusés, cités une fois : nom et raison. */
  refused: { name: string; reason: string }[];
  /** Sessions qui n'ont pas pu être rangées (écriture), retentées au branchement suivant, avec la première raison. */
  failed: number;
  failedReason: string | null;
}

/** Ce que dit le bandeau ; `null` : rien à dire (rien de nouveau, doublons seulement). */
export interface WatchNotice {
  text: string;
  /** Bibliothèques des sessions rangées, dans l'ordre des familles : un lien chacune. */
  libraries: SportFamily[];
  /** Rien n'a été rangé et quelque chose n'a pas marché. */
  trouble: boolean;
}

const sentenceOf = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** La phrase du bandeau d'un branchement. */
export const watchNotice = (outcome: WatchIntakeOutcome): WatchNotice | null => {
  const parts: string[] = [];
  const n = outcome.imported.length;
  if (n > 0) parts.push(n === 1 ? '1 session de la montre importée.' : `${n} sessions de la montre importées.`);
  if (outcome.waiting > 0) {
    parts.push(outcome.waiting === 1
      ? '1 sortie déjà enregistrée par le téléphone, gardée pour plus tard.'
      : `${outcome.waiting} sorties déjà enregistrées par le téléphone, gardées pour plus tard.`);
  }
  if (outcome.ignored > 0) {
    parts.push(outcome.ignored === 1 ? '1 session de la montre ignorée.' : `${outcome.ignored} sessions de la montre ignorées.`);
  }
  for (const { name, reason } of outcome.refused) parts.push(`« ${name} » non importé : ${sentenceOf(reason)}`);
  if (outcome.failed > 0) {
    const s = outcome.failed > 1 ? 's' : '';
    parts.push(`${outcome.failed} session${s} de la montre non rangée${s}${outcome.failedReason ? ` (${outcome.failedReason})` : ''} : Tracker réessaiera au prochain branchement.`);
  }
  if (parts.length === 0) return null;
  const present = new Set(outcome.imported.filter((f): f is SportFamily => f !== null));
  return {
    text: parts.join(' '),
    libraries: SPORT_FAMILIES.filter((f) => present.has(f)),
    trouble: n === 0 && (outcome.failed > 0 || outcome.refused.length > 0),
  };
};

/** Phrase d'une montre qui n'a pas pu être lue (débranchée pendant la copie, copie trop lente) : retentée au branchement suivant. */
export const watchReadFailure = (reason: string): string =>
  `La montre n'a pas pu être lue (${reason.replace(/[.\s]+$/, '')}). Tracker réessaiera au prochain branchement.`;
