import { STORAGE_KEYS } from '../core/storageKeys';
import { parseRouteDraft, routeDraftDocument, sameRouteDraft, type RouteDraft } from '../planning/routeDraft';
import { onPageHidden } from '../platform/previewStore';
import { jsonStore, type JsonStore } from '../platform/storage';
import { DRAFT_WRITE_DELAY_MS, delayedBy, type DraftScheduler } from './sessionDraftStore';

/**
 * Itinéraire en cours de la planification gardé sur l'appareil (`planning/routeDraft.ts`), au rythme des brouillons de
 * session : tenu en mémoire, écrit peu après le dernier changement, aussitôt si la page est cachée ou quittée et avant
 * la fermeture (`flushBeforeExit`) ; oublié, il s'efface tout de suite. C'est du travail, pas un réglage : « Réglages
 * d'usine » le garde (`KEY_CLASSES`). Rien n'est écrit tant que rien ne change ici : Planifier ouvert vide dans un second
 * onglet n'efface pas l'itinéraire du premier.
 */

/** Clé de l'appareil de l'itinéraire en cours ; `null` y est rangé quand il est oublié. */
export const ROUTE_DRAFT_KEY = STORAGE_KEYS.itineraireEnCours;

export interface RouteDraftStore {
  /** Itinéraire en cours, `null` sans itinéraire gardé. */
  get(): RouteDraft | null;
  /** Garde l'itinéraire en cours ; `null` l'oublie. */
  set(draft: RouteDraft | null): void;
  /** Écrit tout de suite ce qui a changé depuis la dernière écriture. */
  flush(): void;
}

export const createRouteDraftStore = (
  store: Pick<JsonStore, 'read' | 'write'>,
  schedule: DraftScheduler = delayedBy(DRAFT_WRITE_DELAY_MS),
): RouteDraftStore => {
  /** `undefined` : pas encore lu. */
  let held: RouteDraft | null | undefined;
  /** Écriture programmée, à annuler si elle se fait avant ; `null` : rien à écrire. */
  let cancel: (() => void) | null = null;

  const get = (): RouteDraft | null => {
    if (held === undefined) held = parseRouteDraft(store.read<unknown>(ROUTE_DRAFT_KEY));
    return held;
  };
  const write = (): void => {
    cancel = null;
    const draft = get();
    store.write(ROUTE_DRAFT_KEY, draft && routeDraftDocument(draft));
  };
  const flush = (): void => {
    if (!cancel) return;
    cancel();
    write();
  };
  return {
    get,
    set: (draft) => {
      if (sameRouteDraft(get(), draft)) return;
      held = draft;
      cancel?.();
      cancel = schedule(write);
      if (draft === null) flush();
    },
    flush,
  };
};

const createAppRouteDraftStore = (): RouteDraftStore => {
  const store = createRouteDraftStore(jsonStore);
  onPageHidden(() => store.flush());
  return store;
};

/** Magasin de l'appareil. */
export const routeDraftStore: RouteDraftStore = createAppRouteDraftStore();
