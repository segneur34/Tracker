import type { GearChoice, GearGroup, GearItem } from './notes';

/**
 * Rapprochement d'un choix de matériel d'une fiche avec la liste de son
 * activité (Réglages), pur, repris de Gtracker (lots 477 et 492). Un choix
 * recopie l'identifiant et le nom de son groupe et de sa pièce : un groupe
 * supprimé puis recréé, l'ancienne liste d'une activité refaite ou celle d'une
 * autre activité portent d'autres identifiants sous les mêmes noms. Le
 * rapprochement se fait donc par identifiant d'abord, puis par nom. La fiche
 * n'est jamais réécrite ici.
 */

/**
 * Nom ramené à sa forme de comparaison : en minuscules, la virgule lue comme un
 * point, les espaces qui se suivent réduits à un seul, ceux des bords retirés.
 * Deux saisies du même matériel (« Unit 5,5 » et « unit  5.5 ») ne font qu'un ;
 * une faute de frappe (« plus » pour « puls ») reste une autre pièce.
 */
export const gearNameKey = (name: string): string =>
  name.toLocaleLowerCase('fr').replace(/,/g, '.').replace(/\s+/g, ' ').trim();

/** Même nom, à la casse, aux espaces et à la virgule décimale près. */
export const sameGearName = (a: string, b: string): boolean => gearNameKey(a) === gearNameKey(b);

/** Groupe et pièce de la liste où se range un choix ; `null` : introuvable. */
export interface GearMatch {
  group: GearGroup | null;
  item: GearItem | null;
}

/**
 * Groupe et pièce d'un choix. La pièce se cherche d'abord par son identifiant
 * dans toute la liste : un identifiant connu prime toujours (il garde un
 * renommage fait dans Réglages) et donne son groupe. Sinon le groupe se cherche
 * par identifiant, puis par nom (le premier du même nom), et la pièce par son
 * nom dans ce groupe. Une pièce absente reste `null` (hors liste).
 */
export const matchGearChoice = (choice: GearChoice, groups: readonly GearGroup[]): GearMatch => {
  for (const group of groups) {
    const item = group.items.find((it) => it.id === choice.itemId);
    if (item) return { group, item };
  }
  const group = groups.find((g) => g.id === choice.groupId)
    ?? groups.find((g) => sameGearName(g.name, choice.groupName))
    ?? null;
  const item = group?.items.find((it) => sameGearName(it.name, choice.itemName)) ?? null;
  return { group, item };
};

/** Choix retenu d'un groupe, avec son groupe et sa pièce de la liste (`matchGearChoice`). */
export interface EffectiveGearChoice extends GearMatch {
  choice: GearChoice;
}

/**
 * Un choix par groupe : pour chaque groupe de la liste, parmi les choix de la
 * fiche qui s'y rangent, celui dont la pièce est dans la liste plutôt qu'une
 * pièce hors liste, et à égalité le dernier ; les choix sans groupe sont
 * regroupés par nom de groupe, le dernier gagne. Une fiche peut porter deux
 * choix d'un même groupe : l'ancien choix du matériel ne retirait que ceux de
 * même identifiant de groupe, et laissait derrière le choix neuf, rangé par nom,
 * celui d'une liste refaite ; c'est le choix neuf, pris dans la liste, qui
 * compte. Dans l'ordre des groupes de la liste, puis ceux hors liste dans
 * l'ordre de la fiche. La fiche n'est pas réécrite.
 */
export const effectiveGear = (gear: readonly GearChoice[] | null, groups: readonly GearGroup[]): EffectiveGearChoice[] => {
  const listed = new Map<string, EffectiveGearChoice>();
  const unlisted = new Map<string, EffectiveGearChoice>();
  for (const choice of gear ?? []) {
    const match = matchGearChoice(choice, groups);
    if (match.group) {
      const kept = listed.get(match.group.id);
      if (kept?.item && !match.item) continue;
      listed.set(match.group.id, { choice, ...match });
    } else {
      const key = gearNameKey(choice.groupName);
      unlisted.delete(key);
      unlisted.set(key, { choice, ...match });
    }
  }
  return [...groups.flatMap((g) => listed.get(g.id) ?? []), ...unlisted.values()];
};

/** Rang d'un choix pour le tri : celui de son groupe dans la liste, après tous les groupes s'il n'en a pas. */
const lineRank = (choice: GearChoice, groups: readonly GearGroup[]): number => {
  const group = matchGearChoice(choice, groups).group;
  return group ? groups.indexOf(group) : groups.length;
};

/**
 * Matériel avec ce choix pour le groupe `groupId` : tout choix qui s'y range
 * (par identifiant ou par nom) est retiré, puis le nouveau posé (rien pour
 * « Aucun ») ; trié dans l'ordre des groupes, `null` s'il ne reste rien. Un
 * groupe hors liste (celui d'un choix dont le groupe a disparu) se reconnaît
 * à l'identifiant du choix, et retire les choix sans groupe du même nom.
 */
export const withLineChoice = (
  gear: readonly GearChoice[] | null, groups: readonly GearGroup[], groupId: string, choice: GearChoice | null
): GearChoice[] | null => {
  const catalogued = groups.find((g) => g.id === groupId) ?? null;
  const orphanName = catalogued ? null : (gear ?? []).find((c) => c.groupId === groupId)?.groupName ?? choice?.groupName ?? null;
  const onLine = (c: GearChoice): boolean => {
    const { group } = matchGearChoice(c, groups);
    if (catalogued) return group === catalogued;
    return group === null && (c.groupId === groupId || (orphanName !== null && sameGearName(c.groupName, orphanName)));
  };
  const kept = (gear ?? []).filter((c) => !onLine(c));
  const next = [...kept, ...(choice ? [choice] : [])]
    .map((c, k) => ({ c, k, rank: lineRank(c, groups) }))
    .sort((a, b) => a.rank - b.rank || a.k - b.k)
    .map(({ c }) => c);
  return next.length > 0 ? next : null;
};

/** Ligne de matériel montrée dans l'analyse (`shownGearLines`). */
export interface ShownGearLine {
  group: GearGroup;
  /** Groupe de la liste ; `false` : groupe disparu, montré pour qu'on puisse retirer son choix. */
  listed: boolean;
  choice: GearChoice | null;
}

/**
 * Lignes montrées dans « matériel et notes » : les groupes de la liste, chacun
 * avec le choix de la fiche qui s'y range (par identifiant ou par nom,
 * `effectiveGear`), puis ceux d'un choix sans groupe du même nom, sans pièce,
 * pour que le choix reste lisible et puisse être retiré. Le choix d'un groupe
 * de la liste est recalé pour l'affichage seulement : l'identifiant du groupe,
 * et la pièce retrouvée, sinon celle de la fiche.
 */
export const shownGearLines = (groups: readonly GearGroup[], gear: readonly GearChoice[] | null): ShownGearLine[] => {
  const effective = effectiveGear(gear, groups);
  return [
    ...groups.map((group) => {
      const found = effective.find((e) => e.group === group);
      const choice = found
        ? { groupId: group.id, groupName: group.name, itemId: found.item?.id ?? found.choice.itemId, itemName: found.item?.name ?? found.choice.itemName }
        : null;
      return { group, listed: true, choice };
    }),
    ...effective.filter((e) => e.group === null)
      .map(({ choice }) => ({ group: { id: choice.groupId, name: choice.groupName, items: [] }, listed: false, choice })),
  ];
};
