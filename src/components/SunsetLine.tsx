import { arrivalNearSunset, isSunsetSoon, sunsetMs } from '../core/sunset';
import { formatTimeOfDay } from '../core/units';
import { useFollowedTrace } from '../hooks/useFollowedTrace';
import { useNow } from '../hooks/useNow';
import { getLivePosition } from '../hooks/useRecorder';
import { useLibrarySelector } from '../hooks/useSessionLibrary';

/**
 * Coucher du soleil (lot 344) : une ligne de texte, jamais une alerte. Composants à part, relus à chaque minute, pour
 * ne pas redessiner la page qui les porte.
 */

/** Période de relecture de l'heure. */
const REFRESH_MS = 60_000;

/** « 17:12 », à l'heure de l'appareil. */
const hourMinute = (ms: number): string => formatTimeOfDay(ms).slice(0, 5);

/**
 * Page Enregistrer : l'heure du coucher, dans les trois heures qui le précèdent. Le lieu est une position déjà connue,
 * jamais demandée pour cela : celle de l'enregistrement en cours, sinon le départ de la trace suivie, sinon celui de
 * la dernière session rangée ; rien sans aucune des trois. La ligne reste montée, vide hors de ces heures : sa hauteur
 * est gardée (`rec-footnote--sunset`), aucun bouton ne bouge sous le doigt quand le texte paraît ou s'en va.
 */
export function RecordingSunset() {
  const nowMs = useNow(REFRESH_MS);
  const followedStart = useFollowedTrace()?.points[0];
  const lastStart = useLibrarySelector((s) => s.sessions.find((session) => session.record.summary.start)?.record.summary.start);
  const place = getLivePosition() ?? followedStart ?? lastStart;
  const sunset = place ? sunsetMs(place.lat, place.lon, nowMs) : null;
  return (
    <p className="rec-footnote rec-footnote--sunset" data-soleil>
      {isSunsetSoon(nowMs, sunset) && `Coucher du soleil : ${hourMinute(sunset)}`}
    </p>
  );
}

/**
 * Planifier : l'heure du retour (ou de l'arrivée, hors boucle) pour un départ maintenant et celle du coucher au
 * départ de l'itinéraire, si l'une approche de l'autre (`arrivalNearSunset`).
 */
export function DepartureSunset({ start, durationS, loop }: { start: { lat: number; lon: number }; durationS: number; loop: boolean }) {
  const nowMs = useNow(REFRESH_MS);
  const near = arrivalNearSunset(nowMs, durationS, sunsetMs(start.lat, start.lon, nowMs));
  if (!near) return null;
  return (
    <p className="plan-note" data-soleil>
      Départ maintenant : {loop ? 'retour' : 'arrivée'} vers {hourMinute(near.arrivalMs)}, coucher du soleil à {hourMinute(near.sunsetMs)}
    </p>
  );
}
