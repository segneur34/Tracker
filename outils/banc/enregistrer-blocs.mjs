// Banc de test : séance repliée et blocs de la page Enregistrer rangés à la main (lots 359 et 360).
// Usage : node enregistrer-blocs.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, serveur de développement (la page importe `/src/...` : ceinture d'exemple jointe à un
// fractionné, ce que le navigateur ne propose pas), à 390 × 844 au doigt, environ 1 min. Le script vérifie :
//  1. la séance à lancer : repliée (nom, répétitions, durée), ouverte par sa ligne, ouverte de force tant qu'elle n'est pas
//     valable, « Garder cette séance » et la note seulement ouverte ;
//  2. pendant un fractionné avec FC : l'ordre de départ, l'anneau de 216 px, les boutons de 50 et 40 px et leur zone au doigt ;
//  3. ce qui n'ouvre pas le mode « ranger » : défiler, un toucher, tenir la carte, tenir « Arrêter » ;
//  4. un appui long hors des boutons l'ouvre, sans mettre en pause, noter ni arrêter ; la poignée déplace un bloc,
//     « Monter » et « Descendre » aussi ; « Terminé », Échap et le retour d'Android le ferment ;
//  5. la carte et le compteur sont les mêmes nœuds avant et après, les positions continuent ; le cœur se voit sans défiler ;
//  6. téléphone tourné, l'ordre de départ ; après un rechargement, l'ordre rangé, une valeur abîmée relue sans casse.
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';
import { DEPLIER_SEANCE_A_LANCER } from './lib/seances.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node enregistrer-blocs.mjs <port> [<dossier des captures>]');
  process.exit(1);
}
const { send, evaluate, go, wait, waitFor, blockNetwork, shoot, clickText, check, finish } = await connect({ port, shotDir });
await blockNetwork(BLOCKED_URLS);
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true });
// Le défilement au doigt et la carte sont émulés par le navigateur : de vrais appuis, pas des événements fabriqués.
const touch = (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const hold = async ({ x, y }, ms) => {
  await touch('touchStart', x, y);
  await wait(ms);
  await touch('touchEnd');
  await wait(400);
};
/** Milieu d'un élément (`js` : son expression dans la page), amené à l'écran. */
const middle = (js) => evaluate(`(() => { const e = ${js}; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const buttonNamed = (text, not = '.ivl') => `[...document.querySelectorAll('.rec-blocks button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}) && !b.closest(${JSON.stringify(not)}))`;
const key = async (name, code, extra = {}) => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, ...extra });
  await wait(250);
};

// --- 1. Séance à lancer ---
await go('/enregistrer', 6000);
await waitFor(`Boolean(document.querySelector('.ui-segmented button'))`, { timeout: 15000 });
await clickText('Entraînement');
await waitFor(`Boolean(document.querySelector('.ivl-fold'))`, { timeout: 4000 });
const fold = () => evaluate(`(() => { const b = document.querySelector('.ivl-fold'); return { ouvert: b.getAttribute('aria-expanded'), fige: b.disabled, texte: b.innerText.replace(/\\n+/g, ' / '),
  blocs: document.querySelectorAll('.ivl .ivl-block').length, garder: [...document.querySelectorAll('.ivl button')].some((x) => x.textContent === 'Garder cette séance'), note: Boolean(document.querySelector('.ivl .ivl-note')) }; })()`);
const shut = await fold();
check('séance repliée : répétitions et durée, ni blocs, ni « Garder », ni note', shut.ouvert === 'false' && /^Séance à lancer \/ 10 × 1 min \/ repos 1 min · 19 min en tout$/.test(shut.texte)
  && shut.blocs === 0 && !shut.garder && !shut.note, JSON.stringify(shut));
await evaluate(`[...document.querySelectorAll('.ivl-preset__pick')].find((b) => b.firstChild.textContent === '20 × 30-30')?.click()`);
await wait(200);
check('séance gardée choisie : son nom, encore repliée', (await fold()).texte === '20 × 30-30 / 20 × 30 s / repos 30 s · 19 min 30 en tout' && (await fold()).ouvert === 'false', (await fold()).texte);
await shoot('blocs-seance-repliee');
await evaluate(DEPLIER_SEANCE_A_LANCER);
await wait(200);
const opened = await fold();
check('ouverte : blocs, « Garder » et note', opened.ouvert === 'true' && opened.blocs === 1 && opened.garder && opened.note, JSON.stringify(opened));
const setWork = (s) => evaluate(`(() => { const i = document.querySelector('.ivl select[aria-label="Travail, secondes"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(i, '${s}'); i.dispatchEvent(new Event('change', { bubbles: true })); return i.value; })()`);
await setWork(0);
await wait(200);
const wrong = await fold();
check('séance non valable : ouverte et le reste', wrong.ouvert === 'true' && wrong.fige && wrong.blocs === 1 && /À compléter/.test(wrong.texte), JSON.stringify(wrong));
await setWork(30);
await wait(200);

// --- 2. Fractionné en cours, avec la FC d'exemple ---
const start = () => evaluate(`(async () => {
  const [rec, belt, loc, act, timer] = await Promise.all(['hooks/useRecorder', 'platform/heartRate', 'platform/location', 'core/activities', 'hooks/useIntervalTimer'].map((m) => import('/src/' + m + '.ts')));
  const t0 = Date.now();
  const fixes = Array.from({ length: 600 }, (_, k) => ({ lat: 43.7, lon: 3.85 + k * 0.00004, timeMs: t0 + k * 1000, altitudeM: 10, accuracyM: 4, speedMs: 3.2 }));
  await rec.startRecording(act.baseActivity('run-intervals'), loc.createReplaySource(fixes, 1), { heartRate: belt.EXAMPLE_BELT });
  timer.startIntervals({ reps: 5, workS: 30, restS: 60 }, 'fractionne');
  return 'ok';
})()`);
console.log('enregistrement :', await start());
await waitFor(`Boolean(document.querySelector('.rec-bpm__value')) && Boolean(document.querySelector('.ivl-ring__reps')) && Boolean(document.querySelector('.leaflet-container'))`, { timeout: 10000 });
const order = () => evaluate(`[...document.querySelectorAll('.rec-block')].filter((b) => b.childElementCount > 0).map((b) => b.dataset.bloc).join(' ')`);
const START = 'commandes trace compteur carte coeur encours gps';
/** Blocs qui se rangent ici, sans ceux qui dépendent du téléphone ou du navigateur (« Note » et sa rangée, l'état). */
const seen = async () => (await order()).split(' ').filter((b) => !['note', 'etat', 'alertes'].includes(b)).join(' ');
check('ordre de départ', (await seen()) === START, await order());
const sizes = await evaluate(`(() => { const h = (b) => b && Math.round(b.getBoundingClientRect().height); const all = [...document.querySelectorAll('.rec-blocks button')];
  const named = (t, inCounter) => all.find((b) => b.textContent.trim().startsWith(t) && Boolean(b.closest('.ivl')) === inCounter);
  const zone = (b) => { const s = getComputedStyle(b, '::after'); return Math.round(b.clientHeight - parseFloat(s.top) - parseFloat(s.bottom)); };
  return { anneau: h(document.querySelector('.ivl-ring__dial')), pause: h(named('Pause', false)), arret: h(named('Arrêter', false)), note: h(named('Note', false)),
    timer: ['Pause', 'Passer', 'Arrêter'].map((t) => h(named(t, true))), zones: ['Pause', 'Passer', 'Arrêter'].map((t) => zone(named(t, true))),
    rond: h(document.querySelector('.shell-record')) }; })()`);
check('anneau 216, grands boutons 50, ceux du compteur 40 avec 44 au doigt, rond du bas inchangé', JSON.stringify(sizes)
  === JSON.stringify({ anneau: 216, pause: 50, arret: 50, note: 50, timer: [40, 40, 40], zones: [44, 44, 44], rond: 58 }), JSON.stringify(sizes));
check('phrase du sous-titre retirée pendant l\'enregistrement', !(await evaluate(`Boolean(document.querySelector('.ui-page-header__subtitle'))`)));
/** Bas d'un élément dans la page non défilée, en pixels ; la barre du bas commence à `barre`. */
const bottoms = () => evaluate(`(() => { const b = (s) => Math.round(document.querySelector(s).getBoundingClientRect().bottom + scrollY); return { compteur: b('.ivl'), coeur: b('.rec-heart'), barre: Math.round(document.querySelector('.shell-tabbar').getBoundingClientRect().top) }; })()`);
const before = await bottoms();
console.log('ordre de départ :', JSON.stringify(before));
await shoot('blocs-depart');
await evaluate(`window.__noeuds = [document.querySelector('.leaflet-container'), document.querySelector('.ivl'), document.querySelector('.rec-map')]; 'ok'`);
const sameNodes = () => evaluate(`JSON.stringify([document.querySelector('.leaflet-container'), document.querySelector('.ivl'), document.querySelector('.rec-map')].map((n, i) => n === window.__noeuds[i]))`);
const points = () => evaluate(`Number([...document.querySelectorAll('.rec-stat')].find((s) => s.firstElementChild.textContent === 'Points')?.lastElementChild.textContent)`);
const mapWidth = await evaluate(`document.querySelector('.leaflet-container').clientWidth`);
/** Rien n'a été mis en pause, arrêté ni noté. */
const undisturbed = () => evaluate(`Boolean(${buttonNamed('Pause')}) && Boolean(document.querySelector('.rec-block[data-bloc="commandes"] .ui-btn--danger')) && !/posée/.test(document.body.innerText)
  && !document.querySelector('.ivl-ring--paused') && Boolean(document.querySelector('.ivl-ring'))`);
const arranging = () => evaluate(`Boolean(document.querySelector('.arrange'))`);

// --- 3. Ce qui n'ouvre pas le mode « ranger » ---
const heading = `[...document.querySelectorAll('.ui-card__title')].find((t) => t.textContent.trim() === 'En cours')`;
const ONE_ROW = await middle(heading);
await hold(ONE_ROW, 150);
check('un simple toucher : rien', !(await arranging()));
const y0 = await evaluate(`(scrollTo(0, 0), scrollY)`);
await wait(200);
const reps = await evaluate(`(() => { const r = document.querySelector('.ivl-ring__reps').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
await touch('touchStart', reps.x, reps.y);
for (let i = 1; i <= 12; i++) { await touch('touchMove', reps.x, reps.y - i * 20); await wait(16); }
await wait(700);
const scrolled = await evaluate(`scrollY`);
await touch('touchEnd');
await wait(400);
check('défiler, doigt gardé posé : la page défile, rien ne s\'ouvre', scrolled > y0 + 100 && !(await arranging()), `${y0} puis ${scrolled}`);
await hold(await middle(`document.querySelector('.leaflet-container')`), 900);
check('tenir la carte : rien', !(await arranging()));
const stopAt = await middle(buttonNamed('Arrêter'));
await touch('touchStart', stopAt.x, stopAt.y);
await wait(900);
const dial = await evaluate(`Boolean(document.querySelector('.hold-dial, [class*="hold-dial"]'))`);
await touch('touchEnd');
await wait(400);
check('« Arrêter » tenu 0,9 s : son cadran, ni rangement ni arrêt', dial && !(await arranging()) && (await undisturbed()), String(dial));

// --- 4. Ranger ---
const pointsBefore = await points();
await evaluate(`scrollTo(0, 0)`);
await hold(await evaluate(`(() => { const r = document.querySelector('.ivl-ring__reps').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`), 700);
check('appui long sur le compteur : mode « ranger », rien d\'autre', (await arranging()) && (await evaluate(`document.querySelector('.arrange__head h1').textContent`)) === 'Ranger la page', String(await arranging()));
const rows = () => evaluate(`[...document.querySelectorAll('.arrange__row')].map((r) => r.querySelector('.arrange__text').firstChild.textContent).join(' | ')`);
console.log('lignes :', await rows());
const fits = await evaluate(`(() => { const l = [...document.querySelectorAll('.arrange__row')].at(-1).getBoundingClientRect(); return { bas: Math.round(l.bottom), barre: Math.round(document.querySelector('.shell-tabbar').getBoundingClientRect().top), large: document.documentElement.scrollWidth <= innerWidth }; })()`);
check('toutes les lignes sur un écran, sans débordement', fits.bas <= fits.barre && fits.large, JSON.stringify(fits));
await shoot('blocs-ranger');
/** Fait glisser la poignée d'une ligne jusqu'à la hauteur d'une autre. */
const dragRow = async (name, onto, shot) => {
  const spot = (n) => evaluate(`(() => { const row = [...document.querySelectorAll('.arrange__row')].find((r) => r.querySelector('.arrange__text').firstChild.textContent === ${JSON.stringify(n)}); const r = row.querySelector('.arrange__handle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const from = await spot(name);
  const to = await spot(onto);
  await touch('touchStart', from.x, from.y);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', from.x, from.y + ((to.y - from.y) * i) / 10); await wait(20); }
  await wait(250);
  if (shot) await shoot(shot);
  await touch('touchEnd');
  await wait(250);
};
await dragRow('Compteur', 'Pause et Arrêter', 'blocs-glisse');
await dragRow('Cœur', 'Pause et Arrêter');
check('poignée : Compteur puis Cœur en tête', (await rows()).startsWith('Compteur | Cœur | Pause et Arrêter |'), await rows());
const stepRow = (label) => evaluate(`(() => { const b = document.querySelector('.arrange__step[aria-label=${JSON.stringify(label)}]'); if (!b) return 'absent'; if (b.disabled) return 'désactivé'; b.focus(); b.click(); return 'ok'; })()`);
await stepRow('Descendre : Compteur');
await wait(200);
const down = await rows();
const focus = await evaluate(`document.activeElement.getAttribute('aria-label')`);
await stepRow('Monter : Compteur');
await wait(200);
check('« Descendre » puis « Monter », le clavier reste sur la ligne', down.startsWith('Cœur | Compteur |') && focus === 'Descendre : Compteur' && (await rows()).startsWith('Compteur | Cœur |')
  && (await stepRow('Monter : Compteur')) === 'désactivé', `${down} ; ${focus}`);
check('compteur et enregistrement continuent pendant le rangement', (await points()) > pointsBefore, `${pointsBefore} puis ${await points()} points`);
console.log('Terminé :', await clickText('Terminé'));
await wait(500);

// --- 5. Page rendue ---
check('« Terminé » : la page, dans son nouvel ordre', !(await arranging()) && (await seen()) === 'compteur coeur commandes trace carte encours gps', await order());
check('carte et compteur jamais remontés, carte à la même largeur', (await sameNodes()) === '[true,true,true]' && (await evaluate(`document.querySelector('.leaflet-container').clientWidth`)) === mapWidth, await sameNodes());
check('ni pause, ni arrêt, ni note', await undisturbed());
const after = await bottoms();
console.log('compteur et cœur en tête :', JSON.stringify(after));
check('le cœur se voit sans défiler', after.coeur <= after.barre && before.coeur > before.barre, `${before.coeur} puis ${after.coeur}, barre à ${after.barre}`);
await shoot('blocs-ranges');
// Au clavier : le bouton caché paraît quand on y arrive, Entrée l'ouvre, Échap le ferme ; le retour d'Android aussi.
await evaluate(`document.querySelector('.rec-page > .ui-spoken').focus()`);
await key('Enter', 13, { text: '\r' });
const byKey = await arranging();
await key('Escape', 27);
check('clavier : « Ranger la page », puis Échap', byKey && !(await arranging()));
await evaluate(`document.querySelector('.rec-page > .ui-spoken').click()`);
await wait(200);
const forBack = await arranging();
const outcome = await evaluate(`window.trackerBack()`);
await wait(200);
check('retour d\'Android : ferme le rangement, garde la page', forBack && outcome === 'layer' && !(await arranging()) && (await evaluate(`location.pathname`)) === '/enregistrer', outcome);

// --- 6. Alertes, téléphone tourné, rechargement ---
// Le message de pause suit la ligne d'état : au-dessus des boutons, il les ferait glisser sous le doigt.
const tops = () => evaluate(`JSON.stringify(['compteur', 'coeur', 'commandes'].map((id) => Math.round(document.querySelector('.rec-block[data-bloc="' + id + '"]').getBoundingClientRect().top)))`);
const beforePause = await tops();
await clickText('Pause', '.rec-block[data-bloc="commandes"] button');
await wait(400);
check('en pause : message sous la ligne d\'état, boutons et blocs du dessus immobiles', (await tops()) === beforePause
  && await evaluate(`Boolean([...document.querySelectorAll('.rec-block[data-bloc="gps"] .ui-alert, .rec-block[data-bloc="etat"] .ui-alert')].find((x) => x.textContent.startsWith('En pause')))`), `${beforePause} puis ${await tops()}`);
await clickText('Reprendre', '.rec-block[data-bloc="commandes"] button');
await wait(300);
await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await wait(600);
check('téléphone tourné : ordre de départ, pas de rangement', (await seen()) === 'commandes trace compteur carte chiffres coeur encours gps' && !(await evaluate(`Boolean(document.querySelector('.rec-page > .ui-spoken'))`)), await order());
await shoot('blocs-tourne');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
await wait(600);
check('redressé : l\'ordre rangé, mêmes nœuds', (await seen()).startsWith('compteur coeur') && (await sameNodes()) === '[true,true,true]', `${await order()} ${await sameNodes()}`);
const end = await middle(buttonNamed('Arrêter'));
await hold(end, 2300);
check('« Arrêter » tenu 2 s : arrête toujours', Boolean(await waitFor(`!document.querySelector('.rec-bpm') && !document.querySelector('.ivl-ring')`, { timeout: 8000 })));
await go('/enregistrer', 5000);
await start();
await waitFor(`Boolean(document.querySelector('.rec-heart'))`, { timeout: 8000 });
check('rechargé : l\'ordre est retenu', (await seen()).startsWith('compteur coeur commandes'), await order());
await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('tracker.sections')); s['recording-order'] = { blocs: ['meteo', 'coeur', 'coeur', 4] }; localStorage.setItem('tracker.sections', JSON.stringify(s)); return 'ok'; })()`);
await go('/enregistrer', 5000);
check('ordre abîmé : la page s\'ouvre', await evaluate(`Boolean(document.querySelector('.rec-page h1'))`));
await finish();
