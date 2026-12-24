import { describe, expect, it } from 'vitest';
import {
  ALERT_ORDER, BELT_LOST_ERROR, GPS_LOST_ERROR, NO_ALERTS, NOTIFICATIONS_OFF_WARNING, gpxFailureText, joinMessages, rangeFailureText, recorderAlertText,
  unrangedSessionText, withAlert, type RecorderAlerts,
} from './recorderAlerts';

describe('alerte de la page Enregistrer, par cause (lot 313)', () => {
  it("aucune cause : pas d'alerte", () => {
    expect(recorderAlertText(NO_ALERTS)).toBeNull();
    expect(recorderAlertText({ gps: '', belt: '   ' })).toBeNull();
  });

  it("ordre fixe, quel que soit l'ordre d'écriture", () => {
    let a: RecorderAlerts = NO_ALERTS;
    a = withAlert(a, 'belt', BELT_LOST_ERROR);
    a = withAlert(a, 'gps', GPS_LOST_ERROR);
    a = withAlert(a, 'notifications', NOTIFICATIONS_OFF_WARNING);
    a = withAlert(a, 'journal', 'Journal mis de côté.');
    expect(recorderAlertText(a)).toBe(`Journal mis de côté. ${NOTIFICATIONS_OFF_WARNING} ${GPS_LOST_ERROR} ${BELT_LOST_ERROR}`);
    let b: RecorderAlerts = NO_ALERTS;
    for (const cause of [...ALERT_ORDER].reverse()) b = withAlert(b, cause, cause);
    expect(recorderAlertText(b)).toBe(ALERT_ORDER.join(' '));
  });

  it('retirer une cause laisse les autres', () => {
    let a: RecorderAlerts = withAlert(withAlert(withAlert(NO_ALERTS, 'source', 'Localisation coupée'), 'gps', GPS_LOST_ERROR), 'belt', BELT_LOST_ERROR);
    a = withAlert(a, 'source', null);
    expect(recorderAlertText(a)).toBe(`${GPS_LOST_ERROR} ${BELT_LOST_ERROR}`);
    expect('source' in a).toBe(false);
    a = withAlert(a, 'gps', '');
    expect(recorderAlertText(a)).toBe(BELT_LOST_ERROR);
  });

  it('une cause reposée remplace son seul texte', () => {
    const a = withAlert(withAlert(withAlert(NO_ALERTS, 'sensors', 'Capteurs : un'), 'gps', GPS_LOST_ERROR), 'sensors', 'Capteurs : deux');
    expect(recorderAlertText(a)).toBe(`Capteurs : deux ${GPS_LOST_ERROR}`);
  });

  it('même objet si rien ne change', () => {
    const a = withAlert(NO_ALERTS, 'gps', GPS_LOST_ERROR);
    expect(withAlert(a, 'gps', GPS_LOST_ERROR)).toBe(a);
    expect(withAlert(a, 'belt', null)).toBe(a);
    expect(withAlert(NO_ALERTS, 'journal', null)).toBe(NO_ALERTS);
    expect(withAlert(a, 'gps', null)).not.toBe(a);
  });

  it('session pas rangée, journal entier sur l\'appareil : les phrases d\'avant, au mot près', () => {
    expect(rangeFailureText('écriture refusée', true))
      .toBe("Rangement de la session impossible : écriture refusée. Rien n'est perdu, son journal reste sur l'appareil.");
    expect(rangeFailureText(null, true)).toBe(
      "Rangement de la session trop long : réessayez, ou il sera repris à la prochaine ouverture de l'application. Rien n'est perdu, son journal reste sur l'appareil."
    );
    expect(gpxFailureText('texte trop long', true))
      .toBe('Construction du GPX impossible : texte trop long. Le journal est gardé et sera repris au prochain démarrage.');
  });

  it('journal pas entier (stockage plein, lot 338) : plus rien de rassurant, ne pas fermer et libérer de la place', () => {
    const warning = "Une partie de la trace n'est pas encore écrite sur l'appareil : ne fermez pas l'application, libérez de la place, puis « Réessayer »";
    expect(unrangedSessionText(false)).toBe(warning);
    expect(rangeFailureText('ENOSPC', false)).toBe(`Rangement de la session impossible : ENOSPC. ${warning}.`);
    expect(rangeFailureText(null, false)).toBe(`Rangement de la session trop long. ${warning}.`);
    for (const text of [rangeFailureText('ENOSPC', false), rangeFailureText(null, false)]) expect(text).not.toMatch(/Rien n'est perdu|prochaine ouverture/);
    expect(gpxFailureText('texte trop long', false)).toBe(
      "Construction du GPX impossible : texte trop long. Le journal est gardé et sera repris au prochain démarrage, mais la fin de la trace n'a pas pu y être écrite."
    );
  });

  it('deux messages à la suite, l\'un ou l\'autre absent', () => {
    expect(joinMessages('Un.', 'Deux.')).toBe('Un. Deux.');
    expect(joinMessages(undefined, 'Deux.')).toBe('Deux.');
    expect(joinMessages('Un.', null)).toBe('Un.');
    expect(joinMessages(null, undefined)).toBeNull();
  });
});
