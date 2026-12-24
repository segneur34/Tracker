/**
 * Alerte rouge de la page Enregistrer, tenue par cause (lot 313) : chaque cause porte son texte, posé ou retiré seul,
 * sans toucher aux autres, et le texte affiché se compose dans un ordre fixe (`recorderAlertText`). Une alerte vraie
 * (GPS perdu, FC perdue, journal mis de côté) ne disparaît plus quand une autre s'écrit.
 */

/**
 * Causes de l'alerte, dans l'ordre d'affichage. `journal` : journal d'une session interrompue mis de côté ;
 * `outcome` : message ponctuel (démarrage, reprise, arrêt, rangement) ; `source` : erreur dite par la source de
 * position ; `sensors` : capture des capteurs ; `beltError` : ceinture injoignable ; `service` : service au premier
 * plan ; `write` : écriture du journal ; `notifications` : notifications refusées ; `gps` : GPS perdu ; `belt` : FC
 * perdue.
 */
export type RecorderAlertCause =
  | 'journal' | 'outcome' | 'source' | 'sensors' | 'beltError' | 'service' | 'write' | 'notifications' | 'gps' | 'belt';

/** Ordre d'affichage des causes. */
export const ALERT_ORDER: readonly RecorderAlertCause[] = [
  'journal', 'outcome', 'source', 'sensors', 'beltError', 'service', 'write', 'notifications', 'gps', 'belt',
];

/** Texte de chaque cause en cours ; une cause absente ne dit rien. */
export type RecorderAlerts = Readonly<Partial<Record<RecorderAlertCause, string>>>;

/** Aucune alerte. */
export const NO_ALERTS: RecorderAlerts = {};

/**
 * Pose le texte d'une cause (`text`), ou la retire (`null` ou texte vide), sans toucher aux autres. Rend le même
 * objet si rien ne change : l'état de l'enregistreur n'est pas redessiné pour rien.
 */
export const withAlert = (alerts: RecorderAlerts, cause: RecorderAlertCause, text: string | null): RecorderAlerts => {
  const next = text === null || text.trim() === '' ? undefined : text;
  if (alerts[cause] === next) return alerts;
  const copy: Partial<Record<RecorderAlertCause, string>> = { ...alerts };
  if (next === undefined) delete copy[cause];
  else copy[cause] = next;
  return copy;
};

/** Texte affiché : ceux des causes en cours, dans l'ordre fixe, joints par une espace ; `null` s'il n'y en a aucune. */
export const recorderAlertText = (alerts: RecorderAlerts): string | null => {
  const texts = ALERT_ORDER.map((cause) => alerts[cause]?.trim() ?? '').filter((text) => text !== '');
  return texts.length === 0 ? null : texts.join(' ');
};

/** Deux messages à la suite, l'un ou l'autre absent. */
export const joinMessages = (first: string | null | undefined, second: string | null | undefined): string | null =>
  first && second ? `${first} ${second}` : first || second || null;

/**
 * Ce que devient une session pas rangée dans la mémoire, sans son point final. `journalWritten` : son journal est
 * entier sur l'appareil, l'application peut être fermée ; faux (stockage plein, lot 338) : la fin de la trace n'est
 * encore qu'en mémoire vive, et fermer l'application la perdrait.
 */
export const unrangedSessionText = (journalWritten: boolean): string =>
  journalWritten
    ? "Rien n'est perdu, son journal reste sur l'appareil"
    : "Une partie de la trace n'est pas encore écrite sur l'appareil : ne fermez pas l'application, libérez de la place, puis « Réessayer »";

/**
 * Échec du rangement d'une session terminée. `why` : sa raison, ou `null` pour un résumé arrêté au délai du calcul de
 * fond (lot 245), où rien n'est illisible : le journal est rangé par « Réessayer » ou repris à la prochaine ouverture,
 * ce qui n'est promis que s'il est entier (`unrangedSessionText`).
 */
export const rangeFailureText = (why: string | null, journalWritten: boolean): string => {
  const failed = why !== null
    ? `Rangement de la session impossible : ${why}.`
    : journalWritten
      ? "Rangement de la session trop long : réessayez, ou il sera repris à la prochaine ouverture de l'application."
      : 'Rangement de la session trop long.';
  return `${failed} ${unrangedSessionText(journalWritten)}.`;
};

/** GPX de la session impossible à construire à l'arrêt : seul son journal la garde, `journalWritten` faux si sa fin n'a pas pu y être écrite. */
export const gpxFailureText = (why: string, journalWritten: boolean): string =>
  `Construction du GPX impossible : ${why}. Le journal est gardé et sera repris au prochain démarrage${
    journalWritten ? '' : ", mais la fin de la trace n'a pas pu y être écrite"}.`;

/** Alerte de la page Enregistrer quand le GPS se tait (lot 115). */
export const GPS_LOST_ERROR = "GPS perdu : plus aucune position. L'enregistrement continue, la trace reprendra au retour du GPS.";
/** Message de la perte de la fréquence cardiaque, posé comme « GPS perdu ». */
export const BELT_LOST_ERROR = "Fréquence cardiaque perdue : plus aucune mesure de la ceinture. L'enregistrement continue, elle reprendra à son retour.";
/** Échec de la pause de la capture des capteurs. */
export const SENSORS_PAUSE_ERROR = 'Capteurs : pause impossible, la mesure continue pendant la pause';
/** Échec de la reprise de la capture des capteurs. */
export const SENSORS_RESUME_ERROR = 'Capteurs : reprise impossible, sauts et cadence arrêtés';
/**
 * Session reprise après une coupure, capture qui ne repart pas (relance refusée, ou journal d'avant le lot 232, qui
 * n'en gardait pas les réglages) : ce qu'elle a mesuré avant reste dans son fichier.
 */
export const CAPTURE_NOT_RESUMED = 'Capteurs : la mesure ne reprend pas ; ce qu\'ils ont mesuré avant la coupure est gardé.';
/** Notifications refusées au départ d'un enregistrement : dit une fois. */
export const NOTIFICATIONS_OFF_WARNING = "Notifications refusées : rien ne s'affichera sur l'écran verrouillé pendant l'enregistrement (Réglages › Autorisations).";
