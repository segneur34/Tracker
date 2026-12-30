import { SPORT_FAMILIES, hasPositions, sportFamily, type SportFamily } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import type { FitConversion } from './fitToGpx';
import type { SessionSource } from './record';
import { TRASH_KEEP_DAYS } from './trash';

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
  /** Même début qu'une session importée (à la main, ou par un branchement plus ancien) ou sans position : déjà là, vue sans bruit. */
  | { kind: 'duplicate' }
  /**
   * La même sortie qu'une autre, déjà dans la mémoire, qui la couvre au moins à moitié ou que le téléphone a commencée au
   * même instant. Pas importée, gardée sur
   * l'ordinateur. `phone` : enregistrée aussi par le téléphone, sa trace est rangée à côté (`watchTraces.ts`, lot 296) ;
   * `import` : une session importée.
   */
  | { kind: 'overlap'; by: 'phone' | 'import' }
  /** Une session nouvelle ; `family` : où elle se range, `null` pour une session à classer. */
  | { kind: 'new'; family: SportFamily | null };

/** Vrai si les deux intervalles se recouvrent ; se toucher bord à bord (fin de l'une = début de l'autre) n'est pas chevaucher. */
export const spansOverlap = (a: WatchMemorySpan, b: WatchMemorySpan): boolean => a.startMs < b.endMs && b.startMs < a.endMs;

/** Début et fin d'une session convertie (une fin avant le début est ramenée au début). */
export const watchSpanOf = (conversion: { startMs: number; endMs: number }): WatchMemorySpan =>
  ({ startMs: conversion.startMs, endMs: Math.max(conversion.startMs, conversion.endMs) });

/**
 * Classe une session par son début et sa fin au regard de la mémoire ; `family` : où elle se range si elle est nouvelle.
 * Le début d'une session importée l'emporte sur tout : c'est elle, déjà là. Celui d'un enregistrement du téléphone est la
 * même sortie prise des deux côtés (lot 377) : sa FC, son vent et sa trace sont à prendre. Celui d'une séance sans position
 * reste un doublon : deux sessions au même début n'en feraient qu'une à la synchronisation. Couverte à moins de la moitié,
 * elle est nouvelle : le téléphone n'en a pris qu'un bout, les deux sessions restent (décision du 22/12). C'est la règle du
 * retrait (`watchDuplicatesOf`), pour que la montre lue avant ou après le téléphone donne le même résultat. Repris juste
 * avant d'importer, la mémoire ayant pu changer pendant la question (synchronisation).
 */
export const classifyWatchSpan = (span: WatchMemorySpan, family: SportFamily | null, memory: readonly WatchSourceSpan[]): WatchFileClass => {
  const sameStart = memory.filter((s) => s.startMs === span.startMs);
  if (sameStart.some((s) => s.source === 'import')) return { kind: 'duplicate' };
  if (coveredByPhone(span, memory)) return { kind: 'overlap', by: 'phone' };
  if (sameStart.length > 0) return { kind: 'duplicate' };
  if (coveredShare(span, memory.filter((s) => s.source === 'import')) >= WATCH_SAME_OUTING_SHARE) return { kind: 'overlap', by: 'import' };
  return { kind: 'new', family };
};

/**
 * Classe un fichier d'après sa conversion (`fitToGpx`) ; `unreadable` : la raison pour laquelle ce n'est pas un FIT
 * lisible (`fitToGpx` a levé).
 */
export const classifyWatchFile = (
  conversion: FitConversion | { kind: 'unreadable'; reason: string },
  memory: readonly WatchSourceSpan[],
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
  /** Sorties déjà enregistrées par le téléphone : leur trace est gardée à côté, pour comparer. */
  waiting: number;
  /** Sorties gardées pour plus tard, déjà dans la mémoire par une session importée. */
  waitingImported: number;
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
      ? '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.'
      : `${outcome.waiting} sorties déjà enregistrées par le téléphone : les traces de la montre sont gardées avec elles, pour comparer.`);
  }
  if (outcome.waitingImported > 0) {
    parts.push(outcome.waitingImported === 1
      ? '1 sortie déjà importée dans Tracker, gardée pour plus tard.'
      : `${outcome.waitingImported} sorties déjà importées dans Tracker, gardées pour plus tard.`);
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

/**
 * Part d'une session couverte par d'autres (l'union de leurs recouvrements), de 0 à 1 ; une session sans durée est
 * couverte entière si l'une des autres contient son instant.
 */
export const coveredShare = (span: WatchMemorySpan, others: readonly WatchMemorySpan[]): number => {
  const length = span.endMs - span.startMs;
  if (length <= 0) return others.some((o) => o.startMs <= span.startMs && span.startMs <= o.endMs) ? 1 : 0;
  const parts = others
    .map((o) => [Math.max(o.startMs, span.startMs), Math.min(o.endMs, span.endMs)] as const)
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let reach = span.startMs;
  for (const [from, to] of parts) {
    const start = Math.max(from, reach);
    if (to > start) {
      covered += to - start;
      reach = to;
    }
  }
  return covered / length;
};

/**
 * Part d'une session de la montre que les enregistrements du téléphone doivent couvrir pour être la même sortie,
 * enregistrée par les deux (lot 306) : au moins la moitié. Un bout de recouvrement (un enregistrement arrêté en
 * retard, une autre sortie juste après) ne suffit pas.
 */
export const WATCH_SAME_OUTING_SHARE = 0.5;

/** Durée pendant laquelle l'ordinateur se souvient d'une session importée de la montre, comptée depuis son début : 60 jours. */
export const WATCH_IMPORT_KEEP_MS = 60 * 86_400_000;

/** Au plus tant de sessions de la montre retenues. */
const WATCH_IMPORT_MAX = 1000;

/**
 * Liste rangée des sessions importées de la montre (débuts, `summary.startMs`), lue sans confiance : une valeur
 * abîmée donne une liste vide.
 */
export const parseWatchImports = (raw: unknown): number[] =>
  Array.isArray(raw) ? raw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)) : [];

/** La liste sans doublon, sans les sessions de plus de `keepMs`, au plus `WATCH_IMPORT_MAX`, les plus récentes. */
export const pruneWatchImports = (list: readonly number[], nowMs: number, keepMs = WATCH_IMPORT_KEEP_MS): number[] =>
  [...new Set(list)].filter((startMs) => startMs >= nowMs - keepMs).sort((a, b) => a - b).slice(-WATCH_IMPORT_MAX);

/** Une session de la mémoire et ce qui l'a apportée : un enregistrement du téléphone, ou un import. */
export interface WatchSourceSpan extends WatchMemorySpan {
  source: SessionSource;
  /** Calcul de la session, `null` à classer. */
  sport: SportType | null;
}

/** Une session de la mémoire, pour retrouver les doublons de la montre. */
export interface WatchLibrarySpan extends WatchSourceSpan {
  file: string;
}

/**
 * Parmi ces sessions, celles qu'un téléphone a enregistrées avec des positions : elles seules disent qu'une sortie de la
 * montre est en double. Une séance sans position (muscu, FC de nuit) oubliée en marche ne tient lieu d'aucune sortie ;
 * une session à classer, dont on ne sait rien, compte.
 */
export const recordedSpans = <T extends Pick<WatchSourceSpan, 'source' | 'sport'>>(sessions: readonly T[]): T[] =>
  sessions.filter((s) => s.source === 'enregistrement' && (s.sport === null || hasPositions(s.sport)));

/**
 * Vrai si les enregistrements du téléphone, comptés ensemble, couvrent assez cette sortie de la montre pour prendre sa
 * place (lot 306) : la règle du retrait, quel que soit leur début. En dessous, la session de la montre reste.
 */
export const replacedByPhone = (span: WatchMemorySpan, sessions: readonly WatchSourceSpan[], share = WATCH_SAME_OUTING_SHARE): boolean =>
  coveredShare(span, recordedSpans(sessions)) >= share;

/**
 * Vrai si une sortie de la montre pas encore dans la mémoire est à ranger à côté de celle du téléphone au lieu d'y entrer :
 * assez couverte (`replacedByPhone`), ou partie au même instant qu'un enregistrement, quelle que soit la part (lot 377).
 * Le début est l'identité d'une session : celle de la montre ne pourrait pas entrer à côté.
 */
export const coveredByPhone = (span: WatchMemorySpan, sessions: readonly WatchSourceSpan[]): boolean =>
  recordedSpans(sessions).some((s) => s.startMs === span.startMs && spansOverlap(s, span)) || replacedByPhone(span, sessions);

/**
 * Ce qu'il faut faire des sessions importées de la montre : `withdraw`, les retirer, leur saisie reportée d'abord sur
 * `phoneFile`, la session du téléphone qui en couvre le plus ; `gone`, les oublier (plus dans la mémoire).
 */
export interface WatchDuplicatePlan {
  withdraw: { file: string; startMs: number; phoneFile: string }[];
  gone: number[];
}

/** Parmi ces sessions, celle du téléphone qui couvre le plus cette sortie de la montre, la première à égalité ; `null` si aucune ne la touche. */
export const mostCoveringPhone = <T extends WatchSourceSpan>(span: WatchMemorySpan, sessions: readonly T[]): T | null => {
  let best: T | null = null;
  let bestShare = 0;
  for (const session of recordedSpans(sessions)) {
    const share = coveredShare(span, [session]);
    if (share <= bestShare) continue;
    best = session;
    bestShare = share;
  }
  return best;
};

/**
 * Les autres sessions du téléphone que cette sortie de la montre touche, `main` à part (`mostCoveringPhone`) : une sortie
 * coupée en deux au téléphone, dont chacune reçoit les répétitions qui tombent dans sa trace (élément 355).
 */
export const otherPhones = <T extends WatchLibrarySpan>(span: WatchMemorySpan, sessions: readonly T[], main: string): T[] =>
  recordedSpans(sessions).filter((s) => s.file !== main && spansOverlap(span, s));

/**
 * Les sessions importées de la montre (`imports`, leurs débuts) qui doublent un enregistrement du téléphone arrivé
 * après elles (lot 306) : la mémoire ne l'avait pas encore quand la montre a été lue, et la session n'a pas été gardée
 * de côté. Une session de la montre l'est quand les enregistrements du téléphone qui la recouvrent en couvrent au moins
 * `share` (plusieurs comptent ensemble : une sortie coupée en deux au téléphone). Seule la session de la montre part ;
 * celle du téléphone reste (décision du 04/12). Une session de la montre qui n'est plus dans la mémoire est oubliée ;
 * au même début, l'enregistrement du téléphone la fait retirer comme les autres (lot 377, la synchronisation l'a posé à
 * côté d'elle), et toute autre session (une copie importée, une séance sans position) la fait laisser.
 */
export const watchDuplicatesOf = (
  imports: readonly number[],
  sessions: readonly WatchLibrarySpan[],
  share = WATCH_SAME_OUTING_SHARE,
): WatchDuplicatePlan => {
  const plan: WatchDuplicatePlan = { withdraw: [], gone: [] };
  for (const startMs of imports) {
    const same = sessions.filter((s) => s.startMs === startMs);
    const own = same.find((s) => s.source === 'import');
    if (!own) {
      plan.gone.push(startMs);
      continue;
    }
    if (recordedSpans(same).length < same.length - 1) continue;
    const phone = replacedByPhone(watchSpanOf(own), sessions, share) ? mostCoveringPhone(watchSpanOf(own), sessions) : null;
    if (phone) plan.withdraw.push({ file: own.file, startMs, phoneFile: phone.file });
  }
  return plan;
};

/** Phrase du bandeau quand des sessions de la montre ont été retirées parce que le téléphone avait enregistré la même sortie. */
export const watchWithdrawnNotice = (count: number): string =>
  count === 1
    ? `1 session de la montre était déjà enregistrée par le téléphone : retirée, elle reste ${TRASH_KEEP_DAYS} jours dans la corbeille.`
    : `${count} sessions de la montre étaient déjà enregistrées par le téléphone : retirées, elles restent ${TRASH_KEEP_DAYS} jours dans la corbeille.`;

/** Phrase d'une montre qui n'a pas pu être lue (débranchée pendant la copie, copie trop lente) : retentée au branchement suivant. */
export const watchReadFailure = (reason: string): string =>
  `La montre n'a pas pu être lue (${reason.replace(/[.\s]+$/, '')}). Tracker réessaiera au prochain branchement.`;
