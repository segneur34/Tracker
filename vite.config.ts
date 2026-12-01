import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'

// Version unique de l'application, lue dans package.json (Gradle lit la même).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  test: {
    // Fuseau fixé (src/test/setup.ts) : les dates locales des tests ne dépendent pas de la machine.
    setupFiles: ['./src/test/setup.ts'],
    // Sans isolation : un fichier de test ne repaie pas le démarrage d'un module ; setup.ts rend l'état propre au suivant.
    isolate: false,
    // Pool `forks` gardé (29/10, machine chargée, 3 passes chacun) : forks 5,3 à 10,7 s, threads 8,7 à 12,3 s, et threads
    // a fait expirer deux fois le test le plus lourd (kinematics, 5 Hz).
    pool: 'forks',
    // Des tests lourds (corpus GPX, vent à tous les seuils) dépassaient les 5 s par défaut dès que le poste était occupé, un test différent à chaque fois.
    testTimeout: 30_000,
    // Copies de travail des lots menés en parallèle (`/chaine`) : jamais testées depuis le dépôt principal ; le reste de
    // `.claude/` l'est (crochet de l'agent `lot`, `.claude/hooks/garde-lot.test.mjs`).
    // Le programme Windows (`bureau/`) ne vit que sous Windows : ses tests manient des chemins `C:\…`, des jonctions
    // et la casse du disque, et échouent ailleurs (la vérification de GitHub tourne sous Linux). Hors Windows ils
    // sont écartés, avec les deux tests qui chargent ce code ; le poste, lui, les joue tous.
    exclude: [
      ...configDefaults.exclude,
      '.claude/worktrees/**',
      ...(process.platform === 'win32' ? [] : ['bureau/**', 'outils/bureau.test.mjs', 'src/platform/memoryFolder.disk.test.ts']),
    ],
  },
  build: {
    // Une seule feuille de style, dans l'ordre d'aujourd'hui : aucune page chargée à la demande ne peut en manquer
    // une, et 21 kB compressés ne pèsent rien au démarrage.
    cssCodeSplit: false,
    // Le chunk des graphes approche les 500 kB : l'avertissement ne dirait rien de neuf.
    chunkSizeWarningLimit: 700,
    // Licences du JS réellement regroupé, lues par Réglages › À propos (`core/licenses.ts`). À la racine : le dossier
    // `.vite/` par défaut serait écarté de l'APK (`ignoreAssetsPattern`, qui refuse les noms commençant par un point).
    license: { fileName: 'licences.json' },
    rolldownOptions: {
      output: {
        // Pages en `React.lazy` (`App.tsx`) ; les bibliothèques lourdes à part, chargées une fois pour toutes les
        // pages qui s'en servent : Recharts et ses dépendances (analyses, Statistiques), Leaflet (cartes).
        codeSplitting: {
          // Les seuls modules qui correspondent, pas leurs dépendances : React resterait sinon dans `vendor-charts`.
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'vendor-charts',
              test: /node_modules[\\/](recharts|victory-vendor|d3-[a-z-]+|es-toolkit|decimal\.js-light|@reduxjs|immer|redux|reselect|react-redux|eventemitter3|internmap)[\\/]/,
              priority: 2,
            },
            {
              name: 'vendor-map',
              test: /node_modules[\\/]leaflet[\\/]/,
              priority: 2,
            },
          ],
        },
      },
    },
  },
})
