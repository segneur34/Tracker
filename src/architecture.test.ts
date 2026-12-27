import { describe, expect, it } from 'vitest';

/**
 * Sens des dépendances entre dossiers de `src/` (lot 71, fiche
 * `docs/backlog/52-assainissement.md`, « Architecture cible »). Le test lit les
 * `import` et `export … from` de chaque fichier et vérifie qu'ils vont dans le
 * sens permis :
 *
 *   core  →  domaines  →  settings  →  hooks  →  components  →  pages
 *   platform → core seulement ; theme → core seulement
 *
 * Les domaines se lisent du bas vers le haut : sailing et surfing (feuilles),
 * land (commun à la course, au vélo et à l'Entraînement : pente, dépense,
 * altitude du terrain, lignes des graphes, séance cardio ; lot 187), running,
 * cycling, planning, recording, library. Un domaine importe `core/` et les
 * domaines plus bas que lui, jamais l'inverse ; seuls `recording/` et
 * `library/` lisent `platform/` (position, capteurs, dossier mémoire). Au-dessus
 * d'eux, `settings/` le lit aussi : les réglages rangés sur l'appareil s'y
 * lisent hors de tout composant.
 *
 * S'y ajoutent, plus bas : les paquets permis par dossier, l'absence de cycle à
 * l'exécution entre fichiers, et la frontière des hooks (un fichier sans React
 * n'importe pas un hook).
 *
 * Les fichiers de test, les fixtures et `src/test/` ne sont pas contrôlés ;
 * les feuilles de style non plus (seuls les modules `.ts` et `.tsx` comptent).
 *
 * `EXCEPTIONS` est une dette nommée : chaque ligne est un import qui va à
 * rebours, avec la raison. La liste ne doit que diminuer ; une ligne qui n'a
 * plus d'objet fait échouer le test, il faut alors la retirer.
 */

interface Fs {
  readdirSync(dir: URL, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(file: URL, encoding: 'utf8'): string;
}
// Les types de Node ne sont pas ceux de l'app (voir `hooks/mediaQueries.test.ts`) : le peu qui sert est décrit à la main.
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as Fs;

const SRC = new URL('./', import.meta.url);

/** Les huit domaines, du plus bas au plus haut. */
const DOMAINS = ['sailing', 'surfing', 'land', 'running', 'cycling', 'planning', 'recording', 'library'] as const;

/** Dossiers que chaque dossier a le droit d'importer, en plus de lui-même. */
const ALLOWED: Record<string, readonly string[]> = {
  core: [],
  sailing: ['core'],
  surfing: ['core'],
  land: ['core'],
  running: ['core', 'land'],
  cycling: ['core', 'land', 'running'],
  planning: ['core', 'land', 'running', 'cycling'],
  recording: ['core', 'platform', 'sailing', 'surfing', 'land', 'running', 'cycling', 'planning'],
  library: ['core', 'platform', ...DOMAINS],
  settings: ['core', 'platform', ...DOMAINS],
  // Programme des tutoriels (lot 147), calcul pur : le noyau seul ; lu par les hooks, les composants et les pages.
  tutorials: ['core'],
  platform: ['core'],
  theme: ['core'],
  hooks: ['core', 'platform', 'theme', ...DOMAINS, 'settings', 'tutorials'],
  components: ['core', 'platform', 'theme', ...DOMAINS, 'settings', 'tutorials', 'hooks'],
  pages: ['core', 'platform', 'theme', ...DOMAINS, 'settings', 'tutorials', 'hooks', 'components', 'assets'],
};

/** Fichiers à la racine de `src/` (`main.tsx`, `App.tsx`) : ils assemblent tout, sans règle. */
const ROOT = '(racine)';

/** `de → vers` (fichiers sans extension) : imports à rebours, avec leur raison. À ne faire que diminuer. */
const EXCEPTIONS: Record<string, string> = {
  // Le revêtement (catégories de voie) est une notion de la planification que l'énergie à vélo et à pied lit.
  'cycling/energy → planning/surface': 'catégories de revêtement, lues avant de pouvoir descendre dans le noyau (lot 82)',
  'cycling/energyView → planning/surface': 'idem',
  'running/energyView → planning/surface': 'idem (type seul)',
  // Les résultats de test et le détecteur d'intervalles lisent des types et des bornes du compteur de l'enregistrement.
  'running/fitnessTestResults → recording/fitnessTest': 'protocole du test de FC max (type)',
  'running/restingHrResults → recording/restingHrTest': 'protocole du test de FC repos (type)',
  'running/intervalDetection → recording/intervalTimer': 'INTERVAL_LIMITS, bornes du compteur',
  'planning/routeRecord → recording/markGuide': 'réglages de balise rangés avec l\'itinéraire (lot 82)',
  // Le hook de l'axe du temps lit les échelles et le survol des composants de graphe.
  'hooks/useTimeChartAxis → components/chartAxes': 'échelles du graphe',
  'hooks/useTimeChartAxis → components/chartHover': 'survol du graphe',
  // Une seule copie du calcul du code de liaison, pour le téléphone et le programme Windows (lot 250-4, accepté par l'utilisateur).
  'library/computerPairing → bureau/spake2': 'calcul de l\'appairage partagé avec le programme Windows',
};

const sourceFiles = (dir: URL, prefix = ''): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return e.name === 'test' && prefix === '' ? [] : sourceFiles(new URL(`${e.name}/`, dir), `${prefix}${e.name}/`);
    const isSource = /\.(ts|tsx)$/.test(e.name) && !/\.(test|fixture)\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts');
    return isSource ? [`${prefix}${e.name}`] : [];
  });

/** Un import : ce qu'il nomme (`../core/geo`, `react`), et s'il disparaît à la compilation. */
interface Specifier {
  spec: string;
  /** Vrai pour `import type`, `export type … from` et le type d'un `import('…')` : rien à l'exécution. */
  typeOnly: boolean;
}

/**
 * Imports d'un fichier, chemins relatifs et paquets : `import … from`, `import '…'`, `export … from`, `import('…')`.
 * Avec `verbatimModuleSyntax`, `import { type A } from` reste un import à l'exécution : il compte comme une valeur.
 */
const specifiersOf = (text: string): Specifier[] => {
  const statement = (re: RegExp): Specifier[] => [...text.matchAll(re)].map((m) => ({ spec: m[2], typeOnly: Boolean(m[1]) }));
  return [
    ...statement(/^import\s+(type\s+(?!from\b))?[^'";]*?from\s*['"]([^'"]+)['"]/gm),
    ...statement(/^import\s*()['"]([^'"]+)['"]/gm),
    ...statement(/^export\s+(type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s*from\s*['"]([^'"]+)['"]/gm),
    // `typeof import('…')` et `import('…').Nom` (un type prend une majuscule) ne chargent rien ; `import('…')` seul, si.
    ...[...text.matchAll(/(\btypeof\s+)?\bimport\(\s*['"]([^'"]+)['"]\s*\)(\s*\.\s*[A-Z])?/g)]
      .map((m) => ({ spec: m[2], typeOnly: Boolean(m[1] ?? m[3]) })),
  ];
};

/** Chemin de la cible depuis `src/`, sans extension (`../core/geo` depuis `sailing/wind.ts` → `core/geo`). */
const resolveTarget = (fromFile: string, spec: string): string => {
  const parts = fromFile.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/').replace(/\.(ts|tsx)$/, '');
};

const groupOf = (path: string): string => (path.includes('/') ? path.split('/')[0] : ROOT);

const withoutExtension = (file: string): string => file.replace(/\.(ts|tsx)$/, '');

interface Edge {
  from: string;
  to: string;
  typeOnly: boolean;
}

/** Imports d'un fichier de `src/` vers un autre. */
const edges = (): Edge[] =>
  sourceFiles(SRC).flatMap((file) =>
    specifiersOf(fs.readFileSync(new URL(file, SRC), 'utf8'))
      // Une feuille de style ou une image : ni module, ni sens à garder.
      .filter(({ spec }) => spec.startsWith('.') && !/\.(css|svg|png|jpg|webp|json)$/.test(spec))
      .map(({ spec, typeOnly }) => ({ from: withoutExtension(file), to: resolveTarget(file, spec), typeOnly })));

/** Paquets importés par les fichiers de `src/`, types compris : `leaflet`, `@capacitor/core`. */
const packageUses = (): { file: string; name: string; typeOnly: boolean }[] =>
  sourceFiles(SRC).flatMap((file) =>
    specifiersOf(fs.readFileSync(new URL(file, SRC), 'utf8'))
      .filter(({ spec }) => !spec.startsWith('.'))
      .map(({ spec, typeOnly }) => ({ file, name: spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'), typeOnly })));

const isForbidden = ({ from, to }: Edge): boolean => {
  const source = groupOf(from);
  const target = groupOf(to);
  if (source === ROOT || target === source) return false;
  const allowed = ALLOWED[source];
  return !allowed || !allowed.includes(target);
};

const edgeName = ({ from, to }: Edge): string => `${from} → ${to}`;

describe("sens des dépendances entre dossiers de src/", () => {
  const all = edges();
  const forbidden = all.filter(isForbidden);

  it('lit bien les imports de src/ (garde-fou du test lui-même)', () => {
    expect(all.length).toBeGreaterThan(1000);
    expect(all.some((e) => e.from === 'sailing/wind' && e.to === 'core/angles')).toBe(true);
    expect(all.some((e) => e.from === 'hooks/recorder/reception' && e.to === 'recording/session')).toBe(true);
  });

  it('chaque dossier de src/ a une règle', () => {
    const groups = new Set(sourceFiles(SRC).map(groupOf));
    groups.delete(ROOT);
    // `assets` n'a pas de module ; les autres dossiers ont tous leur ligne dans ALLOWED.
    for (const group of groups) expect(Object.keys(ALLOWED), `dossier « ${group} » sans règle`).toContain(group);
  });

  it('aucun import à rebours hors des exceptions nommées', () => {
    const unexpected = forbidden.map(edgeName).filter((name) => !(name in EXCEPTIONS));
    expect(unexpected).toEqual([]);
  });

  it("chaque exception nommée est encore un import à rebours (la liste ne fait que diminuer)", () => {
    const present = new Set(forbidden.map(edgeName));
    const stale = Object.keys(EXCEPTIONS).filter((name) => !present.has(name));
    expect(stale).toEqual([]);
  });

  it("le noyau, la plateforme et le thème n'importent aucun domaine", () => {
    const bad = all.filter((e) => ['core', 'platform', 'theme'].includes(groupOf(e.from)) && DOMAINS.includes(groupOf(e.to) as never));
    expect(bad.map(edgeName)).toEqual([]);
  });
});

/**
 * Paquets que chaque dossier a le droit d'importer, types compris ; un dossier absent n'en importe aucun (calcul pur).
 * `@capacitor/*` : tous ceux de cette famille. La racine, qui assemble l'application, n'est pas contrôlée.
 */
const REACT_PACKAGES = ['react', 'react-dom', 'react-router-dom'];
const PACKAGES: Record<string, readonly string[]> = {
  platform: ['@capacitor/*'],
  library: ['@noble/hashes'],
  hooks: REACT_PACKAGES,
  components: [...REACT_PACKAGES, 'leaflet', 'recharts'],
  pages: ['react', 'react-router-dom', 'leaflet', 'recharts'],
};

const isPackageAllowed = (file: string, name: string): boolean =>
  (PACKAGES[groupOf(file)] ?? []).some((allowed) => (allowed.endsWith('/*') ? name.startsWith(allowed.slice(0, -1)) : name === allowed));

describe('paquets permis par dossier de src/', () => {
  const uses = packageUses().filter(({ file }) => groupOf(file) !== ROOT);

  it('lit bien les paquets, types et imports dynamiques compris (garde-fou du test lui-même)', () => {
    expect(uses).toContainEqual({ file: 'hooks/useRecorder.ts', name: 'react', typeOnly: false });
    expect(uses).toContainEqual({ file: 'platform/storage.ts', name: '@capacitor/preferences', typeOnly: true });
    expect(uses).toContainEqual({ file: 'platform/storage.ts', name: '@capacitor/preferences', typeOnly: false });
    expect(uses).toContainEqual({ file: 'library/computerPairing.ts', name: '@noble/hashes', typeOnly: false });
  });

  it('aucun paquet hors de ceux du dossier', () => {
    expect(uses.filter(({ file, name }) => !isPackageAllowed(file, name)).map(({ file, name }) => `${file} : ${name}`)).toEqual([]);
  });

  it('chaque paquet permis sert encore (la liste ne fait que diminuer)', () => {
    const stale = Object.entries(PACKAGES).flatMap(([group, names]) =>
      names.filter((allowed) => !uses.some(({ file, name }) => groupOf(file) === group && (allowed.endsWith('/*') ? name.startsWith(allowed.slice(0, -1)) : name === allowed)))
        .map((allowed) => `${group} : ${allowed}`));
    expect(stale).toEqual([]);
  });
});

/**
 * Groupes de fichiers qui s'importent en rond (composantes fortement connexes, algorithme de Tarjan), chacun trié ;
 * un fichier qui s'importe lui-même en est un.
 */
const cyclesOf = (links: readonly { from: string; to: string }[]): string[][] => {
  const targets = new Map<string, string[]>();
  for (const { from, to } of links) targets.set(from, [...(targets.get(from) ?? []), to]);
  const rank = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];
  const visit = (node: string): void => {
    rank.set(node, rank.size);
    low.set(node, rank.get(node)!);
    stack.push(node);
    onStack.add(node);
    for (const next of targets.get(node) ?? []) {
      if (!rank.has(next)) visit(next);
      if (onStack.has(next)) low.set(node, Math.min(low.get(node)!, low.get(next)!));
    }
    if (low.get(node) !== rank.get(node)) return;
    const group = stack.splice(stack.indexOf(node));
    for (const member of group) onStack.delete(member);
    if (group.length > 1 || targets.get(node)?.includes(node)) cycles.push(group.sort());
  };
  for (const node of targets.keys()) if (!rank.has(node)) visit(node);
  return cycles;
};

/**
 * Deux fichiers qui s'importent en rond à l'exécution : l'un des deux lit l'autre avant qu'il soit prêt, selon la page
 * ouverte en premier. Un cycle fermé par un type seul disparaît à la compilation, il est admis ; un import dynamique
 * compte.
 */
describe('aucun cycle à l’exécution entre fichiers de src/', () => {
  const links = (...names: string[]) => names.map((name) => ({ from: name[0], to: name[1] }));

  it('reconnaît un cycle, court, long ou sur soi-même, et rien d’autre (garde-fou du test lui-même)', () => {
    expect(cyclesOf(links('ab', 'ac', 'bd', 'cd'))).toEqual([]);
    expect(cyclesOf(links('ab', 'ba'))).toEqual([['a', 'b']]);
    expect(cyclesOf(links('ab', 'bc', 'cd', 'db', 'ae'))).toEqual([['b', 'c', 'd']]);
    expect(cyclesOf(links('ab', 'ba', 'bc', 'cd', 'dc'))).toEqual([['c', 'd'], ['a', 'b']]);
    expect(cyclesOf(links('aa', 'ab'))).toEqual([['a']]);
  });

  it('distingue un import de type d’un import de valeur (garde-fou du test lui-même)', () => {
    const read = (text: string) => specifiersOf(text).map(({ spec, typeOnly }) => `${spec} ${typeOnly ? 'type' : 'valeur'}`);
    expect(read("import type { A } from './a';\nimport { type B } from './b';\nimport { C } from './c';")).toEqual(['./a type', './b valeur', './c valeur']);
    expect(read("import type from './a';\nimport './b';\nexport type { C } from './c';\nexport * from './d';")).toEqual(['./a valeur', './b valeur', './c type', './d valeur']);
    expect(read("let a: typeof import('./a');\nlet b: import('./b').B;\nconst c = await import('./c');\nimport('./d').then(f);")).toEqual([
      './a type', './b type', './c valeur', './d valeur',
    ]);
  });

  it('chaque import mène à un fichier lu, sans quoi un cycle passerait inaperçu', () => {
    const files = new Set(sourceFiles(SRC).map(withoutExtension));
    expect(edges().filter((e) => !files.has(e.to) && !(edgeName(e) in EXCEPTIONS)).map(edgeName)).toEqual([]);
  });

  it('aucun cycle de valeur', () => {
    expect(cyclesOf(edges().filter((e) => !e.typeOnly))).toEqual([]);
  });
});

/**
 * Points d'entrée de `hooks/` qui tiennent un magasin de module à côté de leurs hooks : un fichier sans React les lit
 * par leurs fonctions (`getRecorderState`, `readLibraryState`…). La liste ne fait que diminuer.
 */
const STORE_ENTRIES = [
  'hooks/useFitnessTest', 'hooks/useIntervalTimer', 'hooks/useLiveRecording', 'hooks/useMarkGuide', 'hooks/useRecorder', 'hooks/useSessionLibrary',
  'hooks/useStopwatch',
];

/**
 * `hooks/` mêle des hooks et des fichiers sans React (magasins, écritures, notification). Ceux-ci tournent hors de tout
 * composant : ils lisent les réglages dans `settings/`, jamais à travers un hook.
 */
describe('un fichier sans React de hooks/ n’importe pas un hook', () => {
  const withReact = new Set(packageUses().filter(({ name, typeOnly }) => !typeOnly && REACT_PACKAGES.includes(name)).map(({ file }) => withoutExtension(file)));
  const crossings = edges().filter((e) => groupOf(e.from) === 'hooks' && !withReact.has(e.from) && groupOf(e.to) === 'hooks' && withReact.has(e.to));

  it('sépare bien les deux sortes de fichiers (garde-fou du test lui-même)', () => {
    expect(withReact.has('hooks/useSportSettings')).toBe(true);
    expect(withReact.has('hooks/recordingNotification')).toBe(false);
  });

  it('aucun import d’un hook, hors des magasins nommés', () => {
    expect(crossings.filter((e) => !STORE_ENTRIES.includes(e.to)).map(edgeName)).toEqual([]);
  });

  it('chaque magasin nommé est encore lu par un fichier sans React (la liste ne fait que diminuer)', () => {
    expect(STORE_ENTRIES.filter((entry) => !crossings.some((e) => e.to === entry))).toEqual([]);
  });
});

/**
 * Règle 12 de `CLAUDE.md` : stockage, fichiers, position, son, vibreur, capteurs, ceinture, notification, écran allumé
 * et orientation passent par `src/platform/`. Hors de ce dossier, aucune de ces API du navigateur ni aucun paquet
 * natif (`@capacitor/*`, `@capgo/*`, importé de façon statique ou dynamique, ou en type seul) : chacun a sa version
 * navigateur et téléphone dans `platform/`, choisie par `isNativeApp()`. Tout `navigator` y est compris (position,
 * vibreur, partage, presse-papiers, réseau…), comme les bases et les caches du navigateur, une fenêtre ouverte et le
 * plein écran. Les commentaires ne comptent pas.
 */
const PLATFORM_ONLY: readonly [string, RegExp][] = [
  ['localStorage', /\blocalStorage\b/],
  ['sessionStorage', /\bsessionStorage\b/],
  ['indexedDB', /\bindexedDB\b/],
  ['caches', /\bcaches\s*\./],
  ['navigator', /\bnavigator\b/],
  ['window.open', /\bwindow\s*\.\s*open\b/],
  ['requestFullscreen', /\brequestFullscreen\b/],
  ['screen.orientation', /\bscreen\s*\.\s*orientation\b/],
  ['DeviceMotionEvent ou DeviceOrientationEvent', /\bDevice(?:Motion|Orientation)Event\b/],
  ['AudioContext (Web Audio)', /\b(?:webkit)?AudioContext\b/],
  ['showDirectoryPicker', /\bshowDirectoryPicker\b/],
  ['Notification', /\bnew\s+Notification\b|\bNotification\s*\./],
  ['paquet @capacitor ou @capgo', /['"`]@(?:capacitor|capgo)\//],
  ['pont du programme Windows (trackerBureau)', /\btrackerBureau\b/],
];

/** Texte d'un fichier sans ses commentaires : lignes de commentaire et de bloc retirées, fin de ligne « // … » coupée. */
const withoutComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line.replace(/\s\/\/\s.*$/, '')))
    .join('\n');

/** Usages d'une API réservée à `platform/` dans les fichiers de `files`, en « fichier:ligne  nom ». */
const platformUses = (files: string[]): string[] =>
  files.flatMap((file) => {
    const lines = withoutComments(fs.readFileSync(new URL(file, SRC), 'utf8')).split('\n');
    return lines.flatMap((line, i) => PLATFORM_ONLY.filter(([, re]) => re.test(line)).map(([name]) => `${file}:${i + 1}  ${name}`));
  });

describe('règle 12 : les API de l’appareil seulement dans platform/', () => {
  const files = sourceFiles(SRC);
  const inPlatform = files.filter((file) => file.startsWith('platform/'));
  const outside = files.filter((file) => !file.startsWith('platform/'));

  it('lit bien platform/ (garde-fou du test lui-même)', () => {
    const uses = platformUses(inPlatform);
    expect(uses.some((u) => u.startsWith('platform/location.ts:') && u.endsWith('navigator'))).toBe(true);
    expect(uses.some((u) => u.startsWith('platform/memoryFolder.ts:') && u.endsWith('indexedDB'))).toBe(true);
    expect(uses.some((u) => u.startsWith('platform/previewStore.ts:') && u.endsWith('caches'))).toBe(true);
    expect(uses.some((u) => u.startsWith('platform/storage.ts:') && u.endsWith('localStorage'))).toBe(true);
    expect(uses.some((u) => u.includes('@capacitor'))).toBe(true);
    expect(outside.length).toBeGreaterThan(200);
  });

  it('les commentaires ne comptent pas, le code si', () => {
    const probe = '/** localStorage */\n// navigator.vibrate(1)\nconst a = 1; // new Notification\nconst b = window.localStorage;';
    const lines = withoutComments(probe).split('\n');
    expect(lines.map((line) => PLATFORM_ONLY.some(([, re]) => re.test(line)))).toEqual([false, false, false, true]);
    const caught = (line: string): boolean => PLATFORM_ONLY.some(([, re]) => re.test(line));
    expect(caught("await import('@capgo/background-geolocation')")).toBe(true);
    for (const line of ['void navigator.share(data)', 'const { clipboard } = navigator', 'await caches.open(NAME)', 'Notification.requestPermission()', 'window.open(url)', 'el.requestFullscreen()']) {
      expect(caught(line), line).toBe(true);
    }
    for (const line of ['const recordingNotification = 1', "openWindow('a')", 'const navigation = 2', 'tileCaches.size']) expect(caught(line), line).toBe(false);
  });

  it('aucun usage hors de platform/', () => {
    expect(platformUses(outside)).toEqual([]);
  });

  it('le pont du programme Windows ne se lit que dans desktopBridge.ts, son téléphone que dans phoneCable.ts (élément 217)', () => {
    const uses = (re: RegExp) =>
      files.filter((file) => withoutComments(fs.readFileSync(new URL(file, SRC), 'utf8')).split('\n').some((line) => re.test(line)));
    expect(uses(/\btrackerBureau\b/)).toEqual(['platform/desktopBridge.ts']);
    // Chaque partie du pont s'ouvre par `bridgePart` (lot 315), dans un seul fichier ; nul ne lit `.telephone` en direct.
    expect(uses(/bridgePart\('telephone'/)).toEqual(['platform/phoneCable.ts']);
    expect(uses(/\.telephone\b/)).toEqual([]);
    // Le téléphone : la page lui demande son état, son listage, un fichier lu, s'il enregistre, une écriture, la
    // corbeille du jour et une mise de côté ; jamais un effacement (élément 217, sous-lot 3c). L'ordinateur : le dossier
    // des copies de sécurité (lot 242-3), l'ancienne version d'un fichier remplacé, et les copies interrompues, que la
    // coquille reconnaît seule et met à la corbeille de Windows (lot 368).
    const cable = withoutComments(fs.readFileSync(new URL('platform/phoneCable.ts', SRC), 'utf8'));
    expect([...new Set([...cable.matchAll(/\bphone\.([A-Za-z]+)\(/g)].map((m) => m[1]))].sort()).toEqual([
      'choisirDossierCopies', 'copiesInterrompues', 'dossierCopies', 'ecrireOctets', 'enregistrement', 'garderRemplace',
      'jeterCopiesInterrompues', 'lireOctets', 'listerCorbeille', 'mettreDeCote', 'ouvrirCopie',
    ]);
    expect(cable).toMatch(/requirePhone\(\)\.lister\(\)/);
    expect(cable).toMatch(/requirePhone\(\)\.etat\(\)/);
    expect(cable).not.toMatch(/\b(effacer|effacerDossier|ecrireTexte|supprimer)\b/);
  });

  it('la montre branchée au PC ne se lit que dans watchCable.ts, et n\'y est que lue ; la coquille seule oublie ce qu\'elle en a gardé (lots 295, 252)', () => {
    const uses = (re: RegExp) =>
      files.filter((file) => withoutComments(fs.readFileSync(new URL(file, SRC), 'utf8')).split('\n').some((line) => re.test(line)));
    expect(uses(/bridgePart\('montre'/)).toEqual(['platform/watchCable.ts']);
    expect(uses(/\.montre\b/)).toEqual([]);
    const watch = withoutComments(fs.readFileSync(new URL('platform/watchCable.ts', SRC), 'utf8'));
    expect([...new Set([...watch.matchAll(/(?:requireWatch\(\)|bridge)\.([A-Za-z]+)\(/g)].map((m) => m[1]))].sort()).toEqual([
      'attente', 'etat', 'lireAttente', 'lireOctets', 'marquer', 'oublier', 'relire', 'solder', 'surAnnonce',
    ]);
  });
});

/** Nom de clé de l'appareil écrit en clair (`'tracker.x'`), hors du fichier de la marque du dossier (`tracker.json`). */
const STORAGE_KEY_LITERAL = /(['"])tracker\.(?!json\1)[A-Za-z]+\1/;

describe("clés de l'appareil : une seule table, core/storageKeys.ts (lot 252)", () => {
  const files = sourceFiles(SRC);
  const literalUses = (list: string[]) =>
    list.flatMap((file) =>
      withoutComments(fs.readFileSync(new URL(file, SRC), 'utf8'))
        .split('\n')
        .flatMap((line, i) => (STORAGE_KEY_LITERAL.test(line) ? [`${file}:${i + 1}`] : []))
    );

  it('lit bien la table (garde-fou du test lui-même)', () => {
    expect(literalUses(['core/storageKeys.ts']).length).toBeGreaterThan(30);
    expect(STORAGE_KEY_LITERAL.test("const a = 'tracker.json';")).toBe(false);
    expect(STORAGE_KEY_LITERAL.test('const a = "tracker.theme";')).toBe(true);
  });

  it("aucune clé écrite en clair hors de la table : la remise à zéro les connaît toutes", () => {
    expect(literalUses(files.filter((file) => file !== 'core/storageKeys.ts'))).toEqual([]);
  });
});
