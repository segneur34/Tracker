import { desktopBridge, type DesktopBridge } from './desktopBridge';
import { isDesktopApp } from './runtime';

/** Les parties du pont qu'un module de `platform/` lit : téléphone, sans-fil, application du téléphone, montre. */
export type BridgePartKey = 'telephone' | 'sansFil' | 'application' | 'montre';

/**
 * Le gabarit commun des accès au pont du programme Windows (lot 315, D-9) : `part()` rend la partie `key` du pont,
 * `null` hors du programme Windows ; `available()` dit s'il y en a une ; `require()` la rend ou lève `refusal` (code
 * `UNKNOWN`, la phrase à montrer). La page et la coquille étant livrées ensemble, une partie du pont n'a pas à être
 * revérifiée méthode par méthode.
 */
export const bridgePart = <K extends BridgePartKey>(key: K, refusal: string) => {
  const part = (): DesktopBridge[K] | null => (isDesktopApp() ? (desktopBridge()?.[key] ?? null) : null);
  return {
    part,
    available: (): boolean => part() !== null,
    require: (): DesktopBridge[K] => {
      const found = part();
      if (!found) throw Object.assign(new Error(refusal), { code: 'UNKNOWN' });
      return found;
    },
  };
};
