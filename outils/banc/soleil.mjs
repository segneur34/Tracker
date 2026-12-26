// Banc de test : l'heure du coucher du soleil sur Enregistrer et dans Planifier (lot 344).
// Usage : node soleil.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, à verdict, environ 40 s. L'heure de la page est posée par le script (`Date` décalé,
// fuseau Europe/Paris) : le résultat ne dépend pas de l'heure du passage. Jour d'essai : le 20/03/2027 près de
// Montpellier (43,61 ; 3,88), coucher publié à 18:56 (USNO, aa.usno.navy.mil/api/rstt/oneday). Le script :
//  1. Enregistrer à 17 h sans aucune position connue : pas de ligne ;
//  2. une course importée (sa position de départ sert de lieu) : la ligne tout en bas de la page, à 2 min près de l'heure
//     publiée ; absente plus de 3 h 01 avant, présente moins de 3 h avant et juste avant le coucher, absente après ;
//     l'heure qui passe suffit, sans rouvrir la page ; « Démarrer » et « Suivre une trace » à la même place avec et sans
//     elle, page en haut ou défilée jusqu'en bas ; rien pour une muscu ;
//  3. Planifier, itinéraire de 6 km : rien à midi ni une fois le soleil couché, la phrase à 17 h, et à 18 h 40 avec une
//     arrivée après le coucher ;
//  4. enregistrement en cours (rejeu ×1) à 390 px, l'état rangé au-dessus de Pause et Arrêter : la ligne après le dernier
//     bloc, Pause et Arrêter à la même place avec et sans elle ; pas de débordement.
import { connect } from './lib/cdp.mjs';
import { courseEnCote } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node soleil.mjs <port> [<dossier des captures>]');
  process.exit(1);
}
const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, clickText, shoot, check, finish } = await connect({ port, width: 1400, height: 1000, shotDir });

// --- Heure de la page : `Date` décalé, le décalage gardé d'un document au suivant (sessionStorage) ---
const HORLOGE = `(() => {
  const Vraie = Date;
  let ecart = 0;
  try { ecart = Number(sessionStorage.getItem('bancEcart')) || 0; } catch { /* about:blank */ }
  window.Date = class extends Vraie {
    constructor(...a) { if (a.length > 0) super(...a); else super(Vraie.now() + ecart); }
    static now() { return Vraie.now() + ecart; }
  };
  window.__bancHeure = (ms) => {
    ecart = ms - Vraie.now();
    sessionStorage.setItem('bancEcart', String(ecart));
    document.dispatchEvent(new Event('visibilitychange'));
  };
})()`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: HORLOGE });
await send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Paris' });
await blockNetwork();

/** Heure de Paris du 20/03/2027 (heure d'hiver, UTC+1), en minutes depuis minuit. */
const instant = (minutes) => Date.UTC(2027, 2, 20, -1) + minutes * 60_000;
const hm = (h, m) => h * 60 + m;
const poserHeure = async (minutes) => {
  await evaluate(`window.__bancHeure(${instant(minutes)}); 'ok'`);
  await wait(300);
};
const PUBLIE = hm(18, 56);
/** Texte de la ligne du soleil, `null` si elle n'est pas là. */
const ligne = () => evaluate(`document.querySelector('[data-soleil]')?.textContent.trim() || null`);
const attendreLigne = (label) => waitFor(ligne, { timeout: 5000, label });
/** Haut des boutons nommés et hauteur de la page, page en haut puis défilée jusqu'en bas ; « absent » pour un bouton manquant. */
const places = (noms) => evaluate(`(async () => {
  const image = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const lire = () => ${JSON.stringify(noms)}.map((n) => { const b = [...document.querySelectorAll('.rec-page button')].find((x) => x.textContent.trim().startsWith(n)); return n + ' ' + (b ? b.getBoundingClientRect().top.toFixed(1) : 'absent'); }).join(', ');
  scrollTo(0, 0); await image();
  const haut = lire();
  scrollTo(0, document.documentElement.scrollHeight); await image();
  return haut + ' | en bas : ' + lire() + ' | page ' + document.documentElement.scrollHeight;
})()`);
/** Les mêmes places maintenant (avec la ligne) et à l'heure `sans` (où elle n'est plus là), page en haut et tout en bas. */
const immobiles = async (quoi, noms, sans) => {
  const avec = [await ligne(), await places(noms)];
  await poserHeure(sans);
  const apres = [await ligne(), await places(noms)];
  check(`${quoi} : ${noms.join(' et ')} à la même place avec et sans la ligne`,
    avec[0] !== null && apres[0] === null && !avec[1].includes('absent') && avec[1] === apres[1], JSON.stringify({ avec, apres }));
};

// --- 1. Sans position connue ---
await go('/enregistrer', 4000);
await poserHeure(hm(17, 0));
await go('/enregistrer', 4000);
await waitFor(`document.body.innerText.toLowerCase().includes('démarrer')`, { timeout: 5000, label: 'Enregistrer' });
check('sans position connue : pas de ligne', (await ligne()) === null, await ligne());

// --- 2. Lieu de la dernière session ---
await go('/course', 3000);
const T_COURSE = Date.UTC(2027, 2, 10, 9);
console.log('import :', await importGpx(courseEnCote({ debutMs: T_COURSE, metres: 1500, vitesse: 3 }), 'course.gpx'));
await waitFor(async () => (await records()).some((r) => r.summary?.start), { timeout: 8000, label: 'fiche' });
await settle({ max: 2000 });
await go('/enregistrer', 4000);
const texte = await attendreLigne('ligne du soleil');
console.log('ligne :', texte);
const [, h, m] = /^Coucher du soleil : (\d\d):(\d\d)$/.exec(texte ?? '') ?? [];
const montre = hm(Number(h), Number(m));
check('à 17 h : « Coucher du soleil : … », à 2 min de l\'heure publiée (18:56)', Math.abs(montre - PUBLIE) <= 2, texte);
check('tout en bas de la page, après « Démarrer »', await evaluate(`Boolean(document.querySelector('.rec-actions ~ [data-soleil]:last-child'))`));
await shoot('soleil-enregistrer');
await immobiles('au repos, ordinateur', ['Démarrer', 'Suivre une trace'], hm(12, 0));
await poserHeure(hm(17, 0));
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await settle({ max: 1500 });
await shoot('soleil-enregistrer-390');
await immobiles('au repos, 390 px', ['Démarrer', 'Suivre une trace'], hm(19, 30));
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
// L'heure montrée est tronquée à la minute : le coucher tombe dans la minute qui suit.
await poserHeure(montre - 181);
check('plus de 3 h 01 avant : rien', (await ligne()) === null, await ligne());
await poserHeure(montre - 179);
check('moins de 3 h avant : la ligne', (await ligne()) === texte, await ligne());
await poserHeure(montre - 0.1);
check('juste avant le coucher : la ligne', (await ligne()) === texte, await ligne());
await poserHeure(montre + 1.1);
check('soleil couché : rien', (await ligne()) === null, await ligne());
// Instant du coucher à 4 s près, dans la minute montrée : la partie 4 l'encadre sans grand saut d'heure.
let coucher = montre + 1;
for (let pas = 0.5; pas > 0.05; pas /= 2) {
  await poserHeure(coucher - pas);
  if ((await ligne()) === null) coucher -= pas;
}

await poserHeure(hm(17, 0));
await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}'); localStorage.setItem('tracker.sportSettings', JSON.stringify({ ...s, recordActivity: 'muscu' })); return 'ok'; })()`);
await go('/enregistrer', 4000);
await wait(500);
check('muscu, sans GPS : rien', (await ligne()) === null && await evaluate(`![...document.querySelectorAll('.rec-options .ui-eyebrow')].some((e) => e.textContent.trim() === 'Source')`), await ligne());

// --- 3. Planifier ---
await evaluate(`(() => {
  const s = JSON.parse(localStorage.getItem('tracker.sportSettings') ?? '{}');
  localStorage.setItem('tracker.sportSettings', JSON.stringify({ ...s, recordActivity: 'running' }));
  localStorage.setItem('tracker.planning', JSON.stringify({ activityId: 'running' }));
  localStorage.setItem('tracker.sections', JSON.stringify({ planning: { profil: true, trace: true } }));
  return 'ok';
})()`);
await go('/itineraires', 3000);
console.log('itinéraire :', await importGpx(courseEnCote({ debutMs: null, metres: 6000, vitesse: 3 }), 'itineraire.gpx', '.plan-actions input[type=file]'));
const phrase = await attendreLigne('phrase de Planifier');
console.log('phrase, 17 h :', phrase);
check('à 17 h : départ maintenant, arrivée puis coucher', /^Départ maintenant : arrivée vers 17:\d\d, coucher du soleil à 18:5\d$/.test(phrase ?? ''), phrase);
await shoot('soleil-planifier');
await poserHeure(hm(12, 0));
check('à midi : rien', (await ligne()) === null, await ligne());
await poserHeure(hm(18, 40));
check('à 18 h 40 : l\'arrivée après le coucher', /arrivée vers 19:\d\d, coucher du soleil à 18:5\d$/.test((await ligne()) ?? ''), await ligne());
await poserHeure(hm(19, 30));
check('soleil couché : rien', (await ligne()) === null, await ligne());

// --- 4. Pendant l'enregistrement ---
await poserHeure(hm(17, 0));
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
// Page rangée (lot 359) : la ligne d'état au-dessus de Pause et Arrêter.
await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('tracker.sections') ?? '{}');
  s['recording-order'] = { blocs: ['etat', 'commandes', 'note', 'trace', 'compteur', 'balise', 'carte', 'denivele', 'chiffres', 'coeur', 'encours', 'gps'] };
  localStorage.setItem('tracker.sections', JSON.stringify(s)); return 'ok'; })()`);
await go('/enregistrer', 4000);
await evaluate(`[...document.querySelectorAll('.rec-options input[type=radio]')][1]?.click(); 'ok'`);
await wait(300);
console.log('rejeu :', await importGpx(courseEnCote({ debutMs: instant(hm(16, 0)), metres: 1500, vitesse: 3 }), 'rejeu.gpx', '.rec-replay-row input[type=file]'));
await waitFor(`/\\d+ points/.test(document.querySelector('.rec-replay-row')?.textContent ?? '')`, { timeout: 5000, label: 'rejeu chargé' });
// Parti 40 s avant le coucher : un saut d'une minute ou plus serait pris pour un GPS perdu, dont l'alerte déplace les boutons.
await poserHeure(coucher - 40 / 60);
console.log('Démarrer :', await clickText('Démarrer'));
const enCours = await waitFor(`document.querySelector('.rec-status') && (document.querySelector('.rec-blocks ~ [data-soleil]:last-child')?.textContent.trim() || null)`, { timeout: 8000, label: 'ligne en cours' });
check('en cours : la même ligne, après le dernier bloc', enCours === texte, enCours);
const ordre = await evaluate(`[...document.querySelectorAll('.rec-block')].filter((b) => b.childElementCount > 0).map((b) => b.dataset.bloc).join(' ')`);
check('en cours : l\'état rangé au-dessus de Pause et Arrêter', ordre.startsWith('etat commandes'), ordre);
// La carte et les tuiles finissent de se poser : la page ne grandit plus.
await wait(2000);
await shoot('soleil-en-cours-390');
await immobiles('en cours, état au-dessus', ['Pause', 'Arrêter'], coucher + 5 / 60);
check('390 px : pas de débordement', (await evaluate(`document.documentElement.scrollWidth > window.innerWidth`)) === false);

await finish();
