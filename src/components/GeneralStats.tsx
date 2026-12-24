import type { ShareStat } from '../core/shareImage';
import StatTile from './ui/StatTile';
import type { TileNote } from './watch/watchTexts';

/** Onglet qu'ouvre une tuile (lot 234) : son nom, lu par l'accessibilité, s'il est ouvert, et de quoi l'ouvrir ou le refermer. */
export interface TileLink {
  tabLabel: string;
  open: boolean;
  onToggle: () => void;
}

/** Nom du bouton d'une tuile reliée, lu par l'accessibilité : son chiffre, ses lignes, et ce que fera le toucher. */
const tileAriaLabel = (stat: ShareStat, link: TileLink, notes: readonly TileNote[]): string =>
  `${[`${stat.label} : ${stat.value}`, ...notes.map((note) => note.text)].join(', ')}. ${link.open ? 'Fermer' : 'Ouvrir'} l'onglet ${link.tabLabel}`;

/**
 * Chiffres de l'onglet « général » d'une analyse. La même liste est proposée
 * pour l'image de partage (`ShareDialog`) : un chiffre ne s'écrit qu'une fois.
 * `pairs` : couples de clés voisines gardés côte à côte sur une même ligne
 * (un bloc de deux colonnes), quel que soit le nombre de tuiles avant eux.
 * `linkOf` : onglet qu'ouvre puis referme la tuile d'une clé (`tileTab`), `null` pour un simple bloc.
 * `notes` : lignes sous le chiffre d'une clé (« montre 6,41 », `watchTileNotes`), à l'écran seulement, jamais dans l'image.
 */
function GeneralStats({ stats, pairs = [], linkOf, notes }: {
  stats: ReadonlyArray<ShareStat>;
  pairs?: ReadonlyArray<readonly [string, string]>;
  linkOf?: (statKey: string) => TileLink | null;
  notes?: Readonly<Record<string, readonly TileNote[]>> | null;
}) {
  const tile = (stat: ShareStat) => {
    const link = linkOf?.(stat.key) ?? null;
    const lines = notes?.[stat.key] ?? [];
    return (
      <StatTile key={stat.key} label={stat.label} value={stat.value} title={stat.title}
        below={lines.map(({ text, watch }) => (
          <span key={text} className={watch ? 'an-sheet__stat-note an-sheet__stat-note--watch' : 'an-sheet__stat-note'}>{text}</span>
        ))}
        onToggle={link?.onToggle} expanded={link?.open} ariaLabel={link ? tileAriaLabel(stat, link, lines) : undefined} />
    );
  };
  return (
    <div className="an-sheet__stats an-sheet__stats--always">
      {stats.map((stat, i) => {
        const next = stats[i + 1];
        if (next && pairs.some(([a, b]) => a === stat.key && b === next.key)) {
          return (
            <div key={stat.key} className="an-sheet__stat-pair">
              {tile(stat)}
              {tile(next)}
            </div>
          );
        }
        if (i > 0 && pairs.some(([a, b]) => a === stats[i - 1].key && b === stat.key)) return null;
        return tile(stat);
      })}
    </div>
  );
}

export default GeneralStats;
