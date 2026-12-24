import Toybox.Lang;
import Toybox.Math;

// Fenêtre de l'angle au vent et de l'amure, en secondes, et sa part minimale : courte, pour suivre le cap (celle de la
// VMG de l'application, 10 s, ignorée sous 80 %), finie au dernier point.
const ALLURE_FENETRE_S = 10.0f;
const ALLURE_PART_MIN = 0.8f;
// Vitesse moyenne sous laquelle on est tenu pour arrêté, en m/s (celle de la flèche de position de l'application) : le
// cap n'est plus que du bruit, angle au vent, amure, VMG moyenne et VMG max sont absents. Le seul seuil des trois : à
// pied comme sur l'eau hors du vol, l'écran montre ce qu'il mesure.
const ALLURE_VITESSE_MIN_MS = 0.8f;
// Pas de la saisie du vent, en degrés.
const PAS_SAISIE_VENT_DEG = 5;

// Mesures de voile des écrans « VMG » et « Pumping » (vent, VMG, amure, cadence de pumping), et leur mise en forme.
// Chaque champ est absent (null) tant qu'il n'est pas connu. La direction du vent vient de la saisie aux boutons ; VMG
// (remplirVmg, Vmg.mc), angle au vent et amure (remplirAllure) sont recalculés à chaque dessin ; la cadence de pumping
// n'a pas encore de calcul. Unités SI, angles en degrés.
class MesuresVoile {

    // VMG moyenne des VMG_MOYENNE_S dernières secondes, en m/s, sans signe : le sens est dans remonte.
    var vmgMs as Float or Null = null;
    // Meilleure VMG moyenne sur VMG_MAX_S secondes parmi elles, dans le même sens, en m/s, sans signe.
    var vmgMaxMs as Float or Null = null;
    // Vrai quand on remonte au vent, faux quand on descend (signe de la VMG moyenne) ; null sans VMG.
    var remonte as Boolean or Null = null;
    // Direction d'où vient le vent, en degrés (0 nord, 90 est).
    var directionVentDeg as Number or Null = null;
    // Origine de la direction du vent : :saisi (aux boutons) ou :calcule ; null tant que le vent est inconnu.
    var origineVent as Symbol or Null = null;
    // Angle au vent, en degrés, de 0 (face au vent) à 180 (vent arrière), sans signe : le côté est dans amure.
    var angleAuVentDeg as Number or Null = null;
    // Amure : :tribord (vent reçu à droite) ou :babord (à gauche) ; null si inconnue.
    var amure as Symbol or Null = null;
    // Cadence de pumping, en coups par minute.
    var cadenceParMin as Number or Null = null;

    function initialize() {
    }

    // Vrai quand la direction du vent est connue (saisie ou calculée).
    function ventConnu() as Boolean {
        return origineVent != null && directionVentDeg != null;
    }
}

// Angle au vent et amure, d'après les pas récents ([composante est, composante nord, distance (m), durée (s)],
// Bords.pasRecents sur ALLURE_FENETRE_S ; null s'ils manquent) et la direction d'où vient le vent (degrés, null si
// elle est inconnue). Convention de l'application : l'amure est tribord quand le cap est à gauche du vent (vent reçu à
// droite). Le cap est celui du vecteur moyen des pas. Les champs absents restent null : vent inconnu, pas manquants,
// vitesse moyenne sous ALLURE_VITESSE_MIN_MS.
function remplirAllure(v as MesuresVoile, pas as [Float, Float, Float, Float] or Null, ventDeg as Number or Null) as Void {
    v.angleAuVentDeg = null;
    v.amure = null;
    if (pas == null || ventDeg == null || pas[3] <= 0.0f) {
        return;
    }
    var vitesse = pas[2] / pas[3];
    if (vitesse < ALLURE_VITESSE_MIN_MS || (pas[0] == 0.0f && pas[1] == 0.0f)) {
        return;
    }
    var cap = vecteurDePas(pas[0], pas[1], pas[2])[0];
    var ecart = ecartDegres(cap, ventDeg.toFloat());
    v.angleAuVentDeg = (ecart.abs() + 0.5f).toNumber();
    v.amure = ecart < 0.0f ? :tribord : :babord;
}

// Un angle ramené entre 0 et 359 degrés.
function normaliserDegres(degres as Number) as Number {
    return ((degres % 360) + 360) % 360;
}

// La saisie du vent après un appui : sens 1 monte de PAS_SAISIE_VENT_DEG, -1 descend ; de 355 on passe à 0, et de 0
// à 355.
function pasSaisieVent(degres as Number, sens as Number) as Number {
    return normaliserDegres(degres + sens * PAS_SAISIE_VENT_DEG);
}

// Défilement du bouton du milieu à gauche tenu pendant la saisie, vers le haut, cadencé par la relecture de la boussole
// (BOUSSOLE_PERIODE_MS) : rien avant DEFILEMENT_DELAI_MS (un appui court ne change que d'un pas), puis un pas à chaque
// battement, doublé après DEFILEMENT_RAPIDE_MS : un demi-tour en moins de cinq secondes, un pas de 5° encore réglable
// au relâchement. Tenu plus de DEFILEMENT_MAX_MS (relâchement perdu), le défilement s'arrête de lui-même.
const DEFILEMENT_DELAI_MS = 400;
const DEFILEMENT_RAPIDE_MS = 2000;
const DEFILEMENT_MAX_MS = 10000;

// Degrés à ajouter à un battement, le bouton tenu depuis tenueMs : 0 avant le délai, un pas de saisie, puis deux.
function pasDeDefilement(tenueMs as Number) as Number {
    if (tenueMs < DEFILEMENT_DELAI_MS) {
        return 0;
    }
    return tenueMs < DEFILEMENT_RAPIDE_MS ? PAS_SAISIE_VENT_DEG : 2 * PAS_SAISIE_VENT_DEG;
}

// Le point de la rose des vents le plus proche d'une direction, lu dans le texte des seize noms de la langue séparés
// par des virgules (« N,NNE,… », du nord dans le sens des aiguilles d'une montre) comme son n-ième mot, sans en faire
// un tableau ; MANQUANT si la direction manque ou si le texte a moins de noms que le rang cherché.
function roseDesVents(degres as Number or Null, noms as String) as String {
    if (degres == null) {
        return MANQUANT;
    }
    // Secteurs de 22,5° centrés sur chaque nom : (degrés + 11,25) / 22,5, en entiers.
    var reste = noms;
    for (var rang = ((normaliserDegres(degres) * 4 + 45) / 90) % 16; rang > 0; rang--) {
        var virgule = reste.find(",");
        if (virgule == null) {
            return MANQUANT;
        }
        reste = reste.substring(virgule + 1, reste.length()) as String;
    }
    var fin = reste.find(",");
    return fin == null ? reste : reste.substring(0, fin) as String;
}

// Un angle dit en degrés entiers (« 240° »), ramené entre 0 et 359 si `cap` ; MANQUANT s'il manque.
function formaterDegres(degres as Number or Null, cap as Boolean) as String {
    if (degres == null) {
        return MANQUANT;
    }
    return (cap ? normaliserDegres(degres) : degres).toString() + "°";
}

// Le mot de l'amure, parmi ceux de la langue ; MANQUANT si elle est inconnue.
function texteAmure(amure as Symbol or Null, tribord as String, babord as String) as String {
    if (amure == :tribord) {
        return tribord;
    }
    if (amure == :babord) {
        return babord;
    }
    return MANQUANT;
}

// Sens de la flèche de la VMG : 1 vers le haut (on remonte), -1 vers le bas (on descend), 0 sans flèche.
function sensFleche(remonte as Boolean or Null) as Number {
    if (remonte == null) {
        return 0;
    }
    return remonte ? 1 : -1;
}

// D'où vient le vent par rapport à l'avant de la planche, en degrés comptés dans le sens des aiguilles d'une montre
// depuis l'avant : positif à droite (tribord), négatif à gauche (bâbord) ; null si l'angle ou l'amure manque.
function angleDuRepere(angleAuVentDeg as Number or Null, amure as Symbol or Null) as Number or Null {
    if (angleAuVentDeg == null || amure == null) {
        return null;
    }
    return amure == :tribord ? angleAuVentDeg : -angleAuVentDeg;
}

// La cadence de pumping en entier (« 48 ») ; MANQUANT si elle manque.
function formaterCadence(cadence as Number or Null) as String {
    return cadence != null ? cadence.toString() : MANQUANT;
}
