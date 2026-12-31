import { describe, expect, it } from 'vitest';

/**
 * Les `id` des panneaux de Planifier, du surf et des analyses à pied, à vélo et en fractionné sont la clé de leur
 * taille mémorisée (`ResizablePanel`), et les clés de repli celles des graphes et tableaux repliés
 * (`useOpenSections`) : le découpage de ces pages en un composant par onglet ne doit en perdre, renommer ni doubler
 * aucun (lot 317, sur le modèle de `sailing/sailingPanelIds.test.ts`). Le test lit les sources de chaque page, de ses
 * pièces et de ses hooks.
 */

interface Fs {
  existsSync(path: URL): boolean;
  readdirSync(dir: URL): string[];
  readFileSync(file: URL, encoding: 'utf8'): string;
}
// Les types de Node ne sont pas ceux de l'app (voir `architecture.test.ts`) : le peu qui sert est décrit à la main.
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as Fs;

const PAGES = new URL('../pages/', import.meta.url);
const HOOKS = new URL('../hooks/', import.meta.url);

const isSource = (name: string): boolean => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name);
const readAll = (dir: URL, keep: (name: string) => boolean = () => true): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => isSource(f) && keep(f)).map((f) => fs.readFileSync(new URL(f, dir), 'utf8')) : [];

/** Sources d'une page : ses fichiers de `pages/`, ses pièces de `components/<dossier>/`, ses hooks. */
const sourcesOf = (pages: string[], folder: string, hooks: RegExp): string => [
  ...readAll(PAGES, (f) => pages.includes(f)),
  ...readAll(new URL(`./${folder}/`, import.meta.url)),
  ...readAll(HOOKS, (f) => hooks.test(f)),
].join('\n');

const counter = (text: string) => (s: string): number => text.split(s).length - 1;

describe('identifiants des panneaux de Planifier', () => {
  const text = sourcesOf(['PlanningPage.tsx'], 'planning', /^usePlan/);
  const count = counter(text);

  it.each(['carte', 'trace-balises', 'profil', 'graphes', 'surface', 'trace', 'points', 'ranger', 'liste', 'parcours'])(
    '« planning.%s » figure une fois', (name) => {
      expect(count(` id="planning.${name}"`)).toBe(1);
    });

  it('aucun autre panneau', () => {
    expect(text.match(/ id="planning\.[^"]*"/g)).toHaveLength(10);
  });

  it('les onglets ouverts et les graphes dépliés gardent leur clé', () => {
    expect(text.match(/useOpenSections(<[^(]*>)?\('planning',/g)).toHaveLength(1);
    expect(text.match(/useOpenSections(<[^(]*>)?\('planning\.graphes',/g)).toHaveLength(1);
  });
});

/** Un `id` de panneau écrit `panelId('nom')`, dans les pages où un préfixe le compose. */
const panelIdOf = (name: string): string => `panelId('${name}')`;

describe('identifiants des panneaux du surf', () => {
  const text = sourcesOf(['SurfModule.tsx'], 'surf', /^useSurf/);
  const count = counter(text);

  it('le préfixe reste « surf. »', () => {
    expect(count("const STORAGE_ID = 'surf';")).toBe(1);
    expect(count('const panelId = (name: string) => `${STORAGE_ID}.${name}`;')).toBe(1);
  });

  const names = ['carte', 'general', 'vagues', 'rame', 'vols', 'pumping', 'tops', 'graphiques', 'cardio', 'notes', 'reglages'];
  it.each(names)('« surf.%s » figure une fois', (name) => {
    expect(count(panelIdOf(name))).toBe(1);
  });

  it('aucun autre panneau', () => {
    expect(text.match(/\bpanelId\('/g)).toHaveLength(names.length);
  });

  it('les graphes dépliés gardent leur clé', () => {
    expect(text.match(/useOpenSections(<[^(]*>)?\(`\$\{STORAGE_ID\}\.graphes`,/g)).toHaveLength(1);
  });
});

describe('identifiants des panneaux à pied, à vélo et en fractionné', () => {
  const text = sourcesOf(['LandModule.tsx', 'landModules.tsx'], 'land', /^use(Land|Energy)/);
  const count = counter(text);

  it.each(['running', 'cycling', 'intervals'])('le préfixe « %s. » reste celui de sa page', (id) => {
    expect(count(`storageId: '${id}',`)).toBe(1);
  });

  it('un `id` se compose du préfixe de la page', () => {
    expect(count('const panelId = (name: string) => `${page.storageId}.${name}`;')).toBe(1);
  });

  const names = [
    'carte', 'general', 'test', 'test.vide', 'tops', 'graphiques', 'cardio', 'cadence', 'surface', 'energie', 'zones', 'zones.vide', 'notes', 'reglages',
  ];
  it.each(names)('« <page>.%s » figure une fois', (name) => {
    expect(count(panelIdOf(name))).toBe(1);
  });

  it('aucun autre panneau', () => {
    expect(text.match(/\bpanelId\('/g)).toHaveLength(names.length);
  });

  it.each(['graphes', 'zones', 'energie'])('la clé de repli « <page>.%s » reste la même', (name) => {
    expect(text.match(new RegExp(`useOpenSections(<[^(]*>)?\\(\`\\$\\{page\\.storageId\\}\\.${name}\``, 'g'))).toHaveLength(1);
  });
});
