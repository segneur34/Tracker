import { base64ToBlob } from '../core/base64';
import type { PngRequest, PngResponse } from './canvasPngWorker';

/**
 * Conversion d'un canevas en PNG, seule voie des vignettes et de l'image de partage (lot 272b). Dans la page,
 * `canvas.toBlob` et `OffscreenCanvas.convertToBlob` attendent un moment calme : page au repos, la réponse vient au
 * bout de 4 s sur le téléphone (Chromium). La conversion se fait donc dans un worker à elle (`canvasPngWorker.ts`),
 * 0,1 s dans tous les cas, créé à la première demande et gardé ; pas celui des traces, où une vignette attendrait
 * derrière les résumés.
 *
 * Aucune demande ne reste en suspens : worker absent, refusé, mort ou muet (`PNG_WORKER_TIMEOUT_MS`), elle se fait dans
 * la page par `toDataURL`, qui n'attend pas mais occupe la page. Un worker qui n'a jamais répondu n'est pas relancé
 * avant le rechargement ; un autre est recréé à la demande suivante.
 */

/** Attente la plus longue de la demande la plus ancienne (ms), réarmée à chaque réponse ; le démarrage du worker compris. */
export const PNG_WORKER_TIMEOUT_MS = 2000;

const PNG_TYPE = 'image/png';
const PNG_DATA_URL = `data:${PNG_TYPE};base64,`;

let worker: Worker | null = null;
/** Le worker courant a répondu au moins une fois. */
let answered = false;
/** Plus de worker jusqu'au rechargement : refusé, ou jamais une réponse. */
let inPageOnly = false;
let nextId = 1;
let deadline: ReturnType<typeof setTimeout> | null = null;
/** Demandes envoyées, dans l'ordre : `null` rendu fait la conversion dans la page. */
const pending = new Map<number, (png: Blob | null) => void>();

const armDeadline = (): void => {
  if (deadline !== null) clearTimeout(deadline);
  deadline = pending.size === 0 ? null : setTimeout(dropWorker, PNG_WORKER_TIMEOUT_MS);
};

/** Worker mort ou muet : arrêté, et ce qu'il devait rendre refait dans la page. */
const dropWorker = (): void => {
  worker?.terminate();
  worker = null;
  if (!answered) inPageOnly = true;
  const waiting = [...pending.values()];
  pending.clear();
  armDeadline();
  for (const answer of waiting) answer(null);
};

/** Le worker, créé à la première demande ; `null` : conversion dans la page. */
const currentWorker = (): Worker | null => {
  if (worker || inPageOnly || typeof Worker === 'undefined') return worker;
  let created: Worker;
  try {
    // D'un seul tenant : c'est cette forme que Vite reconnaît pour émettre le fichier du worker.
    created = new Worker(new URL('./canvasPngWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    inPageOnly = true;
    return null;
  }
  worker = created;
  answered = false;
  created.onmessage = ({ data }: MessageEvent<PngResponse>) => {
    // Réponse tardive d'un worker remplacé : sa demande a été refaite dans la page.
    if (worker !== created) return;
    answered = true;
    const answer = pending.get(data.id);
    pending.delete(data.id);
    armDeadline();
    answer?.(data.png);
  };
  const failed = () => {
    if (worker === created) dropWorker();
  };
  created.onerror = failed;
  created.onmessageerror = failed;
  return created;
};

/** Pixels du canevas à cet instant, transparence comprise ; en mémoire centrale, que le worker lit sans la carte graphique. */
const snapshot = (canvas: HTMLCanvasElement): ImageBitmap | null => {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const copy = new OffscreenCanvas(canvas.width, canvas.height);
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(canvas, 0, 0);
  return copy.transferToImageBitmap();
};

/** PNG rendu par le worker ; `null` s'il n'y en a pas, ou s'il n'a pas répondu. */
const convertInWorker = (canvas: HTMLCanvasElement): Promise<Blob | null> => new Promise((resolve) => {
  const id = nextId++;
  try {
    const target = currentWorker();
    const bitmap = target && snapshot(canvas);
    if (!target || !bitmap) {
      resolve(null);
      return;
    }
    pending.set(id, resolve);
    target.postMessage({ id, bitmap } satisfies PngRequest, [bitmap]);
    if (deadline === null) armDeadline();
  } catch {
    // Copie ou envoi refusé : cette conversion-là se fait dans la page.
    pending.delete(id);
    resolve(null);
  }
});

const convertInPage = (canvas: HTMLCanvasElement): Blob | null => {
  try {
    const url = canvas.toDataURL(PNG_TYPE);
    return url.startsWith(PNG_DATA_URL) ? base64ToBlob(url.slice(PNG_DATA_URL.length), PNG_TYPE) : null;
  } catch {
    return null;
  }
};

/**
 * Le canevas en PNG, tel qu'il est à l'appel : il peut être repeint aussitôt. `null` si l'image ne se fait pas.
 * Seulement si le worker fait défaut, l'image est celle du canevas à ce moment-là, repeint ou non.
 */
export const canvasToPng = async (canvas: HTMLCanvasElement): Promise<Blob | null> =>
  await convertInWorker(canvas) ?? convertInPage(canvas);

/** Oublie le worker (tests) : le prochain appel relit `Worker`. */
export const resetPngWorker = (): void => {
  dropWorker();
  inPageOnly = false;
};
