import { escapeXmlText } from '../core/xml';
import { sortMarks, type SessionMark } from '../core/sessionMarks';
import { base64ToBytes, bytesToBase64 } from '../core/base64';
import { isWritableRecord, parseRecordWithRaw, serializeRecord, type RecordUnreadable, type RecordWithoutSummary, type SessionRecord } from './record';

/**
 * GPX complet d'une session, pour la passer d'un appareil à l'autre en un seul
 * fichier : sa fiche (séances du compteur, nom, notes, réglages) et ses
 * capteurs (`.imu`) voyagent dans une extension posée juste avant `</gpx>`.
 * Les points ne sont pas touchés ; les autres applications, comme notre
 * lecteur (`core/gpxParser.ts`, qui ne lit que `trk`), ignorent ce bloc.
 * Une session nommée porte son nom dans `<metadata><name>` et `<trk><name>`,
 * ce que montrent les autres applications (Strava, Komoot), et ses repères
 * du bouton « Note » en `<wpt>`, avant la trace : les textes remplacés ou les
 * éléments ajoutés sont notés dans le bloc (`tracker:edit`).
 * À l'import, tout est défait à l'identique : la mémoire range le GPX
 * d'origine, octet pour octet. Un paquet sans ces notes (0.2.82) se relit tel quel.
 */

const NS = 'https://github.com/segneur34/Tracker/session';
const OPEN = `<extensions><tracker:session xmlns:tracker="${NS}" version="1">`;
const CLOSE = '</tracker:session></extensions>';
/** Préfixe des éléments du bloc. */
const PREFIX = 'tracker';

/**
 * Éléments `name` du bloc sous le préfixe `prefix`, dans l'ordre du texte : les groupes de `attributes`, puis le
 * contenu (repris de Gtracker, lot 239). La fermeture se cherche par `indexOf` depuis l'ouverture, et une ouverture
 * sans fermeture arrête la lecture, aucune ouverture plus loin ne pouvant en trouver une : une expression paresseuse
 * referait la recherche jusqu'au bout du texte pour chaque ouverture, et des milliers d'ouvertures sans fermeture
 * figeraient la page. Même résultat que `<prefix:name attributes>([\s\S]*?)</prefix:name>` en recherche globale.
 */
export const elementsOf = (body: string, prefix: string, name: string, attributes = ''): string[][] => {
  const open = new RegExp(`<${prefix}:${name}${attributes}>`, 'g');
  const close = `</${prefix}:${name}>`;
  const found: string[][] = [];
  for (let m = open.exec(body); m; m = open.exec(body)) {
    const contentStart = m.index + m[0].length;
    const end = body.indexOf(close, contentStart);
    if (end < 0) break;
    found.push([...m.slice(1), body.slice(contentStart, end)]);
    open.lastIndex = end + close.length;
  }
  return found;
};

const unescapeXml = (text: string): string => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export interface UnbundledGpx {
  /** Le GPX tel qu'il était avant l'empaquetage. */
  gpx: string;
  /**
   * Fiche du paquet, `null` sans paquet, illisible ou écrite par une version
   * plus récente ; son résumé, refait à l'import, peut manquer.
   */
  record: RecordWithoutSummary | null;
  /**
   * Champs de la fiche du paquet que cette version ne sait pas lire (`parseRecordWithRaw`), à
   * réécrire tels quels avec elle ; vide sans fiche.
   */
  unreadable: RecordUnreadable;
  /**
   * Texte de la fiche du paquet, telle qu'empaquetée, `null` s'il n'en porte pas : à ranger au caractère
   * près si on ne sait pas la réécrire (`record` nul, `recordToKeep` de la bibliothèque).
   */
  recordText: string | null;
  /** Capteurs du paquet, `null` s'il n'en porte pas. */
  motion: Uint8Array | null;
}

/**
 * Retouche du GPX empaquetée : à la position `at` du GPX empaqueté, `length`
 * caractères remplacent le texte d'origine `original` (vide pour un ajout).
 */
interface GpxEdit {
  at: number;
  length: number;
  original: string;
}

/** Nom d'abord : le premier enfant de `<metadata>` et de `<trk>`, selon le schéma GPX 1.1. */
const LEADING_NAME = /^\s*<name>([\s\S]*?)<\/name>/;

/**
 * Repères en points de passage, nommés comme dans l'analyse : leur nom, sinon « Note N ». Un repère à
 * l'heure seule (muscu) n'en a pas, faute de position : il reste dans la fiche, en extension.
 */
const waypoints = (marks: readonly SessionMark[]): string =>
  sortMarks(marks).map((m, k) => (m.lat === null || m.lon === null ? ''
    : `<wpt lat="${m.lat}" lon="${m.lon}"><time>${new Date(m.timeMs).toISOString()}</time>`
      + `<name>${escapeXmlText(m.label ?? `Note ${k + 1}`)}</name></wpt>`)).join('');

/**
 * Nom de la session écrit dans `<metadata>` (créé s'il manque) et dans la
 * première `<trk>`, repères en `<wpt>` juste avant la première route ou
 * trace, à leur place dans le schéma GPX 1.1 : le GPX retouché et les
 * retouches, dans l'ordre du texte.
 */
const retouchGpx = (gpx: string, name: string | null, marks: readonly SessionMark[]): { gpx: string; edits: GpxEdit[] } => {
  /** Retouches sur le GPX d'origine : `from`..`to` remplacé par `insert`. */
  const changes: { from: number; to: number; insert: string }[] = [];
  const points = waypoints(marks);
  if (points !== '') {
    const first = /<(rte|trk)[\s>]/.exec(gpx);
    if (first) changes.push({ from: first.index, to: first.index, insert: points });
  }
  if (name !== null) writeName(gpx, escapeXmlText(name), changes);

  let out = '';
  let cursor = 0;
  const edits: GpxEdit[] = [];
  for (const c of changes.sort((a, b) => a.from - b.from)) {
    out += gpx.slice(cursor, c.from);
    edits.push({ at: out.length, length: c.insert.length, original: gpx.slice(c.from, c.to) });
    out += c.insert;
    cursor = c.to;
  }
  return { gpx: out + gpx.slice(cursor), edits };
};

/** Retouches du nom (`text`, déjà échappé), ajoutées à `changes`. */
const writeName = (gpx: string, text: string, changes: { from: number; to: number; insert: string }[]): void => {
  /** Le nom en tête de l'élément ouvert juste avant `at` : remplacé s'il y est, ajouté sinon. */
  const nameAfter = (at: number) => {
    const found = LEADING_NAME.exec(gpx.slice(at));
    if (found) {
      const from = at + found[0].length - found[1].length - '</name>'.length;
      changes.push({ from, to: from + found[1].length, insert: text });
    } else {
      changes.push({ from: at, to: at, insert: `<name>${text}</name>` });
    }
  };
  const metadata = /<metadata(\s[^>]*)?>/.exec(gpx);
  if (metadata) {
    if (!metadata[0].endsWith('/>')) nameAfter(metadata.index + metadata[0].length);
  } else {
    const root = /<gpx(\s[^>]*)?>/.exec(gpx);
    if (root && !root[0].endsWith('/>')) {
      const at = root.index + root[0].length;
      changes.push({ from: at, to: at, insert: `<metadata><name>${text}</name></metadata>` });
    }
  }
  const trk = /<trk(\s[^>]*)?>/.exec(gpx);
  if (trk && !trk[0].endsWith('/>')) nameAfter(trk.index + trk[0].length);
};

/**
 * GPX empaqueté avec sa fiche et ses capteurs. `unreadable` : champs de la fiche illisibles à sa
 * lecture, écrits tels quels (`serializeRecord`). Un GPX sans `</gpx>` est rendu tel quel.
 */
export const bundleSessionGpx = (gpx: string, record: SessionRecord, motion: Uint8Array | null, unreadable?: RecordUnreadable): string => {
  if (gpx.lastIndexOf('</gpx>') < 0) return gpx;
  const named = retouchGpx(gpx, record.name?.trim() || null, record.marks ?? []);
  const at = named.gpx.lastIndexOf('</gpx>');
  const block = OPEN
    + `<tracker:record>${escapeXmlText(serializeRecord(record, unreadable))}</tracker:record>`
    + (motion ? `<tracker:imu>${bytesToBase64(motion)}</tracker:imu>` : '')
    + named.edits.map((e) => `<tracker:edit at="${e.at}" length="${e.length}">${escapeXmlText(e.original)}</tracker:edit>`).join('')
    + CLOSE;
  return named.gpx.slice(0, at) + block + named.gpx.slice(at);
};

/**
 * Retouches (nom, repères) défaites, de la dernière à la première. Le GPX
 * rendu doit redonner exactement le texte reçu une fois retouché de nouveau
 * avec le nom et les repères de la fiche (`record`) : sinon le texte a changé
 * en route (fins de ligne passées en CRLF, réindentation), les positions ne
 * tombent plus juste, et le GPX est gardé tel que reçu, qui reste lisible.
 * Sans fiche lisible, de même.
 */
const undoEdits = (gpx: string, body: string, record: Pick<RecordWithoutSummary, 'name' | 'marks'> | null): string => {
  const edits = elementsOf(body, PREFIX, 'edit', ' at="(\\d+)" length="(\\d+)"')
    .map(([at, length, original]) => ({ at: Number(at), length: Number(length), original: unescapeXml(original) }));
  if (edits.length === 0 || !record) return gpx;
  // Chaque retouche finit avant le début de la suivante, la dernière dans le texte : sinon le GPX est gardé tel quel.
  for (let k = 0; k < edits.length; k++) {
    if (edits[k].at + edits[k].length > (k + 1 < edits.length ? edits[k + 1].at : gpx.length)) return gpx;
  }
  // Défaites en un seul passage, dans l'ordre du texte : les positions sont celles du GPX empaqueté.
  const pieces: string[] = [];
  let cursor = 0;
  for (const e of edits) {
    pieces.push(gpx.slice(cursor, e.at), e.original);
    cursor = e.at + e.length;
  }
  pieces.push(gpx.slice(cursor));
  const out = pieces.join('');
  return retouchGpx(out, record.name?.trim() || null, record.marks ?? []).gpx === gpx ? out : gpx;
};

/** Retire le paquet d'un GPX et rend ce qu'il portait. Un bloc abîmé est retiré, puis ignoré. */
export const unbundleSessionGpx = (text: string): UnbundledGpx => {
  const start = text.lastIndexOf(OPEN);
  const end = start < 0 ? -1 : text.indexOf(CLOSE, start);
  if (end < 0) return { gpx: text, record: null, unreadable: {}, recordText: null, motion: null };
  const body = text.slice(start + OPEN.length, end);
  const escapedRecord = elementsOf(body, PREFIX, 'record')[0]?.[0];
  const recordText = escapedRecord === undefined ? null : unescapeXml(escapedRecord);
  const read = recordText === null ? null : parseRecordWithRaw(recordText);
  const parsed = read && isWritableRecord(read.parts) ? read : null;
  // Une fiche d'une version plus récente dit aussi le nom et les repères écrits dans le GPX.
  const gpx = undoEdits(text.slice(0, start) + text.slice(end + CLOSE.length), body, read?.parts ?? null);
  const imuText = /<tracker:imu>([A-Za-z0-9+/=\s]*)<\/tracker:imu>/.exec(body)?.[1];
  let motion: Uint8Array | null = null;
  try {
    motion = imuText ? base64ToBytes(imuText.replace(/\s/g, '')) : null;
  } catch {
    motion = null;
  }
  return { gpx, record: parsed?.parts ?? null, unreadable: parsed?.unreadable ?? {}, recordText, motion };
};
