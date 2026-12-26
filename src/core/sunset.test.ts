import { describe, expect, it } from 'vitest';
import { arrivalNearSunset, isSunsetSoon, sunsetMs } from './sunset';
import { formatTimeOfDay } from './units';

/**
 * Heures publiées : United States Naval Observatory, service « Complete Sun and Moon Data for One Day »,
 * https://aa.usno.navy.mil/api/rstt/oneday?date=AAAA-MM-JJ&coords=lat,lon&tz=0, champ « Set » du soleil, relevées
 * le 26/12/2026 en temps universel, à la minute.
 */
const PUBLISHED: { place: string; lat: number; lon: number; day: [number, number, number]; setUtc: number }[] = [
  { place: 'Paris, équinoxe', lat: 48.85, lon: 2.35, day: [2026, 3, 20], setUtc: Date.UTC(2026, 2, 20, 18, 3) },
  // Couché le soir du 20 à New York, donc le 21 en temps universel.
  { place: 'New York, solstice', lat: 40.71, lon: -74.01, day: [2026, 6, 20], setUtc: Date.UTC(2026, 5, 21, 0, 31) },
  { place: 'Sydney, solstice', lat: -33.87, lon: 151.21, day: [2026, 12, 21], setUtc: Date.UTC(2026, 11, 21, 9, 5) },
  { place: 'Auckland, 29 février', lat: -36.85, lon: 174.76, day: [2028, 2, 29], setUtc: Date.UTC(2028, 1, 29, 7, 1) },
  { place: 'Singapour', lat: 1.35, lon: 103.82, day: [2027, 2, 28], setUtc: Date.UTC(2027, 1, 28, 11, 20) },
];

const noon = (year: number, month: number, day: number): number => new Date(year, month - 1, day, 12).getTime();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('sunsetMs', () => {
  it.each(PUBLISHED)('$place : l’heure publiée, à 2 min près', ({ lat, lon, day, setUtc }) => {
    const sunset = sunsetMs(lat, lon, noon(...day))!;
    expect(Math.abs(sunset - setUtc)).toBeLessThanOrEqual(2 * MINUTE);
  });

  it('le jour est celui de l’appareil, quelle que soit l’heure', () => {
    const morning = sunsetMs(48.85, 2.35, new Date(2026, 2, 20, 0, 5).getTime());
    expect(sunsetMs(48.85, 2.35, new Date(2026, 2, 20, 23, 55).getTime())).toBe(morning);
  });

  it('nuit polaire et soleil de minuit : aucun coucher (Tromsø, même service : toujours sous, toujours au-dessus de l’horizon)', () => {
    expect(sunsetMs(69.65, 18.96, noon(2026, 12, 21))).toBeNull();
    expect(sunsetMs(69.65, 18.96, noon(2026, 6, 21))).toBeNull();
  });

  it('pôle ou lieu illisible : aucun coucher', () => {
    expect(sunsetMs(90, 0, noon(2026, 6, 21))).toBeNull();
    expect(sunsetMs(NaN, 2, noon(2026, 6, 21))).toBeNull();
    expect(sunsetMs(48, NaN, noon(2026, 6, 21))).toBeNull();
  });

  it('changement d’heure : 18:44 le 24/10/2026, 17:42 le lendemain à Paris (USNO : 16:44 et 16:42 en temps universel)', () => {
    const before = sunsetMs(48.85, 2.35, noon(2026, 10, 24))!;
    const after = sunsetMs(48.85, 2.35, noon(2026, 10, 25))!;
    expect(Math.abs(before - Date.UTC(2026, 9, 24, 16, 44))).toBeLessThanOrEqual(2 * MINUTE);
    expect(Math.abs(after - Date.UTC(2026, 9, 25, 16, 42))).toBeLessThanOrEqual(2 * MINUTE);
    expect(formatTimeOfDay(before).slice(0, 2)).toBe('18');
    expect(formatTimeOfDay(after).slice(0, 2)).toBe('17');
  });
});

describe('isSunsetSoon', () => {
  const sunset = Date.UTC(2026, 11, 22, 16, 11);
  it('absente 3 h 01 avant, présente 2 h 59 avant, absente une fois couché', () => {
    expect(isSunsetSoon(sunset - 3 * HOUR - MINUTE, sunset)).toBe(false);
    expect(isSunsetSoon(sunset - 3 * HOUR + MINUTE, sunset)).toBe(true);
    expect(isSunsetSoon(sunset - 1, sunset)).toBe(true);
    expect(isSunsetSoon(sunset, sunset)).toBe(false);
    expect(isSunsetSoon(sunset, null)).toBe(false);
  });
});

describe('arrivalNearSunset', () => {
  const sunset = Date.UTC(2026, 11, 22, 16, 11);
  it('arrivée après le coucher, ou dans les trois heures d’avant', () => {
    const now = sunset - HOUR;
    expect(arrivalNearSunset(now, 5400, sunset)).toEqual({ arrivalMs: sunset + HOUR / 2, sunsetMs: sunset });
    expect(arrivalNearSunset(sunset - 5 * HOUR, 2.1 * 3600, sunset)).not.toBeNull();
  });
  it('rien si l’on arrive bien avant, si l’on part après, ou sans coucher', () => {
    expect(arrivalNearSunset(sunset - 5 * HOUR, 1.9 * 3600, sunset)).toBeNull();
    expect(arrivalNearSunset(sunset, 3600, sunset)).toBeNull();
    expect(arrivalNearSunset(sunset - HOUR, 3600, null)).toBeNull();
  });
});
