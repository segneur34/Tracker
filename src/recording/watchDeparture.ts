import type { Activity } from '../core/activities';
import {
  PHASES, decodeInstant, decodeSharing, encodeInstant, encodePause, isInt, isNewerPause, watchActivityCard, type RecordingPause, type RecordingPhase,
} from './watchTimer';

/**
 * Une sortie enregistrée sur la montre et sur le téléphone, sans timer (élément 377) : forme des messages et règles,
 * calcul pur. Avec un timer, `recording/watchTimer.ts` fait tout. La montre a les mêmes règles
 * (`montre/source/commun/Depart.mc`).
 *
 * « en » est une photo de l'enregistrement de celui qui l'envoie, jamais un ordre : `i` le départ, qui est l'identité de
 * la sortie, `d` l'heure d'envoi, `p` et `s` comme dans « tm » (`s` se compte depuis `i`). Du téléphone : `a`, la fiche de
 * l'activité quand il enregistre, et `e` à 1 s'il faut ouvrir Tracker. De la montre : `a`, l'identifiant de l'activité
 * (vide si famille seule), et `c`, son code FIT. « ek » l'accuse : `i` et `p` tels que reçus, `s` la dernière pause connue.
 */

type Message = Record<string, unknown>;

/** Ce que chacun dit de sa sortie : son départ, son état, la dernière pause ou reprise demandée à la main. */
export interface DepartureState {
  departureMs: number;
  phase: RecordingPhase;
  pause: RecordingPause | null;
}

/** Ce que le téléphone dit de la sienne ; `openPhone` : Tracker est à ouvrir pour qu'il enregistre aussi. */
export interface PhoneDeparture extends DepartureState {
  openPhone: boolean;
}

export interface WatchDepartureState extends DepartureState {
  type: 'state';
  /** Heure d'envoi : un message resté en route ne fait rien démarrer (`isFresh`). */
  sentMs: number;
  /** Identifiant de l'activité, `null` si la montre n'en connaît que la famille. */
  activityId: string | null;
  /** Code FIT de l'activité ou de sa famille (`library/watchActivities.ts`), `null` s'il manque. */
  fitCode: number | null;
}

/** Un message de la montre sur sa sortie, ou l'accusé de la nôtre (`phase` : celle que nous lui avions dite). */
export type DepartureMessage = WatchDepartureState | (DepartureState & { type: 'ack' });

/** Règles d'un départ partagé, en millisecondes. */
export interface DepartureRules {
  /** Un message plus vieux ne fait rien démarrer ni lier : Garmin rend tard ceux restés en attente. */
  freshMs: number;
  /** Une sortie partie depuis plus longtemps sur la montre ne démarre plus ici (question 98). */
  maxStartAgeMs: number;
  /** Deux sorties parties à moins de cet écart, ou dont une est plus jeune, n'en font qu'une. */
  linkWithinMs: number;
}
export const DEPARTURE_RULES: DepartureRules = { freshMs: 60_000, maxStartAgeMs: 600_000, linkWithinMs: 120_000 };

/** Un message envoyé il y a peu ; daté de plus tard qu'ici (horloges décalées), cru à la même tolérance. */
export const isFresh = (sentMs: number, nowMs: number, { freshMs }: Pick<DepartureRules, 'freshMs'> = DEPARTURE_RULES): boolean =>
  Math.abs(nowMs - sentMs) <= freshMs;

/**
 * Départ que prennent deux sorties en cours : le plus ancien des deux si c'est la même, `null` si chacune vit seule.
 */
export const adoptDeparture = (
  mineMs: number, theirsMs: number, nowMs: number, { linkWithinMs }: Pick<DepartureRules, 'linkWithinMs'> = DEPARTURE_RULES
): number | null =>
  (Math.abs(mineMs - theirsMs) < linkWithinMs || nowMs - Math.max(mineMs, theirsMs) < linkWithinMs ? Math.min(mineMs, theirsMs) : null);

/**
 * Vrai si une sortie de la montre peut encore faire partir l'enregistrement ici : pas trop vieille, et partie après la
 * dernière fin voulue ici (`endedMs`), sans quoi la montre, qui continue, relancerait ce qu'on vient d'arrêter.
 */
export const mayStartFrom = (
  departureMs: number, nowMs: number, endedMs: number | null, { maxStartAgeMs }: Pick<DepartureRules, 'maxStartAgeMs'> = DEPARTURE_RULES
): boolean => nowMs - departureMs <= maxStartAgeMs && (endedMs === null || departureMs > endedMs);

/** La plus récente des deux pauses. */
export const latestPause = (a: RecordingPause | null, b: RecordingPause | null): RecordingPause | null => (isNewerPause(a, b) ? a : b);

/** Vrai si la montre, qui connaît `known`, n'a rien à apprendre de `mine`. */
export const knowsDeparture = (known: PhoneDeparture | null, mine: PhoneDeparture): boolean =>
  known !== null && known.departureMs === mine.departureMs && known.phase === mine.phase && known.openPhone === mine.openPhone
  && !isNewerPause(mine.pause, known.pause);

/** La sortie d'ici pour la montre, envoyée à `nowMs` ; `activity` : celle qui s'enregistre, `null` sinon. */
export const departureMessage = ({ departureMs, phase, pause, openPhone }: PhoneDeparture, activity: Activity | null, nowMs: number): Message => {
  const card = activity && phase !== 'none' ? watchActivityCard(activity) : null;
  return {
    t: 'en', i: encodeInstant(departureMs), d: encodeInstant(nowMs), p: PHASES.indexOf(phase), s: encodePause(pause, departureMs),
    ...(card ? { a: card } : {}), e: openPhone ? 1 : 0,
  };
};

/** Accusé d'un message de la montre ; `pause` : la dernière connue ici de cette sortie. */
export const departureAckMessage = ({ departureMs, phase }: DepartureState, pause: RecordingPause | null): Message =>
  ({ t: 'ek', i: encodeInstant(departureMs), p: PHASES.indexOf(phase), s: encodePause(pause, departureMs) });

/** Un message de la montre sur une sortie ; `null` s'il n'en est pas un, ou s'il est abîmé. */
export const readDepartureMessage = (value: unknown): DepartureMessage | null => {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Message;
  if (m.t !== 'en' && m.t !== 'ek') return null;
  const departureMs = decodeInstant(m.i);
  const sharing = departureMs === null ? null : decodeSharing(m, departureMs);
  if (departureMs === null || sharing === null) return null;
  if (m.t === 'ek') return { type: 'ack', departureMs, ...sharing };
  const sentMs = decodeInstant(m.d);
  if (sentMs === null) return null;
  return {
    type: 'state', departureMs, sentMs, ...sharing, activityId: typeof m.a === 'string' && m.a !== '' ? m.a : null,
    fitCode: isInt(m.c, 0, 0xffff) ? m.c : null,
  };
};
