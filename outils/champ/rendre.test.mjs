import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Les images des fonds (champ de la voile, courbes de la course à pied) sont posées sur le fond de la page (`rendre.mjs`) : elles ne se fondent dans la page que tant que
// `--bg` vaut le fond recopié dans le script.
const ICI = dirname(fileURLToPath(import.meta.url))
const RACINE = resolve(ICI, '..', '..')
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8')

/** Variable `nom` du bloc de `tokens.css` qui commence par `selecteur {`. */
const variable = (css, selecteur, nom) => {
  const debut = css.indexOf(`\n${selecteur} {`)
  expect(debut, `bloc ${selecteur} de tokens.css`).toBeGreaterThanOrEqual(0)
  const bloc = css.slice(debut, css.indexOf('\n}', debut))
  return new RegExp(`\\s${nom}:\\s*(#[0-9a-f]+);`, 'i').exec(bloc)?.[1]?.toLowerCase()
}

describe('images des fonds de page', () => {
  const tokens = lire('src/theme/tokens.css')
  const script = lire('outils/champ/rendre.mjs')
  const fondDuScript = (theme) => new RegExp(`${theme}: \\{ fond: '(#[0-9a-f]+)'`, 'i').exec(script)?.[1]?.toLowerCase()

  it.each([
    ['clair', '.leaflet-container'],
    ['sombre', ":root[data-theme='dark']"],
  ])('thème %s : le fond des images est celui de la page', (theme, selecteur) => {
    const fond = fondDuScript(theme)
    expect(fond).toBeDefined()
    expect(variable(tokens, selecteur, '--bg')).toBe(fond)
  })

  it('les quatre images de chaque fond existent, posées par PageField.css, et les feuilles de style ne posent plus de SVG du champ', () => {
    const css = lire('src/components/PageField.css')
    for (const fond of ['champ', 'apied']) for (const theme of ['clair', 'sombre']) {
      for (const suffixe of ['', '-portrait']) {
        expect(existsSync(join(RACINE, `src/assets/champ/${fond}-${theme}${suffixe}.webp`))).toBe(true)
        expect(css).toContain(`${fond}-${theme}${suffixe}.webp`)
      }
    }
    for (const feuille of ['src/components/AppShell.css', 'src/components/PageField.css']) expect(lire(feuille)).not.toMatch(/champ-(clair|sombre)\.svg/)
  })
})
