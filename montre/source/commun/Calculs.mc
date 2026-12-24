import Toybox.Lang;
import Toybox.Math;

// Calculs purs de l'application de la montre : ni écran, ni capteur, ni API propre à la montre. Unités SI à
// l'intérieur (m, m/s, s, ms) ; la conversion en nœuds et en kilomètres ne se fait qu'à la mise en forme.

// Pas plus long que cette durée, en secondes : trou de la trace. Sa distance n'est plus la vitesse lue à la reprise
// multipliée par la durée (une reprise à 20 nœuds après une minute de silence ajouterait 600 m), mais bornée par la
// corde du pas. La même valeur que l'application Tracker pour les sports de glisse.
const TROU_MAX_S = 10.0f;
// Distance d'un trou de la trace : au plus la corde du pas multipliée par ce facteur, sans dimension.
const FACTEUR_CORDE_TROU = 1.5f;
// Rayon de la Terre, en mètres, celui de l'application Tracker.
const RAYON_TERRE_M = 6371000.0d;
// Nœuds par mètre par seconde (un nœud vaut 1 852 m à l'heure).
const NOEUDS_PAR_MS = 1.9438445f;
// Kilomètres à l'heure par mètre par seconde.
const KMH_PAR_MS = 3.6f;
// Fenêtre du max récent, en secondes : la meilleure vitesse des 30 dernières secondes.
const FENETRE_MAX_S = 30.0f;
// Durée tenue de la vitesse max, en secondes : une meilleure moyenne sur 2 s, pas un point isolé, comme le chiffre
// « Max (2 s) » de l'application.
const DUREE_MAX_S = 2.0f;
// Points gardés pour le max récent, au plus : à une position par seconde, la fenêtre en demande une trentaine. Au-delà,
// le plus ancien est oublié ; la mémoire reste bornée quelle que soit la cadence.
const CAPACITE_MAX = 64;
// Signe d'une valeur absente à l'écran, le tiret long, comme dans l'application.
const MANQUANT = "—";
// Silence du GPS au-delà duquel il est tenu pour perdu, en secondes : à une position par seconde, plusieurs positions
// manquées de suite. La qualité annoncée ne suffit pas, la montre pouvant cesser d'envoyer des positions sans la baisser.
const SILENCE_GPS_MAX_S = 5;

// Le GPS d'une session : perdu quand la dernière position reçue n'est pas utilisable (dernière position connue, ou
// aucune), ou quand aucune position utilisable n'est arrivée depuis plus de SILENCE_GPS_MAX_S secondes. Les dates
// sont celles de la réception, en secondes.
class SuiviGps {

    hidden var _utilisable as Boolean = false;
    hidden var _derniereS as Number or Null = null;

    function initialize() {
    }

    // Une position reçue à maintenantS, utilisable ou non.
    function recevoir(maintenantS as Number, utilisable as Boolean) as Void {
        _utilisable = utilisable;
        if (utilisable) {
            _derniereS = maintenantS;
        }
    }

    function perdu(maintenantS as Number) as Boolean {
        var derniere = _derniereS;
        return !_utilisable || derniere == null || maintenantS - derniere > SILENCE_GPS_MAX_S;
    }

    // La vitesse du moment à montrer : celle des mesures, absente quand le GPS est perdu.
    function vitesseDuMoment(mesures as Mesures, maintenantS as Number) as Float or Null {
        return perdu(maintenantS) ? null : mesures.vitesseMs;
    }
}

// Distance entre deux positions données en radians, en mètres (formule de haversine). Elle ne lit que les petits écarts
// de latitude et de longitude (64 bits, ramenés à travers le méridien 180°) : aucune soustraction de grands nombres.
function distanceEntre(lat1 as Double, lon1 as Double, lat2 as Double, lon2 as Double) as Double {
    var sinLat = Math.sin((lat2 - lat1) / 2.0d);
    var sinLon = Math.sin(ecartLongitude(lon1, lon2) / 2.0d);
    var a = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
    if (a > 1.0d) {
        a = 1.0d;
    }
    return 2.0d * RAYON_TERRE_M * Math.asin(Math.sqrt(a));
}

// Pas plus court que cette distance, en mètres : ses deux positions sont confondues, il n'a pas de cap (le même seuil
// que l'application).
const CAP_PAS_MIN_M = 0.01d;

// Un tour, en radians, en nombre de 64 bits : ramener un écart de longitude à travers le méridien 180° demande toute
// la précision des positions.
const TOUR_RAD = 6.283185307179586d;

// Écart de longitude de lon1 à lon2 (radians), ramené entre -π et π : un pas qui franchit le méridien 180° reste court.
function ecartLongitude(lon1 as Double, lon2 as Double) as Double {
    var ecart = lon2 - lon1;
    if (ecart > TOUR_RAD / 2.0d) {
        ecart -= TOUR_RAD;
    } else if (ecart < -TOUR_RAD / 2.0d) {
        ecart += TOUR_RAD;
    }
    return ecart;
}

// Cap de la première position vers la seconde, données en radians, en degrés de 0 à 360 (0 nord, 90 est). Les écarts
// de latitude et de longitude sont pris en nombres de 64 bits, la longitude corrigée du cosinus de la latitude
// moyenne, puis l'arc tangente de ces deux petits écarts : aucune soustraction de deux grands produits, juste à un
// centième de degré près sur un pas d'un mètre quelle que soit la précision des fonctions trigonométriques de la
// montre. Sur les pas de quelques centaines de mètres au plus que reçoit l'application, l'écart au cap initial du
// grand cercle est négligeable.
function capEntre(lat1 as Double, lon1 as Double, lat2 as Double, lon2 as Double) as Float {
    var nord = lat2 - lat1;
    var est = ecartLongitude(lon1, lon2) * Math.cos((lat1 + lat2) / 2.0d);
    var cap = Math.toDegrees(Math.atan2(est, nord)).toFloat();
    return cap < 0.0f ? cap + 360.0f : cap;
}

// Mesures d'une session en cours, nourries d'une position à la fois : la distance totale et la meilleure vitesse tenue
// DUREE_MAX_S sur les FENETRE_MAX_S dernières secondes.
//
// Distance : intégrale de la vitesse retenue, jamais une somme de positions. Chaque pas compte la vitesse lue au point
// d'arrivée multipliée par sa durée ; sans vitesse lue, la corde du pas divisée par sa durée. Un pas plus long que
// TROU_MAX_S (trou de la trace) est borné par sa corde multipliée par FACTEUR_CORDE_TROU, et ne compte rien si une des
// deux positions manque. Le premier pas après une reprise (pause) ne compte rien : la pause n'est pas parcourue.
//
// Max récent : même définition que le chiffre « Max (2 s) » de l'application, restreinte aux dernières secondes. Une
// fenêtre part de chaque point gardé, dure DUREE_MAX_S, et sa fin est interpolée sur la distance cumulée ; sa vitesse
// est la distance parcourue divisée par sa durée. Une fenêtre qui franchit un trou ou une pause est écartée. Seules
// comptent les fenêtres qui partent dans les FENETRE_MAX_S dernières secondes et finissent au dernier point au plus
// tard. La cadence peut varier : une fenêtre peut tenir entre deux points seulement.
//
// Cap : chaque pas reçoit celui de ses deux positions, comme la trace de l'application ; sans position, ou quand elles
// sont confondues, celui du GPS. Les pas, leur distance et leur cap nourrissent les bords (Bords), qui en tirent aussi
// l'angle au vent, et les cases de la VMG (VmgRecente), coupées à la pause et à tout pas de plus de SILENCE_GPS_MAX_S.
//
// Mémoire : des mesures se créent au départ d'une session et s'oublient à sa fin (Enregistreur) ; leurs anneaux, et
// ceux des bords et de la VMG pour une activité de vent seulement, sont pris à la création.
class Mesures {

    // Distance totale, en mètres.
    var distanceM as Float = 0.0f;
    // Bords de la session, et pas récents pour l'angle au vent ; null pour une activité sans vent, qui ne calcule ni
    // bords ni VMG (le max montré reste celui des dernières secondes).
    var bords as Bords or Null = null;
    // Cases des dernières secondes pour la VMG ; null sans vent, comme les bords.
    var vmg as VmgRecente or Null = null;
    // Dernier cap connu, prêté aux pas sans cap (degrés).
    hidden var _capCourant as Float or Null = null;
    // Dernière vitesse lue, en m/s ; null si la dernière position n'en portait pas.
    var vitesseMs as Float or Null = null;

    hidden var _tPrec as Float or Null = null;
    hidden var _latPrec as Double or Null = null;
    hidden var _lonPrec as Double or Null = null;
    hidden var _reprise as Boolean = false;
    hidden var _trous as Number = 0;

    // Points gardés pour le max récent, en anneau : date (s), distance cumulée (m), trous parmi les pas qui y mènent.
    hidden var _t as Array<Float>;
    hidden var _d as Array<Float>;
    hidden var _h as Array<Number>;
    hidden var _debut as Number = 0;
    hidden var _n as Number = 0;

    // avecVoile : vrai pour une activité de vent, dont les mesures suivent aussi les bords et la VMG.
    function initialize(avecVoile as Boolean) {
        _t = new Array<Float>[CAPACITE_MAX];
        _d = new Array<Float>[CAPACITE_MAX];
        _h = new Array<Number>[CAPACITE_MAX];
        if (avecVoile) {
            bords = new Bords();
            vmg = new VmgRecente();
        }
    }

    // Une position reçue, sans cap du GPS (essais).
    function ajouter(tS as Float, vitesse as Float or Null, lat as Double or Null, lon as Double or Null) as Void {
        ajouterAvecCap(tS, vitesse, lat, lon, null);
    }

    // Une position reçue. tS : date du point, en secondes ; vitesse en m/s, latitude et longitude en radians, cap du
    // GPS en degrés, chacun null s'il manque. Un point qui n'avance pas dans le temps est ignoré.
    function ajouterAvecCap(tS as Float, vitesse as Float or Null, lat as Double or Null, lon as Double or Null, capGps as Float or Null) as Void {
        var tPrec = _tPrec;
        if (tPrec != null && tS <= tPrec) {
            return;
        }
        vitesseMs = vitesse;
        var suiviVoile = bords != null;
        var trou = true;
        var debutSegment = tPrec == null || _reprise;
        var pas = 0.0f;
        var capPas = capGps;
        var trouDuPas = false;
        if (tPrec != null) {
            var dt = tS - tPrec;
            var corde = null as Double or Null;
            var latPrec = _latPrec;
            var lonPrec = _lonPrec;
            if (lat != null && lon != null && latPrec != null && lonPrec != null) {
                corde = distanceEntre(latPrec, lonPrec, lat, lon);
                if (suiviVoile && corde >= CAP_PAS_MIN_M) {
                    capPas = capEntre(latPrec, lonPrec, lat, lon);
                }
            }
            trou = _reprise || dt > TROU_MAX_S;
            if (!_reprise) {
                pas = pasM(dt, vitesse, corde);
                distanceM += pas;
                trouDuPas = dt > TROU_MAX_S;
            }
        }
        if (suiviVoile) {
            suivreVoile(tS, tPrec, pas, capPas, trouDuPas, debutSegment);
        }
        _reprise = false;
        if (trou) {
            _trous += 1;
        }
        _tPrec = tS;
        _latPrec = lat;
        _lonPrec = lon;
        garder(tS);
    }

    // Le pas reçu, pour les bords et les cases de la VMG (activité de vent seulement) : date tS, date du point précédent
    // (null au premier), distance (m), cap (degrés, null s'il manque), trou de la trace, premier pas d'un segment.
    hidden function suivreVoile(tS as Float, tPrec as Float or Null, pas as Float, capPas as Float or Null, trouDuPas as Boolean, debutSegment as Boolean) as Void {
        (bords as Bords).ajouter(tS, pas, capPas, trouDuPas, debutSegment);
        var recente = vmg as VmgRecente;
        if (capPas != null) {
            _capCourant = capPas;
        }
        if (tPrec == null || debutSegment || tS - tPrec > SILENCE_GPS_MAX_S) {
            // Pause, GPS perdu ou trou de la trace : la VMG ne les franchit pas.
            recente.couper();
            return;
        }
        var cap = _capCourant;
        var dx = 0.0f;
        var dy = 0.0f;
        if (cap != null) {
            var a = Math.toRadians(cap);
            dx = (pas * Math.sin(a)).toFloat();
            dy = (pas * Math.cos(a)).toFloat();
        }
        recente.ajouterPas(tPrec as Float, tS, dx, dy, pas);
    }

    // Distance d'un pas de durée dt (s), d'après la vitesse lue à son arrivée (m/s) et sa corde (m), chacune null si
    // elle manque.
    hidden function pasM(dt as Float, vitesse as Float or Null, corde as Double or Null) as Float {
        var parVitesse = null as Float or Null;
        if (vitesse != null) {
            parVitesse = vitesse * dt;
        } else if (corde != null) {
            parVitesse = corde.toFloat();
        }
        if (dt > TROU_MAX_S) {
            if (corde == null) {
                return 0.0f;
            }
            var borne = corde.toFloat() * FACTEUR_CORDE_TROU;
            return (parVitesse != null && parVitesse < borne) ? parVitesse : borne;
        }
        return parVitesse != null ? parVitesse : 0.0f;
    }

    // Garde le point pour le max récent, et oublie ceux qui ne peuvent plus ouvrir une fenêtre.
    hidden function garder(tS as Float) as Void {
        while (_n > 0 && _t[_debut] < tS - FENETRE_MAX_S) {
            _debut = (_debut + 1) % CAPACITE_MAX;
            _n -= 1;
        }
        if (_n == CAPACITE_MAX) {
            _debut = (_debut + 1) % CAPACITE_MAX;
            _n -= 1;
        }
        var k = (_debut + _n) % CAPACITE_MAX;
        _t[k] = tS;
        _d[k] = distanceM;
        _h[k] = _trous;
        _n += 1;
    }

    // Pause : le bord en cours se ferme, et les fenêtres de la VMG repartent de zéro, pour que la reprise ne
    // remontre pas, le temps d'une position, les valeurs d'avant la pause.
    function pause() as Void {
        var b = bords;
        if (b != null) {
            b.fermerSegment();
            (vmg as VmgRecente).couper();
        }
    }

    // Reprise après une pause : le pas qui suit ne compte ni en distance ni dans une fenêtre du max, et ouvre un
    // nouveau segment de bords.
    function reprendre() as Void {
        _reprise = true;
    }

    // Meilleure vitesse tenue DUREE_MAX_S parmi les fenêtres parties dans les FENETRE_MAX_S secondes qui précèdent
    // maintenantS, en m/s ; null si aucune fenêtre ne tient.
    function maxRecent(maintenantS as Float) as Float or Null {
        var meilleur = null as Float or Null;
        var depuis = maintenantS - FENETRE_MAX_S;
        var j = 1;
        for (var i = 0; i < _n - 1; i++) {
            var a = (_debut + i) % CAPACITE_MAX;
            var tDebut = _t[a];
            if (tDebut < depuis) {
                continue;
            }
            var seuil = tDebut + DUREE_MAX_S;
            if (j <= i) {
                j = i + 1;
            }
            while (j < _n && _t[(_debut + j) % CAPACITE_MAX] < seuil) {
                j += 1;
            }
            if (j >= _n) {
                break;
            }
            var b = (_debut + j) % CAPACITE_MAX;
            if (_h[b] > _h[a]) {
                continue;
            }
            var p = (_debut + j - 1) % CAPACITE_MAX;
            var dFin = _d[b];
            var duree = _t[b] - _t[p];
            if (duree > 0.0f) {
                dFin = _d[p] + (_d[b] - _d[p]) * (seuil - _t[p]) / duree;
            }
            var v = (dFin - _d[a]) / DUREE_MAX_S;
            if (v > 0.0f && (meilleur == null || v > meilleur)) {
                meilleur = v;
            }
        }
        return meilleur;
    }

    // Nombre de points gardés pour le max récent (essais).
    function pointsGardes() as Number {
        return _n;
    }
}

// Un nombre avec une décimale, au séparateur donné (« 18,4 ») ; MANQUANT s'il manque ou n'est pas un nombre.
function formaterDecimale(valeur as Float or Null, separateur as String) as String {
    if (valeur == null || valeur != valeur) {
        return MANQUANT;
    }
    var texte = valeur.format("%.1f");
    var point = texte.find(".");
    if (point == null) {
        return texte;
    }
    return texte.substring(0, point) + separateur + texte.substring(point + 1, texte.length());
}

// Une vitesse en m/s, dite en nœuds avec une décimale ; MANQUANT si elle manque.
function formaterNoeuds(vitesse as Float or Null, separateur as String) as String {
    return formaterDecimale(vitesse != null ? vitesse * NOEUDS_PAR_MS : null, separateur);
}

// Une vitesse en m/s, dite en km/h avec une décimale ; MANQUANT si elle manque.
function formaterKmh(vitesse as Float or Null, separateur as String) as String {
    return formaterDecimale(vitesse != null ? vitesse * KMH_PAR_MS : null, separateur);
}

// Une distance en mètres, dite en kilomètres avec une décimale, sans l'unité ; MANQUANT si elle manque.
function formaterKm(distance as Float or Null, separateur as String) as String {
    return formaterDecimale(distance != null ? distance / 1000.0f : null, separateur);
}

// Caractères des polices de chiffres de l'application (montre/polices.mjs) : le reste s'écrit en police du système.
const CARACTERES_CHIFFRES = "0123456789,.—°";

// Un texte découpé en morceaux alternés : chiffres (CARACTERES_CHIFFRES) et autres caractères, dans l'ordre. Chaque
// morceau est [texte, vrai si chiffres] (« 1 h 24 » : « 1 », « h », « 24 »). Chaque morceau est pris d'un coup dans
// le texte, sans chaîne par caractère.
function decouperChiffres(texte as String) as Array<[String, Boolean]> {
    var morceaux = [] as Array<[String, Boolean]>;
    var caracteres = texte.toCharArray();
    var n = caracteres.size();
    var debut = 0;
    var enChiffres = false;
    // Un tour de plus, après le dernier caractère, ferme le dernier morceau.
    for (var i = 0; i <= n; i++) {
        var chiffre = i < n && CARACTERES_CHIFFRES.find(caracteres[i].toString()) != null;
        if (i > debut && (i == n || chiffre != enChiffres)) {
            morceaux.add([texte.substring(debut, i) as String, enChiffres]);
            debut = i;
        }
        enChiffres = chiffre;
    }
    return morceaux;
}

// Une durée en millisecondes, comme l'application : « 1 h 24 » à partir d'une heure, « 37 min » avant ; MANQUANT si
// elle manque ou est négative.
function formaterDuree(ms as Number or Null) as String {
    if (ms == null || ms < 0) {
        return MANQUANT;
    }
    var minutes = ms / 60000;
    var heures = minutes / 60;
    if (heures > 0) {
        return heures.toString() + " h " + (minutes % 60).format("%02d");
    }
    return minutes.toString() + " min";
}

// L'heure de la montre sans les secondes (heure de 0 à 23, minute), au format choisi dans ses réglages : « 14:32 » sur
// 24 heures, « 2:32 » sur 12 heures, où midi et minuit s'écrivent 12. L'heure sans zéro devant, les minutes sur deux
// chiffres ; les deux-points la distinguent de la durée (« 1 h 24 »), écrite sur le même écran.
function formaterHeure(heure as Number, minute as Number, format24 as Boolean) as String {
    if (!format24) {
        heure = (heure + 11) % 12 + 1;
    }
    return heure.toString() + ":" + minute.format("%02d");
}
