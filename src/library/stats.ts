/**
 * Statistiques des sessions (lot 5, étape 1) : totaux, graphique d'une donnée
 * par session, régularité et records, tirés du résumé des fiches (`SessionSummary`),
 * sans relire un seul GPX. Logique pure, en unités SI ; l'heure est celle de
 * l'appareil, comme le graphe de l'accueil, dont on reprend les périodes et
 * les semaines ISO (`activityChart.ts`).
 */

import type { Activity } from '../core/activities';
import { ZONE_COUNT, histogramZoneTimes } from '../core/heartRate';
import { repsDone } from '../land/heartRateSession';
import { hasPositions, isLandTreatment, sportFamily, sportTreatment, type SportFamily, type Treatment } from '../core/sportProfiles';
import { DAY_MS, addDays, addMonths, daysBetween, isoWeek, monthYearLong, monthYearShort, shortDate, stacksByActivity, startOfDay, startOfIsoWeek, startOfMonth } from '../core/calendar';
import { CHART_PERIODS, chartPeriodBounds, type ChartRange } from './activityChart';
import { effectiveGear, gearNameKey } from './gearMatch';
import type { GearChoice, GearGroup } from './notes';
import type { ManeuverResults, SessionRecord, SessionSummary, SummaryAerobic, SummaryBests, SummaryHeartRate } from './record';
import { FITNESS_TESTS, effortOf } from '../recording/fitnessTest';
import { sessionDisplayName } from './sessionName';
import { heartOriginOf } from './watchHeart';

export type StatsPeriod = ChartRange;

/** Les périodes du graphe de l'accueil, et toutes les sessions. */
export const STATS_PERIODS: { id: StatsPeriod; label: string }[] = [...CHART_PERIODS, { id: 'tout', label: 'Tout' }];

export const isStatsPeriod = (value: unknown): value is StatsPeriod => STATS_PERIODS.some((p) => p.id === value);

/** Bornes d'une période, `[fromMs, toMs[` ; `null` : sans borne de ce côté. */
export interface StatsBounds {
  fromMs: number | null;
  toMs: number | null;
}

/** Bornes d'une période qui se termine aujourd'hui : les mêmes que le graphe de l'accueil. */
export const statsPeriodBounds = (period: StatsPeriod, nowMs: number): StatsBounds =>
  period === 'tout' ? { fromMs: null, toMs: null } : chartPeriodBounds(period, nowMs);

export const inBounds = (startMs: number, bounds: StatsBounds): boolean =>
  (bounds.fromMs === null || startMs >= bounds.fromMs) && (bounds.toMs === null || startMs < bounds.toMs);

/** Ce que les statistiques retiennent d'une session. */
export interface StatSession {
  file: string;
  /** Nom montré : celui donné par l'utilisateur, sinon « Activité · Lieu » (lot 215), sinon l'activité. */
  name: string | null;
  startMs: number;
  endMs: number;
  distanceM: number;
  movingTimeS: number | null;
  /** Voile à seuil : temps en mouvement, dénominateur du ratio de vol ; `null` ailleurs et avant la version 12 du résumé. */
  inMotionS: number | null;
  /** Distance pendant le temps en action, `null` sur une fiche d'avant la version 5 du résumé. */
  movingDistanceM: number | null;
  elevationGainM: number | null;
  maxSpeedMs: number;
  activityId: string;
  family: SportFamily;
  treatment: Treatment;
  /** Session à positions ; faux sans trace (muscu) : ni distance ni vitesse, sa durée et sa FC comptent. */
  positions: boolean;
  /** Voile : manœuvres classées, `null` sans vent retenu (ni saisi, ni estimé fiable). */
  maneuverCount: number | null;
  /** Voile : leur réussite, `null` de même. */
  maneuverResults: ManeuverResults | null;
  /** Support sur foil (voile, surf) : celui de la session, sinon de son activité. */
  foil: boolean;
  waveCount: number | null;
  longestWaveM: number | null;
  longestFlightS: number | null;
  /** Surf sur foil : temps total en vol. */
  flightS: number | null;
  /** Surf : temps à l'eau, pauses et trous de trace ôtés (rame, attente et vagues) ; `null` ailleurs et avant la version 21 du résumé. */
  waterTimeS: number | null;
  /** Répétitions du compteur (fractionné). */
  reps: number;
  /** FC du résumé, `null` pour une session sans FC. */
  heartRate: SummaryHeartRate | null;
  /** FC de la montre, au poignet (`heartOriginOf`) : sa FC max est la plus haute tenue, jamais un pic (lot 341) ; absent : ceinture, ou non dit. */
  hrFromWatch?: true;
  /** Cadence moyenne en mouvement (à pied), en pas par minute, `null` sans cadence. */
  cadenceSpm: number | null;
  /** Matériel enregistré choisi dans les notes (saisi, pas calculé : hors du résumé), `null` sans choix. */
  gear: readonly GearChoice[] | null;
  /** Meilleurs 5 km, 10 km et 20 min à vélo du résumé (version 17, lot 146), et à pied ceux ramenés au plat (lot 263), `null` sans eux. */
  bests: SummaryBests | null;
  /** À pied : cases FC × coût de la VO2max du résumé (lot 263, version 27), `null` sans elles. */
  aerobic: SummaryAerobic | null;
  /** Test de VO2max allé au bout (263b), d'après le résumé ; `null` ailleurs. */
  vo2Test: StatVo2Test | null;
  /** Nom du lieu de départ (`SessionRecord.place`, lot 215), `null` sans lieu trouvé : le spot préféré du Profil. */
  placeName: string | null;
}

/** Un test de VO2max fait : sa VO2max, le nom du test, la distance et la durée de l'effort, le terrain. */
export interface StatVo2Test {
  vo2: number;
  /** « demi-Cooper », « Cooper ». */
  name: string;
  distanceM: number;
  effortS: number;
  /** Terrain vallonné : résultat moins sûr. */
  hilly: boolean;
}

/** Test de VO2max du résumé, s'il est allé au bout ; `null` sinon (FC max, effort interrompu, pas de test). */
const vo2TestOf = (test: SessionSummary['test']): StatVo2Test | null => {
  if (!test?.protocol || test.effortS === undefined || test.vo2 == null || test.effortM == null) return null;
  const protocol = FITNESS_TESTS[test.protocol];
  if (protocol.kind !== 'effort') return null;
  return { vo2: test.vo2, name: effortOf(protocol, test.effortS).name, distanceM: test.effortM, effortS: test.effortS, hilly: test.hilly === true };
};

/**
 * Session des statistiques, d'après sa fiche et son activité (`sessionActivity`) ;
 * `foil` : celui de la session, sinon de son activité, donné par l'appelant.
 */
export const statSessionOf = (file: string, record: SessionRecord, activity: Activity, foil = false): StatSession => {
  const { summary } = record;
  return {
    file,
    name: sessionDisplayName(record, activity.name),
    startMs: summary.startMs,
    endMs: summary.endMs,
    distanceM: summary.distanceM,
    movingTimeS: summary.movingTimeS,
    inMotionS: summary.inMotionS ?? null,
    movingDistanceM: summary.movingDistanceM ?? null,
    elevationGainM: summary.elevationGainM,
    maxSpeedMs: summary.maxSpeedMs,
    activityId: activity.id,
    family: sportFamily(activity.base),
    treatment: sportTreatment(activity.base),
    positions: hasPositions(activity.base),
    maneuverCount: summary.maneuverCount ?? null,
    maneuverResults: summary.maneuverResults ?? null,
    foil,
    waveCount: summary.waveCount ?? null,
    longestWaveM: summary.longestWaveM ?? null,
    longestFlightS: summary.longestFlightS ?? null,
    flightS: summary.flightS ?? null,
    waterTimeS: summary.waterTimeS ?? null,
    reps: repsDone(record.intervals),
    heartRate: summary.heartRate ?? null,
    ...(heartOriginOf(record) === 'montre' ? { hrFromWatch: true as const } : {}),
    cadenceSpm: summary.cadence?.avgSpm ?? null,
    gear: record.notes?.gear ?? null,
    bests: summary.bests ?? null,
    aerobic: summary.aerobic ?? null,
    vo2Test: vo2TestOf(summary.test),
    placeName: record.place?.name ?? null,
  };
};

/** Pièce proposée par le filtre « Matériel » de Statistiques. */
export interface GearFilterItem {
  /**
   * Clé du choix (adresse et mémoire) : l'identifiant de la pièce de la liste ; `nom:` et son nom normalisé
   * (`gearNameKey`) pour une pièce hors liste, que les sessions portent sans que la liste la connaisse.
   */
  key: string;
  label: string;
  /** Identifiant du groupe de la liste ; `nom:` et son nom normalisé pour un groupe qu'elle ne connaît pas. */
  groupId: string;
  groupName: string;
  itemName: string;
  /** Pièce que la liste ne connaît pas : retirée, renommée sous un autre identifiant, ou gardée pour une session. */
  unlisted: boolean;
}

/** Clé stable d'un nom hors liste (pièce ou groupe), lisible dans l'adresse quelle que soit la période. */
const nameKey = (name: string): string => `nom:${gearNameKey(name)}`;

/** Nom d'une pièce dans le filtre et le résumé : suivi de « (hors liste) » quand la liste ne la connaît pas. */
export const gearItemName = (item: GearFilterItem): string => (item.unlisted ? `${item.itemName} (hors liste)` : item.itemName);

/**
 * Pièces du filtre « Matériel » : toutes celles des groupes de l'activité, dans leur ordre, chacune suivie des pièces
 * hors liste que portent les `sessions` de l'activité (toutes périodes : l'adresse reste lisible quand la période
 * change) dans ce groupe, puis les groupes hors liste, à leur nom. Le nom seul, préfixé du groupe (« Mât · 85 »)
 * quand une pièce d'un autre groupe porte le même nom (`gearNameKey`).
 */
export const gearFilterItems = (groups: readonly GearGroup[], sessions: readonly StatSession[] = []): GearFilterItem[] => {
  const lines = groups.map((group) => ({
    id: group.id, name: group.name,
    items: group.items.map((item) => ({ key: item.id, name: item.name, unlisted: false })),
  }));
  for (const session of sessions) {
    for (const { choice, group, item } of effectiveGear(session.gear, groups)) {
      if (item) continue;
      const groupId = group ? group.id : nameKey(choice.groupName);
      let line = lines.find((l) => l.id === groupId);
      if (!line) {
        line = { id: groupId, name: choice.groupName, items: [] };
        lines.push(line);
      }
      const key = nameKey(choice.itemName);
      if (!line.items.some((it) => it.key === key)) line.items.push({ key, name: choice.itemName, unlisted: true });
    }
  }
  const groupsOf = new Map<string, Set<string>>();
  for (const line of lines) {
    for (const item of line.items) {
      const key = gearNameKey(item.name);
      groupsOf.set(key, (groupsOf.get(key) ?? new Set()).add(line.id));
    }
  }
  return lines.flatMap((line) => line.items.map((item) => {
    const entry: GearFilterItem = { key: item.key, label: '', groupId: line.id, groupName: line.name, itemName: item.name, unlisted: item.unlisted };
    const name = gearItemName(entry);
    return { ...entry, label: (groupsOf.get(gearNameKey(item.name))?.size ?? 0) > 1 ? `${line.name} · ${name}` : name };
  }));
};

/**
 * Session qui porte la pièce `item`, d'après son choix retenu pour chaque groupe (`effectiveGear` : rangé par
 * identifiant, sinon par nom de groupe et de pièce ; dans un groupe, la pièce de la liste plutôt qu'une hors liste).
 * Une pièce de la liste est retrouvée par son identifiant, ou par son nom dans son groupe ; une pièce hors liste par
 * son nom, dans son groupe.
 */
export const matchesGear = (session: StatSession, item: GearFilterItem, groups: readonly GearGroup[]): boolean =>
  effectiveGear(session.gear, groups).some(({ choice, group, item: found }) => {
    if (!item.unlisted) return found?.id === item.key;
    if (found) return false;
    const groupId = group ? group.id : nameKey(choice.groupName);
    return groupId === item.groupId && nameKey(choice.itemName) === item.key;
  });

// --- Matériel croisé (lot 146) : une pièce au plus par groupe, une session compte si elle les porte toutes ---

/** Pièces choisies, une au plus par groupe, dans l'ordre des groupes de l'activité. */
export type GearSelection = readonly GearFilterItem[];

/**
 * Pièces choisies d'après le paramètre `materiel` de l'adresse : `groupe:piece,groupe:piece` (identifiants, chacun
 * encodé comme un composant d'adresse) ; l'ancienne forme à une pièce (`piece`, sans groupe) est rangée dans son
 * groupe. Une pièce inconnue, ou d'un groupe qui ne la contient pas, est oubliée ; une seule par groupe, la première.
 */
export const readGearParam = (param: string | null, items: readonly GearFilterItem[]): GearFilterItem[] => {
  if (param === null || param === '') return [];
  const decode = (part: string): string => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  };
  const picked = new Map<string, GearFilterItem>();
  for (const entry of param.split(',')) {
    const colon = entry.indexOf(':');
    const groupId = colon < 0 ? null : decode(entry.slice(0, colon));
    const key = decode(colon < 0 ? entry : entry.slice(colon + 1));
    const item = items.find((it) => it.key === key && (groupId === null || it.groupId === groupId));
    if (item && !picked.has(item.groupId)) picked.set(item.groupId, item);
  }
  const order = [...new Set(items.map((it) => it.groupId))];
  return order.filter((g) => picked.has(g)).map((g) => picked.get(g)!);
};

/** Paramètre `materiel` d'une sélection (`readGearParam`), `null` sans pièce choisie. */
export const gearParamOf = (selection: GearSelection): string | null =>
  selection.length === 0 ? null : selection.map((it) => `${encodeURIComponent(it.groupId)}:${encodeURIComponent(it.key)}`).join(',');

/** Sélection où le groupe `groupId` prend la pièce `item` (`null` : toutes les pièces du groupe), dans l'ordre des groupes. */
export const withGearPick = (
  selection: GearSelection, groupId: string, item: GearFilterItem | null, items: readonly GearFilterItem[]
): GearFilterItem[] => {
  const next = [...selection.filter((it) => it.groupId !== groupId), ...(item ? [item] : [])];
  const order = [...new Set(items.map((it) => it.groupId))];
  return order.flatMap((g) => next.filter((it) => it.groupId === g));
};

/** Session qui porte chaque pièce choisie (un ET entre les groupes) ; sans pièce choisie, toutes comptent. */
export const matchesGearSelection = (session: StatSession, selection: GearSelection, groups: readonly GearGroup[]): boolean =>
  selection.every((item) => matchesGear(session, item, groups));

/** Une ligne du filtre « Matériel » : un groupe de l'activité et ses pièces. */
export interface GearFilterRow {
  groupId: string;
  groupName: string;
  items: GearFilterItem[];
}

/**
 * Lignes du filtre « Matériel », une par groupe de l'activité qui a des pièces, dans leur ordre, puis les groupes
 * hors liste (`gearFilterItems`) : seulement celles
 * dont une des `sessions` (l'activité sur la période) porte une pièce, ou dont une pièce est choisie.
 */
export const gearFilterRows = (
  items: readonly GearFilterItem[], sessions: readonly StatSession[], selection: GearSelection, groups: readonly GearGroup[]
): GearFilterRow[] => {
  const rows: GearFilterRow[] = [];
  for (const item of items) {
    const row = rows.find((r) => r.groupId === item.groupId);
    if (row) row.items.push(item);
    else rows.push({ groupId: item.groupId, groupName: item.groupName, items: [item] });
  }
  return rows.filter((row) => selection.some((it) => it.groupId === row.groupId)
    || sessions.some((s) => row.items.some((it) => matchesGear(s, it, groups))));
};

/**
 * Pièce choisie en clair, dans le résumé de « Sélection » : « Foil 700 » ; le nom seul s'il commence par celui du
 * groupe ; suivi de « (hors liste) » pour une pièce que la liste ne connaît pas.
 */
export const gearPickLabel = (item: GearFilterItem): string => {
  const name = item.itemName.trim();
  const group = item.groupName.trim();
  const shown = gearItemName({ ...item, itemName: name });
  return group === '' || gearNameKey(name).startsWith(gearNameKey(group)) ? shown : `${group} ${shown}`;
};

/** Choix de Statistiques, tel que l'adresse le porte ; `null` : « Tout », « Toutes », « Tous ». */
export interface StatsChoice {
  family: SportFamily | null;
  activityId: string | null;
  period: StatsPeriod;
  /** Paramètre `materiel` (`gearParamOf`). */
  gear: string | null;
}

/** Choix ramené à ce que l'adresse garde : pas d'activité sans famille, pas de matériel sans activité, vide comme « Tout ». */
export const normalizeStatsChoice = (choice: StatsChoice): StatsChoice => {
  const family = choice.family;
  const activityId = family !== null && choice.activityId !== null && choice.activityId !== '' ? choice.activityId : null;
  const gear = activityId !== null && choice.gear !== null && choice.gear !== '' ? choice.gear : null;
  return { family, activityId, period: choice.period, gear };
};

/**
 * Ce qui change de `current` à `next` (fenêtre « Sélection », lot 251) : `'aucun'`, rien ; `'periode'`, la période
 * seule (l'adresse est remplacée) ; `'niveau'`, la famille, l'activité ou le matériel (l'adresse s'empile dans
 * l'historique), période comprise ou non.
 */
export const statsChoiceChange = (current: StatsChoice, next: StatsChoice): 'aucun' | 'periode' | 'niveau' => {
  const a = normalizeStatsChoice(current);
  const b = normalizeStatsChoice(next);
  if (a.family !== b.family || a.activityId !== b.activityId || a.gear !== b.gear) return 'niveau';
  return a.period !== b.period ? 'periode' : 'aucun';
};

/** Totaux d'un ensemble de sessions. */
export interface StatsTotals {
  sessions: number;
  /** Durée totale, du premier au dernier point, en secondes. */
  durationS: number;
  /** Temps en action, sur les sessions qui le connaissent. */
  movingTimeS: number;
  /** Distance en action de ces mêmes sessions : elle donne la vitesse moyenne en action. */
  movingDistanceM: number;
  distanceM: number;
  /** D+ cumulé, sur les sessions à pied et à vélo (traitement) qui en ont un (`elevationSessions`). */
  elevationGainM: number;
  elevationSessions: number;
  maxSpeedMs: number | null;
  /** Manœuvres, sur les sessions de voile déjà ouvertes (`maneuverSessions`). */
  maneuvers: number;
  maneuverSessions: number;
  waves: number;
  waveSessions: number;
  longestWaveM: number | null;
  longestFlightS: number | null;
  reps: number;
}

const maxOrNull = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

export const statsTotals = (sessions: readonly StatSession[]): StatsTotals => {
  const t: StatsTotals = {
    sessions: 0, durationS: 0, movingTimeS: 0, movingDistanceM: 0, distanceM: 0, elevationGainM: 0, elevationSessions: 0,
    maxSpeedMs: null, maneuvers: 0, maneuverSessions: 0, waves: 0, waveSessions: 0, longestWaveM: null, longestFlightS: null, reps: 0,
  };
  for (const s of sessions) {
    t.sessions++;
    t.durationS += Math.max(0, (s.endMs - s.startMs) / 1000);
    t.distanceM += s.distanceM;
    // Sans trace (muscu) : ni temps ni distance en action, qui feraient la vitesse moyenne.
    if (s.positions && s.movingTimeS !== null && s.movingTimeS > 0) {
      t.movingTimeS += s.movingTimeS;
      // La distance entière, le temps que la fiche soit recalculée (version 5 du résumé).
      t.movingDistanceM += s.movingDistanceM ?? s.distanceM;
    }
    // Sur l'eau, l'altitude du GPS n'est que du bruit : seules les sessions à terre ont un D+.
    if (s.elevationGainM !== null && isLandTreatment(s.treatment)) {
      t.elevationGainM += s.elevationGainM;
      t.elevationSessions++;
    }
    if (s.maxSpeedMs > 0) t.maxSpeedMs = maxOrNull(t.maxSpeedMs, s.maxSpeedMs);
    if (s.maneuverCount !== null) {
      t.maneuvers += s.maneuverCount;
      t.maneuverSessions++;
    }
    if (s.waveCount !== null) {
      t.waves += s.waveCount;
      t.waveSessions++;
    }
    t.longestWaveM = maxOrNull(t.longestWaveM, s.longestWaveM);
    t.longestFlightS = maxOrNull(t.longestFlightS, s.longestFlightS);
    t.reps += s.reps;
  }
  return t;
};

/** Vitesse moyenne en action, en m/s ; `null` sans temps en action. */
export const averageMovingSpeedMs = (t: StatsTotals): number | null => (t.movingTimeS > 0 ? t.movingDistanceM / t.movingTimeS : null);

/**
 * Totaux par groupe (famille, activité), dans l'ordre de `order` ; un groupe
 * absent de cet ordre vient après, dans l'ordre d'apparition. Un groupe sans
 * session n'y est pas.
 */
export const groupTotals = <K extends string>(
  sessions: readonly StatSession[], keyOf: (s: StatSession) => K, order: readonly K[]
): { key: K; totals: StatsTotals }[] => {
  const groups = new Map<K, StatSession[]>();
  for (const s of sessions) {
    const key = keyOf(s);
    const list = groups.get(key);
    if (list) list.push(s);
    else groups.set(key, [s]);
  }
  const keys = [...order.filter((k) => groups.has(k)), ...[...groups.keys()].filter((k) => !order.includes(k))];
  return keys.map((key) => ({ key, totals: statsTotals(groups.get(key)!) }));
};

// --- Graphique : une donnée par session ---

/** Données du graphique. */
export type StatsMetricKey = 'vmax' | 'moyenne' | 'duree' | 'distance' | 'denivele' | 'cadence' | 'vol' | 'reussite' | 'vagues' | 'vague' | 'volMax';

/** Sorte de valeur, qui donne l'axe et le format ; toutes en SI (m/s, s, m), le pourcentage de 0 à 100. */
export type StatsMetricUnit = 'vitesse' | 'duree' | 'distance' | 'pourcent' | 'nombre' | 'metres' | 'secondes' | 'cadence';

export interface StatsMetricSeries {
  key: string;
  label: string;
  /** Valeur d'une session, `null` si elle n'en a pas. */
  value: (s: StatSession) => number | null;
}

export interface StatsMetric {
  key: StatsMetricKey;
  label: string;
  unit: StatsMetricUnit;
  /** Familles où la donnée a un sens ; `null` : toutes. */
  families: readonly SportFamily[] | null;
  /** Proposée dans la vue d'ensemble, où les unités se mêlent. */
  overview: boolean;
  /** Une série, ou deux (virements et empannages). */
  series: StatsMetricSeries[];
  /** Ligne du record qui court (vitesse max) ; sinon, une tendance. */
  record: boolean;
}

const durationOf = (s: StatSession): number | null => (s.endMs > s.startMs ? (s.endMs - s.startMs) / 1000 : null);

const positive = (value: number | null): number | null => (value !== null && Number.isFinite(value) && value > 0 ? value : null);

const percent = (part: number, whole: number | null): number | null =>
  whole !== null && whole > 0 && Number.isFinite(part) ? Math.min(100, Math.max(0, (part / whole) * 100)) : null;

/** Réussite d'une sorte de manœuvre, en %, `null` sans manœuvre de cette sorte. */
const successRate = (success: number, fail: number): number | null => percent(success, success + fail);

const LAND_FAMILIES: readonly SportFamily[] = ['course', 'velo', 'fractionne'];

const single = (key: string, label: string, value: StatsMetricSeries['value']): StatsMetricSeries[] => [{ key, label, value }];

/** Les données du graphique, dans l'ordre des pastilles. */
export const STATS_METRICS: readonly StatsMetric[] = [
  {
    key: 'vmax', label: 'Vitesse max', unit: 'vitesse', families: null, overview: false, record: true,
    series: single('vmax', 'Vitesse max', (s) => positive(s.maxSpeedMs)),
  },
  {
    key: 'moyenne', label: 'Moyenne en action', unit: 'vitesse', families: null, overview: false, record: false,
    series: single('moyenne', 'Moyenne en action', (s) =>
      s.movingDistanceM !== null && s.movingTimeS !== null && s.movingTimeS > 0 ? positive(s.movingDistanceM / s.movingTimeS) : null),
  },
  { key: 'duree', label: 'Durée', unit: 'duree', families: null, overview: true, record: false, series: single('duree', 'Durée', durationOf) },
  { key: 'distance', label: 'Distance', unit: 'distance', families: null, overview: false, record: false, series: single('distance', 'Distance', (s) => positive(s.distanceM)) },
  {
    key: 'denivele', label: 'Dénivelé positif', unit: 'metres', families: LAND_FAMILIES, overview: false, record: false,
    series: single('denivele', 'Dénivelé positif', (s) => (s.elevationGainM !== null && Number.isFinite(s.elevationGainM) ? Math.max(0, s.elevationGainM) : null)),
  },
  {
    // À pied (course, marche, fractionné à pied) : la cadence mesurée par le téléphone ou la montre.
    key: 'cadence', label: 'Cadence moyenne', unit: 'cadence', families: ['course', 'fractionne'], overview: false, record: false,
    series: single('cadence', 'Cadence moyenne', (s) => positive(s.cadenceSpm)),
  },
  {
    // Voile : le « Ratio de vol » de l'analyse, temps en action sur le temps en mouvement (sur la durée pour
    // une fiche d'avant la version 12), sur foil seulement ; surf : le temps des vols.
    key: 'vol', label: '% de vol', unit: 'pourcent', families: ['voile', 'surf'], overview: false, record: false,
    series: single('vol', '% de vol', (s) => {
      if (s.family === 'surf') return s.flightS !== null ? percent(s.flightS, durationOf(s)) : null;
      return s.foil && s.movingTimeS !== null ? percent(s.movingTimeS, s.inMotionS ?? durationOf(s)) : null;
    }),
  },
  {
    key: 'reussite', label: '% de manœuvres réussies', unit: 'pourcent', families: ['voile'], overview: false, record: false,
    series: [
      { key: 'virements', label: 'Virements', value: (s) => (s.maneuverResults ? successRate(s.maneuverResults.tackSuccess, s.maneuverResults.tackFail) : null) },
      { key: 'empannages', label: 'Empannages', value: (s) => (s.maneuverResults ? successRate(s.maneuverResults.jibeSuccess, s.maneuverResults.jibeFail) : null) },
    ],
  },
  { key: 'vagues', label: 'Vagues', unit: 'nombre', families: ['surf'], overview: false, record: false, series: single('vagues', 'Vagues', (s) => s.waveCount) },
  { key: 'vague', label: 'Plus longue vague', unit: 'metres', families: ['surf'], overview: false, record: false, series: single('vague', 'Plus longue vague', (s) => positive(s.longestWaveM)) },
  { key: 'volMax', label: 'Plus long vol', unit: 'secondes', families: ['surf'], overview: false, record: false, series: single('volMax', 'Plus long vol', (s) => positive(s.longestFlightS)) },
];

export const isStatsMetricKey = (value: unknown): value is StatsMetricKey => STATS_METRICS.some((m) => m.key === value);

export const statsMetric = (key: StatsMetricKey): StatsMetric => STATS_METRICS.find((m) => m.key === key)!;

/** Donnée par défaut : la vitesse max dans une famille, la durée dans la vue d'ensemble. */
export const defaultMetricKey = (family: SportFamily | null): StatsMetricKey => (family === null ? 'duree' : 'vmax');

/**
 * Données proposées pour une famille (`null` : la vue d'ensemble) : celles qui
 * y ont un sens et une valeur pour au moins une des sessions données.
 */
export const metricsOf = (family: SportFamily | null, sessions: readonly StatSession[]): StatsMetric[] =>
  STATS_METRICS.filter(
    (m) => (family === null ? m.overview : m.families === null || m.families.includes(family))
      && sessions.some((s) => m.series.some((serie) => serie.value(s) !== null))
  );

/** Un point du graphique : une session, sa valeur, et la ligne grise (record qui court, ou tendance) à sa date. */
export interface MetricPoint {
  file: string;
  startMs: number;
  activityId: string;
  value: number;
  line: number;
  /** Vitesse max : la session a battu le record d'avant (la première le fait). */
  isRecord: boolean;
}

/** Sessions moyennées par la tendance : la session et les précédentes de sa série. */
export const TREND_SESSIONS = 5;

/**
 * Points d'une donnée, par série, dans l'ordre des dates ; une session sans
 * valeur est écartée. La ligne grise est le record qui court pour la vitesse
 * max, sinon la moyenne des `trendSessions` dernières sessions de la série.
 */
export const metricSeries = (
  sessions: readonly StatSession[], metric: StatsMetric, trendSessions = TREND_SESSIONS
): { key: string; label: string; points: MetricPoint[] }[] => {
  const sorted = [...sessions].sort((a, b) => a.startMs - b.startMs);
  return metric.series.map((serie) => {
    const points: MetricPoint[] = [];
    let best = -Infinity;
    for (const s of sorted) {
      const value = serie.value(s);
      if (value === null || !Number.isFinite(value)) continue;
      let line: number;
      let isRecord = false;
      if (metric.record) {
        isRecord = value > best;
        if (isRecord) best = value;
        line = best;
      } else {
        const window = [...points.slice(Math.max(0, points.length - trendSessions + 1)).map((p) => p.value), value];
        line = window.reduce((a, b) => a + b, 0) / window.length;
      }
      points.push({ file: s.file, startMs: s.startMs, activityId: s.activityId, value, line, isRecord });
    }
    return { key: serie.key, label: serie.label, points };
  });
};

/**
 * Heures totales de chaque semaine (lundi au dimanche) de la sélection, de la semaine de la première session à
 * celle de la dernière ; une semaine sans session vaut 0. `midMs` : milieu de la semaine, où le graphe pose le point.
 */
export const weeklyDurations = (
  sessions: readonly StatSession[]
): { weekStartMs: number; midMs: number; durationS: number }[] => {
  if (sessions.length === 0) return [];
  const totals = new Map<number, number>();
  let first = Infinity;
  let last = -Infinity;
  for (const s of sessions) {
    const week = startOfIsoWeek(s.startMs);
    first = Math.min(first, week);
    last = Math.max(last, week);
    totals.set(week, (totals.get(week) ?? 0) + (durationOf(s) ?? 0));
  }
  const weeks: { weekStartMs: number; midMs: number; durationS: number }[] = [];
  for (let w = first; w <= last; w = addDays(w, 7)) {
    weeks.push({ weekStartMs: w, midMs: addDays(w, 3) + 12 * 3_600_000, durationS: totals.get(w) ?? 0 });
  }
  return weeks;
};

/** Une barre du graphe de la régularité : une semaine ou un mois. */
export interface RegularityBar {
  startMs: number;
  endMs: number;
  /** Repère sous la barre : « S12 », « janv. 26 ». */
  label: string;
  /** La semaine ou le mois en clair. */
  title: string;
  count: number;
  /** Sessions par activité, dans l'ordre des activités. */
  stacks: { activityId: string; count: number }[];
}

export interface Regularity {
  /** Semaines de la période, depuis celle de la plus vieille session si elle est plus récente que son début. */
  weeks: number;
  /**
   * Semaines écoulées de la période, à diviser un total par semaine : ses jours du calendrier (du plus tardif de son
   * début et du jour de la plus vieille session, à aujourd'hui compris ou à sa fin), 7 au moins, divisés par 7. Une
   * semaine à peine entamée n'y compte que ses jours, au contraire de `weeks`. 0 sans période ni session.
   */
  elapsedWeeks: number;
  activeWeeks: number;
  /** Sessions par semaine écoulée (`elapsedWeeks`), en moyenne sur la période. */
  perWeek: number;
  /** Plus longue suite de semaines actives consécutives de la période. */
  longestStreak: number;
  /** Suite en cours : semaines actives jusqu'à celle-ci, ou jusqu'à la précédente si celle-ci est vide. */
  currentStreak: number;
  /** Semaines depuis la dernière session (0 : cette semaine), `null` sans session. */
  weeksSinceLast: number | null;
  /** Une barre par semaine jusqu'à un an, par mois au-delà. */
  barUnit: 'semaine' | 'mois';
  bars: RegularityBar[];
}

/** Au-delà de ce nombre de semaines, les barres se font par mois. */
const MAX_WEEKLY_BARS = 53;

const WEEK_MS = 7 * DAY_MS;

/**
 * Régularité d'un ensemble de sessions sur une période qui se termine
 * aujourd'hui (`nowMs`). La suite en cours et les semaines depuis la dernière
 * session regardent toutes les sessions données, pas seulement la période.
 * La période commence au plus tôt à la semaine de la plus vieille session
 * donnée. `activityOrder` fixe l'ordre des piles.
 */
export const regularity = (
  sessions: readonly StatSession[], bounds: StatsBounds, nowMs: number, activityOrder: readonly string[]
): Regularity => {
  const past = sessions.filter((s) => s.startMs <= nowMs);
  const inside = past.filter((s) => inBounds(s.startMs, bounds)).sort((a, b) => a.startMs - b.startMs);
  const order = [...activityOrder];
  for (const s of inside) if (!order.includes(s.activityId)) order.push(s.activityId);

  // Suite en cours et dernière session, sur toutes les sessions.
  const thisWeek = startOfIsoWeek(nowMs);
  const allWeeks = new Set(past.map((s) => startOfIsoWeek(s.startMs)));
  let cursor = allWeeks.has(thisWeek) ? thisWeek : addDays(thisWeek, -7);
  let currentStreak = 0;
  while (allWeeks.has(cursor)) {
    currentStreak++;
    cursor = addDays(cursor, -7);
  }
  const lastMs = past.reduce<number | null>((m, s) => (m === null || s.startMs > m ? s.startMs : m), null);
  const weeksSinceLast = lastMs === null ? null : Math.round((thisWeek - startOfIsoWeek(lastMs)) / WEEK_MS);

  // Semaines de la période, depuis la plus vieille session donnée si elle est plus récente que son début :
  // une activité commencée il y a deux mois ne compte pas l'année entière.
  const oldestMs = past.reduce<number | null>((m, s) => (m === null || s.startMs < m ? s.startMs : m), null);
  const firstMs = inside.length === 0 ? bounds.fromMs : bounds.fromMs === null || oldestMs! > bounds.fromMs ? oldestMs : bounds.fromMs;
  const weekStarts: number[] = [];
  if (firstMs !== null) {
    const lastWeek = bounds.toMs === null ? thisWeek : Math.min(thisWeek, startOfIsoWeek(bounds.toMs - 1));
    for (let w = startOfIsoWeek(firstMs); w <= lastWeek; w = addDays(w, 7)) weekStarts.push(w);
  }
  // Jours écoulés, aujourd'hui compris, pour les moyennes par semaine : par le calendrier, jamais en millisecondes.
  const lastDay = Math.min(startOfDay(nowMs), bounds.toMs === null ? Infinity : startOfDay(bounds.toMs - 1));
  const elapsedWeeks = firstMs === null ? 0 : Math.max(7, daysBetween(startOfDay(firstMs), lastDay) + 1) / 7;
  const activeSet = new Set(inside.map((s) => startOfIsoWeek(s.startMs)));
  let longestStreak = 0;
  let run = 0;
  for (const w of weekStarts) {
    run = activeSet.has(w) ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }
  const activeWeeks = weekStarts.filter((w) => activeSet.has(w)).length;

  const barUnit = weekStarts.length > MAX_WEEKLY_BARS ? 'mois' : 'semaine';
  const bars: RegularityBar[] = [];
  if (weekStarts.length > 0) {
    const slots: { startMs: number; endMs: number; label: string; title: string }[] = [];
    if (barUnit === 'semaine') {
      for (const w of weekStarts) {
        const { week } = isoWeek(w);
        slots.push({ startMs: w, endMs: addDays(w, 7), label: `S${week}`, title: `Semaine ${week}, du ${shortDate(w)} au ${shortDate(addDays(w, 6))}` });
      }
    } else {
      const lastMonth = startOfMonth(nowMs);
      for (let m = startOfMonth(weekStarts[0]); m <= lastMonth; m = addMonths(m, 1)) {
        const d = new Date(m);
        slots.push({
          startMs: m, endMs: addMonths(m, 1),
          label: monthYearShort(d),
          title: monthYearLong(d),
        });
      }
    }
    let i = 0;
    for (const slot of slots) {
      const mine: StatSession[] = [];
      while (i < inside.length && inside[i].startMs < slot.startMs) i++;
      while (i < inside.length && inside[i].startMs < slot.endMs) mine.push(inside[i++]);
      bars.push({ ...slot, count: mine.length, stacks: stacksByActivity(mine, order) });
    }
  }

  return {
    weeks: weekStarts.length,
    elapsedWeeks,
    activeWeeks,
    perWeek: elapsedWeeks > 0 ? inside.length / elapsedWeeks : 0,
    longestStreak,
    currentStreak,
    weeksSinceLast,
    barUnit,
    bars,
  };
};

/** Records qu'on peut classer. */
export type StatsRecordKind = 'vitesse' | 'distance' | 'duree' | 'denivele' | 'manoeuvres' | 'vague' | 'vol';

/** Valeur d'une session pour un record, `null` si elle n'en a pas. */
export const RECORD_VALUE: Record<StatsRecordKind, (s: StatSession) => number | null> = {
  vitesse: (s) => (s.maxSpeedMs > 0 ? s.maxSpeedMs : null),
  distance: (s) => (s.distanceM > 0 ? s.distanceM : null),
  duree: (s) => (s.endMs > s.startMs ? (s.endMs - s.startMs) / 1000 : null),
  denivele: (s) => (s.elevationGainM !== null && s.elevationGainM > 0 ? s.elevationGainM : null),
  manoeuvres: (s) => (s.maneuverCount !== null && s.maneuverCount > 0 ? s.maneuverCount : null),
  vague: (s) => (s.longestWaveM !== null && s.longestWaveM > 0 ? s.longestWaveM : null),
  vol: (s) => (s.longestFlightS !== null && s.longestFlightS > 0 ? s.longestFlightS : null),
};

/** Records d'une famille, dans l'ordre d'affichage ; `null` : toutes les familles mêlées. */
export const recordKindsOf = (family: SportFamily | null): StatsRecordKind[] => {
  const common: StatsRecordKind[] = ['vitesse', 'distance', 'duree'];
  if (family === 'voile') return [...common, 'manoeuvres'];
  if (family === 'surf') return [...common, 'vague', 'vol'];
  if (family === 'course' || family === 'velo' || family === 'fractionne') return [...common, 'denivele'];
  return ['distance', 'duree'];
};

/** Les `n` meilleures sessions pour un record ; à égalité, la plus ancienne d'abord. */
export const topSessions = (
  sessions: readonly StatSession[], kind: StatsRecordKind, n = 3
): { session: StatSession; value: number }[] =>
  sessions
    .map((session) => ({ session, value: RECORD_VALUE[kind](session) }))
    .filter((e): e is { session: StatSession; value: number } => e.value !== null)
    .sort((a, b) => b.value - a.value || a.session.startMs - b.session.startMs)
    .slice(0, n);

/** Pas des repères d'un axe des dates. */
export type DateTickUnit = 'jour' | 'mois' | 'annee';

const HOUR_MS = 3_600_000;

const TICK_STEPS: { unit: DateTickUnit; days?: number; months?: number }[] = [
  { unit: 'jour', days: 1 },
  { unit: 'jour', days: 2 },
  { unit: 'jour', days: 7 },
  { unit: 'jour', days: 14 },
  { unit: 'mois', months: 1 },
  { unit: 'mois', months: 2 },
  { unit: 'mois', months: 3 },
  { unit: 'mois', months: 6 },
  { unit: 'annee', months: 12 },
  { unit: 'annee', months: 24 },
  { unit: 'annee', months: 60 },
  { unit: 'annee', months: 120 },
];

const ticksOfStep = (min: number, max: number, step: (typeof TICK_STEPS)[number]): number[] => {
  const ticks: number[] = [];
  if (step.days !== undefined) {
    // Une semaine ou plus : les lundis.
    let t = step.days >= 7 ? startOfIsoWeek(min) : startOfDay(min);
    for (; t <= max; t = addDays(t, step.days)) if (t >= min) ticks.push(t);
    return ticks;
  }
  const months = step.months!;
  for (let t = startOfMonth(min); t <= max; t = addMonths(t, 1)) {
    const d = new Date(t);
    if (t >= min && (d.getFullYear() * 12 + d.getMonth()) % months === 0) ticks.push(t);
  }
  return ticks;
};

/**
 * Repères ronds d'un axe des dates entre `min` et `max` (des minuits, des
 * lundis, des premiers du mois, des premiers janvier) : le pas le plus fin
 * qui n'en donne pas plus de `maxTicks`.
 */
export const dateTicks = (min: number, max: number, maxTicks = 6): { ticks: number[]; unit: DateTickUnit } => {
  for (const step of TICK_STEPS) {
    // Un pas qui donne sûrement trop de repères est sauté sans les construire (sur dix ans, le pas d'un jour en
    // ferait 3 650, à chaque image d'un zoom) : au moins `écart / pas le plus long` moins un, l'heure d'été comprise.
    const longestStepMs = step.days !== undefined ? step.days * (DAY_MS + HOUR_MS) : step.months! * 31 * DAY_MS;
    if (Math.floor((max - min) / longestStepMs) - 1 > maxTicks) continue;
    const ticks = ticksOfStep(min, max, step);
    if (ticks.length <= maxTicks) return { ticks, unit: step.unit };
  }
  const last = TICK_STEPS[TICK_STEPS.length - 1];
  return { ticks: ticksOfStep(min, max, last), unit: last.unit };
};

/** Un repère de l'axe des dates en clair : « 12 mars », « mars 26 », « 2026 ». */
export const formatDateTick = (ms: number, unit: DateTickUnit): string => {
  const d = new Date(ms);
  if (unit === 'annee') return String(d.getFullYear());
  if (unit === 'mois') return monthYearShort(d);
  return shortDate(d);
};

// --- Cardio : tiré de la FC du résumé, avec les zones du moment ---

/** TRIMP d'une session (`banisterTrimp`, avec le pratiquant du moment), `null` sans FC ou sans FC max connue. */
export type TrimpOf = (s: Pick<StatSession, 'activityId' | 'heartRate'>) => number | null;

export interface CardioTotals {
  /** Sessions qui ont de la FC. */
  sessions: number;
  /** Temps couvert par la FC, en secondes. */
  coveredS: number;
  /** FC moyenne pondérée par le temps couvert, `null` sans FC. */
  avgBpm: number | null;
  maxBpm: number | null;
  /** Secondes par zone, de « sous Z1 » à Z5 ; `null` sans zones. */
  zoneTimesS: number[] | null;
  /** TRIMP cumulé des sessions qui en ont un ; `null` sans FC max connue (`trimpOf` absent). */
  load: number | null;
}

/** Zones de chaque session : celles du pratiquant, décalées pour son activité (`HeartRateZones`). */
export type ZoneBoundsOf = (s: StatSession) => readonly number[];

/** FC max d'une session : son pic ; de la montre, seulement la plus haute tenue (lot 341), `null` si rien n'a tenu. */
const sessionHrMax = (s: StatSession, hr: SummaryHeartRate): number | null => (s.hrFromWatch ? hr.heldMaxBpm ?? null : hr.maxBpm);

/** Totaux cardio ; `zoneBoundsOf` `null` : pas de zones (ni FC max, ni âge, ni seuils saisis). */
export const cardioTotals = (sessions: readonly StatSession[], zoneBoundsOf: ZoneBoundsOf | null, trimpOf: TrimpOf | null): CardioTotals => {
  const t: CardioTotals = {
    sessions: 0, coveredS: 0, avgBpm: null, maxBpm: null,
    zoneTimesS: zoneBoundsOf ? new Array<number>(ZONE_COUNT + 1).fill(0) : null, load: trimpOf ? 0 : null,
  };
  let weighted = 0;
  for (const s of sessions) {
    const hr = s.heartRate;
    if (!hr) continue;
    t.sessions++;
    t.coveredS += hr.coveredS;
    weighted += hr.avgBpm * hr.coveredS;
    t.maxBpm = maxOrNull(t.maxBpm, sessionHrMax(s, hr));
    if (zoneBoundsOf && t.zoneTimesS) {
      const times = histogramZoneTimes(hr.histogram, zoneBoundsOf(s));
      times.forEach((sec, z) => (t.zoneTimesS![z] += sec));
    }
    if (trimpOf) t.load! += trimpOf(s) ?? 0;
  }
  t.avgBpm = t.coveredS > 0 ? weighted / t.coveredS : null;
  return t;
};

/** FC moyenne et max de chaque session qui en a, dans l'ordre des dates. */
export const heartRatePoints = (sessions: readonly StatSession[]): { file: string; startMs: number; activityId: string; avgBpm: number; maxBpm: number }[] =>
  sessions
    .filter((s) => s.heartRate !== null)
    .sort((a, b) => a.startMs - b.startMs)
    .map((s) => ({
      file: s.file, startMs: s.startMs, activityId: s.activityId, avgBpm: s.heartRate!.avgBpm, maxBpm: sessionHrMax(s, s.heartRate!) ?? s.heartRate!.maxBpm,
    }));

/** Éléments rangés par activité, dans l'ordre où chaque activité apparaît, chacun gardant son rang d'origine. */
export const groupByActivity = <T extends { activityId: string }>(items: readonly T[]): [string, T[]][] => {
  const byActivity = new Map<string, T[]>();
  for (const item of items) {
    const list = byActivity.get(item.activityId);
    if (list) list.push(item);
    else byActivity.set(item.activityId, [item]);
  }
  return [...byActivity.entries()];
};
