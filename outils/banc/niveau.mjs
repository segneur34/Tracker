// Banc de test : la ligne « Niveau » du Profil (lot 230, note de niveau sportif), premier cadre que la racine entoure.
// Usage : node niveau.mjs <port> [<dossier des captures>]
// Sur un profil neuf, sans réseau, environ 3 min. Deux sportifs synthétiques de l'étude (`docs/backlog/230-etude.md`, §6),
// chacun dans un contexte de navigation neuf, importés par la page Course, l'heure de la page fixée à un jeudi midi :
//  - le coureur de 28 ans : 3 courses de 45 min à 15 km/h par semaine depuis 12 semaines, au plat et sans ceinture ;
//    sa forme vient de son meilleur 10 km ramené au plat (le même au plat, 40 min 02, VO2max 52, rang 63 parmi la
//    table Edvardsen (Oslo) depuis le lot 258e, identique à 28 ans dans la table européenne du lot 258f, 39 avec HUNT (lot 258c), 73 avec FRIEND ; lot 263 : sans FC max ni FC de
//    repos, la preuve le dit) : note 78, « Très sportif » (73, « Sportif » avec HUNT ; 80, « Très sportif » avec FRIEND) ; puis le même sans année de naissance : l'invite vers Réglages › Pratiquant ;
//  - la marcheuse de 62 ans : 1 h de marche à 4,8 km/h chaque jour depuis 6 semaines, 3 par semaine avant, sans
//    forme mesurée : note 74 au plafond, « Sportif ».
// Pour chacun, à 390×844, 844×390 et 1400×1000 : le chiffre et le palier de la ligne repliée, sa hauteur, la longueur de
// la racine (`data-longueur`) repliée puis dépliée (elle ne doit pas changer), les parts dépliées (des cartes
// touchables), l'encadré du palier suivant, aucun débordement. À 390×844 et 1400×1000 (lot 258c), chaque part ouverte
// dans sa fenêtre : titre, note et barre, graphe (semaines ou barre de la population), place, pistes ou « Au maximum »,
// aucune phrase de prudence, fenêtre dans l'écran, refermée par ×.
// À 390×844, dépliée puis Profil → Sport → retour au Profil par la barre : la ligne est repliée (lot 263, jamais retenue).
// Avec un dossier, une capture par taille, repliée et dépliée, et une par fenêtre.
import { writeFileSync } from 'node:fs';
import { connect } from './lib/cdp.mjs';

const [port, shotDir] = process.argv.slice(2);
/** `NIVEAU_THEME=sombre` ou `econome` : le même passage dans ce thème (captures à comparer ; relevé inchangé). */
const THEME = ['sombre', 'econome'].includes(process.env.NIVEAU_THEME) ? process.env.NIVEAU_THEME : null;
const SHOT_SUFFIX = THEME ? `-${THEME}` : '';
if (!port) {
  console.error('Usage : node niveau.mjs <port> [<dossier des captures>]');
  process.exit(1);
}

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}${detail ? ` : ${detail}` : ''}`);
};

// --- Historique synthétique : semaines comptées depuis un lundi, 50 semaines avant celle d'aujourd'hui ---
const today = new Date();
const dow = (today.getDay() + 6) % 7;
const mon0 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dow - 50 * 7);
const W = 50;
const dayAt = (w, d = 0, h = 12) => new Date(mon0.getFullYear(), mon0.getMonth(), mon0.getDate() + w * 7 + d, h).getTime();
/** Jeudi midi de la semaine `W` : l'heure de la page. */
const NOW = dayAt(W, 3, 12);
const gpxOf = (t0, minutes, kmh, name) => {
  const step = (kmh / 3.6) * 10;
  const points = [];
  for (let k = 0; k <= minutes * 6; k++) {
    points.push(`<trkpt lat="43.7000000" lon="${(3.8 + (k * step) / 80470).toFixed(7)}"><ele>50</ele><time>${new Date(t0 + k * 10_000).toISOString()}</time></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="banc" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><type>running</type><trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;
};

/** Coureur : lundi, mercredi, vendredi des `weeks` semaines passées, lundi et mercredi de la semaine en cours. */
const runnerFiles = (weeks) => {
  const files = [];
  for (let w = W - weeks; w < W; w++) for (const d of [0, 2, 4]) files.push([`course-s${w}-j${d}.gpx`, gpxOf(dayAt(w, d, 8), 45, 15, `course ${w}.${d}`)]);
  for (const d of [0, 2]) files.push([`course-s${W}-j${d}.gpx`, gpxOf(dayAt(W, d, 8), 45, 15, `course ${W}.${d}`)]);
  return files;
};

/** Marcheuse : 1 h chaque jour des 42 derniers jours (aujourd'hui compris), lundi, mercredi et vendredi des 6 semaines d'avant. */
const walkerFiles = () => {
  const files = [];
  const first = new Date(NOW);
  for (let k = 0; k < 42; k++) {
    const t = new Date(first.getFullYear(), first.getMonth(), first.getDate() - k, 8).getTime();
    files.push([`marche-j${k}.gpx`, gpxOf(t, 60, 4.8, `marche ${k}`)]);
  }
  for (let w = W - 12; w < W - 6; w++) for (const d of [0, 2, 4]) files.push([`marche-s${w}-j${d}.gpx`, gpxOf(dayAt(w, d, 8), 60, 4.8, `marche ${w}.${d}`)]);
  return files;
};

const clockSource = (fakeMs) => `(() => {
  const off = ${fakeMs - Date.now()};
  const R = Date;
  class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } }
  window.Date = D;
})();`;

const SIZES = [
  { name: '390x844', w: 390, h: 844, mobile: true },
  { name: '844x390', w: 844, h: 390, mobile: true },
  { name: '1400x1000', w: 1400, h: 1000, mobile: false },
];

/** Relevé de la ligne et de la racine. */
const MEASURE = `(() => {
  const line = document.querySelector('.profile-level');
  const c = document.querySelector('canvas.profile-root');
  const toggle = line?.querySelector('.profile-level__toggle');
  return {
    note: line?.querySelector('.profile-level__note')?.textContent ?? null,
    palier: line?.querySelector('.profile-level__caption')?.textContent ?? null,
    pas: [...(line?.querySelectorAll('.profile-level__step.is-on') ?? [])].length,
    hauteur: Math.round(line?.getBoundingClientRect().height ?? -1),
    ouvert: toggle?.getAttribute('aria-expanded'),
    longueur: Number(c?.dataset.longueur), niveau: c?.dataset.niveau,
    premier: document.querySelector('.profile-level') === document.querySelector('.welcome-banner')?.nextElementSibling,
    avantPeriode: Boolean(line && document.querySelector('.profile-periods') && (line.compareDocumentPosition(document.querySelector('.profile-periods')) & Node.DOCUMENT_POSITION_FOLLOWING)),
    parts: [...(line?.querySelectorAll('.profile-level__part') ?? [])].map((p) => [
      p.querySelector('.profile-level__part-name')?.textContent, p.querySelector('.profile-level__part-points')?.textContent,
      p.querySelector('.profile-level__weight')?.textContent, p.querySelector('.profile-level__proof')?.textContent,
    ].join(' | ')),
    corps: [...(line?.querySelectorAll('.profile-level__body > .ui-hint') ?? [])].map((p) => p.textContent),
    suivant: line?.querySelector('.profile-level__next')?.textContent ?? null,
    cartes: [...(line?.querySelectorAll('button.profile-level__part') ?? [])].length,
    debordement: document.documentElement.scrollWidth > window.innerWidth,
    colonnes: line?.querySelector('.profile-level__parts') ? getComputedStyle(line.querySelector('.profile-level__parts')).gridTemplateColumns.split(' ').length : 0,
  };
})()`;

/** Relevé de la fenêtre du détail d'une part (lot 258c). */
const DIALOG = `(() => {
  const d = document.querySelector('.ui-dialog.level-detail');
  if (!d) return null;
  const r = d.getBoundingClientRect();
  return {
    titre: d.getAttribute('aria-label'),
    note: d.querySelector('.level-detail__score-num')?.textContent ?? null,
    poids: d.querySelector('.level-detail__weight')?.textContent ?? null,
    barre: Boolean(d.querySelector('svg.level-detail__bar')),
    preuve: d.querySelector('.level-detail__proof')?.textContent ?? null,
    titres: [...d.querySelectorAll('.level-detail__section > .ui-eyebrow, .level-detail__source-head > .ui-eyebrow')].map((e) => e.textContent),
    graphes: [...d.querySelectorAll('.level-chart svg')].map((s) => s.getAttribute('aria-label')),
    populations: d.querySelectorAll('.level-pop__you').length,
    barresSemaine: d.querySelectorAll('.level-week__label').length,
    phrases: [...d.querySelectorAll('.level-detail__phrase')].map((e) => e.textContent),
    references: [...d.querySelectorAll('.level-detail__ref')].map((e) => e.textContent),
    pistes: [...d.querySelectorAll('.level-detail__pistes > li')].map((e) => e.textContent),
    avis: d.querySelector('.level-detail__notice')?.textContent ?? null,
    dedans: r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.top >= 0 && r.bottom <= window.innerHeight + 0.5,
    debordement: d.scrollWidth > d.clientWidth + 1,
  };
})()`;

/** Ouvre chaque part dans sa fenêtre, la relève, la referme par ×. */
const openParts = async (b, size, expected) => {
  const names = await b.evaluate(`[...document.querySelectorAll('button.profile-level__part .profile-level__part-name')].map((e) => e.textContent)`);
  for (const [k, name] of names.entries()) {
    const clicked = await b.click(`document.querySelectorAll('button.profile-level__part')[${k}]`);
    await b.waitFor(`Boolean(document.querySelector('.ui-dialog.level-detail'))`, { timeout: 3000, label: 'fenêtre du détail' });
    await b.settle({ max: 1500, label: 'détail' });
    const d = await b.evaluate(DIALOG);
    if (!d) {
      check(`${size.name} : ${name} s'ouvre dans une fenêtre`, false, String(clicked));
      continue;
    }
    console.log(`  fenêtre « ${d.titre} » : ${d.note} | ${d.poids} | dans l'écran ${d.dedans} | débordement ${d.debordement}`);
    console.log(`    preuve : ${d.preuve}`);
    for (const t of d.titres) console.log(`    titre : ${t}`);
    for (const g of d.graphes) console.log(`    graphe : ${g}`);
    for (const p of d.phrases) console.log(`    place : ${p}`);
    for (const r of d.references) console.log(`    référence : ${r}`);
    for (const p of d.pistes) console.log(`    piste : ${p}`);
    if (d.avis) console.log(`    avis : ${d.avis}`);
    const want = expected.details?.[k] ?? {};
    check(`${size.name} : ${name}, fenêtre titrée, note et barre`, d.titre?.toLowerCase() === name.toLowerCase() && d.barre && d.note !== null, `${d.titre} · ${d.note}`);
    check(`${size.name} : ${name}, fenêtre dans l'écran, sans débordement`, d.dedans && !d.debordement);
    if (want.graphes !== undefined) check(`${size.name} : ${name}, ${want.graphes} graphe(s)`, d.graphes.length === want.graphes, String(d.graphes.length));
    if (want.barresSemaine !== undefined) check(`${size.name} : ${name}, ${want.barresSemaine} semaines`, d.barresSemaine === want.barresSemaine, String(d.barresSemaine));
    if (want.populations !== undefined) check(`${size.name} : ${name}, ${want.populations} barre(s) de la population`, d.populations === want.populations, String(d.populations));
    if (want.pistes !== undefined) check(`${size.name} : ${name}, pistes`, d.pistes.length === want.pistes.length && want.pistes.every((re, j) => re.test(d.pistes[j])), d.pistes.join(' / ') || 'aucune');
    if (want.avis !== undefined) check(`${size.name} : ${name}, avis`, want.avis.test(d.avis ?? ''), d.avis ?? 'aucun');
    if (want.place !== undefined) check(`${size.name} : ${name}, place dans la population`, d.phrases.some((p) => want.place.test(p)), d.phrases.join(' / ') || 'aucune');
    check(`${size.name} : ${name}, aucune phrase de prudence`, !/conseil|médecin/i.test(d.preuve + d.references.join(' ') + (d.avis ?? '')));
    if (shotDir) await capture(b, `niveau-${expected.id}-${size.name}-detail-${k + 1}`, size, true);
    await b.click('.ui-dialog.level-detail .ui-dialog__close');
    await b.waitFor(`!document.querySelector('.ui-dialog.level-detail')`, { timeout: 3000, label: 'fenêtre fermée' });
    check(`${size.name} : ${name}, × referme la fenêtre`, !(await b.evaluate(`Boolean(document.querySelector('.ui-dialog.level-detail'))`)));
  }
};

/** Capture de toute la page en JPEG. */
const capture = async (b, name, size, viewportOnly = false) => {
  // Une fenêtre posée par-dessus se voit à l'écran seul : la page entière la laisserait en haut, la barre au milieu.
  const page = viewportOnly ? size.h : await b.evaluate(`document.querySelector('canvas.profile-root')?.parentElement?.offsetHeight ?? ${size.h}`);
  const shot = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: !viewportOnly, clip: { x: 0, y: 0, width: size.w, height: page, scale: 1 } });
  writeFileSync(`${shotDir}/${name}${SHOT_SUFFIX}.jpg`, Buffer.from(shot.result.data, 'base64'));
};

/** Un sportif : contexte neuf, import, profil du pratiquant, puis les trois tailles. Rend la hauteur repliée à 390 px. */
const scenario = async (label, files, profile, expected) => {
  console.log(`\n--- ${label} ---`);
  const b = await connect({ port, width: 1400, height: 1000, isolated: true });
  await b.go('/course', 5000);
  await b.waitFor(`Boolean(document.querySelector('input[type=file][accept*=".gpx"]'))`, { timeout: 8000, every: 50, label: 'champ de fichier' });
  console.log('import :', await b.evaluate(`(() => {
    const input = document.querySelector('input[type=file][accept*=".gpx"]');
    if (!input) return 'absent';
    const dt = new DataTransfer();
    for (const [name, text] of ${JSON.stringify(files)}) dt.items.add(new File([text], name, { type: 'application/gpx+xml' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return 'ok';
  })()`), `${files.length} fichiers`);
  await b.waitFor(async () => ((await b.records())?.length ?? 0) >= files.length, { timeout: 120000, every: 500, label: 'fiches importées' });
  // `waitFor` rend la main sans erreur à son plafond : un import inachevé, coupé par le rechargement qui suit, ôte
  // les sessions les plus récentes et fausse la note sans rien dire (32 courses sur 38 : 67 au lieu de 80).
  const imported = (await b.records())?.length ?? 0;
  check(`${label} : import complet avant le Profil`, imported >= files.length, `${imported} / ${files.length} fiches`);
  await b.settle({ max: 3000, label: 'import' });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: clockSource(NOW) });
  const setProfile = (p) => b.evaluate(`(() => {
    localStorage.setItem('tracker.runnerProfile', JSON.stringify({ me: ${JSON.stringify(p)} }));
    ${THEME ? `localStorage.setItem('tracker.theme', ${JSON.stringify(JSON.stringify({ choice: 'sombre', eco: THEME === 'econome' }))});` : ''}
    return 'ok';
  })()`);
  await setProfile(profile);

  let collapsed390 = null;
  for (const size of SIZES) {
    await b.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: size.mobile });
    // Toucher émulé au téléphone : pointeur grossier, donc barre du bas, ou rail à gauche une fois tourné.
    await b.send('Emulation.setTouchEmulationEnabled', { enabled: size.mobile, maxTouchPoints: size.mobile ? 5 : 1 });
    await b.go('/', 6000);
    await b.waitFor(`Number(document.querySelector('canvas.profile-root')?.dataset.longueur) > 0`, { timeout: 8000, label: 'racine dessinée' });
    await b.settle({ max: 1500, label: 'racine' });
    const shut = await b.evaluate(MEASURE);
    console.log(`${size.name} repliée : niveau ${shut.note} · ${shut.palier} (${shut.pas} pas de l'échelle) | hauteur ${shut.hauteur} px | racine niveau ${shut.niveau}, longueur ${shut.longueur} px | débordement ${shut.debordement}`);
    if (size.name === '390x844') collapsed390 = shut.hauteur;
    check(`${size.name} : ligne repliée, premier cadre sous l'en-tête, avant la période`, shut.ouvert === 'false' && shut.premier && shut.avantPeriode);
    check(`${size.name} : chiffre et palier`, shut.note === expected.note && shut.palier === expected.palier, `${shut.note} · ${shut.palier}`);
    if (shotDir) await capture(b, `niveau-${expected.id}-${size.name}-repliee`, size);
    await b.click('.profile-level__toggle');
    await b.settle({ max: 1500, label: 'dépliée' });
    // La racine se redessine sur la page allongée : sa longueur ne doit pas bouger.
    await b.waitFor(`document.querySelector('canvas.profile-root')?.dataset.longueur !== undefined`, { timeout: 2000 });
    const open = await b.evaluate(MEASURE);
    console.log(`${size.name} dépliée : hauteur ${open.hauteur} px | longueur ${open.longueur} px | ${open.colonnes} colonne(s) | débordement ${open.debordement}`);
    for (const p of open.parts) console.log(`  ${p}`);
    for (const p of open.corps) console.log(`  « ${p} »`);
    if (open.suivant) console.log(`  palier suivant : « ${open.suivant} »`);
    check(`${size.name} : dépliée`, open.ouvert === 'true' && open.parts.length === expected.parts);
    check(`${size.name} : chaque part est une carte touchable`, open.cartes === expected.parts, String(open.cartes));
    if (expected.next) check(`${size.name} : encadré du palier suivant`, expected.next.test(open.suivant ?? ''), open.suivant ?? 'absent');
    if (expected.proof) check(`${size.name} : preuve de la forme`, open.parts.some((p) => expected.proof.test(p)), open.parts.find((p) => p.includes('VO2max')) ?? 'absente');
    check(`${size.name} : longueur de la racine identique repliée et dépliée`, shut.longueur > 0 && open.longueur === shut.longueur, `${shut.longueur} / ${open.longueur}`);
    check(`${size.name} : rien ne déborde`, !shut.debordement && !open.debordement);
    if (expected.parts > 0) check(`${size.name} : parts ${size.w >= 600 ? 'en trois colonnes' : 'empilées'}`, open.colonnes === (size.w >= 600 ? 3 : 1), String(open.colonnes));
    if (shotDir) await capture(b, `niveau-${expected.id}-${size.name}-depliee`, size);
    // Lot 258c : chaque part s'ouvre dans sa fenêtre, au téléphone et sur ordinateur.
    if (size.name !== '844x390') await openParts(b, size, expected);
    if (size.name === '390x844') {
      // Dépliée, puis Sport et retour au Profil par la barre du bas, sans recharger : la ligne revient repliée.
      const toSport = await b.click('a[href="/accueil"]');
      await b.settle({ max: 1500, label: 'Sport' });
      const back = await b.click('a[href="/"]');
      await b.waitFor(`Boolean(document.querySelector('.profile-level__toggle'))`, { timeout: 5000, label: 'retour au Profil' });
      await b.settle({ max: 1500, label: 'Profil' });
      const again = await b.evaluate(MEASURE);
      check(`${size.name} : Profil → Sport → Profil, ligne repliée`, toSport === 'ok' && back === 'ok' && again.ouvert === 'false', `${toSport} / ${back} / ${again.ouvert}`);
    }
  }
  return { b, collapsed390, setProfile };
};

const runner = await scenario('coureur de 28 ans', runnerFiles(12), { birthYear: 1998, sex: 'm', weightKg: 70 },
  { id: 'coureur', note: '78', palier: 'Très sportif', parts: 3,
    // Lot 263 : au plat, le 10 km ramené au plat est le 10 km tel quel (VO2max 52) ; sans FC au profil, la preuve le dit.
    // Lot 258e : rang Edvardsen (48,6 au 50e, 55,1 au 75e ; VO2max 51,9), 63 au lieu de 39 avec HUNT : la note passe de
    // 73 à 78, « Très sportif » ; le palier suivant est « Athlète » (12 points).
    // Lot 258f : à 28 ans la table européenne est Edvardsen seule (Rapp compte moins de 100 personnes de 20 à 29 ans) :
    // mêmes chiffres, seule la population change de nom (« Européens »).
    proof: /VO2max estimée 52 d'après 10 km en 40 min 02 ramené au plat le .+ ; FC max et FC de repos à renseigner dans Réglages › Pratiquant pour la lire d'après la FC, mieux que 63 % des Européens de 20 à 29 ans/,
    next: /^Encore 12 points pour « Athlète » : \+270 min d'effort par semaine pendant 6 semaines\.$/,
    details: [
      { graphes: 1, barresSemaine: 6, pistes: [/^\+30 min d'effort par semaine, pendant 6 semaines : \+2 points$/] },
      { graphes: 1, barresSemaine: 12, pistes: [], avis: /^Au maximum$/ },
      { graphes: 1, populations: 1, place: /^Mieux que 63 % des Européens de 20 à 29 ans$/, pistes: [/^VO2max à pied \+2 \(de 52 à 54\) : \+1 point$/] },
    ] });
// Le même sans année de naissance : l'invite, à la même hauteur repliée.
await runner.b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await runner.b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await runner.setProfile({ sex: 'm', weightKg: 70 });
await runner.b.go('/', 6000);
await runner.b.waitFor(`Number(document.querySelector('canvas.profile-root')?.dataset.longueur) > 0`, { timeout: 8000, label: 'racine dessinée' });
await runner.b.settle({ max: 1500, label: 'sans âge' });
const anonymous = await runner.b.evaluate(MEASURE);
console.log(`\nsans année de naissance : niveau ${anonymous.note} · ${anonymous.palier} | hauteur ${anonymous.hauteur} px`);
check('sans année de naissance : invite, même hauteur repliée', anonymous.note === '—' && anonymous.palier === 'Profil à compléter' && anonymous.hauteur === runner.collapsed390,
  `${anonymous.hauteur} / ${runner.collapsed390}`);
await runner.b.click('.profile-level__toggle');
await runner.b.settle({ max: 1500, label: 'invite dépliée' });
console.log('  dépliée :', (await runner.b.evaluate(MEASURE)).corps.join(' / '));
const runnerLogs = runner.b.logs;
await runner.b.close();

const walker = await scenario('marcheuse de 62 ans', walkerFiles(), { birthYear: 1964, sex: 'f', weightKg: 60 },
  { id: 'marcheuse', note: '74', palier: 'Sportif', parts: 3,
    next: /^Encore 1 point pour « Très sportif », et une mesure de forme \(un 5 km couru ou un test de FC de repos\)\.$/,
    details: [
      // Note au plafond : 30 min de plus ne la feraient pas monter, aucune piste.
      { graphes: 1, barresSemaine: 6, pistes: [] },
      { graphes: 1, barresSemaine: 12, pistes: [] },
      { graphes: 0, populations: 0, pistes: [/^Une première mesure de forme \(un 5 km couru ou un test de FC de repos\), au niveau moyen de ton âge : \+2 points, et le plafond de 74 levé$/] },
    ] });
check('hauteur repliée identique pour les deux sportifs (390 px)', walker.collapsed390 === runner.collapsed390, `${walker.collapsed390} / ${runner.collapsed390}`);
const walkerLogs = walker.b.logs;
await walker.b.close();

console.log('\n--- console (erreurs) ---');
[...runnerLogs, ...walkerLogs].filter((l) => !l.startsWith('warning')).forEach((l) => console.log(l));
console.log(failures === 0 ? '\nTout passe.' : `\n${failures} échec(s).`);
process.exit(failures === 0 ? 0 : 1);
