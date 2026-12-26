/**
 * Ordre des blocs de la page Enregistrer pendant un enregistrement (lot 360), rangé par l'utilisateur et retenu sur
 * l'appareil, le même pour tous les sports. Le titre et les alertes n'en sont pas : ils ne bougent jamais.
 */

/** Blocs de la page, dans leur ordre de départ. */
export const PAGE_BLOCKS = [
  'commandes', 'note', 'etat', 'trace', 'compteur', 'balise', 'carte', 'denivele', 'chiffres', 'coeur', 'encours', 'gps',
] as const;

export type PageBlock = (typeof PAGE_BLOCKS)[number];

/** Ordre tel que rangé : tous les blocs, ceux absents de l'écran compris. */
export interface PageOrder {
  blocs: readonly PageBlock[];
}

export const DEFAULT_PAGE_ORDER: PageOrder = { blocs: PAGE_BLOCKS };

const isPageBlock = (value: unknown): value is PageBlock => PAGE_BLOCKS.includes(value as PageBlock);

/**
 * Ordre relu du stockage, toujours complet : un bloc inconnu ou en double est ignoré, un bloc manquant (ajouté depuis)
 * se pose juste après celui qui le précède dans l'ordre de départ, une valeur abîmée rend l'ordre de départ.
 */
export const readPageOrder = (raw: unknown): PageOrder => {
  const stored = typeof raw === 'object' && raw !== null ? (raw as { blocs?: unknown }).blocs : undefined;
  if (!Array.isArray(stored)) return DEFAULT_PAGE_ORDER;
  const blocs = [...new Set(stored.filter(isPageBlock))];
  if (blocs.length === 0) return DEFAULT_PAGE_ORDER;
  PAGE_BLOCKS.forEach((block, i) => {
    if (!blocs.includes(block)) blocs.splice(i === 0 ? 0 : blocs.indexOf(PAGE_BLOCKS[i - 1]) + 1, 0, block);
  });
  return { blocs };
};

/**
 * Ordre où `block` prend le rang `to` parmi les blocs `visible` (dans leur ordre à l'écran). Lui seul bouge : les autres,
 * ceux absents de l'écran compris, gardent leur place entre eux. Il se pose juste avant le bloc visible qui le suit, donc
 * après les absents qui dépendent du précédent (le dénivelé reste sous la carte).
 */
export const movePageBlock = (order: PageOrder, visible: readonly PageBlock[], block: PageBlock, to: number): PageOrder => {
  const others = visible.filter((b) => b !== block);
  if (others.length === visible.length || visible.indexOf(block) === to) return order;
  const next = others[Math.max(0, to)];
  const rest = order.blocs.filter((b) => b !== block);
  const at = next === undefined ? rest.length : rest.indexOf(next);
  return { blocs: [...rest.slice(0, at), block, ...rest.slice(at)] };
};

/** Place d'une ligne à l'écran, en pixels. */
export interface RowBox {
  top: number;
  height: number;
}

/**
 * Rang où tombe la ligne `from`, déplacée de `dy` pixels : elle prend la place d'une voisine quand son bord avancé en
 * dépasse le milieu, quelle que soit sa propre hauteur.
 */
export const dropRank = (rows: readonly RowBox[], from: number, dy: number): number => {
  const top = rows[from].top + dy;
  const bottom = top + rows[from].height;
  const middle = (row: RowBox) => row.top + row.height / 2;
  let to = from;
  while (to < rows.length - 1 && bottom > middle(rows[to + 1])) to++;
  if (to === from) while (to > 0 && top < middle(rows[to - 1])) to--;
  return to;
};
