// Banc de test : la vraie carte des activités dans le Profil (élément 381), son calcul et sa place sur ordinateur.
// Usage : node carte-profil.mjs <port> [<dossier des captures>]
// Environ 1 min 20. Sorties, tuiles et contrôles communs dans `lib/carte-profil.mjs` ; la suite (états de la page, téléphone,
// hors ligne, sortie supprimée) dans `carte-profil-etats.mjs`, qui passe en même temps. L'application calcule sa carte
// elle-même, puis :
//  1. rien avant 20 s de calme ; la carte calculée, la page ouverte garde son dessin ; trois traces de familles différentes
//     par cadre, prochain calcul dans 30 jours ;
//  2. page rechargée à 1440 × 900 : la carte debout, à sa place, la mention, aucun GPX lu, une trentaine de tuiles au plus ;
//     rechargée encore : la même image, sans une tuile ni un dessin ;
//  3. fenêtre redimensionnée sans rechargement autour du seuil, puis rechargée de 1100 à 3440 px : largeur de la carte et
//     des colonnes, rien ne déborde ni ne se recouvre, aucune image redessinée tant qu'elle ne fait que maigrir, puis la
//     carte en bas.
import { diag } from './lib/cdp.mjs';
import { IMAGE, ouvrirBanc, terminer } from './lib/carte-profil.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node carte-profil.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const b = await ouvrirBanc(port, shotDir);
const { waitFor, wait, shoot, check, tuiles, ouvrir, ecran, calculee, lire, controler, controlerImage } = b;

// --- 1. Le calcul ---
const avant = await lire();
check('avant le premier calcul : le dessin, en bas', !avant.vraie && !avant.debout && avant.cadres.every((c) => c.b <= avant.tuile.y));
check('la racine a poussé : la suite vérifie qu’elle ne touche aucun cadre', avant.longueur > 500, `${avant.longueur} px`);
await shoot('carte-profil-avant');
const doc = await calculee();
const apres = await lire();
// Les heures de la page elle-même : le script, lui, ne sait pas quand le calme a commencé.
const { calme, lecture, ecrite } = apres.quand;
diag(`calme commencé à ${Math.round(calme)} ms, premier GPX lu à ${Math.round(lecture)} ms, carte écrite à ${Math.round(ecrite)} ms`);
check('aucun GPX lu ni carte écrite avant 20 s de calme, comptées bibliothèque lue', calme > 0 && lecture - calme >= 20_000 && ecrite >= lecture, JSON.stringify(apres.quand));
check('trois traces, une par famille, dans chaque cadre', ['debout', 'couchee'].every((f) => doc?.[f].files.length === 3 && new Set(doc[f].families).size === 3), JSON.stringify(doc));
check('prochain calcul dans 30 jours', doc?.jours > 29.9 && doc.jours <= 30, String(doc?.jours));
console.log(`document : ${(doc?.octets / 1024).toFixed(0)} Ko`);
check('la page ouverte garde son dessin', !apres.vraie);

// --- 2. Ouverture ---
tuiles.reset();
await ouvrir();
let m = await controler('1440×900', 1440, 900);
check('à l’ouverture : aucun GPX lu', m.gpx === 0, String(m.gpx));
check('premier dessin : une trentaine de tuiles au plus, d’un seul zoom', tuiles.stats().distinct > 0 && tuiles.stats().distinct <= 36 && !tuiles.stats().byZoom.includes(','), JSON.stringify(tuiles.stats()));
check('toute la page tient dans l’écran', m.page <= 900, String(m.page));
await shoot('carte-profil-1440x900');
// L'index des images s'écrit 2 s après le dernier changement.
await wait(2500);
tuiles.reset();
await ouvrir();
m = await lire();
controlerImage('rouverte', m);
check('rouverte : l’image gardée, sans une tuile ni un dessin', tuiles.stats().requests === 0 && m.cartes === 0, `${tuiles.stats().requests} tuiles, ${m.cartes} dessins`);

// --- 3. Fenêtre redimensionnée ---
const image = m.image?.src;
for (const l of [1400, 1377, 1366, 1360]) {
  await ecran(l, 900);
  m = await controler(`${l}×900 sans recharger`, l, 900);
  check(`${l}×900 sans recharger : la même image`, m.image?.src === image && m.cartes === 0, `${m.cartes} dessins`);
}
await ecran(1359, 900);
await waitFor(IMAGE, { timeout: 15_000 });
await controler('1359×900 sans recharger', 1359, 900);
await shoot('carte-profil-1359x900');
const CAPTURES = new Set(['1100x800', '1366x768', '1920x1080', '2560x1440', '3440x1440']);
for (const [l, h] of [[1343, 900], [1360, 900], [1366, 768], [1400, 900], [1536, 864], [1920, 1080], [2199, 1200], [2200, 1200], [2560, 1440], [3440, 1440], [1440, 599], [1440, 600], [1100, 800]]) {
  await ecran(l, h);
  await ouvrir();
  await controler(`${l}×${h}`, l, h);
  if (CAPTURES.has(`${l}x${h}`)) await shoot(`carte-profil-${l}x${h}`);
}

await terminer(b);
