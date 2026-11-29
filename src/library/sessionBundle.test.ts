import { describe, expect, it } from 'vitest';
import { escapeXmlText } from '../core/xml';
import { RECORD_VERSION, completeRecord, parseRecordWithRaw, serializeRecord, type SessionRecord } from './record';
import { bundleSessionGpx, elementsOf, unbundleSessionGpx } from './sessionBundle';
import { familyRecords, sessionRecord } from '../test/record.fixture';

const START_MS = Date.UTC(2026, 9, 10, 7, 0, 0);

const GPX = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Tracker" xmlns="http://www.topografix.com/GPX/1/1">\n'
  + '<trk><name>Fractionné</name><trkseg><trkpt lat="43.6" lon="3.8"><time>2026-10-10T07:00:00Z</time></trkpt></trkseg></trk>\n</gpx>\n';

const record = (patch: Partial<SessionRecord> = {}): SessionRecord =>
  sessionRecord({
    gpx: '2026-10-10_09-00-00_fractionne-course.gpx',
    sport: 'running',
    addedAt: '2026-10-10T08:00:00.000Z',
    title: 'Fractionné',
    ...patch,
  }, { startMs: START_MS, endMs: START_MS + 1_800_000, distanceM: 5000, movingTimeS: 1700, maxSpeedMs: 6, pointCount: 1801 });

const INTERVALS: NonNullable<SessionRecord['intervals']> = [{
  workout: { reps: 2, workS: 10, restS: 10 },
  laps: [
    { kind: 'travail', rep: 1, startMs: START_MS, endMs: START_MS + 10_000 },
    { kind: 'repos', rep: 1, startMs: START_MS + 10_000, endMs: START_MS + 20_000 },
  ],
}];

describe('GPX complet', () => {
  it('rend le GPX d’origine à l’octet près, la fiche et les capteurs', () => {
    const fiche = record({ name: 'Piste <10/10> & 20/20 ]]>', intervals: INTERVALS });
    const motion = new Uint8Array([0, 1, 2, 250, 255]);
    const bundled = bundleSessionGpx(GPX, fiche, motion);
    expect(bundled).not.toBe(GPX);
    expect(bundled).toContain(GPX.slice(GPX.indexOf('<trkseg>'), GPX.indexOf('</trk>')));
    const back = unbundleSessionGpx(bundled);
    expect(back.gpx).toBe(GPX);
    expect(back.record?.name).toBe('Piste <10/10> & 20/20 ]]>');
    expect(back.record?.intervals).toEqual(INTERVALS);
    expect(back.motion).toEqual(motion);
  });

  it('sans capteurs, n’en rend pas', () => {
    const back = unbundleSessionGpx(bundleSessionGpx(GPX, record(), null));
    expect(back.gpx).toBe(GPX);
    expect(back.record).not.toBeNull();
    expect(back.motion).toBeNull();
  });

  it('laisse tel quel un GPX sans paquet', () => {
    expect(unbundleSessionGpx(GPX)).toEqual({ gpx: GPX, record: null, unreadable: {}, recordText: null, motion: null });
  });

  it('retire puis ignore un paquet abîmé', () => {
    const bundled = bundleSessionGpx(GPX, record(), null).replace('"format"', '"forma');
    const back = unbundleSessionGpx(bundled);
    expect(back.gpx).toBe(GPX);
    expect(back.record).toBeNull();
  });

  it('garde à l’aller-retour les champs de fiche qu’elle ne sait pas lire, et les champs inconnus', () => {
    // Fiche du disque écrite par une version plus récente : revêtement d'une forme nouvelle, champ inconnu.
    const surfaces = { source: 'overpass', format: 2, segments: [{ from: 0, kind: 'asphalte' }] };
    const disk = JSON.parse(serializeRecord(record({ name: 'Carnon' })));
    const read = parseRecordWithRaw(JSON.stringify({ ...disk, surfaces, futur: { vagues: [1, 2] } }));
    expect(read).not.toBeNull();
    expect(Object.keys(read!.unreadable)).toEqual(['surfaces']);
    const fiche = { ...read!.parts, summary: read!.parts.summary! };
    const back = unbundleSessionGpx(bundleSessionGpx(GPX, fiche, null, read!.unreadable));
    expect(back.gpx).toBe(GPX);
    expect(back.unreadable).toEqual(read!.unreadable);
    const rewritten = JSON.parse(serializeRecord({ ...back.record!, summary: back.record!.summary! }, back.unreadable));
    expect(rewritten.surfaces).toEqual(surfaces);
    expect(rewritten.futur).toEqual({ vagues: [1, 2] });
    expect(rewritten.name).toBe('Carnon');
  });

  it('ne lit pas une fiche écrite par une version plus récente, mais en rend le texte au caractère près (lot 148, C5-4)', () => {
    const future = record({ version: RECORD_VERSION + 1, name: 'Carnon & <co>', marks: [{ timeMs: START_MS + 1000, lat: 43.6, lon: 3.8, label: 'Bouée' }] });
    const back = unbundleSessionGpx(bundleSessionGpx(GPX, future, new Uint8Array([1])));
    expect(back.record).toBeNull();
    expect(back.recordText).toBe(serializeRecord(future));
    expect(back.gpx).toBe(GPX);
    expect([...back.motion!]).toEqual([1]);
  });

  it('rend aussi le texte d\'une fiche illisible du paquet, et celui d\'une fiche lisible', () => {
    const fine = record({ name: 'Carnon' });
    const bundled = bundleSessionGpx(GPX, fine, null);
    expect(unbundleSessionGpx(bundled).recordText).toBe(serializeRecord(fine));
    const broken = bundled.replace(/<tracker:record>[\s\S]*<\/tracker:record>/, '<tracker:record>{ cassé</tracker:record>');
    const back = unbundleSessionGpx(broken);
    expect(back.record).toBeNull();
    expect(back.recordText).toBe('{ cassé');
  });
});

describe('nom de la session dans le GPX complet', () => {
  /** Paquet de la 0.2.82 : la fiche et les capteurs, sans retouche du nom. */
  const OLD_BUNDLE = GPX.replace('</gpx>', '<extensions><tracker:session xmlns:tracker="https://github.com/segneur34/Tracker/session" version="1">'
    + '<tracker:record>' + JSON.stringify(record({ name: 'Ancien' })).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    + '</tracker:record></tracker:session></extensions></gpx>');

  it('écrit le nom dans les métadonnées, créées, et dans la trace, puis rend le GPX d’origine', () => {
    const bundled = bundleSessionGpx(GPX, record({ name: 'Carnon' }), null);
    expect(bundled).toContain('<metadata><name>Carnon</name></metadata>');
    expect(bundled).toContain('<trk><name>Carnon</name><trkseg>');
    expect(bundled).not.toContain('<name>Fractionné</name>');
    expect(unbundleSessionGpx(bundled).gpx).toBe(GPX);
  });

  it('échappe un nom avec &, < et des guillemets', () => {
    const name = 'Piste "A" <10/10> & 20/20';
    const bundled = bundleSessionGpx(GPX, record({ name }), null);
    expect(bundled).toContain('<trk><name>Piste "A" &lt;10/10&gt; &amp; 20/20</name>');
    const back = unbundleSessionGpx(bundled);
    expect(back.gpx).toBe(GPX);
    expect(back.record?.name).toBe(name);
  });

  it('remplace le nom des métadonnées existantes et ajoute celui d’une trace sans nom', () => {
    const metadata = '<metadata>\n  <name>Wingfoil, 10/10/2026 10:00</name><time>2026-10-10T07:00:00Z</time></metadata>\n';
    const gpx = GPX.replace('1/1">\n', `1/1">\n${metadata}`).replace('<trk><name>Fractionné</name>', '<trk>');
    const bundled = bundleSessionGpx(gpx, record({ name: 'Carnon' }), null);
    expect(bundled).toContain('<metadata>\n  <name>Carnon</name><time>');
    expect(bundled).toContain('<trk><name>Carnon</name><trkseg>');
    expect(unbundleSessionGpx(bundled).gpx).toBe(gpx);
  });

  it('laisse les noms d’une session sans nom', () => {
    const bundled = bundleSessionGpx(GPX, record({ name: null }), null);
    expect(bundled).toContain('<trk><name>Fractionné</name>');
    expect(bundled).not.toContain('<metadata>');
    expect(unbundleSessionGpx(bundled).gpx).toBe(GPX);
  });

  it('relit un paquet de la 0.2.82', () => {
    const back = unbundleSessionGpx(OLD_BUNDLE);
    expect(back.gpx).toBe(GPX);
    expect(back.record?.name).toBe('Ancien');
  });
});

describe('repères de la session dans le GPX complet', () => {
  const marks = [
    { timeMs: START_MS + 120_000, lat: 43.61, lon: 3.81, label: 'Bouée <rouge>' },
    { timeMs: START_MS + 60_000, lat: 43.6, lon: 3.8, label: null },
  ];

  it('les écrit en <wpt> avant la trace, puis rend le GPX d’origine', () => {
    const bundled = bundleSessionGpx(GPX, record({ marks }), null);
    expect(bundled).toContain('<wpt lat="43.6" lon="3.8"><time>2026-10-10T07:01:00.000Z</time><name>Note 1</name></wpt>'
      + '<wpt lat="43.61" lon="3.81"><time>2026-10-10T07:02:00.000Z</time><name>Bouée &lt;rouge&gt;</name></wpt><trk>');
    const back = unbundleSessionGpx(bundled);
    expect(back.gpx).toBe(GPX);
    expect(back.record?.marks).toEqual([...marks].reverse());
  });

  it('avec un nom : métadonnées, points de passage, puis la trace nommée', () => {
    const bundled = bundleSessionGpx(GPX, record({ name: 'Carnon', marks }), null);
    const order = ['<metadata><name>Carnon</name></metadata>', '<wpt ', '<trk><name>Carnon</name>'].map((t) => bundled.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(unbundleSessionGpx(bundled).gpx).toBe(GPX);
  });

  it('paquet passé en CRLF : retouches ignorées, GPX gardé tel que reçu et lisible en entier (E-B8)', () => {
    const multi = GPX.replace('</trkseg>', '<trkpt lat="43.61" lon="3.81"><time>2026-10-10T07:00:01Z</time></trkpt></trkseg>');
    const crlf = bundleSessionGpx(multi, record({ name: 'Carnon', marks }), null).replace(/\n/g, '\r\n');
    const back = unbundleSessionGpx(crlf);
    expect(back.record?.name).toBe('Carnon');
    // Les positions des retouches ne tombent plus juste : rien n'est coupé.
    expect(back.gpx).toContain('<trk><name>Carnon</name>');
    // Les deux points de trace, entiers.
    expect(back.gpx.match(/<trkpt lat="[\d.]+" lon="[\d.]+"><time>[^<]+<\/time><\/trkpt>/g)).toHaveLength(2);
    expect(back.gpx).not.toContain('tracker:');
  });

  it('sans repère, n’écrit pas de <wpt>', () => {
    expect(bundleSessionGpx(GPX, record(), null)).not.toContain('<wpt');
  });
});

describe('GPX complet dont la fiche a un résumé abîmé', () => {
  it('rend la fiche sans son résumé, qui se refait à l’import', () => {
    const bundled = bundleSessionGpx(GPX, record({ name: 'Piste' }), null);
    const damaged = bundled.replace('&quot;maxSpeedMs&quot;: 6', '&quot;maxSpeedMs&quot;: null').replace('"maxSpeedMs": 6', '"maxSpeedMs": null');
    expect(damaged).not.toBe(bundled);
    const back = unbundleSessionGpx(damaged);
    expect(back.record?.summary).toBeNull();
    expect(back.record?.name).toBe('Piste');
  });
});

describe('GPX complet et fiche compacte (lot 80)', () => {
  const marks = [{ timeMs: START_MS + 60_000, lat: 43.6, lon: 3.8, label: 'Bouée' }];

  it('un paquet d’avant, fiche indentée, se relit et se défait encore', () => {
    const fiche = record({ ...familyRecords().course, name: 'Carnon', marks, gpx: '2026-10-10_09-00-00_course.gpx' });
    const bundled = bundleSessionGpx(GPX, fiche, new Uint8Array([1, 2, 3]));
    const compact = escapeXmlText(serializeRecord(fiche));
    expect(bundled).toContain(compact);
    const old = bundled.replace(compact, escapeXmlText(`${JSON.stringify(fiche, null, 2)}\n`));
    expect(old.length).toBeGreaterThan(bundled.length);
    const back = unbundleSessionGpx(old);
    expect(back.gpx).toBe(GPX);
    expect(back.record).toEqual(unbundleSessionGpx(bundled).record);
    expect(back.record).toEqual(fiche);
    expect(back.motion).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe('completeRecord', () => {
  it('reprend ce qui manque sans rien écraser', () => {
    const existing = record({ name: 'Nom du PC' });
    const incoming = record({ name: 'Nom du téléphone', intervals: INTERVALS });
    const { record: done } = completeRecord(existing, incoming);
    expect(done.name).toBe('Nom du PC');
    expect(done.intervals).toEqual(INTERVALS);
  });

  it('rend la même fiche si rien ne manque', () => {
    const existing = record({ intervals: INTERVALS });
    expect(completeRecord(existing, record({ intervals: [] })).record).toBe(existing);
  });
});

describe('paquet fabriqué pour occuper le lecteur (repris de Gtracker, lot 239)', () => {
  const NS = 'https://github.com/segneur34/Tracker/session';
  const CLOSE = '</tracker:session></extensions>';
  /** GPX dont le bloc porte `junk` ; `fiche` : un vrai paquet, `junk` glissé avant la fin de son bloc. */
  const trapped = (junk: string, fiche = false): string =>
    fiche
      ? bundleSessionGpx(GPX, record(), null).replace(CLOSE, `${junk}${CLOSE}`)
      : GPX.replace('</gpx>', `<extensions><tracker:session xmlns:tracker="${NS}" version="1">${junk}${CLOSE}</gpx>`);
  const timed = (text: string) => {
    const start = performance.now();
    const back = unbundleSessionGpx(text);
    return { back, ms: performance.now() - start };
  };

  it('elementsOf rend ce que rendait l’expression paresseuse en recherche globale', () => {
    const bodies = [
      '<tracker:edit at="1" length="2">a</tracker:edit><tracker:edit at="5" length="0"></tracker:edit>',
      '<tracker:edit at="1" length="2">a<tracker:edit at="3" length="4">b</tracker:edit>c</tracker:edit>',
      '<tracker:edit at="1" length="2">a</tracker:edit><tracker:edit at="9" length="9">sans fin',
      'rien<tracker:record>{}</tracker:record><tracker:record>x</tracker:record>',
      '<tracker:edit at="x" length="2">a</tracker:edit>',
    ];
    const lazy = (body: string, re: RegExp) => [...body.matchAll(re)].map((m) => m.slice(1));
    for (const body of bodies) {
      expect(elementsOf(body, 'tracker', 'edit', ' at="(\\d+)" length="(\\d+)"'))
        .toEqual(lazy(body, /<tracker:edit at="(\d+)" length="(\d+)">([\s\S]*?)<\/tracker:edit>/g));
      expect(elementsOf(body, 'tracker', 'record')).toEqual(lazy(body, /<tracker:record>([\s\S]*?)<\/tracker:record>/g));
    }
  });

  it('10 000 fiches ouvertes sans fermeture : lu vite, sans fiche', () => {
    const { back, ms } = timed(trapped('<tracker:record>'.repeat(10_000)));
    expect(ms).toBeLessThan(2000);
    expect(back.gpx).toBe(GPX);
    expect(back.record).toBeNull();
  });

  it('100 000 retouches ouvertes sans fermeture, derrière une vraie fiche : lu en moins de 2 s, GPX rendu', () => {
    const { back, ms } = timed(trapped('<tracker:edit at="1" length="1">'.repeat(100_000), true));
    expect(ms).toBeLessThan(2000);
    expect(back.gpx).toBe(GPX);
    expect(back.record).not.toBeNull();
  });

  it('100 000 retouches fermées, toutes au début : défaites en un passage, puis le GPX gardé tel quel', () => {
    const { back, ms } = timed(trapped('<tracker:edit at="0" length="0">x</tracker:edit>'.repeat(100_000), true));
    expect(ms).toBeLessThan(2000);
    expect(back.gpx).toBe(GPX);
  });
});
