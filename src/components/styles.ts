/** Styles en ligne partagés entre les pages, sur les variables de `theme/tokens.css`. */

/**
 * Marge intérieure d'un cadre, trait compris (lot 243) : `px` du bord extérieur au contenu, quelle que soit
 * l'épaisseur du trait (`--frame-width`, 1 px par défaut, 2 px dans les bibliothèques et les analyses). Une valeur par
 * côté, dans l'ordre de `padding`.
 */
export const framePadding = (...px: number[]): string => px.map((p) => `calc(${p}px - var(--frame-width, 1px))`).join(' ');

/**
 * Bloc blanc arrondi qui encadre chaque section d'un module, comme `Card`. Trait gris de 1 px, à la couleur du sport
 * dans les bibliothèques et les analyses (`--frame-line`, `--frame-width`, lot 243) ; la marge intérieure rend
 * l'épaisseur gagnée, pour que le contenu ne bouge pas (16 px du bord, trait compris).
 */
export const CARD_STYLE = {
  padding: framePadding(16),
  backgroundColor: 'var(--surface)',
  border: 'var(--frame-width, 1px) solid var(--frame-line, var(--line))',
  borderRadius: 'var(--radius-l)',
} as const;

/**
 * Place d'un panneau d'onglet dans une page d'analyse, sur ordinateur : deux
 * par ligne (`.an-carte-panels`, 20 px entre deux), un seul quand la moitié
 * de la ligne n'atteint plus 420 px ; dans une analyse, chaque colonne est
 * ensuite tassée (`usePanelPacking`, `panelPacking.ts`), sans vide sous un
 * panneau court. Sur téléphone, `ResizablePanel` le met en pleine largeur.
 */
export const HALF_PANEL_STYLE = {
  flex: '1 1 calc(50% - 10px)',
  minWidth: 'min(100%, 420px)',
  // Marge intérieure comprise dans la demi-ligne, pour un simple bloc comme pour un `ResizablePanel`.
  boxSizing: 'border-box',
} as const;

/** Bloc blanc d'un panneau d'analyse à sa place dans la page : `CARD_STYLE` et `HALF_PANEL_STYLE`. */
export const PANEL_BLOCK_STYLE = { ...CARD_STYLE, ...HALF_PANEL_STYLE } as const;

/** Panneau d'analyse, texte en petit : le style de la plupart des `ResizablePanel` des onglets. */
export const ANALYSIS_PANEL_STYLE = { ...PANEL_BLOCK_STYLE, fontSize: 'var(--text-s)' } as const;

/** Panneau d'analyse qui range ses blocs en ligne (matériel et notes) : le style de l'onglet « matos et notes ». */
export const NOTES_PANEL_STYLE = { ...PANEL_BLOCK_STYLE, display: 'flex', gap: '24px', flexWrap: 'wrap' } as const;
