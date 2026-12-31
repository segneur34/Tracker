import { formatDecimal } from '../core/units';
import { noteJournal } from '../platform/desktopBridge';
import { isForeground } from '../platform/screen';
import { isMissingTrace, type AnalyzeSailingOptions, type SailingAnalysisReply } from './analysisStore';
import {
  errorFromJob, resultFromWorker, runTrackJob, type TrackJobKind, type TrackJobs, type TrackRequest, type TrackResponse,
} from './trackWorkerProtocol';

/**
 * Client des workers des traces (lot 126 B, deux files au lot 235) : `runInWorker` envoie un calcul à un worker
 * (`trackWorker.ts`) et rend sa réponse. Deux files, chacune son worker, le même script lancé deux fois : « analyse »
 * pour la session qu'on ouvre (`prepare`, `analyzeSailing`, `release` : la mémoire de la session ouverte vit dans ce
 * worker-là), « fond » pour les résumés de la bibliothèque et les traces colorées des vignettes et des images
 * partagées (`summarize`, `colorTrack`, lot 245), celles de la carte des sorties (`outingTrack`) et de la comparaison
 * (`comparePath`), et le choix de la carte du Profil (`profileMap`, élément 381). Un worker traite ses demandes dans l'ordre d'arrivée : sans cette
 * séparation, l'analyse ouverte attendrait derrière tous les résumés et toutes les vignettes déjà demandés.
 *
 * Chaque worker est créé à la première demande de sa file. S'il meurt, les demandes en cours de sa file sont refaites
 * en ligne et la suivante le recrée ; s'il meurt avant d'avoir répondu une fois (fichier introuvable, worker refusé),
 * sa file se calcule en ligne jusqu'au rechargement ; l'autre file n'en est pas touchée. Sans `Worker` (tests, vieux
 * WebView) ou si sa création lève, le calcul se fait en ligne, toujours de façon asynchrone : un seul chemin pour
 * l'appelant, mêmes chiffres (`runTrackJob`).
 *
 * La file « fond » a un délai (`FOND_JOB_TIMEOUT_MS`, lot 245) : un fichier fabriqué pour occuper le lecteur y
 * bloquerait sinon, jusqu'au rechargement, les résumés, les vignettes et le rangement des enregistrements. À
 * l'échéance, son worker est arrêté, la demande la plus ancienne refusée (`TRACK_JOB_TIMEOUT`), et les suivantes
 * repartent dans l'ordre sur un worker neuf, jamais en ligne, où la même demande figerait la page. Sans worker, pas de
 * délai : un calcul en ligne ne s'arrête pas. La cause de cet abandon n'est pas connue (élément 350) : le programme
 * Windows note à son journal la demande abandonnée, puis la fin des suivantes, sans nom de session ni contenu.
 */

interface PendingJob {
  /** La demande telle qu'envoyée : renvoyée à un worker neuf quand celui de sa file est arrêté à l'échéance. */
  request: TrackRequest;
  /** Heure de son premier envoi, ms. */
  sentAt: number;
  /** Rend la réponse du worker. */
  answer(response: TrackResponse): void;
  /** Refait le calcul en ligne : le worker est mort sans répondre. */
  redo(): void;
  /** Rejette la demande : le délai de sa file est passé. */
  refuse(error: Error): void;
}

/** Files des calculs, chacune servie par son worker. */
export type TrackQueue = 'analyse' | 'fond';

/** File de chaque calcul : l'analyse ouverte ne passe jamais derrière les calculs de fond. */
export const TRACK_QUEUE: Readonly<Record<TrackJobKind, TrackQueue>> = {
  prepare: 'analyse',
  analyzeSailing: 'analyse',
  release: 'analyse',
  summarize: 'fond',
  colorTrack: 'fond',
  outingTrack: 'fond',
  comparePath: 'fond',
  profileMap: 'fond',
};

/**
 * Délai accordé par la file « fond » à sa demande la plus ancienne, réarmé à chaque réponse. Le résumé d'une longue
 * session honnête (4 h à 5 points par seconde, 20 Mo de GPX) prend moins de deux secondes sur un ordinateur : un
 * téléphone lent a de la marge, et un fichier fabriqué pour occuper le lecteur est refusé au bout d'une minute.
 */
export const FOND_JOB_TIMEOUT_MS = 60_000;

/** Délai de chaque file, `null` : aucun. L'analyse ouverte n'en a pas : la page attend son propre calcul. */
const QUEUE_TIMEOUT_MS: Readonly<Record<TrackQueue, number | null>> = { analyse: null, fond: FOND_JOB_TIMEOUT_MS };

/** Nom de l'erreur d'une demande de la file « fond » restée sans réponse au-delà de son délai. */
export const TRACK_JOB_TIMEOUT = 'TrackJobTimeout';

/** Message de cette erreur, tel que l'import d'un fichier refusé l'affiche. */
export const TRACK_JOB_TIMEOUT_MESSAGE = 'lecture trop longue : fichier refusé';

/** L'erreur est-elle celle d'une demande refusée à l'échéance de sa file (`FOND_JOB_TIMEOUT_MS`) ? */
export const isTrackJobTimeout = (err: unknown): boolean => err instanceof Error && err.name === TRACK_JOB_TIMEOUT;

/** Erreur d'une demande refusée à l'échéance. */
const timeoutError = (): Error => {
  const error = new Error(TRACK_JOB_TIMEOUT_MESSAGE);
  error.name = TRACK_JOB_TIMEOUT;
  return error;
};

/** Demandes renvoyées à un worker neuf après une échéance, suivies pour le seul journal. */
interface Relaunch {
  /** Heure du renvoi, ms. */
  at: number;
  /** Nombre de demandes renvoyées. */
  count: number;
  /** Celles qui attendent encore leur réponse. */
  waiting: Set<number>;
}

/** État d'une file : son worker, ses demandes en attente de réponse. */
interface QueueState {
  worker: Worker | null;
  /** Heure de création du worker courant, ms. */
  workerSince: number;
  /** Suite de la dernière échéance, `null` : finie, ou aucune. */
  relaunch: Relaunch | null;
  /** Le worker courant a répondu au moins une fois : sa mort n'est pas celle d'un worker qui ne démarre pas. */
  answered: boolean;
  /** Plus de worker pour cette file jusqu'au rechargement : sa création a levé, ou il est mort avant toute réponse. */
  inlineOnly: boolean;
  /** Demandes envoyées au worker, dans l'ordre d'envoi : la première est la plus ancienne. */
  pending: Map<number, PendingJob>;
  /** Délai de la file, `null` : aucun. */
  timeoutMs: number | null;
  /** Minuterie de la demande la plus ancienne, armée tant qu'une demande attend le worker. */
  deadline: ReturnType<typeof setTimeout> | null;
}

const newQueueState = (timeoutMs: number | null): QueueState => ({
  worker: null, workerSince: 0, relaunch: null, answered: false, inlineOnly: false, pending: new Map(), timeoutMs, deadline: null,
});

const queues: Record<TrackQueue, QueueState> = { analyse: newQueueState(QUEUE_TIMEOUT_MS.analyse), fond: newQueueState(QUEUE_TIMEOUT_MS.fond) };
let nextId = 1;

/**
 * Calcul en ligne, rendu par une promesse résolue au tour suivant : jamais par une minuterie (les tests de la
 * file des résumés comptent les leurs).
 */
const runInline = <K extends TrackJobKind>(kind: K, gpxText: string, options: TrackJobs[K]['options']): Promise<TrackJobs[K]['result']> =>
  Promise.resolve().then(() => runTrackJob(kind, gpxText, options));

/** Durée écoulée depuis une heure, telle que le journal l'écrit. */
const elapsed = (sinceMs: number): string => `${formatDecimal((Date.now() - sinceMs) / 1000)} s`;

/** Note au journal la demande abandonnée à l'échéance : sa sorte, sa taille et l'état de la file, jamais son contenu. */
const noteAbandoned = (queue: QueueState, head: PendingJob): void => {
  const { kind, gpxText } = head.request;
  noteJournal(`Calcul de fond : demande abandonnée (${[
    kind,
    `${Math.round(gpxText.length / 1024)} Ko`,
    `envoyée depuis ${elapsed(head.sentAt)}`,
    `${queue.pending.size - 1} derrière elle`,
    `calcul lancé depuis ${elapsed(queue.workerSince)}, ${queue.answered ? 'avait déjà répondu' : "n'avait jamais répondu"}`,
    isForeground() ? 'page visible' : 'page cachée',
  ].join(' ; ')})`);
};

/** Note au journal la fin des demandes renvoyées après une échéance, quand la dernière a reçu sa réponse. */
const noteRelaunched = (queue: QueueState, answeredId: number): void => {
  const { relaunch } = queue;
  if (!relaunch?.waiting.delete(answeredId) || relaunch.waiting.size > 0) return;
  queue.relaunch = null;
  noteJournal(`Calcul de fond : suite finie après l'abandon (${relaunch.count} renvoyées, en ${elapsed(relaunch.at)})`);
};

/** Arrête la minuterie d'une file. */
const clearDeadline = (queue: QueueState): void => {
  if (queue.deadline !== null) clearTimeout(queue.deadline);
  queue.deadline = null;
};

/** Arme, de nouveau, le délai de la demande la plus ancienne d'une file qui en a un ; rien si plus rien n'attend. */
const armDeadline = (queue: QueueState): void => {
  clearDeadline(queue);
  if (queue.timeoutMs === null || queue.pending.size === 0) return;
  queue.deadline = setTimeout(() => expire(queue), queue.timeoutMs);
};

/** Demandes en attente d'une file, retirées et refaites en ligne. */
const redoPending = (queue: QueueState): void => {
  clearDeadline(queue);
  if (queue.relaunch) {
    noteJournal(`Calcul de fond : relance morte après l'abandon (${queue.relaunch.waiting.size} sur ${queue.relaunch.count} refaites par la page)`);
    queue.relaunch = null;
  }
  const waiting = [...queue.pending.values()];
  queue.pending.clear();
  for (const job of waiting) job.redo();
};

/** Envoie une demande au worker d'une file ; refaite en ligne si ses options ne se clonent pas. */
const post = (queue: QueueState, target: Worker, job: PendingJob): void => {
  try {
    target.postMessage(job.request);
  } catch {
    // Options qu'on ne sait pas cloner : ce calcul-là se fait en ligne.
    queue.pending.delete(job.request.id);
    job.redo();
  }
};

/** Worker d'une file mort : oublié, et ce qu'il devait rendre refait en ligne. */
const fail = (queue: QueueState, dead: Worker): void => {
  if (queue.worker !== dead) return;
  queue.worker = null;
  dead.terminate();
  if (!queue.answered) queue.inlineOnly = true;
  redoPending(queue);
};

/**
 * Délai passé : le worker de la file est arrêté, sa demande la plus ancienne refusée, et les suivantes renvoyées dans
 * l'ordre à un worker neuf. Si ce worker ne peut pas être créé, la file passe en ligne comme sans `Worker`.
 */
const expire = (queue: QueueState): void => {
  queue.deadline = null;
  const stuck = queue.worker;
  const head = queue.pending.values().next().value;
  if (!stuck || !head) return;
  noteAbandoned(queue, head);
  queue.pending.delete(head.request.id);
  queue.relaunch = queue.pending.size === 0 ? null : { at: Date.now(), count: queue.pending.size, waiting: new Set(queue.pending.keys()) };
  queue.worker = null;
  queue.answered = false;
  stuck.terminate();
  head.refuse(timeoutError());
  if (queue.pending.size === 0) return;
  const fresh = currentWorker(queue);
  if (!fresh) {
    redoPending(queue);
    return;
  }
  for (const job of [...queue.pending.values()]) post(queue, fresh, job);
  armDeadline(queue);
};

/** Le worker d'une file, créé à sa première demande ; `null` s'il n'y en a pas (en ligne). `Worker` est lu à ce moment-là. */
const currentWorker = (queue: QueueState): Worker | null => {
  if (queue.worker || queue.inlineOnly || typeof Worker === 'undefined') return queue.worker;
  let created: Worker;
  try {
    // D'un seul tenant : c'est cette forme que Vite reconnaît pour émettre le fichier du worker.
    created = new Worker(new URL('./trackWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    queue.inlineOnly = true;
    return null;
  }
  queue.worker = created;
  queue.workerSince = Date.now();
  queue.answered = false;
  created.onmessage = (event: MessageEvent<TrackResponse>) => {
    // Réponse tardive d'un worker remplacé (mort, arrêté à l'échéance) : ses demandes ont été refaites ou renvoyées.
    if (queue.worker !== created) return;
    queue.answered = true;
    const job = queue.pending.get(event.data.id);
    if (!job) return;
    queue.pending.delete(event.data.id);
    armDeadline(queue);
    noteRelaunched(queue, event.data.id);
    job.answer(event.data);
  };
  created.onerror = () => fail(queue, created);
  created.onmessageerror = () => fail(queue, created);
  return created;
};

/** Envoie un calcul au worker d'une file et rend sa réponse ; refait en ligne s'il meurt ou si les options ne se clonent pas. */
const send = <K extends TrackJobKind>(
  queue: QueueState, target: Worker, kind: K, gpxText: string, options: TrackJobs[K]['options']
): Promise<TrackJobs[K]['result']> =>
  new Promise<TrackJobs[K]['result']>((resolve, reject) => {
    const job: PendingJob = {
      request: { id: nextId++, kind, gpxText, options } as TrackRequest,
      sentAt: Date.now(),
      answer: (response) => {
        if ('error' in response) reject(errorFromJob(response.error));
        // La réponse à la demande `id` est celle de son calcul : TypeScript ne relie pas l'identifiant au type.
        else resolve(resultFromWorker(response.result) as TrackJobs[K]['result']);
      },
      redo: () => {
        runInline(kind, gpxText, options).then(resolve, reject);
      },
      refuse: reject,
    };
    queue.pending.set(job.request.id, job);
    post(queue, target, job);
    if (queue.deadline === null) armDeadline(queue);
  });

/**
 * Lit et prépare un GPX (`prepare`, `core/prepareTrack.ts`), le résume (`summarize`, `summarizeGpx.ts`), en tire la
 * trace colorée d'une vignette ou d'une image partagée (`colorTrack`, `sessionTrack.ts`) ou analyse la session ouverte
 * (`analyzeSailing`, `analysisStore.ts`) hors du fil de l'affichage, dans la file du calcul (`TRACK_QUEUE`). La
 * promesse rend le même résultat que le calcul en ligne, ou est rejetée par une erreur de même nom et même message.
 * `release` vide la mémoire de la session quittée sans jamais créer de worker. Une demande de la file « fond » restée
 * sans réponse au-delà de son délai est rejetée par « lecture trop longue : fichier refusé » (`isTrackJobTimeout`).
 */
export const runInWorker = <K extends TrackJobKind>(kind: K, gpxText: string, options: TrackJobs[K]['options']): Promise<TrackJobs[K]['result']> => {
  const queue = queues[TRACK_QUEUE[kind]];
  if (kind === 'release') {
    // La trace a pu être gardée des deux côtés (un `prepare` refait en ligne, worker mort) : la mémoire en ligne est
    // toujours vidée, celle du worker s'il vit ; jamais un worker créé pour être vidé.
    const inline = runInline(kind, gpxText, options);
    if (!queue.worker) return inline;
    return Promise.all([inline, send(queue, queue.worker, kind, gpxText, options)]).then(() => null as TrackJobs[K]['result']);
  }
  const target = currentWorker(queue);
  if (!target) return runInline(kind, gpxText, options);
  return send(queue, target, kind, gpxText, options);
};

/**
 * Analyse à voile de la session ouverte, sur la trace que le calcul garde déjà (lot 235) : la demande part sans le
 * texte du GPX, qui pèse plusieurs mégaoctets pour une longue session et serait recopié à chaque seuil ou vent
 * touché. Si le calcul ne tient plus cette trace (worker relancé, mémoire libérée, autre lecture depuis), il le dit
 * (`MISSING_TRACE`) et la demande repart une fois avec le texte. En ligne, de même.
 */
export const analyzeOnKeptTrace = (gpxText: string, options: AnalyzeSailingOptions): Promise<SailingAnalysisReply> =>
  runInWorker('analyzeSailing', '', options).catch((err: unknown) =>
    isMissingTrace(err) ? runInWorker('analyzeSailing', gpxText, options) : Promise.reject(err));

/** Oublie les workers des deux files (tests) : le prochain appel relit `Worker` et en crée un. Les demandes en cours sont refaites en ligne. */
export const resetTrackWorker = (): void => {
  for (const queue of Object.values(queues)) {
    const current = queue.worker;
    queue.worker = null;
    queue.inlineOnly = false;
    queue.answered = false;
    current?.terminate();
    redoPending(queue);
  }
};
