import { useMemo } from 'react';
import { sessionActivity, type Activity } from '../core/activities';
import { learnedPace, type LearnedPace } from '../library/learnedPace';
import type { LibrarySession, SessionSummary } from '../library/record';
import { planningFamily } from '../settings/activitySettings';
import { useLibrarySelector } from './useSessionLibrary';
import { useVisibility } from './useSportSettings';

const NOTHING_LEARNED: LearnedPace = { speedMs: null, count: 0 };

/** Vitesse apprise de chaque activité à pied d'une liste de sessions, par identifiant d'activité. */
export const learnedPacesOf = (sessions: readonly LibrarySession[], activities: Activity[]): Map<string, LearnedPace> => {
  const summaries = new Map<string, SessionSummary[]>();
  for (const { record } of sessions) {
    const activity = sessionActivity(activities, record.activityId, record.sport);
    if (!activity || planningFamily(activity) !== 'course') continue;
    const own = summaries.get(activity.id);
    if (own) own.push(record.summary);
    else summaries.set(activity.id, [record.summary]);
  }
  return new Map([...summaries].map(([id, own]) => [id, learnedPace(own)]));
};

/** Dernier calcul, partagé par les lignes d'une même liste d'itinéraires. */
let cache: { sessions: readonly LibrarySession[]; activities: Activity[]; paces: Map<string, LearnedPace> } | null = null;

const pacesOf = (sessions: readonly LibrarySession[], activities: Activity[]): Map<string, LearnedPace> => {
  if (cache?.sessions !== sessions || cache.activities !== activities) {
    cache = { sessions, activities, paces: learnedPacesOf(sessions, activities) };
  }
  return cache.paces;
};

/**
 * Vitesse apprise des sorties d'une activité (`library/learnedPace.ts`, lot 344), pour le niveau « D'après mes
 * sorties » ; aucune hors de la course et de la marche. Le composant n'est redessiné que si elle change, pas au
 * balayage de la bibliothèque.
 */
export const useLearnedPace = (activity: Activity | null): LearnedPace => {
  const { activities } = useVisibility();
  const id = activity?.id ?? null;
  const paceIn = (sessions: LibrarySession[]): LearnedPace => (id === null ? undefined : pacesOf(sessions, activities).get(id)) ?? NOTHING_LEARNED;
  const speedMs = useLibrarySelector((s) => paceIn(s.sessions).speedMs);
  const count = useLibrarySelector((s) => paceIn(s.sessions).count);
  return useMemo(() => ({ speedMs, count }), [speedMs, count]);
};
