import type { PathOptions } from 'leaflet';

/**
 * Couleurs des surbrillances sur la carte, communes aux analyses : tops,
 * podiums de manœuvres et de sauts, zone de pente, répétition, saut montré.
 * Couleurs de données, en dur comme celles de la trace.
 */

/** Podium sur la carte et dans les tableaux : premier, deuxième, troisième. */
export const HIGHLIGHT_PODIUM_COLORS = ['#d32f2f', '#f57c00', '#388e3c'];

/**
 * Pumpings superposés (onglet « pumping », sur ordinateur) : une couleur par place, la même sur la barre, les courbes,
 * le tableau et la carte. Voisines séparées pour un daltonien ; les plus claires se lisent avec le tableau à côté.
 */
export const OVERLAY_COLORS = ['#338ced', '#f47230', '#00b894', '#f2a600', '#ee7fac'] as const;

/** Rang du podium dans les en-têtes de tableau, dans l'ordre des couleurs. */
export const PODIUM_RANKS = ['1er', '2e', '3e'] as const;

/** Couleur de la marche `rank` (0 pour la première) ; au-delà de la troisième, celle de la troisième. */
export const podiumColor = (rank: number): string => HIGHLIGHT_PODIUM_COLORS[rank] ?? HIGHLIGHT_PODIUM_COLORS[2];

/** Amures du tableau de VMG : bâbord en rouge, tribord en vert. */
export const TACK_PORT_COLOR = '#d32f2f';
export const TACK_STARBOARD_COLOR = '#388e3c';

/** Passage seul montré sur la carte (zone de pente, répétition, saut) : un violet, absent du dégradé de la trace. */
export const HIGHLIGHT_SHOWN_COLOR = '#7b1fa2';

/**
 * Départ d'une vague de surf, sa mise en vitesse avant le début compté : sur la
 * carte, pour une vague montrée seule, et sur la courbe de vitesse. Un orange
 * que la trace n'a pas là, le départ restant sous la borne basse du dégradé.
 */
export const WAVE_DEPART_COLOR = '#ff8f00';

/**
 * Zone du pic et sens des vagues sur la carte de l'analyse surf (`PeakZoneLayer`,
 * `WaveSenseLayer`) : une encre noire, la même de jour et de nuit, la carte
 * restant claire la nuit.
 */
export const SURF_MAP_INK_COLOR = '#000000';

/** Repère du bouton « Note » au repos, sur la carte et les graphes (`SessionMarks.tsx`) ; montré, il prend le violet. */
export const MARK_FLAG_COLOR = '#37474f';

/**
 * Les deux traces d'une sortie enregistrée des deux côtés, « Montre » allumé (`components/watch/`) : le téléphone en bleu
 * uni, la montre en orange, sur la carte et sa légende. Les courbes des graphes suivent le thème (`--compare-*`).
 */
export const PHONE_TRACE_COLOR = '#1565c0';
export const WATCH_TRACE_COLOR = '#d95f00';

/** Épaisseur du trait d'une surbrillance sur la carte, en pixels : bien plus que la trace (5). */
export const HIGHLIGHT_WEIGHT = 10;

/** Opacité d'un tronçon montré : top, zone cardiaque, pente, cadence, revêtement, répétition, partie vue d'un graphe. */
export const HIGHLIGHT_OPACITY = 0.8;

/** Opacité d'un passage avec son point de départ : saut, vague, vol, podium de manœuvres (un peu plus appuyée). */
export const HIGHLIGHT_SPAN_OPACITY = 0.85;

const pathOptionsCache = new Map<string, PathOptions>();

/**
 * Style Leaflet d'un trait de surbrillance, le même objet d'un rendu à l'autre
 * pour une couleur, une opacité et une interactivité données (les traits de
 * `components/map/` réappliquent le style dès que l'objet change). Toujours
 * par `pathOptions`.
 */
export const highlightPathOptions = (color: string, opacity: number = HIGHLIGHT_OPACITY, interactive = true): PathOptions => {
  const key = `${color}|${opacity}|${interactive}`;
  let options = pathOptionsCache.get(key);
  if (!options) {
    options = { color, weight: HIGHLIGHT_WEIGHT, opacity, ...(interactive ? {} : { interactive: false }) };
    pathOptionsCache.set(key, options);
  }
  return options;
};

const dotOptionsCache = new Map<string, PathOptions>();

/** Style du point de départ d'un passage montré : plein, de la couleur du trait. */
export const highlightDotOptions = (color: string): PathOptions => {
  let options = dotOptionsCache.get(color);
  if (!options) {
    options = { color, fillColor: color, fillOpacity: 1, weight: 2 };
    dotOptionsCache.set(color, options);
  }
  return options;
};
