import { thresholdActivityMask, thresholdExitMs, thresholdMaskOptions } from '../core/sessionStats';
import type { SportProfile, SurfProfile } from '../core/sportProfiles';
import type { CumulativeTrack, TrackPoint } from '../core/types';
import { fromDisplaySpeed } from '../core/units';
import { analyzeSurf, summarizeSurf, type SurfAnalysis, type SurfSummary } from './surfAnalysis';

/**
 * Analyse d'une session de surf telle que la page et le résumé de la
 * bibliothèque la font, pour qu'ils donnent les mêmes chiffres : masques aux
 * seuils de la session, avec l'hystérésis du profil, puis découpage.
 */

/** Réglages effectifs d'une session, dans l'unité des seuils du profil (`thresholdUnit`). */
export interface SurfSessionSettings {
  /** Seuil de la glisse : de vague sans foil, de vol sur foil. */
  threshold: number;
  foil: boolean;
  /** Seuil de vague sur foil, de la session ou du pré-réglage de son activité ; `null` : celui du profil. Ignoré sans foil. */
  waveThreshold: number | null;
  /**
   * Sens des vagues saisi, cap vers lequel elles vont, en degrés ; `null` ou
   * absent : estimé sur la trace (le direct de l'enregistrement ne le donne pas).
   */
  waveDirectionDeg?: number | null;
}

export interface SurfSessionResult {
  /** Masque au seuil de la glisse : la vague, ou le vol sur foil. */
  rideMask: boolean[];
  analysis: SurfAnalysis;
  summary: SurfSummary;
}

/** Seuil de vague sur foil effectif, dans l'unité du profil. */
export const effectiveWaveThreshold = (surf: SurfProfile, waveThreshold: number | null): number =>
  waveThreshold ?? surf.foilWaveThreshold;

export const runSurfSession = (
  track: TrackPoint[], cum: CumulativeTrack, profile: SportProfile & { surf: SurfProfile }, settings: SurfSessionSettings
): SurfSessionResult => {
  // Masques au seuil, comme partout (`thresholdActivityMask`) : un seuil à 0 tombe au plancher d'arrêt,
  // un trou de la trace (GPS caché par le corps) n'est en glisse que s'il avance à la détente basse.
  const waveThreshold = settings.foil ? effectiveWaveThreshold(profile.surf, settings.waveThreshold) : null;
  const rideMask = thresholdActivityMask(track, profile, settings.threshold);
  const waveMask = waveThreshold === null ? null : thresholdActivityMask(track, profile, waveThreshold);
  // Un seul plancher d'arrêt (Q43) : celui du profil, pour l'attente comme pour le masque.
  const stillMs = fromDisplaySpeed(profile.stillThreshold, profile.thresholdUnit);
  // Détentes basses des masques : le début d'une glisse remonte jusqu'à celle où elle finit.
  const analysis = analyzeSurf(track, cum, rideMask, waveMask, {
    ...profile.surf, maxGapS: profile.maxGapS, maxSpeedWindowS: profile.maxSpeedWindowS, stillMs,
    rideExitMs: thresholdExitMs(profile, settings.threshold),
    waveEnterMs: waveThreshold === null ? null : thresholdMaskOptions(profile, waveThreshold).enterThresholdMs,
    waveExitMs: waveThreshold === null ? null : thresholdExitMs(profile, waveThreshold),
    waveDirectionDeg: settings.waveDirectionDeg ?? null,
  });
  return { rideMask, analysis, summary: summarizeSurf(track, cum, analysis, stillMs) };
};

/** Profil d'un calcul de surf, ou `null` pour un autre calcul. */
export const surfProfileOf = (profile: SportProfile): (SportProfile & { surf: SurfProfile }) | null =>
  profile.surf ? (profile as SportProfile & { surf: SurfProfile }) : null;
