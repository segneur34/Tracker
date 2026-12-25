import { SURF_FOIL_ACTIVITY } from '../core/activities';
import { normalizeDeg } from '../core/angles';
import type { SportType } from '../core/types';

/**
 * Activités de la montre (lot 247) : la montre écrit dans le message `session` de son FIT trois champs développeur,
 * `activite` (son code : une des cinq familles, ou une activité précise), `vent` (d'où il vient, en degrés) et `vagues`
 * (d'où elles viennent), 65535 quand la direction est inconnue. Les codes et leurs plages sont dans `montre/LISEZMOI.md`
 * (« Fichier FIT »). Seule place où un code se traduit.
 */

/** Ce qu'un code d'activité de la montre dit d'une session. */
export interface WatchActivity {
  /** Calcul de la session. */
  sport: SportType;
  /**
   * Activité rangée dans la fiche ; `null` : celle que `sessionActivity` donne au calcul (l'activité de départ :
   * « Voile » pour un wing, « Surf » pour le paddle et le pumping).
   */
  activityId: string | null;
  /** Direction saisie que porte le fichier pour ce code ; `null` : aucune (à terre). */
  direction: 'vent' | 'vagues' | null;
}

/** Les codes de la montre. Un code n'est jamais réemployé. */
const WATCH_ACTIVITIES: Record<number, WatchActivity> = {
  1: { sport: 'wingfoil', activityId: null, direction: 'vent' }, // Wing
  2: { sport: 'kite', activityId: null, direction: 'vent' }, // Kite
  3: { sport: 'windsurf', activityId: null, direction: 'vent' }, // Planche à voile
  4: { sport: 'surf', activityId: null, direction: 'vagues' }, // Surf
  5: { sport: 'surf', activityId: null, direction: 'vagues' }, // Paddle
  6: { sport: 'surf', activityId: null, direction: 'vagues' }, // Paddle foil
  7: { sport: 'surf', activityId: null, direction: 'vagues' }, // Pumping
  8: { sport: 'surf', activityId: SURF_FOIL_ACTIVITY.id, direction: 'vagues' }, // Surf foil
  // Les cinq familles : l'activité précise se choisit ensuite dans Tracker.
  9: { sport: 'wingfoil', activityId: null, direction: 'vent' }, // Voile
  20: { sport: 'running', activityId: null, direction: null }, // À pied
  40: { sport: 'cycling', activityId: null, direction: null }, // Vélo
  60: { sport: 'surf', activityId: null, direction: 'vagues' }, // Surf
  80: { sport: 'run-intervals', activityId: null, direction: null }, // Entraînement
  // Activités de l'utilisateur envoyées par le téléphone (élément 351), quand leur famille ne dit pas le calcul.
  10: { sport: 'bateau', activityId: null, direction: 'vent' }, // Bateau
  81: { sport: 'bike-intervals', activityId: null, direction: null }, // Fractionné vélo
};

/** Ce que le FIT de la montre apporte à la session : calcul, activité, vent et sens des vagues de sa fiche. */
export interface WatchSession {
  sport: SportType;
  activityId: string | null;
  /** D'où vient le vent, en degrés ; `null` : pas saisi. */
  windDeg: number | null;
  /** Cap vers lequel vont les vagues (`SessionAnalysis.waveDirectionDeg`), en degrés ; `null` : pas saisi. */
  waveDirectionDeg: number | null;
}

/** Direction lue dans le fichier, en degrés dans [0, 360) ; absente ou hors de la boussole : `null`. */
const directionOf = (value: number | undefined): number | null =>
  value === undefined || !Number.isFinite(value) || value < 0 || value > 360 ? null : normalizeDeg(value);

/**
 * La session d'un FIT de la montre, d'après les champs développeur de son message `session` (`ParsedFit.sessionDeveloper`) ;
 * `null` sans code `activite` reconnu (autre montre, autre application, code à venir) : le sport du FIT décide, comme
 * avant. Les vagues de la montre disent d'où elles viennent, la fiche le cap vers lequel elles vont : + 180°. Le vent
 * se range tel quel (d'où il vient, des deux côtés). `activityId` : l'activité de l'utilisateur choisie sur la montre
 * (champ `activite_id`, élément 351) ; inconnue de cet appareil, elle se lit comme celle de départ (`sessionActivity`).
 */
export const watchSessionOf = (developer: Readonly<Record<string, number>>, activityId?: string): WatchSession | null => {
  const code = developer.activite;
  const activity = code === undefined ? undefined : WATCH_ACTIVITIES[code];
  if (!activity) return null;
  const wind = activity.direction === 'vent' ? directionOf(developer.vent) : null;
  const waves = activity.direction === 'vagues' ? directionOf(developer.vagues) : null;
  return {
    sport: activity.sport,
    activityId: activityId ?? activity.activityId,
    windDeg: wind,
    waveDirectionDeg: waves === null ? null : normalizeDeg(waves + 180),
  };
};
