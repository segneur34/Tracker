// Banc de test : trace synthétique en ligne droite, pour les scripts du programme Windows (`exe-*.mjs`,
// `memoire-disque.mjs`). Rend le texte d'un GPX que `importGpx` de lib/cdp.mjs ou un `writeFileSync` posent tel quel ;
// ni aléa ni dépendance : un même appel donne les mêmes octets. Repris de la bibliothèque des traces de Gtracker.

/** Auteur des traces. */
export const CREATEUR = 'banc';
/** Début par défaut : une heure fixe d'une session d'automne, jamais « maintenant ». */
export const DEBUT_PAR_DEFAUT = Date.UTC(2026, 8, 20, 13, 0, 0);

const R = 6_371_000;
const RAD = Math.PI / 180;

/** L'en-tête commun et la fin : `type` null pour un GPX sans `<type>` (session à classer). */
export const enveloppeGpx = ({ nom = 'Banc', type = null }, points) => `<?xml version="1.0" encoding="UTF-8"?>\n`
  + `<gpx version="1.1" creator="${CREATEUR}" xmlns="http://www.topografix.com/GPX/1/1">`
  + `<trk><name>${nom}</name>${type ? `<type>${type}</type>` : ''}<trkseg>\n${points.join('\n')}\n</trkseg></trk></gpx>\n`;

/** Un point : position, instant (ms), vitesse (m/s), cap éventuel (degrés, `<course>`). */
export const pointGpx = ({ lat, lon, ms, vitesse, cap = null }) => `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">`
  + `<time>${new Date(ms).toISOString()}</time>`
  + `<extensions><speed>${vitesse.toFixed(2)}</speed>${cap === null ? '' : `<course>${cap}</course>`}</extensions></trkpt>`;

/**
 * Course en côte régulière vers l'est : `metres` de long, à vitesse fixe (m/s), `pente` en fraction, avec altitude ;
 * `debutMs` null : sans heure (un itinéraire).
 */
export const courseEnCote = ({ debutMs = DEBUT_PAR_DEFAUT, metres, vitesse, pente = 0.02, nom = 'Course', lat0 = 43.61, lon0 = 3.88 }) => {
  const pts = [];
  const mParDegreLon = RAD * R * Math.cos(lat0 * RAD);
  for (let t = 0; t * vitesse <= metres; t++) {
    const m = t * vitesse;
    const heure = debutMs === null ? '' : `<time>${new Date(debutMs + t * 1000).toISOString()}</time>`;
    pts.push(`<trkpt lat="${lat0.toFixed(7)}" lon="${(lon0 + m / mParDegreLon).toFixed(7)}"><ele>${(50 + pente * m).toFixed(1)}</ele>${heure}</trkpt>`);
  }
  return enveloppeGpx({ nom, type: 'running' }, pts);
};

/** Courses passées toutes pareilles (lot 344), une par jour à partir de `debutMs` : `{ nom, debutMs, gpx }`. */
export const coursesPassees = ({ nombre = 5, debutMs = DEBUT_PAR_DEFAUT, metres = 2400, vitesse = 3.3, pente = 0.02 } = {}) =>
  Array.from({ length: nombre }, (_, i) => {
    const debut = debutMs + i * 86_400_000;
    return { nom: `passee-${i + 1}.gpx`, debutMs: debut, gpx: courseEnCote({ debutMs: debut, metres, vitesse, pente }) };
  });

/** Ligne droite vers l'est, à vitesse fixe (m/s), `secondes` de long, à `hz` Hz ; `type` : calcul de base de la session. */
export const traceDroite = ({ debutMs = DEBUT_PAR_DEFAUT, secondes, vitesse, type = 'wingfoil', nom = 'Ligne', hz = 1, lat0 = 43.7, lon0 = 3.85 }) => {
  const pts = [];
  const mParDegreLon = RAD * R * Math.cos(lat0 * RAD);
  for (let k = 0; k <= secondes * hz; k++) {
    const t = k / hz;
    pts.push(pointGpx({ lat: lat0, lon: lon0 + (t * vitesse) / mParDegreLon, ms: debutMs + Math.round(t * 1000), vitesse, cap: 90 }));
  }
  return enveloppeGpx({ nom, type }, pts);
};
