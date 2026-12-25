import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativeApp } from './runtime';

/**
 * L'application Tracker de la montre Garmin, jointe par Garmin Connect (`WatchLinkPlugin.java`) : seul passage autorisé
 * vers elle (règle 12). Des messages vont et viennent, leur sens est dans `recording/watchTimer.ts` ; sur le téléphone
 * seulement, rien ailleurs. Tout est au mieux : un message perdu ne lève pas, celui qui l'envoie le redit.
 */

interface WatchLinkPlugin {
  start: () => Promise<void>;
  send: (options: { message: Record<string, unknown> }) => Promise<{ sent: boolean }>;
  proposeOpening: () => Promise<void>;
  addListener: (event: 'message', listener: (data: { message: unknown }) => void) => Promise<PluginListenerHandle>;
}

const WatchLink = registerPlugin<WatchLinkPlugin>('WatchLink');

/** Ouvre la liaison et écoute la montre ; sans effet hors du téléphone (rend faux). */
export const listenToWatchApp = async (onMessage: (message: unknown) => void): Promise<boolean> => {
  if (!isNativeApp()) return false;
  await WatchLink.addListener('message', (data) => onMessage(data.message));
  await WatchLink.start();
  return true;
};

/** Envoie un message ; un échec se tait. */
export const sendToWatchApp = (message: Record<string, unknown>): void => {
  void WatchLink.send({ message }).catch(() => undefined);
};

/** La montre propose d'ouvrir l'application ; c'est à elle qu'on répond. */
export const proposeWatchAppOpening = (): void => {
  void WatchLink.proposeOpening().catch(() => undefined);
};
