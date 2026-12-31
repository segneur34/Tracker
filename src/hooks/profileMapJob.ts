import type { Activity } from '../core/activities';
import { STORAGE_KEYS } from '../core/storageKeys';
import { sportTreatment, type SportFamily, type Treatment } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { outingFingerprint, type OutingTrack } from '../library/outingTrack';
import { outingsOf } from '../library/outingsView';
import { previewKey } from '../library/previewTracks';
import { parseProfileMap, profileMapDocument, profileMapDue, type ProfileMapDocument, type ProfileMapFrames, type ProfileMapSource } from '../library/profileMap';
import type { LibrarySession } from '../library/record';
import { outingTrackStore } from '../library/outingTrackStore';
import { runInWorker } from '../library/trackWorkerClient';
import { isForeground, onBackground, onForeground } from '../platform/screen';
import { jsonStore } from '../platform/storage';
import { readOutingTracks, type OutingSource } from './outingTrackQueue';
import { readLibraryState, type LibraryState } from './useSessionLibrary';

/**
 * Calcul de la carte des activités du Profil (élément 381), sans React : à un
 * moment calme, si elle est à refaire (`profileMapDue`, une fois par mois
 * environ), les traces réduites qui manquent sont lues une fois, la zone et les
 * traces choisies dans le worker, et le résultat gardé sur l'appareil. Rien ne
 * se calcule à l'ouverture du Profil, qui ne fait que relire ce document.
 */

/** Calme avant de commencer (ms) : bibliothèque prête, rien d'enregistré, page à l'écran. */
export const PROFILE_MAP_CALM_MS = 20_000;

/** Carte gardée ; `null` si elle manque ou ne se lit pas. */
export const readProfileMap = (): ProfileMapDocument | null => parseProfileMap(jsonStore.read<unknown>(STORAGE_KEYS.carteProfil));

/** Bibliothèque lue, telle que l'accueil la montre : une sortie d'une activité ou d'une famille cachée n'y compte pas. */
export interface ProfileMapLibrary {
  sessions: readonly Pick<LibrarySession, 'file' | 'record'>[];
  activities: Activity[];
  isShown: (activity: Activity) => boolean;
  folderLabel: string | null;
}

/** Une sortie qui a une trace. */
export interface ProfileMapOuting {
  file: string;
  fp: string;
  family: SportFamily;
  practice: Treatment;
  activityId: string;
  sport: SportType | null;
}

/** Sorties visibles qui ont une trace, par fichier. */
export const profileMapOutings = ({ sessions, activities, isShown }: ProfileMapLibrary): Map<string, ProfileMapOuting> =>
  new Map(outingsOf(sessions, activities, isShown).filter(({ start }) => start !== null).map(({ file, family, activity, session: { record } }) =>
    [file, {
      file, fp: outingFingerprint(record.summary), family, practice: sportTreatment(activity.base), activityId: activity.id, sport: record.sport,
    }]));

export interface ProfileMapJobDeps {
  readDocument(): ProfileMapDocument | null;
  writeDocument(doc: ProfileMapDocument): void;
  /** Traces réduites des sorties ; `null` si `signal` est coupé avant la fin. */
  readTracks(sources: readonly OutingSource[], signal: AbortSignal): Promise<ReadonlyMap<string, OutingTrack> | null>;
  choose(sources: readonly ProfileMapSource[]): Promise<ProfileMapFrames | null>;
  /** La bibliothèque est-elle encore celle-ci, lue en entier ? Sinon, aucun ménage. */
  isComplete(library: ProfileMapLibrary): boolean;
  /** Oublie les traces réduites gardées des sessions que `files` ne porte plus. */
  forgetTracks(folderLabel: string | null, files: readonly string[]): Promise<void>;
  isForeground(): boolean;
  onForeground(listener: () => void): () => void;
  onBackground(listener: () => void): () => void;
}

/** Champs de la bibliothèque qui disent si sa liste est entière. */
export type LibraryProgress = Pick<LibraryState, 'status' | 'scanning' | 'refreshing' | 'importing' | 'error' | 'folderLabel'>
  & { sessions: ProfileMapLibrary['sessions'] };

/**
 * `library` est-elle la bibliothèque du moment, entière ? Non pendant une ouverture, un balayage, une relecture ou un
 * import, après une erreur (un balayage interrompu laisse des sessions de côté), d'un autre dossier, ou changée depuis.
 */
export const isLibraryComplete = ({ sessions, folderLabel }: ProfileMapLibrary, now: LibraryProgress): boolean =>
  now.status === 'ready' && now.scanning === null && !now.refreshing && !now.importing && now.error === null
  && now.folderLabel === folderLabel && now.sessions === sessions && sessions.length > 0;

const DEVICE_DEPS: ProfileMapJobDeps = {
  readDocument: readProfileMap,
  writeDocument: (doc) => jsonStore.write(STORAGE_KEYS.carteProfil, doc),
  readTracks: readOutingTracks,
  choose: (sources) => runInWorker('profileMap', '', { sources }),
  isComplete: (library) => isLibraryComplete(library, readLibraryState()),
  forgetTracks: outingTrackStore.prune,
  isForeground,
  onForeground,
  onBackground,
};

/**
 * Refait la carte si elle est à refaire ; ne garde rien si `signal` est coupé en route. Les traces lues remplissent le
 * magasin de `/carte` sans qu'on ouvre cette page : le même ménage (`usePreviewCleanup`) suit donc la lecture, sur
 * toutes les sessions, celles d'une activité cachée comprises.
 */
const refreshMap = async (library: ProfileMapLibrary, deps: ProfileMapJobDeps, signal: AbortSignal): Promise<void> => {
  const { folderLabel } = library;
  const outings = profileMapOutings(library);
  if (outings.size === 0 || !profileMapDue(deps.readDocument(), folderLabel, outings, Date.now())) return;
  const tracks = await deps.readTracks(
    [...outings.values()].map(({ file, fp, sport }) => ({ file, key: previewKey(folderLabel, file), fp, sport })), signal);
  if (!tracks || signal.aborted) return;
  if (deps.isComplete(library)) await deps.forgetTracks(folderLabel, library.sessions.map(({ file }) => file));
  if (signal.aborted) return;
  const sources = [...outings.values()].flatMap(({ file, fp, family, practice, activityId }): ProfileMapSource[] => {
    const track = tracks.get(file);
    return track ? [{ file, fp, family, practice, activityId, track }] : [];
  });
  const frames = await deps.choose(sources);
  if (!signal.aborted) deps.writeDocument(profileMapDocument(frames, folderLabel, Date.now()));
};

/**
 * Attend `calmMs` de calme, page à l'écran, puis refait la carte s'il le faut. Rend l'arrêt, à appeler dès que le calme
 * cesse (enregistrement, bibliothèque changée) : la lecture en cours s'arrête après sa sortie, et la suivante reprend là.
 * La page qui se cache arrête de même, et le calme se compte de nouveau à son retour.
 */
export const startProfileMapJob = (library: ProfileMapLibrary, deps: ProfileMapJobDeps = DEVICE_DEPS, calmMs = PROFILE_MAP_CALM_MS): (() => void) => {
  /** Défait l'étape en cours : attente du calme, calcul, ou attente du retour de la page. */
  let leave: () => void = () => undefined;
  const wait = (): void => {
    const timer = setTimeout(() => (deps.isForeground() ? run() : waitForReturn()), calmMs);
    leave = () => clearTimeout(timer);
  };
  const waitForReturn = (): void => {
    const unsubscribe = deps.onForeground(() => {
      unsubscribe();
      wait();
    });
    leave = unsubscribe;
  };
  const run = (): void => {
    const controller = new AbortController();
    const unsubscribe = deps.onBackground(() => {
      leave();
      waitForReturn();
    });
    leave = () => {
      controller.abort();
      unsubscribe();
    };
    // Un calcul refusé (worker arrêté à son échéance) : la carte d'avant reste, retenté au lancement suivant.
    void refreshMap(library, deps, controller.signal).catch(() => undefined).finally(unsubscribe);
  };
  wait();
  return () => leave();
};
