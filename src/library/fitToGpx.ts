import { MARCHE_ACTIVITY } from '../core/activities';
import {
  FIT_FILE_ACTIVITY, parseFit, readFitFileType, type FitRecord, type FitTimerEvent, type ParsedFit, type ParseFitOptions,
} from '../core/fitParser';
import { getSportProfile } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import type { LocationFix } from '../platform/location';
import { buildGpx } from '../recording/gpxWriter';
import { seriesWithin, type IntervalSeries } from '../recording/intervalTimer';
import { sessionTitle } from '../recording/session';
import { readTimerJournal } from '../recording/watchTimer';
import { guessSport } from './naming';
import { watchSessionOf, type WatchSession } from './watchActivities';

/**
 * D'un fichier FIT à une session : le FIT est converti une seule fois, à l'entrée, en GPX, le seul format de la
 * mémoire (fiche, balayage, vignettes, paquet GPX et les deux appareils n'ont rien à savoir de plus). Le `.fit`
 * d'origine n'est pas gardé. FC, cadence et vitesse vont dans `gpxtpx`, une pause de la minuterie sépare deux
 * `<trkseg>`, un point sans position est écarté. Le FIT ne porte pas de cap par point (profil FIT). La distance que la
 * montre affiche est gardée à part (`watchDistanceM`, lot 296), jamais lue par l'analyse : celle de la session est
 * l'intégrale de la vitesse, comme pour tout GPX.
 */

/** Sports du profil FIT, par numéro, sous le nom écrit dans `<type>` et lu par `guessSport`. Absent : session à classer. */
const FIT_SPORT_NAMES: Record<number, string> = {
  1: 'running', 2: 'cycling', 5: 'swimming', 11: 'walking', 15: 'rowing', 16: 'mountaineering', 17: 'hiking', 19: 'paddling',
  21: 'e_biking', 23: 'boating', 32: 'sailing', 37: 'stand_up_paddleboarding', 38: 'surfing', 39: 'wakeboarding',
  40: 'water_skiing', 41: 'kayaking', 43: 'windsurfing', 44: 'kitesurfing', 77: 'wakesurfing', 88: 'canoeing',
};
/**
 * Activité de départ que désigne un sport du FIT d'un profil natif de la montre, quand ce n'est pas la première de son
 * calcul (lot 295) : la marche et la randonnée sont rangées sous « Marche », pas sous « Course ». Absent : celle que
 * `sessionActivity` donne au calcul ; une « Marche » supprimée y suit la même règle (lot 246).
 */
const FIT_SPORT_ACTIVITIES: Record<number, string> = { 11: MARCHE_ACTIVITY.id, 17: MARCHE_ACTIVITY.id };
/** Transition d'un multisport : ni un sport de la session, ni une raison de la laisser à classer. */
const FIT_SPORT_TRANSITION = 3;

/** Le sport d'un FIT : un seul, transitions à part ; sinon (générique, plusieurs sports) `null`. */
const fitSportCode = (codes: readonly number[]): number | null => {
  const sports = new Set(codes.filter((code) => code !== FIT_SPORT_TRANSITION));
  return sports.size === 1 ? [...sports][0] : null;
};

/** Nom du sport d'un FIT : un seul sport, transitions à part ; sinon (générique, inconnu, plusieurs sports) `null`, session à classer. */
const fitSportName = (codes: readonly number[]): string | null => {
  const code = fitSportCode(codes);
  return code === null ? null : FIT_SPORT_NAMES[code] ?? null;
};

/** Précision des positions écrites : le centimètre suffit, et le GPX reste léger. */
const roundDeg = (deg: number): number => Math.round(deg * 1e7) / 1e7;

const fixOf = (record: FitRecord): LocationFix => ({
  timeMs: record.timeMs,
  lat: roundDeg(record.lat!),
  lon: roundDeg(record.lon!),
  altitudeM: record.altitudeM,
  speedMs: record.speedMs,
  heartRateBpm: record.heartRateBpm,
  // Le FIT donne des foulées par minute (des tours à vélo) et `buildGpx` attend des pas, qu'il divise par 2 : le double
  // ressort tel quel dans `gpxtpx:cad`.
  cadenceSpm: record.cadence === undefined ? undefined : record.cadence * 2,
});

/**
 * Points à positions de la trace, un tableau par continu de la minuterie : un point relevé pendant une pause (après
 * l'arrêt, avant le départ) n'est pas gardé, à l'image d'une pause de Tracker. Rien n'y dépend de la cadence.
 */
const fitSegments = (records: readonly FitRecord[], events: readonly FitTimerEvent[]): LocationFix[][] => {
  const located = records.filter((r) => r.lat !== undefined && r.lon !== undefined);
  const timer = [...events].sort((a, b) => a.timeMs - b.timeMs);
  const segments: LocationFix[][] = [];
  let current: LocationFix[] = [];
  let running = true;
  let stoppedAtMs = 0;
  let next = 0;
  for (const record of located) {
    for (; next < timer.length && timer[next].timeMs <= record.timeMs; next++) {
      const event = timer[next];
      if (!event.running && running) {
        running = false;
        stoppedAtMs = event.timeMs;
      } else if (event.running && !running) {
        running = true;
        if (current.length > 0) segments.push(current);
        current = [];
      }
    }
    // Le point de l'instant même de l'arrêt fait encore partie du continu.
    if (running || record.timeMs <= stoppedAtMs) current.push(fixOf(record));
  }
  if (current.length > 0) segments.push(current);
  // Minuterie fausse (arrêtée d'un bout à l'autre) : les points valent mieux qu'elle.
  return segments.length > 0 || located.length === 0 ? segments : [located.map(fixOf)];
};

/**
 * Distance que la montre affiche pour la trace gardée, en mètres : celle du message `session`, à défaut la dernière des
 * points (FIT coupé). Un multisport devient une seule trace : on y additionne les sessions dont elle porte des points,
 * pas une natation en bassin, sans position. Une distance qui manque, ou un départ inconnu : aucune plutôt qu'une fausse.
 */
const watchDistance = ({ sessions, recordDistanceM, truncated }: ParsedFit, segments: readonly LocationFix[][]): number | undefined => {
  const times = segments.flat().map((fix) => fix.timeMs).sort((a, b) => a - b);
  // Fichier coupé : la fin de la trace peut être d'une session dont le message manque.
  const cut = truncated && !sessions.some((s) => s.endMs !== undefined && s.endMs >= times[times.length - 1]);
  if (sessions.length <= 1) return (cut ? undefined : sessions[0]?.distanceM) ?? recordDistanceM;
  if (cut || sessions.some((s) => s.startMs === undefined)) return undefined;
  const inOrder = [...sessions].sort((a, b) => a.startMs! - b.startMs!);
  let total: number | undefined;
  let next = 0;
  for (let k = 0; k < inOrder.length; k++) {
    const from = next;
    const untilMs = k + 1 < inOrder.length ? inOrder[k + 1].startMs! : Infinity;
    while (next < times.length && times[next] < untilMs) next++;
    // Un point seul n'a pas de distance : le dernier d'un sport, à la seconde où le suivant commence.
    if (next - from < 2) continue;
    const { distanceM } = inOrder[k];
    if (distanceM === undefined) return undefined;
    total = (total ?? 0) + distanceM;
  }
  return total;
};

export type FitConversion =
  /**
   * Une session, en GPX ; `watch` : ce que la montre y a saisi (activité, vent, vagues, lot 247), `null` pour le FIT
   * d'une autre montre ou d'une autre application ; `startMs`, `endMs` : instants du premier et du dernier point
   * gardés ; `sport` : le calcul reconnu, `null` pour une session à classer ; `activityId` : hors de notre application
   * de montre, l'activité de départ que désigne le sport du FIT (« Marche » pour la marche et la randonnée), `null` sinon ;
   * `intervals` : les répétitions du timer de notre application de montre (élément 355), vide sinon ; pas bornées à la
   * trace, comme dans le GPX : qui les reçoit les borne à la sienne (`intervalsWithin`), celle du téléphone peut commencer avant.
   */
  | {
    kind: 'session'; gpx: string; watch: WatchSession | null; startMs: number; endMs: number; sport: SportType | null; activityId: string | null;
    intervals: IntervalSeries[];
  }
  /** Un FIT lisible qui n'est pas une activité (réglages, parcours, données du jour…). */
  | { kind: 'not-activity' }
  /** Une activité qu'on ne peut pas ranger, avec la raison en clair. */
  | { kind: 'refused'; reason: string };

/** Vrai si le FIT est une activité, sans en lire la suite : `false` pour un autre type ou un fichier qui n'est pas un FIT. */
export const isFitActivity = (bytes: Uint8Array): boolean => {
  try {
    const type = readFitFileType(bytes);
    return type === null || type === FIT_FILE_ACTIVITY;
  } catch {
    return false;
  }
};

/**
 * Convertit un FIT ; lève une erreur en clair si ce n'en est pas un. Un FIT coupé rend les points lus jusqu'à la
 * coupure ; un FIT de plus de `maxRecords` points (`MAX_FIT_RECORDS` par défaut) est refusé (lot 239).
 */
export const fitToGpx = (bytes: Uint8Array, options: ParseFitOptions = {}): FitConversion => {
  const fit = parseFit(bytes, options);
  if (fit.fileType !== null && fit.fileType !== FIT_FILE_ACTIVITY) return { kind: 'not-activity' };
  // Avant tout le reste : la lecture arrêtée au plafond n'a pas vu le message `session`, écrit en fin de fichier.
  if (fit.tooManyRecords) return { kind: 'refused', reason: 'trop de points pour une seule session : fichier refusé' };
  const segments = fitSegments(fit.records, fit.timerEvents);
  if (segments.length === 0) {
    return {
      kind: 'refused',
      reason: fit.truncated && fit.records.length === 0
        ? 'fichier coupé avant le premier point'
        : 'aucune position dans ce fichier (tapis, salle) : pas de trace à ranger',
    };
  }
  // Code d'activité de la montre reconnu : son calcul l'emporte sur le sport du FIT (un wing y est rangé en planche à voile).
  const watch = watchSessionOf(fit.sessionDeveloper, fit.sessionDeveloperText.activite_id);
  const type = watch ? watch.sport : fitSportName(fit.sportCodes);
  const sport = guessSport(type ?? undefined);
  const name = sessionTitle(segments[0][0].timeMs, sport ? getSportProfile(sport).label : 'Session');
  const code = watch ? null : fitSportCode(fit.sportCodes);
  const activityId = code === null ? null : FIT_SPORT_ACTIVITIES[code] ?? null;
  const last = segments[segments.length - 1];
  const startMs = segments[0][0].timeMs;
  const endMs = last[last.length - 1].timeMs;
  // Le timer s'arrête avec la session de la montre, sans que son journal le dise ; sa fin peut suivre le dernier point.
  const timerEndMs = Math.max(endMs, ...fit.sessions.map((s) => s.endMs ?? endMs));
  const intervals = watch ? seriesWithin(readTimerJournal(fit.sessionDeveloperLists.timers), -Infinity, timerEndMs) : [];
  return {
    kind: 'session', gpx: buildGpx(segments, { name, sport: type, watchDistanceM: watchDistance(fit, segments), watchIntervals: intervals }), watch,
    startMs, endMs, sport, activityId, intervals,
  };
};
