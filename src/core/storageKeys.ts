/**
 * Clés du stockage de l'appareil (`platform/storage.ts`, `jsonStore`), toutes au même endroit (lot 252) : la remise à
 * zéro de Réglages › Mémoire doit les connaître toutes pour les classer (`library/resetPlan.ts`, `KEY_CLASSES`), et une
 * clé ajoutée ailleurs lui échapperait. Le texte de chaque clé est celui que l'appareil a déjà rangé : il ne change
 * jamais (un test le fige), sinon les réglages rangés sous l'ancien nom seraient perdus. Une clé neuve s'ajoute ici,
 * et nulle part ailleurs (`architecture.test.ts` refuse un texte `'tracker.…'` hors de ce fichier).
 */
export const STORAGE_KEYS = {
  /** Activités et leurs réglages, séances du compteur, matériel, son des bips (`hooks/useSportSettings.ts`). */
  sportSettings: 'tracker.sportSettings',
  /** Profil du pratiquant : pseudo, photo, mesures, FC (`hooks/useRunnerProfile.ts`). */
  runnerProfile: 'tracker.runnerProfile',
  /** Thème : clair, sombre, auto, économe (`theme/theme.ts`). */
  theme: 'tracker.theme',
  /** Onglets et sections ouverts des analyses et de Réglages (`hooks/useOpenSections.ts`). */
  sections: 'tracker.sections',
  /** Choix d'affichage du Profil (`pages/ProfilePage.tsx`, `components/ProfileRoot.tsx`). */
  profil: 'tracker.profil',
  /** Leçons du jour lues ou coupées (`hooks/useTutorials.ts`). */
  tutoriels: 'tracker.tutoriels',
  /** Choix d'affichage de Statistiques (`pages/StatisticsPage.tsx`). */
  statistiques: 'tracker.statistiques',
  /** Tailles mémorisées des panneaux (`components/ResizablePanel.tsx`). */
  panelSizes: 'tracker.panelSizes',
  /** Choix de l'image de partage, par activité (`components/ShareDialog.tsx`). */
  partage: 'tracker.partage',
  /** Fiches des sessions gardées entre deux lancements, par dossier (`hooks/sessionLibrary/cache.ts`). */
  libraryCache: 'tracker.libraryCache',
  /** Instant du dernier changement des réglages de l'appareil (`hooks/sessionLibrary/deviceSettings.ts`). */
  settingsSavedAt: 'tracker.settingsSavedAt',
  /** Identifiant de l'appareil, tiré au hasard. */
  deviceId: 'tracker.deviceId',
  /** Nom de l'appareil, celui de son fichier de réglages. */
  deviceName: 'tracker.deviceName',
  /** Ancienne liste des fichiers de réglages déjà vus, relue seulement. */
  seenSettingsFiles: 'tracker.seenSettingsFiles',
  /** Réponses au bandeau « Les réglages de … sont différents » (lot 294). */
  answeredSettings: 'tracker.answeredSettings',
  /** Dates du matériel, des séances gardées, des tests et du profil changés ici, fondus d'un appareil à l'autre (lot 361). */
  settingsEdits: 'tracker.settingsEdits',
  /** Réglages au dernier calcul des résumés (`hooks/sessionLibrary/summarySettings.ts`). */
  summaryGestures: 'tracker.summaryGestures',
  /** Anciennes notes de voile rangées sur l'appareil, relues pour les reporter dans les fiches. */
  sailingNotes: 'tracker.sailingNotes',
  /** Trace suivie pendant l'enregistrement (`hooks/useFollowedTrace.ts`). */
  followedTrace: 'tracker.followedTrace',
  /** Séance du compteur en cours (`hooks/useIntervalTimer.ts`). */
  intervalRun: 'tracker.intervalRun',
  /** Dernier timer arrêté, pour la montre qui l'ignore encore (`hooks/watchTimer.ts`). */
  watchClosedTimer: 'tracker.watchClosedTimer',
  /** Dernière sortie partagée avec la montre et dernière fin voulue ici (`hooks/watchRecording.ts`, élément 377). */
  watchDeparture: 'tracker.watchDeparture',
  /** Chronomètre en cours (`hooks/useStopwatch.ts`). */
  stopwatch: 'tracker.stopwatch',
  /** Fond des cartes par famille (`hooks/useMapBase.ts`). */
  fondCarte: 'tracker.fondCarte',
  /** Carte du direct orientée dans le sens de la marche (`hooks/useMapOrientation.ts`). */
  carteOrientee: 'tracker.carteOrientee',
  /** Tests de FC repos de l'appareil (`library/restingHrStore.ts`). */
  restingHr: 'tracker.restingHr',
  /** Choix de la page de planification (`pages/PlanningPage.tsx`). */
  planning: 'tracker.planning',
  /** Tri de la liste des itinéraires (`pages/RoutesPage.tsx`). */
  routeList: 'tracker.routeList',
  /** Profil de calcul d'itinéraire déposé chez BRouter (`hooks/usePlannedRoute.ts`). */
  brouterProfile: 'tracker.brouterProfile',
  /** Ancienne ceinture cardio retenue, une seule (`platform/heartRate.ts`). */
  heartRateBelt: 'tracker.heartRateBelt',
  /** Ceintures cardio retenues (`platform/heartRate.ts`). */
  heartRateBelts: 'tracker.heartRateBelts',
  /** Dossier mémoire désigné sur le téléphone (`platform/memoryFolder.ts`) : jamais effacé par la remise à zéro. */
  memoryFolder: 'tracker.memoryFolder',
  /** Version à laquelle la carte des autorisations a été vue (`platform/permissions.ts`). */
  permissionsSeenVersion: 'tracker.permissionsSeenVersion',
  /** Réglage du démarrage automatique de Xiaomi déjà ouvert (`platform/permissions.ts`). */
  autostartOpened: 'tracker.autostartOpened',
  /** Plafond des cartes gardées (`platform/tileCache.ts`). */
  tileCache: 'tracker.tileCache',
  /** Adresses des tuiles choisies par fond (`platform/tileCache.ts`). */
  tileUrls: 'tracker.tileUrls',
  /** Case « Chercher le lieu des sessions » (`hooks/usePlaceSearch.ts`). */
  rechercheLieu: 'tracker.rechercheLieu',
  /** Zone cardio visée par l'alerte du direct (`hooks/useZoneAlert.ts`). */
  zoneAlertTarget: 'tracker.zoneAlertTarget',
  /** Brouillons des analyses, gardés jusqu'à « Enregistrer la session » (`hooks/sessionDraftStore.ts`). */
  brouillons: 'tracker.brouillons',
  /** Itinéraire en cours de la planification, gardé jusqu'à « Enregistrer » ou « Tout effacer » (`hooks/routeDraftStore.ts`). */
  itineraireEnCours: 'tracker.itineraireEnCours',
  /** Sessions importées de la montre branchée au PC, par leur début (`hooks/sessionLibrary/watchPlug.ts`, lot 306). */
  montreImports: 'tracker.montreImports',
  /** Installation du programme Windows commencée et pas finie (`hooks/firstRunGuide.ts`, lot 367). */
  premierLancement: 'tracker.premierLancement',
  /** Carte des activités du Profil : zone et traces choisies au dernier calcul (`library/profileMap.ts`, élément 381). */
  carteProfil: 'tracker.carteProfil',
} as const;

export type StorageKeyName = keyof typeof STORAGE_KEYS;

/** Début commun de toutes les clés de l'application : la remise à zéro reconnaît par lui une clé ancienne. */
export const STORAGE_KEY_PREFIX = 'tracker.';
