import { describe, expect, it } from 'vitest';
import { DAY_MS } from '../core/calendar';
import { projectPoint, viewTiles } from '../core/shareImage';
import type { SportFamily, Treatment } from '../core/sportProfiles';
import { reduceOutingTrack } from './outingTrack';
import {
  PROFILE_MAP_DEFAULTS, parseProfileMap, profileMapDocument, profileMapDue, profileMapFrames, profileMapImageKey, profileMapImageSize,
  profileMapView, runPositions, shownProfileMap, type CurrentOutings, type ProfileMapFrame, type ProfileMapSource,
} from './profileMap';

/** Endroit inventé, en pleine mer. */
const ORIGIN = { lat: 30, lon: -40 };
const M_PER_DEGREE = 111_195;
/** Point à `east` et `north` mètres de l'endroit. */
const at = ([east, north]: readonly [number, number]): [number, number] =>
  [ORIGIN.lat + north / M_PER_DEGREE, ORIGIN.lon + east / (M_PER_DEGREE * Math.cos((ORIGIN.lat * Math.PI) / 180))];

type Path = readonly (readonly [number, number])[];

/** Le fractionné se court, sauf `practice` donné. */
const source = (
  file: string, family: SportFamily, path: Path, activityId: string = family, practice: Treatment = family === 'fractionne' ? 'course' : family
): ProfileMapSource => ({ file, fp: `fp-${file}`, family, practice, activityId, track: Float64Array.from(path.flatMap(at)) });

/** Boucle carrée de `side` mètres, son coin bas gauche en `east`, `north`. */
const square = (east: number, north: number, side: number): Path =>
  [[east, north], [east + side, north], [east + side, north + side], [east, north + side], [east, north]];

/** Le même chemin parcouru à `speed` m/s, un point toutes les `everyS` secondes. */
const sampled = (path: Path, speed: number, everyS: number): Path => {
  const points: [number, number][] = [[...path[0]] as [number, number]];
  for (let k = 1; k < path.length; k++) {
    const [e0, n0] = path[k - 1];
    const [e1, n1] = path[k];
    const steps = Math.round(Math.hypot(e1 - e0, n1 - n0) / (speed * everyS));
    for (let i = 1; i <= steps; i++) points.push([e0 + ((e1 - e0) * i) / steps, n0 + ((n1 - n0) * i) / steps]);
  }
  return points;
};

/** Sorties d'un endroit : boucles emboîtées d'un même coin, de taille croissante. */
const many = (count: number, family: SportFamily, east: number, north: number, name: string = family): ProfileMapSource[] =>
  Array.from({ length: count }, (_, i) => source(`${name}-${String(i).padStart(3, '0')}`, family, square(east, north, 1000 + 40 * (i % 9))));

const files = (frame: ProfileMapFrame): string[] => frame.tracks.map((t) => t.file);
const families = (frame: ProfileMapFrame): SportFamily[] => frame.tracks.map((t) => t.family);

/** Place d'un point dans l'image de la zone, en parts de sa hauteur depuis le centre (0 : au centre, 0,5 : au bord). */
const offCenter = (frame: ProfileMapFrame, point: readonly [number, number]): { x: number; y: number } => {
  const { x, y } = projectPoint(profileMapView(frame.zone, 1000, 1000), ...at(point));
  return { x: (x - 500) / 1000, y: (y - 500) / 1000 };
};

describe('zone et traces de la carte du Profil', () => {
  it('aucune sortie, ou aucune trace : pas de carte', () => {
    expect(profileMapFrames([])).toBeNull();
    expect(profileMapFrames([{ ...source('a', 'voile', []), track: new Float64Array() }])).toBeNull();
    expect(profileMapFrames([source('a', 'voile', [[0, 0]])])).toBeNull();
  });

  it('une, deux puis trois sorties : autant de traces, au centre', () => {
    const outings = [source('a', 'voile', square(0, 0, 1000)), source('b', 'course', square(0, 0, 900)), source('c', 'velo', square(0, 0, 800))];
    for (const count of [1, 2, 3]) {
      const frames = profileMapFrames(outings.slice(0, count))!;
      for (const frame of [frames.debout, frames.couchee]) {
        expect(files(frame).sort()).toEqual(['a', 'b', 'c'].slice(0, count));
        const { x, y } = offCenter(frame, [500, 500]);
        expect(Math.abs(x)).toBeLessThan(0.1);
        expect(Math.abs(y)).toBeLessThan(0.1);
      }
    }
  });

  it('une famille très nombreuse n’écrase pas les autres : une trace de chacune, la zone où elles se croisent', () => {
    // La course a 200 sorties loin de tout, et quelques-unes là où l'on fait aussi de la voile et du vélo.
    const outings = [
      ...many(200, 'course', 40_000, 0, 'loin'), ...many(12, 'course', 0, 0), ...many(12, 'voile', 300, 200), ...many(12, 'velo', 100, 500),
    ];
    const { debout, couchee } = profileMapFrames(outings)!;
    for (const frame of [debout, couchee]) {
      expect(families(frame).sort()).toEqual(['course', 'velo', 'voile']);
      expect(Math.abs(offCenter(frame, [800, 800]).x)).toBeLessThan(0.5);
    }
  });

  it('quatre familles : les trois plus présentes dans la zone', () => {
    const outings = [...many(6, 'course', 0, 0), ...many(5, 'voile', 0, 100), ...many(4, 'velo', 100, 0), ...many(2, 'surf', 100, 100)];
    const { debout } = profileMapFrames(outings)!;
    expect(families(debout)).toEqual(['course', 'voile', 'velo']);
  });

  it('le fractionné à pied est de la course : il ne prend pas la place du vélo', () => {
    const outings = [...many(6, 'course', 0, 0), ...many(5, 'fractionne', 0, 0), ...many(5, 'voile', 0, 100), ...many(4, 'velo', 100, 0)];
    const { debout, couchee } = profileMapFrames(outings)!;
    for (const frame of [debout, couchee]) {
      expect(families(frame).slice(1)).toEqual(['voile', 'velo']);
      expect(['course', 'fractionne']).toContain(families(frame)[0]);
    }
  });

  it('le fractionné à vélo compte avec le vélo ; dessiné, il garde la couleur de sa famille', () => {
    const laps = many(3, 'fractionne', 100, 0).map((o): ProfileMapSource => ({ ...o, practice: 'velo' }));
    const outings = [...many(7, 'course', 0, 0), ...many(6, 'voile', 0, 100), ...many(4, 'surf', 100, 100), ...many(2, 'velo', 100, 0), ...laps];
    const { debout } = profileMapFrames(outings)!;
    expect(families(debout).slice(0, 2)).toEqual(['course', 'voile']);
    expect(['velo', 'fractionne']).toContain(families(debout)[2]);
    expect(families(profileMapFrames([...laps, ...many(4, 'voile', 0, 100)])!.debout)).toContain('fractionne');
  });

  it('course et fractionné à pied au même endroit ne pèsent pas double : la zone va au lieu où l’on passe plus', () => {
    const spot = (count: number, family: SportFamily, east: number, side: number) =>
      Array.from({ length: count }, (_, i) => source(`${family}-${i}`, family, square(east, 0, side)));
    const outings = [...spot(6, 'course', 0, 900), ...spot(6, 'fractionne', 0, 900), ...spot(6, 'voile', 50_000, 1300)];
    const { debout, couchee } = profileMapFrames(outings)!;
    for (const frame of [debout, couchee]) expect(new Set(families(frame))).toEqual(new Set(['voile']));
  });

  it('une seule famille : trois sorties, une par activité d’abord', () => {
    const shape = (i: number): Path => square(200 * i, 100 * i, 1200);
    const outings = Array.from({ length: 8 }, (_, i) => source(`s${i}`, 'voile', shape(i), i === 5 ? 'kite' : i === 6 ? 'bateau' : 'wing'));
    const { debout } = profileMapFrames(outings)!;
    expect(new Set(files(debout)).size).toBe(3);
    expect(files(debout)).toEqual(expect.arrayContaining(['s5', 's6']));
    const alone = profileMapFrames(outings.map((o) => ({ ...o, activityId: 'wing' })))!;
    expect(new Set(files(alone.debout)).size).toBe(3);
  });

  it('à famille égale, une trace lisible plutôt qu’un va-et-vient sur elle-même, et une neuve plutôt que la même', () => {
    const line: Path = Array.from({ length: 41 }, (_, i) => (i % 2 ? [1500, 0] : [0, 0]));
    const [first] = profileMapFrames([source('a-tours', 'course', line), source('b-boucle', 'course', square(0, 0, 1000))])!.debout.tracks;
    expect(first.file).toBe('b-boucle');
    const { debout } = profileMapFrames([
      source('a', 'course', square(0, 0, 1500)), source('b', 'course', square(0, 0, 1500)), source('c', 'course', square(0, 0, 1500)),
      source('d', 'course', square(-1400, 0, 1300)), source('e', 'course', square(0, -1400, 1300)),
    ])!;
    expect(files(debout).filter((f) => 'abc'.includes(f))).toHaveLength(1);
  });

  it('une trace toute petite ne sert qu’à compléter', () => {
    const tiny = source('a-petite', 'surf', square(0, 0, 60));
    const others = [source('b', 'course', square(0, 0, 1000)), source('c', 'course', square(0, 0, 1200)), source('d', 'course', square(0, 0, 1400))];
    expect(files(profileMapFrames([tiny, ...others])!.debout)).not.toContain('a-petite');
    expect(files(profileMapFrames([tiny, ...others.slice(1)])!.debout)).toContain('a-petite');
  });

  it('aucun recoupement : la zone tombe quand même sur des traces ; deux lieux éloignés : le plus recoupé', () => {
    const apart = profileMapFrames([source('a', 'voile', square(0, 0, 1000)), source('b', 'voile', square(50_000, 0, 1000))])!;
    expect(apart.debout.tracks).toHaveLength(1);
    const { debout } = profileMapFrames([...many(3, 'voile', 0, 0, 'ici'), ...many(2, 'voile', 50_000, 0, 'la')])!;
    expect(files(debout).every((f) => f.startsWith('ici'))).toBe(true);
  });

  it('de longs bords droits, réduits à leurs deux bouts, comptent comme la trace entière', () => {
    // Vélo et voile ont chacun un bord de plus de 2 km.
    const kinds: [SportFamily, (k: number) => Path][] = [
      ['course', (k) => [[0, 0], [-900 - 40 * k, 500], [-1200, 1500], [-200, 1700 + 30 * k], [0, 0]]],
      ['velo', (k) => [[0, 0], [-1500, 300], [-1600 - 50 * k, 1900], [600, 2100], [300, 700], [0, 0]]],
      ['voile', (k) => [[200, -200], [1500, -900], [400, -1300 - 60 * k], [1900, -1900], [700, -2400], [200, -200]]],
      ['course', (k) => [[0, 0], [500, 300], [900 + 30 * k, 900], [0, 0]]],
    ];
    const outings = Array.from({ length: 24 }, (_, i) => source(`s${String(i).padStart(2, '0')}`, kinds[i % 4][0], sampled(kinds[i % 4][1](i % 5), 5, 1)));
    const reduced = outings.map((o) => {
      const points = Array.from({ length: o.track.length / 2 }, (_, i) => ({ lat: o.track[2 * i], lon: o.track[2 * i + 1] }));
      return { ...o, track: Float64Array.from(reduceOutingTrack(points).flatMap(({ lat, lon }) => [lat, lon])) };
    });
    expect(reduced[2].track.length).toBeLessThan(20);
    const [whole, kept] = [profileMapFrames(outings)!, profileMapFrames(reduced)!];
    for (const shape of ['debout', 'couchee'] as const) {
      expect(families(kept[shape]).sort()).toEqual(['course', 'velo', 'voile']);
      expect(families(whole[shape]).sort()).toEqual(['course', 'velo', 'voile']);
      expect(kept[shape].zone.y).toBeCloseTo(whole[shape].zone.y, 3);
    }
  });

  it('un trou de trace n’est pas un passage ; un bord droit plus long que la zone en est un', () => {
    const crossing = (length: number) => profileMapFrames([
      source('trou', 'voile', [[-length / 2, 0], [length / 2, 0]]),
      source('a', 'course', [[0, -300], [0, 300]]), source('b', 'course', [[30, -300], [30, 300]]),
    ])!.debout.tracks.map((t) => t.file);
    expect(crossing(9000)).toContain('trou');
    expect(crossing(12_000)).not.toContain('trou');
  });

  it('même résultat à 1 Hz et à 5 Hz, et dans n’importe quel ordre', () => {
    const paths: [string, SportFamily, Path][] = [
      ['a', 'voile', [[0, 0], [1700, 900], [-400, 1300], [900, -700]]],
      ['b', 'course', [[100, 100], [900, 1500], [1600, 200], [100, 100]]],
      ['c', 'velo', [[-900, -900], [1800, 1400], [2400, -300]]],
      ['d', 'course', [[300, -200], [1100, 800], [200, 1200]]],
    ];
    const outings = (everyS: number) => paths.map(([file, family, path]) => source(file, family, sampled(path, 4, everyS)));
    const slow = profileMapFrames(outings(1))!;
    const fast = profileMapFrames(outings(0.2))!;
    for (const shape of ['debout', 'couchee'] as const) {
      expect(files(fast[shape])).toEqual(files(slow[shape]));
      expect(fast[shape].zone.x).toBeCloseTo(slow[shape].zone.x, 6);
      expect(fast[shape].zone.y).toBeCloseTo(slow[shape].zone.y, 6);
    }
    expect(profileMapFrames(outings(1).reverse())).toEqual(slow);
  });

  it('le dessin gardé est rogné autour de la zone, et allégé', () => {
    const wander = Array.from({ length: 1500 }, (_, i): [number, number] => [20 * i - 15_000, i % 2]);
    const { debout } = profileMapFrames([source('a', 'velo', wander), ...many(3, 'course', 0, 0)])!;
    const kept = debout.tracks.find((t) => t.file === 'a')!.runs.flatMap(runPositions);
    expect(kept.length).toBeGreaterThanOrEqual(2);
    expect(kept.length).toBeLessThan(20);
    const [west] = kept[0].slice(1);
    const [, limit] = at([-15_000, 0]);
    expect(west).toBeGreaterThan(limit + 0.01);
  });

  it('le dessin est coupé à un trou de trace : pas de trait droit à travers l’image', () => {
    /** Morceaux dessinés d'une boucle dans la zone, puis d'un saut de `length` mètres qui la traverse. */
    const drawn = (length: number) => {
      const path: Path = [...square(0, 0, 1000), [-length / 2, 400], [length / 2, 400], [length / 2, 600]];
      const frames = profileMapFrames([source('a', 'velo', path), ...many(3, 'course', 0, 0)])!;
      return [frames.debout, frames.couchee].map((frame) => frame.tracks.find((t) => t.file === 'a')!.runs.map(runPositions));
    };
    const jump = (runs: readonly (readonly (readonly [number, number])[])[], length: number) =>
      runs.some((run) => run.some(([, lon], i) => i > 0 && Math.abs(lon - run[i - 1][1]) * M_PER_DEGREE * Math.cos((ORIGIN.lat * Math.PI) / 180) > length - 100));
    for (const runs of drawn(12_000)) {
      expect(jump(runs, 12_000)).toBe(false);
      // Les deux côtés du trou restent dessinés.
      expect(runs).toHaveLength(2);
    }
    for (const runs of drawn(9000)) expect(jump(runs, 9000)).toBe(true);
  });

  it('600 sorties : trois traces, en un temps raisonnable', () => {
    const outings = Array.from({ length: 600 }, (_, i) => source(
      `s${String(i).padStart(3, '0')}`, (['course', 'voile', 'velo'] as const)[i % 3],
      Array.from({ length: 200 }, (_, k): [number, number] =>
        [(i % 25) * 300 + 1500 * Math.sin(k / 9 + i), (i % 24) * 300 + 1500 * Math.cos(k / 7 + i)]),
    ));
    const startedAt = performance.now();
    const { debout, couchee } = profileMapFrames(outings)!;
    // Large : la machine peut être chargée ; quelques dixièmes de seconde d'ordinaire.
    expect(performance.now() - startedAt).toBeLessThan(10_000);
    expect(debout.tracks).toHaveLength(3);
    expect(couchee.tracks).toHaveLength(3);
    expect(JSON.stringify(debout).length + JSON.stringify(couchee).length).toBeLessThan(40_000);
  });
});

describe('document gardé', () => {
  const NOW = 1_800_000_000_000;
  const three = [source('a', 'voile', square(0, 0, 1000)), source('b', 'course', square(0, 0, 900)), source('c', 'velo', square(0, 0, 800))];
  const current = (sources: readonly ProfileMapSource[]): CurrentOutings => new Map(sources.map(({ file, fp, family }) => [file, { fp, family }]));
  const doc = profileMapDocument(profileMapFrames(three), 'T', NOW);

  it('relu à l’identique ; abîmé, d’une autre version ou absent : aucun', () => {
    expect(parseProfileMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    expect(parseProfileMap({ ...doc, frames: null })?.frames).toBeNull();
    for (const bad of [
      null, 'x', { ...doc, version: 0 }, { ...doc, nextAtMs: null }, { ...doc, folder: 3 }, { ...doc, frames: { debout: doc.frames!.debout } },
      { ...doc, frames: { ...doc.frames, couchee: { zone: { x: 1, y: 1, h: 0 }, tracks: [] } } },
      { ...doc, frames: { ...doc.frames, couchee: { ...doc.frames!.couchee, tracks: [{ file: 'a', fp: 'x', family: 'ski', runs: [] }] } } },
      { ...doc, frames: { ...doc.frames, couchee: { ...doc.frames!.couchee, tracks: [{ file: 'a', fp: 'x', family: 'voile', runs: [[0.5, 1]] }] } } },
    ]) expect(parseProfileMap(bad)).toBeNull();
  });

  it('refaite au bout de 30 jours ; le lendemain tant qu’il manque des traces', () => {
    const due = (d: typeof doc, sources: readonly ProfileMapSource[], days: number) => profileMapDue(d, 'T', current(sources), NOW + days * DAY_MS);
    expect(due(doc, three, 29.9)).toBe(false);
    expect(due(doc, three, 30)).toBe(true);
    const two = profileMapDocument(profileMapFrames(three.slice(0, 2)), 'T', NOW);
    expect(due(two, three.slice(0, 2), 0.9)).toBe(false);
    expect(due(two, three.slice(0, 2), 1)).toBe(true);
    const none = profileMapDocument(null, 'T', NOW);
    expect(due(none, three, 0.9)).toBe(false);
    expect(due(none, three, 1)).toBe(true);
    expect(profileMapDue(null, 'T', current(three), NOW)).toBe(true);
  });

  it('refaite si une de ses sorties n’est plus là, a changé, ou si le dossier est autre ; pas pour une sortie ajoutée', () => {
    expect(profileMapDue(doc, 'T', current([...three, source('d', 'surf', square(0, 0, 700))]), NOW)).toBe(false);
    expect(profileMapDue(doc, 'T', current(three.slice(1)), NOW)).toBe(true);
    expect(profileMapDue(doc, 'T', current([{ ...three[0], fp: 'recadree' }, ...three.slice(1)]), NOW)).toBe(true);
    expect(profileMapDue(doc, 'U', current(three), NOW)).toBe(true);
  });

  it('aucune carte possible dans un dossier : refaite tout de suite dans un autre, pas dans le même', () => {
    const none = profileMapDocument(null, 'T', NOW);
    expect(profileMapDue(none, 'T', current(three), NOW)).toBe(false);
    expect(profileMapDue(none, 'U', current(three), NOW)).toBe(true);
    expect(profileMapDue(none, null, current(three), NOW)).toBe(true);
  });

  it('montrée telle quelle avant la bibliothèque ; puis sans les sorties parties, à la couleur de leur famille du jour', () => {
    expect(shownProfileMap(doc, null, null)).toEqual(doc.frames);
    expect(files(shownProfileMap(doc, 'T', current(three.slice(1)))!.debout).sort()).toEqual(['b', 'c']);
    const moved = shownProfileMap(doc, 'T', current([{ ...three[0], family: 'surf' }, ...three.slice(1)]))!;
    expect(moved.debout.tracks.find((t) => t.file === 'a')!.family).toBe('surf');
    expect(shownProfileMap(doc, 'T', new Map())).toBeNull();
    expect(shownProfileMap(doc, 'U', current(three))).toBeNull();
    expect(shownProfileMap(profileMapDocument(null, 'T', NOW), 'T', current(three))).toBeNull();
    expect(shownProfileMap(null, 'T', current(three))).toBeNull();
  });
});

describe('image', () => {
  it('debout : la même image quand la fenêtre maigrit ; un palier de hauteur en fait une autre', () => {
    const size = (w: number, h: number) => profileMapImageSize('debout', w, h);
    expect(size(380, 650)).toEqual({ width: 630, height: 700 });
    expect(size(300, 650)).toEqual(size(380, 650));
    expect(size(380, 612)).toEqual(size(380, 650));
    expect(size(380, 720).height).toBe(800);
    // Écran bas et large : jamais moins large que son cadre, à hauteur égale.
    const low = size(507, 380);
    expect(low.width / low.height).toBeGreaterThanOrEqual(507 / 380);
  });

  it('couchée : à la hauteur du cadre, un peu plus large que lui ; cadre sans taille : rien', () => {
    expect(profileMapImageSize('couchee', 348, 148)).toEqual({ width: 400, height: 148 });
    expect(profileMapImageSize('couchee', 0, 0)).toEqual({ width: 0, height: 0 });
  });

  it('la hauteur montre celle de la zone, une trentaine de tuiles au plus quelle que soit la taille', () => {
    const { zone } = profileMapFrames([source('a', 'voile', square(0, 0, 1000))])!.debout;
    for (const [width, height] of [[360, 400], [630, 700], [1080, 1200], [1800, 2000]]) {
      const view = profileMapView(zone, width, height);
      expect(viewTiles(view).length).toBeLessThanOrEqual(36);
      const half = PROFILE_MAP_DEFAULTS.frames.debout.heightM / 2;
      expect(projectPoint(view, ...at([500, 500 + half])).y).toBeCloseTo(0, -1);
      expect(projectPoint(view, ...at([500, 500 - half])).y / height).toBeCloseTo(1, 1);
    }
  });

  it('clé : la taille, la densité, la zone, les traces et leur famille', () => {
    const { debout } = profileMapFrames([source('a', 'voile', square(0, 0, 1000)), source('b', 'course', square(0, 0, 900))])!;
    const parts = { width: 630, height: 700, pixelRatio: 1 };
    const key = profileMapImageKey(debout, parts);
    expect(profileMapImageKey({ ...debout }, { ...parts })).toBe(key);
    const others = [
      profileMapImageKey(debout, { ...parts, height: 800 }), profileMapImageKey(debout, { ...parts, pixelRatio: 2 }),
      profileMapImageKey({ ...debout, zone: { ...debout.zone, x: debout.zone.x + 1 } }, parts),
      profileMapImageKey({ ...debout, tracks: debout.tracks.slice(1) }, parts),
      profileMapImageKey({ ...debout, tracks: debout.tracks.map((t) => ({ ...t, family: 'surf' as const })) }, parts),
    ];
    expect(new Set([key, ...others]).size).toBe(6);
  });
});
