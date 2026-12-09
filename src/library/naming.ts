import { formatLocalDate } from '../core/calendar';
import type { SportType } from '../core/types';
import { isSportType } from '../core/sportProfiles';
import { imuFileName, recordFileName } from './record';

/**
 * Nom et support d'un GPX qui entre dans la mémoire.
 *
 * Un GPX importé est renommé comme une session enregistrée
 * (`sessionFileName`) : la liste des fichiers se lit alors dans l'ordre des
 * dates. Son support vient de la balise `<type>` de la trace quand on la
 * reconnaît ; sinon il reste inconnu et la session attend d'être classée.
 */

/**
 * Nom libre pour une session dans `sessions/` : `nom.gpx`, sinon `nom-2.gpx`,
 * `nom-3.gpx`… Le nom n'est libre que si sa fiche l'est aussi. La comparaison
 * ignore la casse, comme le système de fichiers de Windows.
 */
export const uniqueSessionFileName = (gpxName: string, taken: Iterable<string>): string => {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  // Ni le GPX, ni sa fiche, ni ses capteurs : un fichier resté seul ne doit pas être repris par une autre session.
  const isFree = (name: string) =>
    !used.has(name.toLowerCase()) && !used.has(recordFileName(name).toLowerCase()) && !used.has(imuFileName(name).toLowerCase());
  if (isFree(gpxName)) return gpxName;
  const base = gpxName.replace(/\.gpx$/i, '');
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}.gpx`;
    if (isFree(candidate)) return candidate;
  }
};

/**
 * Nom du GPX téléchargé d'une session nommée, sans extension :
 * `2026-10-10 Wingfoil - Carnon`, pour la retrouver dans Téléchargements. La
 * date est celle du début de la session (heure locale), sinon le préfixe daté
 * de son nom de fichier ; sans l'un ni l'autre, ni activité, il reste le nom.
 */
export const downloadBaseName = (sessionName: string, activityName: string | null, startMs: number | null, fileName: string): string => {
  const d = startMs === null ? null : new Date(startMs);
  const date = d ? formatLocalDate(d.getTime()) : /^(\d{4}-\d{2}-\d{2})/.exec(fileName)?.[1];
  const label = activityName ? `${activityName} - ${sessionName.trim()}` : sessionName.trim();
  return date ? `${date} ${label}` : label;
};

/**
 * Types d'activité des autres applications, ramenés à nos supports. Les clés
 * sont en minuscules, sans espace ni tiret ni souligné : `Trail Running`,
 * `trail_running` et `trail-running` se lisent `trailrunning`.
 */
const FOREIGN_TYPES: Record<string, SportType> = {
  running: 'running',
  run: 'running',
  trailrunning: 'running',
  treadmillrunning: 'running',
  course: 'running',
  // Marche, randonnée et montagne à pied (profils natifs de Garmin, lot 295) : le calcul de la course ; l'activité
  // « Marche » vient du sport du FIT (`fitToGpx`).
  walking: 'running',
  walk: 'running',
  hiking: 'running',
  hike: 'running',
  mountaineering: 'running',
  windsurfing: 'windsurf',
  windsurf: 'windsurf',
  kitesurfing: 'kite',
  kitesurf: 'kite',
  kiteboarding: 'kite',
  sailing: 'bateau',
  sail: 'bateau',
  voile: 'bateau',
  wingfoiling: 'wingfoil',
  wingfoil: 'wingfoil',
  cycling: 'cycling',
  biking: 'cycling',
  bike: 'cycling',
  ride: 'cycling',
  roadcycling: 'cycling',
  roadbiking: 'cycling',
  mountainbiking: 'cycling',
  gravelcycling: 'cycling',
  ebikeride: 'cycling',
  ebiking: 'cycling',
  velo: 'cycling',
  surfing: 'surf',
  surf: 'surf',
  surffoiling: 'surf',
  foilsurfing: 'surf',
  // Pagaie, debout ou assis (paddle, kayak, canoë des profils natifs de Garmin, lot 295) : le calcul du surf.
  paddling: 'surf',
  standuppaddleboarding: 'surf',
  kayaking: 'surf',
  canoeing: 'surf',
};

/** Support deviné depuis la balise `<type>` d'un GPX, ou `null`. */
export const guessSport = (gpxType: string | undefined): SportType | null => {
  if (!gpxType) return null;
  const raw = gpxType.trim();
  if (isSportType(raw)) return raw;
  return FOREIGN_TYPES[raw.toLowerCase().replace(/[\s_-]/g, '')] ?? null;
};
