import { readMarkerSync } from './syncBase';

/**
 * Guet du marqueur de la mémoire : l'ordinateur qui a changé les sessions du téléphone par une synchronisation pose
 * l'instant dans son marqueur (`markerTextWithSync`). L'application relit ce seul petit fichier au retour au premier
 * plan, et à rythme lent tant qu'elle reste à l'écran (`pollWhileVisible`), et relit sa mémoire (`refreshLibrary`)
 * quand l'instant a changé depuis sa dernière lecture, une fois.
 *
 * - La première lecture d'un dossier ne fait que se retenir : son ouverture vient de tout lire.
 * - Un marqueur sans instant, ou qui ne se lit pas, ne dit rien : l'instant retenu reste le même.
 * - Deux retours rapprochés ne lisent pas deux fois en même temps.
 */
export interface SyncMarkerWatch {
  /** Retient l'instant que porte le marqueur de ce dossier (`folderKey`), lu à l'ouverture ou à une relecture voulue. */
  note(folderKey: string, markerText: string | null): void;
  /** Relit le marqueur ; rend vrai si la relecture de la mémoire a été lancée. */
  check(folderKey: string, read: () => Promise<string | null>): Promise<boolean>;
}

/**
 * Rythme de relecture du marqueur tant que l'application est à l'écran : par le câble, le téléphone reste souvent
 * posé, l'application ouverte, pendant toute la synchronisation, sans repasser par l'arrière-plan. Assez lent pour
 * qu'une lecture d'un seul petit fichier ne coûte rien, assez court pour que la liste suive peu après la fin.
 */
export const SYNC_MARKER_POLL_MS = 25_000;

/** Ce que la relecture lente sait de la page : visible ou non, et le signal d'un changement. */
export interface VisibilitySource {
  visible(): boolean;
  /** Abonne au changement de visibilité ; rend de quoi se désabonner. */
  subscribe(listener: () => void): () => void;
}

/**
 * Lance `check` toutes les `periodMs` tant que la page est visible : une seule minuterie à la fois, aucune page
 * cachée. Rend l'arrêt (minuterie et abonnement). Une lecture qui échoue n'arrête rien : le tour suivant réessaie.
 */
export const pollWhileVisible = (check: () => void, source: VisibilitySource, periodMs = SYNC_MARKER_POLL_MS): (() => void) => {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = (): void => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };
  const follow = (): void => {
    if (!source.visible()) stop();
    else if (timer === null) timer = setInterval(check, periodMs);
  };
  const unsubscribe = source.subscribe(follow);
  follow();
  return () => {
    unsubscribe();
    stop();
  };
};

export const createSyncMarkerWatch = (refresh: () => Promise<void>): SyncMarkerWatch => {
  let seen: { key: string; synchro: number | null } | null = null;
  let checking = false;
  return {
    note: (key, text) => {
      const synchro = readMarkerSync(text);
      if (seen?.key === key && synchro === null) return;
      seen = { key, synchro };
    },
    check: async (key, read) => {
      if (checking) return false;
      checking = true;
      try {
        const synchro = readMarkerSync(await read());
        const before = seen;
        if (before?.key !== key) {
          seen = { key, synchro };
          return false;
        }
        if (synchro === null || synchro === before.synchro) return false;
        seen = { key, synchro };
        void refresh().catch(() => undefined);
        return true;
      } catch {
        return false;
      } finally {
        checking = false;
      }
    },
  };
};

/**
 * Relecture rapprochée du marqueur pendant et juste après un échange avec l'ordinateur par le Wi-Fi (lot 269) : le
 * marqueur est la dernière écriture d'une synchronisation, et la relecture lente (`SYNC_MARKER_POLL_MS`) laissait
 * jusqu'à 25 s, plus la relecture de la mémoire, entre la fin et la liste à jour. Tant qu'une demande de l'ordinateur
 * a été entendue depuis moins de `EXCHANGE_FOLLOW_MS`, le marqueur est relu toutes les `EXCHANGE_FOLLOW_POLL_MS` ;
 * ensuite, plus rien que la relecture lente. Hors d'une synchronisation, rien de plus n'est lu.
 */
export const EXCHANGE_FOLLOW_POLL_MS = 2_000;

/**
 * Durée de la relecture rapprochée après la dernière demande entendue. Le greffon n'annonce les demandes qu'une fois
 * par seconde au plus, et l'ordinateur peut se taire quelques secondes entre deux passes (calcul, question) : la
 * fenêtre couvre la dernière écriture, même tue.
 */
export const EXCHANGE_FOLLOW_MS = 20_000;

/** La relecture rapprochée : `exchanged` à chaque demande entendue (son heure), `stop` pour tout arrêter. */
export interface ExchangeFollower {
  /** Une demande de l'ordinateur, à l'heure `atMs` ; `null` (aucune demande connue) ou la même heure qu'avant : rien. */
  exchanged(atMs: number | null): void;
  stop(): void;
}

/**
 * Relit `check` toutes les `pollMs` jusqu'à `forMs` après la dernière demande entendue ; une seule minuterie à la
 * fois. `now` : l'horloge, remplaçable pour les essais.
 */
export const followExchanges = (
  check: () => void,
  { pollMs = EXCHANGE_FOLLOW_POLL_MS, forMs = EXCHANGE_FOLLOW_MS, now = Date.now }: { pollMs?: number; forMs?: number; now?: () => number } = {},
): ExchangeFollower => {
  let last: number | null = null;
  let until = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = (): void => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };
  return {
    exchanged: (atMs) => {
      if (atMs === null || atMs === last) return;
      last = atMs;
      until = now() + forMs;
      if (timer !== null) return;
      timer = setInterval(() => {
        check();
        if (now() >= until) stop();
      }, pollMs);
    },
    stop,
  };
};
