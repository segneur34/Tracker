// Banc de test : la vraie carte des activités du Profil (élément 381), états de la page, téléphone, hors ligne, suppression.
// Usage : node carte-profil-etats.mjs <port> [<dossier des captures>]
// Environ 1 min 50. Suite de `carte-profil.mjs`, dans son propre contexte : sorties, tuiles et contrôles communs dans
// `lib/carte-profil.mjs`. La carte calculée par l'application :
//  4. états de la page à trois largeurs (niveau, répartition, photo, périodes), sombre et économe ;
//  5. téléphone : tout en bas, 150 px, étiquette et mention côte à côte, image à la densité de l'écran ;
//  6. hors ligne : traces seules, non gardées ; au retour du réseau, le fond, sans recharger ;
//  7. une de ses sorties supprimée : sa trace part tout de suite, la carte est refaite après 20 s ; le clic ouvre `/carte`.
import { IMAGE, ouvrirBanc, proche, terminer } from './lib/carte-profil.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node carte-profil-etats.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const b = await ouvrirBanc(port, shotDir);
const { evaluate, waitFor, wait, shoot, check, click, tuiles, pose, accueil, ouvrir, ecran, sessions, carte, calculee, lire, controler, controlerImage } = b;
const doc = await calculee();
check('carte calculée', doc?.debout.files.length === 3, JSON.stringify(doc?.debout));
let m;

// --- 4. États ---
const ETATS = [
  ['repartition', `document.querySelector('.profile-split .profile-fold').click()`],
  ['niveau', `document.querySelector('.profile-level__toggle').click()`],
  ['photo', `document.querySelector('.profile-head__avatar').click()`],
];
for (const [l, h] of [[1360, 900], [1440, 900], [2560, 1440]]) {
  await ecran(l, h);
  await ouvrir();
  const { longueur } = await lire();
  for (const [nom, geste] of ETATS) {
    await evaluate(geste);
    await pose();
    m = await controler(`${l}×${h}, ${nom}`, l, h);
    check(`${l}×${h}, ${nom} : la racine garde sa longueur`, proche(m.longueur, longueur, 2), `${longueur} puis ${m.longueur}`);
    if (l === 1360) await shoot(`carte-profil-${l}x${h}-${nom}`);
    await evaluate(geste);
    await pose();
  }
  for (const [rang, nom] of [[0, 'semaine'], [1, '30-jours'], [4, 'depuis-le-debut']]) {
    await click(`document.querySelectorAll('.profile-periods [role=radio]')[${rang}]`);
    await pose();
    await controler(`${l}×${h}, ${nom}`, l, h);
  }
  await click(`document.querySelectorAll('.profile-periods [role=radio]')[3]`);
}
await ecran(1440, 900);
const reglerTheme = (choice, eco) => evaluate(`localStorage.setItem('tracker.theme', JSON.stringify({ choice: ${JSON.stringify(choice)}, eco: ${eco} }))`);
await reglerTheme('sombre', false);
await ouvrir();
await controler('1440×900, sombre', 1440, 900);
await shoot('carte-profil-1440x900-sombre');
await reglerTheme('sombre', true);
await ouvrir({ image: false });
m = await lire();
check('économe : le bouton bas, jamais la carte', !m.vraie && !m.debout && m.tuile.h < 80 && m.cadres.every((c) => c.b <= m.tuile.y), JSON.stringify(m.tuile));
await shoot('carte-profil-1440x900-econome');
await reglerTheme('clair', false);

// --- 5. Téléphone ---
for (const [l, h] of [[390, 844], [360, 740], [320, 640], [834, 375]]) {
  await ecran(l, h, { doigt: true, densite: 2 });
  await ouvrir();
  m = await lire();
  controlerImage(`téléphone ${l}×${h}`, m);
  check(`téléphone ${l}×${h} : tout en bas, 150 px, rien ne déborde`, m.vraie && !m.debout && proche(m.tuile.h, 150) && !m.deborde && m.cadres.every((c) => c.b <= m.tuile.y), JSON.stringify(m.tuile));
  check(`téléphone ${l}×${h} : étiquette et mention côte à côte`, m.nom.r <= m.mention.x && m.mention.r <= m.tuile.r, JSON.stringify([m.nom, m.mention]));
  check(`téléphone ${l}×${h} : image à la densité de l'écran`, m.image && proche(m.image.h, (m.tuile.h - 2) * 2, 2), JSON.stringify(m.image));
  await evaluate(`scrollTo(0, document.documentElement.scrollHeight)`);
  await shoot(`carte-profil-${l}x${h}`);
}
await ecran(1440, 900);

// --- 6. Hors ligne ---
await ouvrir();
// L'index des images s'écrit 2 s après le dernier changement : après, plus rien ne le remet.
await wait(2500);
await accueil();
await evaluate(`Promise.all(['tracker-vignettes-images', 'tracker-tuiles'].map((c) => caches.delete(c)))`);
tuiles.setMode('panne');
await ouvrir();
m = await lire();
const horsLigne = m.image?.src;
controlerImage('hors ligne', m);
check('hors ligne : les traces se montrent', m.debout && m.cartes > 0, `${m.cartes} dessins`);
await shoot('carte-profil-1440x900-hors-ligne');
tuiles.setMode('normal');
await evaluate(`dispatchEvent(new Event('online'))`);
check('au retour du réseau : redessinée sans recharger', await waitFor(`${IMAGE} && document.querySelector('.outings-tile--map img').src !== ${JSON.stringify(horsLigne)}`, { timeout: 15_000 }));
await pose();
await shoot('carte-profil-1440x900-reseau-revenu');
await wait(2500);
await ouvrir();
m = await lire();
controlerImage('réseau revenu, rouverte', m);
check('et gardée, cette fois', m.cartes === 0);

// --- 7. Sortie supprimée, et le clic ---
const partie = doc.debout.files[0];
await accueil();
await sessions(`for (const name of ${JSON.stringify([partie, partie.replace('.gpx', '.json')])}) await dir.removeEntry(name);`);
await ouvrir();
await waitFor(`window.__cartes > 0`, { timeout: 10_000 });
await pose();
m = await lire();
const ensuite = await carte();
controlerImage('sortie supprimée', m);
check('sortie supprimée : la carte se redessine sans elle, sans calcul', m.debout && m.cartes > 0 && ensuite?.debout.files.includes(partie), JSON.stringify(ensuite?.debout));
const refaite = await waitFor(async () => { const d = await carte(); return d && !d.debout.files.includes(partie) && d; }, { timeout: 60_000, every: 200, label: 'carte refaite' });
check('puis la carte est refaite, avec trois traces', refaite && refaite.debout.files.length === 3, JSON.stringify(refaite?.debout));
await click('.outings-tile');
check('la toucher ouvre la carte des activités', await waitFor(`location.pathname === '/carte' && Boolean(document.querySelector('.outings-map'))`, { timeout: 15_000 }));

await terminer(b);
