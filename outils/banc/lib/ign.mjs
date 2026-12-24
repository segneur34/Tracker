// Banc de test : le service d'altitude de l'IGN simulé (domaine `Fetch` du protocole), pour les scripts qui le demandent sans
// réseau. Le relief est une fonction de la position : mêmes points, mêmes altitudes, à chaque passage.
//
//   const ign = await simulateIgn({ send, onMessage });          // relief `COLLINES`
//   ign.mode = 'panne';                                          // le service ne répond plus (réseau coupé)
//   ign.requests();                                              // demandes reçues, préalables CORS exceptés
//
// À appeler après `connect`. Un `blockNetwork` du même script doit laisser passer data.geopf.fr (`BLOCKED_URLS.filter`).

const M_PAR_DEGRE = 111_195;
const DEPART = 43.655;
const PERIODE_M = 2400;
const HAUTEUR_M = 100;

/**
 * Collines régulières vers le nord depuis 43,655 (Grabels, où partent les traces du banc) : 100 m de haut, une toutes les
 * 2 400 m, de 80 à 180 m d'altitude, pente de 13 % au plus. En `x` mètres vers le nord, le dénivelé exact est `montee(x)`.
 */
export const COLLINES = (lat) => 80 + (HAUTEUR_M / 2) * (1 - Math.cos((2 * Math.PI * (lat - DEPART) * M_PAR_DEGRE) / PERIODE_M));

/** Dénivelé positif exact des `COLLINES` sur les `x` premiers mètres vers le nord. */
export const montee = (x) => {
  const entieres = Math.floor(x / PERIODE_M);
  const reste = x - entieres * PERIODE_M;
  return entieres * HAUTEUR_M + (reste >= PERIODE_M / 2 ? HAUTEUR_M : (HAUTEUR_M / 2) * (1 - Math.cos((2 * Math.PI * reste) / PERIODE_M)));
};

const CORS = [
  { name: 'Access-Control-Allow-Origin', value: '*' },
  { name: 'Access-Control-Allow-Headers', value: 'content-type' },
  { name: 'Access-Control-Allow-Methods', value: 'POST, GET, OPTIONS' },
];

/** Répond à la place de l'IGN ; `relief(lat, lon)` en mètres, arrondi au décimètre comme le service. */
export const simulateIgn = async ({ send, onMessage }, relief = COLLINES) => {
  let count = 0;
  const ign = { mode: 'ok', requests: () => count };
  onMessage((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    if (!request.url.startsWith('https://data.geopf.fr/altimetrie/')) return;
    const reply = (responseCode, headers, body = '') => send('Fetch.fulfillRequest', {
      requestId, responseCode, responseHeaders: [...CORS, ...headers], body: Buffer.from(body).toString('base64'),
    });
    let answer;
    if (request.method === 'OPTIONS') answer = reply(204, []);
    else {
      count += 1;
      if (ign.mode === 'panne') answer = send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      else {
        const { lat, lon } = JSON.parse(request.postData);
        const lons = lon.split('|');
        const elevations = lat.split('|').map((v, i) => Math.round(relief(Number(v), Number(lons[i])) * 10) / 10);
        answer = reply(200, [{ name: 'Content-Type', value: 'application/json' }], JSON.stringify({ elevations }));
      }
    }
    void answer.catch(() => undefined);
  });
  // Motif préfixé `https://` : sinon un module servi par Vite (`src/planning/ignAltimetry.ts`) pourrait être pris.
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://data.geopf.fr/altimetrie/*', requestStage: 'Request' }] });
  return ign;
};
