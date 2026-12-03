/** Familles qui ont un fond en image plein écran (`PageField`) plutôt qu'un motif tuilé (`PageBackdrop`) : la voile
 *  (champ de traînées, lot 243) et la course à pied (courbes de niveau en tirets, lot 261). */
export const FIELD_FAMILIES = ['voile', 'course'] as const;
export type FieldFamily = (typeof FIELD_FAMILIES)[number];
export const hasField = (family: string): family is FieldFamily => (FIELD_FAMILIES as readonly string[]).includes(family);
