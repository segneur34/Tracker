import { describe, expect, it } from 'vitest';
import { NARROW_QUERY, PHONE_LANDSCAPE_QUERY, SCREEN_BREAKPOINTS, WIDE_QUERY } from './useNarrowScreen';

// Lus sur le disque : Vitest rend vide un CSS importé, même brut. Les types de Node ne sont pas ceux de l'app :
// le peu qui sert ici est décrit à la main.
interface Fs {
  readdirSync(dir: URL, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(file: URL, encoding: 'utf8'): string;
}
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as Fs;

const cssFiles = (dir: URL): URL[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? cssFiles(new URL(`${e.name}/`, dir)) : e.name.endsWith('.css') ? [new URL(e.name, dir)] : []);

const SRC = new URL('../', import.meta.url);

/** Les `@media` de chaque fichier CSS de `src/`, sans l'accolade. */
const mediaQueries = (): { file: string; query: string }[] =>
  cssFiles(SRC).flatMap((url) =>
    [...fs.readFileSync(url, 'utf8').matchAll(/@media\s+([^{]+)\{/g)].map((m) => ({ file: url.pathname, query: m[1].trim() })));

describe('rupture téléphone / ordinateur', () => {
  it('chaque @media de la rupture de 768 px reprend la requête de useNarrowScreen, téléphone tourné compris', () => {
    const atBreak = mediaQueries().filter(({ query }) => /76[78]/.test(query));
    expect(atBreak.length).toBeGreaterThan(10);
    for (const { file, query } of atBreak) {
      expect([NARROW_QUERY, WIDE_QUERY], file).toContain(query);
    }
  });

  it('les règles du téléphone tourné passent par la même requête', () => {
    const landscape = mediaQueries().filter(({ query }) => /orientation|499/.test(query) && !/76[78]/.test(query));
    expect(landscape.length).toBeGreaterThan(5);
    for (const { file, query } of landscape) expect(query, file).toBe(PHONE_LANDSCAPE_QUERY);
  });
});

describe('autres ruptures', () => {
  it('tout @media du CSS est la rupture téléphone, le téléphone tourné ou une rupture nommée de SCREEN_BREAKPOINTS', () => {
    const known: string[] = [NARROW_QUERY, WIDE_QUERY, PHONE_LANDSCAPE_QUERY, ...Object.values(SCREEN_BREAKPOINTS)];
    for (const { file, query } of mediaQueries()) expect(known, `${file} : ${query}`).toContain(query);
  });

  it('chaque rupture nommée est lue quelque part dans le CSS', () => {
    const used = mediaQueries().map(({ query }) => query);
    for (const [name, query] of Object.entries(SCREEN_BREAKPOINTS)) expect(used, name).toContain(query);
  });
});

/** Écran essayé : largeur, hauteur en px, pointeur principal. */
interface Screen { width: number; height: number; pointer: 'fine' | 'coarse' | 'none' }

/** Évalue une liste de requêtes simple (`(trait: valeur) and …, …`), le peu qu'emploie la rupture. */
const matches = (query: string, screen: Screen): boolean =>
  query.split(',').some((part) => [...part.matchAll(/\(([a-z-]+):\s*([^)]+)\)/g)].every(([, feature, value]) => {
    switch (feature) {
      case 'max-width': return screen.width <= parseFloat(value);
      case 'min-width': return screen.width >= parseFloat(value);
      case 'max-height': return screen.height <= parseFloat(value);
      case 'min-height': return screen.height >= parseFloat(value);
      case 'pointer': return screen.pointer === value.trim();
      case 'orientation': return (screen.width > screen.height ? 'landscape' : 'portrait') === value.trim();
      default: throw new Error(`trait inconnu : ${feature}`);
    }
  }));

describe('NARROW_QUERY et WIDE_QUERY', () => {
  it('sont le contraire exact l’une de l’autre, pointeur absent compris', () => {
    for (const width of [320, 767, 767.98, 768, 834, 1024, 1920]) {
      for (const height of [300, 375, 499, 499.98, 500, 800]) {
        for (const pointer of ['fine', 'coarse', 'none'] as const) {
          const screen = { width, height, pointer };
          expect(matches(NARROW_QUERY, screen), JSON.stringify(screen)).toBe(!matches(WIDE_QUERY, screen));
        }
      }
    }
  });
});

/** Déclarations de premier niveau (hors de tout `@media`) du sélecteur donné, commentaires retirés. */
const topLevelRule = (css: string, selector: string): string | null => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0 && text.slice(start, i).trim() === selector) return text.slice(i + 1, text.indexOf('}', i));
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (depth === 0 && text[i] === ';') start = i + 1;
  }
  return null;
};

describe('programme Windows : la barre du haut à toute largeur (lot 273)', () => {
  const shellCss = fs.readFileSync(new URL('components/AppShell.css', SRC), 'utf8');

  it('la coquille « ordinateur » montre la barre du haut et cache celle du bas, hors de toute rupture', () => {
    expect(topLevelRule(shellCss, ":root[data-shell='ordinateur'] .shell-topbar")).toMatch(/display:\s*flex/);
    expect(topLevelRule(shellCss, ":root[data-shell='ordinateur'] .shell-tabbar")).toMatch(/display:\s*none/);
    expect(topLevelRule(shellCss, ":root[data-shell='ordinateur'] .shell-banners")).toMatch(/top:\s*var\(--topbar-h\)/);
    expect(topLevelRule(shellCss, ":root[data-shell='ordinateur']")).toMatch(/--tabbar-h:\s*0px/);
  });

  it('ailleurs, la barre du haut reste cachée par défaut, montrée par la seule rupture ordinateur', () => {
    expect(topLevelRule(shellCss, '.shell-topbar')).toMatch(/display:\s*none/);
    expect(shellCss).toContain(`@media ${WIDE_QUERY} {\n  .shell-tabbar {\n    display: none;`);
  });

  it('la coquille est posée sur <html> au démarrage', () => {
    const main = fs.readFileSync(new URL('main.tsx', SRC), 'utf8');
    expect(main).toContain('document.documentElement.dataset.shell = appShell();');
  });
});
