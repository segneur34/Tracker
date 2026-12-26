import { toDeg, toRad } from './angles';

/**
 * Heure du coucher du soleil (lot 344), calculée sur l'appareil, sans service en ligne : équations générales de la
 * position du soleil de la NOAA (équation du temps et déclinaison en séries de Fourier). Le coucher est l'instant où
 * le bord supérieur du soleil passe l'horizon, réfraction comprise : son centre est à 90,833° du zénith. À 2 min près
 * des heures publiées, sans tenir compte du relief.
 */

/** Distance au zénith du centre du soleil à son coucher, en degrés (réfraction et demi-diamètre compris). */
const SUNSET_ZENITH_DEG = 90.833;

/** Durée avant le coucher pendant laquelle son heure se montre. */
export const SUNSET_NOTICE_MS = 3 * 3_600_000;

const MINUTE_MS = 60_000;
const DAY_MINUTES = 1440;

/** Équation du temps (minutes) et déclinaison (radians) à une fraction de l'année, en radians. */
const sunAt = (yearAngle: number): { equationMin: number; declination: number } => {
  const g = yearAngle;
  return {
    equationMin: 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)),
    declination: 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
      - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g),
  };
};

/**
 * Instant du coucher du soleil en un lieu (degrés), le jour de l'appareil qui contient `dayMs` ; `null` là où il ne
 * se couche pas ce jour-là (soleil de minuit, nuit polaire), ou pour un lieu illisible.
 */
export const sunsetMs = (lat: number, lon: number, dayMs: number): number | null => {
  const day = new Date(dayMs);
  const year = day.getFullYear();
  const midnight = Date.UTC(year, day.getMonth(), day.getDate());
  const yearStart = Date.UTC(year, 0, 1);
  const yearMs = Date.UTC(year + 1, 0, 1) - yearStart;
  // La position du soleil est prise à l'heure du coucher : estimée à 18 h solaires, puis reprise une fois.
  let minutes = DAY_MINUTES * 0.75 - 4 * lon;
  for (let pass = 0; pass < 2; pass++) {
    const { equationMin, declination } = sunAt((2 * Math.PI * (midnight + minutes * MINUTE_MS - yearStart)) / yearMs);
    const latRad = toRad(lat);
    const cosHour = Math.cos(toRad(SUNSET_ZENITH_DEG)) / (Math.cos(latRad) * Math.cos(declination)) - Math.tan(latRad) * Math.tan(declination);
    if (!(Math.abs(cosHour) <= 1)) return null;
    minutes = DAY_MINUTES / 2 - 4 * (lon - toDeg(Math.acos(cosHour))) - equationMin;
  }
  return midnight + minutes * MINUTE_MS;
};

/** Vrai dans les `windowMs` qui précèdent le coucher ; faux une fois le soleil couché, ou sans coucher. */
export const isSunsetSoon = (nowMs: number, sunset: number | null, windowMs: number = SUNSET_NOTICE_MS): sunset is number =>
  sunset !== null && sunset > nowMs && sunset - nowMs <= windowMs;

/**
 * Pour un départ maintenant : l'arrivée et le coucher à montrer ensemble, si l'on part de jour et que l'arrivée tombe
 * à moins de `windowMs` du coucher, ou après lui ; `null` sinon.
 */
export const arrivalNearSunset = (
  nowMs: number, durationS: number, sunset: number | null, windowMs: number = SUNSET_NOTICE_MS
): { arrivalMs: number; sunsetMs: number } | null => {
  const arrivalMs = nowMs + durationS * 1000;
  return sunset !== null && sunset > nowMs && arrivalMs > sunset - windowMs ? { arrivalMs, sunsetMs: sunset } : null;
};
