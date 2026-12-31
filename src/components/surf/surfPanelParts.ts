/**
 * Pièces communes à l'analyse du surf (`pages/SurfModule.tsx`) et à ses onglets : identifiants mémorisés, couleur,
 * cases des tableaux, hauteur des graphes. Aucun composant ici.
 */
import type { CSSProperties } from 'react';
import type { SportProfile, SurfProfile } from '../../core/sportProfiles';
import type { SurfReturn } from '../../surfing/surfAnalysis';

/** Préfixe des identifiants mémorisés (tailles des panneaux, onglets ouverts) : ne pas le renommer. */
export const STORAGE_ID = 'surf';
export const panelId = (name: string) => `${STORAGE_ID}.${name}`;

export const ACCENT = 'var(--surf)';

/** Profil d'un calcul de surf (`surfProfileOf`). */
export type SurfSportProfile = SportProfile & { surf: SurfProfile };

/**
 * Graphes de l'onglet « graphiques » dépliés : avec la FC, chacun se replie à
 * part pour ne comparer que ceux qui restent ouverts (16/10). Choix gardé sur l'appareil.
 */
export const GRAPH_FOLDS_DEFAULT = { vitesse: true, fc: true };
export type SurfGraphFold = keyof typeof GRAPH_FOLDS_DEFAULT;

/** Hauteur de base d'un graphe : le panneau suit le nombre de graphes dépliés. */
const CHART_HEIGHT_PX = 170;
const chartBox = (heightPx: number): CSSProperties => ({ width: '100%', flex: `1 0 ${heightPx}px`, height: `${heightPx}px`, marginTop: '4px' });
export const CHART_STYLE = chartBox(CHART_HEIGHT_PX);

/** Tri du tableau des vagues : tenu par la page, il survit à la fermeture de l'onglet. */
export type WaveSort = 'ordre' | 'distance' | 'vitesse' | 'duree';

export const thStyle = { padding: '0.4em 0.5em', whiteSpace: 'nowrap' } as const;
export const tdStyle = { padding: '0.35em 0.5em', textAlign: 'center', whiteSpace: 'nowrap' } as const;

/** « le vol 2 », « la vague 3 » : sur foil, une remontée suit un vol, ou une vague prise sans décoller. */
export const rideText = ({ kind, n }: NonNullable<SurfReturn['afterRide']>): string => `${kind === 'vol' ? 'le vol' : 'la vague'} ${n}`;
