/**
 * Compteur lancé sans enregistrement (demande du 22/12) : la question posée
 * avant de lancer un compteur, une séance ou le chronomètre, quand rien
 * n'enregistre, pour ne pas faire une séance en croyant la garder. Une pause
 * de l'enregistrement compte comme un enregistrement ; reprendre un compteur
 * en pause ne demande rien.
 */

/** Ce qui se lance : le compteur d'une séance, ou le chronomètre libre. */
export type CounterKind = 'compteur' | 'chrono';

/**
 * Question à poser avant de lancer, ou `null` s'il n'y a rien à demander.
 * `recording` : un enregistrement est lancé, en pause compris. `replacing` :
 * une séance court déjà et serait arrêtée ; les deux questions n'en font
 * qu'une.
 */
export const counterLaunchQuestion = (what: CounterKind, recording: boolean, replacing = false): string | null => {
  const running = replacing ? "Une séance du compteur est en cours : l'arrêter et lancer celle-ci ?" : null;
  if (recording) return running;
  const unrecorded = "L'enregistrement n'est pas lancé : rien ne sera enregistré.";
  return running
    ? `${unrecorded} ${running}`
    : `${unrecorded} Êtes-vous sûr de vouloir lancer le ${what} sans lui ?`;
};
