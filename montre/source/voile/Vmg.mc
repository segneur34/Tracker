import Toybox.Lang;
import Toybox.Math;

// VMG de l'écran « VMG » : la moyenne des VMG_MOYENNE_S dernières secondes et la meilleure VMG moyenne sur VMG_MAX_S
// secondes parmi elles. Calcul pur, en unités SI.
//
// Le temps est découpé en cases d'une seconde (la case k couvre ]k ; k + 1]) : chaque pas verse dans les cases qu'il
// couvre ses composantes est et nord (m), sa distance (m) et sa durée (s), au prorata du temps. Les fenêtres se lisent
// donc en secondes, quelle que soit la cadence (une position par seconde, cinq, ou un pas de trois secondes), et la
// mémoire est bornée à VMG_MOYENNE_S cases. Les cases ne retiennent que la suite ininterrompue de mesures la plus
// récente : une pause, un pas plus long que SILENCE_GPS_MAX_S (GPS perdu, trou de la trace) ou un changement de vent
// la coupe (couper), et aucune fenêtre ne franchit la coupure.

// Fenêtre de la VMG moyenne, en secondes (cases).
const VMG_MOYENNE_S = 30;
// Durée de mesures en deçà de laquelle la VMG moyenne est absente, en secondes : la fenêtre grandit ensuite jusqu'à
// VMG_MOYENNE_S.
const VMG_DUREE_MIN_S = 10.0f;
// Durée des fenêtres de la VMG max, en secondes (cases entières).
const VMG_MAX_S = 5;
// Une case est entière quand sa durée atteint la seconde, à l'écriture des dates en nombres de 32 bits près ; une part
// de pas plus courte que la seconde limite est négligée (une date d'un pas tombée un rien après la seconde ronde).
const CASE_ENTIERE_S = 0.999f;
const CASE_NEGLIGEABLE_S = 0.0001f;

class VmgRecente {

    // Cases, en anneau sur le numéro de la seconde : composantes est et nord, distance, durée.
    hidden var _x as Array<Float>;
    hidden var _y as Array<Float>;
    hidden var _d as Array<Float>;
    hidden var _dt as Array<Float>;
    // Numéro de la case la plus récente, et nombre de cases retenues (VMG_MOYENNE_S au plus).
    hidden var _derniere as Number = 0;
    hidden var _n as Number = 0;

    function initialize() {
        _x = new Array<Float>[VMG_MOYENNE_S];
        _y = new Array<Float>[VMG_MOYENNE_S];
        _d = new Array<Float>[VMG_MOYENNE_S];
        _dt = new Array<Float>[VMG_MOYENNE_S];
    }

    // Nombre de cases retenues (essais).
    function cases() as Number {
        return _n;
    }

    // Coupe la suite de mesures : les fenêtres repartent de zéro.
    function couper() as Void {
        _n = 0;
    }

    // Un pas de la date t0 à la date t1 (s, positives) : composantes est et nord de son déplacement et sa distance (m).
    function ajouterPas(t0 as Float, t1 as Float, dx as Float, dy as Float, dd as Float) as Void {
        var duree = t1 - t0;
        if (duree <= 0.0f) {
            return;
        }
        // Le numéro de la case, par défaut : une date peut précéder l'origine des dates (négative).
        var k = Math.floor(t0).toNumber();
        while (k < t1) {
            var a = t0 > k ? t0 : k.toFloat();
            var b = t1 < k + 1 ? t1 : (k + 1).toFloat();
            var part = b - a;
            if (part > CASE_NEGLIGEABLE_S) {
                var f = part / duree;
                verser(k, dx * f, dy * f, dd * f, part);
            }
            k += 1;
        }
    }

    hidden function verser(k as Number, dx as Float, dy as Float, dd as Float, dt as Float) as Void {
        if (_n == 0 || k - _derniere >= VMG_MOYENNE_S) {
            _derniere = k;
            vider(k);
            _n = 1;
        }
        while (_derniere < k) {
            _derniere += 1;
            vider(_derniere);
            if (_n < VMG_MOYENNE_S) {
                _n += 1;
            }
        }
        if (k <= _derniere - _n) {
            return;
        }
        var i = caseDe(k);
        _x[i] += dx;
        _y[i] += dy;
        _d[i] += dd;
        _dt[i] += dt;
    }

    // La case de l'anneau d'une seconde, aussi pour une seconde négative.
    hidden function caseDe(k as Number) as Number {
        return (k % VMG_MOYENNE_S + VMG_MOYENNE_S) % VMG_MOYENNE_S;
    }

    hidden function vider(k as Number) as Void {
        var i = caseDe(k);
        _x[i] = 0.0f;
        _y[i] = 0.0f;
        _d[i] = 0.0f;
        _dt[i] = 0.0f;
    }

    // Les cases retenues, sommées : [composante est, composante nord, distance (m), durée (s)] ; null tant qu'elles ne
    // couvrent pas VMG_DUREE_MIN_S.
    function moyenne() as [Float, Float, Float, Float] or Null {
        var x = 0.0f;
        var y = 0.0f;
        var d = 0.0f;
        var t = 0.0f;
        for (var k = _derniere - _n + 1; k <= _derniere; k++) {
            var i = caseDe(k);
            x += _x[i];
            y += _y[i];
            d += _d[i];
            t += _dt[i];
        }
        if (t < VMG_DUREE_MIN_S - CASE_NEGLIGEABLE_S) {
            return null;
        }
        return [x, y, d, t];
    }

    // La meilleure VMG moyenne sur VMG_MAX_S cases entières consécutives, vers le vent de direction (sinVent, cosVent),
    // en m/s avec son signe : la plus haute si remonte, la plus basse (la meilleure descente) sinon ; null si aucune
    // fenêtre entière n'existe.
    function meilleure(sinVent as Float, cosVent as Float, remonte as Boolean) as Float or Null {
        var meilleur = null as Float or Null;
        for (var fin = _derniere - _n + VMG_MAX_S; fin <= _derniere; fin++) {
            var projection = 0.0f;
            var entiere = true;
            for (var k = fin - VMG_MAX_S + 1; k <= fin && entiere; k++) {
                var i = caseDe(k);
                entiere = _dt[i] >= CASE_ENTIERE_S;
                projection += _x[i] * sinVent + _y[i] * cosVent;
            }
            if (!entiere) {
                continue;
            }
            var vmg = projection / VMG_MAX_S;
            if (meilleur == null || (remonte ? vmg > meilleur : vmg < meilleur)) {
                meilleur = vmg;
            }
        }
        return meilleur;
    }
}

// La VMG à montrer, d'après les cases récentes (null hors session ou GPS perdu) et la direction d'où vient le vent :
// vmgMs, la moyenne des cases (la vitesse multipliée par le cosinus de l'écart du cap au vent, moyennée sur la durée,
// convention de l'application), sans signe ; remonte, son sens ; vmgMaxMs, la meilleure fenêtre de VMG_MAX_S dans ce
// sens, sans signe. Absentes sans vent, avant VMG_DUREE_MIN_S de mesures, ou sous ALLURE_VITESSE_MIN_MS de vitesse
// moyenne sur la même fenêtre.
function remplirVmg(v as MesuresVoile, recente as VmgRecente or Null, ventDeg as Number or Null) as Void {
    v.vmgMs = null;
    v.remonte = null;
    v.vmgMaxMs = null;
    if (recente == null || ventDeg == null) {
        return;
    }
    var s = recente.moyenne();
    if (s == null || s[2] / s[3] < ALLURE_VITESSE_MIN_MS) {
        return;
    }
    var vent = Math.toRadians(ventDeg);
    var sinVent = Math.sin(vent).toFloat();
    var cosVent = Math.cos(vent).toFloat();
    var moyenne = (s[0] * sinVent + s[1] * cosVent) / s[3];
    v.vmgMs = moyenne.abs();
    v.remonte = moyenne >= 0.0f;
    var max = recente.meilleure(sinVent, cosVent, moyenne >= 0.0f);
    if (max != null) {
        v.vmgMaxMs = max.abs();
    }
}
