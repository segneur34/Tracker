import Toybox.Lang;
import Toybox.Math;

// Bords de voile en direct, comme l'application Tracker pendant l'enregistrement : le vent n'y entre pas, un bord est
// un tronçon de cap tenu, repéré par son cap moyen. Calcul pur, en unités SI, caps en degrés (0 nord, sens des
// aiguilles d'une montre).
//
// Un bord se ferme quand le cap des BORD_FENETRE_S dernières secondes s'écarte de plus de BORD_VIRAGE_MIN_DEG du cap
// moyen du bord ; le suivant s'ouvre quand le cap redevient stable sur une fenêtre entière (cohérence d'au moins
// BORD_COHERENCE_STABLE), si bien que le virage n'appartient à aucun des deux ; une manœuvre qui ne se stabilise pas
// ouvre quand même un bord après BORD_VIRAGE_MAX_S. Caps moyens pondérés par la distance de chaque pas : à l'arrêt, le
// cap n'est que du bruit de position et ne pèse rien. Une pause ferme le bord. La cadence peut être lâche : une fenêtre
// vide lit le seul pas qui la traverse, un virage entier peut tenir dans un seul pas.
//
// Mémoire bornée : aucune trace n'est gardée, seulement les points des RETENUE_BORDS_S dernières secondes (au plus
// CAPACITE_BORDS), les cumuls du début du bord en cours et la meilleure vitesse déjà relue sur ce bord.

// Écart de cap, en degrés, qui ferme un bord (celui de l'application : virage minimal d'une manœuvre).
const BORD_VIRAGE_MIN_DEG = 60.0f;
// Fenêtre du cap récent, en secondes (durée d'observation d'une manœuvre dans l'application).
const BORD_FENETRE_S = 12.0f;
// Distance minimale, en mètres, pour qu'un cap moyen ait un sens.
const BORD_DISTANCE_MIN_M = 10.0f;
// Cohérence (longueur du vecteur moyen des pas rapportée à leur distance, de 0 à 1) d'un cap redevenu stable : environ
// ±25° d'éventail sur la fenêtre, le clapot passe, un virage non.
const BORD_COHERENCE_STABLE = 0.97f;
// Écart au cap stabilisé, en degrés, des pas de fin de virage retirés du début du bord.
const BORD_TOLERANCE_REPRISE_DEG = 10.0f;
// Au-delà, en secondes, une manœuvre qui ne se stabilise pas ouvre quand même un bord.
const BORD_VIRAGE_MAX_S = 30.0f;
// Points gardés, en secondes avant le dernier : la fenêtre du cap récent et la durée du max (BORD_FENETRE_S +
// DUREE_MAX_S). Le point d'avant est gardé aussi.
const RETENUE_BORDS_S = 14.0f;
// Points gardés au plus : à cinq positions par seconde, RETENUE_BORDS_S en demande 71. Au-delà, le plus ancien est
// oublié et la fenêtre du cap récent raccourcit ; la mémoire reste bornée quelle que soit la cadence.
const CAPACITE_BORDS = 80;
// Écart de temps, en secondes, en deçà duquel deux dates sont tenues pour égales : les dates sont des nombres à virgule
// de 32 bits, qu'une cadence de 5 Hz n'écrit pas exactement.
const TEMPS_EPSILON_S = 0.01f;

// Écart signé du cap a au cap b, en degrés, dans [-180 ; 180[ : négatif quand a est à gauche de b.
function ecartDegres(a as Float, b as Float) as Float {
    var ecart = a - b;
    while (ecart >= 180.0f) {
        ecart -= 360.0f;
    }
    while (ecart < -180.0f) {
        ecart += 360.0f;
    }
    return ecart;
}

// Cap moyen, cohérence et distance de pas cumulés : dx et dy, composantes est et nord des pas (m), dd, leur distance
// (m). [cap en degrés de 0 à 360, cohérence de 0 à 1, distance].
function vecteurDePas(dx as Float, dy as Float, dd as Float) as [Float, Float, Float] {
    var cap = Math.toDegrees(Math.atan2(dx, dy)).toFloat();
    if (cap < 0.0f) {
        cap += 360.0f;
    }
    var coherence = dd > 0.0f ? Math.sqrt(dx * dx + dy * dy).toFloat() / dd : 0.0f;
    return [cap, coherence, dd];
}

class Bords {

    // Points gardés, en anneau, numérotés depuis le premier point reçu (le numéro modulo CAPACITE_BORDS donne la
    // case) : date (s), cumuls des composantes est et nord des pas et de leur distance (m), cap du pas qui y mène
    // (degrés, null s'il est inconnu), trous de la trace parmi les pas qui y mènent, et vitesse de la fenêtre de
    // DUREE_MAX_S qui en part (m/s, null si elle ne tient pas ou n'est pas encore relue).
    hidden var _t as Array<Float>;
    hidden var _x as Array<Float>;
    hidden var _y as Array<Float>;
    hidden var _d as Array<Float>;
    hidden var _cap as Array<Float or Null>;
    hidden var _trous as Array<Number>;
    hidden var _vitesseFenetre as Array<Float or Null>;

    // Numéro du plus ancien point gardé, et nombre de points reçus.
    hidden var _premier as Number = 0;
    hidden var _total as Number = 0;
    // Début de la fenêtre du cap récent ; prochain point dont la fenêtre du max est à relire, et à verser au bord.
    hidden var _fenetre as Number = 0;
    hidden var _prochaineRelue as Number = 0;
    hidden var _prochaineVersee as Number = 0;

    // Cumuls du segment (depuis le départ ou la dernière reprise), et dernier cap connu, prêté aux pas sans cap.
    hidden var _xCumul as Float = 0.0f;
    hidden var _yCumul as Float = 0.0f;
    hidden var _dCumul as Float = 0.0f;
    hidden var _trousCumul as Number = 0;
    hidden var _capCourant as Float or Null = null;

    // Bord en cours : numéro et cumuls de son premier point, meilleure vitesse des fenêtres déjà versées ; _debut est
    // null pendant un virage et hors d'un segment.
    hidden var _debut as Number or Null = null;
    hidden var _debutX as Float = 0.0f;
    hidden var _debutY as Float = 0.0f;
    hidden var _debutD as Float = 0.0f;
    hidden var _maxVerse as Float or Null = null;
    // Virage en cours : numéro et date du point où le bord précédent s'est fermé ; null hors virage.
    hidden var _virage as Number or Null = null;
    hidden var _dateVirage as Float = 0.0f;

    // Dernier bord fini qui a un cap (assez long) : sa meilleure vitesse tenue DUREE_MAX_S (m/s) et son cap moyen.
    hidden var _aUnBordFini as Boolean = false;
    hidden var _maxDernier as Float or Null = null;
    hidden var _capDernier as Float or Null = null;

    function initialize() {
        _t = new Array<Float>[CAPACITE_BORDS];
        _x = new Array<Float>[CAPACITE_BORDS];
        _y = new Array<Float>[CAPACITE_BORDS];
        _d = new Array<Float>[CAPACITE_BORDS];
        _cap = new Array<Float or Null>[CAPACITE_BORDS];
        _trous = new Array<Number>[CAPACITE_BORDS];
        _vitesseFenetre = new Array<Float or Null>[CAPACITE_BORDS];
    }

    // Un point : tS sa date (s) ; pasM la distance du pas qui y mène (m, celle des mesures : intégrale de la vitesse,
    // trou borné) ; capDeg le cap de ce pas, null s'il est inconnu (le dernier connu est alors prêté) ; trou vrai si ce
    // pas est un trou de la trace ; debutSegment vrai au premier point de la session et à celui d'une reprise.
    function ajouter(tS as Float, pasM as Float, capDeg as Float or Null, trou as Boolean, debutSegment as Boolean) as Void {
        var capPas = null as Float or Null;
        if (debutSegment) {
            fermerSegment();
            _premier = _total;
            _xCumul = 0.0f;
            _yCumul = 0.0f;
            _dCumul = 0.0f;
            _trousCumul = 0;
        } else {
            if (capDeg != null) {
                _capCourant = capDeg;
            }
            capPas = _capCourant;
            if (capPas != null) {
                var a = Math.toRadians(capPas);
                _xCumul += (pasM * Math.sin(a)).toFloat();
                _yCumul += (pasM * Math.cos(a)).toFloat();
            }
            _dCumul += pasM;
            if (trou) {
                _trousCumul += 1;
            }
        }
        if (_total - _premier >= CAPACITE_BORDS) {
            oublierPremier();
        }
        var i = _total;
        var k = i % CAPACITE_BORDS;
        _t[k] = tS;
        _x[k] = _xCumul;
        _y[k] = _yCumul;
        _d[k] = _dCumul;
        _cap[k] = capPas;
        _trous[k] = _trousCumul;
        _vitesseFenetre[k] = null;
        _total += 1;
        if (debutSegment) {
            _fenetre = i;
            _prochaineRelue = i;
            ouvrirBord(i);
            return;
        }
        relireFenetres();
        avancer(i);
        oublierAnciens(tS);
    }

    // Fin d'un segment (pause) : le bord en cours se ferme sur le dernier point, et compte s'il a un cap.
    function fermerSegment() as Void {
        var debut = _debut;
        if (debut != null && _total > _premier) {
            var dernier = _total - 1;
            verser(_t[dernier % CAPACITE_BORDS]);
            var bord = vecteurDepuisDebut(dernier);
            if (bord[2] >= BORD_DISTANCE_MIN_M) {
                retenir(bord[0]);
            }
        }
        _debut = null;
        _virage = null;
    }

    // Vrai dès qu'un bord est fini (fermé par un virage ou une pause, assez long pour avoir un cap).
    function aUnBordFini() as Boolean {
        return _aUnBordFini;
    }

    // Meilleure vitesse tenue DUREE_MAX_S du dernier bord fini, en m/s ; null sans bord fini, ou s'il est plus court.
    function maxDernierBord() as Float or Null {
        return _maxDernier;
    }

    // Cap moyen du dernier bord fini, en degrés ; null sans bord fini.
    function capDernierBord() as Float or Null {
        return _capDernier;
    }

    // Vrai pendant un virage : aucun bord en cours.
    function enVirage() as Boolean {
        return _virage != null;
    }

    // Meilleure vitesse tenue DUREE_MAX_S du bord en cours, jusqu'au dernier point, en m/s ; null sans bord en cours
    // ou s'il est trop court.
    function maxBordEnCours() as Float or Null {
        var debut = _debut;
        if (debut == null) {
            return null;
        }
        var meilleur = _maxVerse;
        var a = _prochaineVersee > debut ? _prochaineVersee : debut;
        while (a < _prochaineRelue) {
            var v = _vitesseFenetre[a % CAPACITE_BORDS];
            if (v != null && (meilleur == null || v > meilleur)) {
                meilleur = v;
            }
            a += 1;
        }
        return meilleur;
    }

    // Cap moyen du bord en cours, en degrés ; null sans bord en cours, ou tant qu'il n'a pas parcouru
    // BORD_DISTANCE_MIN_M.
    function capBordEnCours() as Float or Null {
        var debut = _debut;
        if (debut == null || _total <= _premier) {
            return null;
        }
        var bord = vecteurDepuisDebut(_total - 1);
        return bord[2] >= BORD_DISTANCE_MIN_M ? bord[0] : null;
    }

    // Les pas des dureeS dernières secondes, pour la VMG et l'angle au vent : [composante est, composante nord, distance
    // (m), durée (s)]. La fenêtre est la plus petite suite de points qui couvre la durée (une cadence lâche garde le
    // point d'avant) ; null si elle couvre moins de partMin de la durée (début de segment), ou franchit un trou de la
    // trace.
    function pasRecents(dureeS as Float, partMin as Float) as [Float, Float, Float, Float] or Null {
        if (_total - _premier < 2) {
            return null;
        }
        var i = _total - 1;
        var ti = _t[i % CAPACITE_BORDS];
        var k = i - 1;
        while (k > _premier && _t[k % CAPACITE_BORDS] > ti - dureeS + TEMPS_EPSILON_S) {
            k -= 1;
        }
        var a = k % CAPACITE_BORDS;
        var b = i % CAPACITE_BORDS;
        var duree = ti - _t[a];
        if (duree < dureeS * partMin - TEMPS_EPSILON_S || _trous[b] > _trous[a]) {
            return null;
        }
        return [_x[b] - _x[a], _y[b] - _y[a], _d[b] - _d[a], duree];
    }

    // Nombre de points gardés (essais).
    function pointsGardes() as Number {
        return _total - _premier;
    }

    // L'automate des bords, au point i.
    hidden function avancer(i as Number) as Void {
        var ti = _t[i % CAPACITE_BORDS];
        if (_fenetre < _premier) {
            _fenetre = _premier;
        }
        while (_fenetre < i && _t[_fenetre % CAPACITE_BORDS] < ti - BORD_FENETRE_S - TEMPS_EPSILON_S) {
            _fenetre += 1;
        }
        // Cadence lâche : une fenêtre vide lit le seul pas qui la traverse.
        var depuis = _fenetre < i - 1 ? _fenetre : i - 1;
        var recent = vecteurEntre(depuis, i);
        var virage = _virage;
        if (virage == null) {
            var debut = _debut;
            if (debut == null || depuis <= debut) {
                return;
            }
            verser(_t[depuis % CAPACITE_BORDS]);
            var bord = vecteurDepuisDebut(depuis);
            if (bord[2] < BORD_DISTANCE_MIN_M || recent[2] < BORD_DISTANCE_MIN_M) {
                return;
            }
            if (ecartDegres(recent[0], bord[0]).abs() > BORD_VIRAGE_MIN_DEG) {
                retenir(bord[0]);
                _debut = null;
                _virage = depuis;
                _dateVirage = _t[depuis % CAPACITE_BORDS];
            }
            return;
        }
        var stable = depuis >= virage
            && ti - _t[depuis % CAPACITE_BORDS] >= BORD_FENETRE_S - TEMPS_EPSILON_S
            && recent[2] >= BORD_DISTANCE_MIN_M
            && recent[1] >= BORD_COHERENCE_STABLE;
        if (stable) {
            // Fin de virage encore dans la fenêtre : le bord part du premier pas aligné.
            var s = depuis;
            while (s < i - 1 && !aligne(_cap[(s + 1) % CAPACITE_BORDS], recent[0])) {
                s += 1;
            }
            ouvrirBord(s);
        } else if (ti - _dateVirage > BORD_VIRAGE_MAX_S) {
            ouvrirBord(i);
        }
    }

    // Vrai si le cap d'un pas est à moins de BORD_TOLERANCE_REPRISE_DEG du cap stabilisé, ou inconnu.
    hidden function aligne(cap as Float or Null, stabilise as Float) as Boolean {
        return cap == null || ecartDegres(cap, stabilise).abs() <= BORD_TOLERANCE_REPRISE_DEG;
    }

    hidden function ouvrirBord(s as Number) as Void {
        var k = s % CAPACITE_BORDS;
        _debut = s;
        _debutX = _x[k];
        _debutY = _y[k];
        _debutD = _d[k];
        _maxVerse = null;
        _prochaineVersee = s;
        _virage = null;
    }

    // Le bord qui se ferme devient le dernier bord fini.
    hidden function retenir(cap as Float) as Void {
        _aUnBordFini = true;
        _maxDernier = _maxVerse;
        _capDernier = cap;
    }

    hidden function vecteurEntre(a as Number, b as Number) as [Float, Float, Float] {
        var ka = a % CAPACITE_BORDS;
        var kb = b % CAPACITE_BORDS;
        return vecteurDePas(_x[kb] - _x[ka], _y[kb] - _y[ka], _d[kb] - _d[ka]);
    }

    hidden function vecteurDepuisDebut(b as Number) as [Float, Float, Float] {
        var kb = b % CAPACITE_BORDS;
        return vecteurDePas(_x[kb] - _debutX, _y[kb] - _debutY, _d[kb] - _debutD);
    }

    // Relit la fenêtre du max de chaque point dont la fin (DUREE_MAX_S plus tard) est atteinte : même définition que le
    // max récent (Mesures), fin interpolée sur la distance cumulée, fenêtre écartée si elle franchit un trou.
    hidden function relireFenetres() as Void {
        var dernier = _total - 1;
        var tDernier = _t[dernier % CAPACITE_BORDS];
        if (_prochaineRelue < _premier) {
            _prochaineRelue = _premier;
        }
        var j = _prochaineRelue + 1;
        while (_prochaineRelue < dernier) {
            var a = _prochaineRelue;
            var ka = a % CAPACITE_BORDS;
            var seuil = _t[ka] + DUREE_MAX_S;
            if (tDernier < seuil) {
                break;
            }
            if (j <= a) {
                j = a + 1;
            }
            while (_t[j % CAPACITE_BORDS] < seuil) {
                j += 1;
            }
            var kb = j % CAPACITE_BORDS;
            var kp = (j - 1) % CAPACITE_BORDS;
            var v = null as Float or Null;
            if (_trous[kb] == _trous[ka]) {
                var dFin = _d[kb];
                var duree = _t[kb] - _t[kp];
                if (duree > 0.0f) {
                    dFin = _d[kp] + (_d[kb] - _d[kp]) * (seuil - _t[kp]) / duree;
                }
                var vitesse = (dFin - _d[ka]) / DUREE_MAX_S;
                if (vitesse > 0.0f) {
                    v = vitesse;
                }
            }
            _vitesseFenetre[ka] = v;
            _prochaineRelue += 1;
        }
    }

    // Verse au bord en cours les fenêtres du max qui partent de lui et finissent à tFin au plus tard : elles y restent
    // quel que soit le point où il se fermera, qui ne peut être que plus tardif.
    hidden function verser(tFin as Float) as Void {
        var debut = _debut;
        if (debut == null) {
            return;
        }
        if (_prochaineVersee < debut) {
            _prochaineVersee = debut;
        }
        while (_prochaineVersee < _prochaineRelue && _t[_prochaineVersee % CAPACITE_BORDS] + DUREE_MAX_S <= tFin + TEMPS_EPSILON_S) {
            verserUne(_prochaineVersee);
            _prochaineVersee += 1;
        }
    }

    hidden function verserUne(a as Number) as Void {
        var v = _vitesseFenetre[a % CAPACITE_BORDS];
        var meilleur = _maxVerse;
        if (v != null && (meilleur == null || v > meilleur)) {
            _maxVerse = v;
        }
    }

    // Oublie les points qui ne servent plus : on garde le dernier point d'au moins RETENUE_BORDS_S avant tS, et ceux
    // d'après, deux au moins.
    hidden function oublierAnciens(tS as Float) as Void {
        while (_total - _premier > 2 && _t[(_premier + 1) % CAPACITE_BORDS] <= tS - RETENUE_BORDS_S) {
            oublierPremier();
        }
    }

    // Oublie le plus ancien point. Sa fenêtre du max, si elle n'est pas encore versée au bord en cours qui le contient,
    // l'est d'abord (cadence trop rapide pour la capacité seulement).
    hidden function oublierPremier() as Void {
        var a = _premier;
        var debut = _debut;
        if (debut != null && a >= debut && _prochaineVersee <= a && a < _prochaineRelue) {
            verserUne(a);
        }
        if (_prochaineVersee <= a) {
            _prochaineVersee = a + 1;
        }
        if (_prochaineRelue <= a) {
            _prochaineRelue = a + 1;
        }
        if (_fenetre <= a) {
            _fenetre = a + 1;
        }
        _premier += 1;
    }
}

// Le max montré en haut de l'écran « Général », et lequel : [:bord, max du dernier bord fini] dès qu'un bord est fini,
// gardé jusqu'à la fin du suivant ; avant, [:recent, maxRecent], le max des FENETRE_MAX_S dernières secondes. Le seul
// endroit qui en décide : pour montrer plutôt le bord en cours, rendre [:bord, bords.maxBordEnCours()] tant que
// bords.enVirage() est faux. Sans bords (activité sans vent), le max des dernières secondes.
function maxAMontrer(bords as Bords or Null, maxRecent as Float or Null) as [Symbol, Float or Null] {
    if (bords != null && bords.aUnBordFini()) {
        return [:bord, bords.maxDernierBord()];
    }
    return [:recent, maxRecent];
}
