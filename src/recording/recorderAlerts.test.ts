import { describe, expect, it } from 'vitest';
import {
  ALERT_ORDER, BELT_LOST_ERROR, GPS_LOST_ERROR, NO_ALERTS, NOTIFICATIONS_OFF_WARNING, joinMessages, recorderAlertText, withAlert,
  type RecorderAlerts,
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

  it('deux messages à la suite, l\'un ou l\'autre absent', () => {
    expect(joinMessages('Un.', 'Deux.')).toBe('Un. Deux.');
    expect(joinMessages(undefined, 'Deux.')).toBe('Deux.');
    expect(joinMessages('Un.', null)).toBe('Un.');
    expect(joinMessages(null, undefined)).toBeNull();
  });
});
