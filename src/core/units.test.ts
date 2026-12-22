import { describe, expect, it } from 'vitest';
import {
  CHART_PACE_MIN_SPEED_MS, MISSING, commaDecimal, formatPace, formatDecimal, formatDuration, formatShortDuration, parseDecimal, INTERVAL_PACE_MIN_SPEED_MS, PACE_MIN_SPEED_MS, formatDistanceAuto, formatMeters, minutesSeconds, msToPace, pad2, shownGap, signedPercent, speedSourceText,
  editSpeedUnit, formatClock, formatTimeOfDay, formatClockMinutes, formatDistance, formatMinSec, formatMinSecHours, formatSessionDate, formatKnots, formatShortDistance, formatSpeed, formatLandSpeed, formatSpeedValue, fromDisplaySpeed, knotsToChartValue, knotsToDisplay, kmhToMs, speedFromText, speedUnitLabel, toDisplayDistance, toDisplaySpeed, SPEED_UNIT_LABEL, type SpeedUnit,
} from './units';

describe('distances', () => {
  it('convertit les mètres en kilomètres et en milles nautiques', () => {
    expect(toDisplayDistance(29_720, 'km')).toBeCloseTo(29.72, 6);
    expect(toDisplayDistance(1852, 'nm')).toBeCloseTo(1, 6);
  });

  it('formate avec le symbole et le nombre de décimales demandé', () => {
    expect(formatDistance(29_720, 'km')).toBe('29,72 km');
    expect(formatDistance(3704, 'nm', 1)).toBe('2,0 NM');
    expect(formatDistance(NaN, 'km')).toBe(MISSING);
  });

  it('donne une distance d\'approche en mètres sous 1 000 m', () => {
    expect(formatShortDistance(143.4, 'km')).toBe('143 m');
    expect(formatShortDistance(143.4, 'nm')).toBe('143 m');
    expect(formatShortDistance(3704, 'nm')).toBe('2,00 NM');
    expect(formatShortDistance(NaN, 'km')).toBe(MISSING);
  });
});

describe('knotsToDisplay', () => {
  it('rend les nœuds inchangés et convertit vers km/h et m/s', () => {
    expect(knotsToDisplay(10, 'kn')).toBeCloseTo(10, 6);
    expect(knotsToDisplay(10, 'kmh')).toBeCloseTo(18.52, 2);
    expect(knotsToDisplay(10, 'ms')).toBeCloseTo(5.144, 3);
  });
});

describe('formatKnots', () => {
  it('garde le texte reçu en nœuds, pour un affichage inchangé', () => {
    expect(formatKnots('12.4', 'kn')).toBe('12,4');
    expect(formatKnots(12.44, 'kn')).toBe('12,4');
  });

  it('convertit un texte ou un nombre de nœuds dans l\'unité choisie', () => {
    expect(formatKnots('10.0', 'kmh')).toBe('18,5');
    expect(formatKnots(10, 'ms')).toBe('5,14');
  });

  it('rend tel quel ce qui n\'est pas un nombre', () => {
    expect(formatKnots(MISSING, 'kmh')).toBe(MISSING);
  });
});

describe('knotsToChartValue', () => {
  it('rend exactement la lecture du texte de formatKnots, dans toutes les unités', () => {
    const values = [0, 0.04, 0.05, 0.15, 0.25, 1, 2.45, 3.75, 7.999999, 8, 12.44, 12.45, 18.272096, 24.95, 33.3333, 101.25, -1, NaN, Infinity, -Infinity];
    for (let kn = 0; kn < 40; kn += 0.0137) values.push(kn);
    for (const unit of ['kn', 'kmh', 'ms', 'minkm'] as SpeedUnit[]) {
      for (const kn of values) {
        expect(Object.is(knotsToChartValue(kn, unit), parseDecimal(formatKnots(kn, unit))), `${kn} ${unit}`).toBe(true);
      }
    }
  });
});

describe('formatSessionDate', () => {
  it("donne le jour, la date et l'heure locale", () => {
    expect(formatSessionDate(new Date(2026, 9, 14, 10, 2, 41).getTime())).toBe('mer. 14/10/2026 · 10:02');
    expect(formatSessionDate(new Date(2026, 0, 4, 7, 5).getTime())).toBe('dim. 04/01/2026 · 07:05');
  });
});

describe('editSpeedUnit', () => {
  it('fait saisir une allure en km/h, les autres unités telles quelles', () => {
    expect(editSpeedUnit('minkm')).toBe('kmh');
    expect(editSpeedUnit('kn')).toBe('kn');
    expect(editSpeedUnit('ms')).toBe('ms');
  });

  it('rend la borne saisie à l’aller-retour : 11 km/h, soit 5:27 au km', () => {
    const unit = editSpeedUnit('minkm');
    const ms = fromDisplaySpeed(11, unit);
    expect(ms).toBeCloseTo(11 / 3.6);
    expect(toDisplaySpeed(ms, unit)).toBeCloseTo(11);
    expect(toDisplaySpeed(ms, 'minkm')).toBeCloseTo(60 / 11);
  });
});

describe('formatMinSecHours', () => {
  it('écrit m:ss sous l\'heure et h:mm:ss au-delà', () => {
    expect(formatMinSecHours(0)).toBe('0:00');
    expect(formatMinSecHours(65)).toBe('1:05');
    expect(formatMinSecHours(3600)).toBe('1:00:00');
    expect(formatMinSecHours(3723)).toBe('1:02:03');
  });

  it('accroche un suffixe aux secondes', () => {
    expect(formatMinSecHours(83, '.4')).toBe('1:23.4');
    expect(formatMinSecHours(3723, '.4')).toBe('1:02:03.4');
  });
});

describe('formatClockMinutes', () => {
  it('écrit h:mm sur la minute ronde, h:mm:ss sinon', () => {
    expect(formatClockMinutes(0)).toBe('0:00');
    expect(formatClockMinutes(75)).toBe('1:15');
    expect(formatClockMinutes(75.5)).toBe('1:15:30');
  });
});

describe('allure et unité de distance', () => {
  it('1 852 m en 10 min font « 10:00 /NM », 1 km en 5 min « 5:00 /km » sans paramètre', () => {
    expect(formatSpeed(1852 / 600, 'minkm', 'nm')).toBe('10:00 /NM');
    expect(formatSpeed(1000 / 300, 'minkm')).toBe('5:00 /km');
    expect(formatSpeed(1000 / 300, 'minkm', 'km')).toBe('5:00 /km');
  });
  it('la conversion aller-retour en milles nautiques rend la vitesse', () => {
    const v = kmhToMs(11);
    expect(fromDisplaySpeed(toDisplaySpeed(v, 'minkm', 'nm'), 'minkm', 'nm')).toBeCloseTo(v, 9);
  });
  it('le libellé suit la distance, les autres unités non', () => {
    expect(speedUnitLabel('minkm', 'nm')).toBe('min/NM');
    expect(speedUnitLabel('minkm')).toBe('min/km');
    expect(speedUnitLabel('kmh', 'nm')).toBe('km/h');
  });
});

// Copies gelées des écritures d'avant le lot 55 : les briques doivent rendre les mêmes textes.
const oldPaceText = (value: number): string => {
  const min = Math.floor(value);
  const sec = Math.round((value - min) * 60);
  return sec === 60 ? `${min + 1}:00` : `${min}:${sec.toString().padStart(2, '0')}`;
};
const oldCadenceChange = (from: number, to: number): string => {
  const pct = from > 0 ? ((to - from) / from) * 100 : 0;
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)} %`;
};
const oldIntervalChange = (fraction: number, decimals = 1): string => {
  const value = Math.abs(fraction * 100).toFixed(decimals);
  if (Number(value) === 0) return `0 %`;
  return `${fraction < 0 ? '−' : '+'}${value} %`;
};
const oldFormatSpeed = (ms: number, unit: 'kn' | 'kmh' | 'ms'): string =>
  unit === 'kn' ? `${(ms * 1.94384).toFixed(1)} nds` : unit === 'kmh' ? `${(ms * 3.6).toFixed(1)} km/h` : `${ms.toFixed(2)} m/s`;

describe('minutesSeconds et pad2', () => {
  it('écrit les minutes décimales en m:ss avec le report de 60 s', () => {
    for (const v of [0, 0.5, 1, 4.999, 5.5, 5.9999, 5 + 59.5 / 60, 5 + 59.4 / 60, 12.25, 100.0001, -1.5]) {
      expect(minutesSeconds(v)).toBe(oldPaceText(v));
    }
    expect(minutesSeconds(5 + 59.5 / 60)).toBe('6:00');
    expect(minutesSeconds(5.5)).toBe('5:30');
  });

  it('complète à deux chiffres', () => {
    expect(pad2(0)).toBe('00');
    expect(pad2(7)).toBe('07');
    expect(pad2(12)).toBe('12');
    expect(pad2(123)).toBe('123');
  });

  it('formatPace et formatSpeed gardent leurs textes', () => {
    expect(formatSpeed(1000 / (5 * 60), 'minkm')).toBe('5:00 /km');
    expect(formatSpeed(1000 / (5 * 60 - 0.4), 'minkm')).toBe('5:00 /km');
    expect(formatSpeed(1852 / (6 * 60), 'minkm', 'nm')).toBe('6:00 /NM');
    expect(formatSpeed(0.05, 'minkm')).toBe(`${MISSING} /km`);
    for (const ms of [0, 0.1, 2.5, 7.77, 15.123, -1]) {
      for (const unit of ['kn', 'kmh', 'ms'] as const) expect(formatSpeed(ms, unit)).toBe(oldFormatSpeed(ms, unit).replace('.', ','));
    }
    expect(formatSpeed(null, 'kn')).toBe(MISSING);
    expect(formatSpeed(NaN, 'kmh')).toBe(MISSING);
  });

  it("formatSpeedValue écrit une allure en m:ss comme avant", () => {
    for (const v of [4.5, 5.9999, 6, 0, 10.25]) expect(formatSpeedValue(v, 'minkm')).toBe(oldPaceText(v));
    expect(formatSpeedValue(NaN, 'minkm')).toBe(MISSING);
  });
});

describe('shownGap', () => {
  it('tombe juste à côté des deux valeurs affichées, au nombre de décimales donné', () => {
    expect(shownGap(17.77, 18.43, 1)).toBe(-0.6);
    expect(shownGap(172.4, 165.6, 0)).toBe(6);
    expect(shownGap(5.004, 4.996, 2)).toBe(0);
    for (let k = 0; k < 500; k++) {
      const a = 10 + k * 0.0173;
      const b = 21 - k * 0.0119;
      const shown = (v: number) => Math.round(parseDecimal(formatDecimal(v, 1)) * 10);
      expect(Math.round(shownGap(a, b, 1) * 10)).toBe(shown(a) - shown(b));
    }
  });
});

describe('signedPercent', () => {
  it("rend l'écriture de l'analyse des répétitions (zéro sans signe)", () => {
    for (const f of [0, 0.0004, -0.0004, 0.012, -0.03, 0.5, -1, 0.0049, 0.005]) {
      expect(signedPercent(f)).toBe(oldIntervalChange(f).replace('.', ','));
      expect(signedPercent(f, { decimals: 0 })).toBe(oldIntervalChange(f, 0).replace('.', ','));
    }
    expect(signedPercent(0)).toBe('0 %');
    expect(signedPercent(0.012)).toBe('+1,2 %');
    expect(signedPercent(-0.03)).toBe('−3,0 %');
  });

  it("rend l'écriture de la cadence (zéro signé)", () => {
    const change = (from: number, to: number) => signedPercent(from > 0 ? (to - from) / from : 0, { zeroSign: true });
    for (const [from, to] of [[170, 170], [170, 172], [170, 168], [0, 5], [-3, 4], [0.9, 0.8], [170, 170.0001], [170, 169.9999]]) {
      expect(change(from, to)).toBe(oldCadenceChange(from, to).replace('.', ','));
    }
    expect(change(170, 170)).toBe('+0,0 %');
    expect(change(0, 5)).toBe('+0,0 %');
  });
});

describe('formatDistanceAuto, formatMeters et seuils', () => {
  it('met deux décimales sous 10 unités, une au-delà', () => {
    const old = (m: number, unit: 'km' | 'nm') => formatDistance(m, unit, toDisplayDistance(m, unit) < 10 ? 2 : 1);
    for (const m of [0, 999, 9999, 10_000, 12_345, 9.99 * 1852, 10 * 1852, NaN, Infinity]) {
      for (const unit of ['km', 'nm'] as const) expect(formatDistanceAuto(m, unit)).toBe(old(m, unit));
    }
    expect(formatDistanceAuto(9_994, 'km')).toBe('9,99 km');
    expect(formatDistanceAuto(10_040, 'km')).toBe('10,0 km');
  });

  it('écrit des mètres entiers', () => {
    expect(formatMeters(null)).toBe('—');
    expect(formatMeters(0)).toBe('0 m');
    expect(formatMeters(120.5)).toBe('121 m');
    expect(formatMeters(-0.4)).toBe('0 m');
  });

  it("garde les trois seuils d'allure", () => {
    expect(PACE_MIN_SPEED_MS).toBe(0.1);
    expect(CHART_PACE_MIN_SPEED_MS).toBe(0.3);
    expect(INTERVAL_PACE_MIN_SPEED_MS).toBe(0.3);
    expect(msToPace(0.1)).toBeNull();
    expect(msToPace(0.11)).not.toBeNull();
  });
});

describe('speedSourceText', () => {
  /** Copie gelée de l'expression recopiée dans les onglets réglages de la course et du surf (lot 64). */
  const frozen = (has: boolean, unit: SpeedUnit | null | undefined) =>
    has ? `fournie par l'appareil${unit && unit !== 'ms' ? `, lue en ${SPEED_UNIT_LABEL[unit]} et convertie` : ''}` : 'dérivée des positions, filtrée';

  it('reprend l\'ancienne expression pour chaque cas', () => {
    for (const has of [true, false]) {
      for (const unit of [null, undefined, 'ms', 'kmh', 'kn', 'minkm'] as const) {
        expect(speedSourceText(has, unit)).toBe(frozen(has, unit));
      }
    }
  });
  it('dit l\'unité lue quand ce n\'est pas le m/s', () => {
    expect(speedSourceText(true, 'kmh')).toBe('fournie par l\'appareil, lue en km/h et convertie');
    expect(speedSourceText(true, 'ms')).toBe('fournie par l\'appareil');
    expect(speedSourceText(false, null)).toBe('dérivée des positions, filtrée');
  });
});

describe('formats d\'affichage uniques', () => {
  it('formatDecimal : virgule et décimales fixes, arrondi du toFixed', () => {
    expect(formatDecimal(12.4, 2)).toBe('12,40');
    expect(formatDecimal(12.44)).toBe('12,4');
    expect(formatDecimal(-0.06, 1)).toBe('-0,1');
    expect(formatDecimal(3, 0)).toBe('3');
  });
  it('commaDecimal et parseDecimal : texte arrondi mis à la virgule, et relu', () => {
    expect(commaDecimal('12.4')).toBe('12,4');
    expect(commaDecimal(0.5)).toBe('0,5');
    expect(commaDecimal(MISSING)).toBe(MISSING);
    expect(commaDecimal('5:30')).toBe('5:30');
    expect(parseDecimal('12,4')).toBe(12.4);
    expect(parseDecimal('12.4')).toBe(12.4);
  });
  it('durées espacées partout : « 1 h 24 », « 37 min »', () => {
    expect(formatDuration(84 * 60_000)).toBe('1 h 24');
    expect(formatDuration(60 * 60_000)).toBe('1 h 00');
    expect(formatDuration(37 * 60_000 + 59_000)).toBe('37 min');
    expect(formatShortDuration(3_900)).toBe('1 h 05');
    expect(formatShortDuration(65)).toBe('1 min 05');
  });
});

describe('formatLandSpeed', () => {
  it("rend l'allure en milles et exige l'unité de distance", () => {
    expect(formatLandSpeed(1852 / 600, 'minkm', 'nm')).toBe('10:00 /NM');
    expect(formatLandSpeed(1000 / 300, 'minkm', 'km')).toBe('5:00 /km');
    expect(formatLandSpeed(10, 'kmh', 'nm')).toBe('36,0 km/h');
    // @ts-expect-error l'unité de distance est obligatoire
    formatLandSpeed(1000 / 300, 'minkm');
  });
});

describe('gardes des formateurs de durée et de nombre (lot 149, C2-6)', () => {
  it('« - » pour NaN et l’infini, partout ; pour le négatif dans les durées seulement', () => {
    for (const v of [NaN, Infinity, -Infinity]) {
      expect(formatDuration(v)).toBe(MISSING);
      expect(formatShortDuration(v)).toBe(MISSING);
      expect(formatClock(v)).toBe(MISSING);
      expect(formatMinSec(v)).toBe(MISSING);
      expect(formatDecimal(v)).toBe(MISSING);
      expect(formatMeters(v)).toBe('—');
    }
    expect(formatDuration(-90_000)).toBe(MISSING);
    expect(formatClockMinutes(NaN)).toBe(MISSING);
  });

  it('formatShortDuration, le chronomètre et le décompte gardent leur plancher à 0 pour un reste négatif, et les écritures ordinaires ne bougent pas', () => {
    expect(formatShortDuration(-1)).toBe('0 s');
    expect(formatClock(-1)).toBe('0:00:00');
    expect(formatMinSec(-1)).toBe('0:00');
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(100 * 3600_000)).toBe('100 h 00');
    expect(formatDuration(59_999)).toBe('0 min');
    expect(formatClock(0)).toBe('0:00:00');
    expect(formatClock(3_725_000)).toBe('1:02:05');
    expect(formatMinSec(0)).toBe('0:00');
    expect(formatMinSec(125)).toBe('2:05');
    expect(formatDecimal(0)).toBe('0,0');
    expect(formatMeters(0)).toBe('0 m');
  });
});

describe('speedFromText (lot 157)', () => {
  it('lit une vitesse en nœuds et la range en m/s, ou en nœuds', () => {
    expect(speedFromText('12', 'kn', 'ms')).toBeCloseTo(12 / 1.94384, 9);
    expect(speedFromText('12', 'kn', 'kn')).toBeCloseTo(12, 9);
  });

  it('lit une vitesse en m/s et la range en nœuds', () => {
    expect(speedFromText('5', 'ms', 'kn')).toBeCloseTo(5 * 1.94384, 9);
    expect(speedFromText('5', 'ms', 'ms')).toBe(5);
  });

  it('accepte la virgule et le point, et les espaces autour', () => {
    expect(speedFromText('12,5', 'kn', 'kn')).toBeCloseTo(12.5, 9);
    expect(speedFromText(' 12.5 ', 'kn', 'kn')).toBeCloseTo(12.5, 9);
  });

  it('refuse un texte vide, nul, négatif ou illisible', () => {
    expect(speedFromText('', 'kn', 'ms')).toBeNull();
    expect(speedFromText('   ', 'kn', 'ms')).toBeNull();
    expect(speedFromText('0', 'kn', 'ms')).toBeNull();
    expect(speedFromText('-3', 'kn', 'ms')).toBeNull();
    expect(speedFromText('12a', 'kn', 'ms')).toBeNull();
    expect(speedFromText('abc', 'kn', 'ms')).toBeNull();
  });
});

describe('formateurs sans valeur (lot 160)', () => {
  it('rendent « - » pour NaN, l infini et le négatif sans sens', () => {
    expect(minutesSeconds(NaN)).toBe(MISSING);
    expect(minutesSeconds(-1)).toBe('-1:00');
    expect(minutesSeconds(5.999)).toBe('6:00');
    expect(formatMinSecHours(NaN)).toBe(MISSING);
    expect(formatMinSecHours(Infinity)).toBe(MISSING);
    expect(formatMinSecHours(-5)).toBe(MISSING);
    expect(formatMinSecHours(3725)).toBe('1:02:05');
    expect(formatTimeOfDay(NaN)).toBe(MISSING);
    expect(formatSessionDate(NaN)).toBe(MISSING);
  });
  it('gardent une valeur négative légitime', () => {
    expect(formatDecimal(-2.5, 1)).toBe('-2,5');
    expect(formatMeters(-12)).toBe('-12 m');
    expect(formatSpeed(-1, 'ms')).toBe('-1,00 m/s');
  });
});

// Lus sur le disque (voir `hooks/mediaQueries.test.ts`) : le peu de Node qui sert est décrit à la main.
interface Fs {
  readdirSync(dir: URL, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(file: URL, encoding: 'utf8'): string;
}
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as Fs;

const sourceFiles = (dir: URL): URL[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(new URL(`${e.name}/`, dir))
      : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [new URL(e.name, dir)] : []);

describe('valeur absente (lot 245)', () => {
  it('un tiret long, le même partout', () => {
    expect(MISSING).toBe('—');
    expect(formatSpeed(null, 'kmh')).toBe(MISSING);
    expect(formatDistance(Infinity, 'nm')).toBe(MISSING);
    expect(formatMeters(null)).toBe(MISSING);
    expect(formatPace(0)).toBe(MISSING);
  });

  it('aucun « - » écrit à la main pour une valeur absente dans les écrans', () => {
    const screens = ['../components/', '../pages/'].flatMap((dir) => sourceFiles(new URL(dir, import.meta.url)));
    expect(screens.length).toBeGreaterThan(50);
    const found = screens.flatMap((url) =>
      fs.readFileSync(url, 'utf8').split('\n').flatMap((line, i) =>
        /(\?\?|:|\?)\s*'-'/.test(line) ? [`${url.pathname.replace(/.*\/src\//, '')}:${i + 1}`] : []));
    expect(found).toEqual([]);
  });
});
