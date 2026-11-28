import { routeShareFile, type SavedRoute } from '../hooks/routeFiles';
import { plainError } from '../platform/errorText';
import { saveToDownloads } from '../platform/files';
import { shareFile } from '../platform/share';

/** Phrase à montrer après un partage : son succès silencieux n'en a pas. */
export interface RouteShareNote {
  text: string;
  error: boolean;
}

/**
 * « Partager le GPX » d'un itinéraire rangé (lot 194, repris au lot 236 pour Planifier) : le GPX tel que rangé, sa
 * fiche en extension, confié au partage du système. Rend la phrase à montrer : un navigateur qui ne partage pas de
 * fichier le télécharge, et le dit ; un échec est dit en clair ; un partage abouti ne dit rien (`null`).
 */
export const shareRouteGpx = async (saved: SavedRoute): Promise<RouteShareNote | null> => {
  try {
    const { fileName, text } = await routeShareFile(saved);
    const outcome = await shareFile(new Blob([text], { type: 'application/gpx+xml' }), fileName, "Partager l'itinéraire");
    return outcome === 'downloaded' ? { text: 'Ce navigateur ne partage pas de fichier : le GPX est téléchargé.', error: false } : null;
  } catch (err) {
    return { text: `Partage impossible : ${plainError(err, 'erreur inconnue')}`, error: true };
  }
};

/**
 * « Télécharger le GPX » d'un itinéraire rangé (lot 256) : le même GPX que « Partager le GPX », fiche en extension
 * comprise, écrit dans Téléchargements, téléphone compris (`saveToDownloads`), comme « Télécharger » d'une session.
 * Rend la phrase à montrer, succès ou échec.
 */
export const downloadRouteGpx = async (saved: SavedRoute): Promise<RouteShareNote> => {
  try {
    const { fileName, text } = await routeShareFile(saved);
    await saveToDownloads(fileName, text);
    return ROUTE_DOWNLOADED;
  } catch (err) {
    return downloadFailed(err);
  }
};

/** Phrase d'un GPX d'itinéraire bien écrit dans Téléchargements. */
export const ROUTE_DOWNLOADED: RouteShareNote = { text: 'Itinéraire enregistré dans Téléchargements.', error: false };

/** Phrase d'un téléchargement manqué, l'erreur en clair. */
export const downloadFailed = (err: unknown): RouteShareNote =>
  ({ text: `Téléchargement impossible : ${plainError(err, 'erreur inconnue')}`, error: true });
