import { getSportProfile, UNCLASSIFIED_PROFILE } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import type { HeartDevice, WatchHeart } from '../core/watchHeartRate';
import type { SessionRecord } from './record';

/**
 * FC de la montre d'une session du téléphone, du côté de sa fiche (lot 296, étape 2) : ce que l'analyse et le résumé en
 * lisent, et d'où une trace doit venir pour que sa FC soit celle d'une montre. Les calculs sont dans
 * `core/watchHeartRate.ts`, la pose dans `hooks/sessionLibrary/watchHeart.ts`.
 */

/** Trou de FC admis pour un calcul (`HeartRateProfile.gapS`) ; celui de référence sans calcul connu. */
export const heartRateGapS = (sport: SportType | null): number =>
  (sport === null ? UNCLASSIFIED_PROFILE : getSportProfile(sport)).heartRate.gapS;

/**
 * FC à poser sur la trace d'une session, tirée de sa fiche entière ; `null` : celle de son GPX. L'origine et les mesures
 * vont ensemble : l'une sans l'autre (fiche abîmée, ou d'une version plus récente) ne pose rien.
 */
export const watchHeartOf = (record: Partial<Pick<SessionRecord, 'hrSource' | 'watchHr'>>, sport: SportType | null): WatchHeart | null =>
  record.hrSource && record.watchHr ? { hr: record.watchHr, gapS: heartRateGapS(sport) } : null;

/**
 * Appareil d'où vient la FC d'une session (lot 341) : la montre si sa FC y est posée, sinon celui de l'enregistrement ;
 * `null` : la fiche ne le dit pas, et la FC se lit comme avant.
 */
export const heartOriginOf = ({ hrSource, hrDevice }: Partial<Pick<SessionRecord, 'hrSource' | 'hrDevice'>>): HeartDevice | null =>
  hrSource ? 'montre' : hrDevice ?? null;

/** Le même, pour la trace affichée par une analyse : `hrFromWatch` dit si la FC de la montre y est posée, sinon c'est celle du GPX. */
export const shownHeartOrigin = (hrFromWatch: boolean, record: Pick<SessionRecord, 'hrDevice'> | null | undefined): HeartDevice | null =>
  hrFromWatch ? 'montre' : record?.hrDevice ?? null;

const CREATOR = /<gpx\b[^>]*?\bcreator="([^"]*)"/;
const POINT_TIME = /<trkpt\b[^>]*>[\s\S]*?<time>([^<]*)<\/time>/g;

/**
 * Vrai si la FC de ce GPX vient d'une montre, sans doute possible : converti d'un FIT par Tracker (`fitToGpx` : aucun
 * cap, et des heures à la seconde ronde, celles du FIT), ou écrit par Garmin. Un enregistrement du téléphone porte un cap
 * et des millisecondes ; un GPX d'un autre service (Strava, Komoot…) ne dit pas d'où il vient : refusé. La reprise de la
 * corbeille range la trace de toute session importée : c'est elle que ce test écarte.
 */
export const isWatchGpx = (gpx: string): boolean => {
  const creator = CREATOR.exec(gpx)?.[1] ?? '';
  if (/^garmin/i.test(creator)) return true;
  if (creator !== 'Tracker' || gpx.includes(':course>')) return false;
  let points = 0;
  for (const [, time] of gpx.matchAll(POINT_TIME)) {
    if (!/T\d\d:\d\d:\d\d(?:\.0+)?Z$/.test(time)) return false;
    points += 1;
  }
  return points > 0;
};

/**
 * Vrai si ce GPX prouve à lui seul qu'un téléphone l'a enregistré (lot 391) : écrit par Tracker, avec un cap ou une heure
 * qui n'est pas à la seconde ronde, ce qu'un FIT converti n'a jamais (`isWatchGpx`). Sans l'un ni l'autre, on ne sait pas : faux.
 */
export const isPhoneGpx = (gpx: string): boolean =>
  CREATOR.exec(gpx)?.[1] === 'Tracker' && (gpx.includes(':course>') || /<time>[\d-]+T\d\d:\d\d:\d\d\.\d*[1-9]\d*Z<\/time>/.test(gpx));
