import { useCallback } from 'react';
import { STORAGE_KEYS } from '../core/storageKeys';
import { jsonStore } from '../platform/storage';
import { useStoredRecord } from './useStoredRecord';

/**
 * Sections ouvertes d'un module, mémorisées dans le navigateur : on retrouve
 * la page comme on l'a laissée.
 */
export const useOpenSections = <K extends string>(moduleId: string, defaults: Record<K, boolean>) => {
  const { value, update } = useStoredRecord<Record<K, boolean>>(STORAGE_KEYS.sections,moduleId, defaults);

  const toggle = useCallback(
    (key: K) => update((current) => ({ [key]: !current[key] }) as Partial<Record<K, boolean>>),
    [update]
  );

  /** Ouvrir ou fermer des clés données, sans les basculer. */
  const set = useCallback((patch: Partial<Record<K, boolean>>) => update(patch), [update]);

  /** Tout fermer, clés mémorisées hors des défauts comprises (activités de Réglages). */
  const closeAll = useCallback(
    () => update((current) => Object.fromEntries(Object.keys({ ...defaults, ...current }).map((k) => [k, false])) as Record<K, boolean>),
    // `defaults` est une constante de module chez tous les appelants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [update]
  );

  return { open: value, toggle, set, closeAll };
};

/** Clés de `tracker.sections` où les onglets ouverts des analyses étaient retenus jusqu'au 05/11 (`useOpenSections`, « avancé »). */
const FORMER_TAB_KEYS = ['analyses-avance', 'sailing-onglets', 'running', 'cycling', 'intervals', 'muscu', 'surf'];

/**
 * Replis retenus dans un module qui ne le sont plus, par module : la ligne « Niveau » du Profil se replie à chaque
 * visite depuis le lot 263 (`SportLevelLine`) ; le repli « Autres » (`profil.detail`) reste retenu. L'onglet « comparer »
 * de Statistiques est parti à l'élément 393.
 */
const FORMER_SUB_KEYS: Record<string, readonly string[]> = { profil: ['niveau'], statistiques: ['comparer'] };

/**
 * Efface au démarrage les onglets ouverts que les analyses retenaient avant le
 * 05/11 : ces clés-là seulement, les replis des graphes (`running.graphes`…), la
 * barre cachée (`analyses-barre`) et les tailles des panneaux restent ; et les
 * replis qui ne sont plus retenus (`FORMER_SUB_KEYS`). Rien n'est écrit quand
 * ils sont déjà partis : le nettoyage ne se fait qu'une fois.
 */
export const forgetFormerAnalysisTabs = (): void => {
  const sections = jsonStore.read<Record<string, unknown>>(STORAGE_KEYS.sections);
  if (!sections || typeof sections !== 'object') return;
  const hasSub = (key: string) => {
    const record = sections[key];
    return !!record && typeof record === 'object' && FORMER_SUB_KEYS[key].some((sub) => Object.hasOwn(record, sub));
  };
  const subKeys = Object.keys(FORMER_SUB_KEYS).filter(hasSub);
  if (!FORMER_TAB_KEYS.some((key) => Object.hasOwn(sections, key)) && subKeys.length === 0) return;
  const kept = Object.fromEntries(Object.entries(sections).filter(([key]) => !FORMER_TAB_KEYS.includes(key)));
  for (const key of subKeys) {
    kept[key] = Object.fromEntries(Object.entries(kept[key] as Record<string, unknown>).filter(([sub]) => !FORMER_SUB_KEYS[key].includes(sub)));
  }
  jsonStore.write(STORAGE_KEYS.sections, kept);
};
