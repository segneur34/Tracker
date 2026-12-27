import { plainError } from './platform/errorText';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './theme/tokens.css';
import './theme/base.css';
import './components/ui/ui.css';
import './components/AppShell.css';
import { confirmLeaveByBack, hasUnsavedWork, installLeaveGuard } from './hooks/leaveGuard';
import { isIntervalTimerActive, startIntervalTimer } from './hooks/useIntervalTimer';
import { startWatchTimer } from './hooks/watchTimer';
import { startLiveRecording } from './hooks/useLiveRecording';
import { startMarkGuide } from './hooks/useMarkGuide';
import { startFirstRunGuide } from './hooks/firstRunGuide';
import { startFitnessTestGuide } from './hooks/useFitnessTest';
import { startZoneAlertGuide } from './hooks/useZoneAlert';
import { startRecordingNotification } from './hooks/recordingNotification';
import { isStopwatchRunning, startStopwatchStore } from './hooks/useStopwatch';
import { getRecorderState, isRecordingActive, recoverInterruptedRecording, subscribeToRecorder } from './hooks/useRecorder';
import { retrySetAsideJournals } from './hooks/setAsideJournals';
import {
  flushBeforeExit, openLibrary, reportStartupError, runningExchange, settingsUpgraded, startIncomingFiles, startLibraryUi, startPlaceSearch, startWatchPlug,
} from './hooks/useSessionLibrary';
import { previewImageStore } from './library/previewImageStore';
import { watchCableAvailable } from './platform/watchCable';
import { importRouteGpx } from './hooks/routeFiles';
import { incomingFiles } from './platform/incomingFile';
import { startBeepSound, upgradeStoredActivities, upgradeStoredPresets } from './hooks/useSportSettings';
import { forgetFormerAnalysisTabs } from './hooks/useOpenSections';
import { startTheme } from './hooks/useTheme';
import { installBackButton } from './platform/backButton';
import { onDesktopClose } from './platform/desktopBridge';
import { appShell } from './platform/runtime';
import { isRecordingSession } from './recording/session';
import { clearStaleScreenOn, resetOrientationLock } from './platform/screen';
import { initStorage } from './platform/storage';
import { launchMark } from './core/launchTiming';

// Les imports ci-dessus sont chargés et analysés avant cette ligne : le repère « script » sépare ce temps de celui de
// l'ouverture du dossier (mesure au téléphone, `outils/banc/mesure-vignettes-tel.mjs`, lot 272a).
launchMark('script');

/**
 * Attente maximale de la mémoire avant le premier rendu. Au-delà, l'interface
 * s'affiche quand même et la liste des sessions arrive ensuite.
 */
const LIBRARY_OPEN_WAIT_MS = 1500;

// Thème posé tout de suite, sans attendre le stockage : dans le navigateur, le réglage est déjà lisible ; sur le
// téléphone, « Auto » (le défaut) suit déjà le système. Reposé une fois le stockage natif chargé.
startTheme();

// Coquille posée sur `<html>` avant le premier rendu : le programme Windows garde la barre du haut à toute largeur
// (`data-shell`, `AppShell.css`, lot 273).
document.documentElement.dataset.shell = appShell();

// Un journal mis de côté après cet instant attend le lancement suivant (`retrySetAsideJournals`).
const launchedAtMs = Date.now();

// Le stockage natif doit être en mémoire avant le premier rendu : les hooks
// le lisent pendant le rendu (`platform/storage.ts`). La mémoire aussi, si
// possible : les réglages repris de son dossier `reglages/` sont alors en place.
void initStorage()
  .then(() => {
    startTheme();
    resetOrientationLock();
    // Index des vignettes gardées, prêt avant la première liste (lot 272b).
    void previewImageStore.open();
    return Promise.race([openLibrary(), new Promise((resolve) => setTimeout(resolve, LIBRARY_OPEN_WAIT_MS))]);
  })
  .then(() => {
    // Liste d'activités et pré-réglages d'une version d'avant mis à jour, une fois les réglages du dossier repris ;
    // le fichier de l'appareil suit. Les deux mises à jour se font, d'où les deux appels avant le test. Une mise à
    // jour qui lève (réglages d'une forme inattendue) est dite, et l'interface s'affiche quand même.
    let upgradeError: unknown = null;
    const upgrade = (run: () => boolean): boolean => {
      try {
        return run();
      } catch (err) {
        upgradeError ??= err;
        return false;
      }
    };
    const activitiesUpgraded = upgrade(upgradeStoredActivities);
    const presetsUpgraded = upgrade(upgradeStoredPresets);
    if (activitiesUpgraded || presetsUpgraded) void settingsUpgraded();
    // Onglets ouverts que les analyses retenaient avant le 05/11 : effacés une fois.
    upgrade(() => {
      forgetFormerAnalysisTabs();
      return false;
    });
    // Page rechargée par le dossier que la fenêtre du premier lancement vient d'adopter : elle reprend à la suite (lot 367).
    startFirstRunGuide();
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </React.StrictMode>
    );
    startLibraryUi(isRecordingActive);
    // Montre Garmin branchée au programme Windows (lot 295) : ses sessions nouvelles rangées seules, un bandeau le dit.
    if (watchCableAvailable()) void startWatchPlug();
    // Lieu des sessions (lot 215), cherché en fond sur le serveur d'OpenStreetMap.
    startPlaceSearch();
    if (upgradeError !== null) {
      const detail = plainError(upgradeError, 'erreur inconnue');
      reportStartupError(`Réglages de l'appareil non mis à jour pour cette version : ${detail}`);
    }
    installLeaveGuard(() => appShell() === 'navigateur' && runningExchange() !== null);
    // Pendant un enregistrement, une séance du compteur ou un chrono en marche, la touche retour met l'application en
    // arrière-plan ; sinon, elle la ferme une fois les écritures en attente sur le disque, comme la croix du programme
    // Windows (lot 232).
    void installBackButton(() => isRecordingActive() || isIntervalTimerActive() || isStopwatchRunning(), confirmLeaveByBack, flushBeforeExit);
    // Un import ou une synchronisation en cours se dit avant de fermer, avec le brouillon s'il y en a un (lot 341).
    onDesktopClose(flushBeforeExit, () => {
      const enCours = runningExchange();
      return enCours === null ? null : { enCours, brouillon: hasUnsavedWork() };
    });
    // Un enregistrement coupé reprend seul si son service a survécu à la page ; sinon il est rangé, ou attend « Continuer » s'il est frais.
    const recovered = recoverInterruptedRecording();
    // Bips d'approche des balises, pendant un enregistrement de voile qui suit un parcours.
    startMarkGuide();
    // Guidage d'un test (FC max), pendant un enregistrement d'une activité de test.
    startFitnessTestGuide();
    // Bips de sortie de la zone cardiaque visée, pendant un enregistrement avec la ceinture.
    startZoneAlertGuide();
    // Compteur du fractionné, une fois l'enregistrement tranché : sa séance continue s'il a repris seul.
    const afterRecovery = () => {
      // Déjà à l'arrêt (« Arrêter » attendait la reprise) : sa séance s'arrête avec lui.
      startIntervalTimer(isRecordingSession(getRecorderState()));
      // Le même timer sur la montre, une fois le compteur en place.
      startWatchTimer();
      if (!isRecordingActive()) clearStaleScreenOn();
      // Journaux mis de côté lors d'un lancement précédent : retentés, ou rendus dans le dossier mémoire ; jamais pendant
      // un enregistrement. Celui que la reprise vient de mettre de côté attend le suivant, comme son message le dit.
      void retrySetAsideJournals(isRecordingActive, launchedAtMs);
      // Fichiers reçus d'une autre application : rangés hors enregistrement, un enregistrement repris les fait attendre.
      // Un GPX d'itinéraire va dans les itinéraires (lot 194).
      void startIncomingFiles(isRecordingActive, subscribeToRecorder, incomingFiles, importRouteGpx);
    };
    void recovered.then(afterRecovery, afterRecovery);
    // Chronomètre de la carte du compteur, repris s'il était lancé.
    startStopwatchStore();
    // Statistiques du direct, lues par la page Enregistrer et par la notification.
    startLiveRecording();
    // Notification de l'enregistrement, écran verrouillé : chiffres choisis dans Réglages.
    startRecordingNotification();
    // Son de tous les bips (grave à très aigu), choisi dans Réglages.
    startBeepSound();
  });
