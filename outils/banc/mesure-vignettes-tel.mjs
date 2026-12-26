// Mesure (lot 272a) : temps des vignettes à l'ouverture, sur le vrai téléphone, démarrage à froid.
// Usage : node outils/banc/mesure-vignettes-tel.mjs [--famille course | --chemin /itineraires/liste] [--relances 3] [--port 9555]
// `--chemin` : une autre page à vignettes ouverte depuis la page Sport (Itinéraires, activités récentes), par son lien.
// Prérequis : une APK de DÉBOGAGE de Tracker installée (sa WebView est alors inspectable), le téléphone branché
// (`adb devices` : 45LZ6LRSHIDIEUX8, ou `SERIE=<numéro>`), l'écran allumé et déverrouillé. Jamais lancé par un passage du
// banc (`passe.mjs`) : il lui faut le téléphone.
// À chaque relance, le script :
//  1. arrête l'application (`am force-stop`, sans toucher à ses données) et la relance (`am start`) ;
//  2. attend la WebView (`adb forward tcp:<port> localabstract:webview_devtools_remote_<pid>`) et se branche par le
//     protocole DevTools, comme `lib/cdp.mjs` mais sans rien injecter dans la page (la mesure ne doit pas la ralentir) ;
//  3. attend le Profil, touche « Sport », puis la famille choisie (comme l'utilisateur), attend que les vignettes visibles
//     portent une image et que les repères de l'application se calment ;
//  4. relit les repères `performance.mark` « tracker: » (`src/core/launchTiming.ts`), en secondes depuis le début de la page.
// Sortie : un tableau des repères par relance, avec leur médiane, et le temps des vignettes visibles depuis le toucher.
// Ne fait aucune capture d'écran, ne lit aucun nom de session (ni titre de page ni texte de l'écran) : que des heures
// et des nombres. Les repères ne se posent que 60 s après le début de la page : le script touche dans les secondes
// qui suivent le Profil. Le temps d'avant la page (lancement du processus Android) n'y est pas ; il se lit à part par
// `adb shell am start -W` (`TotalTime`), affiché ici.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (nom, defaut) => {
  const at = args.indexOf(nom);
  return at >= 0 ? args[at + 1] : defaut;
};
const FAMILLE = option('--famille', 'course');
const CHEMIN = option('--chemin', `/${FAMILLE}`);
const RELANCES = Number(option('--relances', '3'));
const PORT = Number(option('--port', '9555'));
if (!/^[a-z]+$/.test(FAMILLE) || !Number.isInteger(RELANCES) || RELANCES < 1 || !Number.isInteger(PORT)) {
  console.error('Usage : node mesure-vignettes-tel.mjs [--famille course] [--relances 3] [--port 9555]');
  process.exit(1);
}

const ADB = process.env.ADB ?? join(process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'), 'platform-tools', 'adb.exe');
const SERIE = process.env.SERIE ?? '45LZ6LRSHIDIEUX8';
const PAQUET = 'io.github.segneur.tracker';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const secondes = (ms) => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;
const adb = (...a) => spawnSync(ADB, ['-s', SERIE, ...a], { encoding: 'utf8', windowsHide: true });

if (!(spawnSync(ADB, ['devices'], { encoding: 'utf8', windowsHide: true }).stdout ?? '').split(/\r?\n/).some((l) => l.startsWith(`${SERIE}\tdevice`))) {
  console.error(`Téléphone ${SERIE} introuvable (adb devices) : branché, débogage USB autorisé ?`);
  process.exit(2);
}

/** Connexion minimale au protocole DevTools : rien n'est activé ni injecté, seul `Runtime.evaluate` sert. */
const ouvrir = async (url) => {
  const ws = new WebSocket(url);
  let id = 0;
  const attente = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && attente.has(msg.id)) { attente.get(msg.id)(msg); attente.delete(msg.id); }
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const evaluer = (expression) => new Promise((resolve, reject) => {
    const i = ++id;
    attente.set(i, (msg) => (msg.error || msg.result?.exceptionDetails ? reject(new Error(msg.error?.message ?? msg.result.exceptionDetails.text)) : resolve(msg.result.result.value)));
    ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  return { evaluer, fermer: () => ws.close() };
};

/** Numéro du processus de l'application, `null` tant qu'elle ne tourne pas. */
const pid = () => (adb('shell', 'pidof', PAQUET).stdout ?? '').trim().split(/\s+/)[0] || null;

/** Attend la WebView de l'application relancée et rend l'adresse de sa page. */
const brancher = async (delaiMs) => {
  const debut = Date.now();
  while (Date.now() - debut < delaiMs) {
    const numero = pid();
    if (numero) {
      adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${numero}`);
      try {
        const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      } catch {
        // WebView pas encore prête : on réessaie.
      }
    }
    await pause(100);
  }
  return null;
};

/** Touche « Sport » puis la famille, depuis le Profil ; rend l'heure de la page au premier toucher, `null` si un lien manque. */
const VERS_LISTE = (chemin) => `(async () => {
  const until = async (find, tours) => {
    for (let i = 0; i < tours; i++) {
      const found = find();
      if (found) return found;
      await new Promise((r) => setTimeout(r, 20));
    }
    return null;
  };
  const home = await until(() => document.querySelector('a[href="/accueil"]'), 3000);
  if (!home) return null;
  const at = performance.now();
  home.click();
  const family = await until(() => document.querySelector('main a[href="${chemin}"], .home-families a[href="${chemin}"], a.home-action[href="${chemin}"]'), 1500);
  if (!family) return null;
  family.click();
  return at;
})()`;

/**
 * Attend que chaque vignette visible porte une image (la trace seule compte) et que le dernier repère « image visible »
 * ne bouge plus depuis 3 s ; rend l'heure de la page de la première (`trace`), le nombre de vignettes visibles et
 * `null` au-delà de 30 s.
 */
const ATTENDRE_VIGNETTES = `new Promise((resolve) => {
  const t0 = performance.now();
  let trace = null;
  let derniere = null;
  let depuis = performance.now();
  const tick = () => {
    const now = performance.now();
    const frames = [...document.querySelectorAll('.lib-row__preview')].filter((f) => {
      const r = f.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
    });
    const dessinees = frames.length > 0 && frames.every((f) => f.querySelector('img.lib-row__preview-image, svg'));
    if (trace === null && dessinees) trace = now;
    const marque = performance.getEntriesByName('tracker:vignette-image-visible:dernier').map((e) => e.startTime)[0] ?? null;
    if (marque !== derniere) { derniere = marque; depuis = now; }
    if (trace !== null && derniere !== null && now - depuis > 3000) resolve({ trace, visibles: frames.length });
    else if (now - t0 > 30000) resolve({ trace, visibles: frames.length, delai: true });
    else setTimeout(tick, 50);
  };
  tick();
})`;

const LIRE_REPERES = `(() => {
  const out = {};
  for (const entry of performance.getEntriesByType('mark')) if (entry.name.startsWith('tracker:')) out[entry.name.slice(8)] = entry.startTime;
  return out;
})()`;

const ORDRE = [
  'script', 'dossier-ouvert', 'liste-publiee', 'liste-complete', 'ligne-montee', 'traces-lecture', 'traces-chargees',
  'index-images-lecture', 'index-images-lu', 'vignette-trace', 'vignette-trace:dernier', 'vignette-trace-visible',
  'vignette-trace-visible:dernier', 'vignette-image', 'vignette-image:dernier', 'vignette-image-visible', 'vignette-image-visible:dernier',
];
const mediane = (valeurs) => {
  const mesures = valeurs.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  return mesures.length ? secondes(mesures[Math.floor(mesures.length / 2)]) : '(aucune)';
};

const relances = [];
try {
  for (let k = 0; k < RELANCES; k++) {
    adb('shell', 'am', 'force-stop', PAQUET);
    await pause(1500);
    const demarrage = adb('shell', 'am', 'start', '-W', '-n', `${PAQUET}/.MainActivity`).stdout ?? '';
    const total = /TotalTime:\s*(\d+)/.exec(demarrage)?.[1];
    const adresse = await brancher(30000);
    if (!adresse) {
      console.error('WebView introuvable : APK de débogage installée, application lancée, écran déverrouillé ?');
      process.exit(3);
    }
    const page = await ouvrir(adresse);
    const toucher = await page.evaluer(VERS_LISTE(CHEMIN));
    if (toucher === null) {
      console.error(`Lien « Sport » ou page « ${CHEMIN} » introuvable dans la page (Profil non affiché ?).`);
      page.fermer();
      process.exit(4);
    }
    const vignettes = await page.evaluer(ATTENDRE_VIGNETTES);
    const reperes = await page.evaluer(LIRE_REPERES);
    page.fermer();
    adb('forward', '--remove', `tcp:${PORT}`);
    relances.push({ reperes, toucher, vignettes, total: total === undefined ? null : Number(total) });
    console.log(`relance ${k + 1} : démarrage Android ${total ?? '?'} ms ; toucher à ${secondes(toucher)} ; vignettes visibles ${vignettes.visibles}`
      + `, toutes avec une image (trace comprise) ${vignettes.trace === null ? 'jamais' : `${secondes(vignettes.trace - toucher)} après le toucher`}${vignettes.delai ? ' (délai de 30 s atteint)' : ''}`);
  }
} finally {
  adb('forward', '--remove', `tcp:${PORT}`);
}

console.log(`--- repères, démarrage à froid, page ${CHEMIN} (secondes depuis le début de la page) ---`);
console.log(`${'repère'.padEnd(32)}:`, relances.map((_, k) => `relance ${k + 1}`).join(', '), '; médiane');
for (const nom of ORDRE) {
  const valeurs = relances.map((r) => r.reperes[nom]);
  if (valeurs.every((v) => v === undefined)) continue;
  console.log(`${nom.padEnd(32)}:`, valeurs.map((v) => (v === undefined ? 'absent' : secondes(v))).join(', '), '; médiane', mediane(valeurs));
}
console.log(`${'toucher « Sport »'.padEnd(32)}:`, relances.map((r) => secondes(r.toucher)).join(', '), '; médiane', mediane(relances.map((r) => r.toucher)));
console.log(`${'vignettes visibles, trace'.padEnd(32)}:`, relances.map((r) => (r.vignettes.trace === null ? 'jamais' : secondes(r.vignettes.trace - r.toucher))).join(', '),
  '; médiane', mediane(relances.map((r) => (r.vignettes.trace === null ? null : r.vignettes.trace - r.toucher))), '(depuis le toucher)');
process.exit(0);
