/**
 * Profil : une période en un coup d'œil (totaux, répartition du temps par
 * activité), tiré des mêmes sessions et des mêmes totaux que les statistiques
 * (`stats.ts`). Logique pure ; l'heure est celle de l'appareil, comme le graphe
 * d'activités et les statistiques.
 */

import type { SportFamily } from '../core/sportProfiles';
import { groupTotals, type StatSession, type StatsTotals } from './stats';

/** Part d'une activité dans le temps total de la période. */
export interface ActivityShare {
  activityId: string;
  totals: StatsTotals;
  /** Fraction de la durée totale, de 0 à 1. */
  share: number;
}

/**
 * Répartition du temps par activité, de la plus longue à la plus courte ; à
 * durée égale, dans l'ordre des activités. Une activité sans session n'y est pas.
 */
export const activityShares = (sessions: readonly StatSession[], activityOrder: readonly string[]): ActivityShare[] => {
  const groups = groupTotals(sessions, (s) => s.activityId, activityOrder);
  const totalS = groups.reduce((n, g) => n + g.totals.durationS, 0);
  return groups
    .map((g) => ({ activityId: g.key, totals: g.totals, share: totalS > 0 ? g.totals.durationS / totalS : 0 }))
    .sort((a, b) => b.totals.durationS - a.totals.durationS);
};

/**
 * Sport préféré : l'activité qui a le plus de temps ; à durée égale, celle
 * pratiquée le plus récemment. `null` sans temps sur la période.
 */
export const favoriteActivity = (sessions: readonly StatSession[], activityOrder: readonly string[]): string | null => {
  const shares = activityShares(sessions, activityOrder);
  const top = shares[0];
  if (!top || top.totals.durationS <= 0) return null;
  const lastStart = (id: string): number => sessions.reduce((n, s) => (s.activityId === id ? Math.max(n, s.startMs) : n), -Infinity);
  return shares
    .filter((s) => s.totals.durationS === top.totals.durationS)
    .reduce((best, s) => (lastStart(s.activityId) > lastStart(best.activityId) ? s : best)).activityId;
};

/** Famille du sport préféré, qui choisit le fond des pages (`useFavoriteBackdrop`) ; `null` sans temps. */
export const favoriteFamily = (sessions: readonly StatSession[], activityOrder: readonly string[]): SportFamily | null => {
  const id = favoriteActivity(sessions, activityOrder);
  return id === null ? null : sessions.find((s) => s.activityId === id)?.family ?? null;
};

/**
 * Sport préféré avec le choix de Réglages : l'activité choisie si elle est encore parmi les activités visibles
 * (`activityOrder`), même sans session ; sinon (`null` : « Automatique », activité supprimée ou cachée) le calcul
 * de `favoriteActivity`.
 */
export const preferredActivity = (
  choice: string | null, sessions: readonly StatSession[], activityOrder: readonly string[],
): string | null => (choice !== null && activityOrder.includes(choice) ? choice : favoriteActivity(sessions, activityOrder));

/**
 * Famille du sport préféré avec le choix de Réglages, qui choisit le fond des pages ; `familyOf` donne la famille d'une
 * activité visible (celle d'un choix sans session). `null` sans sport préféré.
 */
export const preferredFamily = (
  choice: string | null, sessions: readonly StatSession[], activityOrder: readonly string[],
  familyOf: (activityId: string) => SportFamily | null,
): SportFamily | null => {
  if (choice !== null && activityOrder.includes(choice)) return familyOf(choice);
  return favoriteFamily(sessions, activityOrder);
};

/** Spot préféré de la période : le nom du lieu de départ, ses sessions, et la famille qui y a la dernière session. */
export interface FavoriteSpot {
  name: string;
  sessions: number;
  /** Famille de la session la plus récente au lieu : la couleur du liseré du médaillon. */
  family: SportFamily;
}

/**
 * Spot préféré (repris de Gtracker) : le lieu de départ qui revient le plus parmi les sessions, compté par son nom
 * exact (accents et casse comptent, comme le renommage d'un lieu) ; à égalité, celui de la session la plus récente.
 * Une session sans lieu, ou au nom vide, ne compte pas ; `null` quand aucune n'a de lieu.
 */
export const favoriteSpot = (sessions: readonly StatSession[]): FavoriteSpot | null => {
  const spots = new Map<string, { sessions: number; lastStartMs: number; family: SportFamily }>();
  for (const s of sessions) {
    const name = s.placeName;
    if (!name || !name.trim()) continue;
    const spot = spots.get(name);
    if (!spot) spots.set(name, { sessions: 1, lastStartMs: s.startMs, family: s.family });
    else {
      spot.sessions += 1;
      if (s.startMs > spot.lastStartMs) {
        spot.lastStartMs = s.startMs;
        spot.family = s.family;
      }
    }
  }
  let best: (FavoriteSpot & { lastStartMs: number }) | null = null;
  for (const [name, spot] of spots) {
    if (!best || spot.sessions > best.sessions || (spot.sessions === best.sessions && spot.lastStartMs > best.lastStartMs)) {
      best = { name, ...spot };
    }
  }
  return best ? { name: best.name, sessions: best.sessions, family: best.family } : null;
};

/**
 * Temps compté d'une session, pour la racine et la note de niveau : son temps
 * en mouvement, sinon sa durée ; en surf, tout son temps à l'eau, pauses
 * déduites (rame, attente et vagues : le temps en mouvement du surf n'est que
 * la glisse), sinon sa durée.
 */
export const rootSessionTimeS = (s: Pick<StatSession, 'family' | 'movingTimeS' | 'waterTimeS' | 'startMs' | 'endMs'>): number => {
  const duration = (s.endMs - s.startMs) / 1000;
  if (s.family === 'surf') return s.waterTimeS ?? duration;
  return s.movingTimeS ?? duration;
};
