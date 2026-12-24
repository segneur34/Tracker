import Toybox.Lang;
import Toybox.Math;
import Toybox.Sensor;

// La boussole de la saisie d'une direction (vent, plus tard vagues) : la montre tenue à plat, on y voit le nord réel et
// la direction en cours de saisie, placés par rapport à lui. Angles en degrés, comptés dans le sens des aiguilles d'une
// montre ; sur l'écran, depuis le haut.

// Période de mise à jour de la boussole pendant la saisie, en millisecondes : cinq fois par seconde, assez pour suivre
// le poignet sans redessiner à vide.
const BOUSSOLE_PERIODE_MS = 200;

// Un angle ramené dans [0 ; 360[.
function normaliserAngle(degres as Float) as Float {
    var a = degres;
    while (a >= 360.0f) {
        a -= 360.0f;
    }
    while (a < 0.0f) {
        a += 360.0f;
    }
    return a;
}

// Où se dessine sur l'écran une direction géographique (degrés depuis le nord), la montre à plat dont le haut pointe
// vers capMontreDeg (degrés depuis le nord, d'après la boussole) : angle depuis le haut de l'écran. Sans boussole
// (cap null), le nord reste en haut.
function angleSurEcran(directionDeg as Float, capMontreDeg as Float or Null) as Float {
    return normaliserAngle(directionDeg - (capMontreDeg != null ? capMontreDeg : 0.0f));
}

// La flèche d'une direction saisie (d'où vient le vent, ou les vagues), sur l'écran : [angle de sa queue, du côté d'où
// elle vient ; angle de sa pointe, du côté où elle va].
function flecheDeDirection(directionDeg as Number, capMontreDeg as Float or Null) as [Float, Float] {
    var queue = angleSurEcran(directionDeg.toFloat(), capMontreDeg);
    return [queue, normaliserAngle(queue + 180.0f)];
}

// Le cap de la montre d'après sa boussole (le haut de la montre, référencé au nord vrai d'après la documentation de
// Garmin), en degrés de 0 à 360 ; null si la montre n'a pas de boussole lisible par une application ou n'en donne pas
// de valeur.
function capBoussoleMontre() as Float or Null {
    if (!(Toybox has :Sensor) || !(Sensor has :getInfo)) {
        return null;
    }
    var info = Sensor.getInfo();
    if (info == null || !(info has :heading)) {
        return null;
    }
    var cap = info.heading;
    if (cap == null) {
        return null;
    }
    return normaliserAngle(Math.toDegrees(cap).toFloat());
}

// Le cap de la boussole à montrer : celui de la montre ; dans les constructions de mise au point, celui que simule la
// démonstration quand elle le fait.
(:release)
function capBoussole() as Float or Null {
    return capBoussoleMontre();
}

(:debug)
function capBoussole() as Float or Null {
    if (Demonstration.boussoleSimulee) {
        return Demonstration.capSimule;
    }
    return capBoussoleMontre();
}
