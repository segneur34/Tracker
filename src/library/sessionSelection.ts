/**
 * Sélection de sorties dans une liste (élément 393), pur : les fichiers choisis, dans l'ordre où ils l'ont été. Rien ici
 * ne dit à quoi elle sert ; la comparaison des sorties est son premier usage, d'autres viendront (décision du 30/12).
 */

/** Plus aucune sortie ne se coche : `max` atteint (sans `max`, jamais). */
export const isSelectionFull = (selected: readonly string[], max?: number): boolean => max !== undefined && selected.length >= max;

/** La sélection après un toucher sur `file` ; la même, inchangée, quand elle est pleine. */
export const toggleSelected = (selected: readonly string[], file: string, max?: number): readonly string[] =>
  (selected.includes(file) ? selected.filter((f) => f !== file) : isSelectionFull(selected, max) ? selected : [...selected, file]);
