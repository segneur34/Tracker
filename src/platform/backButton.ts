import { isNativeApp } from './runtime';

/** Renvoie à la page au-dessus ; faux s'il n'y en a pas (Profil, la page de base). Posé par le cadre des pages, qui a le routeur. */
let backNavigator: (() => boolean) | null = null;

/** Vues posées par-dessus la page (carte en plein écran…), la dernière ouverte en fin : le retour les ferme d'abord. */
const backLayers: Array<() => void> = [];

/** Pose la fonction qui renvoie à la page au-dessus ; la fonction rendue la retire. */
export const setBackNavigator = (fn: () => boolean): (() => void) => {
  backNavigator = fn;
  return () => {
    if (backNavigator === fn) backNavigator = null;
  };
};

/**
 * Pose une vue par-dessus la page, que le retour referme par `close` au lieu
 * de quitter la page ; la fonction rendue la retire (vue fermée autrement).
 */
export const pushBackLayer = (close: () => void): (() => void) => {
  const layer = () => close();
  backLayers.push(layer);
  return () => {
    const at = backLayers.lastIndexOf(layer);
    if (at >= 0) backLayers.splice(at, 1);
  };
};

/**
 * Demande à la vue du dessus de se fermer (Échap), et à elle seule ; faux s'il n'y en a pas. Elle quitte la pile en se
 * fermant : une vue qui refuse (suppression en cours) y reste.
 */
export const closeTopLayer = (): boolean => {
  const layer = backLayers.at(-1);
  layer?.();
  return layer !== undefined;
};

/** Ce qu'a fait un retour : vue fermée, page retenue (brouillon), page au-dessus, ou rien (Profil, la page de base). */
export type BackOutcome = 'layer' | 'held' | 'page' | 'none';

/**
 * Un retour : la vue du dessus se ferme d'abord, sans demander pour le
 * brouillon (on reste sur la page) ; sinon `canLeave` peut retenir sur la
 * page, puis on remonte à la page au-dessus. Une page qui retient peut faire
 * partir plus tard, par le `resume` que `canLeave` reçoit : même destination, et
 * `onNone` s'il n'y a pas de page au-dessus, comme tout de suite.
 */
export const dispatchBack = (
  canLeave: (resume: () => void) => boolean = () => true,
  onNone: () => void = () => undefined,
): BackOutcome => {
  const layer = backLayers.pop();
  if (layer) {
    layer();
    return 'layer';
  }
  const goUp = (): BackOutcome => {
    if (backNavigator?.()) return 'page';
    onNone();
    return 'none';
  };
  return canLeave(goUp) ? goUp() : 'held';
};

/**
 * Attente maximale des écritures avant de fermer l'application par la touche retour (lot 232) : un disque qui ne
 * répond plus ne retient pas l'utilisateur au-delà. Les écritures d'une fiche tiennent en quelques centaines de
 * millisecondes.
 */
export const EXIT_FLUSH_MAX_MS = 3000;

/** Fermeture en cours (`exitAfter`) : une seconde touche retour pendant l'attente ne la double pas. */
let exiting = false;

/**
 * Ferme l'application par `exit`, après `beforeExit` (écritures en attente vidées), au plus `maxMs` d'attente ; une
 * tâche en échec n'empêche pas de fermer. Un second appel pendant l'attente est ignoré.
 */
export const exitAfter = async (
  beforeExit: (() => Promise<void>) | undefined,
  exit: () => unknown,
  maxMs: number = EXIT_FLUSH_MAX_MS,
): Promise<void> => {
  if (exiting) return;
  exiting = true;
  try {
    if (beforeExit) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const ceiling = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, maxMs);
      });
      await Promise.race([beforeExit().catch(() => undefined), ceiling]);
      clearTimeout(timer);
    }
    await exit();
  } finally {
    exiting = false;
  }
};

/**
 * Touche retour d'Android, et geste du bord de l'écran : elle ferme la vue
 * posée par-dessus la page (`pushBackLayer`), sinon renvoie à la page
 * au-dessus (`core/parentPage.ts`), pas à la page vue juste avant. Au
 * Profil (la page de base), elle fermerait l'activité, donc la WebView : un enregistrement en
 * cours perdrait alors ses positions, même si le service GPS continue de
 * tourner. Tant que `keepAlive` répond vrai, l'application passe en
 * arrière-plan au lieu de se fermer ; sinon elle se ferme après `beforeExit`
 * (écritures en attente), attendue au plus `EXIT_FLUSH_MAX_MS`. `canLeave` peut
 * retenir l'utilisateur sur la page (modifications non enregistrées). Dans le
 * navigateur, en développement, `window.trackerBack()` fait le même retour (banc).
 */
export const installBackButton = async (
  keepAlive: () => boolean,
  canLeave: (resume: () => void) => boolean = () => true,
  beforeExit?: () => Promise<void>,
): Promise<void> => {
  if (!isNativeApp()) {
    if (import.meta.env.DEV) (window as Window & { trackerBack?: () => BackOutcome }).trackerBack = () => dispatchBack(canLeave);
    return;
  }
  const { App } = await import('@capacitor/app');
  const quit = () => {
    if (keepAlive()) void App.minimizeApp();
    else void exitAfter(beforeExit, () => App.exitApp());
  };
  await App.addListener('backButton', () => {
    dispatchBack(canLeave, quit);
  });
};
