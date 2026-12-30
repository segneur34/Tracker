import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Activity } from '../core/activities';
import {
  closeAllTabs, gearTabToOpen, openAllTabs, generalOpenAfterAdvanced, initialTabsState, maskAdvancedTabs, maskHiddenTabs, panelNeedsScroll, shownTabs,
  tabAnchorId, tabsStateFor, toggleTabFromTile,
  type AnalysisTab, type AnalysisTabsState,
} from '../core/analysisTabs';
import { useResetChartHover } from './useChartHover';
import { useRequestedTab } from './useLibraryNavigation';
import { useMapHighlight, type HighlightKeys } from './useMapHighlight';
import { effectiveTabChoices } from './useSportSettings';

export interface AnalysisTabsInput<K extends string> {
  /** Onglets du module, dans l'ordre de sa barre ; ils peuvent changer avec l'activité (course et vélo). */
  tabs: readonly AnalysisTab<K>[];
  /** Onglets ouverts à chaque ouverture (`tabDefaults`) : une constante du module. */
  defaults: Record<K, boolean>;
  activity: Activity;
  /** Trace affichée : une autre session s'ouvre sur « général », et le point survolé s'efface. */
  sessionKey: string | null;
}

/**
 * Onglets d'un module d'analyse, les mêmes pour les quatre : sections ouvertes
 * en mémoire vive, rendues aux défauts (« général » seul, « avancé » fermé) à
 * chaque ouverture d'une analyse et à chaque autre session (05/11,
 * `tabsStateFor`), sauf l'ouverture qui suit « Finir » quand l'activité a du
 * matériel : son onglet seul, « avancé » déplié (lot 220, `useRequestedTab`) ;
 * celles cachées par l'activité dans Réglages fermées (`maskHiddenTabs`), celles de la rangée « avancé » repliées tant qu'elle est
 * fermée (`maskAdvancedTabs`) ; la surbrillance unique de la carte, rattachée
 * aux onglets ouverts (`useMapHighlight`) ; le point survolé des graphes effacé
 * à chaque session (`useResetChartHover`).
 * `T` donne le type des clés de surbrillance d'un onglet (`zones` : une zone de pente).
 */
export const useAnalysisTabs = <K extends string, T extends HighlightKeys<K> = Record<never, never>>({ tabs, defaults, activity, sessionKey }: AnalysisTabsInput<K>) => {
  // Onglets de l'activité : ceux cachés dans Réglages sont fermés, même laissés ouverts.
  const tabChoices = useMemo(() => effectiveTabChoices(activity), [activity]);
  // Ouverture qui suit « Finir » (lot 220) : l'onglet du matériel seul, « avancé » déplié, s'il est montré.
  const requested = useRequestedTab();
  const openOn = requested === 'gear' ? gearTabToOpen(tabs, tabChoices) : null;
  const [stored, setStored] = useState<AnalysisTabsState<K>>(() => initialTabsState(defaults, sessionKey, openOn));
  // Une autre session est reconnue dès le rendu où sa clé change : « général » seul, sans monter d'abord les
  // panneaux de l'ancienne ; l'état rangé suit au premier geste (`change`).
  const state = tabsStateFor(stored, defaults, sessionKey, openOn);
  /** Modifie l'état de la trace affichée (celui d'une autre trace repart des défauts). */
  const change = useCallback(
    (next: (current: AnalysisTabsState<K>) => AnalysisTabsState<K>) => setStored((current) => next(tabsStateFor(current, defaults, sessionKey, openOn))),
    // `defaults` est une constante de module chez tous les appelants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionKey, openOn]
  );
  /** Panneau où défiler après l'ouverture par la barre ou par une tuile : un objet neuf à chaque ouverture ; tout autre geste sur les onglets l'abandonne. */
  const [scrollTarget, setScrollTarget] = useState<{ key: K } | null>(null);
  /** Bascule l'onglet, sans défiler : le titre des panneaux ; la barre passe par `toggle`. */
  const flip = useCallback((key: K) => {
    setScrollTarget(null);
    change((s) => ({ ...s, open: { ...s.open, [key]: !s.open[key] } }));
  }, [change]);
  /** Ouvrir ou fermer des clés données, sans les basculer. */
  const set = useCallback((patch: Partial<Record<K, boolean>>) => change((s) => ({ ...s, open: { ...s.open, ...patch } })), [change]);
  /** « tout fermer » : chaque onglet fermé, « général » compris ; « avancé » reste comme il est. */
  const closeAll = useCallback(() => {
    setScrollTarget(null);
    change((s) => ({ ...s, open: closeAllTabs(s.open) }));
  }, [change]);

  /** « tout ouvrir » : tous les onglets montrés ouverts, « général » compris, d'un coup, et « avancé » déplié s'il en porte un. */
  const openAll = useCallback(() => {
    setScrollTarget(null);
    change((s) => openAllTabs(s, tabs, shownTabs(tabs, tabChoices).map((tab) => tab.key)));
  }, [change, tabs, tabChoices]);

  /** Rangée « avancé » : l'ouvrir ferme « général », la refermer le rouvre ; refermée, ses onglets et leurs panneaux se replient, gardés pour sa réouverture. */
  const toggleAdvanced = useCallback(() => {
    setScrollTarget(null);
    change((s) => ({ ...s, advanced: !s.advanced, open: { ...s.open, general: generalOpenAfterAdvanced(!s.advanced) } }));
  }, [change]);
  const advanced = useMemo(() => ({ open: state.advanced, toggle: toggleAdvanced }), [state.advanced, toggleAdvanced]);
  const open = useMemo(
    () => maskAdvancedTabs(maskHiddenTabs(state.open, tabs, tabChoices), tabs, state.advanced),
    [state.open, tabs, tabChoices, state.advanced]
  );
  /** Une seule surbrillance sur la carte, effacée quand son onglet se ferme. */
  const highlight = useMapHighlight<K, T>(open);
  // Point survolé hors de l'état du module (`useChartHover`) : effacé à chaque session et au démontage.
  useResetChartHover(sessionKey);

  /** Rappel stable qui ouvre ou ferme l'onglet `key` : un par clé des défauts, gardé tant que `flip` ne change pas. */
  const toggleOf = useMemo(() => {
    const byKey = Object.fromEntries((Object.keys(defaults) as K[]).map((key) => [key, () => flip(key)])) as Record<K, () => void>;
    return (key: K): (() => void) => byKey[key];
  }, [flip, defaults]);

  /** Onglets montrés par l'activité, dans l'ordre de la barre, puis ceux que `keep` garde (données de la session). */
  const shown = useCallback(
    (keep?: (tab: AnalysisTab<K>) => boolean) => {
      const list = shownTabs(tabs, tabChoices);
      return keep ? list.filter(keep) : list;
    },
    [tabs, tabChoices]
  );

  /** Onglet touché dans la barre (lot 382) : ouvert, la page défile jusqu'à son panneau ; refermé, elle ne bouge pas. */
  const toggle = useCallback((key: K) => {
    const opening = !open[key];
    flip(key);
    if (opening) setScrollTarget({ key });
  }, [flip, open]);
  /**
   * Tuile de « général » touchée (lot 234, `toggleTabFromTile`) : son onglet fermé s'ouvre en plus de « général »
   * (« avancé » se déplie s'il y est rangé), puis la page défile jusqu'à son panneau s'il n'est pas à l'écran ;
   * ouvert, il se referme, seul, sans défiler (ce qu'il montrait sur la carte s'efface, `useMapHighlight`).
   */
  const toggleFromGeneral = useCallback((key: K) => {
    const opening = !open[key];
    change((s) => toggleTabFromTile(s, tabs, key));
    setScrollTarget(opening ? { key } : null);
  }, [change, tabs, open]);
  /** Faux dès que l'onglet visé n'est plus ouvert (autre session) : le suivi s'arrête. */
  const targetOpen = scrollTarget !== null && open[scrollTarget.key];
  useEffect(() => {
    if (scrollTarget === null || !targetOpen) return undefined;
    // Deux images plus tard : le panneau est monté, et les panneaux d'ordinateur ont été remontés à leur place
    // (`usePanelPacking`, après un `ResizeObserver`) ; un défilement plus tôt viserait l'ancienne position.
    let second = 0;
    let stop: (() => void) | undefined;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        stop = followTabPanel(scrollTarget.key);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      stop?.();
    };
  }, [scrollTarget, targetOpen]);

  return { open, toggle, toggleOf, set, closeAll, openAll, toggleFromGeneral, tabChoices, advanced, shown, highlight };
};

/** Barre « Non enregistré » d'une session en brouillon, collée en haut de la page (`SessionSaveBar`). */
const STUCK_SAVE_BAR_SELECTOR = '.ui-savebar--dirty';
/** Barre du bas du téléphone, collée (`AppShell.css`) ; cachée sur ordinateur, en rail à gauche sur téléphone tourné. */
const STUCK_TAB_BAR_SELECTOR = '.shell-tabbar';

/** Durée pendant laquelle le panneau amené à l'écran est suivi : il peut grandir, ou bouger, après son montage. */
const FOLLOW_PANEL_MS = 1500;
/** Gestes de l'utilisateur qui arrêtent ce suivi : la page est alors à lui. */
const USER_GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Amène le haut du panneau de l'onglet sous ce qui colle en haut : sa marge de défilement (barre du haut et
 * bandeaux, `analysisMobile.css`) et la barre « Non enregistré » quand elle est là ; rien s'il est déjà à l'écran,
 * au-dessus de la barre du bas. Le panneau est suivi un court instant : déplacé, ou la page allongée après un
 * défilement (arrêté faute de hauteur), il est visé à nouveau. Rend l'abandon : le suivi cesse et le défilement
 * en cours s'arrête (onglet refermé, ou un autre ouvert).
 */
const followTabPanel = (key: string): (() => void) | undefined => {
  const panel = document.getElementById(tabAnchorId(key));
  if (!panel) return undefined;
  /** Place du panneau dans la page et hauteur de la page au dernier défilement lancé ; `null` : aucun. */
  let aimed: { top: number; pageH: number } | null = null;
  let scrolledAt = 0;
  const aim = () => {
    const saveBar = document.querySelector<HTMLElement>(STUCK_SAVE_BAR_SELECTOR);
    const topInset = (parseFloat(getComputedStyle(panel).scrollMarginTop) || 0) + (saveBar?.offsetHeight ?? 0);
    // Barre du bas comptée seulement couchée en bas de l'écran : en rail à gauche (téléphone tourné), elle ne cache rien dessous.
    const bar = document.querySelector<HTMLElement>(STUCK_TAB_BAR_SELECTOR)?.getBoundingClientRect();
    const bottomInset = bar && bar.width > bar.height ? Math.max(0, window.innerHeight - bar.top) : 0;
    const { top } = panel.getBoundingClientRect();
    const place = { top: top + window.scrollY, pageH: document.documentElement.scrollHeight };
    if (aimed === null) {
      if (!panelNeedsScroll(top, topInset, window.innerHeight, bottomInset)) return;
    } else if (Math.abs(place.top - aimed.top) < 1 && place.pageH === aimed.pageH) return;
    aimed = place;
    scrolledAt = performance.now();
    window.scrollBy({ top: top - topInset, behavior: 'smooth' });
  };
  aim();
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(aim);
  resize?.observe(panel);
  resize?.observe(document.body);
  let timer = 0;
  const release = () => {
    resize?.disconnect();
    window.clearTimeout(timer);
    for (const type of USER_GESTURES) window.removeEventListener(type, release, true);
  };
  timer = window.setTimeout(release, FOLLOW_PANEL_MS);
  for (const type of USER_GESTURES) window.addEventListener(type, release, { capture: true, passive: true });
  return () => {
    release();
    if (aimed !== null && performance.now() - scrolledAt < FOLLOW_PANEL_MS) window.scrollTo({ top: window.scrollY, behavior: 'instant' });
  };
};
