import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { isNativeApp } from '../platform/runtime';
import { askThen } from './confirmDialog';

/**
 * Avertissement avant de quitter une page qui a des modifications non
 * enregistrées (le brouillon d'une session, `useSessionDraft`).
 *
 * Le routeur de l'application (`BrowserRouter`) ne sait pas bloquer une
 * navigation. On intercepte donc, en amont de React, les clics sur les liens
 * internes (barre de navigation, retour de l'en-tête), la touche retour
 * d'Android (`installBackButton`), la fermeture ou le rechargement de
 * l'onglet, et le retour arrière du navigateur (`createHistoryGuard`).
 *
 * Deux façons de demander : la fenêtre de confirmation commune (`message`, partir ou rester, `confirmDialog.ts`,
 * lot 332) ; ou une fenêtre de la page (`ask`, garder, supprimer ou rester). Les deux répondent plus tard : le départ
 * est d'abord retenu, puis rejoué si l'on choisit de partir. Une page à fenêtre garde son travail d'elle-même : la fermeture et le rechargement
 * de l'onglet n'y demandent rien.
 */

/** Les deux départs qu'une fenêtre propose ; n'en appeler aucun, c'est rester sur la page. */
export interface LeaveChoice {
  /** Partir en gardant le travail en cours. */
  keep: () => void;
  /** Partir en l'abandonnant (`discard` de l'avertissement). */
  discard: () => void;
}

interface LeaveQuestion {
  message: string;
  /** Appelé si l'utilisateur accepte de partir : le brouillon est abandonné. */
  discard: () => void;
}

interface LeaveWindow {
  /** Ouvre la fenêtre de la page ; un nouveau départ demandé pendant qu'elle est ouverte remplace le précédent. */
  ask: (choice: LeaveChoice) => void;
  /** Appelé si l'utilisateur part en abandonnant son travail. */
  discard: () => void;
}

export type LeaveWarning = LeaveQuestion | LeaveWindow;

/**
 * Avertissements en place et réponse à un départ ; `confirm` fait `onYes` si l'on accepte, plus tard (injectée pour le
 * test). Une page peut en poser plusieurs (le nom en cours de saisie et le brouillon de la session, L5-3) : chacun pose
 * sa question, le dernier posé d'abord, et rien n'est abandonné avant que toutes soient acceptées.
 */
export const createLeaveDesk = (confirm: (message: string, onYes: () => void) => void) => {
  let pile: LeaveWarning[] = [];

  /**
   * Pose la question suivante, `accepted` étant déjà acceptées (vrai : à abandonner) ; sans plus rien à demander, lève
   * tout et rend vrai. Un avertissement changé pendant que la fenêtre était ouverte est un autre : il redemande.
   */
  const askNext = (accepted: ReadonlyMap<LeaveWarning, boolean>, go: () => void): boolean => {
    const warning = pile.filter((w) => !accepted.has(w)).pop();
    if (warning === undefined) {
      const lost = pile.filter((w) => accepted.get(w) === true);
      pile = [];
      lost.forEach((w) => w.discard());
      return true;
    }
    const answered = (lose: boolean) => () => {
      if (askNext(new Map([...accepted, [warning, lose]]), go)) go();
    };
    if ('ask' in warning) warning.ask({ keep: answered(false), discard: answered(true) });
    else confirm(warning.message, answered(true));
    return false;
  };

  /**
   * Vrai si l'on peut partir tout de suite : rien en attente. Faux : on reste, une fenêtre est ouverte ; `go` fera le
   * départ retenu une fois qu'elle l'aura choisi, les avertissements déjà levés.
   */
  const canLeave = (go: () => void): boolean => askNext(new Map(), go);

  return {
    canLeave,
    /** Fait `go` si l'on peut partir : tout de suite, ou une fois la fenêtre répondue. */
    leave: (go: () => void): void => {
      if (canLeave(go)) go();
    },
    /** Avertissement qui demandera le premier ; `null` sans aucun. */
    current: (): LeaveWarning | null => pile[pile.length - 1] ?? null,
    /** Vrai si un des avertissements en place répond à `test`. */
    some: (test: (warning: LeaveWarning) => boolean): boolean => pile.some(test),
    /** Ajoute un avertissement ; ceux des autres pièces de la page restent. */
    set: (warning: LeaveWarning): void => {
      pile = [...pile, warning];
    },
    /** Lève tous les avertissements, ou seulement `own` s'il est encore en place. */
    clear: (own?: LeaveWarning): void => {
      pile = own === undefined ? [] : pile.filter((w) => w !== own);
    },
  };
};

const desk = createLeaveDesk(askThen);

/** Vrai si fermer ou recharger perdrait un travail en cours. Une page à fenêtre garde le sien : elle ne compte pas. */
export const hasUnsavedWork = (): boolean => desk.some((warning) => 'message' in warning);

/**
 * Départ voulu par un bouton (session reçue, bibliothèque, autre module) : `go` part tout de suite s'il n'y a rien à
 * demander, après la réponse sinon, et jamais si l'on reste.
 */
export const askToLeave = (go: () => void): void => desk.leave(go);

/**
 * Pour la touche retour d'Android, qui ne fait pas sortir du champ où l'on tape : un champ écrit en le quittant
 * (borne de couleur, seuil, allure) l'est d'abord, sinon sa valeur partirait avec la page sans question. `flushSync` : le
 * brouillon et son avertissement sont en place avant la question. `resume` : le retour, rejoué si une fenêtre l'a retenu.
 */
export const confirmLeaveByBack = (resume: () => void): boolean => {
  const field = document.activeElement;
  if (field instanceof HTMLElement) flushSync(() => field.blur());
  return desk.canLeave(resume);
};

/** Ce que la garde de l'historique demande au navigateur (injecté pour le test). */
export interface HistoryPort {
  /** Empile une entrée « garde » sur l'adresse courante (même état de routeur, marque en plus). */
  pushGuard: () => void;
  /** Recule d'une entrée. */
  back: () => void;
  /** L'entrée courante est-elle une garde ? */
  onGuard: () => boolean;
  /** Adresse courante. */
  href: () => string;
}

/**
 * Retour arrière du navigateur : tant qu'un avertissement est posé, une entrée
 * « garde » est empilée sur la même adresse. Le retour la dépile (le routeur
 * ne bouge pas, l'adresse est la même) : `popstate` demande alors confirmation.
 * Retenu par une fenêtre, la garde est remise et l'on reste ; accepté, le départ
 * donné à `canLeave` la retire puis recule d'une entrée (le brouillon est déjà
 * abandonné). Sans rien à demander, on recule aussitôt d'une entrée de plus. Levée autrement
 * (Enregistrer, Annuler), la garde est retirée si elle est en tête ; une garde
 * restée dessous (départ par un lien) est traversée sans bruit quand on y revient.
 */
export const createHistoryGuard = (port: HistoryPort, canLeave: (go: () => void) => boolean) => {
  /** Adresse où la garde est posée ; `null` si aucune. */
  let armedAt: string | null = null;
  /** Retours que nous avons demandés et dont le `popstate` n'est pas encore arrivé. */
  let pending = 0;
  /** À faire une fois la garde retirée. */
  let afterRemoval: (() => void) | null = null;

  /** Retire la garde si elle est en tête, puis fait `then` : aussitôt s'il n'y avait rien à retirer. */
  const disarm = (then?: () => void): void => {
    const removes = armedAt !== null && port.onGuard();
    armedAt = null;
    if (removes) {
      pending += 1;
      afterRemoval = then ?? null;
      port.back();
    } else {
      then?.();
    }
  };

  return {
    /** Pose la garde (une seule à la fois). */
    arm: (): void => {
      if (armedAt !== null) return;
      armedAt = port.href();
      if (!port.onGuard()) port.pushGuard();
    },
    disarm,
    /** À appeler sur chaque `popstate`. */
    popstate: (): void => {
      if (pending > 0) {
        pending -= 1;
        // Garde reposée pendant que son retrait était en route : la remettre.
        if (armedAt !== null && !port.onGuard()) port.pushGuard();
        const then = afterRemoval;
        afterRemoval = null;
        then?.();
        return;
      }
      if (armedAt !== null && port.href() === armedAt) {
        if (port.onGuard()) return;
        if (!canLeave(() => disarm(port.back))) {
          port.pushGuard();
          return;
        }
        armedAt = null;
        port.back();
        return;
      }
      // Une garde périmée (restée sous la page quittée par un lien) : on la traverse.
      armedAt = null;
      if (port.onGuard()) port.back();
    },
  };
};

const GUARD_KEY = 'leaveGuard';

const browserHistory: HistoryPort = {
  pushGuard: () => {
    const state: unknown = window.history.state;
    const base = typeof state === 'object' && state !== null ? state : {};
    window.history.pushState({ ...base, [GUARD_KEY]: true }, '', window.location.href);
  },
  back: () => window.history.back(),
  onGuard: () => {
    const state: unknown = window.history.state;
    return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[GUARD_KEY] === true;
  },
  href: () => window.location.href,
};

// Dans l'application Android, le retour passe par `installBackButton`, jamais par l'historique : pas de garde.
const historyGuard = createHistoryGuard(browserHistory, desk.canLeave);

/** Lien vers une autre page de l'application, ouvert dans le même onglet. */
const internalLink = (target: EventTarget | null): HTMLAnchorElement | null => {
  const link = target instanceof Element ? target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.origin !== window.location.origin) {
    return null;
  }
  const here = window.location.pathname + window.location.search;
  return link.pathname + link.search === here ? null : link;
};

/**
 * À appeler une fois, au démarrage. `busy` : un import en cours retient aussi la fermeture et le rechargement de
 * l'onglet (lot 341), avec la question du navigateur ; le programme Windows pose la sienne (`onDesktopClose`).
 */
export const installLeaveGuard = (busy: () => boolean = () => false): void => {
  document.addEventListener(
    'click',
    (event) => {
      const warning = desk.current();
      const link = warning === null ? null : internalLink(event.target);
      if (warning === null || !link) return;
      // Ouvert dans un autre onglet, le lien ne quitte pas la page ; rejoué, il y perdrait sa touche.
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      // Le lien rejoué passe ici de nouveau, l'avertissement levé : il suit son cours, par le routeur.
      if (!desk.canLeave(() => link.click())) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );
  window.addEventListener('beforeunload', (event) => {
    if (hasUnsavedWork() || busy()) event.preventDefault();
  });
  if (!isNativeApp()) window.addEventListener('popstate', historyGuard.popstate);
};

/**
 * Retire la garde de l'historique si plus rien n'est à garder. Différé d'un
 * tour : un départ par un lien navigue juste après la confirmation (la garde
 * n'est alors plus en tête, rien à reculer), et un avertissement reposé tout de
 * suite (message changé) garde la sienne.
 */
const releaseHistory = (): void => {
  if (isNativeApp()) return;
  setTimeout(() => {
    if (desk.current() === null) historyGuard.disarm();
  }, 0);
};

/**
 * Départ choisi sur la page même (« Enregistrer », « Ne pas enregistrer ») : l'avertissement est levé, et sa garde
 * retirée avant `go`, qui peut alors remplacer la page dans l'historique sans la laisser dessous.
 */
export const leaveWithoutAsking = (go: () => void): void => {
  desk.clear();
  if (isNativeApp()) go();
  else historyGuard.disarm(go);
};

/**
 * Départ voulu par un bouton, où `go` remplace la page (session changée de module, L5-4) : la question d'abord, puis la
 * garde retirée. Sans cela, `go` ne remplacerait que la garde, et « précédent » rouvrirait la page quittée.
 */
export const askToReplacePage = (go: () => void): void => askToLeave(() => leaveWithoutAsking(go));

/**
 * Pose l'avertissement tant que `warning` n'est pas `null` et que la page est affichée. `message` et `ask` doivent
 * rester stables d'un rendu à l'autre ; `discard` est lu au moment du départ, dans l'état du dernier rendu.
 */
export const useLeaveWarning = (warning: LeaveWarning | null): void => {
  const discard = useRef(warning?.discard);
  useEffect(() => {
    discard.current = warning?.discard;
  });
  const message = warning !== null && 'message' in warning ? warning.message : null;
  const ask = warning !== null && 'ask' in warning ? warning.ask : null;
  useEffect(() => {
    if (message === null && ask === null) return;
    const lose = () => discard.current?.();
    const own: LeaveWarning = ask !== null ? { ask, discard: lose } : { message: message ?? '', discard: lose };
    desk.set(own);
    if (!isNativeApp()) historyGuard.arm();
    return () => {
      // L'avertissement peut déjà être levé (départ accepté) : la garde, elle, se retire quand même.
      desk.clear(own);
      releaseHistory();
    };
  }, [message, ask]);
};
