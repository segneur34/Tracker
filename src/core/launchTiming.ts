/**
 * Repères de temps de l'ouverture (lot 272a) : où part le temps avant que les
 * vignettes de la bibliothèque s'affichent. Une seule pièce pour les poser
 * (`launchMark`), par `performance.mark` : rien n'est gardé ni écrit (ni fiche,
 * ni dossier mémoire), et aucun nom ne porte de donnée personnelle.
 *
 * Sans coût hors mesure : seuls les `LAUNCH_MARK_WINDOW_MS` premières
 * millisecondes de la page comptent, ensuite l'appel ne fait qu'une comparaison.
 * Un repère est posé une fois (le premier appel) ; ceux qui se répètent, un par
 * vignette, gardent aussi le dernier sous `<nom>:dernier` (remplacé à chaque
 * appel), donc au plus deux entrées par nom. Le banc
 * (`outils/banc/vignettes-relance.mjs`) et le script du téléphone
 * (`outils/banc/mesure-vignettes-tel.mjs`) les relisent par
 * `performance.getEntriesByName`.
 *
 * Un repère « affiché » est posé au moment où l'image est donnée à l'affichage,
 * pas à celui de la peinture (une image de plus tard, au plus).
 */

/** Préfixe de tous les repères. */
export const LAUNCH_MARK_PREFIX = 'tracker:';

/** Durée, depuis le début de la page, pendant laquelle les repères se posent. */
export const LAUNCH_MARK_WINDOW_MS = 60_000;

/** Suffixe du dernier appel d'un repère répété. */
export const LAUNCH_MARK_LAST_SUFFIX = ':dernier';

/**
 * Les repères connus ; vrai quand le nom se répète (une fois par vignette) et garde son dernier appel.
 * « visible » : la vignette est dans l'écran au moment où elle est affichée.
 */
export const LAUNCH_MARKS = {
  /** Tout le JS du démarrage chargé et analysé : première instruction de `main.tsx`, après ses imports (lot 315 B). */
  script: false,
  /** Dossier mémoire (ou mémoire du navigateur) rendu par `openMemoryFolder`. */
  'dossier-ouvert': false,
  /** Première liste de sessions publiée (non vide). */
  'liste-publiee': false,
  /** `sessions/` lu en entier et publié. */
  'liste-complete': false,
  /** Première ligne de session montée dans la page. */
  'ligne-montee': false,
  /** Lecture du document des traces (`vignettes.json`) demandée. */
  'traces-lecture': false,
  /** Document des traces lu, décodé et vérifié. */
  'traces-chargees': false,
  /** Lecture de l'index des images gardées demandée. */
  'index-images-lecture': false,
  /** Index des images gardées lu. */
  'index-images-lu': false,
  /** Trace seule affichée en attendant le fond (une fois par vignette). */
  'vignette-trace': true,
  /** Image finie affichée : dessinée, gardée ou déjà en mémoire (une fois par vignette). */
  'vignette-image': true,
  /** Comme `vignette-trace`, pour les vignettes dans l'écran. */
  'vignette-trace-visible': true,
  /** Comme `vignette-image`, pour les vignettes dans l'écran. */
  'vignette-image-visible': true,
} as const;

export type LaunchMarkName = keyof typeof LAUNCH_MARKS;

/** Ce qu'il faut de `performance` pour poser un repère. */
export interface MarkClock {
  now(): number;
  mark(name: string): unknown;
  clearMarks(name?: string): void;
}

/**
 * Poseur de repères sur l'horloge `clock` (`null` : rien). `when` : condition évaluée seulement si le repère se pose
 * (dans la fenêtre), par exemple « la vignette est dans l'écran ». Aucune erreur ne remonte.
 */
export const createLaunchMarker = (
  clock: MarkClock | null,
  windowMs: number = LAUNCH_MARK_WINDOW_MS
): ((name: LaunchMarkName, when?: () => boolean) => void) => {
  const posted = new Set<LaunchMarkName>();
  return (name, when) => {
    if (!clock) return;
    try {
      if (clock.now() > windowMs) return;
      const repeats = LAUNCH_MARKS[name];
      if (!repeats && posted.has(name)) return;
      if (when && !when()) return;
      if (!posted.has(name)) {
        posted.add(name);
        clock.mark(LAUNCH_MARK_PREFIX + name);
      }
      if (repeats) {
        const last = LAUNCH_MARK_PREFIX + name + LAUNCH_MARK_LAST_SUFFIX;
        clock.clearMarks(last);
        clock.mark(last);
      }
    } catch {
      // Une mesure ne casse jamais l'application.
    }
  };
};

/** Pose le repère `name` (premier appel, et dernier pour un repère répété). */
export const launchMark = createLaunchMarker(typeof performance === 'undefined' ? null : performance);
