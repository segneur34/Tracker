import { formatClock } from '../core/units';
import type { RecordingNotificationContent } from '../platform/notification';
import type { TestPhase } from './fitnessTest';
import { phaseName, type IntervalStep, type IntervalTimerState } from './intervalTimer';
import { liveFieldLabel, liveFieldShortLabel, liveFieldValue, type LiveFieldContext, type LiveFieldKey } from './liveFields';

/**
 * Texte de la notification de l'enregistrement, visible écran verrouillé.
 *
 * - Titre : l'activité, puis l'état s'il y en a un : « GPS perdu » (lot 115), « FC perdue » (lot 177),
 *   la phase du compteur du fractionné (« Travail 3/8 »), la pause.
 * - Chronomètre d'Android dans l'en-tête, qui tourne seul : le décompte de la
 *   phase du compteur quand elle avance, sinon la durée de la session, celle de
 *   la page : pauses manuelles retranchées, pauses automatiques comprises
 *   (`chronoStartMs`, comme `recordingDurationMs`). Aucun en pause manuelle : la
 *   durée figée passe dans le titre, après « en pause », pour que la ligne
 *   repliée garde ses deux chiffres.
 * - Ligne repliée : les chiffres choisis, libellé court et valeur.
 * - Texte déplié : un chiffre par ligne, libellé complet.
 */

/**
 * Étape de l'entraînement pour le chiffre « Étape » (26/10) : celle du
 * compteur quand une séance avance ou attend en pause, sinon le palier de la
 * rampe d'un test guidé, sans total, ou la minute de l'effort de la VO2max sur
 * ses minutes (« 3/6 », 263b) ; `null` hors de tout cela.
 */
export const trainingStep = (
  interval: IntervalStep | null,
  test: { active: boolean; phase: TestPhase; step: number; stepOf?: number | null } | null,
): LiveFieldContext['step'] => {
  if (interval) return { rep: interval.rep, of: interval.of };
  if (test?.active && test.phase === 'rampe' && test.step > 0) return { rep: test.step, of: null };
  if (test?.active && test.phase === 'effort' && test.step > 0) return { rep: test.step, of: test.stepOf ?? null };
  return null;
};

/** Chiffres tirés de la ceinture cardio. */
const HEART_FIELDS: ReadonlySet<LiveFieldKey> = new Set<LiveFieldKey>(['heartRate', 'averageHeartRate', 'heartRateZone']);

/**
 * Chiffres de la notification d'une séance : ceux choisis, sans ceux de la FC
 * quand elle se fait sans ceinture (muscu chronométrée, lot 210), cachés plutôt
 * qu'affichés « — ».
 */
export const notificationFields = (fields: readonly LiveFieldKey[], withBelt: boolean): LiveFieldKey[] =>
  withBelt ? [...fields] : fields.filter((key) => !HEART_FIELDS.has(key));

export interface LiveNotificationInput {
  activityName: string;
  /** Chiffres choisis pour la notification, dans l'ordre. */
  fields: LiveFieldKey[];
  context: LiveFieldContext;
  /** Pause en cours : manuelle (rien n'est gardé, le GPS reste allumé pour la carte), automatique (immobilité), ou aucune. */
  paused: 'manual' | 'auto' | null;
  /** GPS perdu : plus de position depuis le délai du profil (`recording/gpsWatch.ts`). */
  gpsLost: boolean;
  /** FC perdue : plus de mesure lisible d'une ceinture qui en donnait (`hooks/useRecorder.ts`). */
  beltLost: boolean;
  /** Départ du chronomètre de la durée, en ms (`chronoStartMs`) ; `null` avant le premier point. */
  startedAtMs: number | null;
  /** Séance du compteur qui court ou attend en pause, avec son nombre de répétitions ; `null` sinon. */
  interval: { state: IntervalTimerState } | null;
  /** Instant présent, en ms. */
  nowMs: number;
}

const SEPARATOR = ' · ';

/** Arrondi à la seconde : un même chronomètre recalculé ne doit pas passer pour un changement. */
const toSecond = (ms: number): number => Math.round(ms / 1000) * 1000;

export const liveNotification = ({
  activityName, fields, context, paused, gpsLost, beltLost, startedAtMs, interval, nowMs,
}: LiveNotificationInput): RecordingNotificationContent => {
  const phase = interval?.state.phase ?? null;
  const counterRunning = phase !== null && interval?.state.status === 'running';

  const titleParts = [activityName];
  if (gpsLost) titleParts.push('GPS perdu');
  if (beltLost) titleParts.push('FC perdue');
  if (phase && interval) titleParts.push(interval.state.status === 'paused' ? `${phaseName(phase)} en pause` : phaseName(phase));
  if (paused === 'manual') titleParts.push(`en pause ${formatClock(context.durationMs)}`);
  else if (paused === 'auto') titleParts.push('pause auto');

  const values = fields.map((key) => ({
    short: liveFieldShortLabel(key, context),
    label: liveFieldLabel(key, context),
    value: liveFieldValue(key, context),
  }));
  const text = values.map((v) => `${v.short} ${v.value}`);
  const lines = values.map((v) => `${v.label} : ${v.value}`);

  let chrono: RecordingNotificationContent['chrono'] = null;
  if (paused !== 'manual') {
    if (counterRunning && interval) chrono = { baseMs: toSecond(nowMs + interval.state.remainingMs), countDown: true };
    else if (startedAtMs !== null) chrono = { baseMs: toSecond(startedAtMs), countDown: false };
  }

  return { title: titleParts.join(SEPARATOR), text: text.join(SEPARATOR), lines, chrono };
};

/**
 * État qui commande un envoi immédiat de la notification : statut et pause de
 * l'enregistreur, GPS perdu, activité, phase du compteur (`timer`, `null` sans séance),
 * le premier calcul du direct (`computed`), pour ne pas attendre avec des
 * « — », et le premier point gardé après une pause manuelle (`resumePending`
 * retombe) : le chronomètre se cale alors sur la durée de la page. Deux états
 * de même clé n'appellent pas d'envoi.
 */
export const notificationStateKey = ({ status, pausedReason, gpsLost, beltLost, activityId, timer, computed, resumePending }: {
  status: string;
  pausedReason: 'manual' | 'auto' | null;
  gpsLost: boolean;
  beltLost: boolean;
  activityId: string | null;
  timer: IntervalTimerState | null;
  computed: boolean;
  /** Pause manuelle levée, premier point pas encore gardé (`isManualResumePending`). */
  resumePending: boolean;
}): string => {
  const phase = timer?.phase ? `${timer.status}:${timer.phase.kind}:${timer.phase.rep}:${timer.phase.startS}` : '';
  const flags = `${gpsLost ? '|gps-perdu' : ''}${beltLost ? '|fc-perdue' : ''}${resumePending ? '|reprise' : ''}`;
  return `${status}|${pausedReason ?? ''}|${activityId ?? ''}|${phase}|${computed}${flags}`;
};

/**
 * Faut-il préparer un nouvel envoi de la notification : toujours s'il est forcé ou si l'état a changé
 * (`notificationStateKey`), sinon une fois passé `minUpdateS` (`RecordingProfile.notificationMinUpdateS`) depuis le
 * dernier. Un texte inchangé n'est pas renvoyé pour autant (`liveNotificationKey`).
 */
export const notificationDue = ({ force, stateChanged, nowMs, sentAtMs, minUpdateS }: {
  force: boolean;
  stateChanged: boolean;
  nowMs: number;
  sentAtMs: number;
  minUpdateS: number;
}): boolean => force || stateChanged || nowMs - sentAtMs >= minUpdateS * 1000;

/** Clé d'une notification : deux notifications de même clé disent la même chose. */
export const liveNotificationKey = (content: RecordingNotificationContent, standalone: boolean): string =>
  JSON.stringify([content.title, content.text, content.lines, content.chrono, standalone]);
