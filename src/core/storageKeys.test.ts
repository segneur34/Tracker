import { describe, expect, it } from 'vitest';
import { STORAGE_KEY_PREFIX, STORAGE_KEYS } from './storageKeys';

describe('clés du stockage de l’appareil', () => {
  it('le texte de chaque clé est figé : changer un nom perdrait ce que l’appareil a rangé', () => {
    expect(STORAGE_KEYS).toEqual({
      sportSettings: 'tracker.sportSettings',
      runnerProfile: 'tracker.runnerProfile',
      theme: 'tracker.theme',
      sections: 'tracker.sections',
      profil: 'tracker.profil',
      tutoriels: 'tracker.tutoriels',
      statistiques: 'tracker.statistiques',
      panelSizes: 'tracker.panelSizes',
      partage: 'tracker.partage',
      libraryCache: 'tracker.libraryCache',
      settingsSavedAt: 'tracker.settingsSavedAt',
      deviceId: 'tracker.deviceId',
      deviceName: 'tracker.deviceName',
      seenSettingsFiles: 'tracker.seenSettingsFiles',
      answeredSettings: 'tracker.answeredSettings',
      settingsEdits: 'tracker.settingsEdits',
      summaryGestures: 'tracker.summaryGestures',
      sailingNotes: 'tracker.sailingNotes',
      followedTrace: 'tracker.followedTrace',
      intervalRun: 'tracker.intervalRun',
      watchClosedTimer: 'tracker.watchClosedTimer',
      watchDeparture: 'tracker.watchDeparture',
      stopwatch: 'tracker.stopwatch',
      fondCarte: 'tracker.fondCarte',
      carteOrientee: 'tracker.carteOrientee',
      restingHr: 'tracker.restingHr',
      planning: 'tracker.planning',
      routeList: 'tracker.routeList',
      brouterProfile: 'tracker.brouterProfile',
      heartRateBelt: 'tracker.heartRateBelt',
      heartRateBelts: 'tracker.heartRateBelts',
      memoryFolder: 'tracker.memoryFolder',
      permissionsSeenVersion: 'tracker.permissionsSeenVersion',
      autostartOpened: 'tracker.autostartOpened',
      tileCache: 'tracker.tileCache',
      tileUrls: 'tracker.tileUrls',
      rechercheLieu: 'tracker.rechercheLieu',
      zoneAlertTarget: 'tracker.zoneAlertTarget',
      brouillons: 'tracker.brouillons',
      itineraireEnCours: 'tracker.itineraireEnCours',
      montreImports: 'tracker.montreImports',
      premierLancement: 'tracker.premierLancement',
      carteProfil: 'tracker.carteProfil',
    });
  });

  it('toutes portent le préfixe et aucune ne se répète', () => {
    const values = Object.values(STORAGE_KEYS);
    expect(values.every((key) => key.startsWith(STORAGE_KEY_PREFIX))).toBe(true);
    expect(new Set(values).size).toBe(values.length);
  });
});
