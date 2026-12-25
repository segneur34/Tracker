import { describe, expect, it } from 'vitest';
import { computeKinematics } from '../../core/kinematics';
import { kinematicsOptionsOf } from '../../core/sessionSpeed';
import { SPORT_PROFILES } from '../../core/sportProfiles';
import { MISSING } from '../../core/units';
import { compareWatch, coverageText, type DeviceOverview, type WatchComparison } from '../../core/watchCompare';
import { sampled } from '../../test/sampled.fixture';
import { gapHeading, heartPairText, restHint, speedPairText, watchTileNotes, type WatchUnits } from './watchTexts';

const KMH: WatchUnits = { speed: 'kmh', distance: 'km' };
const PACE: WatchUnits = { speed: 'minkm', distance: 'km' };
const texts = (notes: Record<string, { text: string }[]>, key: string) => notes[key]?.map(({ text }) => text);

const watch: DeviceOverview = {
  distanceM: 6410, activeDistanceM: 6300, durationMs: 48 * 60_000, activeTimeMs: 47 * 60_000, avgSpeedMs: 2.25, activeAvgSpeedMs: 2.5, maxSpeedMs: 4,
  topsMs: { '1km': 3, '5km': null }, heart: { avgBpm: 143.6 } as DeviceOverview['heart'],
};
const compared = (heart: WatchComparison['heart'], patch: Partial<DeviceOverview> = {}, heartDevice: WatchComparison['heartDevice'] = 'ceinture') =>
  ({ watch: { ...watch, ...patch }, heart, heartDevice });

describe('watchTileNotes', () => {
  it('met les chiffres de la montre dans l\'unité de l\'activité, sans la répéter', () => {
    const notes = watchTileNotes(compared('compare'), null, KMH);
    expect(texts(notes, 'distance')).toEqual(['montre 6,41']);
    expect(texts(notes, 'totalTime')).toEqual(['montre 48 min']);
    expect(texts(notes, 'activeTime')).toEqual(['montre 47 min']);
    expect(texts(notes, 'movingAverage')).toEqual(['montre 9,0']);
    expect(texts(notes, 'overallAverage')).toEqual(['montre 8,1']);
    expect(texts(notes, 'maxSpeed')).toEqual(['montre 14,4']);
    expect(texts(notes, 'top-1km')).toEqual(['montre 10,8']);
    expect(texts(watchTileNotes(compared('compare'), null, PACE), 'movingAverage')).toEqual(['montre 6:40']);
  });

  it('en voile : distance active et top 2 s, au format de leur tuile', () => {
    const sailing: WatchUnits = { speed: 'kn', distance: 'nm' };
    const sail = compared('compare', { activeDistanceM: 3704, topsMs: { t2s: 10 } });
    const notes = watchTileNotes(sail, 6370, sailing);
    expect(texts(notes, 'activeDistance')).toEqual(['montre 2,00']);
    // 10 m/s = 19,4384 nœuds : deux décimales, comme le top du téléphone en nœuds.
    expect(texts(notes, 'top2s')).toEqual(['montre 19,44']);
    expect(texts(watchTileNotes(sail, null, KMH), 'top2s')).toEqual(['montre 36,0']);
    expect(texts(watchTileNotes(compared('compare', { topsMs: { t2s: null } }), null, sailing), 'top2s')).toEqual([`montre ${MISSING}`]);
  });

  it('ajoute la distance lue au poignet, avec son unité', () => {
    expect(texts(watchTileNotes(compared('compare'), 6370, KMH), 'distance')).toEqual(['montre 6,41', 'au poignet 6,37 km']);
  });

  it('dit d\'où vient le cœur ; une session sans cœur d\'un côté n\'en dit rien', () => {
    expect(watchTileNotes(compared('compare'), null, KMH).heartRate).toEqual([{ text: 'ceinture', watch: false }, { text: 'montre 144', watch: true }]);
    // Appareil inconnu : « téléphone », jamais « ceinture » (lot 341).
    expect(texts(watchTileNotes(compared('compare', {}, 'telephone'), null, KMH), 'heartRate')).toEqual(['téléphone', 'montre 144']);
    expect(watchTileNotes(compared('montre'), null, KMH).heartRate).toEqual([{ text: 'montre', watch: true }]);
    expect(watchTileNotes(compared('absent'), null, KMH).heartRate).toBeUndefined();
  });

  it('met un tiret pour une valeur que la montre n\'a pas, et rien sous les tuiles qui ne se comparent pas', () => {
    const notes = watchTileNotes(compared('compare', { avgSpeedMs: null }), null, PACE);
    expect(texts(notes, 'top-5km')).toEqual([`montre ${MISSING}`]);
    expect(texts(notes, 'overallAverage')).toEqual([`montre ${MISSING}`]);
    expect(notes.elevation).toBeUndefined();
  });
});

describe('speedPairText', () => {
  it('l\'écart est celui des deux valeurs affichées', () => {
    expect(speedPairText(8 / 3.6, 8.8 / 3.6, KMH)).toEqual({ phone: '8,0', watch: '8,8', gap: '+0,8', unit: 'km/h' });
    expect(speedPairText(10.04 / 3.6, 9.96 / 3.6, KMH)).toMatchObject({ phone: '10,0', watch: '10,0', gap: '0,0' });
    expect(speedPairText(10 / 3.6, 8.8 / 3.6, KMH).gap).toBe('−1,2');
    expect(speedPairText(5, 6, { speed: 'kn', distance: 'nm' })).toEqual({ phone: '9,7', watch: '11,7', gap: '+2,0', unit: 'nds' });
  });

  it('en min/km, l\'écart est en minutes et secondes, et l\'arrêt n\'a pas de valeur', () => {
    expect(speedPairText(1000 / 360, 1000 / 345, PACE)).toMatchObject({ phone: '6:00', watch: '5:45', gap: '−0:15' });
    expect(speedPairText(0.01, 1000 / 345, PACE)).toMatchObject({ phone: MISSING, watch: '5:45', gap: null });
  });

  it('sans valeur de la montre, pas d\'écart', () => {
    expect(speedPairText(2, null, KMH)).toMatchObject({ watch: MISSING, gap: null });
  });
});

describe('heartPairText', () => {
  it('ceinture, montre et écart ; la montre seule quand la session a déjà son cœur', () => {
    expect(heartPairText(153.4, 143.6, false)).toEqual({ phone: '153', watch: '144', gap: '−9', unit: 'bpm' });
    expect(heartPairText(143, 143, false).gap).toBe('0');
    expect(heartPairText(143, 143, true)).toEqual({ phone: null, watch: '143', gap: null, unit: 'bpm' });
    expect(heartPairText(null, 143, false)).toMatchObject({ phone: MISSING, gap: null });
  });
});

describe('bande sous la carte', () => {
  it('titre d\'un écart : son rang, son heure dans la session, ce que c\'est', () => {
    expect(gapHeading(1, 3, 1_292_000, 'La trace, pendant 100 s')).toBe('2 sur 3 · 21:32 · La trace, pendant 100 s');
    expect(gapHeading(0, 1, -400, 'Le cœur')).toBe('1 sur 1 · 0:00 · Le cœur');
  });

  it('au repos : combien d\'endroits, et la montre coupée à la session', () => {
    expect(restHint(0, null, 6370, KMH)).toBeNull();
    expect(restHint(1, null, null, KMH)).toBe('1 endroit à regarder : la flèche y mène.');
    expect(restHint(3, null, null, KMH)).toBe('3 endroits à regarder : les flèches y mènent.');
    expect(restHint(0, 'avant-apres', 6370, KMH)).toContain('sauf la distance au poignet (6,37 km)');
    expect(restHint(0, 'avant-apres', null, KMH)).not.toContain('poignet');
  });

  /** La bande au repos, tirée d'une vraie comparaison : le téléphone enregistre de 0 à 40 min, la montre de `from` à `to` minutes. */
  const bandOf = (sport: 'wingfoil' | 'surf', from: number, to: number, wristM: number | null): string | null => {
    const points = (fromS: number, toS: number) => computeKinematics(
      sampled(toS, 1, (t) => ({ eastM: 6 * (t - 3600), speedMs: 6 })).slice(fromS),
      kinematicsOptionsOf(SPORT_PROFILES[sport], { scaleToSession: false, referenceMs: 0 }),
    );
    const [phone, watchTrack] = [points(3600, 3600 + 2400), points(3600 + from * 60, 3600 + to * 60)];
    const { clipped, coverage, common } = compareWatch(phone, [watchTrack], SPORT_PROFILES[sport], { threshold: 3 })!;
    return restHint(0, clipped, wristM, KMH, { phoneM: 6300, watchM: 6410 }, coverageText(coverage, common));
  };
  const BOTH = 'Distance : téléphone 6,30 km, montre 6,41 km.';
  const WHOLE = 'sauf la distance au poignet (9,00 km), sur toute sa sortie';
  it.each<[string, number, number, string, string]>([
    ['partie 20 min avant, arrêtée 5 min avant (relecture)', -20, 35,
      "La montre s'est arrêtée 5 min avant le téléphone : la comparaison porte sur 35 min.",
      'La montre a tourné avant la session : ses chiffres commencent au même moment que ceux du téléphone'],
    ['partie 20 min avant, arrêtée avec lui', -20, 40, '', 'La montre a tourné avant la session : ses chiffres commencent au même moment que ceux du téléphone'],
    ['partie 20 min avant, arrêtée 30 min après', -20, 70, '', "La montre a tourné hors de la session : ses chiffres s'arrêtent au même moment que ceux du téléphone"],
    ['partie avec lui, arrêtée 30 min après', 0, 70, '', "La montre a tourné hors de la session : ses chiffres s'arrêtent au même moment que ceux du téléphone"],
    ['partie 9 min après, arrêtée 30 min après (relecture)', 9, 70,
      'La montre est partie 9 min après le téléphone et a continué 30 min de plus : la comparaison porte sur 31 min.', ''],
    ['partie 9 min après, arrêtée 5 min avant', 9, 35,
      "La montre est partie 9 min après le téléphone et s'est arrêtée 5 min avant : la comparaison porte sur 26 min.", ''],
  ])('%s : rien ne se contredit, la distance au poignet dite une fois', (_what, from, to, coverage, outside) => {
    const clipped = from < 0 || to > 40;
    for (const sport of ['wingfoil', 'surf'] as const) {
      const said = (parts: string[]) => parts.filter((p) => p !== '').join(' ');
      expect(bandOf(sport, from, to, null)).toBe(said([coverage, BOTH, outside && `${outside}.`]));
      expect(bandOf(sport, from, to, 9000)).toBe(said([
        coverage,
        clipped ? BOTH : 'Distance : téléphone 6,30 km, montre 6,41 km, au poignet 9,00 km.',
        outside && `${outside}, ${WHOLE}.`,
        clipped && !outside ? 'Au poignet, la montre affichait 9,00 km, sur toute sa sortie.' : '',
      ]));
    }
  });

  it('sans tuile « Distance » : les distances des deux appareils et du poignet, celui-ci une seule fois', () => {
    const distances = { phoneM: 6300, watchM: 6410 };
    expect(restHint(0, null, 6370, KMH, distances)).toBe('Distance : téléphone 6,30 km, montre 6,41 km, au poignet 6,37 km.');
    expect(restHint(0, null, null, KMH, distances)).toBe('Distance : téléphone 6,30 km, montre 6,41 km.');
    expect(restHint(0, 'apres', 6370, KMH, distances)?.match(/poignet/g)).toHaveLength(1);
  });

  it('ce que la montre n\'a pas suivi passe en tête ; « a continué » remplace « a tourné hors de la session » (lot 341)', () => {
    const late = 'La montre est partie 9 min après le téléphone : la comparaison porte sur 40 min.';
    expect(restHint(0, null, null, KMH, null, { text: late, continued: false })).toBe(late);
    expect(restHint(1, null, null, KMH, { phoneM: 6300, watchM: 6410 }, { text: late, continued: false }))
      .toBe(`${late} Distance : téléphone 6,30 km, montre 6,41 km. 1 endroit à regarder : la flèche y mène.`);
    expect(restHint(0, 'apres', null, KMH, null, { text: 'x', continued: true })).toBe('x');
    expect(restHint(0, 'apres', null, KMH, null, { text: 'x', continued: false })).toContain('La montre a tourné hors de la session');
  });
});
