import { useEffect, useMemo, useState } from 'react';
import type { CompareFamily } from '../core/parentPage';
import type { ComparePath } from '../core/pathGrid';
import { neighboursBySlices } from '../library/compareTable';
import { compareOutings, comparisonStage, outingsArriving, type CompareOuting, type ComparisonStage } from '../library/compareView';
import { useComparePaths } from './useComparePaths';
import { useLibraryFields } from './useSessionLibrary';
import { useOpenedStatSessions } from './useVisibleStatSessions';

/**
 * Comparaison des sorties (élément 388), pour l'onglet « comparer » de Statistiques et sa page : les sorties qui se
 * comparent, et celles qui passent par les mêmes chemins qu'une sortie de départ, sur les traces de `useComparePaths`.
 * Les voisines se cherchent par tranches, une fois les traces prêtes : l'écran reste maniable. Ce que l'écran peut en
 * dire est décidé par `comparisonStage`.
 */

/** Temps de recherche d'un trait avant de rendre la main à l'affichage, en millisecondes : moins d'une image. */
const SEARCH_BUDGET_MS = 12;
/** Rend la main seulement ce temps passé : la plupart des sorties s'écartent sur leur seule emprise. */
const breather = (): (() => Promise<void>) => {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SEARCH_BUDGET_MS) return;
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    since = performance.now();
  };
};

/** Toutes les sorties d'une famille qui se comparent, fractionnés et tests compris, de la plus récente à la plus ancienne. */
export const useCompareOutings = (family: CompareFamily): CompareOuting[] => {
  const { all, activityById } = useOpenedStatSessions(family);
  return useMemo(() => compareOutings(all, activityById, family), [all, activityById, family]);
};

/** Une sortie qui passe par les mêmes chemins que celle de départ. */
export interface ComparedOuting {
  outing: CompareOuting;
  path: ComparePath;
  /** Mètres de la sortie de départ qu'elle refait. */
  sharedM: number;
}

/** Étape de la recherche, avec ce qu'elle a à montrer. */
export type Comparison =
  | Exclude<ComparisonStage, { step: 'ready' | 'preparing' }>
  /** `path` : la sortie de départ, prête pendant que les autres attendent la fin d'un enregistrement. */
  | (Extract<ComparisonStage, { step: 'preparing' }> & { path: ComparePath | null })
  | (Extract<ComparisonStage, { step: 'ready' }> & { path: ComparePath; neighbours: ComparedOuting[] });

/** Dernière recherche finie, gardée à l'écran le temps de la suivante (sortie reçue entre-temps). */
interface Found {
  file: string;
  path: ComparePath;
  neighbours: { file: string; path: ComparePath; sharedM: number }[];
  /** Ce sur quoi elle a porté. */
  files: readonly string[];
  paths: ReadonlyMap<string, ComparePath>;
}

/** Voisines de la sortie `file` parmi `outings` (stable : `useCompareOutings`). */
export const useComparison = (outings: readonly CompareOuting[], file: string | null): Comparison => {
  const { status, scanning, importing, refreshing } = useLibraryFields('status', 'scanning', 'importing', 'refreshing');
  const files = useMemo(() => outings.map((o) => o.file), [outings]);
  const byFile = useMemo(() => new Map(outings.map((o) => [o.file, o])), [outings]);
  const { paths, done, total, paused, settled } = useComparePaths(files, file);
  const base = file === null ? null : byFile.get(file) ?? null;
  const path = file === null ? undefined : paths.get(file);

  const [lastFound, setFound] = useState<Found | null>(null);
  const searchable = settled || paused;
  useEffect(() => {
    if (!searchable || !base || !path) return undefined;
    let cancelled = false;
    const candidates = files.flatMap((f) => {
      const other = f === base.file ? undefined : paths.get(f);
      return other ? [{ file: f, path: other }] : [];
    });
    void neighboursBySlices(path, candidates.map((c) => c.path), base.rules, { size: 1, breathe: breather(), isCancelled: () => cancelled })
      .then((neighbours) => {
        if (!neighbours || cancelled) return;
        setFound({ file: base.file, path, neighbours: neighbours.map(({ index, sharedM }) => ({ ...candidates[index], sharedM })), files, paths });
      });
    return () => {
      cancelled = true;
    };
  }, [searchable, base, path, files, paths]);

  const found = base && lastFound?.file === base.file ? lastFound : null;
  const neighbours = useMemo(() => found?.neighbours.flatMap(({ file: f, ...rest }): ComparedOuting[] => {
    const outing = byFile.get(f);
    return outing ? [{ outing, ...rest }] : [];
  }) ?? null, [found, byFile]);

  const memory = status === 'opening' || status === 'ready' ? status : 'closed';
  const count = neighbours?.length ?? null;
  const upToDate = found !== null && found.files === files && found.paths === paths;
  const arriving = outingsArriving({ scanning, importing, refreshing });
  const stage = useMemo(
    () => comparisonStage({ memory, hasBase: base !== null, hasPath: path !== undefined, found: count, upToDate, arriving, settled, paused, done, total }),
    [memory, base, path, count, upToDate, arriving, settled, paused, done, total]
  );
  return useMemo((): Comparison => {
    if (stage.step === 'preparing') return { ...stage, path: stage.paused ? path ?? null : null };
    if (stage.step !== 'ready') return stage;
    // `ready` suppose une recherche finie.
    return found && neighbours ? { ...stage, path: found.path, neighbours } : { step: 'searching' };
  }, [stage, found, neighbours, path]);
};
