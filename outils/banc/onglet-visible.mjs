// Banc de test : un onglet ouvert par la barre s'amène à l'écran (lot 382).
// Usage : node onglet-visible.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau (IGN, Overpass, tuiles bloqués). Le script importe une wing, une course et une
// session de surf, puis, à 1400×900, à 390×844 et sur téléphone tourné (844×390) :
//  1. chaque onglet de la barre ouvert depuis le haut de la page : son panneau est à l'écran ;
//  2. le refermer, « avancé » replié ou déplié, « tout ouvrir » : la page ne défile pas ;
//  3. deux onglets touchés coup sur coup : le dernier est à l'écran ; ouvert puis refermé aussitôt : rien ne bouge ;
//  4. sur une fenêtre très haute, un panneau déjà à l'écran ne fait rien défiler.
import { BLOCKED_URLS, connect } from './lib/cdp.mjs';
import { courseEnCote, traceDroite } from './lib/traces.mjs';

const [port, shotDir] = process.argv.slice(2);
if (!port) {
  console.error('Usage : node onglet-visible.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

const { send, evaluate, go, settle, waitFor, wait, blockNetwork, importGpx, records, shoot, check, finish, logs } = await connect({ port, width: 1400, height: 900, shotDir });
await blockNetwork(BLOCKED_URLS);

const DEBUT = Date.UTC(2026, 9, 5, 13, 0, 0);
const SESSIONS = [
  { page: 'voile', start: DEBUT, gpx: traceDroite({ debutMs: DEBUT, secondes: 1200, vitesse: 7 }) },
  { page: 'course', start: DEBUT + 86400e3, gpx: courseEnCote({ debutMs: DEBUT + 86400e3, metres: 4000, vitesse: 3.3 }) },
  { page: 'surf', start: DEBUT + 2 * 86400e3, gpx: traceDroite({ debutMs: DEBUT + 2 * 86400e3, secondes: 900, vitesse: 1.5, type: 'surf' }) },
];
const paths = {};
for (const s of SESSIONS) {
  await go(`/${s.page}`, 3000);
  await importGpx(s.gpx, `${s.page}.gpx`);
  const rec = await waitFor(async () => (await records())?.find((r) => Math.abs((r.summary?.startMs ?? 0) - s.start) < 2000), { timeout: 7000, label: `fiche ${s.page}` });
  await settle({ max: 2000 });
  paths[s.page] = `/${s.page}/analyse?session=${encodeURIComponent(rec?.gpx ?? '')}`;
}

/** Toucher d'un ou plusieurs boutons de la barre dans le même instant. */
const touch = (...selectors) => evaluate(`(() => { for (const s of ${JSON.stringify(selectors)}) document.querySelector(s)?.click(); return true; })()`);
const tabButton = (key) => `.an-carte-col .an-tabs [data-tab="${key}"]`;
const ADVANCED = '.an-tabs-advanced-toggle';
const tabKeys = () => evaluate(`[...document.querySelectorAll('.an-carte-col .an-tabs [data-tab]')].map((t) => t.dataset.tab)`);
const isOpen = (key) => evaluate(`document.querySelector('${tabButton(key)}')?.getAttribute('aria-pressed') === 'true'`);
const scrollY = () => evaluate(`Math.round(window.scrollY)`);
/** Le temps d'un défilement en douceur. */
const pause = () => wait(900);
const top = async () => { await evaluate(`window.scrollTo({ top: 0, behavior: 'instant' }); true`); await wait(200); };
/** Haut du panneau de l'onglet, et la fenêtre libre : sous ce qui colle en haut, au-dessus de la barre du bas. */
const place = (key) => evaluate(`(() => {
  const p = document.getElementById('an-onglet-${key}');
  if (!p) return null;
  const save = document.querySelector('.ui-savebar--dirty')?.offsetHeight ?? 0;
  const bar = document.querySelector('.shell-tabbar')?.getBoundingClientRect();
  const bottom = bar && bar.width > bar.height ? Math.max(0, innerHeight - bar.top) : 0;
  return { top: Math.round(p.getBoundingClientRect().top), min: Math.round((parseFloat(getComputedStyle(p).scrollMarginTop) || 0) + save), max: innerHeight - bottom };
})()`);
/** Le haut du panneau et une ligne paraissent (un panneau court en fin de page ne monte pas jusqu'en haut). */
const onScreen = (p) => p !== null && p.top >= p.min - 2 && p.top <= p.max - 40;

/** « général » ouvert seul et « avancé » déplié, page en haut. */
const reset = async () => {
  if (await evaluate(`Boolean(document.querySelector('.an-carte-col .an-tabs-close-all:not(.an-tabs-open-all)'))`)) await touch('.an-carte-col .an-tabs-close-all');
  else {
    for (const key of await tabKeys()) if (await isOpen(key)) await touch(tabButton(key));
  }
  await wait(200);
  if (!(await evaluate(`document.querySelector('${ADVANCED}')?.getAttribute('aria-expanded') === 'true'`))) await touch(ADVANCED);
  await wait(200);
  if (await isOpen('general')) await touch(tabButton('general'));
  await wait(200);
  await touch(tabButton('general'));
  await pause();
  await top();
};

const SCREENS = [
  { name: '1400×900', metrics: { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false }, touch: false },
  { name: '390×844', metrics: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, touch: true },
  { name: 'tourné 844×390', metrics: { width: 844, height: 390, deviceScaleFactor: 2, mobile: true }, touch: true },
];

for (const screen of SCREENS) {
  await send('Emulation.setDeviceMetricsOverride', screen.metrics);
  await send('Emulation.setTouchEmulationEnabled', { enabled: screen.touch });
  for (const s of SESSIONS) {
    const where = `${screen.name}, ${s.page}`;
    await go(paths[s.page], 6000);
    // Téléphone tourné : la carte s'ouvre en plein écran à la rotation.
    await evaluate(`document.querySelector('.an-map-overlay [aria-label="Fermer"]')?.click(); true`);
    await reset();
    const keys = await tabKeys();
    check(`${where} : la barre a ses onglets`, keys.length > 3, keys.join(', '));

    for (const key of keys.filter((k) => k !== 'general')) {
      await top();
      await touch(tabButton(key));
      await pause();
      const p = await place(key);
      check(`${where} : « ${key} » ouvert, son panneau est à l'écran`, onScreen(p), `${JSON.stringify(p)} scrollY ${await scrollY()}`);
      await top();
      await touch(tabButton(key));
      await pause();
      check(`${where} : « ${key} » refermé, la page ne bouge pas`, (await scrollY()) === 0, await scrollY());
    }

    const last = keys[keys.length - 1];
    const other = keys[keys.length - 2];
    await reset();
    await touch(tabButton(other), tabButton(last));
    await pause();
    check(`${where} : deux onglets coup sur coup, le dernier est à l'écran`, onScreen(await place(last)), JSON.stringify(await place(last)));

    await reset();
    await touch(tabButton(last));
    await touch(tabButton(last));
    await pause();
    check(`${where} : ouvert puis refermé aussitôt, la page ne bouge pas`, (await scrollY()) === 0, await scrollY());

    await touch(ADVANCED);
    await pause();
    await touch(ADVANCED);
    await pause();
    check(`${where} : « avancé » replié puis déplié, la page ne bouge pas`, (await scrollY()) === 0, await scrollY());

    await reset();
    await touch('.an-carte-col .an-tabs-open-all');
    await pause();
    check(`${where} : « tout ouvrir », la page ne bouge pas`, (await scrollY()) === 0, await scrollY());
    await shoot(`onglet-visible-${s.page}-${screen.metrics.width}`);
  }
}

await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 6000, deviceScaleFactor: 1, mobile: false });
await go(paths.course, 6000);
await reset();
const [, second] = await tabKeys();
await touch(tabButton(second));
await pause();
check('fenêtre très haute : panneau déjà à l\'écran, la page ne bouge pas', onScreen(await place(second)) && (await scrollY()) === 0, `${second} ${JSON.stringify(await place(second))} scrollY ${await scrollY()}`);

console.log('\n--- console (erreurs, avertissements) ---');
for (const l of logs) console.log(l);
await finish();
