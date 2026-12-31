import { useEffect, useState } from 'react';

/**
 * Disposition téléphone : moins de 768 px de large, ou un écran tactile de moins de 500 px de haut (téléphone
 * tourné, 834 × 375 pour celui de l'utilisateur) ; une fenêtre d'ordinateur basse reste un ordinateur (pointeur
 * fin). Recopiée telle quelle dans chaque `@media` de la rupture (`AppShell.css`, `pages/analysisMobile.css`…),
 * l'ordinateur prenant `WIDE_QUERY`, son contraire : `mediaQueries.test.ts` y veille.
 */
export const NARROW_QUERY = '(max-width: 767.98px), (max-height: 499.98px) and (pointer: coarse)';

/**
 * Disposition ordinateur : le contraire exact de `NARROW_QUERY` (un pointeur est `fine`, `coarse` ou `none` ; ce
 * dernier, téléviseur ou certaines WebView, compte comme un ordinateur), sans le `not` des requêtes de niveau 4.
 */
export const WIDE_QUERY = '(min-width: 768px) and (min-height: 500px), (min-width: 768px) and (pointer: fine), (min-width: 768px) and (pointer: none)';

/** Téléphone tourné : rail de navigation à gauche, carte sur un côté (lot 5 b des demandes du 23/10). */
export const PHONE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 499.98px) and (pointer: coarse)';

/**
 * Les autres ruptures d'écran de l'application, nommées ici pour que `mediaQueries.test.ts` les connaisse toutes :
 * un `@media` de CSS qui n'est ni la rupture téléphone, ni le téléphone tourné, ni l'une de celles-ci échoue au test.
 * Chaque valeur est recopiée telle quelle dans le CSS qui la lit.
 */
export const SCREEN_BREAKPOINTS = {
  /** Cases de la barre du bas sans libellé, icônes seules (`AppShell.css`) ; nom de la carte du Profil plus serré (`OutingsMapTile.css`). */
  iconTabs: '(max-width: 339.98px)',
  /** Profil : anneau, légende et en-tête empilés (`ProfilePage.css`, `ProfileRoot.css`, `ProfileAvatar.css`). */
  profileStacked: '(max-width: 599px)',
  /** Profil, au-delà de l'empilement : coin peint de la bande agrandi (`WelcomeBanner.css`). */
  profileWide: '(min-width: 600px)',
  /** Profil : très petit écran (`ProfilePage.css`). */
  profileTiny: '(max-width: 359px)',
  /** Analyses, très petit écran : cadres du surf resserrés, une vague ou une remontée par cadre (`analysisMobile.css`). */
  analysisCardsTight: '(max-width: 359.98px)',
  /** Enregistrement, petit téléphone tourné : la page s'empile comme droite (`RecordingPage.css`). */
  recordingNarrow: '(max-width: 699.98px)',
  /** Barre du haut resserrée sur un ordinateur étroit (`AppShell.css`). */
  topbarTight: '(max-width: 1199.98px)',
  /** Barre du haut : Sport, Statistiques et Réglages en icône seule, nom au survol (`AppShell.css`, lot 267). */
  topbarLinkIcons: '(max-width: 999.98px)',
  /** Barre du haut : Itinéraires aussi en icône seule (`AppShell.css`, lot 267). */
  topbarPlanIcon: '(max-width: 859.98px)',
  /** Barre du haut du programme Windows étroit : « Synchroniser » en « Synchro », logo et marges resserrés, familles retirées (`AppShell.css`, lots 273, 276). */
  topbarSyncShort: '(max-width: 659.98px)',
  /** Barre du haut : familles en icône seule, nom au survol (`AppShell.css`). */
  topbarFamilyIcons: '(max-width: 1439.98px)',
  /** Champ de traînées de la voile, écran plus étroit que 3/4 (téléphone droit) : image portrait (`PageField.css`). */
  fieldPortrait: '(max-aspect-ratio: 3/4)',
  /** Écran tactile : pas de texte sélectionné par l'appui long d'Enregistrer (`RecordingPage.css`, lot 360). */
  touchScreen: '(pointer: coarse)',
  /** Ordinateur : la page prend toute la largeur, cartes côte à côte (lot 356) ; ni un doigt ni une fenêtre étroite. */
  desktop: '(min-width: 1100px) and (pointer: fine)',
  /** Ordinateur à l'écran très large : une colonne de plus (lot 356). */
  desktopUltraWide: '(min-width: 2200px) and (pointer: fine)',
  /** Ordinateur à l'écran bas, un portable de 1366 × 768 : tête de page resserrée (lot 356). */
  desktopLow: '(min-width: 1100px) and (max-height: 839.98px) and (pointer: fine)',
  /** Profil, grand écran : le dessin de la carte prend de la hauteur avec sa largeur (`OutingsMapTile.css`, lot 380). */
  profileMapTall: '(min-width: 1500px)',
  /** Profil : assez large pour la carte debout à gauche de deux colonnes, sinon en bas de page (`ProfilePage.css`, élément 381). */
  profileMapStanding: '(min-width: 1360px) and (min-height: 600px) and (pointer: fine)',
  /** Planification, grand écran (`PlanningPage.css`). */
  planningWide: '(min-width: 1200px)',
  /** Premier lancement du programme Windows, fenêtre étroite ou basse : le dessin du téléphone s'efface (`firstRun.css`, lot 367). */
  firstRunPlain: '(max-width: 559.98px), (max-height: 599.98px)',
  /** Premier lancement du programme Windows, fenêtre étroite : marges et étapes resserrées, un bouton par ligne (`firstRun.css`, lot 367). */
  firstRunNarrow: '(max-width: 559.98px)',
  /** Mouvement réduit demandé au système (case du bouton glissant, `ui.css` ; animation de la racine du Profil). */
  reducedMotion: '(prefers-reduced-motion: reduce)',
  /** Survol réservé aux pointeurs qui survolent : au toucher, un `:hover` reste collé au bouton (lot 143). */
  hover: '(hover: hover)',
} as const;

/** Vrai tant que la requête répond, suivi en direct quand l'écran change de taille ou tourne. */
export function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(media).matches);

  useEffect(() => {
    const query = window.matchMedia(media);
    const onChange = () => setMatches(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [media]);

  return matches;
}

/** Vrai quand le système demande moins de mouvement. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(SCREEN_BREAKPOINTS.reducedMotion);
}

/** Hauteur de la fenêtre en pixels, suivie en direct ; `null`, sans rien suivre, tant que `enabled` est faux. */
export function useViewportHeight(enabled: boolean): number | null {
  const [height, setHeight] = useState(() => window.innerHeight);

  useEffect(() => {
    if (!enabled) return undefined;
    const onResize = () => setHeight(window.innerHeight);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [enabled]);

  return enabled ? height : null;
}

/** Vrai sur un écran de téléphone, droit ou tourné. */
export function useNarrowScreen(): boolean {
  return useMediaQuery(NARROW_QUERY);
}

/** Vrai sur un téléphone tourné. */
export function usePhoneLandscape(): boolean {
  return useMediaQuery(PHONE_LANDSCAPE_QUERY);
}
