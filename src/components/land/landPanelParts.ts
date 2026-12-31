/**
 * Constantes et types communs aux onglets des analyses à pied, à vélo et en fractionné : replis au départ, dont l'état
 * reste dans `pages/LandModule.tsx`, et ce que reçoit chaque panneau. Aucun composant.
 */

/**
 * Chiffres et tableau des zones du panneau Énergie, dépliés tant qu'on ne les
 * a pas repliés pour voir carte et graphe ensemble.
 */
export const ENERGY_FIGURES_DEFAULT = { chiffres: true, zones: true };

/** Graphe d'altitude de l'onglet « zones de pente », déplié tant qu'on ne le replie pas. */
export const ZONES_FOLDS_DEFAULT = { tableau: true, graphe: true };

export type EnergyChartMode = 'power' | 'cumulative';

/** Replis d'un onglet, tenus par la page (`useOpenSections`) : l'onglet refermé puis rouvert les retrouve. */
export interface LandFolds<K extends string> {
  open: Readonly<Record<K, boolean>>;
  toggle: (key: K) => void;
}

/** Ce que reçoit tout panneau d'un onglet. */
export interface LandPanelProps {
  /** `id` d'un panneau, au préfixe de la page : la clé de sa taille mémorisée. */
  panelId: (name: string) => string;
  open: boolean;
  onToggle: () => void;
}
