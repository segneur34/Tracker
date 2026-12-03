import { useMemo } from 'react';
import type { Activity } from '../core/activities';
import { runnerAge, zonesFor, type RunnerProfile } from '../library/athleteProfile';
import {
  LEVEL_RULES, levelFromInputs, levelInputs, levelPistes, levelSessionOf, restingHrForme,
  type FormeScale, type FormeSource, type LevelPistes, type LevelSession, type SportLevel,
} from '../library/sportLevel';
import type { StatSession } from '../library/stats';
import { formeForAge, levelProfileOf, vo2TestsOf } from '../library/statsLevel';
import { useRestingHrResults } from './useRestingHrResults';
import { effectiveEnergyModel, effectiveHrOffset } from './useSportSettings';

/** Barre « % de la population » d'une source de forme (lot 258). */
export interface FormeBar extends FormeScale {
  kind: FormeSource['kind'];
}

/** La note, ses pistes pour progresser et les barres de ses sources de forme (lot 258b, pas encore affichées). */
export interface SportLevelView extends SportLevel {
  pistes: LevelPistes;
  bars: FormeBar[];
}

/**
 * Note de niveau sportif du Profil (lot 230, `library/sportLevel.ts`) : les
 * sessions du Profil (classées, visibles, toutes périodes confondues), chacune
 * avec le calcul et les zones cardiaques de son activité ; la forme pour l'âge
 * d'après la VO2max à pied (sans la marche, `vo2maxEstimate` : test, FC et
 * vitesse, effort ramené au plat) et le vélo (`formeForAge`) et le dernier
 * test de FC de repos. Aussi les pistes (`levelPistes`) et les barres des
 * sources de forme (lot 258b). `null` sans année de naissance ou sans sexe : la
 * ligne porte alors l'invite vers Réglages › Pratiquant.
 */
export const useSportLevel = (
  sessions: readonly StatSession[],
  activityById: ReadonlyMap<string, Activity>,
  runner: RunnerProfile,
  nowMs: number
): SportLevelView | null => {
  const { results } = useRestingHrResults();
  const profile = useMemo(() => levelProfileOf(runner), [runner]);

  const levelSessions = useMemo(() => {
    // Zones par activité, calculées une fois chacune.
    const boundsOf = new Map<string, readonly number[] | null>();
    const out: LevelSession[] = [];
    for (const s of sessions) {
      const activity = activityById.get(s.activityId);
      if (!activity) continue;
      if (!boundsOf.has(activity.id)) boundsOf.set(activity.id, zonesFor(runner, activity, effectiveHrOffset)?.bounds ?? null);
      out.push(levelSessionOf(s, activity.base, boundsOf.get(activity.id) ?? null));
    }
    return out;
  }, [sessions, activityById, runner]);

  return useMemo(() => {
    if (!profile) return null;
    const isRun = (s: StatSession) => {
      const activity = activityById.get(s.activityId);
      return !activity || effectiveEnergyModel(activity) !== 'marche';
    };
    // Un test de VO2max fait (263b) prime : il vient de la famille Entraînement, d'où toutes les sessions.
    const forme = formeForAge(sessions, profile, nowMs, LEVEL_RULES, isRun, undefined, vo2TestsOf(sessions));
    const heart = restingHrForme(results.map((r) => ({ atMs: r.startedAtMs, bpm: r.lowestBpm })), profile.sex, profile.birthYear, nowMs);
    if (heart) forme.push(heart);
    const inputs = levelInputs(levelSessions, runnerAge(runner, nowMs), forme, nowMs);
    return {
      ...levelFromInputs(inputs),
      pistes: levelPistes(inputs),
      bars: forme.flatMap((f) => (f.scale ? [{ ...f.scale, kind: f.kind }] : [])),
    };
  }, [profile, sessions, activityById, levelSessions, results, runner, nowMs]);
};
