import { describe, expect, it } from 'vitest';

/**
 * Découpage de l'enregistreur : chaque partie de `hooks/recorder/` n'importe que les parties avant elle, aucune ne passe
 * par React, le point d'entrée `hooks/useRecorder.ts` garde ses exports et le code de l'application ne passe que par
 * lui. L'objet de session n'est remplacé que par `lifecycle`, et se lit toujours par `rec.x`.
 */

interface Fs {
  readdirSync(dir: URL, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(file: URL, encoding: 'utf8'): string;
}
// Les types de Node ne sont pas ceux de l'app (voir `hooks/mediaQueries.test.ts`) : le peu qui sert est décrit à la main.
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as Fs;

const HERE = new URL('./', import.meta.url);
const SRC = new URL('../../', import.meta.url);

/** Les couches, de la plus basse à la plus haute. */
const LAYERS = [
  'store', 'session', 'live', 'journalWriter', 'queue', 'watches', 'reception', 'belt', 'capture', 'catchUp', 'pending', 'lifecycle', 'recovery', 'commands',
  'notes',
] as const;

/** Valeurs exportées par le point d'entrée, les mêmes qu'avant le découpage. */
const ENTRY_VALUES = [
  'BELT_LOST_ERROR', 'GPS_LOST_ERROR', 'acknowledgeRecordingLanding', 'addRecordingMark', 'changeRecordingActivity', 'continuePendingSession',
  'discardFailedSession', 'dismissRecorderResult', 'getLastFix', 'getLiveFixes', 'getLiveHeadingFixes', 'getLiveHeartSegments', 'getLivePosition',
  'getLiveSegmentCount', 'getLiveSegments', 'getRecordedTest', 'getRecorderState', 'getRecordingStartMs', 'isGpsSettling', 'isManualResumePending', 'isRecordingActive', 'motionCaptureWarning',
  'noteFitnessTest', 'noteIntervalRun', 'openRecordingLocationSettings', 'pauseRecording', 'recoverInterruptedRecording', 'resumeRecording',
  'retakeRecordingBelt', 'retryLeftCapture', 'retryRecordingBelt', 'retryRecordingGps', 'savePendingSession', 'setRecordingPaused', 'startRecording', 'stopRecording',
  'stopRecordingBeltSearch', 'subscribeToFixes', 'subscribeToRecorder', 'togglePauseRecording', 'useLivePosition', 'useRecorderSelector',
  'useRecorderStatus', 'useRecordingClock',
];
const ENTRY_TYPES = [
  'InterruptedSession', 'JournalRecovery', 'LeftCapture', 'MotionLeft', 'PendingSession', 'RecorderState', 'RecorderStatus', 'SavedSession',
];

const isCode = (name: string): boolean => /\.tsx?$/.test(name) && !/\.(test|fixture)\.tsx?$/.test(name);

/** Modules importés ou réexportés par un texte (`from '…'`, `import('…')`). */
const importsOf = (text: string): string[] =>
  [...text.matchAll(/\bfrom\s+'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/g)].map((m) => m[1] ?? m[2]);

/** Fichiers de code de `src/`, chemins relatifs à `src/`. */
const codeFiles = (dir: URL, prefix = ''): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return e.name === 'test' ? [] : codeFiles(new URL(`${e.name}/`, dir), `${prefix}${e.name}/`);
    return isCode(e.name) ? [`${prefix}${e.name}`] : [];
  });

const textOf = (layer: string): string => fs.readFileSync(new URL(`${layer}.ts`, HERE), 'utf8');

/** Code d'une partie, sans commentaires ni imports. */
const codeOf = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '').replace(/^import\s[^;]*;/gm, '');

/** Usages de `rec` autres que `rec.x` : une copie, un passage en argument, une décomposition. */
const wholeRecUses = (code: string): string[] => code.split('\n').filter((line) => /(?<![\w$'])(?<!(?<!\.\.)\.)rec\b(?!\s*\.\s*\w)/.test(line)).map((line) => line.trim());

describe("couches de l'enregistreur", () => {
  it('chaque partie est rangée dans une couche, et seules elles sont dans le dossier', () => {
    const parts = fs.readdirSync(HERE, { withFileTypes: true }).map((e) => e.name).filter(isCode).map((n) => n.replace(/\.ts$/, ''));
    expect([...parts].sort()).toEqual([...LAYERS].sort());
  });

  it("chaque partie n'importe que des couches plus basses, ni le point d'entrée ni React", () => {
    const backwards: string[] = [];
    let read = 0;
    LAYERS.forEach((layer, index) => {
      for (const spec of importsOf(textOf(layer))) {
        const part = /^\.\/(\w+)$/.exec(spec)?.[1];
        if (part !== undefined) read += 1;
        const target = LAYERS.indexOf(part as (typeof LAYERS)[number]);
        if (part !== undefined ? target < 0 || target >= index : /useRecorder$|^react/.test(spec)) backwards.push(`${layer} → ${spec}`);
      }
    });
    expect(backwards).toEqual([]);
    // Garde-fou du test lui-même : les imports entre parties sont bien lus.
    expect(read).toBeGreaterThan(LAYERS.length);
  });

  it('seul `lifecycle.ts` remplace la session', () => {
    const callers = LAYERS.filter((layer) => /\breplaceSession\s*\(/.test(codeOf(textOf(layer))));
    expect(callers).toEqual(['lifecycle']);
  });

  it('la session se lit par `rec.x`, jamais recopiée : elle peut être remplacée pendant un `await`', () => {
    const copies = LAYERS.filter((layer) => layer !== 'session').flatMap((layer) => wholeRecUses(codeOf(textOf(layer))).map((line) => `${layer} : ${line}`));
    expect(copies).toEqual([]);
    // Garde-fou du test lui-même : une copie, une décomposition et un argument sont reconnus ; une lecture, non.
    expect(wholeRecUses('const s = rec;\nconst { fixes } = rec;\nsave(rec);\nconst c = { ...rec };')).toHaveLength(4);
    expect(wholeRecUses('rec.fixes = [];\nif (!rec.settled) return;\nf(...rec.marks);')).toEqual([]);
    expect(LAYERS.filter((layer) => /\brec\./.test(codeOf(textOf(layer)))).length).toBeGreaterThan(8);
  });

  it("le code de l'application ne passe que par le point d'entrée", () => {
    const files = codeFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    const direct = files.filter((file) => !file.startsWith('hooks/recorder/') && file !== 'hooks/useRecorder.ts')
      .filter((file) => importsOf(fs.readFileSync(new URL(file, SRC), 'utf8')).some((spec) => /\/recorder\/\w+$/.test(spec)));
    expect(direct).toEqual([]);
  });

  it("le point d'entrée garde ses exports : les mêmes valeurs, et ses types réexportés", async () => {
    const entry = await import('../useRecorder');
    expect(Object.keys(entry).sort()).toEqual([...ENTRY_VALUES].sort());
    const text = fs.readFileSync(new URL('../useRecorder.ts', import.meta.url), 'utf8');
    const types = [...text.matchAll(/export type \{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean));
    expect(types.sort()).toEqual(ENTRY_TYPES);
  });
});
