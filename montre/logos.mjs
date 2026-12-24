// Logos des activités de l'application de la montre : les refabrique à partir de leurs tracés, depuis la racine du dépôt.
//
//   node montre/logos.mjs
//
// Les tracés viennent de `montre/logos-traces.mjs` (dessins de l'application Gtracker, repère de 1000 sur 1000) et, pour
// « À pied » et « Vélo », de Tracker (`src/components/activityArt.tsx`, lu ici) ; remplissage pair-impair. Pour chaque famille d'écran (TAILLES de `polices.mjs`), chaque logo est rendu par le Chrome du
// poste sans fenêtre, à la taille de la famille (COTES), en deux encres (noire et blanche), et écrit en PNG dans
// `montre/resources-<famille>/drawables/`, avec le fichier de ressources `logos.xml`. Le résultat est versionné : la
// compilation ne dépend pas de ce script.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TRACE_PADDLE_FOIL } from './logo-paddle-foil.mjs'
import { LOGO_PATHS } from './logos-traces.mjs'
import { octetsDeBase64, pageParChrome, png, TAILLES } from './polices.mjs'

const MONTRE = dirname(fileURLToPath(import.meta.url))

/** Un dessin d'activité de Tracker : `{ trace, w, h }`, dans son repère de w sur h. */
export function dessinDeTracker(nom, source = readFileSync(new URL('../src/components/activityArt.tsx', import.meta.url), 'utf8')) {
  const lu = new RegExp(`'${nom}': \\{ w: (\\d+), h: (\\d+), d: '([^']+)'`).exec(source)
  if (!lu) throw new Error(`dessin « ${nom} » introuvable dans activityArt.tsx`)
  return { trace: lu[3], w: Number(lu[1]), h: Number(lu[2]) }
}

// Chronomètre de l'entraînement, repère de 1000 sur 1000 : l'anneau et son bouton, l'aiguille.
const TRACE_CHRONOMETRE =
  'M400 40h200v90h-50v96a370 370 0 1 1-100 0v-96h-50zM500 312a280 280 0 1 0 0 560a280 280 0 1 0 0-560zM455 390h90v202a45 45 0 0 1-90 0z'

/**
 * Les logos : fragment de l'identifiant de ressource, nom de fichier, tracé, et son repère (`w` sur `h`, 1000 sur 1000 par
 * défaut). Les huit premiers sont ceux des activités, les autres ceux des familles ; la famille Surf prend celui du surf.
 */
export const LOGOS = [
  { id: 'Wing', fichier: 'wing', trace: LOGO_PATHS.wingfoil },
  { id: 'Kite', fichier: 'kite', trace: LOGO_PATHS.kite },
  { id: 'Planche', fichier: 'planche', trace: LOGO_PATHS.windsurf },
  { id: 'Surf', fichier: 'surf', trace: LOGO_PATHS.surf },
  { id: 'Paddle', fichier: 'paddle', trace: LOGO_PATHS.paddle },
  { id: 'PaddleFoil', fichier: 'paddle-foil', trace: TRACE_PADDLE_FOIL },
  { id: 'Pumping', fichier: 'pumping', trace: LOGO_PATHS.pumping },
  { id: 'SurfFoil', fichier: 'surf-foil', trace: LOGO_PATHS['surf-foil'] },
  { id: 'Voile', fichier: 'voile', trace: LOGO_PATHS.bateau },
  { id: 'Pied', fichier: 'pied', ...dessinDeTracker('course') },
  { id: 'Velo', fichier: 'velo', ...dessinDeTracker('route') },
  { id: 'Entrainement', fichier: 'entrainement', trace: TRACE_CHRONOMETRE },
]

/** Côté des logos par famille d'écran, en pixels : à la hauteur du nom de l'activité écrit à côté. */
export const COTES = {
  'round-260x260': 22,
  'round-390x390': 32,
  'round-416x416': 34,
  'round-454x454': 36,
}

/** Les deux encres : noire (sur le vert de la pastille), blanche (sur fond noir). */
export const ENCRES = [
  { id: 'Noir', fichier: 'noir', rgb: [0, 0, 0] },
  { id: 'Blanc', fichier: 'blanc', rgb: [255, 255, 255] },
]

// ---------- parties pures, essayées par montre.test.mjs ----------

/** L'image RGBA d'un logo : l'encre partout, la couverture dans l'alpha. */
export function imageLogo(couverture, rgb) {
  const rgba = new Uint8Array(couverture.length * 4)
  for (let k = 0; k < couverture.length; k++) rgba.set([...rgb, couverture[k]], k * 4)
  return rgba
}

/** Nom du fichier d'un logo dans une encre. */
export function fichierLogo(logo, encre) {
  return `logo-${logo.fichier}-${encre.fichier}.png`
}

/** Le fichier de ressources des logos d'une famille. */
export function xmlLogos() {
  const lignesXml = LOGOS.flatMap((l) =>
    ENCRES.map((e) => `        <bitmap id="Logo${l.id}${e.id}" filename="${fichierLogo(l, e)}" dithering="none"/>`),
  )
  return [
    '<resources>',
    "    <!-- Écrit par node montre/logos.mjs : les dessins des activités de l'application, repris tels quels. -->",
    '    <drawables>',
    ...lignesXml,
    '    </drawables>',
    '</resources>',
    '',
  ].join('\n')
}

// ---------- rendu par Chrome ----------

/** La page qui rend chaque tracé à chaque taille dans un canevas et écrit les couvertures en JSON dans la page. */
function pageDeRendu(demandes) {
  return `<!doctype html><meta charset="utf-8"><pre id="r">attente</pre><script>
(() => {
  try {
    const demandes = ${JSON.stringify(demandes)};
    const sortie = [];
    for (const d of demandes) {
      const c = document.createElement('canvas');
      c.width = d.cote; c.height = d.cote;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const cadre = Math.max(d.w, d.h);
      ctx.scale(d.cote / cadre, d.cote / cadre);
      ctx.translate((cadre - d.w) / 2, (cadre - d.h) / 2);
      ctx.fillStyle = '#fff';
      ctx.fill(new Path2D(d.trace), 'evenodd');
      const px = ctx.getImageData(0, 0, d.cote, d.cote).data;
      let a = '';
      for (let k = 3; k < px.length; k += 4) a += String.fromCharCode(px[k]);
      sortie.push({ cle: d.cle, a: btoa(a) });
    }
    document.getElementById('r').textContent = JSON.stringify(sortie);
  } catch (e) { document.getElementById('r').textContent = 'ERREUR ' + e; }
})();
</script>`
}

function principal() {
  const familles = Object.keys(TAILLES)
  const demandes = []
  for (const famille of familles) {
    for (const l of LOGOS) demandes.push({ cle: `${famille}/${l.fichier}`, cote: COTES[famille], trace: l.trace, w: l.w ?? 1000, h: l.h ?? 1000 })
  }
  const rendus = new Map(pageParChrome(pageDeRendu(demandes), 'les logos').map((r) => [r.cle, octetsDeBase64(r.a)]))
  for (const famille of familles) {
    const dossier = join(MONTRE, `resources-${famille}`, 'drawables')
    mkdirSync(dossier, { recursive: true })
    const cote = COTES[famille]
    for (const l of LOGOS) {
      const couverture = rendus.get(`${famille}/${l.fichier}`)
      for (const e of ENCRES) writeFileSync(join(dossier, fichierLogo(l, e)), png(cote, cote, imageLogo(couverture, e.rgb)))
    }
    writeFileSync(join(dossier, 'logos.xml'), xmlLogos(), 'utf8')
    console.log(`${famille} : ${LOGOS.length} logos de ${cote} px, deux encres`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    principal()
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
