import { describe, expect, it } from 'vitest';
import { shareableStats } from '../core/shareImage';
import type { SessionSummary } from './record';
import { SHARE_EXTRA_KEYS, shareExtraStats, summaryAverageSpeedMs, summaryMovingSpeedMs, summaryShareStats, jumpTiles, pumpingTiles } from './shareStats';

const summary = (patch: Partial<SessionSummary> = {}): SessionSummary => ({
  calcVersion: 6,
  startMs: 0,
  endMs: 3600_000,
  distanceM: 10_000,
  movingTimeS: 3000,
  movingDistanceM: 9000,
  elevationGainM: 120,
  maxSpeedMs: 5,
  pointCount: 3600,
  samplingS: 1,
  ...patch,
});

const values = (stats: ReturnType<typeof summaryShareStats>) => Object.fromEntries(stats.map((s) => [s.key, s.value]));

describe('summaryMovingSpeedMs', () => {
  it('divise la distance en mouvement, pas la distance totale, par le temps en mouvement', () => {
    expect(summaryMovingSpeedMs(summary())).toBe(3);
  });

  it("prend la distance totale d'une fiche sans distance en mouvement", () => {
    expect(summaryMovingSpeedMs(summary({ movingDistanceM: undefined }))).toBeCloseTo(10_000 / 3000, 9);
    expect(summaryMovingSpeedMs(summary({ movingDistanceM: null }))).toBeCloseTo(10_000 / 3000, 9);
  });

  it('ne donne rien sans temps en mouvement', () => {
    expect(summaryMovingSpeedMs(summary({ movingTimeS: null }))).toBeNull();
    expect(summaryMovingSpeedMs(summary({ movingTimeS: 0 }))).toBeNull();
  });
});

describe('summaryAverageSpeedMs', () => {
  it('à pied et en voile : la moyenne en mouvement, en vol ou en action', () => {
    expect(summaryAverageSpeedMs(summary(), 'running')).toBe(3);
    expect(summaryAverageSpeedMs(summary({ inMotionS: 3500 }), 'wingfoil')).toBe(3);
  });

  it('bateau, sans seuil : la distance sur le temps en mouvement', () => {
    expect(summaryAverageSpeedMs(summary({ inMotionS: 2500 }), 'bateau')).toBe(4);
    expect(summaryAverageSpeedMs(summary(), 'bateau')).toBeNull();
  });

  it('rien sans trace, sans vague, sans distance ou à classer sans temps en mouvement', () => {
    expect(summaryAverageSpeedMs(summary(), 'muscu')).toBeNull();
    expect(summaryAverageSpeedMs(summary({ movingTimeS: 0, movingDistanceM: 0 }), 'surf')).toBeNull();
    expect(summaryAverageSpeedMs(summary({ movingDistanceM: 0 }), 'running')).toBeNull();
    expect(summaryAverageSpeedMs(summary({ movingTimeS: null }), null)).toBeNull();
  });
});

describe('summaryShareStats', () => {
  it('donne à pied les chiffres de l\'onglet « général », sous les mêmes clés', () => {
    const v = values(summaryShareStats(summary(), 'course', { speed: 'kmh', distance: 'km' }));
    expect(v.distance).toBe('10,00 km');
    expect(v.totalTime).toBe('1 h 00');
    expect(v.activeTime).toBe('50 min');
    expect(v.movingAverage).toBe('10,8 km/h');
    expect(v.overallAverage).toBe('10,0 km/h');
    expect(v.elevationGain).toBe('+120 m');
  });

  it("surf sans vague : vitesse max « — », jamais 0 ; écartée de l'image", () => {
    const units = { speed: 'kmh', distance: 'km' } as const;
    const none = summaryShareStats(summary({ maxSpeedMs: 0, waveCount: 0 }), 'surf', units);
    expect(values(none).maxSpeed).toBe('—');
    expect(shareableStats(none).map((s) => s.key)).not.toContain('maxSpeed');
    expect(values(summaryShareStats(summary({ maxSpeedMs: 5 }), 'surf', units)).maxSpeed).toBe('18,0 km/h');
  });

  it('écarte, une fois filtrés, les chiffres que la session n\'a pas', () => {
    const stats = shareableStats(summaryShareStats(summary({ elevationGainM: null }), 'velo', { speed: 'kmh', distance: 'km' }));
    const keys = stats.map((s) => s.key);
    expect(keys).not.toContain('elevationGain');
    expect(keys).not.toContain('heartRate');
    expect(keys).not.toContain('cadence');
  });

  it('ajoute la FC et la cadence quand la session en a', () => {
    const v = values(summaryShareStats(summary({
      heartRate: { avgBpm: 151.6, maxBpm: 180, coveredS: 3000, histogram: { fromBpm: 150, seconds: [3000] } },
      cadence: { avgSpm: 171.2, steps: 8000 },
    }), 'course', { speed: 'minkm', distance: 'km' }));
    expect(v.heartRate).toBe('152 bpm');
    expect(v.cadence).toBe('171 pas/min');
  });

  it('donne en voile la moyenne active et les manœuvres, dans l\'unité de l\'activité', () => {
    const v = values(summaryShareStats(summary({ maneuverCount: 14 }), 'voile', { speed: 'kn', distance: 'nm' }));
    expect(v.activeAverage).toBe('5,8 nds');
    expect(v.maneuvers).toBe('14');
    expect(v.distance).toBe('5,40 NM');
  });

  it('libellé du temps en voile : en vol sur foil, actif sans, en mouvement en bateau (lot 208)', () => {
    const kn = { speed: 'kn', distance: 'nm' } as const;
    const labels = (stats: ReturnType<typeof summaryShareStats>) => Object.fromEntries(stats.map((s) => [s.key, s.label]));
    expect(labels(summaryShareStats(summary({ inMotionS: 3200 }), 'voile', kn, true, true)).activeTime).toBe('Temps en vol');
    expect(labels(summaryShareStats(summary({ inMotionS: 3200 }), 'voile', kn, true, false)).activeTime).toBe('Temps actif');
    const boat = summaryShareStats(summary({ inMotionS: 3240 }), 'voile', kn, false, true);
    expect(labels(boat).activeTime).toBe('Temps en mouvement');
    expect(values(boat).activeTime).toBe('54 min');
    expect(boat.map((s) => s.label)).not.toContain('Temps en vol');
    expect(values(boat).activeRatio).toBeUndefined();
    // Fiche d'avant la version 19 : pas encore de temps en mouvement, la ligne est écartée de l'image.
    expect(shareableStats(summaryShareStats(summary(), 'voile', kn, false, false)).map((s) => s.key)).not.toContain('activeTime');
  });

  it('muscu : la FC avec la ceinture ; sans elle (lot 210), la durée seule, sans ligne de FC', () => {
    const km = { speed: 'kmh', distance: 'km' } as const;
    const hr = { avgBpm: 121.4, maxBpm: 158, coveredS: 3000, histogram: { fromBpm: 120, seconds: [3000] } };
    const withBelt = values(summaryShareStats(summary({ distanceM: 0, heartRate: hr }), 'muscu', km));
    expect(withBelt.heartRate).toBe('121 bpm');
    expect(withBelt.heartRateMax).toBe('158 bpm');
    const keys = summaryShareStats(summary({ distanceM: 0 }), 'muscu', km).map((s) => s.key);
    expect(keys.slice(0, 2)).toEqual(['totalTime', 'activeTime']);
    expect(keys).not.toContain('heartRate');
    expect(keys).not.toContain('heartRateMax');
  });

  it('donne en surf les vagues, sans vol hors foil', () => {
    const stats = shareableStats(summaryShareStats(summary({ waveCount: 12, longestWaveM: 84.4, longestFlightS: null }), 'surf', { speed: 'kmh', distance: 'km' }));
    const v = values(stats);
    expect(v.waves).toBe('12');
    expect(v.longestWave).toBe('84 m');
    expect(v.longestFlight).toBeUndefined();
  });
});

describe('lignes ajoutées du partage (lot 145)', () => {
  const kn = { speed: 'kn', distance: 'nm' } as const;
  const km = { speed: 'kmh', distance: 'km' } as const;
  const tail = (stats: ReturnType<typeof summaryShareStats>, n: number) => stats.slice(-n).map((s) => s.key);

  it('mêmes clés, à la fin, dans le résumé et dans l’analyse ouverte (`shareExtraStats`)', () => {
    for (const treatment of ['course', 'velo', 'surf', 'muscu'] as const) {
      const keys = SHARE_EXTRA_KEYS[treatment];
      expect(tail(summaryShareStats(summary(), treatment, km), keys.length)).toEqual([...keys]);
      expect(shareExtraStats(treatment, {}).map((s) => s.key)).toEqual([...keys]);
    }
    expect(tail(summaryShareStats(summary(), 'voile', kn, true, true), 4)).toEqual([...SHARE_EXTRA_KEYS.voile]);
    // Hors foil, pas de pumping.
    expect(tail(summaryShareStats(summary(), 'voile', kn), 3)).toEqual(['maneuverSuccess', 'wind', 'rating']);
  });

  it('une valeur absente vaut « — »', () => {
    const v = values(summaryShareStats(summary(), 'velo', km));
    expect(v.puissance).toBe('—');
    expect(v['top-t5min']).toBe('—');
    expect(v.rating).toBe('—');
  });

  it('voile : manœuvres réussies, vent, appréciation, sans emoji', () => {
    const v = values(summaryShareStats(summary({ maneuverResults: { tackSuccess: 4, tackFail: 1, jibeSuccess: 6, jibeFail: 1 }, windDirDeg: 230 }), 'voile', kn, true, false,
      { rating: 4, windLevel: 'moyen' }));
    expect(v.maneuverSuccess).toBe('83 % (10/12)');
    expect(v.wind).toBe('230° · moyen');
    expect(v.rating).toBe('Bien');
    // Le vent saisi dans la fiche passe avant celui de l'analyse.
    expect(values(summaryShareStats(summary({ windDirDeg: 230 }), 'voile', kn, true, false, { windDeg: 10 })).wind).toBe('10°');
    expect(values(summaryShareStats(summary(), 'voile', kn)).wind).toBe('—');
  });

  it('voile sur foil seulement : ratio de vol et part du vol pompée', () => {
    const foil = values(summaryShareStats(summary({ movingTimeS: 2700, inMotionS: 3000, pumpingShare: 0.35 }), 'voile', kn, true, true));
    expect(foil.activeRatio).toBe('90,0%');
    expect(foil.pumpingShare).toBe('35 % du vol');
    const notFoil = values(summaryShareStats(summary({ inMotionS: 3000, pumpingShare: 0.35 }), 'voile', kn, true, false));
    expect(notFoil.activeRatio).toBeUndefined();
    expect(notFoil.pumpingShare).toBeUndefined();
  });

  it('à pied, meilleur kilomètre en temps ; à vélo, meilleures 5 min et puissance', () => {
    expect(values(summaryShareStats(summary({ best1kmS: 272 }), 'course', km))['top-d1km']).toBe('4 min 32');
    const ride = values(summaryShareStats(summary({ best5minMs: 10, avgPowerW: 181.6 }), 'velo', km));
    expect(ride['top-t5min']).toBe('36,0 km/h');
    expect(ride.puissance).toBe('182 W');
  });
});

describe('jumpTiles : tuiles des sauts de « général » (lot 234)', () => {
  it('sauts inconnus : aucune tuile', () => {
    expect(jumpTiles(null)).toEqual([]);
  });

  it('aucun saut : « 0 » et « — »', () => {
    expect(jumpTiles([]).map((s) => [s.key, s.label, s.value])).toEqual([
      ['jumps', 'Sauts', '0'],
      ['highestJump', 'Plus haut saut', '—'],
    ]);
  });

  it('nombre de sauts et plus haut, à deux décimales et virgule', () => {
    expect(jumpTiles([{ heightM: 0.8 }, { heightM: 1.456 }, { heightM: 1.2 }]).map((s) => s.value)).toEqual(['3', '1,46 m']);
  });
});

describe('pumpingTiles : tuiles du pumping de « général » (lot 234)', () => {
  it('sans résumé ou sans vol mesuré : aucune tuile', () => {
    expect(pumpingTiles(null)).toEqual([]);
    expect(pumpingTiles({ strokesPerMin: 80, pumpShare: 0.3, measured: 0 })).toEqual([]);
  });

  it('cadence arrondie, part du vol en pourcent', () => {
    expect(pumpingTiles({ strokesPerMin: 87.6, pumpShare: 0.234, measured: 2 }).map((s) => [s.key, s.label, s.value])).toEqual([
      ['pumpCadence', 'Cadence de pumping', '88 /min'],
      ['pumpShare', 'Part du vol pompée', '23 %'],
    ]);
  });

  it('cadence sans coup : « — »', () => {
    expect(pumpingTiles({ strokesPerMin: null, pumpShare: 0, measured: 1 }).map((s) => s.value)).toEqual(['—', '0 %']);
  });

  it("clés distinctes de la ligne de l'image de partage", () => {
    const keys = pumpingTiles({ strokesPerMin: 80, pumpShare: 0.3, measured: 1 }).map((s) => s.key);
    for (const key of keys) expect(Object.values(SHARE_EXTRA_KEYS).flat()).not.toContain(key);
  });
});
