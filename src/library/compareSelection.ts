import { FAMILY_LABEL } from '../core/activities';
import { plural } from '../core/basics';
import { comparePagePath, type CompareFamily } from '../core/parentPage';
import type { CompareProfile } from '../core/pathMatch';
import type { SportFamily } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { compareFamilyOf } from './comparePath';
import type { Awaited } from './compareView';
import type { OutingSelection } from './outingSelection';

/**
 * Comparer depuis une sélection de la carte des sorties (élément 394), pur : ce qui s'y compare, l'adresse à ouvrir, et
 * ce que les écrans disent des sorties laissées de côté, pour qu'aucune ne disparaisse sans un mot.
 */

type SelectionKind = OutingSelection['kind'];

/**
 * Comparaison d'une sélection, dont les retours mènent à `from` : la sortie de départ à choisir, ou, pour des sorties
 * semblables, celle d'où l'on vient, les autres déjà à cocher. `null` si rien ne s'y compare.
 */
export const compareSelectionPath = (
  selection: OutingSelection,
  outings: readonly { file: string; activity: { base: SportType } }[],
  { from, activity = null }: { from: string; activity?: string | null }
): string | null => {
  if (selection.kind === 'similar') {
    const source = outings.find(({ file }) => file === selection.file);
    const family = source ? compareFamilyOf(source.activity.base) : null;
    return family && comparePagePath({ family, file: selection.file, mixed: true, activity, from });
  }
  return outings.some(({ activity: { base } }) => compareFamilyOf(base) !== null) ? comparePagePath({ activity, from }) : null;
};

/**
 * Voisines d'ailleurs que la sélection, montrées avec « Voir toutes » (`all`), dès que l'une est cochée, ou quand la
 * sélection n'en a aucune. Une lecture en cours peut encore en trouver une : on l'attend ; mais une lecture qu'un
 * enregistrement met en pause ne finira pas avant lui : celles déjà trouvées se montrent.
 */
export const showsOutside = ({ inside, outside, checked, all, awaited, selection }: {
  /** Voisines de la sélection, et d'ailleurs : leurs fichiers. */
  inside: readonly string[];
  outside: readonly string[];
  checked: readonly string[];
  all: boolean;
  /** Ce que la recherche des voisines attend encore. */
  awaited: Awaited;
  /** Où en est la lecture de la sélection. */
  selection: 'reading' | 'paused' | 'settled';
}): boolean =>
  outside.length > 0
  && (all || outside.some((file) => checked.includes(file)) || (inside.length === 0 && awaited?.from !== 'reading' && selection !== 'reading'));

const verb = (n: number): string => (n > 1 ? 'ne se comparent pas' : 'ne se compare pas');

/** Au-dessus de la liste de départ : d'où viennent ces sorties, et celles qui n'y sont pas (`excluded` : leurs familles). */
export const startNote = (kind: SelectionKind, excluded: readonly SportFamily[]): string => {
  const origin = kind === 'zone' ? 'Sorties de la zone.' : 'Sorties semblables.';
  if (excluded.length === 0) return origin;
  const counts = [...new Set(excluded)].map((family) => `${excluded.filter((f) => f === family).length} en ${FAMILY_LABEL[family].toLocaleLowerCase('fr')}`);
  return `${origin} ${counts.join(' et ')} ${verb(excluded.length)}.`;
};

/** Au-dessus des sorties à cocher. */
export const checkNote = (kind: SelectionKind, max: number): string =>
  `Celles ${kind === 'zone' ? 'de la zone' : 'de vos sorties semblables'} qui passent par les mêmes chemins. Cochez-en ${max} au plus.`;

const ofSelection = (n: number, kind: SelectionKind): string => `${plural(n, 'sortie')} ${kind === 'zone' ? 'de la zone' : n > 1 ? 'semblables' : 'semblable'}`;

/** Sorties du même sport de la sélection qui ne sont pas des voisines ; la longueur est celle du calcul. */
export const leftOutText = (n: number, kind: SelectionKind, { lengths }: CompareProfile): string =>
  `${ofSelection(n, kind)} ${verb(n)} : ${n > 1 ? 'elles ne suivent' : 'elle ne suit'} pas ces chemins dans le même sens sur ${lengths.neighbourM} m d'affilée.`;

const ON: Record<CompareFamily, string> = { course: 'à pied', velo: 'à vélo' };

/** Sorties semblables faites dans l'autre sport : la liste de départ, qui les montrerait, n'a pas été vue. */
export const otherSportText = (n: number, family: CompareFamily): string =>
  `${ofSelection(n, 'similar')} ${ON[family === 'course' ? 'velo' : 'course']} ${verb(n)} avec une sortie ${ON[family]}.`;
