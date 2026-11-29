/**
 * Couleur de la trace : dégradé continu entre une vitesse basse et une
 * vitesse haute, réglables et propres à chaque support. En dessous de la
 * borne basse, gris (marche en course, déplacement lent ou non-vol en voile).
 * Entre les deux, du bleu au rouge en passant par le cyan, le vert, le jaune
 * et l'orange : le rouge est atteint à la borne haute. Au-dessus, le dégradé
 * continue par le violet puis le noir, atteint à la borne haute plus la moitié
 * de la plage (`ABOVE_RANGE_SHARE`) ; plus haut encore, noir.
 *
 * Tout est en m/s, comme le reste du noyau ; la conversion vers l'unité
 * d'affichage n'intervient que dans la légende.
 */

/** Bornes du dégradé, en m/s. */
export interface SpeedRangeMs {
  minMs: number;
  maxMs: number;
}

/** Vrai pour des bornes utilisables : finies, basse positive, haute au-dessus. */
export const isValidSpeedRange = (range: { minMs?: unknown; maxMs?: unknown }): range is SpeedRangeMs =>
  typeof range.minMs === 'number' && typeof range.maxMs === 'number' &&
  isFinite(range.minMs) && isFinite(range.maxMs) && range.minMs >= 0 && range.maxMs > range.minMs;

/** Couleur sous la borne basse. */
export const SLOW_COLOR = '#9e9e9e';

/** Arrêt d'un dégradé SVG horizontal : position de 0 à 1 et couleur (courbe d'altitude colorée par la pente, graphes). */
export interface GradientStop {
  offset: number;
  color: string;
}

/**
 * Part de la plage (borne haute moins borne basse) que le dégradé prolonge
 * au-dessus de la borne haute, du rouge au noir par le violet (lot 259) :
 * réglage de la palette, pas seuil d'un sport.
 */
export const ABOVE_RANGE_SHARE = 0.5;

/** Fin du dégradé, en position (1 à la borne haute) : noir à partir d'ici. */
export const GRADIENT_END = 1 + ABOVE_RANGE_SHARE;

/** Rouge, à la borne haute. */
const RED: [number, number, number] = [229, 57, 53];
/** Violet franc, à mi-chemin entre la borne haute et le noir ; plus clair et plus bleu que la surbrillance (`HIGHLIGHT_SHOWN_COLOR`). */
const VIOLET: [number, number, number] = [156, 0, 255];
/** Noir presque pur, au bout du dégradé. */
const BLACK: [number, number, number] = [20, 20, 20];
/** Blanc cassé, au bout du dégradé des graphes la nuit (Q78) : le noir s'y perdrait sur le fond sombre. */
const NIGHT_END: [number, number, number] = [236, 233, 226];

/** Paliers du dégradé, position (0 à la borne basse, 1 à la borne haute, jusqu'à `GRADIENT_END`) et couleur en composantes RVB. */
const GRADIENT_STOPS: { at: number; rgb: [number, number, number] }[] = [
  { at: 0, rgb: [30, 136, 229] },
  { at: 0.25, rgb: [0, 172, 193] },
  { at: 0.5, rgb: [67, 160, 71] },
  { at: 0.7, rgb: [192, 202, 51] },
  { at: 0.85, rgb: [251, 140, 0] },
  { at: 1, rgb: RED },
  { at: 1 + ABOVE_RANGE_SHARE / 2, rgb: VIOLET },
  { at: GRADIENT_END, rgb: BLACK },
];

/** Paliers de nuit, pour les graphes en thème sombre : les mêmes, blanc cassé au bout au lieu du noir. */
const NIGHT_GRADIENT_STOPS = GRADIENT_STOPS.map((s) => (s.at === GRADIENT_END ? { at: s.at, rgb: NIGHT_END } : s));

const stopsFor = (night: boolean) => (night ? NIGHT_GRADIENT_STOPS : GRADIENT_STOPS);

/**
 * Couleur du dégradé à une position : 0 à la borne basse, 1 (rouge) à la borne
 * haute, noir dès `GRADIENT_END`. `night` (graphes en thème sombre seulement,
 * jamais la carte) finit en blanc cassé au lieu du noir.
 */
export const gradientColor = (t: number, night = false): string => {
  const x = Math.min(GRADIENT_END, Math.max(0, t));
  const stops = stopsFor(night);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (x <= b.at) {
      const ratio = (x - a.at) / (b.at - a.at);
      const c = a.rgb.map((v, k) => Math.round(v + (b.rgb[k] - v) * ratio));
      return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    }
  }
  const last = stops[stops.length - 1].rgb;
  return `rgb(${last[0]}, ${last[1]}, ${last[2]})`;
};

/** Valeur où le dégradé atteint le noir, pour des bornes données (même unité qu'elles). */
export const gradientBlackAt = (min: number, max: number): number => max + ABOVE_RANGE_SHARE * (max - min);

/** Couleur d'une vitesse en m/s pour des bornes données. */
export const speedGradientColor = (speedMs: number, minMs: number, maxMs: number): string => {
  if (!isFinite(speedMs) || speedMs < minMs) return SLOW_COLOR;
  if (maxMs <= minMs) return gradientColor(1);
  return gradientColor((speedMs - minMs) / (maxMs - minMs));
};

const cssStops = (stops: typeof GRADIENT_STOPS, from: number, to: number): string =>
  stops.map((s) => `rgb(${s.rgb.join(', ')}) ${Math.round(((s.at - from) / (to - from)) * 100)}%`).join(', ');

/** Dégradé CSS de la légende, du bleu à la borne basse au rouge à la borne haute. */
export const gradientCss = (): string =>
  `linear-gradient(to right, ${cssStops(GRADIENT_STOPS.filter((s) => s.at <= 1), 0, 1)})`;

/**
 * Dégradé CSS du prolongement au-dessus de la borne haute, du rouge au noir par
 * le violet (petite barre de la légende) ; `night`, au blanc cassé (légende des
 * graphes en thème sombre).
 */
export const gradientAboveCss = (night = false): string =>
  `linear-gradient(to right, ${cssStops(stopsFor(night).filter((s) => s.at >= 1), 1, GRADIENT_END)})`;
