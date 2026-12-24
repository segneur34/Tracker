// Polices de chiffres de l'application de la montre : les refabrique à partir d'Inter (licence SIL OFL 1.1), depuis la
// racine du dépôt.
//
//   node montre/polices.mjs
//
// Inter n'est pas une dépendance de Tracker (`npm install @fontsource/inter` dans un dossier à part, puis son chemin dans
// `TRACKER_MONTRE_INTER`) ; sans cette variable, le paquet est cherché dans `node_modules`.
//
// Pour chaque famille d'écran (TAILLES), deux polices dessinées au format de Connect IQ (texte BMFont `.fnt` et son
// image `.png`), écrites dans le dossier de ressources qualifié de la famille (`montre/resources-<famille>/fonts/`) :
// la montre ne charge que celles de sa taille d'écran. Le résultat est versionné : la compilation ne dépend pas de ce
// script. Les caractères sont rendus par un Chrome sans fenêtre (`--dump-dom`, sans port ni profil gardé) dans un
// canevas, à partir des fichiers woff2 d'Inter du paquet @fontsource/inter ; la licence d'Inter est recopiée dans
// `montre/LICENCE-INTER.txt`.
//
// Chiffres à chasse fixe : chaque chiffre a l'avance du plus large et y est centré, comme les chiffres tabulaires
// d'Inter (`tnum`) : un nombre ne danse pas quand il change.

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

const MONTRE = dirname(fileURLToPath(import.meta.url))
const INTER = process.env.TRACKER_MONTRE_INTER || join(MONTRE, '..', 'node_modules', '@fontsource', 'inter')

/** Caractères des polices de chiffres : chiffres, signe des degrés, virgule et point décimaux, tiret long d'une valeur absente. */
export const CARACTERES = '0123456789,.\u2014\u00b0'

/**
 * Tailles des polices par famille d'écran (nom des dossiers qualifiés du SDK : forme-largeurxhauteur), en pixels de
 * corps : `grands` pour la vitesse du moment, `moyens` pour les chiffres secondaires. Graisse 800 (ExtraBold) pour les
 * grands, 700 (Bold) pour les moyens.
 */
export const TAILLES = {
  'round-260x260': { grands: 94, moyens: 32 },
  'round-390x390': { grands: 140, moyens: 46 },
  'round-416x416': { grands: 150, moyens: 50 },
  'round-454x454': { grands: 162, moyens: 54 },
}

/**
 * Les deux polices d'une famille : identifiant de ressource, nom de fichier, graisse, et compression horizontale. Inter
 * n'a pas de version étroite : à la hauteur de la planche, sa largeur naturelle ne tient pas dans l'écran ; les
 * caractères sont rendus comprimés en largeur (la licence permet ces dérivés), la graisse compensant les fûts amincis.
 */
export const POLICES = [
  { id: 'ChiffresGrands', fichier: 'chiffres-grands', taille: 'grands', poids: 800, compression: 0.8 },
  { id: 'ChiffresMoyens', fichier: 'chiffres-moyens', taille: 'moyens', poids: 700, compression: 0.85 },
]

/** Espace entre deux caractères, en fraction du corps. */
export const ESPACE = 0.05

/** Marge entre deux caractères dans l'image, en pixels. */
const MARGE = 2
/** Largeur maximale de l'image d'une police, en pixels. */
export const LARGEUR_IMAGE = 1024

// ---------- parties pures, essayées par montre.test.mjs ----------

/**
 * Rogne un caractère à ses pixels non vides : `{ x, y, w, h, a }`, x et y décalés d'autant ; un caractère vide garde
 * une case nulle.
 */
export function rogner(g) {
  let x0 = g.w
  let y0 = g.h
  let x1 = -1
  let y1 = -1
  for (let j = 0; j < g.h; j++) {
    for (let i = 0; i < g.w; i++) {
      if (g.a[j * g.w + i] > 0) {
        if (i < x0) x0 = i
        if (i > x1) x1 = i
        if (j < y0) y0 = j
        if (j > y1) y1 = j
      }
    }
  }
  if (x1 < 0) return { ...g, w: 0, h: 0, a: new Uint8Array(0) }
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const a = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) a.set(g.a.subarray((y0 + j) * g.w + x0, (y0 + j) * g.w + x0 + w), j * w)
  return { ...g, x: g.x + x0, y: g.y + y0, w, h, a }
}

/**
 * Chasse des caractères rognés, serrée comme une police d'affichage : chaque chiffre prend la largeur du plus large
 * plus `espace` et y est centré (chasse fixe, comme les chiffres tabulaires) ; les autres, leur largeur plus `espace`.
 * `x` : décalage du dessin depuis la plume ; `avance` : avance en pixels.
 */
export function chasseFixe(glyphes, espace) {
  const chiffres = glyphes.filter((g) => /[0-9]/.test(g.c))
  const avanceChiffre = Math.max(0, ...chiffres.map((g) => g.w)) + espace
  return glyphes.map((g) => {
    const avance = /[0-9]/.test(g.c) ? avanceChiffre : g.w + espace
    return { ...g, x: Math.floor((avance - g.w) / 2), avance }
  })
}

/**
 * Range les caractères dans une image, par rangées, du plus haut au plus bas : chacun reçoit `px` et `py` ; rend
 * `{ glyphes, largeur, hauteur }`.
 */
export function empaqueter(glyphes, largeurMax = LARGEUR_IMAGE, marge = MARGE) {
  const ordre = [...glyphes].sort((a, b) => b.h - a.h || a.c.localeCompare(b.c))
  const places = new Map()
  let x = 0
  let y = 0
  let rangee = 0
  let largeur = 0
  for (const g of ordre) {
    if (x > 0 && x + g.w > largeurMax) {
      x = 0
      y += rangee + marge
      rangee = 0
    }
    places.set(g.c, { px: x, py: y })
    x += g.w + marge
    largeur = Math.max(largeur, x - marge)
    rangee = Math.max(rangee, g.h)
  }
  return { glyphes: glyphes.map((g) => ({ ...g, ...places.get(g.c) })), largeur: Math.max(1, largeur), hauteur: Math.max(1, y + rangee) }
}

/**
 * Lignes de la police : `base` (hauteur au-dessus de la ligne de base du plus haut caractère) et `hauteur` (base et
 * plus grande descente), en pixels.
 */
export function lignes(glyphes) {
  const pleins = glyphes.filter((g) => g.w > 0)
  const base = Math.max(1, ...pleins.map((g) => -g.y))
  const descente = Math.max(0, ...pleins.map((g) => g.y + g.h))
  return { base, hauteur: base + descente }
}

/** L'image de la police, en pixels RGBA : blanc, la couverture dans l'alpha. */
export function imageRgba(glyphes, largeur, hauteur) {
  const rgba = new Uint8Array(largeur * hauteur * 4)
  for (let k = 0; k < largeur * hauteur; k++) rgba.set([255, 255, 255, 0], k * 4)
  for (const g of glyphes) {
    for (let j = 0; j < g.h; j++) {
      for (let i = 0; i < g.w; i++) rgba[((g.py + j) * largeur + g.px + i) * 4 + 3] = g.a[j * g.w + i]
    }
  }
  return rgba
}

const TABLE_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

/** CRC-32 des blocs PNG. */
export function crc32(octets) {
  let c = 0xffffffff
  for (const o of octets) c = TABLE_CRC[(c ^ o) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function blocPng(type, donnees) {
  const tete = Buffer.alloc(8)
  tete.writeUInt32BE(donnees.length, 0)
  tete.write(type, 4, 'latin1')
  const fin = Buffer.alloc(4)
  fin.writeUInt32BE(crc32(Buffer.concat([tete.subarray(4), donnees])), 0)
  return Buffer.concat([tete, donnees, fin])
}

/** Un fichier PNG RGBA de 8 bits par composante, sans filtre. */
export function png(largeur, hauteur, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(largeur, 0)
  ihdr.writeUInt32BE(hauteur, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const brut = Buffer.alloc(hauteur * (largeur * 4 + 1))
  for (let j = 0; j < hauteur; j++) Buffer.from(rgba.buffer, rgba.byteOffset + j * largeur * 4, largeur * 4).copy(brut, j * (largeur * 4 + 1) + 1)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blocPng('IHDR', ihdr),
    blocPng('IDAT', deflateSync(brut, { level: 9 })),
    blocPng('IEND', Buffer.alloc(0)),
  ])
}

/** Le texte BMFont (`.fnt`) d'une police : lignes, image, un caractère par ligne. */
export function texteFnt({ taille, poids, base, hauteur, largeur, hauteurImage, image, glyphes }) {
  const tete = [
    `info face="Inter" size=${taille} bold=${poids >= 600 ? 1 : 0} italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=${MARGE},${MARGE}`,
    `common lineHeight=${hauteur} base=${base} scaleW=${largeur} scaleH=${hauteurImage} pages=1 packed=0`,
    `page id=0 file="${image}"`,
    `chars count=${glyphes.length}`,
  ]
  const car = glyphes.map(
    (g) =>
      `char id=${g.c.codePointAt(0)} x=${g.px} y=${g.py} width=${g.w} height=${g.h} xoffset=${g.x} yoffset=${base + g.y} xadvance=${g.avance} page=0 chnl=15`,
  )
  return `${[...tete, ...car].join('\n')}\n`
}

/** Le fichier de ressources des polices d'une famille. */
export function xmlPolices() {
  const lignesXml = POLICES.map((p) => `        <font id="${p.id}" filename="${p.fichier}.fnt" antialias="true"/>`)
  return [
    '<resources>',
    '    <!-- Écrit par node montre/polices.mjs : chiffres d\'Inter (licence SIL OFL 1.1, montre/LICENCE-INTER.txt). -->',
    '    <fonts>',
    ...lignesXml,
    '    </fonts>',
    '</resources>',
    '',
  ].join('\n')
}

/** Une police prête : rognage, chasse, image et texte. */
export function fabriquerPolice(rendus, { taille, poids, image }) {
  const prets = chasseFixe(rendus.map(rogner), Math.max(1, Math.round(taille * ESPACE)))
  const { base, hauteur } = lignes(prets)
  const paquet = empaqueter(prets)
  const rgba = imageRgba(paquet.glyphes, paquet.largeur, paquet.hauteur)
  return {
    png: png(paquet.largeur, paquet.hauteur, rgba),
    fnt: texteFnt({ taille, poids, base, hauteur, largeur: paquet.largeur, hauteurImage: paquet.hauteur, image, glyphes: paquet.glyphes }),
    base,
    hauteur,
  }
}

// ---------- rendu par Chrome ----------

/** Chrome du poste, aux emplacements ordinaires de Windows ; null s'il manque. */
function trouverChrome() {
  return (
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    ].find((f) => existsSync(f)) ?? null
  )
}

/** La page qui rend chaque caractère de chaque demande dans un canevas et écrit le résultat en JSON dans la page. */
function pageDeRendu(demandes) {
  const poids = [...new Set(demandes.map((d) => d.poids))]
  const faces = poids.map((p) => {
    const b64 = readFileSync(join(INTER, 'files', `inter-latin-${p}-normal.woff2`)).toString('base64')
    return `new FontFace('InterMontre', 'url(data:font/woff2;base64,${b64})', { weight: '${p}' })`
  })
  return `<!doctype html><meta charset="utf-8"><pre id="r">attente</pre><script>
(async () => {
  try {
    for (const f of [${faces.join(',')}]) { document.fonts.add(f); await f.load(); }
    const demandes = ${JSON.stringify(demandes)};
    const sortie = [];
    for (const d of demandes) {
      const cote = Math.ceil(d.taille * 2);
      const c = document.createElement('canvas');
      c.width = cote; c.height = cote;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const x0 = Math.round(d.taille * 0.4), y0 = Math.round(d.taille * 1.3);
      const glyphes = [];
      for (const car of d.caracteres) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cote, cote);
        ctx.setTransform(d.compression, 0, 0, 1, 0, 0);
        ctx.font = d.poids + ' ' + d.taille + 'px InterMontre';
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(car, x0 / d.compression, y0);
        const avance = ctx.measureText(car).width * d.compression;
        const px = ctx.getImageData(0, 0, cote, cote).data;
        let a = '';
        for (let k = 3; k < px.length; k += 4) a += String.fromCharCode(px[k]);
        glyphes.push({ c: car, avance, x: -x0, y: -y0, w: cote, h: cote, a: btoa(a) });
      }
      sortie.push({ cle: d.cle, glyphes });
    }
    document.getElementById('r').textContent = JSON.stringify(sortie);
  } catch (e) { document.getElementById('r').textContent = 'ERREUR ' + e; }
})();
</script>`
}

/** Le texte d'un élément relevé par --dump-dom, entités remises. */
export function texteDuDom(dom, id = 'r') {
  const m = new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`).exec(String(dom))
  if (!m) return null
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
}

/**
 * Ouvre une page dans un Chrome sans fenêtre (`--dump-dom`, profil jetable) et rend le JSON qu'elle écrit dans son
 * élément `r` ; `quoi` nomme ce qu'elle rend, pour les messages d'erreur. Sert aussi à `montre/logos.mjs`.
 */
export function pageParChrome(html, quoi) {
  const chrome = trouverChrome()
  if (!chrome) throw new Error(`Chrome introuvable : il rend ${quoi}.`)
  const dossier = mkdtempSync(join(tmpdir(), 'montre-rendu-'))
  try {
    const page = join(dossier, 'rendu.html')
    writeFileSync(page, html, 'utf8')
    const r = spawnSync(
      chrome,
      ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(dossier, 'profil')}`, '--virtual-time-budget=20000', '--dump-dom', pathToFileURL(page).href],
      { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 120000, windowsHide: true },
    )
    const texte = texteDuDom(r.stdout ?? '')
    if (!texte || !texte.startsWith('[')) throw new Error(`rendu raté : ${texte ?? (r.stderr || 'aucune sortie').slice(0, 400)}`)
    return JSON.parse(texte)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
}

/** Une couverture rendue en base64 (un octet par pixel), en octets. */
export function octetsDeBase64(texte) {
  return Uint8Array.from(Buffer.from(texte, 'base64').toString('latin1'), (ch) => ch.charCodeAt(0))
}

function rendre(demandes) {
  return pageParChrome(pageDeRendu(demandes), 'les caractères').map(({ cle, glyphes }) => ({
    cle,
    glyphes: glyphes.map((g) => ({ ...g, a: octetsDeBase64(g.a) })),
  }))
}

function principal() {
  const demandes = []
  for (const [famille, t] of Object.entries(TAILLES)) {
    for (const p of POLICES) {
      demandes.push({ cle: `${famille}/${p.fichier}`, taille: t[p.taille], poids: p.poids, compression: p.compression, caracteres: CARACTERES })
    }
  }
  const rendus = new Map(rendre(demandes).map((r) => [r.cle, r.glyphes]))
  for (const [famille, t] of Object.entries(TAILLES)) {
    const dossier = join(MONTRE, `resources-${famille}`, 'fonts')
    mkdirSync(dossier, { recursive: true })
    for (const p of POLICES) {
      const police = fabriquerPolice(rendus.get(`${famille}/${p.fichier}`), { taille: t[p.taille], poids: p.poids, image: `${p.fichier}.png` })
      writeFileSync(join(dossier, `${p.fichier}.png`), police.png)
      writeFileSync(join(dossier, `${p.fichier}.fnt`), police.fnt, 'utf8')
      console.log(`${famille} ${p.fichier} : corps ${t[p.taille]}, base ${police.base}, hauteur ${police.hauteur}`)
    }
    writeFileSync(join(dossier, 'polices.xml'), xmlPolices(), 'utf8')
  }
  copyFileSync(join(INTER, 'LICENSE'), join(MONTRE, 'LICENCE-INTER.txt'))
  console.log('Licence recopiée : montre/LICENCE-INTER.txt')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    principal()
  } catch (e) {
    console.log(`Échec : ${e?.message ?? e}`)
    process.exitCode = 1
  }
}
