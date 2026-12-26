/**
 * Lecture d'un fichier FIT (format binaire des montres Garmin, Suunto, Coros…),
 * sans dépendance externe : en-tête, définitions, données. Lecteur pur, en unités
 * SI (m, m/s, ms, degrés). Numéros de messages et de champs : profil FIT officiel.
 *
 * Seul ce qui sert à ranger une session est relu : le type du fichier
 * (`file_id`), le sport (`session`, à défaut `sport`), la minuterie (`event`),
 * les points (`record`) et les champs développeur numériques de la session,
 * nommés par leur description (`field_description`, lot 247 : l'activité, le
 * vent, les vagues et les timers de la montre). La distance que la montre affiche
 * (`sessions`, à défaut `recordDistanceM`, lot 296) n'est lue que pour être montrée
 * à côté : celle d'une session est toujours l'intégrale de la vitesse retenue.
 *
 * Un fichier coupé rend ce qui a été lu jusqu'à la coupure (`truncated`) ; la somme
 * de contrôle n'est pas vérifiée, pour la même raison : mieux vaut les points lus
 * qu'un refus. Seul un fichier qui n'est pas un FIT lève une erreur.
 */

import { isTrackPosition } from './geo';

/** Type de fichier d'une activité (`file` du profil FIT). */
export const FIT_FILE_ACTIVITY = 4;

export interface FitRecord {
  /** Instant du point, en millisecondes depuis l'époque Unix. */
  timeMs: number;
  /** Position, en degrés ; les deux présentes, ou aucune. */
  lat?: number;
  lon?: number;
  altitudeM?: number;
  speedMs?: number;
  heartRateBpm?: number;
  /** Cadence telle que le FIT la donne : foulées par minute à pied, tours par minute à vélo. */
  cadence?: number;
}

/** Minuterie de la montre : `running` à vrai quand elle repart, à faux quand elle s'arrête. */
export interface FitTimerEvent {
  timeMs: number;
  running: boolean;
}

/** Un message `session` : un seul par sortie, un par sport (transitions comprises) dans un multisport. */
export interface FitSession {
  /** Départ et fin, en millisecondes depuis l'époque Unix. */
  startMs?: number;
  endMs?: number;
  /** Distance totale que la montre affiche, en mètres. */
  distanceM?: number;
}

export interface ParsedFit {
  /** Type du fichier (`FIT_FILE_ACTIVITY` pour une activité), `null` sans `file_id` lisible. */
  fileType: number | null;
  /** Numéros de sport du fichier : un par `session`, à défaut ceux des messages `sport`. */
  sportCodes: number[];
  /** Les messages `session`, dans l'ordre du fichier. */
  sessions: FitSession[];
  /**
   * Dernière distance cumulée des points, en mètres. Absente si aucun ne la porte, ou si elle revient en arrière
   * (compteur reparti de zéro d'un sport à l'autre, FIT mis bout à bout) : la dernière ne dirait qu'une partie.
   */
  recordDistanceM?: number;
  records: FitRecord[];
  timerEvents: FitTimerEvent[];
  /** Fichier coupé, ou abîmé au point qu'on ne peut lire la suite : ce qui précède est rendu. */
  truncated: boolean;
  /** Plus de points que le plafond de lecture (`maxRecords`) : la lecture s'est arrêtée là, le fichier est à refuser. */
  tooManyRecords: boolean;
  /**
   * Champs développeur numériques du premier message `session`, par le nom que leur donne leur description
   * (message 206) ; une valeur invalide (65535 pour un entier de 16 bits) ou un champ sans description est absent.
   */
  sessionDeveloper: Record<string, number>;
  /** Les champs développeur de texte du même message (`activite_id`, l'activité choisie sur la montre). */
  sessionDeveloperText: Record<string, string>;
  /**
   * Les champs développeur du même message faits d'une liste d'entiers de 16 bits sans signe (`timers`, les timers de
   * fractionné de la montre, élément 355), valeurs brutes : 65535 y reste, ce peut être une vraie moitié de nombre.
   */
  sessionDeveloperLists: Record<string, number[]>;
}

/**
 * Plafond de points (messages `record` datés) lus dans un FIT (repris de Gtracker, lot 239). Un FIT écrit ses points
 * en quelques octets et en produit dix fois plus en GPX : sans borne, un fichier fabriqué exprès de quelques
 * mégaoctets épuise la mémoire du téléphone. 4 h à 5 points par seconde font 72 000 points, 24 h à 1 point par
 * seconde 86 400 ; ce plafond garde le GPX produit sous les 30 Mo d'une session de la mémoire. Gtracker en garde
 * 120 000, mais n'écrit pas la cadence : avec elle, chaque champ à sa plus longue écriture, 120 000 points font 34 Mo
 * (`fitToGpx.test.ts`).
 */
export const MAX_FIT_RECORDS = 100_000;

/** Options de `parseFit`. */
export interface ParseFitOptions {
  /** Plafond de points lus, `MAX_FIT_RECORDS` par défaut. */
  maxRecords?: number;
}

const HEADER_SIZES = new Set([12, 14]);
const SIGNATURE = [0x2e, 0x46, 0x49, 0x54]; // « .FIT »
const CRC_SIZE = 2;

/** Époque du FIT : le 31/12/1989 à 00:00:00 UTC. */
const FIT_EPOCH_MS = Date.UTC(1989, 11, 31);
/** Sous cette valeur, un `date_time` compte les secondes depuis l'allumage de l'appareil : ce n'est pas une date. */
const MIN_ABSOLUTE_TIME = 0x10000000;
const SEMICIRCLE_TO_DEG = 180 / 2 ** 31;

// Messages et champs du profil FIT.
const MESG_FILE_ID = 0;
const MESG_SPORT = 12;
const MESG_SESSION = 18;
const MESG_RECORD = 20;
const MESG_EVENT = 21;
const MESG_FIELD_DESCRIPTION = 206;
const FIELD_TIMESTAMP = 253;
/** Types de base du texte (`string`) et de l'entier de 16 bits sans signe, dans les 5 bits bas. */
const BASE_STRING = 7;
const BASE_UINT16 = 4;
const EVENT_TIMER = 0;
const EVENT_TYPE_START = 0;
const EVENT_TYPES_STOP = new Set([1, 4, 8, 9]); // stop, stop_all, stop_disable, stop_disable_all

interface FieldDefinition {
  num: number;
  /** Place du champ dans le message. */
  offset: number;
  size: number;
  baseType: number;
}

/** Champ développeur d'une définition : son numéro, l'application qui l'a décrit (`developer_data_index`), sa place. */
interface DeveloperFieldDefinition {
  num: number;
  developerIndex: number;
  offset: number;
  size: number;
}

interface MessageDefinition {
  global: number;
  littleEndian: boolean;
  fields: FieldDefinition[];
  developer: DeveloperFieldDefinition[];
  /** Taille du message, champs développeur compris. */
  size: number;
}

/**
 * Valeur d'un champ, ou `undefined` si elle vaut l'invalide de son type (ou si le champ
 * n'est pas un nombre). Un tableau rend son premier élément.
 */
const readValue = (view: DataView, at: number, field: FieldDefinition, littleEndian: boolean): number | undefined => {
  const need = (size: number): boolean => field.size >= size;
  let value: number;
  let invalid: number;
  // Numéro de type dans les 5 bits bas : le bit haut dit seulement que le type a un boutisme.
  switch (field.baseType & 0x1f) {
    case 0: case 2: case 13: // enum, uint8, byte
      value = view.getUint8(at);
      invalid = 0xff;
      break;
    case 1: // sint8
      value = view.getInt8(at);
      invalid = 0x7f;
      break;
    case 10: // uint8z
      value = view.getUint8(at);
      invalid = 0;
      break;
    case 3: // sint16
      if (!need(2)) return undefined;
      value = view.getInt16(at, littleEndian);
      invalid = 0x7fff;
      break;
    case 4: // uint16
      if (!need(2)) return undefined;
      value = view.getUint16(at, littleEndian);
      invalid = 0xffff;
      break;
    case 11: // uint16z
      if (!need(2)) return undefined;
      value = view.getUint16(at, littleEndian);
      invalid = 0;
      break;
    case 5: // sint32
      if (!need(4)) return undefined;
      value = view.getInt32(at, littleEndian);
      invalid = 0x7fffffff;
      break;
    case 6: // uint32
      if (!need(4)) return undefined;
      value = view.getUint32(at, littleEndian);
      invalid = 0xffffffff;
      break;
    case 12: // uint32z
      if (!need(4)) return undefined;
      value = view.getUint32(at, littleEndian);
      invalid = 0;
      break;
    case 8: { // float32 : l'invalide (tous les bits à 1) se lit NaN
      if (!need(4)) return undefined;
      const float = view.getFloat32(at, littleEndian);
      return Number.isFinite(float) ? float : undefined;
    }
    case 9: { // float64
      if (!need(8)) return undefined;
      const float = view.getFloat64(at, littleEndian);
      return Number.isFinite(float) ? float : undefined;
    }
    default: // Texte et entiers de 64 bits : aucun champ relu ici n'en est un.
      return undefined;
  }
  return value === invalid ? undefined : value;
};

const hasSignature = (bytes: Uint8Array, at: number): boolean =>
  HEADER_SIZES.has(bytes[at]) && at + 12 <= bytes.length && SIGNATURE.every((c, k) => bytes[at + 8 + k] === c);

/** Lit un champ du message en cours, par son numéro. */
type FieldReader = (num: number) => number | undefined;

/** Lectures moins courantes du message en cours : un champ texte, un champ développeur (numéro, application, type de base). */
interface ExtraReader {
  text: (num: number) => string | undefined;
  developer: (num: number, developerIndex: number, baseType: number) => number | undefined;
  developerText: (num: number, developerIndex: number) => string | undefined;
  /** Champ développeur de plusieurs entiers de 16 bits sans signe, valeurs brutes ; `undefined` s'il manque ou n'en a qu'un. */
  developerWords: (num: number, developerIndex: number) => number[] | undefined;
}

/** Reçoit chaque message de données ; rend `true` pour arrêter la lecture. */
type MessageVisitor = (global: number, timestampS: number | undefined, read: FieldReader, extra: ExtraReader) => boolean | void;

/** Texte d'un champ : UTF-8 jusqu'au premier octet nul ; vide : `undefined`. */
const readText = (bytes: Uint8Array, at: number, size: number): string | undefined => {
  let end = at;
  while (end < at + size && bytes[end] !== 0) end++;
  if (end === at) return undefined;
  return new TextDecoder().decode(bytes.subarray(at, end));
};

/**
 * Parcourt les messages : le temps compressé est remis à plat, les champs développeur sont
 * gardés à leur place (lus par `extra.developer` avec le type que donne leur description),
 * une redéfinition d'un message local remplace la précédente. Plusieurs FIT mis
 * bout à bout se lisent à la suite. Rend vrai si le fichier s'est arrêté avant sa fin.
 */
const walkFit = (bytes: Uint8Array, visit: MessageVisitor): boolean => {
  if (bytes.length === 0) throw new Error('fichier vide');
  if (!hasSignature(bytes, 0)) throw new Error("ce n'est pas un fichier FIT");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let start = 0;
  for (;;) {
    const dataSize = view.getUint32(start + 4, true);
    const dataStart = start + bytes[start];
    const dataEnd = dataStart + dataSize;
    // Taille nulle (écriture jamais terminée) ou au-delà du fichier : on lit ce qu'il y a.
    const end = dataSize === 0 || dataEnd > bytes.length ? bytes.length : dataEnd;
    let truncated = end !== dataEnd;

    const definitions = new Map<number, MessageDefinition>();
    let lastTimestamp: number | undefined;
    let pos = dataStart;
    while (pos < end) {
      const header = bytes[pos];
      pos += 1;
      const compressed = (header & 0x80) !== 0;

      if (!compressed && (header & 0x40) !== 0) {
        // Définition : réservé, boutisme, message global, champs, puis champs développeur si le drapeau est levé.
        if (pos + 5 > end) { truncated = true; break; }
        const architecture = bytes[pos + 1];
        if (architecture > 1) { truncated = true; break; }
        const littleEndian = architecture === 0;
        const global = view.getUint16(pos + 2, littleEndian);
        const fieldCount = bytes[pos + 4];
        pos += 5;
        if (pos + fieldCount * 3 > end) { truncated = true; break; }
        const fields: FieldDefinition[] = [];
        const developer: DeveloperFieldDefinition[] = [];
        let size = 0;
        for (let k = 0; k < fieldCount; k++) {
          const fieldSize = bytes[pos + 1];
          fields.push({ num: bytes[pos], offset: size, size: fieldSize, baseType: bytes[pos + 2] });
          size += fieldSize;
          pos += 3;
        }
        if ((header & 0x20) !== 0) {
          if (pos + 1 > end) { truncated = true; break; }
          const developerCount = bytes[pos];
          pos += 1;
          if (pos + developerCount * 3 > end) { truncated = true; break; }
          for (let k = 0; k < developerCount; k++) {
            const fieldSize = bytes[pos + 1];
            developer.push({ num: bytes[pos], developerIndex: bytes[pos + 2], offset: size, size: fieldSize });
            size += fieldSize;
            pos += 3;
          }
        }
        definitions.set(header & 0x0f, { global, littleEndian, fields, developer, size });
        continue;
      }

      // Données : un message local défini plus haut ; en temps compressé, 2 bits de message et 5 de temps.
      const definition = definitions.get(compressed ? (header >> 5) & 0x03 : header & 0x0f);
      if (!definition || pos + definition.size > end) { truncated = true; break; }
      const at = pos;
      pos += definition.size;

      const read: FieldReader = (num) => {
        const field = definition.fields.find((f) => f.num === num);
        return field && field.size > 0 ? readValue(view, at + field.offset, field, definition.littleEndian) : undefined;
      };
      const extra: ExtraReader = {
        text: (num) => {
          const field = definition.fields.find((f) => f.num === num);
          return field && (field.baseType & 0x1f) === BASE_STRING ? readText(bytes, at + field.offset, field.size) : undefined;
        },
        developerText: (num, developerIndex) => {
          const field = definition.developer.find((f) => f.num === num && f.developerIndex === developerIndex);
          return field ? readText(bytes, at + field.offset, field.size) : undefined;
        },
        developerWords: (num, developerIndex) => {
          const field = definition.developer.find((f) => f.num === num && f.developerIndex === developerIndex);
          if (!field || field.size < 4) return undefined;
          return Array.from({ length: field.size >> 1 }, (_, k) => view.getUint16(at + field.offset + 2 * k, definition.littleEndian));
        },
        developer: (num, developerIndex, baseType) => {
          const field = definition.developer.find((f) => f.num === num && f.developerIndex === developerIndex);
          return field && field.size > 0
            ? readValue(view, at + field.offset, { num, offset: field.offset, size: field.size, baseType }, definition.littleEndian)
            : undefined;
        },
      };
      if (compressed) {
        if (lastTimestamp !== undefined) {
          // Le décalage ne porte que les 5 bits bas : plus petit que ceux du dernier temps, il a fait le tour.
          const offset = header & 0x1f;
          const low = lastTimestamp % 0x20;
          lastTimestamp = lastTimestamp - low + offset + (offset < low ? 0x20 : 0);
        }
      } else {
        const timestamp = read(FIELD_TIMESTAMP);
        if (timestamp !== undefined) lastTimestamp = timestamp;
      }
      if (visit(definition.global, lastTimestamp, read, extra) === true) return truncated;
    }

    if (truncated) return true;
    // Un autre FIT à la suite (après la somme de contrôle de celui-ci) ?
    start = dataEnd + CRC_SIZE;
    if (start >= bytes.length || !hasSignature(bytes, start)) return false;
  }
};

const timeOf = (timestampS: number | undefined): number | null =>
  timestampS === undefined || timestampS < MIN_ABSOLUTE_TIME ? null : FIT_EPOCH_MS + timestampS * 1000;

/** Distance en mètres d'un champ en centimètres ; invalide ou négative : absente. */
const distanceOf = (raw: number | undefined): number | undefined => (raw === undefined || raw < 0 ? undefined : raw / 100);

/** Départ (2), fin (253) et distance totale (9) d'un message `session` ; un champ invalide est absent. */
const readSession = (timestampS: number | undefined, read: FieldReader): FitSession => {
  const startMs = timeOf(read(2));
  const endMs = timeOf(timestampS);
  const distanceM = distanceOf(read(9));
  return { ...(startMs !== null ? { startMs } : {}), ...(endMs !== null ? { endMs } : {}), ...(distanceM !== undefined ? { distanceM } : {}) };
};

const readRecord = (timeMs: number, read: FieldReader): FitRecord => {
  const record: FitRecord = { timeMs };

  const latRaw = read(0);
  const lonRaw = read(1);
  if (latRaw !== undefined && lonRaw !== undefined) {
    const lat = latRaw * SEMICIRCLE_TO_DEG;
    const lon = lonRaw * SEMICIRCLE_TO_DEG;
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      record.lat = lat;
      record.lon = lon;
    }
  }
  // `enhanced_*` (78 et 73 : plus de bits) l'emporte sur l'ancien champ. Échelle 5 et décalage 500 de l'altitude,
  // écrits en une seule division pour garder un nombre rond.
  const altitudeRaw = read(78) ?? read(2);
  if (altitudeRaw !== undefined) record.altitudeM = (altitudeRaw - 2500) / 5;
  const speedRaw = read(73) ?? read(6);
  if (speedRaw !== undefined) record.speedMs = speedRaw / 1000;
  // 0 : pas de mesure (capteur non porté), jamais une fréquence cardiaque.
  const heartRate = read(3);
  if (heartRate !== undefined && heartRate > 0) record.heartRateBpm = heartRate;
  const cadence = read(4);
  if (cadence !== undefined) record.cadence = cadence + (read(53) ?? 0) / 128;
  return record;
};

/**
 * Règle des positions écartées (lot 239, réponse de l'utilisateur du 29/11 ; la même que `positionFilter` du lecteur
 * GPX) : la position exactement (0, 0), celle d'un enregistreur qui n'a pas encore capté les satellites, est retirée
 * des points (gardés, sans position) quand le fichier porte aussi de vraies positions ; un fichier sans aucune
 * position valable (tapis de course, salle) est rendu comme avant. Les positions hors du globe sont déjà écartées
 * point par point (`readRecord`). Seul endroit où se décide ce cas pour un FIT.
 */
const dropNullIsland = (records: FitRecord[]): void => {
  const hasTrackPosition = records.some((r) => r.lat !== undefined && r.lon !== undefined && isTrackPosition(r.lat, r.lon));
  if (!hasTrackPosition) return;
  for (const r of records) {
    if (r.lat === 0 && r.lon === 0) {
      delete r.lat;
      delete r.lon;
    }
  }
};

/**
 * Lit un FIT ; lève une erreur en clair si ce n'en est pas un (vide, signature fausse). Au-delà de `maxRecords`
 * points, la lecture s'arrête et `tooManyRecords` est levé.
 */
export const parseFit = (bytes: Uint8Array, { maxRecords = MAX_FIT_RECORDS }: ParseFitOptions = {}): ParsedFit => {
  let tooManyRecords = false;
  let fileType: number | null = null;
  let fileTypeSeen = false;
  const sessionSports: number[] = [];
  const sessions: FitSession[] = [];
  let recordDistanceM: number | undefined;
  let distanceRestarts = false;
  const sportMessages: number[] = [];
  const records: FitRecord[] = [];
  const timerEvents: FitTimerEvent[] = [];
  /** Descriptions des champs développeur (message 206), par application et numéro. */
  const descriptions: { developerIndex: number; num: number; baseType: number; name: string }[] = [];
  let sessionDeveloper: Record<string, number> | null = null;
  const sessionDeveloperText: Record<string, string> = {};
  const sessionDeveloperLists: Record<string, number[]> = {};

  const truncated = walkFit(bytes, (global, timestampS, read, extra) => {
    switch (global) {
      case MESG_RECORD: {
        const timeMs = timeOf(timestampS);
        if (timeMs === null) break;
        if (records.length >= maxRecords) {
          tooManyRecords = true;
          return true;
        }
        records.push(readRecord(timeMs, read));
        const distanceM = distanceOf(read(5));
        if (distanceM !== undefined) {
          if (recordDistanceM !== undefined && distanceM < recordDistanceM) distanceRestarts = true;
          recordDistanceM = distanceM;
        }
        break;
      }
      case MESG_EVENT: {
        const timeMs = timeOf(timestampS);
        const type = read(1);
        if (timeMs === null || read(0) !== EVENT_TIMER || type === undefined) break;
        if (type === EVENT_TYPE_START) timerEvents.push({ timeMs, running: true });
        else if (EVENT_TYPES_STOP.has(type)) timerEvents.push({ timeMs, running: false });
        break;
      }
      case MESG_SESSION: {
        const sport = read(5);
        if (sport !== undefined) sessionSports.push(sport);
        sessions.push(readSession(timestampS, read));
        // Le premier message `session` compte, comme le premier `file_id`.
        if (sessionDeveloper === null) {
          const values: Record<string, number> = {};
          for (const d of descriptions) {
            if ((d.baseType & 0x1f) === BASE_STRING) {
              const text = extra.developerText(d.num, d.developerIndex);
              if (text !== undefined) sessionDeveloperText[d.name] ??= text;
              continue;
            }
            const words = (d.baseType & 0x1f) === BASE_UINT16 ? extra.developerWords(d.num, d.developerIndex) : undefined;
            if (words !== undefined) sessionDeveloperLists[d.name] ??= words;
            const value = extra.developer(d.num, d.developerIndex, d.baseType);
            if (value !== undefined && !(d.name in values)) values[d.name] = value;
          }
          sessionDeveloper = values;
        }
        break;
      }
      case MESG_FIELD_DESCRIPTION: {
        // developer_data_index (0), field_definition_number (1), fit_base_type_id (2), field_name (3).
        const developerIndex = read(0);
        const num = read(1);
        const baseType = read(2);
        const name = extra.text(3);
        if (developerIndex === undefined || num === undefined || baseType === undefined || name === undefined) break;
        // Une description reprise remplace la précédente (FIT mis bout à bout).
        const kept = descriptions.findIndex((d) => d.developerIndex === developerIndex && d.num === num);
        if (kept >= 0) descriptions.splice(kept, 1);
        descriptions.push({ developerIndex, num, baseType, name });
        break;
      }
      case MESG_SPORT: {
        const sport = read(0);
        if (sport !== undefined) sportMessages.push(sport);
        break;
      }
      case MESG_FILE_ID:
        // Le premier compte : celui d'un FIT mis bout à bout derrière ne décrit pas le fichier.
        if (!fileTypeSeen) {
          fileTypeSeen = true;
          fileType = read(0) ?? null;
        }
        break;
      default:
    }
  });

  dropNullIsland(records);
  return {
    fileType, sportCodes: sessionSports.length > 0 ? sessionSports : sportMessages, sessions, records, timerEvents, truncated, tooManyRecords,
    sessionDeveloper: sessionDeveloper ?? {},
    sessionDeveloperText,
    sessionDeveloperLists,
    ...(recordDistanceM !== undefined && !distanceRestarts ? { recordDistanceM } : {}),
  };
};

/**
 * Type d'un FIT sans en lire la suite (`fileType` de `parseFit`), pour compter les activités
 * d'un dossier avant de l'importer. Lève une erreur si ce n'est pas un FIT.
 */
export const readFitFileType = (bytes: Uint8Array): number | null => {
  let fileType: number | null = null;
  walkFit(bytes, (global, _timestampS, read) => {
    if (global !== MESG_FILE_ID) return false;
    fileType = read(0) ?? null;
    return true;
  });
  return fileType;
};
